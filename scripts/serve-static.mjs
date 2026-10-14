import http from 'node:http';
import { readFile, stat, mkdir, writeFile, unlink, realpath, readdir } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { fileURLToPath, URL } from 'node:url';
import { setTimeout, clearTimeout } from 'node:timers';

export const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
};
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.ico': 'image/x-icon' };

export async function startGameServer({ root, port = 4173, stateDirectory }) {
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw new Error('INVALID_PORT');
  const distDirectory = await realpath(root);
  const manifest = JSON.parse(await readFile(path.join(distDirectory, 'offline-manifest.json'), 'utf8'));
  if (!/^[a-f0-9]{16}$/.test(manifest.version) || !Array.isArray(manifest.files)) throw new Error('INVALID_BUILD_MANIFEST');
  // A source build can replace dist while an older server remains open. Pin a
  // coherent snapshot rather than serving new bytes under the older identity.
  const snapshot=new Map();let snapshotBytes=0;
  async function capture(directory){
    for(const entry of await readdir(directory,{withFileTypes:true})){
      const candidate=path.join(directory,entry.name);const resolved=await realpath(candidate);
      if(!resolved.startsWith(distDirectory+path.sep))throw new Error('BUILD_PATH_OUTSIDE_ROOT');
      const info=await stat(resolved);
      if(info.isDirectory())await capture(resolved);
      else if(info.isFile()){const bytes=await readFile(resolved);snapshotBytes+=bytes.length;if(snapshotBytes>128*1024*1024)throw new Error('BUILD_SNAPSHOT_TOO_LARGE');snapshot.set(candidate,bytes);}
    }
  }
  await capture(distDirectory);
  const token = randomBytes(32).toString('hex');
  const startedAt = new Date().toISOString();
  let identity;
  let statePath;
  let closing = false;
  const server = http.createServer(async (request, response) => {
    const headers = { ...securityHeaders, 'Cache-Control': 'no-store' };
    const send = (status, body = '', extra = {}) => {
      response.writeHead(status, { ...headers, ...extra });
      response.end(request.method === 'HEAD' ? undefined : body);
    };
    const expectedHost = `127.0.0.1:${identity?.port ?? port}`;
    if (request.headers.host !== expectedHost) { send(403); return; }
    try {
      const url = new URL(request.url ?? '/', `http://${expectedHost}`);
      if (url.pathname === '/__company_idle/status') {
        if (!['GET', 'HEAD'].includes(request.method ?? '')) { send(405, '', { Allow: 'GET, HEAD' }); return; }
        send(200, JSON.stringify(identity), { 'Content-Type': 'application/json; charset=utf-8' }); return;
      }
      if (url.pathname === '/__company_idle/stop') {
        const origin = request.headers.origin;
        const supplied = request.headers['x-company-idle-token'];
        const allowedOrigin = origin === undefined || origin === `http://${expectedHost}`;
        const matches = typeof supplied === 'string' && /^[a-f0-9]{64}$/.test(supplied) && timingSafeEqual(Buffer.from(supplied), Buffer.from(token));
        if (request.method !== 'POST' || !allowedOrigin || !matches || closing) { send(403); return; }
        closing = true; send(202, JSON.stringify({ status: 'stopping' }), { 'Content-Type': 'application/json; charset=utf-8' });
        await stop(); return;
      }
      if (!['GET', 'HEAD'].includes(request.method ?? '')) { send(405, '', { Allow: 'GET, HEAD' }); return; }
      const pathname = decodeURIComponent(url.pathname);
      if (pathname.includes('\0') || pathname.includes('\\')) { send(403); return; }
      const target = path.resolve(distDirectory, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!target.startsWith(distDirectory + path.sep)) { send(403); return; }
      const body=snapshot.get(target);
      if(!body){
        // Keep traversal/symlink diagnostics meaningful without adopting files
        // added by a newer build after this snapshot was started.
        const resolved=await realpath(target);if(!resolved.startsWith(distDirectory+path.sep)){send(403);return;}send(404);return;
      }
      const cache = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(js|css)$/.test(pathname) ? 'public, max-age=31536000, immutable' : 'no-cache';
      send(200, body, { 'Content-Type': mime[path.extname(target)] ?? 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': cache });
    } catch (error) {
      if (error instanceof URIError) send(400);
      else if (error.code === 'ENOENT' || error.code === 'ENOTDIR') send(404);
      else { console.error(JSON.stringify({ operation: 'static_read', code: 'STATIC_READ_FAILED' })); send(500); }
    }
  });
  async function stop() {
    closing = true;
    const forceClose = setTimeout(() => server.closeAllConnections(), 3000); forceClose.unref();
    await new Promise(resolve => server.close(resolve));
    clearTimeout(forceClose);
    if (statePath) {
      try {
        const current = JSON.parse(await readFile(statePath, 'utf8'));
        if (current.pid === process.pid && current.token === token) await unlink(statePath);
      } catch (error) { if (error.code !== 'ENOENT') console.error('SERVER_STATE_CLEANUP_FAILED'); }
    }
  }
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('SERVER_ADDRESS_UNAVAILABLE');
  identity = { application: 'company-idle-game', build: manifest.version, pid: process.pid, host: '127.0.0.1', port: address.port, distDirectory, startedAt };
  if (stateDirectory) {
    await mkdir(stateDirectory, { recursive: true });
    statePath = path.join(await realpath(stateDirectory), `server-${address.port}.json`);
    try { await writeFile(statePath, JSON.stringify({ ...identity, token }, null, 2), { mode: 0o600 }); }
    catch (error) { await stop(); throw error; }
  }
  return { server, identity, stop, statePath };
}

const scriptPath = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  try {
    const root = path.resolve(path.dirname(scriptPath), '../dist');
    const stateDirectory = path.resolve(path.dirname(scriptPath), '../.company-idle');
    const running = await startGameServer({ root, port: Number(process.argv[2] ?? 4173), stateDirectory });
    console.log(JSON.stringify(running.identity));
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { void running.stop(); });
  } catch (error) {
    console.error(JSON.stringify({ operation: 'server_start', code: error.code ?? error.message ?? 'SERVER_START_FAILED' }));
    process.exitCode = 1;
  }
}
