import { describe, expect, it } from 'vitest';
import {
  advanceCompany, applyCompanyCommand, assertCompanyState, createCompanyState,
  creditCompanyCash, debitCompanyCash, fractionToNumber, getActiveSynergyIds,
  getCompanyLedger, getCompanyView, getDepartmentCapacityMicro, getDepartmentLevelCap,
  getOperatingReserveMinor, getQualityScore, getStaffBonusBps, getStaffRank,
  getStaffUnlocked, getResearchUnlocked, getContractEligibility,
  getUpgradeQuote, resolveCompanyCompletions, runCompanyAutomation, settleCompanySecond,
  validateCompanyState, type CompanyCommand, type CompanyContext, type CompanyState,
  type ContractDefinition,
} from './company';

let sequence = 0;
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;
function command(state: CompanyState, input: WithoutId<CompanyCommand>, context: CompanyContext = {}): CompanyState {
  sequence += 1;
  const result = applyCompanyCommand(state, { ...input, id: `test-${sequence}` } as CompanyCommand, context);
  expect(result.result, JSON.stringify(input, (_, v: unknown) => typeof v === 'bigint' ? v.toString() : v)).toMatchObject({ ok: true });
  return result.state;
}
function automatic(startingCashMinor = 1_000_000_000n): CompanyState {
  return command(createCompanyState({ startingCashMinor }), { type: 'hire_coordinator' });
}
const q1 = { completedQuestIds: ['Q01', 'Q02', 'Q03', 'Q04'] };
const q2 = { completedQuestIds: ['Q06', 'Q07', 'Q08', 'Q09'] };
function tier2(): CompanyState {
  let state = automatic();
  for (const department of ['sales', 'development', 'delivery'] as const) state = command(state, { type: 'upgrade_department', department, targetLevel: 2 });
  state = advanceCompany(state, 1_000).state;
  return command(state, { type: 'approve_gate', gateId: 'GATE02' }, q1);
}
function tier3(): CompanyState {
  let state = tier2();
  for (const department of ['sales', 'development', 'delivery'] as const) state = command(state, { type: 'upgrade_department', department, targetLevel: 5 });
  state = advanceCompany(state, 2_000).state;
  return command(state, { type: 'approve_gate', gateId: 'GATE03' }, q2);
}

describe('canonical company production and spending', () => {
  it('keeps initial 200 C, one 40 C grant and 120 C coordinator distinct', () => {
    let state = createCompanyState();
    expect(state.cashMinor).toBe(20_000n);
    expect(fractionToNumber(getCompanyView(state).netMinorPerMinute)).toBe(400);
    expect(getCompanyView(state).basicNetMinorPerMinute.numerator).toBe(0n);
    expect(getOperatingReserveMinor(state)).toBe(0n);
    state = command(state, { type: 'claim_onboarding_grant' });
    state = command(state, { type: 'hire_coordinator' });
    expect(state.cashMinor).toBe(12_000n);
    expect(state.lifetimeProductionGrossMinor).toBe(0n);
    expect(fractionToNumber(getCompanyView(state).netMinorPerMinute)).toBe(1_600);
    expect(getOperatingReserveMinor(state)).toBe(24_000n);
    state = command(state, { type: 'claim_onboarding_grant' });
    state = command(state, { type: 'hire_coordinator' });
    expect(state.cashMinor).toBe(12_000n);
    expect(validateCompanyState(state)).toBe(true);
  });
  it('does not destroy either product or money fractions between short settlements', () => {
    const initial = automatic();
    const one = advanceCompany(initial, 1).state;
    expect(one.products['P01']!.quantityMicro).toBe(66_666n);
    expect(one.products['P01']!.quantityRemainder).toEqual({ numerator: 2n, denominator: 3n });
    const result = advanceCompany(one, 14).state;
    expect(result.products['P01']!.quantityMicro).toBe(1_000_000n);
    expect(result.lifetimeProductionGrossMinor).toBe(500n);
    expect(result.cumulativeOperatingCostMinor).toBe(100n);
    expect(result.cashMinor - initial.cashMinor).toBe(400n);
    expect(initial.products['P01']!.quantityMicro).toBe(0n);
    expect(validateCompanyState(result)).toBe(true);
  });
  it('matches 3,600 individual seconds and a one-hour advance exactly', () => {
    const initial = automatic(); let individual = initial;
    for (let i = 0; i < 3_600; i += 1) individual = runCompanyAutomation(resolveCompanyCompletions(settleCompanySecond(individual).state).state).state;
    const batch = advanceCompany(initial, 3_600).state;
    expect(batch).toEqual(individual);
    expect(batch.products['P01']!.quantityMicro).toBe(240_000_000n);
    expect(batch.operatingNetMinor).toBe(96_000n);
  });
  it('integrates a full allowed offline day and retains only bounded aggregated ledgers', () => {
    const initial = automatic(); const state = advanceCompany(initial, 86_400).state;
    expect(state.products['P01']!.quantityMicro).toBe(5_760_000_000n);
    expect(state.lifetimeProductionGrossMinor).toBe(2_880_000n);
    expect(state.operatingNetMinor).toBe(2_304_000n);
    expect(getCompanyLedger(state).length).toBeLessThanOrEqual(2_000);
    expect(state.ledgerTotals.production_sale).toBe(2_880_000n);
    expect(validateCompanyState(state)).toBe(true);
  }, 30_000);
  it('preserves existing production and sale residue across coordinator/rate changes', () => {
    let state = advanceCompany(createCompanyState(), 1).state;
    expect(state.products['P01']!.quantityRemainder.numerator).toBe(2n);
    state = command(state, { type: 'hire_coordinator' });
    state = advanceCompany(state, 1).state;
    expect(state.products['P01']!.quantityMicro).toBe(83_333n);
    expect(state.products['P01']!.quantityRemainder).toEqual({ numerator: 1n, denominator: 3n });
  });
  it('applies demand only to money, and charges cumulative 20% once', () => {
    const base = automatic();
    const normal = advanceCompany(base, 60).state;
    const high = advanceCompany(base, 60, { productDemandBps: { P01: 11_000 } }).state;
    expect(high.products['P01']!.quantityMicro).toBe(normal.products['P01']!.quantityMicro);
    expect(high.lifetimeProductionGrossMinor).toBe(2_200n);
    expect(high.cumulativeOperatingCostMinor).toBe(440n);
    expect(high.operatingNetMinor).toBe(1_760n);
  });
  it('rejects an unaffordable multi-level purchase without partially buying', () => {
    const initial = createCompanyState({ startingCashMinor: 6_000n });
    expect(getUpgradeQuote(initial, 'development', 3)).toBe(6_720n);
    const result = applyCompanyCommand(initial, { id: 'too-expensive', type: 'upgrade_department', department: 'development', targetLevel: 3 });
    expect(result.result.code).toBe('INSUFFICIENT_CASH');
    expect(result.state.cashMinor).toBe(6_000n);
    expect(result.state.departments.development.level).toBe(1);
  });
  it('returns original command receipts and rejects changed arguments under one ID', () => {
    const initial = createCompanyState();
    const purchase: CompanyCommand = { id: 'level-once', type: 'upgrade_department', department: 'development', targetLevel: 2 };
    const once = applyCompanyCommand(initial, purchase).state;
    expect(applyCompanyCommand(once, purchase).state).toBe(once);
    const changed = applyCompanyCommand(once, { ...purchase, targetLevel: 3 });
    expect(changed.result.code).toBe('COMMAND_ID_CONFLICT');
    expect(changed.state.cashMinor).toBe(17_000n);
    expect(initial.cashMinor).toBe(20_000n);
  });
  it('uses the exact level50 milestone floor rather than float powers', () => {
    const state = automatic(); state.departments.development.level = 50;
    expect(getDepartmentCapacityMicro(state, 'development')).toBe(49_543_232_542n);
  });
});

describe('public company eligibility and external timeline contracts', () => {
  it('creates an absolute-clock branch and records its support at that exact second', () => {
    const state = createCompanyState({ branch: true, initialCompanySeconds: 172_800, startingCashMinor: 20_000n });
    expect(state.companySeconds).toBe(172_800);
    expect(state.ledger[0]?.atSeconds).toBe(172_800);
    expect(state.ledgerTotals.branch_support).toBe(20_000n);
    expect(validateCompanyState(state)).toBe(true);
    expect(() => createCompanyState({ initialCompanySeconds: 1.5 })).toThrow();
  });
  it('exposes the same contract blockers used by actual acceptance and allows active cancellation', () => {
    let state = createCompanyState();
    expect(getStaffUnlocked(state, 'S01')).toBe(true);
    expect(getStaffUnlocked(state, 'S02')).toBe(false);
    expect(getStaffUnlocked(state, 'unknown')).toBe(false);
    expect(getResearchUnlocked(state, 'RE01')).toBe(true);
    expect(getResearchUnlocked(state, 'RE02')).toBe(false);
    expect(getContractEligibility(state, 'K01').canAccept).toBe(true);
    expect(getContractEligibility(state, 'K09').reasons).toEqual(expect.arrayContaining([expect.stringContaining('품질')]));
    state = command(state, { type: 'accept_contract', contractId: 'K01' });
    expect(getContractEligibility(state, 'K01')).toMatchObject({ canAccept: false, canCancel: true, activeModeContractId: 'K01' });
    expect(getContractEligibility(state, 'unknown')).toMatchObject({ canAccept: false, canCancel: false, activeModeContractId: null });
  });
  it('retains actual automatic-payment evidence even if the rule is later paused', () => {
    let state = automatic(); state = command(state, { type: 'start_research', researchId: 'RE01' });
    state = advanceCompany(state, 120).state;
    state = command(state, { type: 'set_upgrade_reservation', department: 'sales', targetLevel: 2, budgetMinor: 100_000n, userCashFloorMinor: 0n, active: true });
    state = runCompanyAutomation(state, { operatingReserveMinor: 0n }).state;
    expect(state.successfulPaidReservationUpgradeCount).toBe(1);
    state = command(state, { type: 'pause_upgrade_reservation' });
    expect(state.successfulPaidReservationUpgradeCount).toBe(1);
    expect(validateCompanyState(state)).toBe(true);
    const forged = structuredClone(state); forged.successfulPaidReservationUpgradeCount = 2;
    expect(validateCompanyState(forged)).toBe(false);
  });
});

describe('staff, portfolio and quality', () => {
  it('keeps hiring separate from assignment and salary is never charged again', () => {
    let state = automatic(); const before = state.cashMinor;
    state = command(state, { type: 'hire_staff', staffId: 'S01' });
    expect(state.cashMinor).toBe(before - 20_000n);
    expect(state.staff['S01']!.placement).toBe('bench');
    const operated = advanceCompany(state, 60).state;
    expect(operated.cashMinor - state.cashMinor).toBe(1_600n);
    expect(operated.staff['S01']!.xp).toBe(0);
    expect(validateCompanyState(operated)).toBe(true);
  });
  it('requires actual active identities for synergies and preserves the real bottleneck', () => {
    let state = automatic();
    state = command(state, { type: 'upgrade_department', department: 'development', targetLevel: 2 });
    state = command(state, { type: 'hire_staff', staffId: 'S01' }); state = command(state, { type: 'hire_staff', staffId: 'D01' });
    state = command(state, { type: 'set_staff_placements', placements: [{ staffId: 'S01', placement: 'active', slot: 0 }, { staffId: 'D01', placement: 'active', slot: 0 }] });
    expect(getActiveSynergyIds(state)).toEqual(['SY01']);
    expect(getDepartmentCapacityMicro(state, 'development')).toBe(5_519_360n);
    expect(fractionToNumber(getCompanyView(state).netMinorPerMinute)).toBe(2_000);
    const invalid = applyCompanyCommand(state, { id: 'mentor-too-early', type: 'set_staff_placements', placements: [{ staffId: 'D01', placement: 'mentor', slot: 0 }] });
    expect(invalid.result.ok).toBe(false);
    expect(getActiveSynergyIds(invalid.state)).toEqual(['SY01']);
  });
  it('retains partial XP across a bench interval and ranks up at exactly XP60', () => {
    let state = automatic(); state = command(state, { type: 'hire_staff', staffId: 'S01' });
    state = command(state, { type: 'set_staff_placements', placements: [{ staffId: 'S01', placement: 'active', slot: 0 }] });
    state = advanceCompany(state, 30).state;
    state = command(state, { type: 'set_staff_placements', placements: [{ staffId: 'S01', placement: 'bench', slot: null }] });
    state = advanceCompany(state, 30).state;
    expect(state.staff['S01']!.xp).toBe(0); expect(state.staff['S01']!.operatingRemainderSeconds).toBe(30);
    state = command(state, { type: 'set_staff_placements', placements: [{ staffId: 'S01', placement: 'active', slot: 0 }] });
    state = advanceCompany(state, 3_570).state;
    expect(state.staff['S01']!.xp).toBe(60); expect(getStaffRank(state.staff['S01']!.xp)).toBe(2);
    expect(getStaffBonusBps(state, 'sales')).toBe(1_200);
  });
  it('rejects duplicate employees occupying one department slot atomically', () => {
    let state = tier2(); state = command(state, { type: 'hire_staff', staffId: 'S01' }); state = command(state, { type: 'hire_staff', staffId: 'S02' });
    const invalid = applyCompanyCommand(state, { id: 'duplicates', type: 'set_staff_placements', placements: [{ staffId: 'S01', placement: 'active', slot: 0 }, { staffId: 'S02', placement: 'active', slot: 0 }] });
    expect(invalid.result.code).toBe('DUPLICATE_SLOT'); expect(invalid.state.staff['S01']!.placement).toBe('bench');
  });
  it('rejects 9,999 bps and follows one common share across all departments', () => {
    let state = tier3(); state = command(state, { type: 'start_product', productId: 'P02' }); state = advanceCompany(state, 90).state;
    expect(state.products['P02']!.status).toBe('launched'); expect(state.portfolio).toEqual([{ productId: 'P01', shareBps: 10_000 }]);
    const invalid = applyCompanyCommand(state, { id: 'bad-share', type: 'set_portfolio', portfolio: [{ productId: 'P01', shareBps: 4_000 }, { productId: 'P02', shareBps: 5_999 }] });
    expect(invalid.result.code).toBe('INVALID_PORTFOLIO_TOTAL'); expect(invalid.state.portfolio).toEqual(state.portfolio);
    state = command(state, { type: 'set_portfolio', portfolio: [{ productId: 'P01', shareBps: 4_000 }, { productId: 'P02', shareBps: 6_000 }] });
    expect(validateCompanyState(state)).toBe(true);
    expect(getCompanyView(state).products.find((p) => p.id === 'P02')!.shareBps).toBe(6_000);
  });
});

describe('jobs, protected automation and contract allocation', () => {
  it('distinguishes research 1+3 from product 1+2 and starts FIFO at completion', () => {
    let state = tier2(); state = command(state, { type: 'start_research', researchId: 'RE01' });
    for (const researchId of ['RE02', 'RE03', 'RE04']) state = command(state, { type: 'queue_research', researchId });
    state = command(state, { type: 'start_product', productId: 'P02' }); state = command(state, { type: 'queue_product', productId: 'P03' });
    const initialCash = state.cashMinor;
    state = advanceCompany(state, 60).state;
    expect(state.completedResearchIds).toContain('RE01'); expect(state.researchJob!.entityId).toBe('RE02'); expect(state.researchQueue).toEqual(['RE03', 'RE04']);
    expect(state.productJob!.entityId).toBe('P02'); expect(state.productQueue).toEqual(['P03']);
    expect(state.cashMinor).toBeLessThan(initialCash + 5_000n);
    expect(validateCompanyState(state)).toBe(true);
  });
  it('refunds actual research start cost once before completion and excludes it from gross', () => {
    let state = automatic(); state = command(state, { type: 'start_research', researchId: 'RE01' }); state = advanceCompany(state, 59).state;
    const before = state.cashMinor; const gross = state.lifetimeProductionGrossMinor;
    const cancel: CompanyCommand = { id: 'cancel-once', type: 'cancel_research' };
    state = applyCompanyCommand(state, cancel).state;
    expect(state.cashMinor).toBe(before + 12_000n); expect(state.lifetimeProductionGrossMinor).toBe(gross); expect(state.completedResearchIds).toEqual([]);
    expect(applyCompanyCommand(state, cancel).state.cashMinor).toBe(state.cashMinor);
    expect(validateCompanyState(state)).toBe(true);
  });
  it('resolves completion before a same-second cancellation', () => {
    let state = automatic(); state = command(state, { type: 'start_research', researchId: 'RE01' }); state = advanceCompany(state, 60).state;
    const result = applyCompanyCommand(state, { id: 'too-late-cancel', type: 'cancel_research' });
    expect(result.result.ok).toBe(false); expect(result.state.completedResearchIds).toContain('RE01'); expect(result.state.ledgerTotals.research_refund ?? 0n).toBe(0n);
  });
  it('evaluates upgrades once per30sec and ignores manual spending in automatic budget', () => {
    let state = automatic(62_000n); state = command(state, { type: 'start_research', researchId: 'RE01' }); state = advanceCompany(state, 60).state;
    expect(getOperatingReserveMinor(state)).toBe(24_000n);
    state = command(state, { type: 'set_upgrade_reservation', department: 'development', targetLevel: 3, budgetMinor: 6_720n, userCashFloorMinor: 10_000n, active: true });
    state = runCompanyAutomation(state).state;
    expect(state.departments.development.level).toBe(2); expect(state.upgradeReservation!.spentMinor).toBe(3_000n);
    const duplicate = runCompanyAutomation(state).state; expect(duplicate.cashMinor).toBe(state.cashMinor);
    state = command(state, { type: 'upgrade_department', department: 'development', targetLevel: 3 });
    expect(state.upgradeReservation!.spentMinor).toBe(3_000n);
    state = advanceCompany(state, 30).state;
    expect(state.upgradeReservation!.status).toBe('completed'); expect(state.upgradeReservation!.spentMinor).toBe(3_000n);
    expect(validateCompanyState(state)).toBe(true);
  });
  it('assigns each micro product to only one accepted eligible contract', () => {
    const definitions: ContractDefinition[] = [
      { id: 'TEST-A', mode: 'long', unlockStage: 1, productId: 'P01', targetQuantityMicro: 3n, completionBonusMinor: 0n, minimumQualityScore: null },
      { id: 'TEST-B', mode: 'quality', unlockStage: 1, productId: 'P01', targetQuantityMicro: 1_000_000n, completionBonusMinor: 0n, minimumQualityScore: 50 },
    ];
    let state = createCompanyState({ branch: true, coordinatorHired: true, contractDefinitions: definitions });
    state = command(state, { type: 'accept_contract', contractId: 'TEST-A' }); state = command(state, { type: 'accept_contract', contractId: 'TEST-B' });
    state = advanceCompany(state, 1).state;
    expect(state.contracts['TEST-A']!.creditedQuantityMicro).toBe(3n);
    expect(state.contracts['TEST-B']!.creditedQuantityMicro).toBe(66_663n);
    expect(state.contracts['TEST-A']!.status).toBe('completed');
    expect(state.contracts['TEST-A']!.creditedQuantityMicro + state.contracts['TEST-B']!.creditedQuantityMicro).toBe(state.products['P01']!.quantityMicro);
  });
  it('pays the canonical K01 bonus once, separate from production and costs', () => {
    let state = automatic(); state = command(state, { type: 'accept_contract', contractId: 'K01' }); state = advanceCompany(state, 750).state;
    expect(state.contracts['K01']!.status).toBe('completed'); expect(state.contracts['K01']!.creditedQuantityMicro).toBe(50_000_000n);
    expect(state.ledgerTotals.contract_completion_bonus).toBe(5_000n); expect(state.lifetimeProductionGrossMinor).toBe(25_000n);
    expect(state.cumulativeOperatingCostMinor).toBe(5_000n);
    const repeated = applyCompanyCommand(state, { id: 'reaccept-completed', type: 'accept_contract', contractId: 'K01' });
    expect(repeated.result.code).toBe('ALREADY_COMPLETED'); expect(repeated.state.cashMinor).toBe(state.cashMinor);
    expect(validateCompanyState(state)).toBe(true);
  });
  it('preserves contract progress on cancel and gives a new accept sequence', () => {
    let state = automatic(); state = command(state, { type: 'accept_contract', contractId: 'K01' }); state = advanceCompany(state, 60).state;
    const progress = state.contracts['K01']!.creditedQuantityMicro;
    state = command(state, { type: 'cancel_contract', contractId: 'K01' }); state = advanceCompany(state, 60).state;
    state = command(state, { type: 'accept_contract', contractId: 'K01' });
    expect(state.contracts['K01']!.creditedQuantityMicro).toBe(progress); expect(state.contracts['K01']!.acceptedSequence).toBe(2);
  });
  it('allows repeatable contracts only in branch definitions and retains completion count', () => {
    let state = createCompanyState({ branch: true, coordinatorHired: true, contractDefinitions: [{ id: 'TEST-REPEAT', mode: 'short', unlockStage: 1, productId: 'P01', targetQuantityMicro: 1_000_000n, completionBonusMinor: 0n, minimumQualityScore: null, repeatable: true }] });
    for (let i = 0; i < 3; i += 1) { state = command(state, { type: 'accept_contract', contractId: 'TEST-REPEAT' }); state = advanceCompany(state, 15).state; }
    expect(state.contracts['TEST-REPEAT']!.completedCount).toBe(3); expect(validateCompanyState(state)).toBe(true);
  });
});

describe('office gates, focus, external money and restore boundary', () => {
  it('requires four external quest facts and charges a gate only once', () => {
    let state = automatic();
    for (const department of ['sales', 'development', 'delivery'] as const) state = command(state, { type: 'upgrade_department', department, targetLevel: 2 });
    state = advanceCompany(state, 1_000).state;
    const blocked = applyCompanyCommand(state, { id: 'no-quests', type: 'approve_gate', gateId: 'GATE02' }); expect(blocked.result.code).toBe('QUESTS_INCOMPLETE');
    const before = state.cashMinor; state = command(state, { type: 'approve_gate', gateId: 'GATE02' }, q1);
    expect(state.cashMinor).toBe(before - 8_000n); expect(state.officeStage).toBe(2);
    state = command(state, { type: 'approve_gate', gateId: 'GATE02' }, q1); expect(state.cashMinor).toBe(before - 8_000n);
    expect(validateCompanyState(state)).toBe(true);
  });
  it('keeps branch grants separate and uses5/10/20 office caps without main quests', () => {
    let state = createCompanyState({ branch: true, startingCashMinor: 1_000_000n });
    expect(state.allowOnboardingGrant).toBe(false); expect(getDepartmentLevelCap(state)).toBe(5);
    expect(applyCompanyCommand(state, { id: 'branch-intro', type: 'claim_onboarding_grant' }).result.ok).toBe(false);
    state = command(state, { type: 'hire_coordinator' });
    for (const department of ['sales', 'development', 'delivery'] as const) state = command(state, { type: 'upgrade_department', department, targetLevel: 2 });
    state = advanceCompany(state, 1_000).state; state = command(state, { type: 'approve_gate', gateId: 'GATE02' });
    expect(getDepartmentLevelCap(state)).toBe(10); expect(validateCompanyState(state)).toBe(true);
  });
  it('uses exactly45focus seconds and a300second cooldown from start', () => {
    let state = automatic(); const before = state.cashMinor; state = command(state, { type: 'activate_focus' });
    expect(state.focusEndsAt).toBe(45); expect(state.nextFocusAllowedAt).toBe(300);
    state = advanceCompany(state, 60).state;
    expect(state.focusEndsAt).toBe(0); expect(state.cashMinor - before).toBe(1_840n);
    expect(applyCompanyCommand(state, { id: 'focus-too-soon', type: 'activate_focus' }).result.code).toBe('FOCUS_COOLDOWN');
    state = advanceCompany(state, 240).state; state = command(state, { type: 'activate_focus' });
    expect(state.focusEndsAt).toBe(345); expect(state.nextFocusAllowedAt).toBe(600);
  });
  it('keeps wallet effects idempotent and does not count them as production', () => {
    const initial = createCompanyState();
    const moved = debitCompanyCash(initial, 5_000n, 'investment_transfer', 'deposit-1');
    expect(moved.cashMinor).toBe(15_000n); expect(debitCompanyCash(moved, 5_000n, 'investment_transfer', 'deposit-1')).toBe(moved);
    const returned = creditCompanyCash(moved, 5_000n, 'investment_withdrawal', 'withdraw-1');
    expect(returned.cashMinor).toBe(20_000n); expect(returned.lifetimeProductionGrossMinor).toBe(0n);
    expect(() => debitCompanyCash(returned, 30_000n, 'investment_transfer', 'too-much')).toThrow(); expect(initial.cashMinor).toBe(20_000n);
    expect(validateCompanyState(returned)).toBe(true);
  });
  it('rejects malformed restore data instead of silently starting over', () => {
    const state = createCompanyState(); expect(validateCompanyState(state)).toBe(true);
    expect(validateCompanyState({ ...state, schemaVersion: 2 })).toBe(false);
    expect(validateCompanyState({ ...state, cashMinor: -1n })).toBe(false);
    const corrupt = structuredClone(state); corrupt.products['P01']!.quantityRemainder.denominator = 0n;
    expect(validateCompanyState(corrupt)).toBe(false); expect(() => assertCompanyState(corrupt)).toThrow();
    const missing = { ...state, products: {} }; expect(validateCompanyState(missing)).toBe(false);
    const forged = { ...state, campaignCompleted: true }; expect(validateCompanyState(forged)).toBe(false);
    const malformed = { ...state, productQueue: null }; expect(validateCompanyState(malformed)).toBe(false);
  });
  it('does not accept quality contracts before their genuine research qualification', () => {
    let state = tier2(); state = command(state, { type: 'start_product', productId: 'P03' }); state = advanceCompany(state, 120).state;
    const blocked = applyCompanyCommand(state, { id: 'q50', type: 'accept_contract', contractId: 'K09' }); expect(blocked.result.code).toBe('QUALITY_TOO_LOW');
    state = command(state, { type: 'start_research', researchId: 'RE01' }); state = advanceCompany(state, 60).state;
    state = command(state, { type: 'start_research', researchId: 'RE03' }); state = advanceCompany(state, 180).state;
    expect(getQualityScore(state)).toBe(60); state = command(state, { type: 'accept_contract', contractId: 'K09' }); expect(state.contracts['K09']!.status).toBe('active');
    expect(state.contracts['K09']!.creditedQuantityMicro).toBe(0n);
  });
});
