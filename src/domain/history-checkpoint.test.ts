import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deserializeExact, serializeExact } from '../infrastructure/codec';
import { advanceGame, applyGameCommand, createGame, gameObservations, tickGame, type GameState } from './game';
import { migrateGameState } from './migration';
import { assertGameState, validateGameState } from './save-validation';
import { checkpointDigest, historyArchiveHash, planHistorySeal, shouldSealHistory, validateHistoryCheckpoint, verifyHistoryArchive } from './history-checkpoint';

function fixture(name: string): GameState { return migrateGameState(deserializeExact(readFileSync(`tests/fixtures/${name}.json`, 'utf8'))); }
function fresh(): GameState { return createGame(1000, '0123456789abcdef0123456789abcdef', '00000000-0000-4000-8000-000000000501'); }
function act(state: GameState, sequence: number): GameState { return applyGameCommand(state, { id: `${state.lineageId}:e${state.extension.history.epoch}:save-${sequence}`, intent: { type: 'save' } }).state; }

describe('bounded history checkpoints preserve economic evidence', () => {
  it('seals 1200 actual commands into independent SHA chained archives while the hot state stays bounded', () => {
    let state = fresh(); const archives = []; const sizes: number[] = [];
    for (let index = 0; index < 1200; index++) {
      state = act(state, index);
      if (shouldSealHistory(state)) { assertGameState(state); const plan = planHistorySeal(state); state = plan.state; assertGameState(state); archives.push(plan.archive); sizes.push(serializeExact(state).length); }
    }
    expect(archives).toHaveLength(4); expect(state.extension.history.epoch).toBe(4); expect(state.commandReceipts).toEqual({});
    for (const [index, archive] of archives.entries()) { expect(archive.previousArchiveHash).toBe(index ? historyArchiveHash(archives[index - 1]!) : null); expect(Object.keys(archive.removed.commandReceipts)).toHaveLength(300); expect(verifyHistoryArchive(archive, archive.previousArchiveHash, historyArchiveHash(archive))).toBe(true); }
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThan(1000);
    expect(validateGameState(deserializeExact(serializeExact(state)))).toBe(true);
    const old = applyGameCommand(state, { id: `${state.lineageId}:e0:save-1`, intent: { type: 'save' } });
    expect(old.result.code).toBe('ARCHIVED_REQUEST'); expect(old.state).toBe(state);
    const current = act(state, 1201); expect(current.commandReceipts).toHaveProperty(`${state.lineageId}:e4:save-1201`);
  });
  it('archives 1200 actual paid buy/sell fills without losing fees, cost basis, dividends or duplicate protection', () => {
    let state = fixture('market-route-v11-endgame'); let totalFees = 0n; const startingCash = state.market.realAccount.cashMinor;
    const originalGoals = structuredClone(state.progress.goals); const archives = [];
    for (let index = 0; index < 1200; index++) {
      const command = { id: `${state.lineageId}:e${state.extension.history.epoch}:trade-${index}`, intent: { type: 'market_order', payload: { symbol: 'LIFE', side: index % 2 ? 'SELL' : 'BUY', quantity: '1', quote: { ruleVersion: state.market.ruleVersion, tick: state.market.tick, snapshotRevision: state.market.snapshotRevision } } } };
      const applied = applyGameCommand(state, command); expect(applied.result.ok).toBe(true); state = applied.state;
      totalFees += state.market.realAccount.ledger.at(-1)!.feeMinor!;
      expect(applyGameCommand(state, command).state).toBe(state);
      if (shouldSealHistory(state)) { const sealed = planHistorySeal(state); state = sealed.state; assertGameState(state); expect(verifyHistoryArchive(sealed.archive, sealed.archive.previousArchiveHash, historyArchiveHash(sealed.archive))).toBe(true); archives.push(sealed.archive); }
    }
    expect(archives.length).toBeGreaterThanOrEqual(6); expect(state.market.realAccount.cashMinor).toBe(startingCash - totalFees);
    expect(state.market.realAccount.ledger.length).toBeLessThan(200); expect(state.progress.goals).toEqual(originalGoals);
    assertGameState(deserializeExact(serializeExact(state))); expect(gameObservations(state).confirmedRealBuyFillCount).toBeGreaterThanOrEqual(602);
  });
  it('preserves exact claims for 130 real session plans with only the latest 30 claim IDs hot', () => {
    let state = fresh(); let commandIndex = 0; const archives = [];
    const apply = (type: string, payload: Record<string, unknown>) => { const result = applyGameCommand(state, { id: `${state.lineageId}:e${state.extension.history.epoch}:plan-${++commandIndex}`, intent: { type, payload } }); expect(result.result.ok).toBe(true); state = result.state; if (shouldSealHistory(state)) { const sealed = planHistorySeal(state); state = sealed.state; assertGameState(state); archives.push(sealed.archive); } };
    for (let plan = 0; plan < 130; plan++) { apply('pin_goal', { goalId: 'Q01' }); apply('record_goal_action', { goalId: 'OV-001', actionId: 'review', nextAction: '도입 지원금을 확인하고 영업 부서를 강화한다.' }); apply('claim_quest', { goalId: 'OV-001' }); }
    const sealed = planHistorySeal(state); state = sealed.state; assertGameState(state); archives.push(sealed.archive);
    expect(state.progress.claimIds.filter(id => id.startsWith('OV-001'))).toHaveLength(30);
    expect(state.extension.history.checkpoint!.archivedPlanClaimCounts['OV-001']).toBe(100);
    expect(state.extension.history.checkpoint!.archivedPlanClaimCounts['OV-002']).toBe(0);
    expect(state.extension.history.checkpoint!.claimedPlanThroughId).toBe(100);
    expect(archives.reduce((sum, archive) => sum + archive.removed.claimIds.length, 0)).toBe(100);
    expect(state.progress.ownedRewards).toEqual(['기본 책상','작은 화분']);
    for (const archive of archives) expect(verifyHistoryArchive(archive, archive.previousArchiveHash, historyArchiveHash(archive))).toBe(true);
  });
  it('retains a partial order fee prefix across sealing and a later practice reset', () => {
    let state = fixture('market-route-v11-endgame');
    const apply = (type: string, payload: Record<string, unknown> = {}) => { const outcome = applyGameCommand(state, { id: `${state.lineageId}:e${state.extension.history.epoch}:${type}-${state.market.revision}`, intent: { type, payload } }); expect(outcome.result.ok).toBe(true); state = outcome.state; };
    apply('practice_reset');
    apply('practice_order', { symbol: 'LIFE', side: 'BUY', kind: 'limit', quantity: '40', limitPriceMinor: (state.market.issuers.LIFE.priceMinor + 100n).toString(), expiryTicks: 96 });
    state = advanceGame(state, 900).state; expect(state.market.practiceAccount.orders[0]?.status).toBe('PARTIAL');
    state = planHistorySeal(state).state; assertGameState(state);
    state = advanceGame(state, 900).state; expect(state.market.practiceAccount.orders[0]?.status).toBe('FILLED'); assertGameState(state);
    apply('practice_reset'); assertGameState(state); state = planHistorySeal(state).state; assertGameState(state);
    expect(state.market.practiceAccount.cashMinor).toBe(100000n); expect(state.market.practiceAccount.holdings.LIFE.quantity).toBe(0n);
  });
  it('keeps real company and six public issuer dividends exact across subsequent daily disclosures', () => {
    let state = planHistorySeal(fixture('meta-route-v11-endgame')).state;
    const oldWallet = state.meta.ipo.personalCashMinor; const archives = [];
    for (let period = 0; period < 2; period++) {
      state = advanceGame(state, 86400).state; assertGameState(state);
      const sealed = planHistorySeal(state); state = sealed.state; assertGameState(state);
      expect(verifyHistoryArchive(sealed.archive, sealed.archive.previousArchiveHash, historyArchiveHash(sealed.archive))).toBe(true); archives.push(sealed.archive);
    }
    expect(state.meta.ipo.personalCashMinor).toBeGreaterThan(oldWallet); expect(state.extension.history.checkpoint!.meta.disclosureCount).toBeGreaterThanOrEqual(1);
    expect(state.meta.ipo.personalCashMinor).toBe(state.extension.history.checkpoint!.meta.founderDividendMinor + state.meta.ipo.disclosures.reduce((sum, d) => sum + d.founderDividendMinor, 0n));
    expect(archives[1]!.previousArchiveHash).toBe(historyArchiveHash(archives[0]!));
  }, 120000);
  it.skipIf(process.env['RUN_LONG_HISTORY'] !== '1')('replays 35 actual simulated days with bounded hot histories and a recoverable SHA chain', () => {
    let state = fixture('meta-route-v11-endgame'); const sizes: number[] = []; let previousHash: string | null = null;
    for (let period = 0; period < 35; period++) {
      state = advanceGame(state, 86400).state; assertGameState(state);
      const sealed = planHistorySeal(state); state = sealed.state; assertGameState(state);
      expect(verifyHistoryArchive(sealed.archive, previousHash, historyArchiveHash(sealed.archive))).toBe(true);
      previousHash = historyArchiveHash(sealed.archive); sizes.push(serializeExact(state).length);
      expect(state.meta.companyPeriods).toHaveLength(2); expect(state.meta.ipo.disclosures).toHaveLength(2);
      expect(state.market.issuers.LIFE.earnings).toHaveLength(2);
    }
    expect(state.extension.history.archiveCount).toBe(35); expect(Math.max(...sizes)).toBeLessThan(250000);
    assertGameState(deserializeExact(serializeExact(state)));
  }, 900000);
  for (const name of ['campaign-v11-endgame','meta-route-v11-endgame','market-route-v11-endgame']) it(`preserves genuine ${name} wallet, goal and first-completion evidence`, () => {
    const state = fixture(name); const before = serializeExact(state); const observations = gameObservations(state);
    const sealed = planHistorySeal(state); expect(serializeExact(state)).toBe(before); assertGameState(sealed.state);
    expect(sealed.state.progress.goals).toEqual(state.progress.goals); expect(sealed.state.progress.completionSnapshot).toEqual(state.progress.completionSnapshot);
    expect(sealed.state.market.realAccount.cashMinor).toBe(state.market.realAccount.cashMinor);
    expect(sealed.state.market.realAccount.holdings).toEqual(state.market.realAccount.holdings);
    expect(sealed.state.meta.ipo.personalCashMinor).toBe(state.meta.ipo.personalCashMinor);
    expect(sealed.state.meta.knowledge).toEqual(state.meta.knowledge);
    expect(gameObservations(sealed.state)).toEqual(observations); expect(sealed.state.meta.companyPeriods.length).toBeLessThanOrEqual(2);
    expect(sealed.state.meta.branchHistory).toHaveLength(0); expect(sealed.state.market.realAccount.ledger).toHaveLength(0);
    const next = tickGame(sealed.state).state; assertGameState(next);
    const resealed = planHistorySeal(next); assertGameState(resealed.state); expect(resealed.archive.previousArchiveHash).toBe(historyArchiveHash(sealed.archive));
  });
  it('rejects checkpoint tampering, booleans, wrong lineage, wallet and dividends without weakening schema1', () => {
    const sealed = planHistorySeal(fixture('market-route-v11-endgame')).state;
    expect(validateGameState(sealed)).toBe(true);
    for (const mutate of [
      (s: GameState) => { s.extension.history.checkpoint!.meta.branchRepresentativeReady = 'true' as unknown as boolean; },
      (s: GameState) => { s.extension.history.checkpoint!.market.real.cashMinor++; },
      (s: GameState) => { s.extension.history.checkpoint!.lineageId = 'different'; },
      (s: GameState) => { s.extension.history.checkpoint!.market.issuers.LIFE.totalDividendMinor++; },
      (s: GameState) => { s.market.realAccount.cashMinor++; },
      (s: GameState) => { s.market.realAccount.practice = true; },
    ]) { const changed = structuredClone(sealed); mutate(changed); expect(validateGameState(changed)).toBe(false); }
    const changed = structuredClone(sealed); changed.extension.history.checkpoint!.market.real.cashMinor++;
    const { digest: _, ...summary } = changed.extension.history.checkpoint!; void _;
    changed.extension.history.checkpoint!.digest = checkpointDigest(summary);
    expect(validateHistoryCheckpoint(changed.extension.history.checkpoint, changed.lineageId, changed.company.companySeconds, changed.extension.history.epoch)).toBe(false);
    expect(validateGameState(changed)).toBe(false);
    const counter = structuredClone(sealed); counter.extension.history.checkpoint!.market.real.buyCount++;
    const { digest: counterDigest, ...counterSummary } = counter.extension.history.checkpoint!; void counterDigest;
    counter.extension.history.checkpoint!.digest = checkpointDigest(counterSummary);
    expect(validateGameState(counter)).toBe(false);
    const invented = planHistorySeal(fresh()).state; invented.extension.history.checkpoint!.market.real.buySellPairs = 1;
    const { digest: inventedDigest, ...inventedSummary } = invented.extension.history.checkpoint!; void inventedDigest;
    invented.extension.history.checkpoint!.digest = checkpointDigest(inventedSummary); expect(validateGameState(invented)).toBe(false);
  });
});
