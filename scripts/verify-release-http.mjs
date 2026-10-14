/* global fetch, AbortSignal */
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { TextDecoder } from 'node:util';
import { createHash } from 'node:crypto';
import { URL } from 'node:url';
import path from 'node:path';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:4173/');
const local = ['127.0.0.1', 'localhost'].includes(base.hostname);
if ((!local && base.protocol !== 'https:') || !['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error('INVALID_RELEASE_URL');
if (!base.pathname.endsWith('/')) base.pathname += '/';
const expected = JSON.parse(await readFile('dist/offline-manifest.json', 'utf8'));
const results = [];
async function request(relative) {
  const response = await fetch(new URL(relative, base), { redirect: 'error', signal: AbortSignal.timeout(20_000), cache: 'no-store' });
  const body = new Uint8Array(await response.arrayBuffer());
  return { response, body };
}
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
async function check(relative, requiredMime, requiredNoCache = false) {
  const { response, body } = await request(relative);
  const expectedBytes = await readFile(path.join('dist', relative));
  const failures = [];
  if (response.status !== 200) failures.push('HTTP_STATUS');
  if (!response.headers.get('content-type')?.includes(requiredMime)) failures.push('MIME');
  if (digest(body) !== digest(expectedBytes)) failures.push('BODY_HASH');
  if (response.headers.get('x-content-type-options') !== 'nosniff') failures.push('NOSNIFF');
  if (!response.headers.get('content-security-policy')?.includes("object-src 'none'")) failures.push('CSP');
  if (!response.headers.get('referrer-policy')) failures.push('REFERRER_POLICY');
  if (requiredNoCache && !/no-cache|no-store|max-age=0/.test(response.headers.get('cache-control') ?? '')) failures.push('CACHE_POLICY');
  results.push({ path: relative, status: response.status, bytes: body.length, sha256: digest(body), failures });
  return body;
}
const remoteManifest = JSON.parse(new TextDecoder().decode(await check('offline-manifest.json', 'application/json', true)));
if (remoteManifest.version !== expected.version || JSON.stringify(remoteManifest.files) !== JSON.stringify(expected.files)) results.push({ path: 'offline-manifest.json', failures: ['BUILD_IDENTITY'] });
await check('sw.js', 'javascript', true);
await check('manifest.webmanifest', 'application/manifest+json', true);
for (const file of expected.files) {
  const extension = path.extname(file);
  const mime = { '.html': 'text/html', '.js': 'javascript', '.css': 'text/css', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' }[extension] ?? 'application/octet-stream';
  await check(file, mime, file === 'index.html');
}
for (const [urlPath, expectedStatus] of [['__definitely_missing__.js', 404], ['%E0%A4%A', 400], ['%2e%2e%5cpackage.json', 403]]) {
  const response = await fetch(new URL(urlPath, base), { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  results.push({ path: urlPath, status: response.status, failures: response.status === expectedStatus ? [] : ['PATH_POLICY'] });
}
const report = { status: results.every(item => item.failures.length === 0) ? 'PASS' : 'FAIL', verifiedAt: new Date().toISOString(), scope: local ? 'local-http-release' : 'deployed-https-release', url: base.href, version: expected.version, checks: results.length, results };
await mkdir('output/game', { recursive: true });
await writeFile('output/game/release-http-report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...report, results: results.filter(item => item.failures.length > 0) }));
if (report.status !== 'PASS') process.exitCode = 1;
