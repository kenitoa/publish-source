import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createBackup, deserializeExact } from '../../src/infrastructure/codec';

test.use({serviceWorkers:'block'});
async function enter(page:Page) {
  await page.goto('/');await page.getByRole('button',{name:'새 회사 시작',exact:true}).click();await expect(page.locator('.game-app')).toBeVisible();
}
async function screen(page:Page,id:string) {
  await page.evaluate(value=>{location.hash=`#/${value}`;},id);
  await expect(page.locator('#game-main')).toBeFocused();
}
async function campaign(page:Page) {
  const raw=deserializeExact(await readFile(path.resolve('tests/fixtures/campaign-endgame.json'),'utf8'));
  if(!raw || typeof raw!=='object' || !('clock' in raw) || !raw.clock || typeof raw.clock!=='object')throw new Error('FIXTURE_CLOCK_MISSING');
  Object.assign(raw.clock,{wallAnchorMs:Date.now()});
  await enter(page);await screen(page,'settings');
  await page.getByLabel('저장 파일 가져오기',{exact:true}).setInputFiles({name:'verified-campaign.json',mimeType:'application/json',buffer:Buffer.from(await createBackup(raw))});
  await page.getByRole('dialog').getByRole('button',{name:'확인하고 진행',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('the first grant and coordinator actions fit a 360 by 640 viewport',async({page})=>{
  await page.setViewportSize({width:360,height:640});await enter(page);
  const button=page.getByRole('button',{name:'첫 지원금 확인',exact:true});await expect(button).toHaveCount(1);
  const bounds=await button.boundingBox();expect(bounds).not.toBeNull();expect(bounds!.y+bounds!.height).toBeLessThan(560);
  await button.click();const hire=page.getByRole('button',{name:/^코디 고용/});await expect(hire).toBeEnabled();
  const hireBounds=await hire.boundingBox();expect(hireBounds!.y+hireBounds!.height).toBeLessThan(560);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('menu navigation resets scroll, focuses main, names the page, and supports browser back',async({page})=>{
  await enter(page);await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
  if(await page.locator('.sidebar').isVisible())await page.locator('.sidebar').getByRole('button',{name:'제품 포트폴리오',exact:true}).click();
  else{await page.getByRole('button',{name:'더 보기',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'제품 포트폴리오',exact:true}).click();}
  await expect(page.locator('#game-main')).toBeFocused();await expect(page).toHaveURL(/#\/products$/);await expect(page).toHaveTitle(/제품 포트폴리오/);
  expect(await page.evaluate(()=>scrollY)).toBe(0);
  if(await page.locator('.sidebar').isVisible())await page.locator('.sidebar').getByRole('button',{name:'연구와 자동화',exact:true}).click();
  else{await page.getByRole('button',{name:'더 보기',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'연구와 자동화',exact:true}).click();}
  await page.goBack();await expect(page.locator('.page-heading h2')).toHaveText('제품 포트폴리오');await expect(page.locator('#game-main')).toBeFocused();
});

test('story dialogue has previous, transcript and an isolated live announcement',async({page})=>{
  await enter(page);await screen(page,'archive');
  await page.locator('.scene-card:not(:disabled)').first().click();const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
  const first=await dialog.locator('.dialogue-box p').innerText();await dialog.getByRole('button',{name:'다음 이야기',exact:true}).click();
  await expect(dialog.locator('.dialogue-box [aria-live=polite]')).toHaveCount(1);await dialog.getByRole('button',{name:'이전 대사',exact:true}).click();await expect(dialog.locator('.dialogue-box p')).toHaveText(first);
  await dialog.getByRole('button',{name:'전체 대화 목록 보기',exact:true}).click();expect(await dialog.locator('.story-transcript li').count()).toBeGreaterThan(1);
  await dialog.getByRole('button',{name:'이 대사부터 읽기',exact:true}).last().click();await expect(dialog.getByRole('button',{name:'이야기 기록하기',exact:true})).toBeVisible();
  await dialog.getByRole('checkbox',{name:'새 대사를 보조기술에 안내',exact:true}).uncheck();await expect(dialog.locator('.dialogue-box [aria-live=off]')).toHaveCount(1);
});

test('a reader tab disables mutations while retaining navigation and backup',async({page,context})=>{
  await enter(page);await screen(page,'settings');const reader=await context.newPage();await reader.goto('/#/settings');
  await expect(reader.locator('.reader-banner')).toBeVisible();await expect(reader.getByRole('checkbox',{name:'큰 글자',exact:true})).toBeDisabled();
  await expect(reader.getByRole('button',{name:'회사 이름 확인하고 저장',exact:true})).toBeDisabled();await expect(reader.getByRole('button',{name:'저장 파일 내보내기',exact:true})).toBeEnabled();
  await screen(reader,'goals');await expect(reader.getByRole('button',{name:'고정하기',exact:true}).first()).toBeDisabled();await reader.close();
});

test('quick menus persist and all main actions remain reachable',async({page})=>{
  await enter(page);await screen(page,'settings');await page.getByLabel('빠른 메뉴 1',{exact:true}).selectOption('research');
  await expect(page.getByLabel('빠른 메뉴 1',{exact:true})).toHaveValue('research');await expect(page.locator('.toast.success')).toBeVisible();await page.getByRole('button',{name:'지금 저장',exact:true}).click();await expect(page.locator('.toast.success')).toContainText('확정 저장');await page.reload();await expect(page.locator('.game-app')).toBeVisible();
  await expect(page.getByLabel('빠른 메뉴 1',{exact:true})).toHaveValue('research');
  const quickIds=await page.locator('.mobile-nav button').allTextContents();expect(quickIds.some(value=>value.includes('사무실'))).toBe(true);expect(quickIds.some(value=>value.includes('목표'))).toBe(true);expect(quickIds.some(value=>value.includes('연구'))).toBe(true);
});

test('an existing reservation pauses and resumes without changing its stored parameters',async({page})=>{
  test.setTimeout(180000);await page.clock.install({time:Date.now()});await campaign(page);await page.getByRole('checkbox',{name:'동작 줄이기',exact:true}).check();await screen(page,'group');
  const confirmTick=async()=>{await page.getByRole('dialog').getByRole('button',{name:'확인하고 진행',exact:true}).click();await page.clock.runFor(1100);await expect(page.getByRole('dialog')).toHaveCount(0);};
  await page.getByRole('button',{name:'독립 지원금으로 지사 시작',exact:true}).click();await confirmTick();await page.getByRole('button',{name:/^지사 코디 고용/}).click();await confirmTick();
  // Actual earned branch production funds RE01. No money, research, or level is
  // injected into the recorded route or save; only browser time is accelerated.
  await page.clock.runFor(610000);await page.getByRole('button',{name:'지사 연구',exact:true}).click();
  await page.locator('.item-card').filter({has:page.getByRole('heading',{name:'업그레이드 예약',exact:true})}).click();
  await page.getByRole('dialog').getByRole('button',{name:/^연구 ·/}).click();await confirmTick();await page.clock.runFor(61000);
  await page.getByLabel('부서',{exact:true}).selectOption('sales');await page.getByLabel('목표 레벨',{exact:true}).fill('5');await page.getByLabel('총지출 한도 (C)',{exact:true}).fill('300');await page.getByLabel('남길 현금 (C)',{exact:true}).fill('7');
  await page.getByRole('button',{name:'예약 조건 저장',exact:true}).click();await confirmTick();const reservation=page.getByTestId('reservation-status');await expect(reservation).toContainText('현금 하한 7 C');
  await reservation.getByRole('button',{name:'예약 잠시 멈추기',exact:true}).click();await page.clock.runFor(1100);await expect(reservation).toContainText('사용자가 일시 중지');
  await reservation.getByRole('button',{name:'기존 조건으로 예약 재개',exact:true}).click();await page.clock.runFor(1100);await expect(reservation).not.toContainText('사용자가 일시 중지');await expect(reservation).toContainText('총한도 300 C');await expect(reservation).toContainText('현금 하한 7 C');
});

test('EV03 restart resets the unsaved arrangement while retaining earned records',async({page})=>{
  await campaign(page);await screen(page,'events');await page.getByRole('button',{name:/팀의 작은 이사/}).click();
  await expect(page.getByRole('heading',{name:'팀의 작은 이사',exact:true})).toBeVisible();const start=page.getByRole('button',{name:'무료 체험 시작',exact:true});await expect(start).toBeEnabled();await start.click();
  await expect(page.locator('.event-board')).toBeVisible();
  await page.getByRole('button',{name:'고객 안내',exact:true}).click();await page.locator('.event-board').getByRole('button',{name:/영업/}).click();
  await expect(page.locator('.event-board').getByText('고객 안내',{exact:true})).toHaveCount(1);
  await page.getByRole('button',{name:'저장하고 쉬기',exact:true}).click();await page.getByRole('button',{name:'무료로 다시 도전',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'확인하고 진행',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.event-board').getByText('아직 빈 자리',{exact:true})).toHaveCount(3);
});

test('purchase previews explain the unchanged bottleneck and recent changes persist',async({page})=>{
  await enter(page);await page.getByRole('button',{name:'첫 지원금 확인',exact:true}).click();await page.getByRole('button',{name:/^코디 고용/}).click();await page.getByRole('dialog').getByRole('button',{name:'확인하고 진행',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await screen(page,'departments');await page.locator('.department-card').first().getByRole('button',{name:/^레벨 올리기/}).click();
  await expect(page.getByRole('dialog').getByLabel('현재 조건의 실행 전후 비교')).toBeVisible();await expect(page.getByRole('dialog').locator('.economic-comparison')).toContainText('개발 → 개발');
  await page.getByRole('dialog').getByRole('button',{name:'확인하고 진행',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:/최근 회사 변화/}).click();await expect(page.getByRole('dialog')).toContainText('달성');await page.getByRole('button',{name:'최근 기록 모두 확인',exact:true}).click();await expect(page.getByRole('dialog').getByText('새 기록',{exact:true})).toHaveCount(0);
});

test('practice scenario results come from actual buy and sell receipts',async({page})=>{
  await enter(page);await screen(page,'market');await page.getByRole('button',{name:'가상 연습 계좌',exact:true}).click();await page.locator('.stock-card').first().click();
  const trade=async()=>{await page.getByRole('dialog').first().getByRole('button',{name:'주문 내용을 확인하기',exact:true}).click();await page.getByRole('dialog').last().getByRole('button',{name:'확인하고 진행',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(1);};
  await trade();await page.getByRole('dialog').getByRole('button',{name:'매도',exact:true}).click();await trade();await page.getByRole('dialog').getByRole('button',{name:'창 닫기',exact:true}).click();
  await expect(page.getByTestId('practice-evidence')).toContainText('같은 시세의 왕복에서 수수료만큼 현금이 감소했습니다.');await expect(page.getByTestId('practice-evidence')).toContainText('회사');
});

test('computed badge, selected filter and helper-label contrast passes every display combination',async({page})=>{
  await enter(page);
  for(const [large,contrast] of [[false,false],[true,false],[false,true],[true,true]] as const){
    await screen(page,'settings');await page.getByRole('checkbox',{name:'큰 글자',exact:true}).setChecked(large);await expect(page.getByRole('checkbox',{name:'큰 글자',exact:true})).toBeEnabled();await page.getByRole('checkbox',{name:'높은 대비',exact:true}).setChecked(contrast);await expect(page.getByRole('checkbox',{name:'높은 대비',exact:true})).toBeEnabled();await screen(page,'goals');
    const evidence=await page.evaluate(()=>{
      const rgb=(value:string)=>{const numbers=value.match(/[\d.]+/g)?.map(Number)??[];return {color:numbers.slice(0,3),alpha:numbers[3]??1};};
      const luminance=(values:number[])=>{const linear=values.map(channel=>{const normalized=channel/255;return normalized<=.04045?normalized/12.92:((normalized+.055)/1.055)**2.4;});return .2126*(linear[0]??0)+.7152*(linear[1]??0)+.0722*(linear[2]??0);};
      return [...document.querySelectorAll<HTMLElement>('#game-main .badge, #game-main .chip.selected, #game-main small, #game-main .small, #game-main .progress-label')].filter(element=>element.offsetWidth>0&&element.offsetHeight>0&&!element.closest('button:disabled,[inert]')).map(element=>{
        const foreground=rgb(getComputedStyle(element).color);let ancestor:HTMLElement|null=element;let background=[245,244,238];
        while(ancestor){const candidate=rgb(getComputedStyle(ancestor).backgroundColor);if(candidate.alpha>0&&candidate.color.length===3){background=candidate.color;break;}ancestor=ancestor.parentElement;}
        const a=luminance(foreground.color),b=luminance(background);return {text:element.textContent?.trim().slice(0,55),ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05),size:parseFloat(getComputedStyle(element).fontSize)};
      });
    });
    expect(evidence.length).toBeGreaterThan(5);expect(evidence.filter(item=>item.ratio<4.5)).toEqual([]);expect(evidence.every(item=>item.size>=(large?16:13))).toBe(true);
    await test.info().attach(`computed-contrast-${large}-${contrast}`,{body:JSON.stringify(evidence,null,2),contentType:'application/json'});
  }
});

test('branch confirmations compare the branch economy and hide main growth controls',async({page})=>{
  await campaign(page);await screen(page,'group');
  const confirm=async()=>{await page.getByRole('dialog').getByRole('button',{name:'확인하고 진행',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);};
  await page.getByRole('button',{name:'독립 지원금으로 지사 시작',exact:true}).click();await confirm();await page.getByRole('button',{name:/^지사 코디 고용/}).click();await confirm();
  const branch=page.locator('.branch-management');const actualBefore=await branch.locator('.stat-grid .stat').nth(1).locator('strong').innerText();await branch.locator('.department-card').nth(1).getByRole('button',{name:/^레벨 올리기/}).click();
  const comparison=page.getByRole('dialog').locator('.economic-comparison dd').first();await expect(comparison).toContainText(`${actualBefore} → `);const expectedAfter=(await comparison.innerText()).split(' → ')[1]!;await expect(page.getByRole('dialog').locator('.cost-review')).toContainText('지사 현금');
  await confirm();await expect(branch.locator('.stat-grid .stat').nth(1).locator('strong')).toHaveText(expectedAfter);
  await branch.getByRole('button',{name:'지사 계약',exact:true}).click();await expect(branch.getByRole('heading',{name:'고객층과 회사의 다음 투자',exact:true})).toHaveCount(0);await expect(branch.getByRole('button',{name:'고르게 만나기',exact:true})).toHaveCount(0);
});

test('200 percent text keeps product badges inside the viewport and menus clickable',async({page})=>{
  await enter(page);await page.evaluate(()=>{document.documentElement.style.fontSize='28px';});
  for(const label of ['우리 사무실','직원과 팀','제품 포트폴리오','목표 노트','설정과 저장']){
    if(await page.locator('.sidebar').isVisible())await page.locator('.sidebar').getByRole('button',{name:label,exact:true}).click();
    else{await page.getByRole('button',{name:'더 보기',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:label,exact:true}).click();}
    await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.locator('#game-main')).toHaveAttribute('aria-label',label);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
  }
  await page.getByRole('checkbox',{name:'동작 줄이기',exact:true}).check();await expect(page.locator('.game-app')).toHaveClass(/reduce-motion/);
});

test('restored-company notices stay clear of the brand at every sidebar width',async({page})=>{
  await campaign(page);await expect(page.locator('.controller-notices')).toBeVisible();
  for(const width of [1440,1100,850,390]){
    await page.setViewportSize({width,height:900});
    const notice=await page.locator('.controller-notices').boundingBox();expect(notice).not.toBeNull();
    if(await page.locator('.sidebar').isVisible()){
      const sidebar=await page.locator('.sidebar').boundingBox();expect(sidebar).not.toBeNull();expect(notice!.x).toBeGreaterThanOrEqual(sidebar!.x+sidebar!.width);
      await expect(page.locator('.brand')).toBeVisible();
    }else expect(notice!.x).toBe(0);
  }
});

test('unowned decoration previews draw without granting ownership or saving placement',async({page})=>{
  await enter(page);await screen(page,'settings');await page.getByRole('checkbox',{name:'동작 줄이기',exact:true}).check();await expect(page.locator('.game-app')).toHaveClass(/reduce-motion/);await screen(page,'decor');
  const locked=page.locator('.item-grid .locked-card').first();await expect(locked.getByRole('button',{name:'획득 조건을 확인해 주세요',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'빈 자리 미리 보기',exact:true}).click();await page.waitForLoadState('networkidle');
  const empty=await page.getByRole('dialog').locator('canvas').evaluate((canvas:HTMLCanvasElement)=>canvas.toDataURL());await page.getByRole('dialog').getByRole('button',{name:'창 닫기',exact:true}).click();
  await locked.getByRole('button',{name:'선택 자리에 미리 보기',exact:true}).click();await page.waitForLoadState('networkidle');
  await expect.poll(()=>page.getByRole('dialog').locator('canvas').evaluate((canvas:HTMLCanvasElement)=>canvas.toDataURL())).not.toBe(empty);
  await expect(page.getByRole('dialog')).toContainText('축소 모형');await page.getByRole('dialog').getByRole('button',{name:'창 닫기',exact:true}).click();
  await page.reload();await expect(page.locator('.item-grid .locked-card').first().getByRole('button',{name:'획득 조건을 확인해 주세요',exact:true})).toBeDisabled();await expect(page.locator('.notice').filter({hasText:'선택한 자리:'})).toContainText('현재 장식: 없음');
});
