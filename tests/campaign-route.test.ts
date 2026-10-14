import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { verifyGreedyCampaignRoute } from '../scripts/verify-campaign-route';
import { createGame, tickGame, type GameCommand, type GameState, type PlayerIntent } from '../src/domain/game';
import { shouldEvaluateProgress } from '../src/domain/progress-schedule';
import type { CompanyEvent } from '../src/domain/company-types';
import { serializeExact } from '../src/infrastructure/codec';
import { assertGameState } from '../src/domain/save-validation';

const SEED = '0123456789abcdef0123456789abcdef';
const LINEAGE = '00000000-0000-4000-8000-000000000101';
function stateAtOne(): GameState { return tickGame(createGame(1000, SEED, LINEAGE)).state; }

describe('exact progress evaluation schedule', () => {
  it('skips a quiet earning second while leaving no hardcoded periodic sample', () => {
    const before = stateAtOne(); const after = tickGame(before).state;
    expect(shouldEvaluateProgress(before, after, [], false)).toBe(false);
    expect(shouldEvaluateProgress(createGame(1000, SEED, LINEAGE), before, [], false)).toBe(true);
    expect(shouldEvaluateProgress(before, after, [], true)).toBe(true);
    const events: CompanyEvent[] = [{ id: 'rank-example', atSeconds: after.company.companySeconds, type: 'staff_rank_up', entityId: 'S01' }];
    expect(shouldEvaluateProgress(before, after, events, false)).toBe(true);
  });
  it('evaluates the exact first gross milestone second and skips both sides otherwise', () => {
    const before = stateAtOne(); const after = structuredClone(before);
    before.company.lifetimeProductionGrossMinor = 24_998n; after.company.lifetimeProductionGrossMinor = 24_999n;
    expect(shouldEvaluateProgress(before, after, [], false)).toBe(false);
    after.company.lifetimeProductionGrossMinor = 25_000n;
    expect(shouldEvaluateProgress(before, after, [], false)).toBe(true);
    before.company.lifetimeProductionGrossMinor = 25_000n; after.company.lifetimeProductionGrossMinor = 25_001n;
    expect(shouldEvaluateProgress(before, after, [], false)).toBe(false);
  });
  it('observes late campaign gross and the exact product delivery threshold', () => {
    const before = stateAtOne(); const after = structuredClone(before);
    before.company.lifetimeProductionGrossMinor = 499_999_999_999n; after.company.lifetimeProductionGrossMinor = 500_000_000_000n;
    expect(shouldEvaluateProgress(before, after, [], false)).toBe(true);
    before.company.lifetimeProductionGrossMinor = after.company.lifetimeProductionGrossMinor;
    before.company.products.P01!.quantityMicro = 999_999_999n; after.company.products.P01!.quantityMicro = 1_000_000_000n;
    expect(shouldEvaluateProgress(before, after, [], false)).toBe(true);
  });
  it('detects automatic payment, rank, department and product changes without commands', () => {
    const before = stateAtOne();
    for (const change of [
      (after: GameState) => { after.company.successfulPaidReservationUpgradeCount++; },
      (after: GameState) => { after.company.departments.sales.level++; },
      (after: GameState) => { after.company.staff.S01!.hired = true; },
      (after: GameState) => { after.company.staff.S01!.xp = 60; },
      (after: GameState) => { after.company.products.P02!.status = 'launched'; },
      (after: GameState) => { after.company.completedResearchIds.push('RE01'); },
    ]) {
      const after = structuredClone(before);
      change(after); expect(shouldEvaluateProgress(before, after, [], false)).toBe(true);
    }
    const focusing = structuredClone(before); focusing.company.focusEndsAt = 45;
    expect(shouldEvaluateProgress(focusing, before, [], false)).toBe(true);
  });
  it('observes market and own disclosure boundaries', () => {
    const before = stateAtOne(); const after = structuredClone(before);
    after.market.tick++; expect(shouldEvaluateProgress(before, after, [], false)).toBe(true);
    after.market.tick = before.market.tick;
    after.meta.companyPeriods.push({ id: 1, endedAt: 86_400, grossMinor: 1n, operatingCostMinor: 0n, operatingProfitMinor: 1n });
    expect(shouldEvaluateProgress(before, after, [], false)).toBe(true);
  });
});

describe('greedy full campaign route using real production', () => {
  it.skipIf(process.env['RUN_CAMPAIGN_ROUTE'] !== '1')('completes all 30 quests with eight chosen products/staff, minimum RE12 research and no stock/focus/event', () => {
    const { state, report, journal } = verifyGreedyCampaignRoute({ onProgress: message => console.info(message) });
    expect(() => assertGameState(state)).not.toThrow();
    expect(report.completedMainQuestIds).toHaveLength(30); expect(report.approvedGateIds).toHaveLength(6);
    expect(report.initialCashMinor).toBe('20000'); expect(report.tutorialGrantMinor).toBe('4000');
    expect(report.chosenProductIds).toHaveLength(8); expect(report.chosenStaffIds).toHaveLength(8); expect(report.researchClosureIds).toHaveLength(10);
    expect(report.flagshipContract.quantityMicro).toBe('100000000000'); expect(report.status).toBe('PASS');
    expect(report.forbiddenActions).toEqual({ marketCommands: 0, focusCommands: 0, eventCommands: 0, branchCommands: 0, directEconomicStateWrites: 0 });
    expect(state.market.realAccount.ledger).toHaveLength(0); expect(state.market.practiceAccount.ledger).toHaveLength(0);
    expect(state.company.focusEndsAt).toBe(0); expect(state.company.nextFocusAllowedAt).toBe(0);
    expect(state.meta.branchHistory).toHaveLength(0); expect(state.meta.ipo.status).toBe('PRIVATE');
    expect(Object.values(state.events.projects).every(project => project.status === 'AVAILABLE')).toBe(true);
    expect(state.progress.goals['EN-E03']?.completedAt).toBe(state.progress.goals.GATE07?.completedAt);
    const fixtureDirectory = resolve('tests/fixtures'); const reportDirectory = resolve('output/verification');
    mkdirSync(fixtureDirectory, { recursive: true }); mkdirSync(reportDirectory, { recursive: true });
    writeFileSync(resolve(fixtureDirectory, 'campaign-v11-endgame.json'), serializeExact(state), 'utf8');
    writeFileSync(resolve(fixtureDirectory, 'campaign-route-journal.json'), JSON.stringify(journal, null, 2), 'utf8');
    writeFileSync(resolve(reportDirectory, 'campaign-route-report.json'), JSON.stringify(report, null, 2), 'utf8');
  }, 240_000);
});

describe('optimized tick versus forced evaluation golden replay', () => {
  it('preserves exact goal seconds, job and market boundaries, XP rank, focus, FIFO and automatic payments', () => {
    let optimized = createGame(1000, SEED, LINEAGE);
    let fullyEvaluated = structuredClone(optimized);
    const at: Record<number, PlayerIntent[]> = {
      1: [{ type: 'tutorial_skip' }],
      2: [{ type: 'confirm_name', payload: { name: '정확한 약속' } }],
      400: [{ type: 'start_research', payload: { researchId: 'RE01' } }],
      461: [{ type: 'set_upgrade_reservation', payload: { department: 'sales', targetLevel: 2, budgetMinor: '100000', userCashFloorMinor: '0', active: true } }],
      462: [{ type: 'activate_focus' }],
      1100: [{ type: 'hire_staff', payload: { staffId: 'S01' } }],
      1101: [{ type: 'set_staff_placements', payload: { placements: [{ staffId: 'S01', placement: 'active', slot: 0 }] } }],
      1300: [{ type: 'upgrade_department', payload: { department: 'development', targetLevel: 2 } }],
      1301: [{ type: 'upgrade_department', payload: { department: 'delivery', targetLevel: 2 } }],
      1800: [{ type: 'approve_gate', payload: { gateId: 'GATE02' } }],
      1801: [{ type: 'queue_research', payload: { researchId: 'RE02' } }],
      3500: [{ type: 'start_product', payload: { productId: 'P02' } }],
      3700: [{ type: 'set_portfolio', payload: { portfolio: [{ productId: 'P02', shareBps: 10_000 }] } }],
      4000: [{ type: 'pin_goal', payload: { goalId: 'GR-RE03' } }],
      4900: [{ type: 'set_staff_placements', payload: { placements: [{ staffId: 'S01', placement: 'bench', slot: null }] } }],
    };
    let sharedProgressSeconds = 0;
    for (let second = 1; second <= 5100; second++) {
      const commands: GameCommand[] = (at[second] ?? []).map((intent, index) => ({ id: `golden-${second}-${index}`, intent }));
      const previousProgress = optimized.progress;
      const fast = tickGame(optimized, commands);
      const full = tickGame(fullyEvaluated, commands, { forceProgressEvaluation: true });
      expect(fast.results, `command second ${second}`).toEqual(full.results);
      expect(fast.completedIds, `completion second ${second}`).toEqual(full.completedIds);
      expect(fast.state.progress, `progress second ${second}`).toEqual(full.state.progress);
      if (fast.state.progress === previousProgress) sharedProgressSeconds++;
      optimized = fast.state; fullyEvaluated = full.state;
    }
    expect(optimized).toEqual(fullyEvaluated);
    expect(sharedProgressSeconds).toBeGreaterThan(4800);
    expect(optimized.company.successfulPaidReservationUpgradeCount).toBe(1);
    expect(optimized.company.completedResearchIds).toEqual(expect.arrayContaining(['RE01', 'RE02']));
    expect(optimized.company.products.P02?.status).toBe('launched');
    expect(optimized.progress.goals['OP-LEARNING']?.completedAt).toBe(4701);
  });
});
