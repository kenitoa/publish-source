import { test, expect, type Page, type Download } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { createBackup, deserializeExact, readBackup, serializeExact } from '../../src/infrastructure/codec';
import type { GameState, LegacyGameState } from '../../src/domain/game';

test.use({ serviceWorkers: 'block' });
test.setTimeout(120000);
interface FixtureRoutes { format: string; expectedFirstArchiveHash: string; first: GameState; second: GameState }
interface StoredRow { key: string; payload?: string; checksum?: string; revision?: number; historyHash?: string; epoch?: number }
interface HistoryIndex { format: string; currentEpoch: number; chain: { complete: boolean; missingEpochRanges: [number, number][] }; files: { name: string; epoch: number; hash: string }[] }

function game(value: unknown): GameState {
  if (value === null || typeof value !== 'object' || !('schemaVersion' in value) || value.schemaVersion !== 2 || !('company' in value) || !('extension' in value)) throw new Error('검증된 현재 게임 형식이 아닙니다.');
  // The public restore UI runs the full authoritative domain validator. Node
  // assertions inspect its verified output without native ESM content imports.
  return value as GameState;
}
async function routes(): Promise<FixtureRoutes> {
  const decoded: unknown = deserializeExact(await readFile(path.resolve('tests/fixtures/history-seal-source-v11.json'), 'utf8'));
  if (decoded === null || typeof decoded !== 'object' || !('format' in decoded) || decoded.format !== 'company-idle-history-route-fixtures') throw new Error('실제 명령 재생 자료가 없습니다.');
  return decoded as FixtureRoutes;
}
async function navigate(page: Page, label: string): Promise<void> {
  if (await page.locator('.sidebar').isVisible()) await page.locator('.sidebar').getByRole('button', { name: label, exact: true }).click();
  else { await page.getByRole('button', { name: '더 보기', exact: true }).click(); await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click(); }
}
async function begin(page: Page, url = '/'): Promise<number> {
  const frozen = Date.now() + 100;
  await page.clock.install({ time: frozen - 100 }); await page.clock.pauseAt(frozen);
  await page.goto(url); await page.getByRole('button', { name: '새 회사 시작', exact: true }).click();
  await expect(page.locator('.game-app')).toBeVisible(); await navigate(page, '설정과 저장');
  const moduleSrc = await page.locator('script[type="module"][src]').first().getAttribute('src');
  test.info().annotations.push({ type: 'loaded-runtime-module', description: moduleSrc ?? '' });
  return frozen;
}
async function restore(page: Page, state: GameState | LegacyGameState, now?: number): Promise<string> {
  const selected = structuredClone(state); if (now !== undefined) selected.clock.wallAnchorMs = now;
  const backup = await createBackup(selected);
  await navigate(page, '설정과 저장');
  await page.getByLabel('저장 파일 가져오기', { exact: true }).setInputFiles({ name: 'verified-history-company.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
  await page.getByRole('dialog').getByRole('button', { name: '확인하고 진행', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.company-heading h1')).toHaveText(selected.progress.companyName);
  await expect(page.locator('.runtime-error')).toHaveCount(0);
  return backup;
}
async function records(page: Page): Promise<StoredRow[]> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('company-idle-game', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    try { return await new Promise<StoredRow[]>((resolve, reject) => { const request = db.transaction('records', 'readonly').objectStore('records').getAll(); request.onsuccess = () => resolve(request.result as StoredRow[]); request.onerror = () => reject(request.error); }); }
    finally { db.close(); }
  });
}
function current(rows: StoredRow[]): { row: StoredRow; state: GameState } {
  const row = rows.find(row => row.key === 'current'); if (!row?.payload) throw new Error('현재 정상 저장이 없습니다.');
  return { row, state: game(deserializeExact(row.payload)) };
}
async function waitEpoch(page: Page, epoch: number): Promise<void> { await expect.poll(async () => current(await records(page)).state.extension.history.epoch).toBe(epoch); }
async function save(page: Page): Promise<void> { await page.getByRole('button', { name: '지금 저장', exact: true }).click(); await expect(page.locator('.runtime-error')).toHaveCount(0); }
async function downloadText(download: Download): Promise<string> { const filename = await download.path(); if (!filename) throw new Error('다운로드 파일이 없습니다.'); return readFile(filename, 'utf8'); }
async function backup(page: Page): Promise<GameState> { await navigate(page, '설정과 저장'); const pending = page.waitForEvent('download'); await page.getByRole('button', { name: '저장 파일 내보내기', exact: true }).click(); return game(await readBackup(await downloadText(await pending))); }

function crc32(bytes: Uint8Array): number { let crc = 0xffffffff; for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = crc >>> 1 ^ (crc & 1 ? 0xedb88320 : 0); } return (crc ^ 0xffffffff) >>> 0; }
function zipEntries(buffer: Buffer): Map<string, string> {
  const result = new Map<string, string>(); let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    expect(buffer.readUInt16LE(offset + 8)).toBe(0); // Public export uses ZIP STORE.
    const size = buffer.readUInt32LE(offset + 18); const nameSize = buffer.readUInt16LE(offset + 26); const extra = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameSize).toString('utf8'); const bodyStart = offset + 30 + nameSize + extra; const body = buffer.subarray(bodyStart, bodyStart + size);
    expect(crc32(body)).toBe(buffer.readUInt32LE(offset + 14)); expect(result.has(name)).toBe(false); result.set(name, body.toString('utf8')); offset = bodyStart + size;
  }
  expect(buffer.readUInt32LE(offset)).toBe(0x02014b50); expect(buffer.readUInt32LE(buffer.length - 22)).toBe(0x06054b50); expect(buffer.readUInt16LE(buffer.length - 12)).toBe(result.size);
  return result;
}
function canonical(value: unknown): string {
  const normalize = (node: unknown): unknown => typeof node === 'bigint' ? { integer: node.toString() } : Array.isArray(node) ? node.map(normalize) : node !== null && typeof node === 'object' ? Object.fromEntries(Object.entries(node).sort(([a], [b]) => a.localeCompare(b, 'en')).map(([key, item]) => [key, normalize(item)])) : node;
  return JSON.stringify(normalize(value)).replace(/[\u007f-\uffff]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
}
async function historyZip(page: Page): Promise<{ files: Map<string, string>; index: HistoryIndex }> {
  const pending = page.waitForEvent('download'); await page.getByRole('button', { name: '이전 거래 이력 내보내기', exact: true }).click(); const download = await pending;
  expect(download.suggestedFilename()).toBe('회사키우기_거래이력.zip'); const filename = await download.path(); if (!filename) throw new Error('이력 ZIP 파일이 없습니다.');
  const files = zipEntries(await readFile(filename)); const index = JSON.parse(files.get('index.json') ?? '') as HistoryIndex;
  expect(index.format).toBe('company-idle-history-index');
  for (const item of index.files) {
    const envelope = JSON.parse(files.get(item.name) ?? '') as { format: string; hash: string; payload: string };
    expect(envelope.format).toBe('company-idle-history'); const decoded: unknown = deserializeExact(envelope.payload);
    expect(createHash('sha256').update(canonical(decoded)).digest('hex')).toBe(item.hash); expect(envelope.hash).toBe(item.hash);
  }
  return { files, index };
}

test('정상 가져오기 뒤 자동 보관은 체크포인트와 원본 한 ZIP을 함께 유지한다', async ({ page, browser }) => {
  const source = await routes(); const now = await begin(page); await restore(page, source.first, now);
  expect(current(await records(page)).state.extension.history.epoch).toBe(0);
  await page.clock.runFor(6000); await waitEpoch(page, 1);
  const rows = await records(page); const stored = current(rows).state; const cold = rows.filter(row => row.key.startsWith('history:'));
  expect(cold).toHaveLength(1); expect(stored.commandReceipts).toEqual({}); expect(stored.progress.goals.Q01).toEqual(source.first.progress.goals.Q01);
  expect(stored.company.cashMinor).toBeGreaterThanOrEqual(source.first.company.cashMinor); expect(stored.company.departments).toEqual(source.first.company.departments);
  const zip = await historyZip(page); expect(zip.files.size).toBe(2); expect(zip.index.chain.complete).toBe(true); expect(zip.index.currentEpoch).toBe(1);
  const exported = await backup(page); expect(exported.extension.history.previousArchiveHash).toBe(cold[0]!.historyHash);
  const isolated = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: true, viewport: page.viewportSize() ?? { width: 1440, height: 900 } });
  try { const other = await isolated.newPage(); const otherNow = await begin(other, new URL(page.url()).origin); await restore(other, exported, otherNow); await other.getByRole('button', { name: '이전 거래 이력 내보내기', exact: true }).click(); await expect(other.locator('.controller-notices')).toContainText('이 주소에는 별도로 보관된 거래 이력이 없습니다'); expect((await records(other)).filter(row => row.key.startsWith('history:'))).toHaveLength(0); expect((await backup(other)).market.realAccount).toEqual(exported.market.realAccount); }
  finally { await isolated.close(); }
});

test('이력 기록 중 트랜잭션 중단은 이전 정상 세대와 보관 개수를 함께 보존한다', async ({ page }) => {
  const source = await routes(); const now = await begin(page); await restore(page, source.first, now); const beforeRows=await records(page); const before = current(beforeRows).row; const previous=beforeRows.find(row=>row.key==='previous');
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey): IDBRequest<IDBValidKey> { const request = key === undefined ? original.call(this, value) : original.call(this, value, key); if (value !== null && typeof value === 'object' && 'key' in value && typeof value.key === 'string' && value.key.startsWith('history:')) { const transaction = this.transaction; request.addEventListener('success', () => transaction.abort(), { once: true }); } return request; };
    (window as Window & { restoreArchiveFault?: () => void }).restoreArchiveFault = () => { IDBObjectStore.prototype.put = original; };
  });
  await page.getByRole('button', { name: '지금 저장', exact: true }).click(); await expect(page.locator('.runtime-error')).toBeVisible();
  const failed = await records(page); expect(current(failed).row).toEqual(before); expect(failed.find(row=>row.key==='previous')).toEqual(previous); expect(failed.filter(row => row.key.startsWith('history:'))).toHaveLength(0);
  await page.evaluate(() => (window as Window & { restoreArchiveFault?: () => void }).restoreArchiveFault?.());
  await save(page); await waitEpoch(page, 1); expect((await records(page)).filter(row => row.key.startsWith('history:'))).toHaveLength(1); expect((await historyZip(page)).index.chain.complete).toBe(true);
});

test('현재 세대 put의 동기 예외도 이미 대기 중인 이전 세대·이력 기록을 함께 취소한다', async ({ page }) => {
  const source = await routes(); const now = await begin(page); await restore(page, source.first, now); const beforeRows = await records(page); const before = current(beforeRows).row;
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put; const queued = new WeakMap<IDBTransaction, { previous: boolean; archive: boolean }>();
    const browserWindow = window as Window & { restoreSynchronousArchiveFault?: () => void; synchronousArchiveFaultEvidence?: { previous: boolean; archive: boolean } };
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey): IDBRequest<IDBValidKey> {
      const recordKey = value !== null && typeof value === 'object' && 'key' in value && typeof value.key === 'string' ? value.key : '';
      const markers = queued.get(this.transaction) ?? { previous: false, archive: false };
      if (recordKey === 'current' && markers.archive) { browserWindow.synchronousArchiveFaultEvidence = { ...markers }; throw new DOMException('Forced synchronous current put failure', 'QuotaExceededError'); }
      const request = key === undefined ? original.call(this, value) : original.call(this, value, key);
      if (recordKey === 'previous') markers.previous = true; if (recordKey.startsWith('history:')) markers.archive = true; queued.set(this.transaction, markers); return request;
    };
    browserWindow.restoreSynchronousArchiveFault = () => { IDBObjectStore.prototype.put = original; };
  });
  await page.getByRole('button', { name: '지금 저장', exact: true }).click(); await expect(page.locator('.runtime-error')).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { synchronousArchiveFaultEvidence?: { previous: boolean; archive: boolean } }).synchronousArchiveFaultEvidence)).toEqual({ previous: true, archive: true });
  const failed = await records(page); expect(current(failed).row).toEqual(before); expect(failed.find(row => row.key === 'previous')).toEqual(beforeRows.find(row => row.key === 'previous')); expect(failed.filter(row => row.key.startsWith('history:'))).toHaveLength(0); expect(errors).toEqual([]);
  await page.evaluate(() => (window as Window & { restoreSynchronousArchiveFault?: () => void }).restoreSynchronousArchiveFault?.());
  await save(page); await waitEpoch(page, 1); expect((await records(page)).filter(row => row.key.startsWith('history:'))).toHaveLength(1); expect((await historyZip(page)).index.chain.complete).toBe(true); expect(errors).toEqual([]);
});

test('두 회사 복구 뒤 이전 버전 원본과 이름·제품·노하우 입력이 정확히 보존된다', async ({ page }) => {
  const source = await routes(); const now = await begin(page); await restore(page, source.first, now); await expect(page.getByLabel('회사 이름', { exact: true })).toHaveValue(source.first.progress.companyName);
  const original: unknown = deserializeExact(await readFile(path.resolve('tests/fixtures/meta-route-endgame.json'), 'utf8'));
  if (original === null || typeof original !== 'object' || !('schemaVersion' in original) || original.schemaVersion !== 1) throw new Error('원본 1.0 재생 자료가 없습니다.');
  const legacy = original as LegacyGameState; await restore(page, legacy); await expect.poll(async()=>{await page.clock.runFor(100);return current(await records(page)).state.company.companySeconds;},{timeout:60000}).toBeGreaterThanOrEqual(legacy.company.companySeconds+86400); await expect(page.getByLabel('회사 이름', { exact: true })).toHaveValue(legacy.progress.companyName);
  await navigate(page, '제품 포트폴리오'); const inputs = page.locator('.portfolio-fields input'); await expect(inputs).toHaveCount(Object.values(legacy.company.products).filter(p => p.status === 'launched').length); await expect(inputs.first()).toHaveValue('0'); await expect(inputs.last()).toHaveValue('100');
  await navigate(page, '그룹과 지사'); await expect(page.getByLabel('생산에 배치할 점수', { exact: true })).toHaveValue(String(legacy.meta.knowledge.productionPoints)); await expect(page.getByLabel('구매에 배치할 점수', { exact: true })).toHaveValue(String(legacy.meta.knowledge.purchasePoints));
  await navigate(page, '설정과 저장'); const pending = page.waitForEvent('download'); await page.getByRole('button', { name: '이전 버전 원본 백업', exact: true }).click(); const downloaded = await readBackup(await downloadText(await pending));
  // The preserved original predates the controller's resume and wall-anchor update.
  expect(serializeExact(downloaded)).toBe(serializeExact(legacy)); expect((downloaded as LegacyGameState).economyVersion).toBe('1.0');
  const migrated = await backup(page); expect(migrated.schemaVersion).toBe(2); expect(migrated.meta.knowledge).toEqual(legacy.meta.knowledge); expect(migrated.company.portfolio).toEqual(legacy.company.portfolio);
});

test('보관 구간이 빠지면 게임 권리는 유지하고 ZIP 검증 목록에 부분 이력을 명시한다', async ({ page }) => {
  const source = await routes(); const now = await begin(page); await restore(page, source.first, now); await save(page); await waitEpoch(page, 1);
  expect(current(await records(page)).state.extension.history.previousArchiveHash).toBe(source.expectedFirstArchiveHash);
  await restore(page, source.second, now); await save(page); await waitEpoch(page, 2); expect((await historyZip(page)).index.chain.complete).toBe(true);
  const before = await backup(page);
  await page.evaluate(async () => { const db = await new Promise<IDBDatabase>(resolve => { const request = indexedDB.open('company-idle-game', 1); request.onsuccess = () => resolve(request.result); }); try { await new Promise<void>((resolve, reject) => { const transaction = db.transaction('records', 'readwrite'); transaction.objectStore('records').delete('history:00000000-0000-4000-8000-000000000701:1'); transaction.oncomplete = () => resolve(); transaction.onabort = () => reject(transaction.error); }); } finally { db.close(); } });
  const partial = await historyZip(page); expect(partial.index.chain.complete).toBe(false); expect(partial.index.chain.missingEpochRanges).toEqual([[1, 1]]); expect(partial.files.size).toBe(2);
  await expect(page.locator('.controller-notices')).toContainText('부분 이력'); expect(serializeExact(await backup(page))).toBe(serializeExact(before));
});

test('저장 SHA를 다시 계산한 악성 원본 이력도 내보내지 않고 현재 회사를 보존한다', async ({ page }) => {
  const source = await routes(); const now = await begin(page); await restore(page, source.first, now); await save(page); await waitEpoch(page, 1); const before = current(await records(page)).row;
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const request = indexedDB.open('company-idle-game', 1); request.onsuccess = () => resolve(request.result); });
    try { const row = await new Promise<{ key: string; payload: string; checksum: string }>(resolve => { const request = db.transaction('records', 'readonly').objectStore('records').get('history:00000000-0000-4000-8000-000000000701:1'); request.onsuccess = () => resolve(request.result as { key: string; payload: string; checksum: string }); }); const archive = JSON.parse(row.payload) as { nextCheckpoint: { market: { real: { cashMinor: { __exactInteger: string } } } } }; archive.nextCheckpoint.market.real.cashMinor.__exactInteger = '1'; row.payload = JSON.stringify(archive); row.checksum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(row.payload)))].map(byte => byte.toString(16).padStart(2, '0')).join(''); await new Promise<void>((resolve, reject) => { const transaction = db.transaction('records', 'readwrite'); transaction.objectStore('records').put(row); transaction.oncomplete = () => resolve(); transaction.onabort = () => reject(transaction.error); }); }
    finally { db.close(); }
  });
  const downloads: Download[] = []; page.on('download', item => downloads.push(item)); await page.getByRole('button', { name: '이전 거래 이력 내보내기', exact: true }).click(); await expect(page.locator('.controller-notices')).toContainText('보관 기록의 원장이 다릅니다');
  expect(downloads).toHaveLength(0); const after = await records(page); expect(current(after).row).toEqual(before); expect(after.filter(row => row.key.startsWith('history:'))).toHaveLength(1); expect((await backup(page)).company.departments).toEqual(source.first.company.departments);
});
