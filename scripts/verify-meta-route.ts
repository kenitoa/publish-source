import { ECONOMY, RESEARCH } from '../src/content/catalog';
import { DEPARTMENT_IDS, getCompanyView, getProductRateMicroPerMinute, getUpgradeCostMinor } from '../src/domain/company';
import type { CompanyState } from '../src/domain/company-types';
import { advanceGame, companyContext, tickGame, type GameResult, type GameState, type PlayerIntent } from '../src/domain/game';
import { branchSettlementPreview, ipoEligibility, knowledgeCompanyContext } from '../src/domain/meta';
import { freeCashMinor, reservedCashMinor } from '../src/domain/market';
import { assertGameState } from '../src/domain/save-validation';
import { serializeExact } from '../src/infrastructure/codec';

export interface MetaRouteOptions { onProgress?: (message: string) => void; branchCondition?:'fast'|'stable' }
export interface IntegrationRouteStep { id: string; atSeconds: number; intent: PlayerIntent; result: GameResult }
export interface MetaRouteReport {
  status: 'PASS'; companySecondsBefore: number; companySecondsAfter: number; simulatedSeconds: number; elapsedWallMs: number;
  branch: { id: string; condition:'fast'|'stable'; startedAt: number; settledAt: number; supportMinor: string; coordinatorCostMinor: string; operatingNetMinor: string;
    nonOperatingSpendMinor: string; bonusPaidMinor: string; transferredMinor: string; cashDestroyedMinor: string; representativeCompletions: number;
    knowledgeGranted: string; paidKnowledgeTotal: string; duplicateTransferMinor: string };
  ipo: { issuedAt: number; issuePriceMinor: string; issuedShares: string; grossProceedsMinor: string; feeMinor: string; netProceedsMinor: string;
    totalShares: string; founderShares: string; founderOwnershipBps: number; disclosurePeriodId: number; disclosureAt: number;
    disclosureGrossMinor: string; disclosureOperatingCostMinor: string; disclosureOperatingProfitMinor: string;
    perShareDividendMinor: string; corporateDividendMinor: string; founderDividendMinor: string; npcDividendMinor: string; duplicateIssueProceedsMinor: string };
  fullDayReplay: { seconds: 86_400; elapsedWallMs: number; goal: 'actual IPO disclosure and dividend'; validation: 'PASS' };
  checks: Record<string, boolean>; directEconomicStateWrites: 0;
}
export interface MarketRouteReport {
  status: 'PASS'; companySecondsBefore: number; companySecondsAfter: number; elapsedWallMs: number;
  approvedBudgetMinor: string; realBuyFillCount: number; realSellFillCount: number; limitFilledQuantity: string;
  canceledReservationBeforeMinor: string; canceledReservationAfterMinor: string; dividendRights: string; dividendPerShareMinor: string;
  positiveDividendMinor: string; transferredDividendMinor: string; companyProductionGrossBeforeMinor: string; companyProductionGrossAfterMinor: string;
  acquisitionCostMinor: string; checks: Record<string, boolean>; directEconomicStateWrites: 0;
}

class Replay {
  state: GameState;
  readonly journal: IntegrationRouteStep[] = [];
  readonly checks: Record<string, boolean> = {};
  readonly beganAt: number;
  readonly startWall = performance.now();
  constructor(initial: GameState, private prefix: string, private options: MetaRouteOptions) {
    assertGameState(initial); this.state = structuredClone(initial); this.beganAt = initial.company.companySeconds;
  }
  check(id: string, condition: boolean): void {
    this.checks[id] = condition; if (!condition) throw new Error(`Real replay check failed: ${id}`);
  }
  validate(): void { assertGameState(this.state); }
  advance(seconds: number): void {
    if (!Number.isSafeInteger(seconds) || seconds < 0 || this.state.company.companySeconds + seconds > this.beganAt + 3 * 86_400) throw new Error('Meta replay exceeded its real-time simulation bound.');
    while (seconds > 0) {
      const chunk = Math.min(86_400, seconds); const input = this.state; const before = serializeExact(input);
      const next = advanceGame(input, chunk).state;
      this.check('advance_input_snapshot_is_immutable', serializeExact(input) === before);
      this.state = next; seconds -= chunk;
    }
  }
  send(intent: PlayerIntent, expectedOk = true, repeatedId?: string): IntegrationRouteStep {
    const id = repeatedId ?? `${this.prefix}-${this.journal.length + 1}`;
    const input = this.state; const before = serializeExact(input);
    const tick = tickGame(input, [{ id, intent }]); const result = tick.results[0]!.result;
    this.check('integer_second_input_snapshot_is_immutable', serializeExact(input) === before);
    if (result.ok !== expectedOk) throw new Error(`Real replay ${intent.type} returned ${result.code}: ${result.message}`);
    this.state = tick.state;
    const step = { id, atSeconds: this.state.company.companySeconds, intent, result }; this.journal.push(step); return step;
  }
  meta(command: Record<string, unknown>, expectedOk = true): IntegrationRouteStep {
    const type = String(command['type']);
    return this.send({ type: ['confirm-ipo-tutorial', 'create-ipo-quote', 'issue-ipo', 'set-dividend-policy'].includes(type) ? 'ipo_action' : 'branch_action', payload: { command } }, expectedOk);
  }
  branch(command: Record<string, unknown>): IntegrationRouteStep { return this.meta({ type: 'branch-command', command }); }
  runningBranch(): CompanyState {
    if (!this.state.meta.branch) throw new Error('The real branch is not running.'); return this.state.meta.branch.company;
  }
  waitBranchCash(required: bigint): void {
    while (this.runningBranch().cashMinor < required) {
      const company = this.runningBranch(); const rate = getCompanyView(company, knowledgeCompanyContext(this.state.meta)).netMinorPerMinute;
      const deficit = required - company.cashMinor;
      const seconds = (deficit * 60n * rate.denominator + rate.numerator - 1n) / rate.numerator;
      this.advance(Number(seconds > 86_400n ? 86_400n : seconds) + 1);
    }
  }
  branchLevels(target: number): void {
    while (DEPARTMENT_IDS.some(department => this.runningBranch().departments[department].level < target)) {
      const department = [...DEPARTMENT_IDS].filter(id => this.runningBranch().departments[id].level < target)
        .sort((a, b) => this.runningBranch().departments[a].level - this.runningBranch().departments[b].level || DEPARTMENT_IDS.indexOf(a) - DEPARTMENT_IDS.indexOf(b))[0]!;
      this.waitBranchCash(getUpgradeCostMinor(this.runningBranch(), department, undefined, knowledgeCompanyContext(this.state.meta)));
      this.branch({ type: 'upgrade_department', department, targetLevel: this.runningBranch().departments[department].level + 1 });
    }
  }
  branchGate(id: string): void {
    const definition = ECONOMY.gates.find(gate => gate.id === id)!;
    while (this.runningBranch().lifetimeProductionGrossMinor < BigInt(definition.lifetimeProductionGrossMinor)) this.advance(60);
    this.waitBranchCash(BigInt(definition.officeFeeMinor)); this.branch({ type: 'approve_gate', gateId: id }); this.validate();
  }
  note(message: string): void { this.options.onProgress?.(message); }
}

export function verifyMetaRoute(initial: GameState, options: MetaRouteOptions = {}): { state: GameState; report: MetaRouteReport; journal: IntegrationRouteStep[] } {
  const replay = new Replay(initial, 'meta-route', options);
  const realAccountBefore = serializeExact(replay.state.market.realAccount);
  const practiceBefore = serializeExact(replay.state.market.practiceAccount);
  const startCash = replay.state.company.cashMinor; const startNet = replay.state.company.operatingNetMinor;
  const branchCondition=options.branchCondition??'fast';
  replay.meta({ type: 'start-branch', condition: branchCondition });
  const runId = replay.state.meta.branch!.id; const startedAt = replay.state.meta.branch!.startedAt;
  replay.check('branch_support_is_separate_200C', replay.runningBranch().cashMinor === 20_000n && replay.runningBranch().ledgerTotals.branch_support === 20_000n);
  replay.check('starting_branch_does_not_spend_main_cash', replay.state.company.cashMinor - startCash === replay.state.company.operatingNetMinor - startNet);
  replay.branch({ type: 'hire_coordinator' }); replay.check('coordinator_paid_exactly_120C', replay.runningBranch().ledgerTotals.coordinator_hire === -12_000n);
  replay.branchLevels(2); replay.branchGate('GATE02'); replay.branchLevels(5); replay.branchGate('GATE03'); replay.branchLevels(10);
  for (const researchId of ['RE01', 'RE03', 'RE06']) {
    const definition = RESEARCH.research.find(research => research.id === researchId)!;
    replay.waitBranchCash(BigInt(definition.cost_c) * 100n); replay.branch({ type: 'start_research', researchId });
    replay.advance(replay.runningBranch().researchJob!.dueAt - replay.state.company.companySeconds);
  }
  const product = ECONOMY.products.find(item => item.id === 'P06')!;
  replay.waitBranchCash(BigInt(product.developmentFeeMinor)); replay.branch({ type: 'start_product', productId: 'P06' });
  replay.advance(replay.runningBranch().productJob!.dueAt - replay.state.company.companySeconds);
  replay.branch({ type: 'set_portfolio', portfolio: [{ productId: 'P06', shareBps: 10_000 }] });
  for (let run = 0; run < 3; run++) {
    replay.branch({ type: 'accept_contract', contractId: 'BCK03' });
    while (replay.runningBranch().contracts.BCK03!.status !== 'completed') {
      const branch = replay.runningBranch(); const definition = branch.contractDefinitions.find(contract => contract.id === 'BCK03')!;
      const remaining = definition.targetQuantityMicro - branch.contracts.BCK03!.creditedQuantityMicro;
      const rate = getProductRateMicroPerMinute(branch, 'P06', 10_000, knowledgeCompanyContext(replay.state.meta));
      const seconds = (remaining * 60n * rate.denominator + rate.numerator - 1n) / rate.numerator;
      replay.advance(Number(seconds) + 1);
    }
    replay.validate();
  }
  while (replay.runningBranch().operatingNetMinor < 1_000_000n) replay.advance(60);
  const branch = structuredClone(replay.runningBranch()); const preview = branchSettlementPreview(replay.state.meta.branch!);
  replay.check('original_branch_settlement_gate', preview.ready && branch.contracts.BCK03!.completedCount === 3);
  replay.check('branch_intro_grant_never_repeats', (branch.ledgerTotals.tutorial_grant ?? 0n) === 0n);
  const cashBeforeSettlement = replay.state.company.cashMinor; const netBeforeSettlement = replay.state.company.operatingNetMinor;
  const settle = replay.meta({ type: 'settle-branch' }); const history = replay.state.meta.branchHistory.at(-1)!;
  // The confirmation executes at the next integer-second boundary. Both main
  // and branch first earn that preceding second, so the displayed preview is
  // deliberately revalidated using the final actual operating profit.
  const finalBranchCash = branch.cashMinor + history.eligibleProfitMinor - branch.operatingNetMinor;
  const finalEligibleSurplus = history.eligibleProfitMinor - history.nonOperatingSpendMinor;
  const independentTransfer = finalEligibleSurplus <= 0n ? 0n : finalBranchCash < finalEligibleSurplus ? finalBranchCash : finalEligibleSurplus;
  replay.check('settlement_rechecks_exact_boundary_surplus', history.transferredMinor === independentTransfer);
  replay.check('main_receives_only_eligible_branch_surplus', replay.state.company.cashMinor - cashBeforeSettlement === replay.state.company.operatingNetMinor - netBeforeSettlement + independentTransfer);
  replay.check('one_knowledge_point_from_actual_10k_normal_profit', history.knowledgeGranted === 1n && replay.state.meta.knowledge.paidKnowledgeTotal === 1n);
  const transferredBeforeDuplicate = replay.state.company.ledgerTotals.branch_settlement ?? 0n;
  replay.send(settle.intent, true, settle.id); replay.meta({ type: 'settle-branch' }, false);
  const duplicateTransfer = (replay.state.company.ledgerTotals.branch_settlement ?? 0n) - transferredBeforeDuplicate;
  replay.check('duplicate_settlement_transfers_zero', duplicateTransfer === 0n && replay.state.meta.branchHistory.length === 1);
  replay.check('branch_preserves_all_investment_assets', serializeExact(replay.state.market.realAccount) === realAccountBefore && serializeExact(replay.state.market.practiceAccount) === practiceBefore);
  replay.validate(); replay.note(`Branch ${runId} settled at ${history.endedAt}; eligible ${history.eligibleProfitMinor}, transfer ${history.transferredMinor}, knowledge ${history.knowledgeGranted}.`);

  replay.send({ type: 'record_goal_action', payload: { goalId: 'LG-006', actionId: 'review' } });
  replay.meta({ type: 'allocate-knowledge', productionPoints: 1, purchasePoints: 0 });
  replay.meta({ type: 'confirm-ipo-tutorial' });
  const nextDay = (Math.floor(replay.state.company.companySeconds / 86_400) + 1) * 86_400;
  replay.advance(nextDay - replay.state.company.companySeconds);
  replay.check('IPO_eligibility_comes_from_real_company_periods', ipoEligibility(replay.state.meta, replay.state.company, companyContext(replay.state)).ready);
  replay.meta({ type: 'create-ipo-quote' }); const quoteId = replay.state.meta.ipo.quote!.id;
  const ipoIssue = replay.meta({ type: 'issue-ipo', newShares: '250', quoteId });
  replay.check('founder_retains_80_percent', replay.state.meta.ipo.founderShares === 1000n && replay.state.meta.ipo.totalShares === 1250n);
  replay.check('issue_fee_is_actual_2_percent', replay.state.meta.ipo.issueFeeMinor === (replay.state.meta.ipo.grossProceedsMinor * 200n + 9999n) / 10_000n);
  replay.meta({ type: 'set-dividend-policy', payoutBps: 1000 });
  const dayWall = performance.now(); replay.advance(86_400); const dayElapsed = Math.round(performance.now() - dayWall);
  const disclosure = replay.state.meta.ipo.disclosures.at(-1)!;
  replay.check('real_company_dividend_is_positive', disclosure.totalDividendMinor > 0n);
  replay.check('corporate_outflow_equals_founder_plus_NPC_inflow', disclosure.totalDividendMinor === disclosure.founderDividendMinor + disclosure.npcDividendMinor);
  replay.check('IPO_disclosure_keeps_actual_gross_and_20percent_cost', disclosure.grossMinor - disclosure.operatingCostMinor === disclosure.operatingProfitMinor);
  replay.check('real_company_dividend_ledger_is_separate_from_operations', -(replay.state.company.ledgerTotals.company_dividend ?? 0n) === replay.state.meta.ipo.disclosures.reduce((sum, row) => sum + row.totalDividendMinor, 0n));
  const proceedsBeforeDuplicate = replay.state.company.ledgerTotals.ipo_proceeds ?? 0n;
  replay.send(ipoIssue.intent, true, ipoIssue.id); replay.meta({ type: 'issue-ipo', newShares: '250', quoteId }, false);
  const duplicateIssueProceeds = (replay.state.company.ledgerTotals.ipo_proceeds ?? 0n) - proceedsBeforeDuplicate;
  replay.check('duplicate_issuance_grants_no_cash_or_shares', duplicateIssueProceeds === 0n && replay.state.meta.ipo.totalShares === 1250n);
  replay.check('IPO_and_personal_dividends_do_not_enter_investment_account', serializeExact(replay.state.market.realAccount) === realAccountBefore && serializeExact(replay.state.market.practiceAccount) === practiceBefore);
  replay.validate();
  const ipo = replay.state.meta.ipo;
  const report: MetaRouteReport = { status: 'PASS', companySecondsBefore: initial.company.companySeconds, companySecondsAfter: replay.state.company.companySeconds,
    simulatedSeconds: replay.state.company.companySeconds - initial.company.companySeconds, elapsedWallMs: Math.round(performance.now() - replay.startWall),
    branch: { id: runId, condition:branchCondition, startedAt, settledAt: history.endedAt, supportMinor: (branch.ledgerTotals.branch_support ?? 0n).toString(), coordinatorCostMinor: (-(branch.ledgerTotals.coordinator_hire ?? 0n)).toString(), operatingNetMinor: history.eligibleProfitMinor.toString(),
      nonOperatingSpendMinor: history.nonOperatingSpendMinor.toString(), bonusPaidMinor: history.bonusPaidMinor.toString(), transferredMinor: history.transferredMinor.toString(), cashDestroyedMinor: history.remainingCashDestroyedMinor.toString(),
      representativeCompletions: history.largeContractCompletedCount, knowledgeGranted: history.knowledgeGranted.toString(), paidKnowledgeTotal: replay.state.meta.knowledge.paidKnowledgeTotal.toString(), duplicateTransferMinor: duplicateTransfer.toString() },
    ipo: { issuedAt: ipo.issuedAt!, issuePriceMinor: ipo.issuePriceMinor.toString(), issuedShares: ipo.issuedQuantity.toString(), grossProceedsMinor: ipo.grossProceedsMinor.toString(), feeMinor: ipo.issueFeeMinor.toString(), netProceedsMinor: ipo.netProceedsMinor.toString(),
      totalShares: ipo.totalShares.toString(), founderShares: ipo.founderShares.toString(), founderOwnershipBps: Number(ipo.founderShares * 10_000n / ipo.totalShares), disclosurePeriodId: disclosure.periodId, disclosureAt: disclosure.atSeconds,
      disclosureGrossMinor: disclosure.grossMinor.toString(), disclosureOperatingCostMinor: disclosure.operatingCostMinor.toString(), disclosureOperatingProfitMinor: disclosure.operatingProfitMinor.toString(), perShareDividendMinor: disclosure.dividendPerShareMinor.toString(),
      corporateDividendMinor: disclosure.totalDividendMinor.toString(), founderDividendMinor: disclosure.founderDividendMinor.toString(), npcDividendMinor: disclosure.npcDividendMinor.toString(), duplicateIssueProceedsMinor: duplicateIssueProceeds.toString() },
    fullDayReplay: { seconds: 86_400, elapsedWallMs: dayElapsed, goal: 'actual IPO disclosure and dividend', validation: 'PASS' }, checks: replay.checks, directEconomicStateWrites: 0 };
  return { state: replay.state, report, journal: replay.journal };
}

export function verifyMarketRoute(initial: GameState, options: MetaRouteOptions = {}): { state: GameState; report: MarketRouteReport; journal: IntegrationRouteStep[] } {
  const replay = new Replay(initial, 'market-route', options);
  const grossBefore = initial.company.lifetimeProductionGrossMinor;
  const initialDepositTotal = replay.state.company.ledgerTotals.investment_transfer ?? 0n;
  replay.send({ type: 'approve_budget', payload: { budgetMinor: '10000000' } });
  function marketOrder(side: 'BUY' | 'SELL', quantity: string): void {
    if ((replay.state.company.companySeconds + 1) % 900 === 0) replay.advance(1);
    const market = replay.state.market;
    replay.send({ type: 'market_order', payload: { symbol: 'LIFE', side, quantity, quote: { ruleVersion: market.ruleVersion, tick: market.tick, snapshotRevision: market.snapshotRevision } } });
  }
  marketOrder('BUY', '2'); marketOrder('SELL', '1');
  replay.check('actual_same_issuer_round_trip', replay.state.progress.goals.A09!.completedAt !== null);
  replay.send({ type: 'limit_order', payload: { symbol: 'LIFE', side: 'BUY', quantity: '1', limitPriceMinor: '1000000', expiryTicks: 16 } });
  const firstLimitId = replay.state.market.realAccount.orders.at(-1)!.id;
  replay.advance((Math.floor(replay.state.company.companySeconds / 900) + 1) * 900 - replay.state.company.companySeconds);
  const filledLimit = replay.state.market.realAccount.orders.find(order => order.id === firstLimitId)!;
  replay.check('limit_fills_on_real_next_market_tick', filledLimit.status === 'FILLED' && filledLimit.filledQuantity === 1n);
  replay.send({ type: 'limit_order', payload: { symbol: 'LIFE', side: 'BUY', quantity: '1', limitPriceMinor: '10', expiryTicks: 96 } });
  const canceledId = replay.state.market.realAccount.orders.at(-1)!.id;
  const reservationBefore = reservedCashMinor(replay.state.market.realAccount);
  replay.send({ type: 'cancel_order', payload: { orderId: canceledId } });
  const reservationAfter = reservedCashMinor(replay.state.market.realAccount);
  replay.check('cancel_releases_only_remaining_cash_reservation', reservationBefore === 11n && reservationAfter === 0n);
  replay.send({ type: 'limit_order', payload: { symbol: 'LIFE', side: 'SELL', quantity: '1', limitPriceMinor: '1000000', expiryTicks: 96 } });
  const dividendBefore = replay.state.market.realAccount.dividendsMinor;
  const nextDay = (Math.floor(replay.state.company.companySeconds / 86_400) + 1) * 86_400;
  replay.advance(nextDay - replay.state.company.companySeconds);
  const dividend = replay.state.market.realAccount.ledger.filter(entry => entry.kind === 'DIVIDEND' && entry.amountMinor > 0n).at(-1)!;
  const paid = replay.state.market.realAccount.dividendsMinor - dividendBefore;
  replay.check('real_positive_NPC_dividend_not_a_learning_flag', paid > 0n && replay.state.progress.goals.A10!.completedAt === nextDay);
  replay.check('prior_interval_rights_include_reserved_sale', dividend.quantity === 2n && replay.state.market.previousCloseOwned.LIFE === 2n);
  replay.check('fee_basis_and_remaining_holding_are_preserved', replay.state.market.realAccount.holdings.LIFE.quantity === 2n && replay.state.market.realAccount.holdings.LIFE.costMinor > 0n);
  replay.check('actual_deposit_comes_from_main_company', (replay.state.company.ledgerTotals.investment_transfer ?? 0n) - initialDepositTotal === -10_000_000n);
  replay.check('only_free_cash_is_withdrawn', freeCashMinor(replay.state.market.realAccount) >= paid);
  const cashBefore = replay.state.company.cashMinor; const netBefore = replay.state.company.operatingNetMinor;
  replay.send({ type: 'withdraw_investment', payload: { amountMinor: paid.toString() } });
  replay.check('NPC_dividend_withdrawal_is_internal_transfer_not_production', replay.state.company.cashMinor - cashBefore === replay.state.company.operatingNetMinor - netBefore + paid);
  replay.validate();
  const account = replay.state.market.realAccount;
  const report: MarketRouteReport = { status: 'PASS', companySecondsBefore: initial.company.companySeconds, companySecondsAfter: replay.state.company.companySeconds,
    elapsedWallMs: Math.round(performance.now() - replay.startWall), approvedBudgetMinor: account.budgetMinor.toString(),
    realBuyFillCount: account.ledger.filter(entry => entry.kind === 'BUY').length, realSellFillCount: account.ledger.filter(entry => entry.kind === 'SELL').length,
    limitFilledQuantity: filledLimit.filledQuantity.toString(), canceledReservationBeforeMinor: reservationBefore.toString(), canceledReservationAfterMinor: reservationAfter.toString(),
    dividendRights: dividend.quantity!.toString(), dividendPerShareMinor: dividend.perShareMinor!.toString(), positiveDividendMinor: paid.toString(), transferredDividendMinor: paid.toString(),
    companyProductionGrossBeforeMinor: grossBefore.toString(), companyProductionGrossAfterMinor: replay.state.company.lifetimeProductionGrossMinor.toString(),
    acquisitionCostMinor: account.holdings.LIFE.costMinor.toString(), checks: replay.checks, directEconomicStateWrites: 0 };
  return { state: replay.state, report, journal: replay.journal };
}
