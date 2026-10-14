import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';

test.use({ serviceWorkers: 'allow' });
test('two real runtime shells update only after confirmed save and the new controller activates', async ({ page }) => {
  test.setTimeout(180000);
  const prefix = path.join(os.tmpdir(), 'company-idle-update-'); const directory = await mkdtemp(prefix);
  const resolvedTestDirectory = path.resolve(directory);
  if (!resolvedTestDirectory.startsWith(path.resolve(prefix))) throw new Error('UPDATE_TEST_DIRECTORY_OUTSIDE_WORKSPACE');
  const first = path.join(directory, 'first'); const second = path.join(directory, 'second');
  let active = first;
  const server = createServer(async (request, response) => {
    try {
      const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
      const target = path.resolve(active, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!target.startsWith(active + path.sep)) { response.writeHead(403).end(); return; }
      const bytes = await readFile(target); const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
      response.writeHead(200, { 'Content-Type': mime[path.extname(target)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(bytes);
    } catch { response.writeHead(404).end(); }
  });
  try {
    await cp(path.resolve('dist'), first, { recursive: true }); await cp(first, second, { recursive: true });
    const original = JSON.parse(await readFile(path.join(first, 'offline-manifest.json'), 'utf8')) as { version: string; files: string[] };
    const html = await readFile(path.join(second, 'index.html'), 'utf8');
    await writeFile(path.join(second, 'index.html'), html.replace('</head>', '<meta name="company-update-test" content="second-runtime" /></head>'));
    const digest = createHash('sha256'); for (const file of original.files) { digest.update(file); digest.update(await readFile(path.join(second, file))); }
    const nextVersion = digest.digest('hex').slice(0, 16); expect(nextVersion).not.toBe(original.version);
    await writeFile(path.join(second, 'offline-manifest.json'), JSON.stringify({ version: nextVersion, files: original.files }));
    await writeFile(path.join(second, 'sw.js'), (await readFile(path.join(second, 'sw.js'), 'utf8')).replaceAll(original.version, nextVersion));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address(); if (!address || typeof address === 'string') throw new Error('UPDATE_TEST_ADDRESS_MISSING');
    await page.goto(`http://127.0.0.1:${address.port}/`); await page.getByRole('button', { name: '새 회사 시작', exact: true }).click();
    await expect(page.locator('.game-app')).toBeVisible(); await page.evaluate(() => { location.hash = '#/settings'; });
    await expect(page.getByText(/모든 파일 준비 완료/)).toBeVisible({ timeout: 120000 });
    await page.getByRole('textbox', { name: /^회사 이름/ }).fill('버전 이전 확인'); await page.getByRole('button', { name: '회사 이름 확인하고 저장', exact: true }).click();
    await expect(page.locator('.company-heading h1')).toHaveText('버전 이전 확인');
    active = second; await page.getByRole('button', { name: '새 버전 확인', exact: true }).click();
    const update = page.getByRole('button', { name: '지금 저장하고 업데이트 적용', exact: true }); await expect(update).toBeVisible({ timeout: 60000 });
    expect(await page.locator('meta[name="company-update-test"]').count()).toBe(0);
    const download = page.waitForEvent('download'); await update.click(); await download;
    await expect(page.locator('meta[name="company-update-test"]')).toHaveAttribute('content', 'second-runtime', { timeout: 30000 });
    await expect(page.locator('.company-heading h1')).toHaveText('버전 이전 확인');
    await expect(page.locator('.runtime-facts')).toContainText(nextVersion);
    await expect(page.getByText(/모든 파일 준비 완료/)).toBeVisible();
    expect(await readdir(directory)).toEqual(expect.arrayContaining(['first', 'second']));
  } finally {
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));
    // Immutable, absolute mkdtemp path checked against the test workspace above.
    await rm(resolvedTestDirectory, { recursive: true, force: true });
  }
});
