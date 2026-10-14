import { ECONOMY, RESEARCH } from '../content/catalog';
import {
  DEPARTMENT_IDS,
  type CompanyCommand, type CompanyContext, type CompanyEvent, type CompanyLedgerEntry,
  type CompanyResult, type CompanyState, type CompanyView, type ContractDefinition,
  type CreateCompanyOptions, type DepartmentId, type ExactFraction, type LedgerReason,
  type PortfolioEntry, type ProductId, type ProductView,
} from './company-types';
export * from './company-types';

const MICRO = 1_000_000n;
const BPS = 10_000n;
const REVENUE_DENOMINATOR = MICRO * BPS;
const MAX_LEDGER = 2_000;
const productDefinitions = ECONOMY.products;
const staffDefinitions = ECONOMY.staff.roles;
const researchDefinitions = RESEARCH.research;
const noContext: CompanyContext = {};

class CompanyRuleError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
function requireRule(condition: boolean, code: string, message: string): asserts condition {
  if (!condition) throw new CompanyRuleError(code, message);
}
function int(value: number, min: number, max: number, label: string): void {
  requireRule(Number.isSafeInteger(value) && value >= min && value <= max, 'INVALID_INPUT', `${label} 값이 올바르지 않습니다.`);
}
function amount(value: bigint, label: string): void {
  requireRule(typeof value === 'bigint' && value >= 0n, 'INVALID_INPUT', `${label}는 0 이상 최소단위 정수여야 합니다.`);
}
function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a; let y = b < 0n ? -b : b;
  while (y !== 0n) { const r = x % y; x = y; y = r; }
  return x || 1n;
}
export function fraction(numerator: bigint, denominator: bigint = 1n): ExactFraction {
  if (denominator <= 0n) throw new Error('Fraction denominator must be positive.');
  const divisor = gcd(numerator, denominator);
  return { numerator: numerator / divisor, denominator: denominator / divisor };
}
function addFraction(a: ExactFraction, b: ExactFraction): ExactFraction {
  return fraction(a.numerator * b.denominator + b.numerator * a.denominator, a.denominator * b.denominator);
}
function multiplyFraction(a: ExactFraction, numerator: bigint, denominator: bigint = 1n): ExactFraction {
  return fraction(a.numerator * numerator, a.denominator * denominator);
}
function compareFraction(a: ExactFraction, b: ExactFraction): number {
  const delta = a.numerator * b.denominator - b.numerator * a.denominator;
  return delta < 0n ? -1 : delta > 0n ? 1 : 0;
}
function ceilDivide(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}
export function fractionToNumber(value: ExactFraction): number {
  return Number(value.numerator) / Number(value.denominator);
}
function productDefinition(id: string) {
  const found = productDefinitions.find((p) => p.id === id);
  requireRule(Boolean(found), 'PRODUCT_NOT_FOUND', '제품을 찾을 수 없습니다.');
  if (!found) throw new Error('Product definition disappeared.');
  return found;
}
function staffDefinition(id: string) {
  const found = staffDefinitions.find((s) => s.id === id);
  requireRule(Boolean(found), 'STAFF_NOT_FOUND', '직원을 찾을 수 없습니다.');
  if (!found) throw new Error('Staff definition disappeared.');
  return found;
}
function researchDefinition(id: string) {
  const found = researchDefinitions.find((r) => r.id === id);
  requireRule(Boolean(found), 'RESEARCH_NOT_FOUND', '연구를 찾을 수 없습니다.');
  if (!found) throw new Error('Research definition disappeared.');
  return found;
}
function cloneState(state: CompanyState): CompanyState {
  return {
    ...state,
    departments: { sales: { ...state.departments.sales }, development: { ...state.departments.development }, delivery: { ...state.departments.delivery } },
    staff: Object.fromEntries(Object.entries(state.staff).map(([id, s]) => [id, { ...s }])),
    products: Object.fromEntries(Object.entries(state.products).map(([id, p]) => [id, { ...p, quantityRemainder: { ...p.quantityRemainder } }])),
    portfolio: state.portfolio.map((p) => ({ ...p })),
    contracts: Object.fromEntries(Object.entries(state.contracts).map(([id, c]) => [id, { ...c }])),
    completedResearchIds: [...state.completedResearchIds],
    researchQueue: [...state.researchQueue], productQueue: [...state.productQueue],
    researchJob: state.researchJob ? { ...state.researchJob } : null,
    productJob: state.productJob ? { ...state.productJob } : null,
    upgradeReservation: state.upgradeReservation ? { ...state.upgradeReservation } : null,
    approvedGateIds: [...state.approvedGateIds],
    ledgerTotals: { ...state.ledgerTotals },
    pendingProductionLedger: state.pendingProductionLedger.map((e) => ({ ...e })),
  };
}
function flushProductionLedger(state: CompanyState): void {
  if (!state.pendingProductionLedger.length) return;
  state.ledger = [...state.ledger, ...state.pendingProductionLedger].slice(-MAX_LEDGER);
  state.pendingProductionLedger = [];
}
function ledger(state: CompanyState, reason: LedgerReason, signedMinor: bigint, entityId?: string, production = false): CompanyLedgerEntry | null {
  if (signedMinor === 0n) return null;
  state.ledgerTotals[reason] = (state.ledgerTotals[reason] ?? 0n) + signedMinor;
  if (production) {
    const minute = Math.floor(state.companySeconds / 60);
    if (state.pendingProductionLedger.length && Math.floor(state.pendingProductionLedger[0]!.atSeconds / 60) !== minute) flushProductionLedger(state);
    const existing = state.pendingProductionLedger.find((entry) => entry.reason === reason);
    if (existing) { existing.amountMinor += signedMinor; return existing; }
  } else flushProductionLedger(state);
  state.ledgerSequence += 1;
  const entry: CompanyLedgerEntry = { id: `${state.id}:ledger:${state.ledgerSequence}`, atSeconds: state.companySeconds, reason, amountMinor: signedMinor, ...(entityId ? { entityId } : {}) };
  if (production) state.pendingProductionLedger.push(entry);
  else state.ledger = [...state.ledger, entry].slice(-MAX_LEDGER);
  return entry;
}
function pay(state: CompanyState, cost: bigint, reason: LedgerReason, entityId?: string): void {
  amount(cost, '비용');
  requireRule(state.cashMinor >= cost, 'INSUFFICIENT_CASH', `회사 현금이 ${(cost - state.cashMinor).toString()} 최소단위 부족합니다.`);
  state.cashMinor -= cost;
  ledger(state, reason, -cost, entityId);
}
function receive(state: CompanyState, value: bigint, reason: LedgerReason, entityId?: string): void {
  amount(value, '입금'); state.cashMinor += value; ledger(state, reason, value, entityId);
}
function event(state: CompanyState, type: string, entityId?: string, amountMinor?: bigint): CompanyEvent {
  return { id: `${state.id}:${type}:${entityId ?? ''}:${state.companySeconds}:${state.jobSequence}:${state.ledgerSequence}`, atSeconds: state.companySeconds, type, ...(entityId ? { entityId } : {}), ...(amountMinor !== undefined ? { amountMinor } : {}) };
}
function success(state: CompanyState, events: CompanyEvent[] = [], message = '처리했습니다.'): CompanyResult {
  return { state, result: { ok: true, code: 'OK', message }, events };
}
export function getCompanyLedger(state: CompanyState): CompanyLedgerEntry[] {
  return [...state.ledger, ...state.pendingProductionLedger].slice(-MAX_LEDGER).map((e) => ({ ...e }));
}
export function createCompanyState(options: CreateCompanyOptions = {}): CompanyState {
  const branch = options.branch ?? false;
  const starting = options.startingCashMinor ?? BigInt(ECONOMY.startingState.cashMinor);
  amount(starting, '시작 현금');
  const initialCompanySeconds = options.initialCompanySeconds ?? 0;
  requireRule(Number.isSafeInteger(initialCompanySeconds) && initialCompanySeconds >= 0, 'INVALID_START_TIME', '시작 회사 시간은 0 이상의 정수 초여야 합니다.');
  const definitions: ContractDefinition[] = options.contractDefinitions?.map((d) => ({ ...d })) ?? ECONOMY.contracts.definitions.map((d) => ({ ...d, productId: d.productId as ProductId, mode: d.mode as ContractDefinition['mode'], targetQuantityMicro: BigInt(d.targetQuantityMicro), completionBonusMinor: BigInt(d.completionBonusMinor) }));
  const state: CompanyState = {
    schemaVersion: 1, id: options.id ?? (branch ? 'branch' : 'main'), branch,
    companySeconds: initialCompanySeconds, officeStage: 1, branchLevelCap: 20, cashMinor: 0n,
    lifetimeProductionGrossMinor: 0n, cumulativeOperatingCostMinor: 0n, operatingNetMinor: 0n,
    departments: { sales: { level: 1 }, development: { level: 1 }, delivery: { level: 1 } },
    coordinatorHired: options.coordinatorHired ?? false,
    allowOnboardingGrant: options.allowOnboardingGrant ?? !branch, onboardingGrantRecorded: false,
    staff: Object.fromEntries(staffDefinitions.map((s) => [s.id, { hired: false, xp: 0, operatingRemainderSeconds: 0, placement: 'bench' as const, slot: null }])),
    products: Object.fromEntries(productDefinitions.map((p) => [p.id, { status: p.id === 'P01' ? 'launched' as const : 'locked' as const, quantityMicro: 0n, quantityRemainder: fraction(0n), revenueRemainder: 0n }])),
    portfolio: [{ productId: 'P01', shareBps: 10_000 }],
    completedResearchIds: [], researchJob: null, researchQueue: [], productJob: null, productQueue: [],
    contractDefinitions: definitions,
    contracts: Object.fromEntries(definitions.map((d) => [d.id, { status: 'available' as const, creditedQuantityMicro: 0n, acceptedSequence: 0, completedAt: null, completedCount: 0 }])),
    contractAcceptSequence: 0, focusEndsAt: 0, nextFocusAllowedAt: 0, upgradeReservation: null, successfulPaidReservationUpgradeCount: 0,
    approvedGateIds: [], campaignCompleted: false, commandReceipts: {}, ledger: [], ledgerTotals: {}, pendingProductionLedger: [], ledgerSequence: 0, jobSequence: 0,
  };
  for (const definition of definitions) {
    productDefinition(definition.productId);
    requireRule(definition.targetQuantityMicro > 0n && definition.completionBonusMinor >= 0n, 'INVALID_CONTRACT_DEFINITION', '계약 정의가 올바르지 않습니다.');
  }
  receive(state, starting, branch ? 'branch_support' : 'startup_capital');
  updateProductAvailability(state);
  return state;
}
export function getDepartmentLevelCap(state: CompanyState): number {
  const officeCap = ECONOMY.stages.find((s) => s.stage === state.officeStage)?.levelCap ?? 5;
  return state.branch ? Math.min(state.branchLevelCap, officeCap) : officeCap;
}
export function getStaffSlotCounts(state: CompanyState): { active: number; mentor: number } {
  return { active: state.officeStage >= 3 ? 2 : 1, mentor: state.officeStage >= 5 ? 2 : state.officeStage >= 4 ? 1 : 0 };
}
export function getProductSlotCount(state: CompanyState): number { return state.officeStage >= 5 ? 3 : state.officeStage >= 3 ? 2 : 1; }
export function getStaffRank(xp: number): number {
  let rank = 1;
  ECONOMY.staff.rankThresholdXp.forEach((threshold, index) => { if (xp >= threshold) rank = index + 1; });
  return rank;
}
export function getStaffBonusBps(state: CompanyState, department: DepartmentId): number {
  let total = 0;
  for (const definition of staffDefinitions) {
    if (definition.department !== department) continue;
    const person = state.staff[definition.id];
    if (!person?.hired || person.placement === 'bench') continue;
    const rankBonus = ECONOMY.staff.rankCapacityBonusBps[getStaffRank(person.xp) - 1] ?? 0;
    const original = definition.baseCapacityBonusBps + rankBonus;
    total += person.placement === 'active' ? original : original / 2;
  }
  return Math.min(6_000, total);
}
export function getResearchBonusBps(state: CompanyState, department: DepartmentId): number {
  let total = 0;
  for (const definition of researchDefinitions) {
    if (!state.completedResearchIds.includes(definition.id)) continue;
    const effects: Record<string, number | boolean> = definition.effects;
    const personal = effects[department]; const all = effects['all'];
    total += Math.round(((typeof personal === 'number' ? personal : 0) + (typeof all === 'number' ? all : 0)) * 10_000);
  }
  return Math.min(3_000, total);
}
export function getActiveSynergyIds(state: CompanyState): string[] {
  return ECONOMY.staff.synergies.filter((s) => s.requiresActive.every((id) => state.staff[id]?.hired && state.staff[id]?.placement === 'active')).map((s) => s.id);
}
export function getSynergyBonusBps(state: CompanyState, department: DepartmentId): number {
  const active = getActiveSynergyIds(state);
  let total = 0;
  for (const synergy of ECONOMY.staff.synergies) {
    if (!active.includes(synergy.id)) continue;
    const bonuses: Partial<Record<DepartmentId, number>> = synergy.capacityBonusBps;
    total += bonuses[department] ?? 0;
  }
  return Math.min(2_000, total);
}
export function getQualityScore(state: CompanyState): number {
  let quality = ECONOMY.contracts.qualityScore.base;
  for (const [id, addition] of Object.entries(ECONOMY.contracts.qualityScore.researchAdditions)) if (state.completedResearchIds.includes(id)) quality += addition;
  if (state.staff['D03']?.hired && state.staff['D03']?.placement === 'active') quality += 5;
  return Math.min(95, quality);
}
export function getDepartmentCapacityMicro(state: CompanyState, department: DepartmentId, context: CompanyContext = noContext, includeFocus = true): bigint {
  if (!state.coordinatorHired) return MICRO;
  const def = ECONOMY.departments.find((d) => d.id === department);
  if (!def) throw new Error('Unknown department.');
  const level = state.departments[department].level;
  let numerator = BigInt(def.baseCapacityMicroWorkPerMinute) * 112n ** BigInt(level - 1);
  let denominator = 100n ** BigInt(level - 1);
  for (const milestone of ECONOMY.departmentUpgrade.milestones) if (level >= milestone.level) { numerator *= BigInt(milestone.numerator); denominator *= BigInt(milestone.denominator); }
  const levelCapacity = numerator / denominator;
  const staff = getStaffBonusBps(state, department); const research = getResearchBonusBps(state, department); const synergy = getSynergyBonusBps(state, department);
  const focus = includeFocus && state.companySeconds < state.focusEndsAt ? 2_000 : 0;
  const knowledge = Math.max(0, Math.min(2_000, context.knowledgeCapacityBonusBps ?? 0));
  const growth = Math.max(0, Math.min(100_000, context.economyCapacityBonusBps ?? 0));
  return levelCapacity * BigInt(10_000 + staff) * BigInt(10_000 + research) * BigInt(10_000 + synergy) * BigInt(10_000 + focus) * BigInt(10_000 + knowledge) * BigInt(10_000 + growth) / BPS ** 6n;
}
export function getUpgradeCostMinor(state: CompanyState, department: DepartmentId, currentLevel = state.departments[department].level, context: CompanyContext = noContext): bigint {
  int(currentLevel, 1, 49, '현재 레벨');
  const def = ECONOMY.departments.find((d) => d.id === department);
  requireRule(Boolean(def), 'INVALID_DEPARTMENT', '부서를 확인해 주세요.');
  if (!def) throw new Error('Department definition disappeared.');
  const nominal = ceilDivide(BigInt(def.baseUpgradeCostMinor) * 124n ** BigInt(currentLevel - 1), 100n ** BigInt(currentLevel - 1));
  const discount = Math.max(0, Math.min(1_000, context.upgradeDiscountBps ?? 0));
  return ceilDivide(nominal * BigInt(10_000 - discount), BPS);
}
export function getUpgradeQuote(state: CompanyState, department: DepartmentId, targetLevel: number, context: CompanyContext = noContext): bigint {
  requireRule(DEPARTMENT_IDS.includes(department), 'INVALID_DEPARTMENT', '부서를 확인해 주세요.');
  int(targetLevel, 1, 50, '목표 레벨');
  requireRule(targetLevel <= getDepartmentLevelCap(state), 'LEVEL_CAP_REACHED', '현재 사무실의 부서 레벨 상한을 넘습니다.');
  let total = 0n;
  for (let level = state.departments[department].level; level < targetLevel; level += 1) total += getUpgradeCostMinor(state, department, level, context);
  return total;
}
function demand(context: CompanyContext, id: ProductId): number {
  const value = context.productDemandBps?.[id] ?? 10_000;
  int(value, 5_000, 50_000, '수요'); return value;
}
export function getProductRateMicroPerMinute(state: CompanyState, productId: ProductId, shareBps: number, context: CompanyContext = noContext, includeFocus = true): ExactFraction {
  const definition = productDefinition(productId);
  let rate: ExactFraction | null = null;
  for (const department of DEPARTMENT_IDS) {
    const candidate = fraction(getDepartmentCapacityMicro(state, department, context, includeFocus) * BigInt(shareBps), BPS * BigInt(definition.work[department]));
    if (rate === null || compareFraction(candidate, rate) < 0) rate = candidate;
  }
  return rate ?? fraction(0n);
}
function grossRate(state: CompanyState, context: CompanyContext, basic: boolean): ExactFraction {
  let total = fraction(0n);
  for (const entry of state.portfolio) {
    const definition = productDefinition(entry.productId);
    const q = getProductRateMicroPerMinute(state, entry.productId, entry.shareBps, context, !basic);
    total = addFraction(total, multiplyFraction(q, BigInt(definition.priceMinor) * BigInt(basic ? context.basicProductDemandBps?.[entry.productId] ?? 10_000 : demand(context, entry.productId)), REVENUE_DENOMINATOR));
  }
  return total;
}
export function getBasicNetMinorPerMinute(state: CompanyState, context: CompanyContext = noContext): ExactFraction {
  if (!state.coordinatorHired) return fraction(0n);
  return multiplyFraction(grossRate(state, context, true), 8n, 10n);
}
export function getOperatingReserveMinor(state: CompanyState, context: CompanyContext = noContext): bigint {
  const basic = getBasicNetMinorPerMinute(state, context);
  return ceilDivide(basic.numerator * 15n, basic.denominator);
}
export function getCompanyView(state: CompanyState, context: CompanyContext = noContext): CompanyView {
  const slots = getStaffSlotCounts(state);
  const products: ProductView[] = productDefinitions.map((p) => {
    const pid = p.id as ProductId;
    const share = state.portfolio.find((e) => e.productId === pid)?.shareBps ?? 0;
    const quantities = DEPARTMENT_IDS.map((d) => fraction(getDepartmentCapacityMicro(state, d, context) * BigInt(share), BPS * BigInt(p.work[d])));
    const microRate = getProductRateMicroPerMinute(state, pid, share, context);
    return { id: pid, name: p.name, status: state.products[pid]!.status, priceMinor: BigInt(p.priceMinor), costMinor: BigInt(p.developmentFeeMinor), durationSeconds: p.developmentDurationSeconds, work: p.work, shareBps: share, quantityPerMinute: multiplyFraction(microRate, 1n, MICRO), bottleneckDepartments: share ? DEPARTMENT_IDS.filter((_, i) => compareFraction(quantities[i]!, microRate) === 0) : [], unlocked: productUnlocked(state, pid) };
  });
  const gross = grossRate(state, context, false);
  return { departments: DEPARTMENT_IDS.map((id) => ({ id, name: ECONOMY.departments.find((d) => d.id === id)!.name, level: state.departments[id].level, levelCap: getDepartmentLevelCap(state), capacityMicroWorkPerMinute: getDepartmentCapacityMicro(state, id, context), capacityWorkPerMinute: Number(getDepartmentCapacityMicro(state, id, context)) / 1_000_000, nextCostMinor: state.departments[id].level < getDepartmentLevelCap(state) ? getUpgradeCostMinor(state, id, state.departments[id].level, context) : null, staffBonusBps: getStaffBonusBps(state, id), researchBonusBps: getResearchBonusBps(state, id), synergyBonusBps: getSynergyBonusBps(state, id) })), products, qualityScore: getQualityScore(state), grossMinorPerMinute: gross, netMinorPerMinute: multiplyFraction(gross, 8n, 10n), basicNetMinorPerMinute: getBasicNetMinorPerMinute(state, context), reserveMinor: getOperatingReserveMinor(state, context), activeStaffSlots: slots.active, mentorStaffSlots: slots.mentor, productSlots: getProductSlotCount(state), focusActive: state.companySeconds < state.focusEndsAt };
}
function productUnlocked(state: CompanyState, id: string): boolean {
  const definition = productDefinition(id);
  return state.officeStage >= definition.unlockStage && definition.prerequisiteResearchIds.every((r) => state.completedResearchIds.includes(r));
}
function updateProductAvailability(state: CompanyState): void {
  for (const definition of productDefinitions) {
    const p = state.products[definition.id]!;
    if (p.status === 'locked' || p.status === 'available') p.status = productUnlocked(state, definition.id) ? 'available' : 'locked';
  }
}
function researchUnlocked(state: CompanyState, id: string): boolean {
  const definition = researchDefinition(id);
  return state.officeStage >= definition.office && definition.requires.every((r) => state.completedResearchIds.includes(r));
}
export function getStaffUnlocked(state: CompanyState, id: string): boolean {
  const definition = staffDefinitions.find(person => person.id === id);
  return definition !== undefined && state.officeStage >= definition.unlockStage;
}
export function getResearchUnlocked(state: CompanyState, id: string): boolean {
  return researchDefinitions.some(research => research.id === id) && researchUnlocked(state, id);
}
function startResearch(state: CompanyState, id: string): void {
  const definition = researchDefinition(id);
  requireRule(state.researchJob === null, 'RESEARCH_SLOT_FULL', '진행 중인 연구가 있습니다.');
  requireRule(!state.completedResearchIds.includes(id), 'ALREADY_COMPLETED', '이미 완료한 연구입니다.');
  requireRule(researchUnlocked(state, id), 'REQUIREMENT_NOT_MET', '연구의 사무실·선행 조건을 확인해 주세요.');
  const paid = BigInt(definition.cost_c) * 100n;
  pay(state, paid, 'research_start', id);
  state.jobSequence += 1;
  state.researchJob = { id: `${state.id}:research:${state.jobSequence}`, entityId: id, startedAt: state.companySeconds, dueAt: state.companySeconds + definition.seconds, paidMinor: paid };
}
function startProduct(state: CompanyState, id: ProductId): void {
  const definition = productDefinition(id);
  requireRule(state.productJob === null, 'PRODUCT_SLOT_FULL', '진행 중인 제품 개발이 있습니다.');
  requireRule(state.products[id]!.status !== 'launched' && state.products[id]!.status !== 'developing', 'ALREADY_COMPLETED', '이미 출시했거나 개발 중인 제품입니다.');
  requireRule(productUnlocked(state, id), 'REQUIREMENT_NOT_MET', '제품의 사무실·선행연구 조건을 확인해 주세요.');
  const paid = BigInt(definition.developmentFeeMinor);
  pay(state, paid, 'product_development', id);
  state.jobSequence += 1;
  state.productJob = { id: `${state.id}:product:${state.jobSequence}`, entityId: id, startedAt: state.companySeconds, dueAt: state.companySeconds + definition.developmentDurationSeconds, paidMinor: paid };
  state.products[id]!.status = 'developing';
}
function contractDefinition(state: CompanyState, id: string): ContractDefinition {
  const found = state.contractDefinitions.find((d) => d.id === id);
  requireRule(Boolean(found), 'CONTRACT_NOT_FOUND', '계약을 찾을 수 없습니다.');
  if (!found) throw new Error('Contract definition disappeared.');
  return found;
}
function contractBlockers(state: CompanyState, id: string): { code: string; message: string }[] {
  const definition = state.contractDefinitions.find(contract => contract.id === id); const saved = state.contracts[id];
  if (!definition || !saved) return [{ code: 'CONTRACT_NOT_FOUND', message: '계약을 찾을 수 없습니다.' }];
  const blockers: { code: string; message: string }[] = [];
  if (saved.status === 'active') blockers.push({ code: 'CONTRACT_ALREADY_ACTIVE', message: '진행 중인 계약입니다.' });
  if (saved.status === 'completed' && !(state.branch && definition.repeatable === true)) blockers.push({ code: 'ALREADY_COMPLETED', message: '이미 완료한 계약입니다.' });
  if (state.officeStage < definition.unlockStage) blockers.push({ code: 'REQUIREMENT_NOT_MET', message: `사무실 ${definition.unlockStage}단계가 필요합니다.` });
  if (state.products[definition.productId]?.status !== 'launched') blockers.push({ code: 'REQUIREMENT_NOT_MET', message: `${definition.productId} 제품 출시가 필요합니다.` });
  if (definition.minimumQualityScore !== null && getQualityScore(state) < definition.minimumQualityScore) blockers.push({ code: 'QUALITY_TOO_LOW', message: `현재 품질 ${getQualityScore(state)}점 / 필요 ${definition.minimumQualityScore}점입니다.` });
  if (state.contractDefinitions.some(contract => contract.mode === definition.mode && state.contracts[contract.id]?.status === 'active')) blockers.push({ code: 'CONTRACT_MODE_FULL', message: '같은 종류의 계약이 진행 중입니다.' });
  return blockers;
}
export function getContractEligibility(state: CompanyState, id: string): { canAccept: boolean; canCancel: boolean; reasons: string[]; activeModeContractId: string | null } {
  const definition = state.contractDefinitions.find(contract => contract.id === id);
  const blockers = contractBlockers(state, id);
  return {
    canAccept: blockers.length === 0,
    canCancel: state.contracts[id]?.status === 'active',
    reasons: blockers.map(blocker => blocker.message),
    activeModeContractId: definition ? state.contractDefinitions.find(contract => contract.mode === definition.mode && state.contracts[contract.id]?.status === 'active')?.id ?? null : null,
  };
}
function acceptContract(state: CompanyState, id: string): void {
  contractDefinition(state, id); const saved = state.contracts[id]!;
  const blocker = contractBlockers(state, id)[0];
  if (blocker) throw new CompanyRuleError(blocker.code, blocker.message);
  if (saved.status === 'completed') { saved.creditedQuantityMicro = 0n; saved.completedAt = null; }
  state.contractAcceptSequence += 1;
  saved.status = 'active'; saved.acceptedSequence = state.contractAcceptSequence;
}
function creditContracts(state: CompanyState, productId: ProductId, quantityMicro: bigint, quality: number): void {
  let remaining = quantityMicro;
  const candidates = state.contractDefinitions.filter((d) => d.productId === productId && state.contracts[d.id]?.status === 'active' && (d.minimumQualityScore === null || quality >= d.minimumQualityScore)).sort((a, b) => state.contracts[a.id]!.acceptedSequence - state.contracts[b.id]!.acceptedSequence);
  for (const definition of candidates) {
    if (remaining === 0n) break;
    const current = state.contracts[definition.id]!;
    const needed = definition.targetQuantityMicro - current.creditedQuantityMicro;
    const used = remaining < needed ? remaining : needed;
    current.creditedQuantityMicro += used; remaining -= used;
  }
}
/** Phase 1: prior [t,t+1) production/XP/contracts, then move the clock to t+1. */
export function settleCompanySecond(state: CompanyState, context: CompanyContext = noContext, targetSeconds = state.companySeconds + 1): CompanyResult {
  if (targetSeconds <= state.companySeconds) return success(state, [], '이미 정산된 회사시간입니다.');
  requireRule(targetSeconds === state.companySeconds + 1, 'TIME_BOUNDARY_INVALID', '회사 정산은 다음1초 경계를 사용합니다.');
  const next = cloneState(state); const quality = getQualityScore(state);
  let gross = 0n;
  for (const entry of state.portfolio) {
    const definition = productDefinition(entry.productId);
    const rate = getProductRateMicroPerMinute(state, entry.productId, entry.shareBps, context);
    const saved = next.products[entry.productId]!;
    const produced = addFraction(saved.quantityRemainder, multiplyFraction(rate, 1n, 60n));
    const q = produced.numerator / produced.denominator;
    saved.quantityRemainder = fraction(produced.numerator % produced.denominator, produced.denominator);
    saved.quantityMicro += q;
    const rawMoney = saved.revenueRemainder + q * BigInt(definition.priceMinor) * BigInt(demand(context, entry.productId));
    gross += rawMoney / REVENUE_DENOMINATOR;
    saved.revenueRemainder = rawMoney % REVENUE_DENOMINATOR;
    creditContracts(next, entry.productId, q, quality);
  }
  next.lifetimeProductionGrossMinor += gross;
  const cumulativeCost = next.lifetimeProductionGrossMinor * 2_000n / BPS;
  const cost = cumulativeCost - next.cumulativeOperatingCostMinor;
  next.cumulativeOperatingCostMinor = cumulativeCost;
  next.operatingNetMinor += gross - cost;
  next.cashMinor += gross - cost;
  ledger(next, 'production_sale', gross, undefined, true);
  ledger(next, 'operating_cost', -cost, undefined, true);
  const events: CompanyEvent[] = [];
  if (state.coordinatorHired) for (const [id, person] of Object.entries(next.staff)) {
    if (!person.hired || person.placement === 'bench') continue;
    const previousRank = getStaffRank(person.xp);
    person.operatingRemainderSeconds += 1;
    if (person.operatingRemainderSeconds >= 60) { person.xp += Math.floor(person.operatingRemainderSeconds / 60); person.operatingRemainderSeconds %= 60; }
    if (getStaffRank(person.xp) > previousRank) events.push({ ...event(next, 'staff_rank_up', id), atSeconds: targetSeconds });
  }
  next.companySeconds = targetSeconds;
  return success(next, events);
}
/** Phases 2/3: job completion, expiry, then contract completion bonuses. */
export function resolveCompanyCompletions(state: CompanyState): CompanyResult {
  const researchDue = state.researchJob && state.researchJob.dueAt <= state.companySeconds;
  const productDue = state.productJob && state.productJob.dueAt <= state.companySeconds;
  const focusDue = state.focusEndsAt > 0 && state.focusEndsAt <= state.companySeconds;
  const completed = state.contractDefinitions.filter((d) => state.contracts[d.id]?.status === 'active' && state.contracts[d.id]!.creditedQuantityMicro >= d.targetQuantityMicro);
  if (!researchDue && !productDue && !focusDue && !completed.length) return success(state);
  const next = cloneState(state); const events: CompanyEvent[] = [];
  if (researchDue && next.researchJob) {
    const id = next.researchJob.entityId;
    if (!next.completedResearchIds.includes(id)) next.completedResearchIds.push(id);
    next.researchJob = null; events.push(event(next, 'research_completed', id));
  }
  if (productDue && next.productJob) { const id = next.productJob.entityId; next.products[id]!.status = 'launched'; next.productJob = null; events.push(event(next, 'product_launched', id)); }
  if (focusDue) { next.focusEndsAt = 0; events.push(event(next, 'focus_expired')); }
  completed.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const definition of completed) {
    const saved = next.contracts[definition.id]!;
    saved.creditedQuantityMicro = definition.targetQuantityMicro; saved.status = 'completed'; saved.completedAt = next.companySeconds; saved.completedCount += 1;
    receive(next, definition.completionBonusMinor, 'contract_completion_bonus', definition.id);
    events.push(event(next, 'contract_completed', definition.id, definition.completionBonusMinor));
  }
  updateProductAvailability(next);
  return success(next, events);
}
function stableSerialize(value: unknown): string {
  if (typeof value === 'bigint') return `{"$bigint":"${value.toString()}"}`;
  if (Array.isArray(value)) return '[' + value.map(stableSerialize).join(',') + ']';
  if (value !== null && typeof value === 'object') return '{' + Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => JSON.stringify(k) + ':' + stableSerialize(v)).join(',') + '}';
  return JSON.stringify(value) ?? 'null';
}
function validatePlacements(state: CompanyState): void {
  const slots = getStaffSlotCounts(state); const used = new Set<string>();
  for (const [id, saved] of Object.entries(state.staff)) {
    if (saved.placement === 'bench') { requireRule(saved.slot === null, 'INVALID_SLOT', '미배치 직원은 슬롯을 사용하지 않습니다.'); continue; }
    const def = staffDefinition(id);
    requireRule(saved.hired, 'STAFF_NOT_HIRED', '채용되지 않은 직원입니다.');
    requireRule(saved.placement === 'active' || saved.placement === 'mentor', 'INVALID_PLACEMENT', '직원 배치 종류를 확인해 주세요.');
    requireRule(saved.slot !== null, 'INVALID_SLOT', '배치 슬롯을 확인해 주세요.');
    int(saved.slot, 0, (saved.placement === 'active' ? slots.active : slots.mentor) - 1, '슬롯');
    const key = `${def.department}:${saved.placement}:${saved.slot}`;
    requireRule(!used.has(key), 'DUPLICATE_SLOT', '한 슬롯에 두 직원을 배치할 수 없습니다.'); used.add(key);
  }
}
function validatePortfolio(state: CompanyState, entries: PortfolioEntry[]): void {
  requireRule(entries.length >= 1 && entries.length <= getProductSlotCount(state), 'PRODUCT_SLOT_FULL', '현재 판매 슬롯을 확인해 주세요.');
  const seen = new Set<string>(); let total = 0;
  for (const entry of entries) {
    productDefinition(entry.productId);
    requireRule(!seen.has(entry.productId), 'DUPLICATE_PRODUCT', '같은 제품을 중복 배분할 수 없습니다.'); seen.add(entry.productId);
    requireRule(state.products[entry.productId]?.status === 'launched', 'PRODUCT_NOT_LAUNCHED', '출시된 제품만 판매할 수 있습니다.');
    int(entry.shareBps, 1, 10_000, '판매 배분'); total += entry.shareBps;
  }
  requireRule(total === 10_000, 'INVALID_PORTFOLIO_TOTAL', '판매 배분 합계가100%여야 합니다.');
}
function approveGate(state: CompanyState, gateId: string, context: CompanyContext): void {
  const gate = ECONOMY.gates.find((g) => g.id === gateId);
  requireRule(Boolean(gate), 'GATE_NOT_FOUND', '사무실 게이트를 확인해 주세요.');
  if (!gate) throw new Error('Gate definition disappeared.');
  requireRule(!state.branch || gate.id === 'GATE02' || gate.id === 'GATE03', 'BRANCH_GATE_NOT_SUPPORTED', '지사는 세 번째 사무실까지만 확장합니다.');
  if (state.approvedGateIds.includes(gateId)) return;
  const sourceStage = gate.nextStage === null ? 6 : gate.nextStage - 1;
  requireRule(state.officeStage === sourceStage, 'REQUIREMENT_NOT_MET', '다음 사무실만 승인할 수 있습니다.');
  const firstQuest = (sourceStage - 1) * 5 + 1;
  const completed = context.completedQuestIds ?? [];
  if (!state.branch) requireRule(Array.from({ length: 4 }, (_, i) => `Q${String(firstQuest + i).padStart(2, '0')}`).every((q) => completed.includes(q)), 'QUESTS_INCOMPLETE', '현재 Act 앞 네 과제를 먼저 완료해 주세요.');
  requireRule(state.lifetimeProductionGrossMinor >= BigInt(gate.lifetimeProductionGrossMinor), 'PRODUCTION_GROSS_TOO_LOW', '누적 본업 생산매출이 부족합니다.');
  requireRule(DEPARTMENT_IDS.every((d) => state.departments[d].level >= gate.minimumEveryDepartmentLevel), 'DEPARTMENT_LEVEL_TOO_LOW', '세 부서의 최소 레벨이 부족합니다.');
  if (gate.nextStage === null) {
    requireRule(state.products['P12']?.status === 'launched' && state.contracts['K08']?.status === 'completed', 'FLAGSHIP_NOT_COMPLETE', 'P12 출시와 K08완료가 필요합니다.');
    requireRule(state.completedResearchIds.includes('RE12') && Object.values(state.products).filter((p) => p.status === 'launched').length >= 8 && Object.values(state.staff).filter((s) => s.hired).length >= 8, 'CAMPAIGN_CONTENT_INCOMPLETE', '대표제품·연구·팀의 본편 준비가 부족합니다.');
    state.campaignCompleted = true;
  } else { pay(state, BigInt(gate.officeFeeMinor), 'office_expand', gateId); state.officeStage = gate.nextStage; }
  state.approvedGateIds.push(gateId); updateProductAvailability(state);
}
function executeCommand(state: CompanyState, command: CompanyCommand, context: CompanyContext): CompanyEvent[] {
  const events: CompanyEvent[] = [];
  switch (command.type) {
    case 'claim_onboarding_grant':
      requireRule(state.allowOnboardingGrant && !state.branch, 'GRANT_NOT_AVAILABLE', '이 운영판에는 도입 지원금이 없습니다.');
      if (!state.onboardingGrantRecorded) { receive(state, BigInt(ECONOMY.startingState.onboardingGrantMinor), 'tutorial_grant', 'Q01'); state.onboardingGrantRecorded = true; events.push(event(state, 'tutorial_grant_recorded', 'Q01', BigInt(ECONOMY.startingState.onboardingGrantMinor))); }
      break;
    case 'hire_coordinator':
      if (!state.coordinatorHired) { pay(state, BigInt(ECONOMY.startingState.automationCoordinator.costMinor), 'coordinator_hire', 'B00'); state.coordinatorHired = true; events.push(event(state, 'coordinator_hired', 'B00')); }
      break;
    case 'hire_staff': {
      const definition = staffDefinition(command.staffId); const saved = state.staff[command.staffId]!;
      requireRule(state.officeStage >= definition.unlockStage, 'REQUIREMENT_NOT_MET', '직원의 사무실 조건이 부족합니다.');
      if (!saved.hired) { pay(state, BigInt(definition.hireCostMinor), 'staff_hire', command.staffId); saved.hired = true; events.push(event(state, 'staff_hired', command.staffId)); }
      break;
    }
    case 'set_staff_placements': {
      const seen = new Set<string>();
      for (const placement of command.placements) {
        staffDefinition(placement.staffId);
        requireRule(!seen.has(placement.staffId), 'DUPLICATE_STAFF', '같은 직원을 두 번 배치할 수 없습니다.'); seen.add(placement.staffId);
        const saved = state.staff[placement.staffId]!;
        requireRule(saved.hired, 'STAFF_NOT_HIRED', '채용되지 않은 직원입니다.');
        saved.placement = placement.placement; saved.slot = placement.slot;
      }
      validatePlacements(state); events.push(event(state, 'staff_placements_changed')); break;
    }
    case 'upgrade_department': {
      const cost = getUpgradeQuote(state, command.department, command.targetLevel, context);
      if (command.expectedCostMinor !== undefined) requireRule(command.expectedCostMinor === cost, 'STALE_QUOTE', '견적이 바뀌었습니다. 새 비용을 확인해 주세요.');
      if (command.targetLevel > state.departments[command.department].level) { pay(state, cost, 'department_upgrade', command.department); state.departments[command.department].level = command.targetLevel; events.push(event(state, 'department_upgraded', command.department, cost)); }
      break;
    }
    case 'set_portfolio': validatePortfolio(state, command.portfolio); state.portfolio = command.portfolio.map((p) => ({ ...p })); events.push(event(state, 'portfolio_changed')); break;
    case 'start_product':
      if (state.products[command.productId]?.status === 'launched') break;
      requireRule(!state.productQueue.includes(command.productId), 'DUPLICATE_JOB', '대기열에 등록된 제품입니다.'); startProduct(state, command.productId); events.push(event(state, 'product_started', command.productId)); break;
    case 'queue_product': {
      productDefinition(command.productId);
      requireRule(state.products[command.productId]!.status !== 'launched' && state.productJob?.entityId !== command.productId && !state.productQueue.includes(command.productId), 'DUPLICATE_JOB', '이미 출시·개발·예약된 제품입니다.');
      requireRule(productUnlocked(state, command.productId), 'REQUIREMENT_NOT_MET', '제품의 해금 조건이 부족합니다.');
      requireRule(state.productQueue.length < 2, 'PRODUCT_QUEUE_FULL', '제품 대기열은2건입니다.'); state.productQueue.push(command.productId); state.products[command.productId]!.status = 'queued'; break;
    }
    case 'cancel_queued_product': requireRule(state.productQueue.includes(command.productId), 'JOB_NOT_FOUND', '예약된 제품이 아닙니다.'); state.productQueue = state.productQueue.filter((id) => id !== command.productId); state.products[command.productId]!.status = 'available'; break;
    case 'start_research':
      if (state.completedResearchIds.includes(command.researchId)) break;
      requireRule(!state.researchQueue.includes(command.researchId), 'DUPLICATE_JOB', '대기열에 등록된 연구입니다.'); startResearch(state, command.researchId); events.push(event(state, 'research_started', command.researchId)); break;
    case 'queue_research': {
      const definition = researchDefinition(command.researchId);
      requireRule(!state.completedResearchIds.includes(command.researchId) && state.researchJob?.entityId !== command.researchId && !state.researchQueue.includes(command.researchId), 'DUPLICATE_JOB', '이미 완료·진행·예약된 연구입니다.');
      requireRule(state.officeStage >= definition.office, 'REQUIREMENT_NOT_MET', '연구의 사무실 단계가 부족합니다.');
      requireRule(definition.requires.every((id) => state.completedResearchIds.includes(id) || state.researchJob?.entityId === id || state.researchQueue.includes(id)), 'REQUIREMENT_NOT_MET', '앞선 선행 연구 계획이 필요합니다.');
      requireRule(state.researchQueue.length < 3, 'RESEARCH_QUEUE_FULL', '연구 대기열은3건입니다.'); state.researchQueue.push(command.researchId); break;
    }
    case 'cancel_research': {
      requireRule(Boolean(state.researchJob), 'JOB_NOT_FOUND', '진행 중인 연구가 없습니다.');
      const job = state.researchJob!;
      requireRule(job.dueAt > state.companySeconds, 'ALREADY_COMPLETED', '완료된 연구는 환불하지 않습니다.');
      receive(state, job.paidMinor, 'research_refund', job.entityId); state.researchJob = null; events.push(event(state, 'research_canceled', job.entityId, job.paidMinor)); break;
    }
    case 'cancel_queued_research': requireRule(state.researchQueue.includes(command.researchId), 'JOB_NOT_FOUND', '예약된 연구가 아닙니다.'); state.researchQueue = state.researchQueue.filter((id) => id !== command.researchId); break;
    case 'accept_contract': acceptContract(state, command.contractId); events.push(event(state, 'contract_accepted', command.contractId)); break;
    case 'cancel_contract': requireRule(state.contracts[command.contractId]?.status === 'active', 'CONTRACT_NOT_ACTIVE', '진행 중인 계약이 아닙니다.'); state.contracts[command.contractId]!.status = 'canceled'; events.push(event(state, 'contract_canceled', command.contractId)); break;
    case 'replace_contract': {
      requireRule(state.contracts[command.oldContractId]?.status === 'active', 'CONTRACT_NOT_ACTIVE', '교체할 진행 계약이 없습니다.');
      requireRule(command.oldContractId !== command.newContractId, 'INVALID_INPUT', '같은 계약으로 교체하지 않습니다.');
      state.contracts[command.oldContractId]!.status = 'canceled'; acceptContract(state, command.newContractId); events.push(event(state, 'contract_replaced', command.newContractId)); break;
    }
    case 'set_upgrade_reservation': {
      requireRule(state.completedResearchIds.includes('RE01'), 'REQUIREMENT_NOT_MET', 'RE01완료가 필요합니다.');
      requireRule(DEPARTMENT_IDS.includes(command.department), 'INVALID_DEPARTMENT', '부서를 확인해 주세요.'); int(command.targetLevel, 1, state.branch ? 20 : 50, '목표 레벨'); amount(command.budgetMinor, '지출 한도'); amount(command.userCashFloorMinor, '현금 하한');
      const prior = state.upgradeReservation;
      state.upgradeReservation = { id: prior?.id ?? command.id, department: command.department, targetLevel: command.targetLevel, budgetMinor: command.budgetMinor, spentMinor: prior?.spentMinor ?? 0n, userCashFloorMinor: command.userCashFloorMinor, active: command.active, status: command.active ? 'running' : 'paused', lastEvaluatedAt: prior?.lastEvaluatedAt ?? -1 }; break;
    }
    case 'pause_upgrade_reservation': if (state.upgradeReservation) { state.upgradeReservation.active = false; state.upgradeReservation.status = 'paused'; } break;
    case 'activate_focus':
      requireRule(state.coordinatorHired, 'REQUIREMENT_NOT_MET', 'B00채용 이후 집중을 사용할 수 있습니다.'); requireRule(state.companySeconds >= state.nextFocusAllowedAt && state.companySeconds >= state.focusEndsAt, 'FOCUS_COOLDOWN', '집중 재사용 시간이 남아 있습니다.'); state.focusEndsAt = state.companySeconds + 45; state.nextFocusAllowedAt = state.companySeconds + 300; events.push(event(state, 'focus_started')); break;
    case 'approve_gate': approveGate(state, command.gateId, context); events.push(event(state, 'gate_approved', command.gateId)); break;
    default: throw new CompanyRuleError('INVALID_COMMAND', '지원하지 않는 회사 명령입니다.');
  }
  return events;
}
/** Phase 5: invoke only after prior production, completions and the market boundary. */
export function applyCompanyCommand(state: CompanyState, command: CompanyCommand, context: CompanyContext = noContext): CompanyResult {
  requireRule(typeof command.id === 'string' && command.id.length > 0 && command.id.length <= 200, 'INVALID_COMMAND_ID', '명령 ID를 확인해 주세요.');
  const signature = stableSerialize(command); const receipt = state.commandReceipts[command.id];
  if (receipt) return { state, result: receipt.signature === signature ? { ok: receipt.ok, code: receipt.code, message: receipt.message } : { ok: false, code: 'COMMAND_ID_CONFLICT', message: '같은 명령ID의 내용이 다릅니다.' }, events: [] };
  let next = cloneState(state); let result: CompanyResult;
  try { const events = executeCommand(next, command, context); result = success(next, events); }
  catch (error: unknown) {
    if (!(error instanceof CompanyRuleError)) throw error;
    next = cloneState(state); result = { state: next, result: { ok: false, code: error.code, message: error.message }, events: [] };
  }
  next.commandReceipts = { ...state.commandReceipts, [command.id]: { signature, ...result.result } };
  return result;
}
/** Phase 6: research FIFO, product FIFO, then one upgrade at a 30-second boundary. */
export function runCompanyAutomation(state: CompanyState, context: CompanyContext = noContext): CompanyResult {
  const researchId = !state.researchJob ? state.researchQueue[0] : undefined;
  const productId = !state.productJob ? state.productQueue[0] : undefined;
  const evaluateUpgrade = state.upgradeReservation?.active && state.companySeconds % 30 === 0 && state.upgradeReservation.lastEvaluatedAt !== state.companySeconds;
  if (!researchId && !productId && !evaluateUpgrade) return success(state);
  const next = cloneState(state); const events: CompanyEvent[] = [];
  if (researchId) {
    const definition = researchDefinition(researchId);
    if (researchUnlocked(next, researchId) && next.cashMinor >= BigInt(definition.cost_c) * 100n) { next.researchQueue.shift(); startResearch(next, researchId); events.push(event(next, 'research_started', researchId)); }
  }
  if (productId) {
    const definition = productDefinition(productId);
    if (productUnlocked(next, productId) && next.cashMinor >= BigInt(definition.developmentFeeMinor)) { next.productQueue.shift(); startProduct(next, productId); events.push(event(next, 'product_started', productId)); }
  }
  if (evaluateUpgrade && next.upgradeReservation) {
    const plan = next.upgradeReservation; plan.lastEvaluatedAt = next.companySeconds;
    const level = next.departments[plan.department].level;
    if (level >= plan.targetLevel) { plan.status = 'completed'; plan.active = false; events.push(event(next, 'upgrade_reservation_completed', plan.department)); }
    else if (level >= getDepartmentLevelCap(next)) plan.status = 'waiting_office';
    else {
      const cost = getUpgradeCostMinor(next, plan.department, level, context);
      const reserve = context.operatingReserveMinor ?? getOperatingReserveMinor(next, context);
      const floor = plan.userCashFloorMinor > reserve ? plan.userCashFloorMinor : reserve;
      if (plan.spentMinor + cost > plan.budgetMinor) plan.status = 'budget_blocked';
      else if (next.cashMinor < cost || next.cashMinor - cost < floor) plan.status = 'waiting_cash';
      else { pay(next, cost, 'department_upgrade', plan.department); next.departments[plan.department].level += 1; next.successfulPaidReservationUpgradeCount += 1; plan.spentMinor += cost; plan.status = next.departments[plan.department].level >= plan.targetLevel ? 'completed' : 'running'; if (plan.status === 'completed') plan.active = false; events.push(event(next, 'department_upgraded', plan.department, cost)); }
    }
  }
  return success(next, events);
}
/** Convenience for segments without external market or user-command boundaries. */
export function advanceCompany(state: CompanyState, seconds: number, context: CompanyContext = noContext): CompanyResult {
  int(seconds, 0, 86_400, '정산 구간 초');
  let current = state; const events: CompanyEvent[] = [];
  for (let i = 0; i < seconds; i += 1) {
    const settled = settleCompanySecond(current, context); const resolved = resolveCompanyCompletions(settled.state); const automated = runCompanyAutomation(resolved.state, context);
    current = automated.state; events.push(...settled.events, ...resolved.events, ...automated.events);
  }
  return success(current, events);
}
/** External wallet/branch effects call this once with an idempotency reference. */
export function creditCompanyCash(state: CompanyState, valueMinor: bigint, reason: LedgerReason, referenceId: string): CompanyState {
  amount(valueMinor, '입금'); const key = `external-credit:${reason}:${referenceId}`;
  const signature = stableSerialize({ valueMinor, reason, referenceId }); const previous = state.commandReceipts[key];
  if (previous) { requireRule(previous.signature === signature, 'COMMAND_ID_CONFLICT', '입금 참조ID의 금액이 다릅니다.'); return state; }
  const next = cloneState(state); receive(next, valueMinor, reason, referenceId);
  next.commandReceipts = { ...state.commandReceipts, [key]: { signature, ok: true, code: 'OK', message: '입금을 반영했습니다.' } };
  return next;
}
export function debitCompanyCash(state: CompanyState, valueMinor: bigint, reason: LedgerReason, referenceId: string): CompanyState {
  amount(valueMinor, '출금'); const key = `external-debit:${reason}:${referenceId}`;
  const signature = stableSerialize({ valueMinor, reason, referenceId }); const previous = state.commandReceipts[key];
  if (previous) { requireRule(previous.signature === signature, 'COMMAND_ID_CONFLICT', '출금 참조ID의 금액이 다릅니다.'); return state; }
  requireRule(state.cashMinor >= valueMinor, 'INSUFFICIENT_CASH', '회사현금이 부족합니다.');
  const next = cloneState(state); pay(next, valueMinor, reason, referenceId);
  next.commandReceipts = { ...state.commandReceipts, [key]: { signature, ok: true, code: 'OK', message: '출금을 반영했습니다.' } };
  return next;
}

const LEDGER_REASONS: readonly LedgerReason[] = ['startup_capital', 'branch_support', 'tutorial_grant', 'production_sale', 'operating_cost', 'coordinator_hire', 'staff_hire', 'department_upgrade', 'research_start', 'research_refund', 'product_development', 'office_expand', 'contract_completion_bonus', 'investment_transfer', 'investment_withdrawal', 'branch_settlement', 'ipo_proceeds', 'company_dividend', 'growth_project'];
function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function safeInteger(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max; }
function bigintAtLeast(value: unknown, min = 0n): value is bigint { return typeof value === 'bigint' && value >= min; }
function strings(value: unknown): value is string[] { return Array.isArray(value) && value.every((v: unknown) => typeof v === 'string'); }
function unique(values: readonly string[]): boolean { return new Set(values).size === values.length; }
function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean { return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key)); }
function saved(condition: boolean, message: string): asserts condition { requireRule(condition, 'COMPANY_STATE_INVALID', message); }

/** Strict import boundary. It never replaces invalid or future data with a new game. */
export function assertCompanyState(value: unknown): asserts value is CompanyState {
  saved(record(value), '회사 저장은 객체여야 합니다.');
  saved(value['schemaVersion'] === 1, '지원하지 않는 회사 저장 버전입니다.');
  saved(typeof value['id'] === 'string' && value['id'].length > 0 && value['id'].length <= 200, '회사 ID가 올바르지 않습니다.');
  saved(typeof value['branch'] === 'boolean', '회사·지사 구분이 없습니다.');
  saved(safeInteger(value['companySeconds']), '회사시간이 올바르지 않습니다.');
  saved(safeInteger(value['officeStage'], 1, 6) && value['branchLevelCap'] === 20, '사무실 단계·지사 상한이 올바르지 않습니다.');
  for (const key of ['cashMinor', 'lifetimeProductionGrossMinor', 'cumulativeOperatingCostMinor', 'operatingNetMinor']) saved(bigintAtLeast(value[key]), `${key}는 음수가 아닌 bigint여야 합니다.`);
  for (const key of ['coordinatorHired', 'allowOnboardingGrant', 'onboardingGrantRecorded', 'campaignCompleted']) saved(typeof value[key] === 'boolean', `${key} 사실이 올바르지 않습니다.`);
  for (const key of ['focusEndsAt', 'nextFocusAllowedAt', 'contractAcceptSequence', 'ledgerSequence', 'jobSequence', 'successfulPaidReservationUpgradeCount']) saved(safeInteger(value[key]), `${key} 정수 상태가 올바르지 않습니다.`);
  const cap = value['branch'] ? Math.min(20, ECONOMY.stages.find((stage) => stage.stage === value['officeStage'])!.levelCap) : ECONOMY.stages.find((stage) => stage.stage === value['officeStage'])!.levelCap;
  saved(record(value['departments']) && exactKeys(value['departments'], DEPARTMENT_IDS), '세 부서 정의가 올바르지 않습니다.');
  for (const id of DEPARTMENT_IDS) {
    const dep = value['departments'][id]; saved(record(dep) && exactKeys(dep, ['level']) && safeInteger(dep['level'], 1, cap), `${id} 레벨이 상한을 넘습니다.`);
  }
  saved(record(value['staff']) && exactKeys(value['staff'], staffDefinitions.map((s) => s.id)), '고유 직원12명의 저장이 필요합니다.');
  for (const def of staffDefinitions) {
    const person = value['staff'][def.id];
    saved(record(person) && exactKeys(person, ['hired', 'xp', 'operatingRemainderSeconds', 'placement', 'slot']), `${def.id} 직원 상태 구조가 올바르지 않습니다.`);
    saved(typeof person['hired'] === 'boolean' && safeInteger(person['xp']) && safeInteger(person['operatingRemainderSeconds'], 0, 59), `${def.id} 경험치·운영시간이 올바르지 않습니다.`);
    saved(person['placement'] === 'active' || person['placement'] === 'mentor' || person['placement'] === 'bench', `${def.id} 배치 상태가 올바르지 않습니다.`);
    saved(person['slot'] === null || safeInteger(person['slot'], 0, 1), `${def.id} 슬롯 값이 올바르지 않습니다.`);
    saved(person['hired'] || (person['xp'] === 0 && person['operatingRemainderSeconds'] === 0 && person['placement'] === 'bench' && person['slot'] === null), '미채용 직원의 경험치·배치가 존재합니다.');
  }
  saved(record(value['products']) && exactKeys(value['products'], productDefinitions.map((p) => p.id)), '고유 제품12개의 저장이 필요합니다.');
  for (const def of productDefinitions) {
    const p = value['products'][def.id];
    saved(record(p) && exactKeys(p, ['status', 'quantityMicro', 'quantityRemainder', 'revenueRemainder']), `${def.id} 제품 구조가 올바르지 않습니다.`);
    saved(typeof p['status'] === 'string' && ['locked', 'available', 'queued', 'developing', 'launched'].includes(p['status']), `${def.id} 제품 상태가 올바르지 않습니다.`);
    saved(bigintAtLeast(p['quantityMicro']) && bigintAtLeast(p['revenueRemainder']) && p['revenueRemainder'] < REVENUE_DENOMINATOR, `${def.id} 판매수량·매출 잔여가 올바르지 않습니다.`);
    const rem = p['quantityRemainder']; saved(record(rem) && exactKeys(rem, ['numerator', 'denominator']) && bigintAtLeast(rem['numerator']) && bigintAtLeast(rem['denominator'], 1n) && rem['numerator'] < rem['denominator'], `${def.id} 분수 잔여가 올바르지 않습니다.`);
    saved(p['status'] === 'launched' || (p['quantityMicro'] === 0n && p['revenueRemainder'] === 0n && rem['numerator'] === 0n), '미출시 제품의 과거 판매가 존재합니다.');
  }
  saved(Array.isArray(value['portfolio']), '제품 배분이 배열이 아닙니다.');
  for (const p of value['portfolio']) saved(record(p) && exactKeys(p, ['productId', 'shareBps']) && typeof p['productId'] === 'string' && safeInteger(p['shareBps'], 1, 10_000), '제품 배분의 항목이 올바르지 않습니다.');
  saved(strings(value['completedResearchIds']) && unique(value['completedResearchIds']) && value['completedResearchIds'].every((id) => researchDefinitions.some((r) => r.id === id)), '완료 연구ID가 올바르지 않습니다.');
  saved(strings(value['researchQueue']) && unique(value['researchQueue']) && value['researchQueue'].length <= 3 && value['researchQueue'].every((id) => researchDefinitions.some((r) => r.id === id)), '연구 대기열이 올바르지 않습니다.');
  saved(strings(value['productQueue']) && unique(value['productQueue']) && value['productQueue'].length <= 2 && value['productQueue'].every((id) => productDefinitions.some((p) => p.id === id)), '제품 대기열이 올바르지 않습니다.');
  for (const key of ['researchJob', 'productJob']) {
    const job = value[key];
    saved(job === null || (record(job) && exactKeys(job, ['id', 'entityId', 'startedAt', 'dueAt', 'paidMinor'])), `${key} 작업 구조가 올바르지 않습니다.`);
    if (job === null) continue;
    saved(record(job) && typeof job['id'] === 'string' && job['id'].length > 0 && typeof job['entityId'] === 'string' && safeInteger(job['startedAt']) && safeInteger(job['dueAt']) && bigintAtLeast(job['paidMinor']), `${key} 작업 상태가 올바르지 않습니다.`);
    saved(job['startedAt'] <= value['companySeconds'] && job['dueAt'] > value['companySeconds'], `${key} 완료·시작 시각이 올바르지 않습니다.`);
    if (key === 'researchJob') { const definition = researchDefinition(job['entityId']); saved(job['paidMinor'] === BigInt(definition.cost_c) * 100n && job['dueAt'] - job['startedAt'] === definition.seconds, '연구 작업의 비용·시간이 원본과 다릅니다.'); }
    else { const definition = productDefinition(job['entityId']); saved(job['paidMinor'] === BigInt(definition.developmentFeeMinor) && job['dueAt'] - job['startedAt'] === definition.developmentDurationSeconds, '제품 개발의 비용·시간이 원본과 다릅니다.'); }
  }
  saved(Array.isArray(value['contractDefinitions']) && value['contractDefinitions'].length > 0, '계약 정의가 없습니다.');
  const definitionIds: string[] = [];
  for (const d of value['contractDefinitions']) {
    saved(record(d) && typeof d['id'] === 'string' && typeof d['productId'] === 'string' && ['short', 'long', 'quality'].includes(String(d['mode'])) && safeInteger(d['unlockStage'], 1, 6) && bigintAtLeast(d['targetQuantityMicro'], 1n) && bigintAtLeast(d['completionBonusMinor']) && (d['minimumQualityScore'] === null || safeInteger(d['minimumQualityScore'], 0, 95)) && (d['repeatable'] === undefined || typeof d['repeatable'] === 'boolean'), '계약 정의 구조가 올바르지 않습니다.');
    saved(productDefinitions.some((p) => p.id === d['productId']), '계약의 제품ID가 없습니다.'); definitionIds.push(d['id']);
    if (!value['branch']) {
      const original = ECONOMY.contracts.definitions.find((original) => original.id === d['id']);
      saved(Boolean(original), '본편 계약 외의 정의입니다.');
      if (!original) throw new Error('Contract check disappeared.');
      saved(d['productId'] === original.productId && d['mode'] === original.mode && d['unlockStage'] === original.unlockStage && d['targetQuantityMicro'] === BigInt(original.targetQuantityMicro) && d['completionBonusMinor'] === BigInt(original.completionBonusMinor) && d['minimumQualityScore'] === original.minimumQualityScore && d['repeatable'] !== true, '본편 계약 수치가 원본과 다릅니다.');
    }
  }
  saved(unique(definitionIds), '계약ID가 중복됩니다.');
  if (!value['branch']) saved(definitionIds.length === 12 && ECONOMY.contracts.definitions.every((d) => definitionIds.includes(d.id)), '본편 계약12개가 필요합니다.');
  saved(record(value['contracts']) && exactKeys(value['contracts'], definitionIds), '계약 저장ID와 정의가 다릅니다.');
  for (const id of definitionIds) {
    const c = value['contracts'][id];
    saved(record(c) && exactKeys(c, ['status', 'creditedQuantityMicro', 'acceptedSequence', 'completedAt', 'completedCount']) && typeof c['status'] === 'string' && ['available', 'active', 'canceled', 'completed'].includes(c['status']) && bigintAtLeast(c['creditedQuantityMicro']) && safeInteger(c['acceptedSequence']) && safeInteger(c['completedCount']) && (c['completedAt'] === null || safeInteger(c['completedAt'])), `${id} 계약 상태가 올바르지 않습니다.`);
  }
  saved(strings(value['approvedGateIds']) && unique(value['approvedGateIds']) && value['approvedGateIds'].every((id) => ECONOMY.gates.some((g) => g.id === id)), '승인 게이트ID가 올바르지 않습니다.');
  saved(record(value['commandReceipts']), '명령 결과 기록이 올바르지 않습니다.');
  for (const [id, receipt] of Object.entries(value['commandReceipts'])) saved(id.length > 0 && record(receipt) && exactKeys(receipt, ['signature', 'ok', 'code', 'message']) && typeof receipt['signature'] === 'string' && typeof receipt['ok'] === 'boolean' && typeof receipt['code'] === 'string' && typeof receipt['message'] === 'string', '명령 결과 영구 기록이 올바르지 않습니다.');
  saved(Array.isArray(value['ledger']) && value['ledger'].length <= MAX_LEDGER && Array.isArray(value['pendingProductionLedger']) && value['pendingProductionLedger'].length <= 2 && record(value['ledgerTotals']), '원장 배열·누계가 올바르지 않습니다.');
  for (const entry of [...value['ledger'], ...value['pendingProductionLedger']]) saved(record(entry) && typeof entry['id'] === 'string' && safeInteger(entry['atSeconds']) && entry['atSeconds'] <= value['companySeconds'] && typeof entry['amountMinor'] === 'bigint' && LEDGER_REASONS.includes(entry['reason'] as LedgerReason) && (entry['entityId'] === undefined || typeof entry['entityId'] === 'string'), '원장 항목이 올바르지 않습니다.');
  for (const [reason, total] of Object.entries(value['ledgerTotals'])) saved(LEDGER_REASONS.includes(reason as LedgerReason) && typeof total === 'bigint', '원장 누계가 올바르지 않습니다.');
  const plan = value['upgradeReservation'];
  saved(plan === null || (record(plan) && typeof plan['id'] === 'string' && DEPARTMENT_IDS.includes(plan['department'] as DepartmentId) && safeInteger(plan['targetLevel'], 1, 50) && bigintAtLeast(plan['budgetMinor']) && bigintAtLeast(plan['spentMinor']) && bigintAtLeast(plan['userCashFloorMinor']) && typeof plan['active'] === 'boolean' && ['running', 'waiting_cash', 'waiting_office', 'budget_blocked', 'completed', 'paused'].includes(String(plan['status'])) && safeInteger(plan['lastEvaluatedAt'], -1)), '자동 강화 규칙이 올바르지 않습니다.');
  // The assertion below follows the complete shape check above; remaining checks
  // validate relationships using the public typed domain functions.
  const state = value as unknown as CompanyState;
  validatePlacements(state); validatePortfolio(state, state.portfolio);
  saved(state.products['P01']?.status === 'launched', '기본 P01출시가 없습니다.');
  saved(state.cumulativeOperatingCostMinor === state.lifetimeProductionGrossMinor / 5n && state.operatingNetMinor === state.lifetimeProductionGrossMinor - state.cumulativeOperatingCostMinor, '생산 매출·비용·순수익 누계가 다릅니다.');
  saved((state.ledgerTotals.production_sale ?? 0n) === state.lifetimeProductionGrossMinor && (state.ledgerTotals.operating_cost ?? 0n) === -state.cumulativeOperatingCostMinor, '생산 원장 누계가 다릅니다.');
  saved(Object.values(state.ledgerTotals).reduce<bigint>((sum, total) => sum + (total ?? 0n), 0n) === state.cashMinor, '회사현금과 원장 누계가 다릅니다.');
  saved(!state.onboardingGrantRecorded || (state.allowOnboardingGrant && !state.branch), '도입 지원금의 운영판이 다릅니다.');
  saved((state.ledgerTotals.tutorial_grant ?? 0n) === (state.onboardingGrantRecorded ? 4_000n : 0n), '도입 지원금의 지급 기록이 다릅니다.');
  saved(state.focusEndsAt === 0 || (state.coordinatorHired && state.focusEndsAt > state.companySeconds && state.nextFocusAllowedAt >= state.focusEndsAt), '집중 종료·재사용 시각이 다릅니다.');
  if (state.nextFocusAllowedAt > 0) {
    const startedAt = state.nextFocusAllowedAt - 300;
    saved(startedAt >= 0 && startedAt <= state.companySeconds && (state.focusEndsAt === 0 || state.focusEndsAt === startedAt + 45), '집중의45초 지속·300초 재사용 계약이 다릅니다.');
  } else saved(state.focusEndsAt === 0, '집중 재사용 시각이 없습니다.');
  saved(unique([...state.ledger, ...state.pendingProductionLedger].map((entry) => entry.id)), '최근 원장ID가 중복됩니다.');
  saved(state.completedResearchIds.every((id) => researchDefinition(id).requires.every((pre) => state.completedResearchIds.includes(pre)) && state.officeStage >= researchDefinition(id).office), '완료 연구의 선행·사무실 사실이 없습니다.');
  saved(!state.researchJob || (researchUnlocked(state, state.researchJob.entityId) && !state.completedResearchIds.includes(state.researchJob.entityId) && !state.researchQueue.includes(state.researchJob.entityId)), '활성 연구와 완료/대기 연구가 중복됩니다.');
  saved(state.researchQueue.every((id) => !state.completedResearchIds.includes(id)), '완료 연구가 대기열에 있습니다.');
  saved(state.researchQueue.every((id) => state.officeStage >= researchDefinition(id).office), '미해금 사무실의 연구가 대기열에 있습니다.');
  saved(!state.productJob || (productUnlocked(state, state.productJob.entityId) && state.products[state.productJob.entityId]?.status === 'developing' && !state.productQueue.includes(state.productJob.entityId as ProductId)), '활성 제품 개발과 저장 상태가 다릅니다.');
  saved(state.productQueue.every((id) => productUnlocked(state, id) && state.products[id]?.status === 'queued'), '제품 대기열의 해금·상태가 다릅니다.');
  for (const def of productDefinitions) {
    const p = state.products[def.id]!;
    saved(p.status !== 'launched' || productUnlocked(state, def.id), '출시 제품의 사무실·선행 연구가 없습니다.');
    saved(p.status !== 'queued' || state.productQueue.includes(def.id as ProductId), '예약 제품의 대기열 항목이 없습니다.');
    saved(p.status !== 'developing' || state.productJob?.entityId === def.id, '개발 제품의 활성 작업이 없습니다.');
    if (p.status === 'locked' || p.status === 'available') saved((p.status === 'available') === productUnlocked(state, def.id), '제품의 해금 표시와 사무실·연구 상태가 다릅니다.');
  }
  for (const def of staffDefinitions) {
    const person = state.staff[def.id]!;
    saved(!person.hired || state.officeStage >= def.unlockStage, '미해금 직원이 채용돼 있습니다.');
    saved(person.xp * 60 + person.operatingRemainderSeconds <= state.companySeconds, '직원 경험치가 회사 운영시간을 넘습니다.');
  }
  const activeModes = new Set<string>(); let bonusTotal = 0n;
  for (const def of state.contractDefinitions) {
    const c = state.contracts[def.id]!;
    saved(c.creditedQuantityMicro <= def.targetQuantityMicro && c.acceptedSequence <= state.contractAcceptSequence && (c.completedAt === null || c.completedAt <= state.companySeconds), '계약 수량·수락순번·완료시간이 잘못됐습니다.');
    saved(state.branch || c.completedCount <= 1, '본편 계약 완료가 반복되었습니다.');
    if (!state.branch && c.status !== 'completed') saved(c.completedCount === 0 && c.completedAt === null, '완료한 본편 계약이 활성·취소 상태로 되돌아갔습니다.');
    if (c.status === 'completed') saved(c.creditedQuantityMicro === def.targetQuantityMicro && c.completedAt !== null && c.completedCount >= 1, '완료 계약의 완료수량·지급표식이 없습니다.');
    if (c.status === 'active') { saved(!activeModes.has(def.mode), '한 모드에 여러 계약이 활성입니다.'); activeModes.add(def.mode); saved(c.acceptedSequence > 0 && state.officeStage >= def.unlockStage && state.products[def.productId]?.status === 'launched', '계약 수락의 해금·순번이 없습니다.'); }
    bonusTotal += BigInt(c.completedCount) * def.completionBonusMinor;
  }
  for (const def of productDefinitions) {
    const credited = state.contractDefinitions.filter((d) => d.productId === def.id).reduce((sum, d) => sum + state.contracts[d.id]!.creditedQuantityMicro, 0n);
    saved(credited <= state.products[def.id]!.quantityMicro, '동일 제품 수량이 계약에 중복·과다 배정됐습니다.');
  }
  // A branch can change its contract condition; meta validates the historical
  // per-condition bonus ledger rather than multiplying all old counts by today's bonus.
  if (!state.branch) saved((state.ledgerTotals.contract_completion_bonus ?? 0n) === bonusTotal, '계약 완료금 누계가 다릅니다.');
  if (state.branch) {
    const expected = Array.from({ length: state.officeStage - 1 }, (_, index) => `GATE${String(index + 2).padStart(2, '0')}`);
    saved(state.officeStage <= 3 && state.approvedGateIds.length === expected.length && expected.every((id) => state.approvedGateIds.includes(id)) && !state.campaignCompleted && !state.onboardingGrantRecorded, '지사의 세 사무실·도입금 경계가 잘못됐습니다.');
    if (state.officeStage > 1) { const gate = ECONOMY.gates.find((g) => g.nextStage === state.officeStage)!; saved(state.lifetimeProductionGrossMinor >= BigInt(gate.lifetimeProductionGrossMinor) && DEPARTMENT_IDS.every((d) => state.departments[d].level >= gate.minimumEveryDepartmentLevel), '지사 이전의 과거 성과가 없습니다.'); }
  }
  else {
    const expected = Array.from({ length: state.officeStage - 1 }, (_, index) => `GATE${String(index + 2).padStart(2, '0')}`);
    if (state.campaignCompleted) expected.push('GATE07');
    saved(state.approvedGateIds.length === expected.length && expected.every((id) => state.approvedGateIds.includes(id)), '사무실 단계와 승인 게이트가 다릅니다.');
    if (state.officeStage > 1) { const gate = ECONOMY.gates.find((g) => g.nextStage === state.officeStage)!; saved(state.lifetimeProductionGrossMinor >= BigInt(gate.lifetimeProductionGrossMinor) && DEPARTMENT_IDS.every((d) => state.departments[d].level >= gate.minimumEveryDepartmentLevel), '사무실 이전의 과거 성과가 없습니다.'); }
    if (state.campaignCompleted) saved(state.products['P12']?.status === 'launched' && state.contracts['K08']?.status === 'completed' && state.completedResearchIds.includes('RE12') && state.lifetimeProductionGrossMinor >= 500_000_000_000n && DEPARTMENT_IDS.every((id) => state.departments[id].level >= 40) && Object.values(state.products).filter((p) => p.status === 'launched').length >= 8 && Object.values(state.staff).filter((person) => person.hired).length >= 8, '본편완료의 대표작·팀·성과가 없습니다.');
  }
  saved(!state.upgradeReservation || state.completedResearchIds.includes('RE01'), '연구 없는 자동 강화 규칙입니다.');
  saved(state.successfulPaidReservationUpgradeCount <= DEPARTMENT_IDS.reduce((sum, id) => sum + state.departments[id].level - 1, 0) && (state.successfulPaidReservationUpgradeCount === 0 || state.completedResearchIds.includes('RE01')), '실제 자동 강화 횟수에 연구·증가 레벨 증거가 없습니다.');
  if (state.upgradeReservation) saved(state.upgradeReservation.lastEvaluatedAt <= state.companySeconds && (state.upgradeReservation.lastEvaluatedAt === -1 || state.upgradeReservation.lastEvaluatedAt % 30 === 0) && (!state.branch || state.upgradeReservation.targetLevel <= 20), '자동 강화 평가시각·목표 상한이 다릅니다.');
}
export function validateCompanyState(value: unknown): value is CompanyState {
  try { assertCompanyState(value); return true; }
  catch (error: unknown) { if (error instanceof CompanyRuleError) return false; throw error; }
}
