/* global fetch, AbortSignal */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, mkdir, writeFile, readFile, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { startGameServer } from './serve-static.mjs';

async function fixture(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'company-idle-operations-'));
  const root = path.join(directory, '테스트 경로', 'dist');
  await mkdir(path.join(root, 'assets'), { recursive: true });
  await writeFile(path.join(root, 'offline-manifest.json'), JSON.stringify({ version: '0123456789abcdef', files: ['index.html'] }));
  await writeFile(path.join(root, 'index.html'), '<!doctype html><title>company-idle-game</title>');
  await writeFile(path.join(root, 'assets/index-12345678.js'), 'export const value=1;');
  const running = await startGameServer({ root, port: 0, stateDirectory: path.join(directory, 'state') });
  t.after(async () => {
    if (running.server.listening) await running.stop();
    // Only the absolute mkdtemp workspace created by this test is removed.
    assert.ok(directory.startsWith(path.join(os.tmpdir(), 'company-idle-operations-')));
    await rm(directory, { recursive: true });
  });
  return { running, base: `http://127.0.0.1:${running.identity.port}`, root };
}

test('server identity identifies exact build and non-ASCII path without disclosing its stop token', async t => {
  const { running, base, root } = await fixture(t);
  const response = await fetch(base + '/__company_idle/status');
  const identity = await response.json();
  assert.equal(response.status, 200);
  assert.equal(identity.application, 'company-idle-game');
  assert.equal(identity.build, '0123456789abcdef');
  assert.equal(identity.distDirectory, await realpath(root));
  assert.equal(identity.pid, process.pid);
  assert.equal(identity.token, undefined);
  const record = JSON.parse(await readFile(running.statePath, 'utf8'));
  assert.match(record.token, /^[a-f0-9]{64}$/);
  assert.equal(record.build, identity.build);
});
test('an open server retains its exact build when source files are replaced', async t => {
  const {base,root}=await fixture(t);
  const initial=await(await fetch(base+'/')).text();
  await writeFile(path.join(root,'index.html'),'<title>replaced-build</title>');
  await writeFile(path.join(root,'offline-manifest.json'),JSON.stringify({version:'ffffffffffffffff',files:['index.html']}));
  assert.equal(await(await fetch(base+'/')).text(),initial);
  assert.equal((await(await fetch(base+'/offline-manifest.json')).json()).version,'0123456789abcdef');
  assert.equal((await(await fetch(base+'/__company_idle/status')).json()).build,'0123456789abcdef');
});

test('static delivery preserves MIME and cache policy and rejects invalid paths and methods', async t => {
  const { base } = await fixture(t);
  const html = await fetch(base + '/');
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-type'), /text\/html; charset=utf-8/);
  assert.equal(html.headers.get('x-content-type-options'), 'nosniff');
  assert.match(html.headers.get('content-security-policy'), /worker-src 'self'/);
  assert.equal(html.headers.get('cache-control'), 'no-cache');
  const asset = await fetch(base + '/assets/index-12345678.js');
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('cache-control'), /immutable/);
  assert.equal((await fetch(base + '/missing.js')).status, 404);
  assert.equal((await fetch(base + '/%E0%A4%A')).status, 400);
  assert.equal((await fetch(base + '/%2e%2e%5cpackage.json')).status, 403);
  assert.equal((await fetch(base + '/', { method: 'POST' })).status, 405);
  const head = await fetch(base + '/', { method: 'HEAD' });
  assert.equal(await head.text(), '');
});

test('stop requires token, matching origin and POST; closing one server leaves a second server running', async t => {
  const first = await fixture(t);
  const second = await fixture(t);
  const token = JSON.parse(await readFile(first.running.statePath, 'utf8')).token;
  assert.equal((await fetch(first.base + '/__company_idle/stop')).status, 403);
  assert.equal((await fetch(first.base + '/__company_idle/stop', { method: 'POST' })).status, 403);
  assert.equal((await fetch(first.base + '/__company_idle/stop', { method: 'POST', headers: { 'X-Company-Idle-Token': 'g'.repeat(64) } })).status, 403);
  assert.equal((await fetch(first.base + '/__company_idle/stop', { method: 'POST', headers: { 'X-Company-Idle-Token': token, Origin: 'https://example.com' } })).status, 403);
  const accepted = await fetch(first.base + '/__company_idle/stop', { method: 'POST', headers: { 'X-Company-Idle-Token': token, Origin: first.base }, signal: AbortSignal.timeout(5000) });
  assert.equal(accepted.status, 202);
  await accepted.text();
  assert.equal((await fetch(second.base + '/__company_idle/status')).status, 200);
});

test('invalid build and invalid port fail before listening', async () => {
  await assert.rejects(startGameServer({ root: '.', port: -1 }), /INVALID_PORT/);
  await assert.rejects(startGameServer({ root: '.', port: 65536 }), /INVALID_PORT/);
});

async function runPowerShell(args, env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...args], { env, windowsHide: true });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk.toString(); });
    child.stderr.on('data', chunk => { output += chunk.toString(); });
    child.on('error', reject); child.on('close', code => resolve({ code, output }));
  });
}

test('Windows manager rejects an unrelated checkout on an occupied port without terminating its server', { skip: process.platform !== 'win32' }, async t => {
  const { running, base, root } = await fixture(t);
  const checkout = path.join(root, '..', 'different checkout');
  await mkdir(path.join(checkout, 'scripts'), { recursive: true });
  await mkdir(path.join(checkout, 'dist'), { recursive: true });
  await writeFile(path.join(checkout, 'scripts/manage-server.ps1'), await readFile('scripts/manage-server.ps1'));
  await writeFile(path.join(checkout, 'dist/offline-manifest.json'), JSON.stringify({ version: 'fedcba9876543210', files: [] }));
  const result = await runPowerShell(['-File', path.join(checkout, 'scripts/manage-server.ps1'), '-Action', 'Start', '-Port', String(running.identity.port)], { ...process.env, COMPANY_IDLE_NO_BROWSER: '1' });
  assert.equal(result.code, 1);
  assert.match(result.output, /fedcba9876543210/);
  assert.equal((await fetch(base + '/__company_idle/status')).status, 200);
});

test('Windows manager gives explicit guidance for a numerically unsupported Node version', { skip: process.platform !== 'win32' }, async t => {
  const { root } = await fixture(t);
  const fakeDirectory = path.join(root, '..', 'old-node-test-only');
  await mkdir(fakeDirectory);
  await writeFile(path.join(fakeDirectory, 'node.cmd'), '@echo off\r\necho v21.9.0\r\n');
  const result = await runPowerShell(['-File', path.resolve('scripts/manage-server.ps1'), '-Action', 'Start'], { ...process.env, PATH: fakeDirectory + path.delimiter + process.env.PATH, COMPANY_IDLE_NO_BROWSER: '1' });
  assert.equal(result.code, 1);
  assert.match(result.output, /21\.9\.0/);
  assert.match(result.output, /22\.13/);
});

test('Windows ZIP verification checks actual entry hashes and detects archive tampering', { skip: process.platform !== 'win32' }, async t => {
  const { root } = await fixture(t);
  const stage = path.join(root, '..', 'package-fixture');
  await mkdir(stage);
  const payload = Buffer.from('test-only independent package content');
  await writeFile(path.join(stage, 'readme.txt'), payload);
  await writeFile(path.join(stage, 'package-contents.json'), JSON.stringify({ schema: 1, build: '0123456789abcdef', files: { 'readme.txt': { bytes: payload.length, sha256: createHash('sha256').update(payload).digest('hex') } } }));
  const archive = path.join(stage, '..', 'fixture.zip');
  const literal = value => "'" + value.replaceAll("'", "''") + "'";
  const command = `$ErrorActionPreference='Stop'; Compress-Archive -LiteralPath @(${literal(path.join(stage, 'readme.txt'))},${literal(path.join(stage, 'package-contents.json'))}) -DestinationPath ${literal(archive)}`;
  assert.equal((await runPowerShell(['-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')])).code, 0);
  const reportPath = path.join(stage, '..', 'report.json');
  const resultPath = path.join(stage, '..', 'result.json');
  await writeFile(reportPath, JSON.stringify({ archive, build: '0123456789abcdef', sha256: createHash('sha256').update(await readFile(archive)).digest('hex') }));
  async function verify() {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['scripts/verify-package.mjs', reportPath, resultPath], { windowsHide: true });
      child.on('error', reject); child.on('close', resolve);
    });
  }
  assert.equal(await verify(), 0);
  assert.equal(JSON.parse(await readFile(resultPath, 'utf8')).checkedFiles, 1);
  await writeFile(archive, Buffer.from('damaged test fixture'));
  assert.equal(await verify(), 1);
});

test('standalone packaging preserves nested Unicode file bytes with forward-slash ZIP entries', { skip: process.platform !== 'win32' }, async t => {
  const { root } = await fixture(t);
  const checkout = path.join(root, '..', "한글 '패키지 경로");
  const nestedName = 'dist/assets/한글/nested.bin';
  const payload = Buffer.from(Array.from({ length: 256 }, (_, index) => index));
  await mkdir(path.join(checkout, 'dist/assets/한글'), { recursive: true });
  await mkdir(path.join(checkout, 'scripts'));
  await writeFile(path.join(checkout, nestedName), payload);
  await writeFile(path.join(checkout, 'dist/index.html'), '<!doctype html><title>company-idle-game</title>');
  await writeFile(path.join(checkout, 'dist/offline-manifest.json'), JSON.stringify({ version: '0123456789abcdef', files: ['index.html', 'assets/한글/nested.bin'] }));
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ version: '9.8.7' }));
  for (const filename of ['serve-static.mjs', 'play-built.ps1', 'manage-server.ps1']) await cp(path.join('scripts', filename), path.join(checkout, 'scripts', filename));
  for (const filename of ['stop.cmd', 'status.cmd']) await cp(filename, path.join(checkout, filename));
  const run = (script, args = [], cwd = process.cwd()) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.resolve(script), ...args], { cwd, windowsHide: true });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk.toString(); });
    child.stderr.on('data', chunk => { output += chunk.toString(); });
    child.on('error', reject); child.on('close', code => resolve({ code, output }));
  });
  const packaged = await run('scripts/package-game.mjs', [], checkout);
  assert.equal(packaged.code, 0, packaged.output);
  const reportPath = path.join(checkout, 'output/game/package-report.json');
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  const manifest = JSON.parse(await readFile(path.join(report.staged, 'package-contents.json'), 'utf8'));
  assert.deepEqual(manifest.files[nestedName], { bytes: payload.length, sha256: createHash('sha256').update(payload).digest('hex') });
  const resultPath = path.join(checkout, 'output/game/package-validation.json');
  const verified = await run('scripts/verify-package.mjs', [reportPath, resultPath]);
  assert.equal(verified.code, 0, verified.output);
  assert.equal(JSON.parse(await readFile(resultPath, 'utf8')).checkedFiles, Object.keys(manifest.files).length);
  const extracted = path.join(checkout, 'extracted');
  const literal = value => "'" + value.replaceAll("'", "''") + "'";
  const inspect = String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::OpenRead(${literal(report.archive)})
try { @($zip.Entries | ForEach-Object { $_.FullName }) | ConvertTo-Json -Compress }
finally { $zip.Dispose() }
[IO.Compression.ZipFile]::ExtractToDirectory(${literal(report.archive)},${literal(extracted)})
`;
  const inspected = await runPowerShell(['-EncodedCommand', Buffer.from(inspect, 'utf16le').toString('base64')]);
  assert.equal(inspected.code, 0, inspected.output);
  const names = JSON.parse(inspected.output.trim());
  assert.ok(names.includes(nestedName));
  assert.ok(names.every(name => !name.includes('\\') && !name.startsWith('/') && !name.split('/').includes('..')));
  assert.deepEqual(await readFile(path.join(extracted, nestedName)), payload);
  assert.match(await readFile(path.join(extracted, '실행안내.txt'), 'utf8'), /회사키우기 9\.8\.7/);
  assert.match(await readFile(path.join(extracted, '실행안내.txt'), 'utf8'), /압축을 풀고 play\.cmd/);
  // A raw backslash entry must still be refused even with a fresh archive hash.
  const poison = String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::Open(${literal(report.archive)},[IO.Compression.ZipArchiveMode]::Update)
try { $null=$zip.CreateEntry('dist\unsafe.txt') } finally { $zip.Dispose() }
`;
  assert.equal((await runPowerShell(['-EncodedCommand', Buffer.from(poison, 'utf16le').toString('base64')])).code, 0);
  report.sha256 = createHash('sha256').update(await readFile(report.archive)).digest('hex');
  await writeFile(reportPath, JSON.stringify(report));
  const rejected = await run('scripts/verify-package.mjs', [reportPath, resultPath]);
  assert.equal(rejected.code, 1);
  assert.match(rejected.output, /UNSAFE_PACKAGE_PATH/);
});
