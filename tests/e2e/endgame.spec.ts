import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createBackup, deserializeExact, readBackup } from '../../src/infrastructure/codec';
import type { GameState, LegacyGameState } from '../../src/domain/game';

type TestSaveState = GameState | LegacyGameState;

test.use({serviceWorkers:'block'});
test.setTimeout(180_000);
test.beforeEach(async({page})=>{page.setDefaultTimeout(20_000);});

function snapshot(value:unknown):TestSaveState {
  // The app runs its full authoritative validator for import/export. These
  // Node-side checks narrow the checksum-verified backup for assertions without importing
  // browser content JSON through Node's native ESM JSON loader.
  if(value===null||typeof value!=='object'||Array.isArray(value))throw new Error('게임 백업 객체가 없습니다.');
  const raw=value as Record<string,unknown>;
  if(!((raw['schemaVersion']===1&&raw['economyVersion']==='1.0')||(raw['schemaVersion']===2&&raw['economyVersion']==='1.1'))||typeof raw['company']!=='object'||raw['company']===null||typeof raw['meta']!=='object'||raw['meta']===null||typeof raw['progress']!=='object'||raw['progress']===null)throw new Error('정상 게임 백업 형식이 아닙니다.');
  return value as TestSaveState;
}

async function navigate(page:Page,label:string):Promise<void> {
  if(await page.locator('.sidebar').isVisible())await page.locator('.sidebar').getByRole('button',{name:label,exact:true}).click();
  else {await page.getByRole('button',{name:'더 보기',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:label,exact:true}).click();}
}
async function confirm(page:Page):Promise<void> {
  await page.getByRole('dialog').getByRole('button',{name:'확인',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.runtime-error')).toHaveCount(0);
}
async function restoreCampaign(page:Page):Promise<TestSaveState> {
  const decoded=snapshot(deserializeExact(await readFile(path.resolve('tests/fixtures/campaign-endgame.json'),'utf8')));
  // The fixture is the recorded real-production campaign route. Only its wall
  // anchor changes; economic, goal, RNG and company-time fields are untouched.
  decoded.clock.wallAnchorMs=Date.now();
  const backup=await createBackup(decoded);
  await page.clock.install({time:decoded.clock.wallAnchorMs});
  await page.goto('/');
  const moduleSrc=await page.locator('script[type="module"][src]').first().getAttribute('src');
  test.info().annotations.push({type:'loaded-runtime-module',description:moduleSrc??'module src가 없습니다.'});
  await test.info().attach('loaded-runtime-module',{body:JSON.stringify({moduleSrc,viewport:page.viewportSize(),fixture:'tests/fixtures/campaign-endgame.json',fixtureMutation:['clock.wallAnchorMs'],economicsMutation:false}),contentType:'application/json'});
  await page.getByRole('button',{name:'회사 설립',exact:true}).click();
  await expect(page.locator('.game-app')).toBeVisible();await navigate(page,'설정');
  await page.getByLabel('저장 파일 가져오기',{exact:true}).setInputFiles({name:'normal-campaign-backup.json',mimeType:'application/json',buffer:Buffer.from(backup,'utf8')});
  await confirm(page);await expect(page.locator('.company-heading h1')).toHaveText(decoded.progress.companyName);
  await expect(page.locator('.runtime-error')).toHaveCount(0);
  return decoded;
}
async function exportedState(page:Page):Promise<TestSaveState> {
  await navigate(page,'설정');
  const pending=page.waitForEvent('download');await page.getByRole('button',{name:'저장 파일 내보내기',exact:true}).click();
  const download=await pending;const filename=await download.path();if(!filename)throw new Error('정상 백업 다운로드 경로가 없습니다.');
  const state=snapshot(await readBackup(await readFile(filename,'utf8')));
  await expect(page.locator('.runtime-error')).toHaveCount(0);return state;
}
async function screenshot(page:Page,info:TestInfo,name:string):Promise<void> {
  const directory=path.resolve('output/game/screenshots');await mkdir(directory,{recursive:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:path.join(directory,`${info.project.name}-${name}.png`),fullPage:true});
  await page.screenshot({path:path.join(directory,`${info.project.name}-${name}-viewport.png`)});
}
async function readScene(page:Page):Promise<void> {
  const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
  while(await dialog.getByRole('button',{name:'다음 이야기',exact:true}).count())await dialog.getByRole('button',{name:'다음 이야기',exact:true}).click();
  await dialog.getByRole('button',{name:'닫기',exact:true}).click();await expect(dialog).toHaveCount(0);
}

test('정상 완주 백업에서 세 결말·무료 테마·독립 지사·상시 이벤트의 실제 UI를 운영한다',async({page},info)=>{
  const fixture=await restoreCampaign(page);const before=await exportedState(page);
  expect(before.company.campaignCompleted).toBe(true);expect(before.company.approvedGateIds).toHaveLength(6);
  await navigate(page,'기록');await page.getByRole('button',{name:'결말',exact:true}).click();
  await expect(page.getByRole('button',{name:'결말 보기',exact:true})).toHaveCount(3);
  for(let index=0;index<3;index++){await page.getByRole('button',{name:'결말 보기',exact:true}).nth(index).click();await readScene(page);}
  await screenshot(page,info,'endgame-endings');
  await navigate(page,'꾸미기');
  const themes=page.locator('.panel').filter({has:page.getByRole('heading',{name:'사무실 테마',exact:true})});
  for(const name of ['유통 테마','제품 테마','직원 테마'])await expect(themes.getByRole('button',{name,exact:true})).toBeEnabled();
  await themes.getByRole('button',{name:'유통 테마',exact:true}).click();await expect(page.locator('.toast')).toContainText('적용 완료');
  await navigate(page,'지사');await page.getByRole('button',{name:'지사 설립',exact:true}).click();await confirm(page);
  await expect(page.locator('.branch-management')).toBeVisible();
  await page.getByRole('button',{name:/^지사 매니저 채용/}).click();
  await expect(page.getByRole('dialog')).toContainText('지사 현금');await expect(page.locator('.cost-review strong')).toHaveText('120 C');await confirm(page);
  const sales=page.locator('.branch-management .department-card').filter({has:page.getByRole('heading',{name:'영업 부서',exact:true})});
  await sales.getByRole('button',{name:/^강화 ·/}).click();await expect(page.locator('.cost-review strong')).toHaveText('35 C');await confirm(page);
  await expect(sales).toContainText('레벨 2 / 5');await screenshot(page,info,'endgame-branch');
  const branchState=await exportedState(page);
  expect(branchState.progress.completionSnapshot).toEqual(fixture.progress.completionSnapshot);
  expect(branchState.progress.viewedEndingIds.slice().sort()).toEqual(['E01','E02','E03']);expect(branchState.progress.activeEndingTheme).toBe('E01');
  expect(branchState.meta.branch!.company.ledgerTotals.branch_support).toBe(20000n);expect(branchState.meta.branch!.company.ledgerTotals.coordinator_hire).toBe(-12000n);expect(branchState.meta.branch!.company.ledgerTotals.department_upgrade).toBe(-3500n);
  expect(branchState.meta.branch!.company.departments.sales.level).toBe(2);expect(branchState.meta.branch!.company.onboardingGrantRecorded).toBe(false);
  expect(branchState.company.cashMinor-before.company.cashMinor).toBe(branchState.company.operatingNetMinor-before.company.operatingNetMinor);
  expect(branchState.company.ledgerTotals.branch_settlement??0n).toBe(0n);
  await navigate(page,'이벤트');await page.getByRole('button',{name:'시작',exact:true}).click();
  await page.getByRole('button',{name:'개발 +1 · 3 W',exact:true}).click();await page.getByRole('button',{name:'개발 +1 · 3 W',exact:true}).click();await page.getByRole('button',{name:'납품 +1 · 3 W',exact:true}).click();
  await page.getByRole('button',{name:'개선 전후 비교 확인',exact:true}).click();await page.getByRole('button',{name:'결과 저장',exact:true}).click();
  await page.getByRole('button',{name:'보상 수령',exact:true}).click();await page.getByRole('button',{name:'완료 기록',exact:true}).click();
  await expect(page.getByRole('dialog')).toBeVisible();await page.getByRole('dialog').getByRole('button',{name:'창 닫기',exact:true}).click();
  await page.getByRole('button',{name:'재시작',exact:true}).click();await confirm(page);
  const final=await exportedState(page);expect(final.events.projects.EV01.run).toBe(2);expect(final.events.projects.EV01.completedCount).toBe(1);
  expect(final.events.ownedRewardIds.filter(id=>id==='decor_event_fair')).toHaveLength(1);expect(final.events.ownedRewardIds.filter(id=>id==='scene_EV01')).toHaveLength(1);
  expect(final.company.cashMinor-branchState.company.cashMinor).toBe(final.company.operatingNetMinor-branchState.company.operatingNetMinor);
  await page.reload();await expect(page.locator('.company-heading h1')).toHaveText(fixture.progress.companyName);await expect(page.locator('.runtime-error')).toHaveCount(0);
});

test('실제 IPO 250주 발행·기업 순유입·80% 지분·공시 창의 10% 정책과 읽기 저장을 검증한다',async({page},info)=>{
  await restoreCampaign(page);const before=await exportedState(page);
  await navigate(page,'지사');await page.getByRole('button',{name:'상장 안내',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'상장 안내 확인',exact:true}).click();
  await expect(page.locator('.toast')).toContainText('상장 안내 확인 완료. 발행 대금은 회사 자금으로 입금됩니다.');
  await page.getByRole('dialog').getByRole('button',{name:'창 닫기',exact:true}).click();
  await page.getByRole('button',{name:'상장 안내',exact:true}).click();
  await expect(page.getByRole('dialog').getByRole('button',{name:'✓ 설명 확인함',exact:true})).toBeVisible();await page.getByRole('dialog').getByRole('button',{name:'창 닫기',exact:true}).click();
  await page.getByRole('button',{name:'발행가 조회',exact:true}).click();await page.getByLabel('발행할 신주 (1~250주)',{exact:true}).fill('250');
  await page.getByRole('button',{name:'신주 발행',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('80%');await expect(page.getByRole('dialog')).toContainText('발행 비용');await screenshot(page,info,'endgame-ipo-review');await confirm(page);
  const issued=await exportedState(page);expect(issued.meta.ipo.status).toBe('LISTED');expect(issued.meta.ipo.issuedQuantity).toBe(250n);expect(issued.meta.ipo.totalShares).toBe(1250n);expect(issued.meta.ipo.founderShares*10000n/issued.meta.ipo.totalShares).toBe(8000n);
  expect(issued.meta.ipo.issueFeeMinor).toBe((issued.meta.ipo.grossProceedsMinor*200n+9999n)/10000n);expect(issued.meta.ipo.personalCashMinor).toBe(0n);
  expect(issued.company.ledgerTotals.ipo_proceeds).toBe(issued.meta.ipo.netProceedsMinor);
  expect(issued.company.cashMinor-before.company.cashMinor).toBe(issued.company.operatingNetMinor-before.company.operatingNetMinor+issued.meta.ipo.netProceedsMinor);
  // Time elapses through the public controller and its normal clock replay;
  // no game object, goal, balance or company second is assigned by this test.
  const nextPeriod=Math.floor(issued.company.companySeconds/86400)+1;
  const remaining=nextPeriod*86400-issued.company.companySeconds;
  await page.clock.fastForward(remaining*1000+1000);
  await expect(page.locator('.desktop-footer')).toContainText(`${nextPeriod*24}시간`,{timeout:120000});
  await expect(page.locator('.save-state')).not.toContainText('정산 중',{timeout:120000});
  await navigate(page,'지사');await page.getByRole('combobox',{name:'다음 공시 기간의 배당 정책',exact:true}).selectOption('1000');
  await expect(page.locator('.toast')).toContainText('배당 정책 저장 완료. 다음 공시 기간부터 적용.');
  await screenshot(page,info,'endgame-ipo-issued');
  const publicCompany=await exportedState(page);expect(publicCompany.meta.ipo.payoutBps).toBe(1000);expect(publicCompany.meta.ipo.disclosures).toHaveLength(1);
  expect(publicCompany.meta.ipo.disclosures[0]!.payoutBps).toBe(0);expect(publicCompany.meta.ipo.disclosures[0]!.totalDividendMinor).toBe(0n);
  await navigate(page,'기록');await page.getByRole('button',{name:'경영 보고서',exact:true}).click();
  await page.getByRole('button',{name:`우리 회사 제${nextPeriod}기 공시`,exact:false}).click();await expect(page.getByRole('dialog')).toContainText('1250주 / 1000주 · 지분 80%');await page.getByRole('dialog').getByRole('button',{name:'창 닫기',exact:true}).click();
  await page.locator('.report-card').filter({has:page.getByRole('heading',{name:'경영 보고서',exact:true})}).click();await expect(page.getByRole('dialog')).toContainText('영업 순수입');await page.getByRole('dialog').getByRole('button',{name:'창 닫기',exact:true}).click();
  const read=await exportedState(page);expect(read.progress.facts['learning.postIpoDisclosureAcknowledged']).toBe(true);
  await page.reload();await expect(page.locator('.company-heading h1')).toHaveText(before.progress.companyName);await expect(page.locator('.runtime-error')).toHaveCount(0);
});
