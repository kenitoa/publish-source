import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createBackup, deserializeExact, readBackup, serializeExact } from '../../src/infrastructure/codec';
import type { GameState, LegacyGameState } from '../../src/domain/game';
import { money, parseMoney } from '../../src/presentation/format';
import type { InvestmentAccount } from '../../src/domain/market';

type TestSaveState = GameState | LegacyGameState;

test.use({serviceWorkers:'block'});
test.beforeEach(async({page})=>{page.setDefaultTimeout(20_000);});
function assertGameState(value:unknown):asserts value is TestSaveState {
  // Node narrows the already tested real-play fixture. The actual browser import
  // executes the complete economic/goal validator before committing this file.
  if(value===null||typeof value!=='object'||Array.isArray(value))throw new Error('정상 게임 백업 객체가 없습니다.');
  const data=value as Record<string,unknown>;
  if(!((data.schemaVersion===1&&data.contentVersion==='1.0'&&data.economyVersion==='1.0')||(data.schemaVersion===2&&data.contentVersion==='1.1'&&data.economyVersion==='1.1'))||data.company===null||typeof data.company!=='object'||typeof data.market!=='object'||data.market===null)throw new Error('정상 게임 백업 형식이 아닙니다.');
}
const tradeFeeMinor=(notional:bigint):bigint=>(notional+99n)/100n;
const reservedCashMinor=(account:InvestmentAccount):bigint=>account.orders.filter(order=>order.side==='BUY'&&['OPEN','PARTIAL'].includes(order.status)).reduce((sum,order)=>sum+order.reservedCashMinor,0n);

async function navigate(page: Page, label: string) {
  if (await page.locator('.sidebar').isVisible()) await page.locator('.sidebar').getByRole('button', { name: label, exact: true }).click();
  else { await page.getByRole('button', { name: '더 보기', exact: true }).click(); await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click(); }
  await expect(page.locator('.page-heading h2')).toHaveText(label);
}

async function restoreCanonicalFixture(page: Page): Promise<TestSaveState> {
  const state = deserializeExact(await readFile('tests/fixtures/campaign-endgame.json', 'utf8'));
  assertGameState(state);
  const economy = serializeExact({ company: state.company, market: state.market, progress: state.progress, meta: state.meta, events: state.events });
  state.clock.wallAnchorMs = Date.now();
  assertGameState(state);
  expect(serializeExact({ company: state.company, market: state.market, progress: state.progress, meta: state.meta, events: state.events })).toBe(economy);
  const backup = await createBackup(state);
  await page.goto('/');
  const moduleSrc=await page.locator('script[type="module"][src]').first().getAttribute('src');
  test.info().annotations.push({type:'loaded-runtime-module',description:moduleSrc??'module src가 없습니다.'});
  await test.info().attach('loaded-runtime-module',{body:JSON.stringify({moduleSrc,viewport:page.viewportSize(),fixtureMutation:['clock.wallAnchorMs'],economicGoalAndRngMutation:false}),contentType:'application/json'});
  await page.getByRole('button', { name: '새 회사 시작', exact: true }).click();
  await expect(page.locator('.game-app')).toBeVisible(); await navigate(page, '설정과 저장');
  await page.locator('input[type="file"]').setInputFiles({ name: 'canonical-campaign-endgame.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
  await page.getByRole('button', { name: '확인하고 진행', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.company-heading h1')).toHaveText(state.progress.companyName);
  await expect(page.locator('.company-heading .eyebrow')).toContainText('ACT 6');
  await expect(page.locator('.runtime-error')).toHaveCount(0);
  return state;
}

async function exportCurrent(page: Page): Promise<TestSaveState> {
  await navigate(page, '설정과 저장');
  const downloadPromise = page.waitForEvent('download'); await page.getByRole('button', { name: '저장 파일 내보내기', exact: true }).click();
  const download = await downloadPromise; const filename = await download.path(); if (!filename) throw new Error('정상 백업 다운로드 경로가 없습니다.');
  const state = await readBackup(await readFile(filename, 'utf8')); assertGameState(state); return state;
}

async function tradeReviewValue(page: Page, label: string): Promise<bigint> {
  const row = page.getByRole('dialog').last().locator('.trade-review > div').filter({ has: page.getByText(label, { exact: true }) });
  const value = (await row.locator('dd').innerText()).replaceAll(',', '').replace(/\s*C$/, ''); const parsed = parseMoney(value);
  if (parsed === null) throw new Error(`주문 금액을 읽을 수 없습니다: ${label}`); return BigInt(parsed);
}

async function openFirstStock(page: Page) { await page.locator('.stock-card').first().click(); await expect(page.getByRole('dialog')).toHaveCount(1); }
async function confirmOrder(page: Page) { await page.getByRole('button', { name: '확인하고 진행', exact: true }).click(); await expect(page.getByRole('dialog')).toHaveCount(1); }

test('정상 완주 파일 복구 후 실전 매수·매도 수수료와 현금 원장이 일치한다', async ({ page }) => {
  const fixture = await restoreCanonicalFixture(page);
  await navigate(page, '가상 거래소'); await expect(page.getByText('본업을 먼저 탄탄하게 준비해요', { exact: true })).toHaveCount(0);
  const price = fixture.market.issuers.LIFE.priceMinor; const fee = tradeFeeMinor(price);
  const requiredBudget = (price + fee) * 10000n / 4000n + 1n;
  const budget = requiredBudget > 100000n ? requiredBudget : 100000n;
  await page.getByLabel('승인할 예산 (C)', { exact: true }).fill(money(budget).replace(/ C$/, '').replaceAll(',', ''));
  await page.getByRole('button', { name: '예산 승인', exact: true }).click();
  await page.getByRole('button', { name: '확인하고 진행', exact: true }).click(); await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.stat-grid .stat').first().locator('strong')).toHaveText(money(budget));
  await openFirstStock(page); await page.getByLabel('수량 (주)', { exact: true }).fill('1'); await page.getByRole('button', { name: '주문 내용을 확인하기', exact: true }).click();
  const buyPrice = await tradeReviewValue(page, '확인 시세'); const buyFee = await tradeReviewValue(page, '수수료');
  expect(buyFee).toBe(tradeFeeMinor(buyPrice)); expect(await tradeReviewValue(page, '지불 총액')).toBe(buyPrice + buyFee);
  await confirmOrder(page); await expect(page.getByRole('dialog').getByText('1주', { exact: true })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: '매도', exact: true }).click(); await page.getByRole('button', { name: '주문 내용을 확인하기', exact: true }).click();
  const sellPrice = await tradeReviewValue(page, '확인 시세'); const sellFee = await tradeReviewValue(page, '수수료');
  expect(sellFee).toBe(tradeFeeMinor(sellPrice)); expect(await tradeReviewValue(page, '수령 예상')).toBe(sellPrice - sellFee);
  await confirmOrder(page); await expect(page.getByRole('dialog').getByText('0주', { exact: true })).toBeVisible(); await page.keyboard.press('Escape');
  await expect(page.locator('.stat-grid .stat').first().locator('strong')).toHaveText(money(budget - buyPrice - buyFee + sellPrice - sellFee));
  const saved = await exportCurrent(page); const account = saved.market.realAccount;
  const buy = account.ledger.find(entry => entry.kind === 'BUY' && entry.symbol === 'LIFE'); const sell = account.ledger.find(entry => entry.kind === 'SELL' && entry.symbol === 'LIFE');
  expect(buy?.feeMinor).toBe(buyFee); expect(sell?.feeMinor).toBe(sellFee);
  expect(buy?.cashBeforeMinor).toBe(budget); expect(buy?.cashAfterMinor).toBe(budget - buyPrice - buyFee);
  expect(sell?.cashAfterMinor).toBe(account.cashMinor); expect(account.cashMinor).toBe(budget - buyPrice - buyFee + sellPrice - sellFee);
  expect(account.holdings.LIFE.quantity).toBe(0n); expect(account.totalDepositsMinor).toBe(budget);
  expect(saved.company.ledgerTotals.investment_transfer).toBe(-budget); expect(saved.company.ledgerTotals.investment_withdrawal ?? 0n).toBe(0n);
  expect(account.realizedProfitMinor).toBe(sellPrice - sellFee - buyPrice - buyFee);
  await expect(page.locator('.runtime-error')).toHaveCount(0);
});

test('연습 보유와 지정가 예약·취소는 회사 및 실전 자금과 분리된다', async ({ page }) => {
  const fixture = await restoreCanonicalFixture(page); await navigate(page, '가상 거래소');
  await page.getByRole('button', { name: '가상 연습 계좌', exact: true }).click(); await openFirstStock(page);
  await page.getByRole('button', { name: '주문 내용을 확인하기', exact: true }).click();
  const price = await tradeReviewValue(page, '확인 시세'); const fee = await tradeReviewValue(page, '수수료'); await confirmOrder(page);
  await expect(page.getByRole('dialog').getByText('1주', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog').locator('.stat').filter({has:page.getByText('보유 취득 원가',{exact:true})}).locator('strong')).toHaveText(money(price+fee));
  await page.getByRole('combobox',{name:'주문 방식',exact:true}).selectOption('limit');
  const limit = price > 10n ? price - 1n : 10n;
  await page.getByLabel('지정 가격 (C)', { exact: true }).fill(money(limit).replace(/ C$/, '').replaceAll(',', ''));
  await page.getByRole('button', { name: '주문 내용을 확인하기', exact: true }).click(); await confirmOrder(page); await page.keyboard.press('Escape');
  await expect(page.locator('.table-scroll tbody tr')).toHaveCount(1); await expect(page.locator('.table-scroll tbody tr').first()).toContainText(money(limit));
  const reserved = await exportCurrent(page);
  expect(reservedCashMinor(reserved.market.practiceAccount)).toBe(limit + tradeFeeMinor(limit));
  expect(reserved.market.practiceAccount.holdings.LIFE.quantity).toBe(1n); expect(reserved.market.realAccount.holdings.LIFE.quantity).toBe(0n);
  expect(reserved.market.realAccount.cashMinor).toBe(fixture.market.realAccount.cashMinor);
  await navigate(page, '가상 거래소'); await page.getByRole('button', { name: '가상 연습 계좌', exact: true }).click();
  await page.locator('.table-scroll tbody tr').first().getByRole('button', { name: '취소', exact: true }).click();
  await expect(page.locator('.table-scroll tbody tr').first().locator('td').nth(3)).toHaveText('취소');
  await expect(page.locator('.table-scroll tbody tr').first().getByRole('button', { name: '취소', exact: true })).toBeDisabled();
  test.info().annotations.push({type:'cancelled-order-status',description:await page.locator('.table-scroll tbody tr').first().getByRole('cell').nth(3).innerText()});
  await openFirstStock(page); await expect(page.getByRole('dialog').getByText('1주', { exact: true })).toBeVisible(); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '회사 투자 계좌', exact: true }).click(); await openFirstStock(page);
  await expect(page.getByRole('dialog').getByText('0주', { exact: true })).toBeVisible(); await page.keyboard.press('Escape');
  const saved = await exportCurrent(page);
  expect(reservedCashMinor(saved.market.practiceAccount)).toBe(0n);
  expect(saved.market.practiceAccount.orders[0]?.status).toBe('CANCELLED');
  expect(saved.market.practiceAccount.cashMinor).toBe(reserved.market.practiceAccount.cashMinor);
  expect(saved.market.realAccount.cashMinor).toBe(fixture.market.realAccount.cashMinor);
  expect(saved.company.ledgerTotals.investment_transfer ?? 0n).toBe(fixture.company.ledgerTotals.investment_transfer ?? 0n);
  expect(saved.company.ledgerTotals.investment_withdrawal ?? 0n).toBe(fixture.company.ledgerTotals.investment_withdrawal ?? 0n);
});

test('연습 지정가는 다음 15분 시장 경계에서 실제로 체결된다', async ({ page }) => {
  await page.clock.install({ time: new Date() }); const fixture = await restoreCanonicalFixture(page);
  await navigate(page, '가상 거래소'); await page.getByRole('button', { name: '가상 연습 계좌', exact: true }).click(); await openFirstStock(page);
  await page.getByRole('combobox',{name:'주문 방식',exact:true}).selectOption('limit');
  const limit = fixture.market.practiceAccount.cashMinor * 100n / 101n - 1n;
  await page.getByLabel('지정 가격 (C)', { exact: true }).fill(money(limit).replace(/ C$/, '').replaceAll(',', ''));
  await page.getByRole('button', { name: '주문 내용을 확인하기', exact: true }).click(); await confirmOrder(page); await page.keyboard.press('Escape');
  await expect(page.locator('.table-scroll tbody tr').first()).toContainText('접수');
  await page.clock.fastForward(900_000);
  await expect(page.locator('.table-scroll tbody tr').first()).toContainText('체결', { timeout: 30_000 });
  const saved = await exportCurrent(page);
  expect(saved.market.tick).toBeGreaterThan(fixture.market.tick); expect(saved.market.practiceAccount.orders[0]?.status).toBe('FILLED');
  expect(saved.market.practiceAccount.holdings.LIFE.quantity).toBe(1n); expect(reservedCashMinor(saved.market.practiceAccount)).toBe(0n);
  expect(saved.market.realAccount.cashMinor).toBe(0n); expect(saved.market.realAccount.holdings.LIFE.quantity).toBe(0n);
  expect(saved.company.ledgerTotals.investment_transfer ?? 0n).toBe(0n);
});

test('여섯 종목 소개와 경영·투자 보고서를 UI에서 확인하고 정상 저장한다', async ({ page }) => {
  await restoreCanonicalFixture(page); await navigate(page, '가상 거래소');
  await expect(page.locator('.stock-card')).toHaveCount(6);
  for (let index = 0; index < 6; index++) {
    await page.locator('.stock-card').nth(index).click(); await page.getByRole('button', { name: '종목 소개 확인하기', exact: true }).click();
    await expect(page.getByRole('button', { name: '✓ 종목 소개 확인함', exact: true })).toBeVisible(); await page.keyboard.press('Escape');
  }
  await navigate(page, '이야기 기록관'); await page.getByRole('button', { name: '경영 보고서', exact: true }).click();
  for (const title of ['현재의 경영 보고서', '투자 계좌의 현재 기록']) {
    await page.locator('.report-card').filter({ has: page.getByRole('heading', { name: title, exact: true }) }).click();
    await expect(page.getByRole('dialog').locator('.report-lines')).toBeVisible(); await page.keyboard.press('Escape');
  }
  const saved = await exportCurrent(page);
  expect(Object.keys(saved.market.introductionDispositions)).toHaveLength(6);
  expect(Object.values(saved.market.introductionDispositions).every(value => value === 'READ')).toBe(true);
  expect(saved.progress.facts.businessReportCalculationExpanded).toBe(true);
  expect(saved.progress.facts.readReportIds).toContain('investment-current');
  await page.getByRole('button', { name: '지금 저장', exact: true }).click(); await expect(page.locator('.toast.success')).toBeVisible();
  await expect(page.locator('.runtime-error')).toHaveCount(0);
});
