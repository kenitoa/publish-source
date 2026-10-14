import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { parseMoney } from '../../src/presentation/format';

test.use({serviceWorkers:'block'});
async function settings(page:Page){
  if(await page.locator('.sidebar').isVisible())await page.locator('.sidebar').getByRole('button',{name:'설정과 저장',exact:true}).click();
  else{await page.getByRole('button',{name:'더 보기',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'설정과 저장',exact:true}).click();}
}
async function twoGenerations(page:Page){
  await page.goto('/');await page.getByRole('button',{name:'새 회사 시작',exact:true}).click();await expect(page.locator('.company-heading h1')).toHaveText('작은약속');
  await settings(page);await page.getByRole('textbox',{name:/^회사 이름/}).fill('새로운 이름');await page.getByRole('button',{name:'회사 이름 확인하고 저장',exact:true}).click();await expect(page.locator('.company-heading h1')).toHaveText('새로운 이름');
}
async function damage(page:Page,mode:'checksum'|'both'|'structure'|'future'){
  return page.evaluate(async selected=>{
    const opening=indexedDB.open('company-idle-game',1);const database=await new Promise<IDBDatabase>((resolve,reject)=>{opening.onsuccess=()=>resolve(opening.result);opening.onerror=()=>reject(opening.error);});
    const reading=database.transaction('records','readonly');const raw=reading.objectStore('records').get('current');
    const current=await new Promise<{key:string;revision:number;payload:string;checksum:string;savedAt:number}>(resolve=>{raw.onsuccess=()=>resolve(raw.result);});
    if(selected==='structure'||selected==='future'){
      const decoded=JSON.parse(current.payload) as {contentVersion:string;company:{cashMinor:{__exactInteger:string}}};
      if(selected==='future')decoded.contentVersion='99.0';else decoded.company.cashMinor.__exactInteger='999999999';
      current.payload=JSON.stringify(decoded);
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(current.payload));current.checksum=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
    }else current.checksum='fault-injected-checksum';
    const transaction=database.transaction('records','readwrite');const store=transaction.objectStore('records');store.put(current);
    if(selected==='both'){const previousRequest=store.get('previous');previousRequest.onsuccess=()=>{const prior=previousRequest.result as typeof current;store.put({...prior,checksum:'fault-injected-previous'});};}
    await new Promise<void>((resolve,reject)=>{transaction.oncomplete=()=>resolve();transaction.onabort=()=>reject(transaction.error);});database.close();return current.payload;
  },mode);
}

test('현재 저장 손상은 직전 정상 세대로 복구하고 다시 확정 저장한다',async({page})=>{
  await twoGenerations(page);await damage(page,'checksum');await page.reload();
  await expect(page.getByText(/직전 정상 저장 세대에서 회사를 복구/)).toBeVisible();await expect(page.locator('.company-heading h1')).toHaveText('작은약속');
  await settings(page);await page.getByRole('button',{name:'지금 저장',exact:true}).click();await expect(page.locator('.toast')).toContainText('확정 저장');await page.reload();await expect(page.locator('.company-heading h1')).toHaveText('작은약속');
});
test('검증값이 맞아도 경제 원장이 어긋나면 이전 정상 세대를 사용한다',async({page})=>{
  await twoGenerations(page);await damage(page,'structure');await page.reload();await expect(page.getByText(/직전 정상 저장 세대에서 회사를 복구/)).toBeVisible();await expect(page.locator('.company-heading h1')).toHaveText('작은약속');
});
test('두 세대가 손상되면 원본을 남기고 새 회사로 덮어쓰지 않는다',async({page})=>{
  await twoGenerations(page);const expected=await damage(page,'both');await page.reload();await expect(page.getByRole('heading',{name:'회사 기록을 확인해 주세요',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'새 회사 시작',exact:true})).toHaveCount(0);
  const preserved=await page.evaluate(async()=>{const opening=indexedDB.open('company-idle-game',1);const database=await new Promise<IDBDatabase>(resolve=>{opening.onsuccess=()=>resolve(opening.result);});const operation=database.transaction('records','readonly').objectStore('records').get('current');const record=await new Promise<{payload:string}>(resolve=>{operation.onsuccess=()=>resolve(operation.result);});database.close();return record.payload;});expect(preserved).toBe(expected);
});
test('미래 콘텐츠 저장은 이전 버전으로 조용히 되돌리거나 초기화하지 않는다',async({page})=>{
  await twoGenerations(page);await damage(page,'future');await page.reload();await expect(page.getByRole('alert')).toContainText('지원하지 않는 저장·콘텐츠 버전');await expect(page.getByRole('heading',{name:'회사 기록을 확인해 주세요',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'새 회사 시작',exact:true})).toHaveCount(0);
});
test('열려 있는 회사는 시스템 날짜 도약으로 하루 수익을 즉시 지급하지 않는다',async({page})=>{
  await twoGenerations(page);
  const readCash=async()=>{const title=await page.locator('.hud-finances > div').first().locator('strong').getAttribute('title');const value=parseMoney((title??'').replaceAll(',','').replace(/\s*C$/,''));if(value===null)throw new Error('현금 표시를 읽지 못했습니다.');return BigInt(value);};
  const before=await readCash();
  await page.evaluate(()=>{const original=Date.now;Date.now=()=>original()+365*86400*1000;});
  await expect.poll(readCash).toBeGreaterThan(before);
  expect(await readCash()-before).toBeLessThan(100n);
  await page.getByRole('button',{name:'지금 저장',exact:true}).click();await expect(page.locator('.toast')).toContainText('확정 저장');
  await expect(page.getByRole('heading',{name:'회사 기록을 확인해 주세요',exact:true})).toHaveCount(0);
});
