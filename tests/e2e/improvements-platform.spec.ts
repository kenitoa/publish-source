import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { readBackup } from '../../src/infrastructure/codec';
declare global { interface Window { audioContexts?: AudioContext[]; audioGains?: GainNode[] } }

async function enter(page: Page) {
  await page.goto('/'); await page.getByRole('button', { name: '새 회사 시작', exact: true }).click();
  await expect(page.locator('.game-app')).toBeVisible();
}
async function screen(page: Page, id: string) {
  await page.evaluate(value => { location.hash = `#/${value}`; }, id);
  await expect(page.locator('#game-main')).toBeFocused();
}

test.describe('browser services and safe presentation recovery', () => {
  test.use({ serviceWorkers: 'block' });

  test('denied persistence still saves and diagnostics omit company and wallet contents', async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(navigator.storage, 'persist', { value: async () => false }); Object.defineProperty(navigator.storage, 'persisted', { value: async () => false }); });
    await enter(page); await screen(page, 'settings');
    await page.getByRole('button', { name: '지속 저장 요청', exact: true }).click();
    await expect(page.getByText('일반 브라우저 저장 · 자동 제거 가능', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '지금 저장', exact: true }).click();
    await expect(page.locator('.toast.success')).toContainText('확정 저장');
    const pending = page.waitForEvent('download'); await page.getByRole('button', { name: '지원용 진단 파일 내보내기', exact: true }).click();
    const file = await (await pending).path(); if (!file) throw new Error('DIAGNOSTIC_DOWNLOAD_MISSING');
    const raw = await readFile(file, 'utf8'); const diagnostic = JSON.parse(raw) as Record<string, unknown>;
    expect(diagnostic.format).toBe('company-idle-diagnostics');
    expect(raw).not.toContain('작은약속'); expect(raw).not.toContain('cashMinor'); expect(raw).not.toContain('rngState'); expect(raw).not.toContain('"payload":'); expect(raw).not.toContain('token');
    await page.reload(); await expect(page.locator('.company-heading h1')).toHaveText('작은약속');
  });

  test('first unmute starts audio and music and effects channels are independent', async ({ page }) => {
    await page.addInitScript(() => {
      const Base = window.AudioContext;
      const probe = window;
      probe.audioContexts = []; probe.audioGains = [];
      window.AudioContext = class extends Base {
        constructor(options?: AudioContextOptions) { super(options); probe.audioContexts?.push(this); }
        override createGain(): GainNode { const node = super.createGain(); probe.audioGains?.push(node); return node; }
      };
    });
    await enter(page); await screen(page, 'settings');
    await page.getByRole('checkbox', { name: '음소거', exact: true }).uncheck();
    await expect.poll(() => page.evaluate(() => window.audioContexts?.[0]?.state)).toBe('running');
    const slider = page.getByRole('slider', { name: '음악 크기', exact: true }); await slider.focus(); await slider.press('Home');
    await expect(slider).toHaveValue('0');
    await expect.poll(() => page.evaluate(() => window.audioGains?.[1]?.gain.value)).toBeLessThan(.01);
    expect(await page.evaluate(() => window.audioGains?.[2]?.gain.value)).toBeGreaterThan(.9);
    await page.getByRole('checkbox', { name: '음소거', exact: true }).check();
    await expect.poll(() => page.evaluate(() => window.audioGains?.[0]?.gain.value)).toBeLessThan(.001);
  });

  test('reduced motion keeps the office static between visual changes', async ({ page }) => {
    await enter(page); await screen(page, 'settings');
    await page.getByRole('checkbox', { name: '동작 줄이기', exact: true }).check(); await screen(page, 'home');
    const canvas = page.locator('.office-scene canvas');
    await expect.poll(() => canvas.getAttribute('data-redraw-count')).not.toBeNull();
    await page.waitForTimeout(800); const before = Number(await canvas.getAttribute('data-redraw-count'));
    await page.waitForTimeout(600); const after = Number(await canvas.getAttribute('data-redraw-count'));
    expect(after - before).toBeLessThanOrEqual(1);
    await expect(page.locator('.game-app')).toBeVisible();
  });

  test('a missing office image provides retry while the saved company remains intact', async ({ page }) => {
    await page.route('**/game-assets/OFF01_SHELL.webp', route => route.fulfill({ status: 404, body: 'missing' }));
    await enter(page); await expect(page.locator('.scene-load-notice')).toContainText('회사 운영과 저장은 계속됩니다');
    await page.unroute('**/game-assets/OFF01_SHELL.webp');
    await page.getByRole('button', { name: '그림 다시 불러오기', exact: true }).click();
    await expect(page.locator('.scene-load-notice')).toHaveCount(0); await screen(page, 'settings');
    await page.getByRole('button', { name: '지금 저장', exact: true }).click(); await expect(page.locator('.toast.success')).toContainText('확정 저장');
  });

  test('a presentation exception shows recovery and exports a valid preserved backup', async ({ page }) => {
    await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = (() => { throw new Error('INJECTED_RENDER_FAILURE_private_company_text'); }) as typeof HTMLCanvasElement.prototype.getContext; });
    await page.goto('/'); await page.getByRole('button', { name: '새 회사 시작', exact: true }).click();
    await expect(page.getByRole('heading', { name: '화면을 다시 열 수 있어요', exact: true })).toBeVisible();
    const pending = page.waitForEvent('download'); await page.getByRole('button', { name: '보존된 회사 백업', exact: true }).click();
    const file = await (await pending).path(); if (!file) throw new Error('RECOVERY_BACKUP_MISSING');
    const saved = await readBackup(await readFile(file, 'utf8')) as { schemaVersion: number; progress: { companyName: string } };
    expect(saved.schemaVersion).toBe(2); expect(saved.progress.companyName).toBe('작은약속');
    const diagnosticDownload = page.waitForEvent('download'); await page.getByRole('button', { name: '지원 정보 저장', exact: true }).click();
    const diagnosticFile = await (await diagnosticDownload).path(); if (!diagnosticFile) throw new Error('RECOVERY_DIAGNOSTIC_MISSING');
    const diagnostic = await readFile(diagnosticFile, 'utf8'); expect(diagnostic).toContain('RENDER_FAILED'); expect(diagnostic).not.toContain('private_company_text');
  });
});

test.describe('truthful offline readiness', () => {
  test('all cached files are ready in the UI before an offline reopen', async ({ page, context }) => {
    test.setTimeout(180000); await enter(page); await screen(page, 'settings');
    await expect(page.getByText(/모든 파일 준비 완료/)).toBeVisible({ timeout: 120000 });
    const versionText = await page.locator('.runtime-facts').innerText(); expect(versionText).toMatch(/[a-f0-9]{16}/);
    await page.getByRole('button', { name: '지금 저장', exact: true }).click();
    await context.setOffline(true); await page.reload(); await expect(page.locator('.company-heading h1')).toHaveText('작은약속');
    await expect(page.getByText(/모든 파일 준비 완료/)).toBeVisible(); await context.setOffline(false);
  });
});
