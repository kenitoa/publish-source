import { test, expect } from '@playwright/test';
import type { Page, TestInfo } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseMoney } from '../../src/presentation/format';

const menu = ['사무실', '부서', '직원', '제품', '계약', '연구', '주식', '목표', '기록', '이벤트', '꾸미기', '지사', '설정'];

async function enterCompany(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '회사 설립', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '회사 설립', exact: true }).click();
  await expect(page.locator('.game-app')).toBeVisible();
  await expect(page.locator('.office-scene canvas')).toBeVisible();
}

async function navigate(page: Page, label: string) {
  if (await page.locator('.sidebar').isVisible()) await page.locator('.sidebar').getByRole('button', { name: label, exact: true }).click();
  else {
    await page.getByRole('button', { name: '더 보기', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
  }
  if (label === '사무실') await expect(page.locator('.office-scene canvas')).toBeVisible();
  else await expect(page.locator('.page-heading h2')).toHaveText(label);
}

async function cash(page: Page): Promise<bigint> {
  const value = await page.locator('.hud-finances > div').first().locator('strong').getAttribute('title');
  const parsed = parseMoney((value ?? '').replaceAll(',', '').replace(/\s*C$/, ''));
  if (parsed === null) throw new Error(`회사 자금을 읽을 수 없습니다: ${value}`);
  return BigInt(parsed);
}

async function grant(page: Page) {
  await page.getByRole('button', { name: '지원금 수령', exact: true }).click();
  await expect(page.getByRole('button', { name: '지원금 수령', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^매니저 채용/ })).toBeEnabled();
}

async function hireCoordinator(page: Page) {
  await grant(page);
  await page.getByRole('button', { name: /^매니저 채용/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('.cost-review strong')).toHaveText('120 C');
  await page.getByRole('button', { name: '확인', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.focus-button')).toBeEnabled();
}

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}

async function screenshot(page: Page, info: TestInfo, name: string) {
  const directory = path.resolve('output/game/screenshots');
  await mkdir(directory, { recursive: true });
  const dismiss = page.getByRole('button', { name: '알림 닫기', exact: true }); if (await dismiss.isVisible()) await dismiss.click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(directory, `${info.project.name}-${name}.png`), fullPage: false });
  await page.screenshot({ path: path.join(directory, `${info.project.name}-${name}-full.png`), fullPage: true });
}

test.beforeEach(async ({ page }) => enterCompany(page));

test('지원금 한 번, 매니저 확정 비용, 1초 생산과 복귀 보존', async ({ page }, info) => {
  const original = await cash(page);
  expect(original).toBeGreaterThanOrEqual(20_000n);
  await grant(page);
  const afterGrant = await cash(page);
  expect(afterGrant).toBeGreaterThanOrEqual(original + 4_000n);
  expect(afterGrant).toBeLessThan(original + 5_000n);
  await page.getByRole('button', { name: /^매니저 채용/ }).click();
  await expect(page.locator('.cost-review strong')).toHaveText('120 C');
  await page.getByRole('button', { name: '확인', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const afterHire = await cash(page);
  expect(afterHire).toBeGreaterThanOrEqual(afterGrant - 12_000n);
  expect(afterHire).toBeLessThan(afterGrant - 11_000n);
  await expect.poll(() => cash(page)).toBeGreaterThan(afterHire);
  await expect.poll(() => page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.office-scene canvas');
    if (!canvas) return 0;
    const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!data) return 0;
    let painted = 0; for (let index = 3; index < data.length; index += 4096) if ((data[index] ?? 0) > 0) painted++;
    return painted;
  })).toBeGreaterThan(40);
  await noHorizontalOverflow(page); await screenshot(page, info, 'home');
  await navigate(page, '설정'); await page.getByRole('button', { name: '지금 저장', exact: true }).click();
  await expect(page.locator('.toast.success')).toBeVisible();
  await page.reload(); await expect(page.locator('.game-app')).toBeVisible();
  await expect(page.getByRole('button', { name: '회사 설립', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '지원금 수령', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^매니저 채용/ })).toHaveCount(0);
  expect(await cash(page)).toBeGreaterThanOrEqual(afterHire);
});

test('경제 모달은 취소에 초점을 두며 Escape는 구매하지 않는다', async ({ page }) => {
  await grant(page); const before = await cash(page);
  await page.getByRole('button', { name: /^매니저 채용/ }).click();
  await expect(page.getByRole('button', { name: '창 닫기', exact: true })).toBeFocused();
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await cash(page)).toBeGreaterThanOrEqual(before);
  await expect(page.getByRole('button', { name: /^매니저 채용/ })).toBeVisible();
  const focusable = await page.evaluate(() => { const element = document.activeElement; return element instanceof HTMLElement && element.tagName === 'BUTTON' ? element.textContent : ''; });
  expect(focusable).toContain('매니저 채용');
});

test('전체 13개 메뉴와 빈 상태를 실제로 열 수 있다', async ({ page }, info) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  for (const label of menu) { await navigate(page, label); await noHorizontalOverflow(page); }
  expect(errors).toEqual([]);
  await navigate(page, '사무실'); await screenshot(page, info, 'initial-home');
});

test('직원 제품 연구 기록은 6개씩 검색 정렬 후 첫 페이지로 돌아간다', async ({ page }, info) => {
  await navigate(page, '직원'); await expect(page.locator('.staff-card')).toHaveCount(6);
  await page.locator('.pagination').getByRole('button', { name: '다음', exact: true }).click();
  await expect(page.locator('.pagination span')).toHaveText('2 / 2');
  await page.getByRole('button', { name: '영업', exact: true }).click();
  await expect(page.locator('.staff-card')).toHaveCount(4); await expect(page.locator('.pagination span')).toHaveText('1 / 1');
  await page.locator('.catalog-toolbar input').fill('존재하지 않는 직원'); await expect(page.locator('.staff-card')).toHaveCount(0);
  await expect(page.getByText('검색 결과 없음', { exact: true })).toBeVisible();
  await navigate(page, '제품'); await expect(page.locator('.item-card')).toHaveCount(6);
  await page.locator('.pagination').getByRole('button', { name: '다음', exact: true }).click();
  await expect(page.locator('.pagination span')).toHaveText('2 / 2');
  await page.locator('.catalog-toolbar select').selectOption('name'); await expect(page.locator('.pagination span')).toHaveText('1 / 2');
  await page.locator('.item-card').first().click(); await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('heading', { name: '제품 1개에 필요한 작업', exact: true })).toBeVisible(); await page.keyboard.press('Escape');
  await navigate(page, '연구'); await expect(page.locator('.item-card')).toHaveCount(6);
  await page.locator('.pagination').getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('.catalog-toolbar select').selectOption('name'); await expect(page.locator('.pagination span')).toHaveText('1 / 2');
  await navigate(page, '기록'); await page.getByRole('button', { name: '전체 기록', exact: true }).click();
  await expect(page.locator('.scene-card')).toHaveCount(6); await page.locator('.pagination').getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('.catalog-toolbar input').fill(''); await page.locator('.catalog-toolbar select').selectOption('name');
  await expect(page.locator('.pagination span')).toContainText('1 /'); await screenshot(page, info, 'archive');
});

test('목표 147개는 고정 하나를 유지하고 관련 조건을 읽을 수 있다', async ({ page }) => {
  await navigate(page, '목표'); await page.getByRole('button', { name: '전체', exact: true }).click();
  await expect(page.locator('.goal-card')).toHaveCount(6);
  await expect(page.getByText(/147 달성/)).toBeVisible();
  await page.locator('.goal-card').nth(0).getByRole('button', { name: '고정하기', exact: true }).click();
  await expect(page.locator('.goal-card-top .teal')).toHaveCount(1);
  await page.locator('.goal-card').nth(1).getByRole('button', { name: '고정하기', exact: true }).click();
  await expect(page.locator('.goal-card-top .teal')).toHaveCount(1);
  await page.locator('.goal-card').nth(1).getByRole('button', { name: '조건·도움말', exact: true }).click();
  await expect(page.getByRole('dialog').locator('.conditions')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('heading', { name: '진행 방법', exact: true })).toBeVisible();
});
test('완료한 미수령 보상은 기본 목표 화면에서 바로 찾을 수 있다',async({page})=>{
  await hireCoordinator(page);await navigate(page,'목표');
  await expect(page.getByRole('button',{name:'지금 할 목표',exact:true})).toHaveAttribute('aria-pressed','true');
  const reward=page.getByRole('button',{name:'보상 받기',exact:true}).first();await expect(reward).toBeVisible();await reward.click();
  await expect(page.locator('.toast.success')).toBeVisible();
});

test('잘못된 입력 금액을 승인하지 않고 시장 주문은 총비용을 확인한다', async ({ page }) => {
  await navigate(page, '주식'); await page.getByLabel('승인할 예산 (C)', { exact: true }).fill('1.001');
  await expect(page.getByRole('button', { name: '예산 승인', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '가상 연습 계좌', exact: true }).click();
  await page.locator('.stock-card').first().click();
  await page.getByLabel('수량 (주)', { exact: true }).fill('1.5'); await expect(page.getByRole('button', { name: '주문 확인', exact: true })).toBeDisabled();
  await page.getByLabel('수량 (주)', { exact: true }).fill('1'); await page.getByRole('button', { name: '주문 확인', exact: true }).click();
  await expect(page.getByRole('dialog').last().getByText('수수료', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog').last().getByText('지불 총액', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
});

test('200% 글자에서도 핵심 화면과 키보드 조작을 유지한다', async ({ page }, info) => {
  await page.evaluate(() => { document.documentElement.style.fontSize = '28px'; });
  for (const label of ['사무실', '직원', '제품', '목표', '설정']) { await navigate(page, label); await noHorizontalOverflow(page); }
  await page.getByRole('checkbox', { name: '동작 줄이기', exact: true }).check();
  await expect(page.locator('.game-app')).toHaveClass(/reduce-motion/);
  await page.getByRole('checkbox', { name: '높은 대비', exact: true }).check();
  await expect(page.locator('.game-app')).toHaveClass(/high-contrast/);
  await screenshot(page, info, 'text-200-settings');
});

test('백업 다운로드와 유효 파일 복구, 잘못된 가져오기는 회사를 보존한다', async ({ page }) => {
  await hireCoordinator(page); await navigate(page, '설정');
  const name = await page.locator('.company-heading h1').innerText();
  const downloadPromise = page.waitForEvent('download'); await page.getByRole('button', { name: '저장 파일 내보내기', exact: true }).click();
  const download = await downloadPromise; const file = await download.path(); expect(file).not.toBeNull();
  const backup = await readFile(file!); const decoded: unknown = JSON.parse(backup.toString('utf8')); expect(typeof decoded).toBe('object');
  await page.locator('input[type="file"]').setInputFiles({ name: 'invalid-company.json', mimeType: 'application/json', buffer: Buffer.from('{"invalid":true}') });
  await page.getByRole('button', { name: '확인', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expect(page.locator('.company-heading h1')).toHaveText(name); await page.keyboard.press('Escape');
  await page.getByRole('textbox', { name: /^회사 이름/ }).fill('복구 확인 회사'); await page.getByRole('button', { name: '회사명 저장', exact: true }).click();
  await expect(page.locator('.company-heading h1')).toHaveText('복구 확인 회사');
  await page.locator('input[type="file"]').setInputFiles({ name: 'valid-company.json', mimeType: 'application/json', buffer: backup });
  await page.getByRole('button', { name: '확인', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0); await expect(page.locator('.company-heading h1')).toHaveText(name);
  await navigate(page,'설정');await expect(page.getByRole('textbox',{name:/^회사 이름/})).toHaveValue(name);
  await page.reload(); await expect(page.locator('.company-heading h1')).toHaveText(name);await expect(page).toHaveURL(/#\/settings$/);await navigate(page,'사무실'); await expect(page.locator('.focus-button')).toBeEnabled();
});

test('회사 삭제는 회사명과 별도 확인 문구를 모두 요구한다', async ({ page }) => {
  await navigate(page, '설정'); const name = await page.locator('.company-heading h1').innerText();
  const deletion = page.getByRole('button', { name: '회사 기록 삭제', exact: true }); await expect(deletion).toBeDisabled();
  await page.getByLabel(`삭제하려면 회사 이름 ‘${name}’을 입력하세요`, { exact: true }).fill(name);
  await expect(deletion).toBeDisabled();
  await page.getByLabel('확인 문구 ‘기존 회사 삭제’를 입력하세요', { exact: true }).fill('잘못된 문구'); await expect(deletion).toBeDisabled();
  await page.getByLabel('확인 문구 ‘기존 회사 삭제’를 입력하세요', { exact: true }).fill('기존 회사 삭제'); await expect(deletion).toBeEnabled();
  await deletion.click(); await expect(page.getByRole('dialog')).toBeVisible(); await page.keyboard.press('Escape');
  await expect(page.locator('.company-heading h1')).toHaveText(name);
});

test('두 창에서는 한 창만 회사를 쓰고 다른 창은 읽기 모드이다', async ({ page, context }) => {
  await hireCoordinator(page); const reader = await context.newPage(); await reader.goto('/');
  await expect(reader.locator('.game-app')).toBeVisible();
  await expect(reader.locator('.game-body').getByText('다른 창에서 운영 중입니다. 이 창은 읽기 전용입니다.', { exact: true })).toBeVisible();
  await expect(reader.locator('.focus-button')).toBeDisabled();
  await page.close(); await reader.getByRole('button', { name: '운영 이어받기', exact: true }).click();
  await expect(reader.locator('.game-body').getByText('다른 창에서 운영 중입니다. 이 창은 읽기 전용입니다.', { exact: true })).toHaveCount(0, { timeout: 25_000 });
  await expect(reader.locator('.focus-button')).toBeEnabled();
  const before = await cash(reader); await expect.poll(() => cash(reader)).toBeGreaterThan(before);
});

test('배포 빌드 전체 캐시 완료 후 오프라인 새로고침으로 재개한다', async ({ page, context }, info) => {
  test.setTimeout(180_000);
  await hireCoordinator(page); const name = await page.locator('.company-heading h1').innerText();
  const response = await page.request.get('/offline-manifest.json'); expect(response.ok()).toBe(true);
  const manifest: unknown = await response.json();
  if (!manifest || typeof manifest !== 'object' || !('files' in manifest) || !Array.isArray(manifest.files) || !manifest.files.every((file: unknown) => typeof file === 'string')) throw new Error('배포 오프라인 manifest가 올바르지 않습니다.');
  const files: string[] = manifest.files;
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(async files => {
    const results = await Promise.all(files.map(file => caches.match(new URL(file, location.origin + '/').href)));
    return results.filter(Boolean).length;
  }, files), { timeout: 120_000, intervals: [1000, 2000] }).toBe(files.length);
  await navigate(page, '설정'); await page.getByRole('button', { name: '지금 저장', exact: true }).click(); await expect(page.locator('.toast.success')).toBeVisible();
  await context.setOffline(true); await page.reload();
  await expect(page.locator('.company-heading h1')).toHaveText(name);await expect(page).toHaveURL(/#\/settings$/);await navigate(page,'사무실'); await expect(page.locator('.office-scene canvas')).toBeVisible();
  await noHorizontalOverflow(page); await screenshot(page, info, 'offline-home');
  await context.setOffline(false);
});
