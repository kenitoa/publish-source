import { beforeAll, describe, expect, it } from 'vitest';
import { ECONOMY, GOAL_BY_ID, RESEARCH } from '../content/catalog';
import { deserializeExact, serializeExact } from '../infrastructure/codec';
import { advanceGame, createGame, tickGame, type GameState, type PlayerIntent } from './game';
import { assertGameState, SaveValidationError, validateGameState } from './save-validation';

const SEED = '0123456789abcdef0123456789abcdef';
let sequence = 0;
function fresh(): GameState { return createGame(1000, SEED, '00000000-0000-4000-8000-000000000001'); }
function act(state: GameState, intent: PlayerIntent): GameState {
  const applied = tickGame(state, [{ id: `validation-command-${++sequence}`, intent }]);
  expect(applied.results[0]?.result).toMatchObject({ ok: true });
  return applied.state;
}
function boot(): GameState {
  let state = act(fresh(), { type: 'tutorial_skip' });
  for (const department of ['sales', 'development', 'delivery']) state = act(state, { type: 'upgrade_department', payload: { department, targetLevel: 2 } });
  return state;
}

describe('untrusted whole-game restore validation', () => {
  let stage2: GameState;
  beforeAll(() => {
    stage2 = advanceGame(boot(), 1000).state;
    stage2 = act(stage2, { type: 'approve_gate', payload: { gateId: 'GATE02' } });
  });
  it('accepts a fresh canonical snapshot without changing it', () => {
    const state = fresh(); const before = serializeExact(state);
    expect(validateGameState(state)).toBe(true);
    assertGameState(state); expect(serializeExact(state)).toBe(before);
  });
  it('round-trips an actual grant, hires, upgrades, market ticks and office approval', () => {
    const restored: unknown = deserializeExact(serializeExact(stage2));
    expect(() => assertGameState(restored)).not.toThrow();
    expect(stage2.company.officeStage).toBe(2);
    expect(stage2.progress.goals.Q01?.claimed).toBe(true);
    expect(stage2.progress.claimIds).toContain('Q01');
    expect(stage2.progress.ownedRewards).toEqual(expect.arrayContaining(GOAL_BY_ID.get('Q01')!.reward.items));
    expect(stage2.progress.goals.Q05?.completedAt).toBe(stage2.progress.goals.GATE02?.completedAt);
  });
  it('keeps claimed cosmetic ownership and rejects both duplicate claims and invented ownership', () => {
    let state = act(structuredClone(stage2), { type: 'claim_achievement', payload: { goalId: 'A02' } });
    expect(validateGameState(state)).toBe(true);
    state.progress.claimIds.push('A02'); expect(validateGameState(state)).toBe(false);
    state = structuredClone(stage2); state.progress.ownedRewards.push('unknown_free_cash_reward');
    expect(validateGameState(state)).toBe(false);
  });
  it('restores active jobs, FIFO research completion, product launch and a canceled research refund', () => {
    let state = act(structuredClone(stage2), { type: 'start_research', payload: { researchId: 'RE01' } });
    state = act(state, { type: 'queue_research', payload: { researchId: 'RE03' } });
    expect(validateGameState(state)).toBe(true);
    state = advanceGame(state, RESEARCH.research.find(item => item.id === 'RE01')!.seconds).state;
    expect(state.company.completedResearchIds).toContain('RE01');
    // A queued job keeps its FIFO position without reserving money. It starts
    // on the first later second with enough actual cash, rather than for free.
    expect(state.company.researchQueue[0]).toBe('RE03');
    expect(validateGameState(state)).toBe(true);
    for (let waited = 0; waited < 1000 && !state.company.researchJob; waited++) state = tickGame(state).state;
    expect(state.company.researchJob?.entityId).toBe('RE03');
    expect(validateGameState(state)).toBe(true);
    state = act(state, { type: 'cancel_research' }); expect(validateGameState(state)).toBe(true);
    state = act(state, { type: 'start_product', payload: { productId: 'P02' } }); expect(validateGameState(state)).toBe(true);
    state = advanceGame(state, ECONOMY.products.find(item => item.id === 'P02')!.developmentDurationSeconds).state;
    expect(state.company.products.P02?.status).toBe('launched'); expect(validateGameState(state)).toBe(true);
  });
  it('round-trips real budget transfers and an actual same-issuer buy-sell achievement', () => {
    let state = advanceGame(structuredClone(stage2), 5000).state;
    state = act(state, { type: 'approve_budget', payload: { budgetMinor: '10000' } });
    const identity = () => ({ ruleVersion: state.market.ruleVersion, tick: state.market.tick, snapshotRevision: state.market.snapshotRevision });
    state = act(state, { type: 'market_order', payload: { symbol: 'LIFE', side: 'BUY', quantity: '1', quote: identity() } });
    state = act(state, { type: 'market_order', payload: { symbol: 'LIFE', side: 'SELL', quantity: '1', quote: identity() } });
    expect(state.progress.goals.A09?.completedAt).not.toBeNull();
    expect(validateGameState(state)).toBe(true);
    state = act(state, { type: 'withdraw_investment', payload: { amountMinor: '100' } });
    expect(validateGameState(deserializeExact(serializeExact(state)))).toBe(true);
  });
  it('does not convert a fee lesson into a real trading achievement', () => {
    const state = act(fresh(), { type: 'read_explainer', payload: { id: 'fees' } });
    expect(validateGameState(state)).toBe(true);
    state.progress.goals.A09!.completedAt = state.company.companySeconds;
    expect(validateGameState(state)).toBe(false);
  });
  it('accepts original report read IDs and retained older plan report IDs, but rejects invented reports', () => {
    let state = act(fresh(), { type: 'read_report', payload: { reportId: 'business-current' } });
    state = act(state, { type: 'read_report', payload: { reportId: 'investment-current' } });
    state = act(state, { type: 'pin_goal', payload: { goalId: 'GR-RE01' } });
    state = act(state, { type: 'read_report', payload: { reportId: 'plan-1' } });
    for (let index = 0; index < 31; index++) state = act(state, { type: 'pin_goal', payload: { goalId: 'GR-RE01' } });
    expect(state.progress.planHistory).toHaveLength(30);
    expect(validateGameState(state)).toBe(true);
    state.progress.facts.readReportIds = ['own-period-99999']; expect(validateGameState(state)).toBe(false);
    state.progress.facts.readReportIds = ['unknown-report']; expect(validateGameState(state)).toBe(false);
  });
  it('rejects actual public-period gross and cost anchors that disagree with company totals', () => {
    const gross = fresh(); gross.meta.periodOpeningProductionGrossMinor = 1n; expect(validateGameState(gross)).toBe(false);
    const cost = fresh(); cost.meta.periodOpeningOperatingCostMinor = 1n; expect(validateGameState(cost)).toBe(false);
  });
  it('requires original company evidence for automatic payment and research completion', () => {
    const state = fresh(); state.progress.goals.A08!.completedAt = 0;
    expect(validateGameState(state)).toBe(false);
    const research = fresh(); research.progress.goals['GR-RE01']!.completedAt = 0;
    expect(validateGameState(research)).toBe(false);
  });
  it('rejects future versions and missing required records without a fallback game', () => {
    for (const mutation of [
      (state: Record<string, unknown>) => { state['schemaVersion'] = 3; },
      (state: Record<string, unknown>) => { state['economyVersion'] = '2.0'; },
      (state: Record<string, unknown>) => { state['contentVersion'] = '1.2'; },
      (state: Record<string, unknown>) => { delete state['clock']; },
      (state: Record<string, unknown>) => { state['futureSystem'] = {}; },
    ]) {
      const value: Record<string, unknown> = { ...fresh() }; mutation(value);
      expect(() => assertGameState(value)).toThrow(SaveValidationError);
    }
    const missing = fresh(); delete missing.progress.goals['GP-P01']; expect(validateGameState(missing)).toBe(false);
  });
  it('requires one shared integer timeline for the company, clock, meta and market', () => {
    for (const change of [
      (state: GameState) => { state.clock.simulationSeconds++; },
      (state: GameState) => { state.meta.lastCompanySeconds++; },
      (state: GameState) => { state.market.tick++; state.market.snapshotRevision++; },
      (state: GameState) => { state.clock.wallAnchorMs = 1.5; },
    ]) { const state = fresh(); change(state); expect(validateGameState(state)).toBe(false); }
  });
  it('rejects company-investment money copied into only one side of the transfer', () => {
    const state = structuredClone(stage2);
    state.company.cashMinor -= 100n; state.company.ledgerTotals.investment_transfer = -100n;
    expect(validateGameState(state)).toBe(false);
  });
  it('rejects a hire marked free while cash and a forged balanced ledger still agree', () => {
    const state = fresh(); state.company.coordinatorHired = true;
    expect(validateGameState(state)).toBe(false);
  });
  it('requires gate approval and prerequisite goals to agree', () => {
    const state = structuredClone(stage2); state.progress.goals.GATE02!.completedAt = null;
    expect(validateGameState(state)).toBe(false);
    const noPrerequisite = structuredClone(stage2); noPrerequisite.progress.goals.Q03!.completedAt = null;
    expect(validateGameState(noPrerequisite)).toBe(false);
  });
  it('preserves per-plan completion and claims while starting a new plan', () => {
    let state = act(structuredClone(stage2), { type: 'pin_goal', payload: { goalId: 'GR-RE01' } });
    state = act(state, { type: 'record_goal_action', payload: { goalId: 'OV-001', actionId: 'review', nextAction:'개발 부서를 2레벨로 올리고 생산 병목을 비교한다' } });
    state = act(state, { type: 'claim_quest', payload: { goalId: 'OV-001' } });
    expect(validateGameState(state)).toBe(true);
    state = act(state, { type: 'pin_goal', payload: { goalId: 'department:development:5' } });
    expect(validateGameState(state)).toBe(true);
    expect(state.progress.goals['OV-001']!.completedAt).toBeNull();
    expect(state.progress.claimIds).toContain('OV-001:plan:1');
    state.progress.planHistory[0]!.completedSessionGoalIds = []; expect(validateGameState(state)).toBe(false);
  });
  it('bounds dynamic progress maps, notification history, settings and plan history', () => {
    for (const change of [
      (state: GameState) => { state.progress.facts['lifetimeProductionGrossMinor'] = 999999999n; },
      (state: GameState) => { state.progress.sessionFacts['plan.saved'] = 'true'; },
      (state: GameState) => { state.progress.notifications = Array.from({ length: 101 }, () => ({ id: 'goal:Q01', title: 'over limit', atSeconds: 0, read: false })); },
      (state: GameState) => { state.progress.settings.volume = 1.1; },
      (state: GameState) => { state.progress.planId = 31; },
      (state: GameState) => { state.progress.pinnedGoalId = 'department:sales:51'; },
    ]) { const state = fresh(); change(state); expect(validateGameState(state)).toBe(false); }
  });
  it('accepts exact partial-second resume arithmetic and rejects fractional or inconsistent times', () => {
    const state = advanceGame(fresh(), 2).state;
    state.resumeReport = { id: 'resume-1', wallGapMs: 2500, recognizedSeconds: 2, discardedSeconds: 0,
      grossMinor: state.company.lifetimeProductionGrossMinor, operatingNetMinor: state.company.operatingNetMinor,
      cashChangeMinor: state.company.operatingNetMinor, marketCashChangeMinor: 0n, completedIds: [], acknowledged: false };
    expect(validateGameState(state)).toBe(true);
    state.resumeReport.wallGapMs = 2500.5; expect(validateGameState(state)).toBe(false);
    state.resumeReport.wallGapMs = 2500; state.resumeReport.recognizedSeconds = 1; expect(validateGameState(state)).toBe(false);
  });
  it('rejects excess offline recognition and modified 20-percent operating costs', () => {
    const state = advanceGame(fresh(), 2).state;
    state.resumeReport = { id: 'resume-2', wallGapMs: 86_401_000, recognizedSeconds: 86_401, discardedSeconds: 0,
      grossMinor: 0n, operatingNetMinor: 0n, cashChangeMinor: 0n, marketCashChangeMinor: 0n, completedIds: [], acknowledged: false };
    expect(validateGameState(state)).toBe(false);
    state.resumeReport.wallGapMs = 2000; state.resumeReport.recognizedSeconds = 2;
    state.resumeReport.grossMinor = 100n; state.resumeReport.operatingNetMinor = 100n; expect(validateGameState(state)).toBe(false);
  });
  it('rejects a fabricated first ending and a changed campaign final product', () => {
    const state = fresh(); state.progress.viewedEndingIds = ['E02']; state.progress.activeEndingTheme = 'E02';
    expect(validateGameState(state)).toBe(false);
    const campaign = fresh(); campaign.company.campaignCompleted = true; campaign.company.approvedGateIds.push('GATE07');
    expect(validateGameState(campaign)).toBe(false);
  });
  it('rejects prototype objects, cyclic objects, sparse arrays and unbounded depth', () => {
    expect(validateGameState(new Date())).toBe(false);
    const cycle: Record<string, unknown> = {}; cycle['cycle'] = cycle; expect(validateGameState(cycle)).toBe(false);
    const sparse = fresh(); sparse.progress.ownedRewards = new Array<string>(2); expect(validateGameState(sparse)).toBe(false);
    let deep: Record<string, unknown> = {}; const root = deep;
    for (let index = 0; index < 66; index++) { const next = {}; deep['next'] = next; deep = next; }
    expect(validateGameState(root)).toBe(false);
  });
});
