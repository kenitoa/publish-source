import Decimal from 'decimal.js';
import type { CompanyCommand, CompanyContext, CompanyState, ContractDefinition, LedgerReason } from './company-types';
import { applyCompanyCommand, createCompanyState, creditCompanyCash, debitCompanyCash, getOperatingReserveMinor, resolveCompanyCompletions, runCompanyAutomation, settleCompanySecond, validateCompanyState } from './company';
import { initialStreamState, nextXorshift32 } from './market';
import type { MetaCheckpoint } from './history-checkpoint';

const D = Decimal.clone({ precision: 34, rounding: Decimal.ROUND_HALF_UP });
const DAY = 86_400;
export type BranchCondition = 'fast' | 'stable';
export interface BranchConditionRecord { condition: BranchCondition; atSeconds: number; completedCounts: Record<string, number>; bonusPaidMinor: bigint }
export interface BranchRun {
  id: string; status: 'RUNNING'; startedAt: number; condition: BranchCondition; switchesUsed: number;
  company: CompanyState; conditionHistory: BranchConditionRecord[];
}
export interface BranchSummary {
  id: string; status: 'SETTLED' | 'ABANDONED'; startedAt: number; endedAt: number;
  condition: BranchCondition; eligibleProfitMinor: bigint; nonOperatingSpendMinor: bigint;
  transferredMinor: bigint; knowledgeGranted: bigint; settlementId: string | null;
  departmentLevels: [number, number, number]; largeContractCompletedCount: number;
  bonusPaidMinor: bigint; remainingCashDestroyedMinor: bigint;
}
export interface CompanyPeriod { id: number; endedAt: number; grossMinor: bigint; operatingCostMinor: bigint; operatingProfitMinor: bigint }
export interface IPOQuote {
  id: string; createdTick: number; expiryTick: number; priceMinor: bigint;
  corporateCashMinor: bigint; equipmentBookCostMinor: bigint;
  recentProfitsMinor: [bigint, bigint]; valuationMinor: string; demandFactor: string;
}
export interface OwnDisclosure {
  periodId: number; atSeconds: number; grossMinor: bigint; operatingCostMinor: bigint; operatingProfitMinor: bigint; cashBeforeMinor: bigint;
  cashAfterMinor: bigint; priceBeforeDividendMinor: bigint; fundamentalBeforeDividendMinor: bigint;
  priceMinor: bigint; fundamentalMinor: bigint; dividendPerShareMinor: bigint;
  totalDividendMinor: bigint; founderDividendMinor: bigint; npcDividendMinor: bigint;
  payoutBps: 0 | 1000; operatingReserveMinor: bigint;
}
export interface IPOState {
  status: 'PRIVATE' | 'LISTED'; tutorialCompleted: boolean; founderShares: bigint; totalShares: bigint;
  npcShares: bigint; demandFactor: string | null; rngState: number | null; quote: IPOQuote | null;
  issuanceId: string | null; issuedAt: number | null; issuedQuantity: bigint; issuePriceMinor: bigint;
  grossProceedsMinor: bigint; issueFeeMinor: bigint; netProceedsMinor: bigint;
  personalCashMinor: bigint; npcDividendCashMinor: bigint; payoutBps: 0 | 1000;
  lastDisclosureAt: number | null; priceMinor: bigint; fundamentalMinor: bigint;
  disclosures: OwnDisclosure[]; dividendKeys: string[];
}
export interface MetaState {
  schemaVersion: 1; lastCompanySeconds: number; periodOpeningOperatingNetMinor: bigint;
  periodOpeningProductionGrossMinor: bigint; periodOpeningOperatingCostMinor: bigint;
  companyPeriods: CompanyPeriod[]; consecutiveProfitableCompanyPeriods: number;
  branch: BranchRun | null; branchHistory: BranchSummary[];
  knowledge: { lifetimeEligibleProfitMinor: bigint; paidKnowledgeTotal: bigint; productionPoints: number; purchasePoints: number; lastRespecAt: number | null; ownedDecorationIds: string[] };
  ipo: IPOState; receipts: Record<string, { signature: string; result: MetaResult }>;
}
export interface MetaResult { ok: boolean; code: string; message: string }
export interface MetaReceipt { state: MetaState; company: CompanyState; result: MetaResult }
export type MetaCommand =
  | { type: 'start-branch'; id: string; condition: BranchCondition }
  | { type: 'switch-branch-condition'; id: string; condition: BranchCondition; confirmCancel?: boolean }
  | { type: 'abandon-branch'; id: string; confirmed: boolean }
  | { type: 'settle-branch'; id: string }
  | { type: 'branch-command'; id: string; command: CompanyCommand }
  | { type: 'allocate-knowledge'; id: string; productionPoints: number; purchasePoints: number }
  | { type: 'confirm-ipo-tutorial'; id: string }
  | { type: 'create-ipo-quote'; id: string }
  | { type: 'issue-ipo'; id: string; newShares: bigint; quoteId: string }
  | { type: 'set-dividend-policy'; id: string; payoutBps: 0 | 1000 };
export interface MetaContext { seed?: string; companyContext?: CompanyContext }

export function createMetaState(main?: CompanyState): MetaState {
  return {
    schemaVersion: 1, lastCompanySeconds: main?.companySeconds ?? 0,
    periodOpeningOperatingNetMinor: main?.operatingNetMinor ?? 0n,
    periodOpeningProductionGrossMinor:main?.lifetimeProductionGrossMinor??0n,periodOpeningOperatingCostMinor:main?.cumulativeOperatingCostMinor??0n,
    companyPeriods: [], consecutiveProfitableCompanyPeriods: 0, branch: null, branchHistory: [],
    knowledge: { lifetimeEligibleProfitMinor: 0n, paidKnowledgeTotal: 0n, productionPoints: 0, purchasePoints: 0, lastRespecAt: null, ownedDecorationIds: [] },
    ipo: { status: 'PRIVATE', tutorialCompleted: false, founderShares: 1000n, totalShares: 1000n, npcShares: 0n, demandFactor: null, rngState: null, quote: null, issuanceId: null, issuedAt: null, issuedQuantity: 0n, issuePriceMinor: 0n, grossProceedsMinor: 0n, issueFeeMinor: 0n, netProceedsMinor: 0n, personalCashMinor: 0n, npcDividendCashMinor: 0n, payoutBps: 0, lastDisclosureAt: null, priceMinor: 0n, fundamentalMinor: 0n, disclosures: [], dividendKeys: [] },
    receipts: {},
  };
}

export function branchContractDefinitions(condition: BranchCondition): ContractDefinition[] {
  const fast = condition === 'fast';
  return [
    { id: 'BCK01', mode: 'short', unlockStage: 1, productId: 'P01', targetQuantityMicro: fast ? 40_000_000n : 60_000_000n, completionBonusMinor: fast ? 3600n : 6900n, minimumQualityScore: null, repeatable: true },
    { id: 'BCK02', mode: 'short', unlockStage: 2, productId: 'P03', targetQuantityMicro: fast ? 80_000_000n : 120_000_000n, completionBonusMinor: fast ? 15840n : 30360n, minimumQualityScore: null, repeatable: true },
    { id: 'BCK03', mode: 'short', unlockStage: 3, productId: 'P06', targetQuantityMicro: fast ? 2_400_000n : 3_600_000n, completionBonusMinor: fast ? 1944n : 3726n, minimumQualityScore: null, repeatable: true },
  ];
}

export function knowledgeCompanyContext(meta: MetaState): CompanyContext {
  return { knowledgeCapacityBonusBps: meta.knowledge.productionPoints * 200, upgradeDiscountBps: meta.knowledge.purchasePoints * 100 };
}
export function getMetaEffects(meta: MetaState): { knowledgeCapacityBonusBps: number; upgradeDiscountBps: number } {
  return { knowledgeCapacityBonusBps: meta.knowledge.productionPoints * 200, upgradeDiscountBps: meta.knowledge.purchasePoints * 100 };
}
export function integerSquareRoot(value: bigint): bigint {
  if (value < 0n) throw new Error('음수의 정수 제곱근을 구할 수 없습니다.');
  if (value < 2n) return value;
  let x = value; let next = (x + 1n) / 2n;
  while (next < x) { x = next; next = (x + value / x) / 2n; }
  return x;
}
export function knowledgeTotalForProfit(eligibleProfitMinor: bigint): bigint {
  return integerSquareRoot(eligibleProfitMinor / 1_000_000n);
}
function nonOperatingSpend(company: CompanyState): bigint {
  const reasons: LedgerReason[] = ['coordinator_hire', 'staff_hire', 'department_upgrade', 'office_expand', 'product_development', 'research_start', 'research_refund'];
  const net = reasons.reduce((sum, reason) => sum + (company.ledgerTotals[reason] ?? 0n), 0n);
  return net < 0n ? -net : 0n;
}
export function branchSettlementPreview(run: BranchRun): { ready: boolean; eligibleProfitMinor: bigint; nonOperatingSpendMinor: bigint; transferableMinor: bigint } {
  const eligible = run.company.operatingNetMinor;
  const spent = nonOperatingSpend(run.company);
  const excess = eligible > spent ? eligible - spent : 0n;
  return { ready: ['sales', 'development', 'delivery'].every(department => run.company.departments[department as 'sales'].level >= 10) && (run.company.contracts['BCK03']?.completedCount ?? 0) >= 3 && eligible >= 1_000_000n,
    eligibleProfitMinor: eligible, nonOperatingSpendMinor: spent, transferableMinor: run.company.cashMinor < excess ? run.company.cashMinor : excess };
}

function equipmentBookCost(company: CompanyState): bigint {
  return -(company.ledgerTotals['department_upgrade'] ?? 0n) - (company.ledgerTotals['office_expand'] ?? 0n);
}
export function ipoEligibility(meta: MetaState, company: CompanyState, context: CompanyContext = {}): { ready: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!company.campaignCompleted) reasons.push('본편 완주가 필요합니다.');
  if (company.officeStage < 6) reasons.push('본사 6단계가 필요합니다.');
  if (meta.consecutiveProfitableCompanyPeriods < 2) reasons.push('회사 시간 24시간 공시 2회 연속 흑자가 필요합니다.');
  if (company.cashMinor < getOperatingReserveMinor(company, context)) reasons.push('본사 15분 운영준비금을 유지해 주세요.');
  if (!meta.ipo.tutorialCompleted) reasons.push('공시와 지분 권리 설명을 확인해 주세요.');
  if (meta.ipo.status === 'LISTED') reasons.push('이미 첫 신주 발행이 완료되었습니다.');
  return { ready: reasons.length === 0, reasons };
}
function valuationNumerator(cashMinor:bigint,equipmentMinor:bigint,recent:[bigint,bigint]):bigint {
  // V is an exact half-minor rational. No money is rounded before the final price.
  const assets=2n*cashMinor+equipmentMinor;const profits=recent[0]+recent[1];
  return (assets>0n?assets:0n)+12n*(profits>0n?profits:0n);
}
function valuation(company:CompanyState,recent:[bigint,bigint]):bigint {return valuationNumerator(company.cashMinor,equipmentBookCost(company),recent);}
function halfText(numerator:bigint):string {return `${numerator/2n}${numerator%2n?'.5':''}`;}
function roundedRatio(numerator:bigint,denominator:bigint):bigint {return (2n*numerator+denominator)/(2n*denominator);}
function demandPrice(numerator:bigint,denominator:bigint,factor:string):bigint {
  const [whole,decimals='']=factor.split('.');
  const factorNumerator=BigInt(`${whole}${decimals}`);const factorDenominator=10n**BigInt(decimals.length);
  return roundedRatio(numerator*factorNumerator,denominator*factorDenominator);
}
function recentProfits(meta: MetaState): [bigint, bigint] {
  return [meta.companyPeriods.at(-2)?.operatingProfitMinor ?? 0n, meta.companyPeriods.at(-1)?.operatingProfitMinor ?? 0n];
}

function branchContext(meta: MetaState, _context: CompanyContext = {}): CompanyContext {
  // Branch production keeps ordinary 100% demand and its own operating reserve.
  return getMetaEffects(meta);
}
function publishOwnDisclosure(meta: MetaState, main: CompanyState, period: CompanyPeriod, context: CompanyContext): CompanyState {
  const ipo = meta.ipo;
  const key = `OWN:${period.id}`;
  if (ipo.status !== 'LISTED' || ipo.dividendKeys.includes(key) || (ipo.lastDisclosureAt !== null && period.endedAt <= ipo.lastDisclosureAt)) return main;
  const fundamental = roundedRatio(valuation(main,recentProfits(meta)),2n*ipo.totalShares);
  const f = fundamental < 10n ? 10n : fundamental;
  const rawPrice = demandPrice(f,1n,ipo.demandFactor!);
  const p = rawPrice < 10n ? 10n : rawPrice;
  const reserve = getOperatingReserveMinor(main, context);
  const distributable = main.cashMinor > reserve ? main.cashMinor - reserve : 0n;
  const profitCandidate = period.operatingProfitMinor > 0n ? period.operatingProfitMinor * BigInt(ipo.payoutBps) / 10_000n : 0n;
  const smallerPrice = p < f ? p : f;
  const floorCandidate = ipo.totalShares * (smallerPrice > 10n ? smallerPrice - 10n : 0n);
  const candidate = [distributable, profitCandidate, floorCandidate].reduce((a, b) => a < b ? a : b);
  const d = candidate / ipo.totalShares;
  const total = d * ipo.totalShares;
  const before = main.cashMinor;
  const company = total > 0n ? debitCompanyCash(main, total, 'company_dividend', key) : main;
  ipo.personalCashMinor += d * ipo.founderShares;
  ipo.npcDividendCashMinor += d * ipo.npcShares;
  ipo.dividendKeys.push(key);
  ipo.priceMinor = p - d; ipo.fundamentalMinor = f - d; ipo.lastDisclosureAt = period.endedAt;
  ipo.disclosures.push({ periodId: period.id, atSeconds: period.endedAt, grossMinor:period.grossMinor, operatingCostMinor:period.operatingCostMinor, operatingProfitMinor: period.operatingProfitMinor,
    cashBeforeMinor: before, cashAfterMinor: company.cashMinor, priceBeforeDividendMinor: p,
    fundamentalBeforeDividendMinor: f, priceMinor: p - d, fundamentalMinor: f - d,
    dividendPerShareMinor: d, totalDividendMinor: total, founderDividendMinor: d * ipo.founderShares,
    npcDividendMinor: d * ipo.npcShares, payoutBps: ipo.payoutBps, operatingReserveMinor: reserve });
  return company;
}

/** Root settles the main interval first, then this same second for the branch. */
export function settleMetaSecond(current: MetaState, main: CompanyState, context: CompanyContext = {}): MetaReceipt {
  if (main.companySeconds === current.lastCompanySeconds) return { state: current, company: main, result: { ok: true, code: 'NO_ELAPSED_TIME', message: '이미 정산된 회사 시각입니다.' } };
  if (main.companySeconds !== current.lastCompanySeconds + 1) throw new Error('메타 시간은 본사와 지사를 매 1초 순서대로 재생해야 합니다.');
  const state:MetaState = {...current,lastCompanySeconds:main.companySeconds};
  if (state.branch) {
    if (state.branch.company.companySeconds !== current.lastCompanySeconds) throw new Error('본사와 지사의 회사 시각이 다릅니다.');
    state.branch = {...state.branch,company:settleCompanySecond(state.branch.company, branchContext(state, context), main.companySeconds).state};
  }
  if (main.companySeconds % DAY === 0) {
    const period: CompanyPeriod = { id: main.companySeconds / DAY, endedAt: main.companySeconds,
      grossMinor:main.lifetimeProductionGrossMinor-state.periodOpeningProductionGrossMinor,operatingCostMinor:main.cumulativeOperatingCostMinor-state.periodOpeningOperatingCostMinor,
      operatingProfitMinor: main.operatingNetMinor - state.periodOpeningOperatingNetMinor };
    state.periodOpeningOperatingNetMinor = main.operatingNetMinor;
    state.periodOpeningProductionGrossMinor=main.lifetimeProductionGrossMinor;state.periodOpeningOperatingCostMinor=main.cumulativeOperatingCostMinor;
    state.companyPeriods = [...current.companyPeriods,period];
    state.consecutiveProfitableCompanyPeriods = period.operatingProfitMinor > 0n ? state.consecutiveProfitableCompanyPeriods + 1 : 0;
  }
  if (state.ipo.quote && Math.floor(main.companySeconds / 900) >= state.ipo.quote.expiryTick) state.ipo = {...state.ipo,quote:null};
  return { state, company: main, result: { ok: true, code: 'SETTLED', message: '본사 공시 구간과 지사를 같은 시각으로 정산했습니다.' } };
}
/** Call after company completions and before commands at the disclosure boundary. */
export function advanceMetaBoundary(current: MetaState, main: CompanyState, context: CompanyContext = {}): MetaReceipt {
  const period=current.companyPeriods.at(-1);
  if(main.companySeconds!==current.lastCompanySeconds)throw new Error('자사 공시와 회사 시각이 다릅니다.');
  if(!period||period.endedAt!==main.companySeconds||current.ipo.status!=='LISTED'||current.ipo.dividendKeys.includes(`OWN:${period.id}`)||(current.ipo.lastDisclosureAt!==null&&period.endedAt<=current.ipo.lastDisclosureAt))return {state:current,company:main,result:{ok:true,code:'NO_DISCLOSURE_DUE',message:'지급할 새 자사 공시가 없습니다.'}};
  const state=structuredClone(current);
  const company=publishOwnDisclosure(state,main,period,{...context,...getMetaEffects(state)});
  return {state,company,result:{ok:true,code:'OWN_DISCLOSURE_PUBLISHED',message:'기업 현금과 창업자·NPC 권리를 함께 정산했습니다.'}};
}
export function resolveMetaCompletions(current: MetaState): MetaState {
  if (!current.branch) return current;
  const company=resolveCompanyCompletions(current.branch.company).state;
  return company===current.branch.company?current:{...current,branch:{...current.branch,company}};
}
export function runMetaAutomation(current: MetaState, context: CompanyContext = {}): MetaState {
  if (!current.branch) return current;
  const company=runCompanyAutomation(current.branch.company, branchContext(current, context)).state;
  return company===current.branch.company?current:{...current,branch:{...current.branch,company}};
}

function branchSummary(run: BranchRun, at: number, status: 'SETTLED' | 'ABANDONED', transferred: bigint, knowledge: bigint, settlementId: string | null): BranchSummary {
  const preview = branchSettlementPreview(run);
  return { id: run.id, status, startedAt: run.startedAt, endedAt: at, condition: run.condition,
    eligibleProfitMinor: preview.eligibleProfitMinor, nonOperatingSpendMinor: preview.nonOperatingSpendMinor,
    transferredMinor: transferred, knowledgeGranted: knowledge, settlementId,
    departmentLevels: [run.company.departments.sales.level, run.company.departments.development.level, run.company.departments.delivery.level],
    largeContractCompletedCount: run.company.contracts['BCK03']?.completedCount ?? 0,
    bonusPaidMinor: run.company.ledgerTotals['contract_completion_bonus'] ?? 0n,
    remainingCashDestroyedMinor: run.company.cashMinor - transferred };
}
export function applyMetaCommand(current: MetaState, main: CompanyState, command: MetaCommand, context: MetaContext = {}): MetaReceipt {
  if (!command || typeof command.id !== 'string' || !command.id.trim()) return { state: current, company: main, result: { ok: false, code: 'INVALID_REQUEST', message: '명령의 식별자를 확인해 주세요.' } };
  const signature = JSON.stringify(command, (_key, value: unknown) => typeof value === 'bigint' ? `${value}n` : value);
  const prior = current.receipts[command.id];
  if (prior) return { state: current, company: main, result: prior.signature === signature ? prior.result : { ok: false, code: 'REQUEST_CONFLICT', message: '같은 명령 식별자의 내용이 달라졌습니다.' } };
  const state = structuredClone(current);
  let company = main;
  const done = (ok: boolean, code: string, message: string): MetaReceipt => {
    const result = { ok, code, message }; state.receipts[command.id] = { signature, result };
    return { state, company, result };
  };
  if (main.branch || main.companySeconds !== state.lastCompanySeconds) return done(false, 'TIMELINE_MISMATCH', '본사와 확장 기능을 같은 회사 시각으로 맞춰 주세요.');
  switch (command.type) {
    case 'start-branch': {
      if (!main.campaignCompleted) return done(false, 'CAMPAIGN_REQUIRED', '본편을 완주하면 지사를 시작할 수 있습니다.');
      if (state.branch) return done(false, 'BRANCH_SLOT_FULL', '현재 지사를 정산하거나 운영 포기한 뒤 새 지사를 시작해 주세요.');
      if (!['fast', 'stable'].includes(command.condition)) return done(false, 'INVALID_CONDITION', '빠른 회전 또는 안정 조건을 선택해 주세요.');
      const branchId = `BR:${command.id}`;
      if (state.branchHistory.some(run => run.id === branchId)) return done(false, 'BRANCH_ID_USED', '새 지사 운영 식별자가 필요합니다.');
      const branchCompany = createCompanyState({ id: branchId, branch: true, startingCashMinor: 20_000n, allowOnboardingGrant: false, coordinatorHired: false, initialCompanySeconds: main.companySeconds, contractDefinitions: branchContractDefinitions(command.condition) });
      state.branch = { id: branchId, status: 'RUNNING', startedAt: main.companySeconds, condition: command.condition,
        switchesUsed: 0, company: branchCompany, conditionHistory: [] };
      return done(true, 'BRANCH_STARTED', '본사 자산을 보존하고 별도 지원금 200C로 지사를 시작했습니다.');
    }
    case 'branch-command': {
      if (!state.branch) return done(false, 'NO_BRANCH', '운영 중인 지사가 없습니다.');
      const receipt = applyCompanyCommand(state.branch.company, command.command, branchContext(state, context.companyContext));
      state.branch.company = receipt.state;
      return done(receipt.result.ok, receipt.result.code, receipt.result.message);
    }
    case 'switch-branch-condition': {
      const run = state.branch;
      if (!run) return done(false, 'NO_BRANCH', '운영 중인 지사가 없습니다.');
      if (!['fast', 'stable'].includes(command.condition)) return done(false, 'INVALID_CONDITION', '지사 고객 조건을 확인해 주세요.');
      if (run.condition === command.condition) return done(true, 'UNCHANGED', '현재 고객 조건을 유지합니다.');
      if (run.switchesUsed >= 1) return done(false, 'SWITCH_USED', '이번 지사의 무료 조건 재선택 1회를 사용했습니다.');
      if (Object.values(run.company.contracts).some(contract => contract.status === 'active') && command.confirmCancel !== true) return done(false, 'CANCEL_CONFIRMATION_REQUIRED', '현재 계약 진행을 취소하고 새 목표를 0부터 시작하는 변경을 확인해 주세요.');
      run.conditionHistory.push({ condition: run.condition, atSeconds: main.companySeconds,
        completedCounts: Object.fromEntries(Object.entries(run.company.contracts).map(([id, contract]) => [id, contract.completedCount])),
        bonusPaidMinor: run.company.ledgerTotals['contract_completion_bonus'] ?? 0n });
      run.condition = command.condition; run.switchesUsed += 1;
      run.company.contractDefinitions = branchContractDefinitions(command.condition);
      for (const contract of Object.values(run.company.contracts)) {
        contract.status = 'available'; contract.creditedQuantityMicro = 0n; contract.completedAt = null;
      }
      return done(true, 'CONDITION_CHANGED', '기존 생산과 완료 기록을 보존하고 새 고객 조건을 적용했습니다.');
    }
    case 'abandon-branch': {
      if (!state.branch) return done(false, 'NO_BRANCH', '운영 중인 지사가 없습니다.');
      if (command.confirmed !== true) return done(false, 'ABANDON_CONFIRMATION_REQUIRED', '본사 이전금과 노하우가 0인 운영 포기를 확인해 주세요.');
      state.branchHistory.push(branchSummary(state.branch, main.companySeconds, 'ABANDONED', 0n, 0n, null)); state.branch = null;
      return done(true, 'BRANCH_ABANDONED', '지사 운영을 종료했습니다. 본사와 투자 자산은 보존했습니다.');
    }
    case 'settle-branch': {
      const run = state.branch;
      if (!run) return done(false, 'NO_BRANCH', '운영 중인 지사가 없습니다.');
      const preview = branchSettlementPreview(run);
      if (!preview.ready) return done(false, 'BRANCH_NOT_READY', '각 부서 L10, BCK03 완료 3회, 정상 영업순수입 10000C가 필요합니다.');
      const newLifetime = state.knowledge.lifetimeEligibleProfitMinor + preview.eligibleProfitMinor;
      const newTotal = knowledgeTotalForProfit(newLifetime);
      const granted = newTotal - state.knowledge.paidKnowledgeTotal;
      if (granted < 0n) throw new Error('누적 노하우 원장 불변식이 깨졌습니다.');
      if (preview.transferableMinor > 0n) company = creditCompanyCash(main, preview.transferableMinor, 'branch_settlement', `${run.id}:${command.id}`);
      state.knowledge.lifetimeEligibleProfitMinor = newLifetime; state.knowledge.paidKnowledgeTotal = newTotal;
      for (let i = 1; i <= 10 && BigInt(i) <= newTotal; i++) {
        const decoration = `decor_knowledge_${String(i).padStart(2, '0')}`;
        if (!state.knowledge.ownedDecorationIds.includes(decoration)) state.knowledge.ownedDecorationIds.push(decoration);
      }
      state.branchHistory.push(branchSummary(run, main.companySeconds, 'SETTLED', preview.transferableMinor, granted, command.id)); state.branch = null;
      return done(true, 'BRANCH_SETTLED', '정상 성과 잔여금과 누적 성과 차액 노하우를 한 번 정산했습니다.');
    }
    case 'allocate-knowledge': {
      const { productionPoints: production, purchasePoints: purchase } = command;
      if (![production, purchase].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 10) || BigInt(production + purchase) > state.knowledge.paidKnowledgeTotal) return done(false, 'INVALID_KNOWLEDGE_ALLOCATION', '각 항목 0~10점이며 배치 합계는 획득 점수 이하여야 합니다.');
      const reduced = production < state.knowledge.productionPoints || purchase < state.knowledge.purchasePoints;
      if (reduced && state.knowledge.lastRespecAt !== null && main.companySeconds - state.knowledge.lastRespecAt < DAY) return done(false, 'RESPEC_COOLDOWN', '마지막 배치 변경 후 회사 시간 24시간이 필요합니다.');
      const changed = production !== state.knowledge.productionPoints || purchase !== state.knowledge.purchasePoints;
      if (changed && (reduced || state.knowledge.lastRespecAt === null)) state.knowledge.lastRespecAt = main.companySeconds;
      state.knowledge.productionPoints = production; state.knowledge.purchasePoints = purchase;
      return done(true, 'KNOWLEDGE_ALLOCATED', '다음 생산 구간과 다음 부서 구매부터 노하우를 적용합니다.');
    }
    case 'confirm-ipo-tutorial':
      state.ipo.tutorialCompleted = true;
      return done(true, 'IPO_TUTORIAL_COMPLETED', '발행대금은 기업 지갑으로 들어가며 창업자 지분은 희석되는 설명을 확인했습니다.');
    case 'create-ipo-quote': {
      const eligibility = ipoEligibility(state, main, { ...context.companyContext, ...getMetaEffects(state) });
      if (!eligibility.ready) return done(false, 'IPO_NOT_READY', eligibility.reasons.join(' '));
      const tick = Math.floor(main.companySeconds / 900);
      if (state.ipo.quote && tick < state.ipo.quote.expiryTick) return done(true, 'QUOTE_PRESERVED', '현재 유효한 발행 견적을 유지합니다.');
      if (state.ipo.demandFactor === null) {
        if (!context.seed || !/^[0-9a-f]{32}$/i.test(context.seed)) return done(false, 'SEED_REQUIRED', '기업의 저장된 시장 시드가 필요합니다.');
        const rng = nextXorshift32(initialStreamState(context.seed, 'ipo:demand'));
        state.ipo.rngState = rng;
        state.ipo.demandFactor = new D(rng).plus('0.5').div('4294967296').times('0.10').plus('0.95').toString();
      }
      const recent = recentProfits(state); const v = valuation(main, recent);
      const price = demandPrice(v,2000n,state.ipo.demandFactor);
      if (price <= 0n) return done(false, 'ZERO_ISSUE_PRICE', '기업가치에서 양의 발행 가격이 산출되어야 합니다.');
      state.ipo.quote = { id: command.id, createdTick: tick, expiryTick: tick + 1, priceMinor: price,
        corporateCashMinor: main.cashMinor, equipmentBookCostMinor: equipmentBookCost(main), recentProfitsMinor: recent,
        valuationMinor: halfText(v), demandFactor: state.ipo.demandFactor };
      return done(true, 'IPO_QUOTED', '다음 15분 시장 경계까지 유효한 기업가치 견적을 만들었습니다.');
    }
    case 'issue-ipo': {
      const eligibility = ipoEligibility(state, main, { ...context.companyContext, ...getMetaEffects(state) });
      if (!eligibility.ready) return done(false, 'IPO_NOT_READY', eligibility.reasons.join(' '));
      const quote = state.ipo.quote;
      if (!quote || quote.id !== command.quoteId || Math.floor(main.companySeconds / 900) >= quote.expiryTick) return done(false, 'QUOTE_EXPIRED', '새 발행 견적을 확인한 뒤 승인해 주세요.');
      if (typeof command.newShares !== 'bigint' || command.newShares < 1n || command.newShares > 250n) return done(false, 'INVALID_SHARES', '첫 신주는 정수 1~250주이며 창업자 지분 80%를 유지합니다.');
      const gross = quote.priceMinor * command.newShares; const fee = (gross * 200n + 9999n) / 10_000n;
      const net = gross - fee;
      if (net > 0n) company = creditCompanyCash(main, net, 'ipo_proceeds', `IPO:${command.id}`);
      state.ipo.status = 'LISTED'; state.ipo.issuanceId = command.id; state.ipo.issuedAt = main.companySeconds;
      state.ipo.issuedQuantity = command.newShares; state.ipo.npcShares = command.newShares; state.ipo.totalShares = 1000n + command.newShares;
      state.ipo.issuePriceMinor = quote.priceMinor; state.ipo.grossProceedsMinor = gross; state.ipo.issueFeeMinor = fee; state.ipo.netProceedsMinor = net;
      state.ipo.priceMinor = quote.priceMinor < 10n ? 10n : quote.priceMinor;
      const ownF = roundedRatio(valuation(company,recentProfits(state)),2n*state.ipo.totalShares);
      state.ipo.fundamentalMinor = ownF < 10n ? 10n : ownF;
      state.ipo.lastDisclosureAt = main.companySeconds - main.companySeconds % DAY;
      return done(true, 'IPO_ISSUED', '신주와 2% 발행비용을 정산하고 기업 지갑에 순유입금을 기록했습니다.');
    }
    case 'set-dividend-policy': {
      if (state.ipo.status !== 'LISTED') return done(false, 'NOT_LISTED', '첫 신주 발행 후 배당 정책을 정할 수 있습니다.');
      if (command.payoutBps !== 0 && command.payoutBps !== 1000) return done(false, 'INVALID_POLICY', '유보 0% 또는 배당 10% 정책만 선택할 수 있습니다.');
      if (state.ipo.lastDisclosureAt === null || main.companySeconds < state.ipo.lastDisclosureAt || main.companySeconds >= state.ipo.lastDisclosureAt + 900) return done(false, 'POLICY_WINDOW_CLOSED', '공시 직후 15분 동안 다음 지급기간 정책을 정할 수 있습니다.');
      state.ipo.payoutBps = command.payoutBps;
      return done(true, 'DIVIDEND_POLICY_SET', '다음 공시 기간의 배당 정책을 저장했습니다.');
    }
  }
  return done(false, 'INVALID_COMMAND', '지원하지 않는 확장 명령입니다.');
}

export function getMetaObservations(meta: MetaState, main: CompanyState): Record<string, number | bigint | boolean | string | string[]> {
  const run = meta.branch;
  const preview = run ? branchSettlementPreview(run) : null;
  return { completedBranchRunCount: meta.branchHistory.filter(branch => branch.status === 'SETTLED').length,
    branchRunStarted: run !== null || meta.branchHistory.length > 0,
    branchReadyForSettlement: preview?.ready ?? false,
    branchEligibleOperatingProfitMinor: preview?.eligibleProfitMinor ?? 0n,
    branchLargeContractCompletedCount: run?.company.contracts['BCK03']?.completedCount ?? 0,
    branchMinimumDepartmentLevel: run ? Math.min(...Object.values(run.company.departments).map(department => department.level)) : 0,
    lifetimeCompletedBranchEligibleOperatingProfitMinor: meta.knowledge.lifetimeEligibleProfitMinor,
    paidKnowledgeTotal: meta.knowledge.paidKnowledgeTotal,
    knowledgeAllocatedPoints: meta.knowledge.productionPoints + meta.knowledge.purchasePoints,
    ipoTutorialCompleted: meta.ipo.tutorialCompleted, ipoReady: ipoEligibility(meta, main).ready,
    ownCompanyListed: meta.ipo.status === 'LISTED', issuedNewShares: meta.ipo.issuedQuantity,
    consecutiveProfitableCompanyPeriods: meta.consecutiveProfitableCompanyPeriods,
    ownDisclosureCount: meta.ipo.disclosures.length, founderPersonalCashMinor: meta.ipo.personalCashMinor,
  };
}

const record = (value: unknown): value is Record<string,unknown> => typeof value==='object'&&value!==null&&!Array.isArray(value);
const natural = (value: unknown): value is bigint => typeof value==='bigint'&&value>=0n;
const count = (value: unknown, min=0): value is number => typeof value==='number'&&Number.isSafeInteger(value)&&value>=min;
function decimalValue(value: unknown, min: string, max?: string): value is string {
  if(typeof value!=='string'||value.length>150)return false;
  try { const n=new D(value);return n.isFinite()&&n.gte(min)&&(max===undefined||n.lte(max)); } catch { return false; }
}
function canonicalBranch(run: BranchRun): boolean {
  const definitions=branchContractDefinitions(run.condition);
  if(run.company.contractDefinitions.length!==3||definitions.some(def=>!run.company.contractDefinitions.some(saved=>JSON.stringify(saved,(_key,value:unknown)=>typeof value==='bigint'?`${value}n`:value)===JSON.stringify(def,(_key,value:unknown)=>typeof value==='bigint'?`${value}n`:value))))return false;
  let previousCounts:Record<string,number>={BCK01:0,BCK02:0,BCK03:0};let bonus=0n;
  const consumed:Record<string,bigint>={P01:0n,P03:0n,P06:0n};
  for(const history of run.conditionHistory) {
    if(!record(history)||!['fast','stable'].includes(history.condition)||!count(history.atSeconds)||history.atSeconds<run.startedAt||history.atSeconds>run.company.companySeconds||!record(history.completedCounts)||Object.keys(history.completedCounts).length!==3||!natural(history.bonusPaidMinor))return false;
    for(const definition of branchContractDefinitions(history.condition)) {
      const n=history.completedCounts[definition.id];if(!count(n)||n<(previousCounts[definition.id]??0))return false;
      const delta=BigInt(n-(previousCounts[definition.id]??0));
      bonus+=delta*definition.completionBonusMinor;
      consumed[definition.productId]=(consumed[definition.productId]??0n)+delta*definition.targetQuantityMicro;
    }
    if(history.bonusPaidMinor!==bonus)return false;
    previousCounts=history.completedCounts;
  }
  for(const definition of definitions) {
    const n=run.company.contracts[definition.id]!.completedCount;
    if(n<(previousCounts[definition.id]??0))return false;
    const delta=BigInt(n-(previousCounts[definition.id]??0));
    bonus+=delta*definition.completionBonusMinor;
    consumed[definition.productId]=(consumed[definition.productId]??0n)+delta*definition.targetQuantityMicro;
    const current=run.company.contracts[definition.id]!;
    if(current.status!=='completed')consumed[definition.productId]=(consumed[definition.productId]??0n)+current.creditedQuantityMicro;
  }
  return bonus===(run.company.ledgerTotals.contract_completion_bonus??0n)&&Object.entries(consumed).every(([product,quantity])=>quantity<=run.company.products[product]!.quantityMicro);
}
export function validateMetaState(value: unknown, checkpoint?: MetaCheckpoint): value is MetaState {
  try {
    if(!record(value)||value['schemaVersion']!==1||!count(value['lastCompanySeconds'])||!natural(value['periodOpeningOperatingNetMinor'])||!natural(value['periodOpeningProductionGrossMinor'])||!natural(value['periodOpeningOperatingCostMinor'])||value['periodOpeningOperatingNetMinor']!==value['periodOpeningProductionGrossMinor']-value['periodOpeningOperatingCostMinor']||!count(value['consecutiveProfitableCompanyPeriods'])||!Array.isArray(value['companyPeriods'])||!Array.isArray(value['branchHistory'])||!record(value['knowledge'])||!record(value['ipo'])||!record(value['receipts']))return false;
    for(const [id,receipt] of Object.entries(value['receipts']))if(!id.trim()||!record(receipt)||typeof receipt['signature']!=='string'||!record(receipt['result'])||typeof receipt['result']['ok']!=='boolean'||typeof receipt['result']['code']!=='string'||typeof receipt['result']['message']!=='string')return false;
    const state=value as unknown as MetaState;
    if(checkpoint && (checkpoint.branchPaidKnowledge!==knowledgeTotalForProfit(checkpoint.branchLifetimeProfitMinor) || checkpoint.branchLifetimeProfitMinor<BigInt(checkpoint.settledBranchCount)*1_000_000n))return false;
    let consecutive=checkpoint?.consecutiveProfitable ?? 0;
    for(const [index,p] of state.companyPeriods.entries()) {
      if(!record(p)||p.id!==index+1+(checkpoint?.periodCount ?? 0)||p.endedAt!==p.id*DAY||p.endedAt>state.lastCompanySeconds||!natural(p.grossMinor)||!natural(p.operatingCostMinor)||!natural(p.operatingProfitMinor)||p.operatingProfitMinor!==p.grossMinor-p.operatingCostMinor||(index>0&&p.id!==state.companyPeriods[index-1]!.id+1))return false;
      consecutive=p.operatingProfitMinor>0n?consecutive+1:0;
    }
    if(consecutive!==state.consecutiveProfitableCompanyPeriods)return false;
    const k=state.knowledge;
    if(!natural(k.lifetimeEligibleProfitMinor)||!natural(k.paidKnowledgeTotal)||!count(k.productionPoints)||k.productionPoints>10||!count(k.purchasePoints)||k.purchasePoints>10||BigInt(k.productionPoints+k.purchasePoints)>k.paidKnowledgeTotal||
      !(k.lastRespecAt===null||(count(k.lastRespecAt)&&k.lastRespecAt<=state.lastCompanySeconds))||!Array.isArray(k.ownedDecorationIds)||new Set(k.ownedDecorationIds).size!==k.ownedDecorationIds.length||
      k.ownedDecorationIds.some(id=>typeof id!=='string'||!/^decor_knowledge_(0[1-9]|10)$/.test(id)))return false;
    const expectedDecorations=Array.from({length:Number(k.paidKnowledgeTotal>10n?10n:k.paidKnowledgeTotal)},(_,index)=>`decor_knowledge_${String(index+1).padStart(2,'0')}`);
    if(k.ownedDecorationIds.length!==expectedDecorations.length||!expectedDecorations.every(id=>k.ownedDecorationIds.includes(id))||((k.productionPoints+k.purchasePoints)>0&&k.lastRespecAt===null))return false;
    let lifetime=checkpoint?.branchLifetimeProfitMinor ?? 0n;let paid=checkpoint?.branchPaidKnowledge ?? 0n;const runIds=new Set<string>();const settlementIds=new Set<string>();
    let previousEndedAt=checkpoint?.branchLastEndedAt ?? 0;
    for(const b of state.branchHistory) {
      if(!record(b)||typeof b.id!=='string'||!b.id.startsWith('BR:')||runIds.has(b.id)||!['SETTLED','ABANDONED'].includes(b.status)||!['fast','stable'].includes(b.condition)||!count(b.startedAt)||!count(b.endedAt)||b.endedAt<b.startedAt||b.endedAt>state.lastCompanySeconds||!count(b.largeContractCompletedCount)||!Array.isArray(b.departmentLevels)||b.departmentLevels.length!==3||!b.departmentLevels.every(n=>count(n,1)&&n<=20))return false;
      if(b.startedAt<previousEndedAt)return false;previousEndedAt=b.endedAt;
      runIds.add(b.id);
      for(const amount of [b.eligibleProfitMinor,b.nonOperatingSpendMinor,b.transferredMinor,b.knowledgeGranted,b.bonusPaidMinor,b.remainingCashDestroyedMinor])if(!natural(amount))return false;
      const cash=20_000n+b.eligibleProfitMinor+b.bonusPaidMinor-b.nonOperatingSpendMinor;
      if(cash<0n||cash!==b.remainingCashDestroyedMinor+b.transferredMinor)return false;
      if(b.status==='ABANDONED'){if(b.transferredMinor!==0n||b.knowledgeGranted!==0n||b.settlementId!==null)return false;}
      else {
        if(typeof b.settlementId!=='string'||!b.settlementId.trim()||settlementIds.has(b.settlementId)||b.eligibleProfitMinor<1_000_000n||b.largeContractCompletedCount<3||b.departmentLevels.some(n=>n<10))return false;
        settlementIds.add(b.settlementId);
        const excess=b.eligibleProfitMinor>b.nonOperatingSpendMinor?b.eligibleProfitMinor-b.nonOperatingSpendMinor:0n;
        if(b.transferredMinor!==(cash<excess?cash:excess))return false;
        lifetime+=b.eligibleProfitMinor;const total=knowledgeTotalForProfit(lifetime);
        if(b.knowledgeGranted!==total-paid)return false;paid=total;
      }
    }
    if(lifetime!==k.lifetimeEligibleProfitMinor||paid!==k.paidKnowledgeTotal)return false;
    if(state.branch!==null) {
      const b=state.branch;
      if(!record(b)||typeof b.id!=='string'||!b.id.startsWith('BR:')||runIds.has(b.id)||b.status!=='RUNNING'||!count(b.startedAt)||b.startedAt<previousEndedAt||b.startedAt>state.lastCompanySeconds||!['fast','stable'].includes(b.condition)||!count(b.switchesUsed)||b.switchesUsed>1||!Array.isArray(b.conditionHistory)||b.conditionHistory.length!==b.switchesUsed||!validateCompanyState(b.company)||
        !b.company.branch||b.company.id!==b.id||b.company.companySeconds!==state.lastCompanySeconds||b.company.allowOnboardingGrant||b.company.onboardingGrantRecorded||b.company.ledgerTotals.branch_support!==20_000n||
        (b.company.ledgerTotals.investment_transfer??0n)!==0n||(b.company.ledgerTotals.investment_withdrawal??0n)!==0n||(b.company.ledgerTotals.ipo_proceeds??0n)!==0n||!canonicalBranch(b))return false;
      if(b.conditionHistory.length&&b.conditionHistory[0]!.condition===b.condition)return false;
    }
    const ipo=state.ipo;
    if(checkpoint && (checkpoint.founderDividendMinor*ipo.npcShares!==checkpoint.npcDividendMinor*1000n || checkpoint.disclosureCount>0 && checkpoint.disclosureLastPeriodId!==Math.floor((ipo.issuedAt ?? 0)/DAY)+checkpoint.disclosureCount))return false;
    if(!['PRIVATE','LISTED'].includes(ipo.status)||typeof ipo.tutorialCompleted!=='boolean'||ipo.founderShares!==1000n||!natural(ipo.totalShares)||!natural(ipo.npcShares)||ipo.totalShares!==ipo.founderShares+ipo.npcShares||
      !(ipo.demandFactor===null||decimalValue(ipo.demandFactor,'0.95','1.05'))||!(ipo.rngState===null||(count(ipo.rngState,1)&&ipo.rngState<=0xffffffff))||(ipo.demandFactor===null)!==(ipo.rngState===null)||
      ![0,1000].includes(ipo.payoutBps)||!Array.isArray(ipo.disclosures)||!Array.isArray(ipo.dividendKeys)||!ipo.dividendKeys.every(key=>typeof key==='string')||new Set(ipo.dividendKeys).size!==ipo.dividendKeys.length||
      !(ipo.lastDisclosureAt===null||(count(ipo.lastDisclosureAt)&&ipo.lastDisclosureAt%DAY===0&&ipo.lastDisclosureAt<=state.lastCompanySeconds)))return false;
    for(const amount of [ipo.issuedQuantity,ipo.issuePriceMinor,ipo.grossProceedsMinor,ipo.issueFeeMinor,ipo.netProceedsMinor,ipo.personalCashMinor,ipo.npcDividendCashMinor,ipo.priceMinor,ipo.fundamentalMinor])if(!natural(amount))return false;
    if(ipo.demandFactor!==null&&new D(ipo.rngState!).plus('0.5').div('4294967296').times('0.10').plus('0.95').toString()!==ipo.demandFactor)return false;
    if(ipo.quote!==null) {
      const q=ipo.quote;
      if(!record(q)||typeof q.id!=='string'||!q.id.trim()||!count(q.createdTick)||q.expiryTick!==q.createdTick+1||q.createdTick>Math.floor(state.lastCompanySeconds/900)||q.expiryTick<=Math.floor(state.lastCompanySeconds/900)||!natural(q.priceMinor)||q.priceMinor<1n||!natural(q.corporateCashMinor)||!natural(q.equipmentBookCostMinor)||!Array.isArray(q.recentProfitsMinor)||q.recentProfitsMinor.length!==2||!q.recentProfitsMinor.every(natural)||!decimalValue(q.valuationMinor,'0')||q.demandFactor!==ipo.demandFactor)return false;
      const expected=valuationNumerator(q.corporateCashMinor,q.equipmentBookCostMinor,q.recentProfitsMinor);
      if(halfText(expected)!==q.valuationMinor||demandPrice(expected,2000n,q.demandFactor)!==q.priceMinor)return false;
    }
    if(ipo.status==='PRIVATE') {
      if(checkpoint && (checkpoint.disclosureCount!==0 || checkpoint.founderDividendMinor!==0n || checkpoint.npcDividendMinor!==0n || checkpoint.totalDividendMinor!==0n))return false;
      if(ipo.issuanceId!==null||ipo.issuedAt!==null||ipo.issuedQuantity!==0n||ipo.issuePriceMinor!==0n||ipo.payoutBps!==0||ipo.totalShares!==1000n||ipo.grossProceedsMinor!==0n||ipo.issueFeeMinor!==0n||ipo.netProceedsMinor!==0n||ipo.personalCashMinor!==0n||ipo.npcDividendCashMinor!==0n||ipo.disclosures.length!==0||ipo.dividendKeys.length!==0||ipo.lastDisclosureAt!==null||ipo.priceMinor!==0n||ipo.fundamentalMinor!==0n)return false;
    } else {
      if(typeof ipo.issuanceId!=='string'||!ipo.issuanceId.trim()||!count(ipo.issuedAt)||ipo.issuedAt>state.lastCompanySeconds||ipo.issuedQuantity<1n||ipo.issuedQuantity>250n||ipo.npcShares!==ipo.issuedQuantity||ipo.issuePriceMinor<1n||ipo.grossProceedsMinor!==ipo.issuedQuantity*ipo.issuePriceMinor||ipo.issueFeeMinor!==(ipo.grossProceedsMinor*200n+9999n)/10000n||ipo.netProceedsMinor!==ipo.grossProceedsMinor-ipo.issueFeeMinor||ipo.priceMinor<10n||ipo.fundamentalMinor<10n||!ipo.tutorialCompleted||ipo.demandFactor===null)return false;
      let personal=checkpoint?.founderDividendMinor ?? 0n;let npc=checkpoint?.npcDividendMinor ?? 0n;
      for(const [index,d] of ipo.disclosures.entries()) {
        if(index===0 && checkpoint?.disclosureCount && d.periodId!==checkpoint.disclosureLastPeriodId+1)return false;
        if(!record(d)||!count(d.periodId,1)||d.atSeconds!==d.periodId*DAY||d.atSeconds<=ipo.issuedAt||d.atSeconds>state.lastCompanySeconds||(index>0&&d.periodId!==ipo.disclosures[index-1]!.periodId+1)||![0,1000].includes(d.payoutBps)||!natural(d.operatingProfitMinor))return false;
        for(const amount of [d.cashBeforeMinor,d.cashAfterMinor,d.priceBeforeDividendMinor,d.fundamentalBeforeDividendMinor,d.priceMinor,d.fundamentalMinor,d.dividendPerShareMinor,d.totalDividendMinor,d.founderDividendMinor,d.npcDividendMinor,d.operatingReserveMinor])if(!natural(amount))return false;
        const p=state.companyPeriods.find(period=>period.id===d.periodId);if(!p||p.operatingProfitMinor!==d.operatingProfitMinor||p.grossMinor!==d.grossMinor||p.operatingCostMinor!==d.operatingCostMinor)return false;
        const free=d.cashBeforeMinor>d.operatingReserveMinor?d.cashBeforeMinor-d.operatingReserveMinor:0n;
        const low=d.priceBeforeDividendMinor<d.fundamentalBeforeDividendMinor?d.priceBeforeDividendMinor:d.fundamentalBeforeDividendMinor;
        const floorBudget=ipo.totalShares*(low>10n?low-10n:0n);
        const candidate=[free,d.operatingProfitMinor*BigInt(d.payoutBps)/10000n,floorBudget].reduce((a,b)=>a<b?a:b);
        if(d.dividendPerShareMinor!==candidate/ipo.totalShares||d.totalDividendMinor!==d.dividendPerShareMinor*ipo.totalShares||d.cashAfterMinor!==d.cashBeforeMinor-d.totalDividendMinor||d.founderDividendMinor!==d.dividendPerShareMinor*1000n||d.npcDividendMinor!==d.dividendPerShareMinor*ipo.npcShares||d.priceMinor!==d.priceBeforeDividendMinor-d.dividendPerShareMinor||d.fundamentalMinor!==d.fundamentalBeforeDividendMinor-d.dividendPerShareMinor||d.priceMinor<10n||d.fundamentalMinor<10n||!ipo.dividendKeys.includes(`OWN:${d.periodId}`))return false;
        personal+=d.founderDividendMinor;npc+=d.npcDividendMinor;
      }
      if(ipo.personalCashMinor!==personal||ipo.npcDividendCashMinor!==npc||ipo.dividendKeys.length!==ipo.disclosures.length)return false;
      if(ipo.disclosures.length&&(ipo.lastDisclosureAt!==ipo.disclosures.at(-1)!.atSeconds||ipo.priceMinor!==ipo.disclosures.at(-1)!.priceMinor||ipo.fundamentalMinor!==ipo.disclosures.at(-1)!.fundamentalMinor))return false;
    }
    return true;
  } catch { return false; }
}

