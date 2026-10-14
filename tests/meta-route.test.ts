import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { verifyMarketRoute, verifyMetaRoute } from '../scripts/verify-meta-route';
import { deserializeExact, serializeExact } from '../src/infrastructure/codec';
import { assertGameState } from '../src/domain/save-validation';
import { migrateGameState } from '../src/domain/migration';

function realCampaignFixture() {
  const state: unknown = deserializeExact(readFileSync(resolve('tests/fixtures/campaign-endgame.json'), 'utf8'));
  return migrateGameState(state);
}
function saveEvidence(name: string, state: unknown, report: unknown, journal: unknown): void {
  const directory = resolve('output/verification'); mkdirSync(directory, { recursive: true });
  writeFileSync(resolve(directory, `${name}-report.json`), JSON.stringify(report, null, 2), 'utf8');
  writeFileSync(resolve(directory, `${name}-journal.json`), JSON.stringify(journal, null, 2), 'utf8');
  writeFileSync(resolve('tests/fixtures', `${name}-v11-endgame.json`), serializeExact(state), 'utf8');
}

describe('real endgame integration routes', () => {
  it.skipIf(process.env['RUN_META_ROUTE'] !== '1')('replays separate branch support, real branch settlement, IPO issuance and the following actual dividend period', () => {
    const result = verifyMetaRoute(realCampaignFixture(), { onProgress: message => console.info(message) });
    expect(result.report.status).toBe('PASS'); expect(Object.values(result.report.checks).every(Boolean)).toBe(true);
    expect(result.report.branch.representativeCompletions).toBe(3);
    expect(result.report.branch.knowledgeGranted).toBe('1'); expect(result.report.branch.duplicateTransferMinor).toBe('0');
    expect(result.report.ipo.founderOwnershipBps).toBe(8000); expect(result.report.ipo.duplicateIssueProceedsMinor).toBe('0');
    expect(BigInt(result.report.ipo.corporateDividendMinor)).toBeGreaterThan(0n);
    expect(result.report.fullDayReplay.seconds).toBe(86_400); assertGameState(result.state);
    saveEvidence('meta-route', result.state, result.report, result.journal);
  }, 240_000);
  it.skipIf(process.env['RUN_META_ROUTE'] !== '1')('replays actual NPC buy-sell, limit fill/cancel, reserved dividend rights and dividend withdrawal', () => {
    const result = verifyMarketRoute(realCampaignFixture(), { onProgress: message => console.info(message) });
    expect(result.report.status).toBe('PASS'); expect(Object.values(result.report.checks).every(Boolean)).toBe(true);
    expect(result.report.realBuyFillCount).toBe(2); expect(result.report.realSellFillCount).toBe(1);
    expect(result.report.limitFilledQuantity).toBe('1'); expect(result.report.canceledReservationAfterMinor).toBe('0');
    expect(result.report.dividendRights).toBe('2'); expect(BigInt(result.report.positiveDividendMinor)).toBeGreaterThan(0n);
    expect(result.report.transferredDividendMinor).toBe(result.report.positiveDividendMinor); assertGameState(result.state);
    saveEvidence('market-route', result.state, result.report, result.journal);
  }, 240_000);
});
