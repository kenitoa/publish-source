import { ECONOMY, GOAL_BY_ID, GOAL_CATALOG, RESEARCH } from '../content/catalog';
import { ENDING_STORIES, MAIN_STORIES, RIVAL_STORIES, STAFF_STORIES } from '../content/story';
import { validateCompanyState, DEPARTMENT_IDS, getActiveSynergyIds, getCompanyView, getUpgradeCostMinor } from './company';
import type { CompanyState } from './company-types';
import { EVENT_IDS, validateEventState } from './event';
import { companyContext, gameObservations, storyUnlocked, type GameState, type LegacyGameState } from './game';
import { CUSTOMER_SEGMENTS, GROWTH_PROJECTS } from '../content/economy-v11';
import { MARKET_SYMBOLS, validateMarketState } from './market';
import { validateMetaState } from './meta';
import { companyObservations, conditionMet, type EndingId, type ProgressState } from './progress';
import { validateHistoryCheckpoint } from './history-checkpoint';
import type { EconomyExtension } from './economy-extension';

/** A rejected backup is kept by the infrastructure layer, never reset here. */
export class SaveValidationError extends Error {
  readonly code = 'INVALID_SAVE';
  constructor(message: string) { super(message); this.name = 'SaveValidationError'; }
}

const MAX_ITEMS = 100_000;
const ENDINGS: readonly EndingId[] = ['E01', 'E02', 'E03'];
const GOAL_IDS = GOAL_CATALOG.map(goal => goal.id);
const PRODUCT_IDS = ECONOMY.products.map(product => product.id);
const STAFF_IDS = ECONOMY.staff.roles.map(person => person.id);
const RESEARCH_IDS = RESEARCH.research.map(research => research.id);
const SCENE_IDS = [...MAIN_STORIES, ...RIVAL_STORIES, ...STAFF_STORIES, ...ENDING_STORIES].map(scene => scene.id);
const DECORATION_SLOTS = ['sign', 'shelf', 'wall', 'plant', 'corner', 'desk'];
const BASE_REWARDS = ['기본 책상', '작은 화분'];
const BOOLEAN_FACTS = [
  'businessReportCalculationExpanded', 'offlineRulesExplanationConfirmed', 'bottleneckComparisonReviewed',
  'qualityEligibilityExplanationReviewed', 'staffPlacementConfirmed', 'portfolioConfirmed', 'everSavedTarget',
  'everPinnedResearchOrDepartmentTarget', 'resumeReportSettlementSucceeded', 'learning.practiceAccountOpened',
  'learning.samePriceRoundTripFeeExampleAcknowledged', 'learning.reserveAndInitialBudgetExampleAcknowledged',
  'learning.limitReservationCancelExpiryExampleAcknowledged', 'learning.dividendExDividendExampleAcknowledged',
  'learning.campaignRecollectionAcknowledged', 'learning.branchAssetBoundaryAcknowledged',
  'learning.knowledgeStatementAcknowledged', 'learning.postIpoDisclosureAcknowledged',
];
const BOOLEAN_SESSION_FACTS = [
  'plan.targetDefined', 'plan.nextActionConfirmed', 'plan.saved', 'plan.comparisonBasisSaved',
  'plan.jobCandidateSaved', 'plan.startOrBlockedPlanRecorded', 'plan.reportAcknowledged',
  'plan.remainingGoalReviewed', 'plan.nextPlanSaved', 'plan.beforeSnapshotSaved', 'plan.afterSnapshotSaved',
  'plan.normalSaveConfirmed', 'plan.validBackupExported',
];

function need(condition: unknown, message: string): asserts condition {
  if (!condition) throw new SaveValidationError(message);
}
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function integer(value: unknown, minimum = 0, maximum = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}
function hasControlCharacters(value: string): boolean {
  return Array.from(value).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
}
function text(value: unknown, maximum = 500): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maximum && !hasControlCharacters(value);
}
function keys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  return Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));
}
function natural(value: unknown): value is bigint { return typeof value === 'bigint' && value >= 0n; }
function names(value: unknown, known?: readonly string[], maximum = MAX_ITEMS): value is string[] {
  return Array.isArray(value) && value.length <= maximum && value.every(item => text(item, 500) && (!known || known.includes(item)))
    && new Set(value).size === value.length;
}
function isGoalTarget(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const department = /^department:(sales|development|delivery):(\d{1,2})$/.exec(value);
  return GOAL_BY_ID.has(value) || Boolean(department && integer(Number(department[2]), 1, 50));
}
function validCompanyName(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim() || hasControlCharacters(value)) return false;
  const count = Array.from(new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(value)).length;
  return count >= 1 && count <= 20;
}

/** Limit both traversal and representation before any typed domain evaluator. */
function assertBoundedTree(value: unknown): void {
  let visited = 0;
  const ancestors = new Set<object>();
  function visit(node: unknown, depth: number): void {
    // Match the codec's reload budget: a snapshot accepted for persistence must
    // never exceed the node count that deserializeExact can read back.
    need(++visited <= 200_000 && depth <= 64, '저장 구조가 허용 크기·깊이를 넘습니다.');
    if (node === null || typeof node === 'boolean') return;
    if (typeof node === 'string') { need(node.length <= 100_000, '저장 문자열이 너무 깁니다.'); return; }
    if (typeof node === 'bigint') { need(node > -(10n ** 60n) && node < 10n ** 60n, '정수 저장값이 허용 크기를 넘습니다.'); return; }
    if (typeof node === 'number') { need(Number.isFinite(node), '유한하지 않은 숫자가 저장돼 있습니다.'); return; }
    need(Array.isArray(node) || object(node), '지원하지 않는 값·객체가 저장돼 있습니다.');
    need(!ancestors.has(node), '순환하는 저장 구조는 가져올 수 없습니다.');
    ancestors.add(node);
    const entries = Object.entries(node);
    need(entries.length <= MAX_ITEMS, '저장 배열·맵이 너무 큽니다.');
    if (Array.isArray(node)) need(entries.length === node.length, '빈 구멍이 있는 저장 배열입니다.');
    for (const [key, item] of entries) {
      need(key !== '__proto__' && key !== 'prototype' && key !== 'constructor' && key.length <= 500, '허용하지 않는 저장 키입니다.');
      visit(item, depth + 1);
    }
    ancestors.delete(node);
  }
  visit(value, 0);
}

function assertFacts(value: unknown, session: boolean, company: CompanyState): void {
  need(object(value), '목표 확인 기록은 객체여야 합니다.');
  const booleanKeys = session ? BOOLEAN_SESSION_FACTS : BOOLEAN_FACTS;
  const others = session ? ['plan.distinctProductComparisons', 'plan.comparisonConclusion']
    : ['learning.budgetChoiceDisposition', 'learning.investmentReportAcknowledgementRoute', 'publicStockReportReadIds', 'readReportIds', 'acknowledgedResumeReportWallGapMs', 'successfulPaidDepartmentReservationUpgradeCount'];
  need(Object.keys(value).length <= booleanKeys.length + others.length, '목표 확인 기록이 너무 많습니다.');
  for (const [key, item] of Object.entries(value)) {
    need(booleanKeys.includes(key) || others.includes(key), `지원하지 않는 목표 확인 항목입니다: ${key}`);
    if (booleanKeys.includes(key)) need(typeof item === 'boolean', `${key} 확인은 참·거짓이어야 합니다.`);
    else if (key === 'learning.budgetChoiceDisposition') need(item === 'approved' || item === 'declined', '투자 예산 선택 기록이 잘못됐습니다.');
    else if (key === 'learning.investmentReportAcknowledgementRoute') need(item === 'actual_report' || item === 'worked_example', '투자 보고 확인 경로가 잘못됐습니다.');
    else if (key === 'publicStockReportReadIds') need(names(item, MARKET_SYMBOLS, 6), '읽은 공시 ID가 잘못됐습니다.');
    else if (key === 'readReportIds') need(names(item, undefined, 100), '읽은 보고서 ID가 중복되거나 잘못됐습니다.');
    else if (key === 'plan.comparisonConclusion') need(item === 'better' || item === 'same' || item === 'worse', '개인 계획 비교 결론이 잘못됐습니다.');
    else if (key === 'plan.distinctProductComparisons') need(integer(item, 0, 12), '개인 계획 제품 비교 수가 잘못됐습니다.');
    else if (key === 'successfulPaidDepartmentReservationUpgradeCount') need(item === company.successfulPaidReservationUpgradeCount, '예약 실제 결제 횟수와 회사 원본이 다릅니다.');
    else need(integer(item), '복귀 보고의 실제 경과시간이 정수 밀리초가 아닙니다.');
  }
}

function assertProgressShape(value: unknown, company: CompanyState, legacy = false): asserts value is ProgressState {
  need(object(value) && keys(value, [
    'companyName', 'companyNameConfirmed', 'goals', 'facts', 'scenes', 'strategyPreference', 'endingStyleChoice',
    'completionSnapshot', 'viewedEndingIds', 'activeEndingTheme', 'ownedRewards', 'claimIds', 'decorations',
    'pinnedGoalId', 'planId', 'planHistory', 'sessionFacts', 'sessionBaselineNet', 'notifications', 'settings',
  ]), '목표 저장의 필수 항목이 빠졌거나 지원하지 않는 항목이 있습니다.');
  need(validCompanyName(value['companyName']) && typeof value['companyNameConfirmed'] === 'boolean', '회사 이름·확인 상태가 잘못됐습니다.');
  need(object(value['goals']) && keys(value['goals'], GOAL_IDS), '147개 정본 목표의 저장 ID가 일치하지 않습니다.');
  for (const [id, record] of Object.entries(value['goals'])) {
    need(object(record) && keys(record, ['completedAt', 'claimed']) && typeof record['claimed'] === 'boolean'
      && (record['completedAt'] === null || integer(record['completedAt'], 0, company.companySeconds)), `${id} 목표 완료 시각·청구 상태가 잘못됐습니다.`);
    need(!record['claimed'] || record['completedAt'] !== null, `${id} 미완료 목표의 보상이 청구돼 있습니다.`);
  }
  assertFacts(value['facts'], false, company); assertFacts(value['sessionFacts'], true, company);
  need(object(value['scenes']) && Object.keys(value['scenes']).length <= SCENE_IDS.length, '이야기 기록이 잘못됐습니다.');
  for (const [id, disposition] of Object.entries(value['scenes'])) need(SCENE_IDS.includes(id) && (disposition === 'read' || disposition === 'skipped'), '알 수 없는 이야기·확인 상태입니다.');
  need(value['strategyPreference'] === null || ['speed', 'quality', 'together'].includes(String(value['strategyPreference'])), '운영 선호가 잘못됐습니다.');
  need(value['endingStyleChoice'] === null || ENDINGS.includes(value['endingStyleChoice'] as EndingId), '첫 결말 선택이 잘못됐습니다.');
  need(names(value['viewedEndingIds'], ENDINGS, 3) && (value['activeEndingTheme'] === null || ENDINGS.includes(value['activeEndingTheme'] as EndingId)), '결말 기록관·테마 상태가 잘못됐습니다.');
  need(names(value['ownedRewards'], undefined, 500) && names(value['claimIds']), '보상 소유권·청구 ID가 중복되거나 잘못됐습니다.');
  need(object(value['decorations']) && keys(value['decorations'], DECORATION_SLOTS), '장식 여섯 자리의 구조가 잘못됐습니다.');
  for (const item of Object.values(value['decorations'])) need(item === null || (typeof item === 'string' && value['ownedRewards'].includes(item)), '소유하지 않은 장식이 배치돼 있습니다.');
  need(value['pinnedGoalId'] === null || isGoalTarget(value['pinnedGoalId']), '고정 목표 ID가 잘못됐습니다.');
  need(integer(value['planId']) && Array.isArray(value['planHistory']) && value['planHistory'].length <= 30, '개인 계획 ID·최근 30개 이력이 잘못됐습니다.');
  let priorId = 0; let priorSeconds = 0;
  for (const plan of value['planHistory']) {
    need(object(plan) && keys(plan, ['id', 'goalId', 'atSeconds', 'completedSessionGoalIds']) && integer(plan['id'], 1, value['planId'])
      && plan['id'] > priorId && (priorId === 0 || plan['id'] === priorId + 1) && isGoalTarget(plan['goalId'])
      && integer(plan['atSeconds'], priorSeconds, company.companySeconds) && names(plan['completedSessionGoalIds'], GOAL_IDS.filter(id => id.startsWith('OV-')), 6), '개인 계획 이력의 순서·목표·시간이 잘못됐습니다.');
    priorId = plan['id']; priorSeconds = plan['atSeconds'];
  }
  need(value['planHistory'].length === Math.min(value['planId'], 30), '개인 계획 보존 수가 맞지 않습니다.');
  if (value['planId'] > 0) {
    const last = value['planHistory'].at(-1);
    need(object(last) && last['id'] === value['planId'] && last['goalId'] === value['pinnedGoalId'], '현재 고정 목표와 최신 개인 계획이 다릅니다.');
  } else need(object(value['sessionFacts']) && Object.keys(value['sessionFacts']).length === 0 && value['sessionBaselineNet'] === null, '계획 저장 전의 세션 기록입니다.');
  need(value['sessionBaselineNet'] === null || (typeof value['sessionBaselineNet'] === 'number' && Number.isFinite(value['sessionBaselineNet']) && value['sessionBaselineNet'] >= 0), '운영 비교 기준이 잘못됐습니다.');
  need(Array.isArray(value['notifications']) && value['notifications'].length <= 100, '알림 보존 수가 잘못됐습니다.');
  for (const notification of value['notifications']) need(object(notification) && keys(notification, ['id', 'title', 'atSeconds', 'read'])
    && typeof notification['id'] === 'string' && ((notification['id'].startsWith('goal:') && GOAL_BY_ID.has(notification['id'].slice(5)))||(!legacy&&notification['id'].startsWith('growth:')&&GROWTH_PROJECTS.map(project=>`growth:${project.id}`).includes(notification['id'])))
    && text(notification['title'], 500) && integer(notification['atSeconds'], 0, company.companySeconds) && typeof notification['read'] === 'boolean', '알림의 목표·시간·읽음 상태가 잘못됐습니다.');
  need(object(value['settings']) && keys(value['settings'], ['reducedMotion', 'largeText', 'highContrast', 'soundMuted', 'volume', 'hideMarketBadge', ...(legacy ? [] : ['musicVolume','effectsVolume','storyAutoAdvance','quickMenuIds'])]), '사용자 설정 필수 항목이 없습니다.');
  for (const key of ['reducedMotion', 'largeText', 'highContrast', 'soundMuted', 'hideMarketBadge']) need(typeof value['settings'][key] === 'boolean', '사용자 설정은 참·거짓이어야 합니다.');
  const volume = value['settings']['volume']; need(typeof volume === 'number' && Number.isFinite(volume) && volume >= 0 && volume <= 1, '음량은 0~1 범위여야 합니다.');
  if(!legacy){for(const key of ['musicVolume','effectsVolume']){const number=value['settings'][key];need(typeof number==='number'&&Number.isFinite(number)&&number>=0&&number<=1,'독립 음량은 0~1 범위여야 합니다.');}need(typeof value['settings']['storyAutoAdvance']==='boolean'&&names(value['settings']['quickMenuIds'],['home','departments','staff','products','research','contracts','market','goals','events','group','archive','decor','settings'],2),'이야기·빠른 메뉴 설정이 잘못됐습니다.');}
}

function parseSignature(signature: string): Record<string, unknown> | null {
  let parsed: unknown;
  try { parsed = JSON.parse(signature); } catch { return null; }
  return object(parsed) ? parsed : null;
}

function assertEconomicCrossChecks(state: GameState): void {
  const { company, market, meta } = state;
  const archived=state.extension?.history.checkpoint;
  const totals = company.ledgerTotals;
  need(!company.branch && company.id === `${state.lineageId}:main` && company.allowOnboardingGrant, '본사 ID·계보·도입금 운영판이 다릅니다.');
  need(totals.startup_capital === 20_000n && (totals.branch_support ?? 0n) === 0n, '본사 초기 현금 200C의 원장이 다릅니다.');
  need((totals.investment_transfer ?? 0n) === -market.realAccount.totalDepositsMinor
    && (totals.investment_withdrawal ?? 0n) === market.realAccount.totalWithdrawalsMinor, '회사·실투자 계좌의 입출금 원장이 다릅니다.');
  need((totals.branch_settlement ?? 0n) === (archived?.meta.branchTransferredMinor??0n)+meta.branchHistory.reduce((sum, run) => sum + run.transferredMinor, 0n), '지사 정산금과 본사 원장이 다릅니다.');
  need((totals.ipo_proceeds ?? 0n) === meta.ipo.netProceedsMinor
    && (totals.company_dividend ?? 0n) === -((archived?.meta.totalDividendMinor??0n)+meta.ipo.disclosures.reduce((sum, disclosure) => sum + disclosure.totalDividendMinor, 0n)), '자사 발행·기업 배당 원장이 다릅니다.');
  need(meta.companyPeriods.length+(archived?.meta.periodCount??0) === Math.floor(company.companySeconds / 86_400)
    && meta.companyPeriods.every((period, index) => period.id === index + 1+(archived?.meta.periodCount??0)), '회사 24시간 공시 이력이 누락·중복됐습니다.');
  need(meta.periodOpeningOperatingNetMinor === (archived?.meta.profitMinor??0n)+meta.companyPeriods.reduce((sum, period) => sum + period.operatingProfitMinor, 0n)
    && meta.periodOpeningOperatingNetMinor <= company.operatingNetMinor, '회사 24시간 공시 수익과 운영 누계가 다릅니다.');
  need(meta.periodOpeningProductionGrossMinor === (archived?.meta.grossMinor??0n)+meta.companyPeriods.reduce((sum, period) => sum + period.grossMinor, 0n)
    && meta.periodOpeningProductionGrossMinor <= company.lifetimeProductionGrossMinor
    && meta.periodOpeningOperatingCostMinor === (archived?.meta.costMinor??0n)+meta.companyPeriods.reduce((sum, period) => sum + period.operatingCostMinor, 0n)
    && meta.periodOpeningOperatingCostMinor <= company.cumulativeOperatingCostMinor, '회사 24시간 공시의 실제 매출·운영비 앵커가 다릅니다.');
  for (const account of [market.realAccount, market.practiceAccount]) for (const entry of account.ledger)
    need(entry.atSeconds <= company.companySeconds && entry.tick === Math.floor(entry.atSeconds / 900), '투자 거래의 회사 시각·시장 틱이 다릅니다.');
  if (market.realAccount.totalDepositsMinor > 0n) need(company.officeStage >= 2 && company.lifetimeProductionGrossMinor >= 150_000n, '실투자 계좌 승인에 필요한 본업 성과가 없습니다.');
  const companies = [company, ...(meta.branch ? [meta.branch.company] : [])];
  for (const item of companies) {
    const ledger = item.ledgerTotals;
    // This GameState version uses canonical constant product prices and 100%
    // company demand. Market news affects public issuers, never these sales.
    let exactGross = 0n;
    for (const definition of ECONOMY.products) {
      const product = item.products[definition.id]!;
      const weightedQuantity = !item.branch && state.schemaVersion === 2 ? state.extension.weightedQuantityBps[definition.id]! : product.quantityMicro * 10_000n;
      const minorNumerator = weightedQuantity * BigInt(definition.priceMinor);
      exactGross += minorNumerator / 10_000_000_000n;
      need(product.revenueRemainder === minorNumerator % 10_000_000_000n, '제품 실제 누적 수량과 판매금 잔여가 다릅니다.');
    }
    need(item.lifetimeProductionGrossMinor === exactGross, '제품 실제 누적 수량과 회사 생산 매출이 다릅니다.');
    need((ledger.coordinator_hire ?? 0n) === (item.coordinatorHired ? -12_000n : 0n), 'B00 채용 사실과 실제 채용비가 다릅니다.');
    need((ledger.staff_hire ?? 0n) === -ECONOMY.staff.roles.reduce((sum, person) => sum + (item.staff[person.id]?.hired ? BigInt(person.hireCostMinor) : 0n), 0n), '직원 채용 사실과 실제 채용비가 다릅니다.');
    const productSpend = ECONOMY.products.reduce((sum, product) => sum + (item.products[product.id]?.status === 'launched' && product.id !== 'P01' ? BigInt(product.developmentFeeMinor) : 0n), 0n) + (item.productJob?.paidMinor ?? 0n);
    need((ledger.product_development ?? 0n) === -productSpend, '완료·활성 제품의 개발비 원장이 다릅니다.');
    const researchSpend = RESEARCH.research.reduce((sum, research) => sum + (item.completedResearchIds.includes(research.id) ? BigInt(research.cost_c) * 100n : 0n), 0n) + (item.researchJob?.paidMinor ?? 0n);
    need((ledger.research_start ?? 0n) <= 0n && (ledger.research_refund ?? 0n) >= 0n
      && (ledger.research_start ?? 0n) + (ledger.research_refund ?? 0n) === -researchSpend, '연구 실제 결제·전액 환급 원장이 다릅니다.');
    need((ledger.office_expand ?? 0n) === -ECONOMY.gates.reduce((sum, gate) => sum + (item.approvedGateIds.includes(gate.id) ? BigInt(gate.officeFeeMinor) : 0n), 0n), '사무실 승인 단계와 실제 이전비가 다릅니다.');
    let minimumUpgrade = 0n; let maximumUpgrade = 0n;
    for (const department of DEPARTMENT_IDS) for (let level = 1; level < item.departments[department].level; level++) {
      minimumUpgrade += getUpgradeCostMinor(item, department, level, { upgradeDiscountBps: 1000 });
      maximumUpgrade += getUpgradeCostMinor(item, department, level, { upgradeDiscountBps: 0 });
    }
    const spent = -(ledger.department_upgrade ?? 0n);
    need(spent >= minimumUpgrade && spent <= maximumUpgrade, '부서 레벨과 허용 할인 범위의 실제 강화비가 다릅니다.');
    const age = item.branch && meta.branch ? company.companySeconds - meta.branch.startedAt : company.companySeconds;
    const researchSeconds = RESEARCH.research.reduce((sum, research) => sum + (item.completedResearchIds.includes(research.id) ? research.seconds : 0), 0);
    const productSeconds = ECONOMY.products.reduce((sum, product) => sum + (item.products[product.id]?.status === 'launched' ? product.developmentDurationSeconds : 0), 0);
    need(researchSeconds <= age && productSeconds <= age, '동시 1개 작업의 최소 개발·연구 시간이 부족합니다.');
    for (const person of Object.values(item.staff)) need(person.xp * 60 + person.operatingRemainderSeconds <= age, '직원 경험치가 본사·지사의 실제 운영시간을 넘습니다.');
  }
  need((meta.ipo.status !== 'LISTED' && meta.branchHistory.length === 0 && !(archived?.meta.branchCount) && !meta.branch) || company.campaignCompleted, '본편 완주 전의 지사·자사 상장입니다.');
}

function assertSnapshot(state: GameState): void {
  const { company, progress } = state;
  const snapshot = progress.completionSnapshot;
  if (!company.campaignCompleted) {
    need(snapshot === null && progress.viewedEndingIds.length === 0 && progress.activeEndingTheme === null, '완주 전의 결말 최초 기록·테마입니다.'); return;
  }
  need(object(snapshot) && keys(snapshot, ['companyName', 'atSeconds', 'endingId', 'productIds', 'staffIds', 'researchIds', 'grossMinor']), '첫 완주의 스냅샷이 없습니다.');
  need(validCompanyName(snapshot.companyName) && integer(snapshot.atSeconds, 0, company.companySeconds)
    && ENDINGS.includes(snapshot.endingId) && snapshot.endingId === progress.endingStyleChoice, '첫 완주의 회사 이름·시간·선택이 잘못됐습니다.');
  need(names(snapshot.productIds, PRODUCT_IDS, 12) && snapshot.productIds.length >= 8 && snapshot.productIds.includes('P12')
    && snapshot.productIds.every(id => company.products[id]?.status === 'launched'), '첫 완주의 대표 제품·제품 8종 기록이 다릅니다.');
  need(names(snapshot.staffIds, STAFF_IDS, 12) && snapshot.staffIds.length >= 8 && snapshot.staffIds.every(id => company.staff[id]?.hired), '첫 완주의 직원 8명 기록이 다릅니다.');
  need(names(snapshot.researchIds, RESEARCH_IDS, 12) && snapshot.researchIds.includes('RE12')
    && snapshot.researchIds.every(id => company.completedResearchIds.includes(id)), '첫 완주의 RE12 연구 기록이 다릅니다.');
  for (const id of snapshot.researchIds) need(RESEARCH.research.find(research => research.id === id)!.requires.every(required => snapshot.researchIds.includes(required)), '첫 완주 스냅샷의 연구 선행 10개가 누락됐습니다.');
  need(natural(snapshot.grossMinor) && snapshot.grossMinor >= 500_000_000_000n && snapshot.grossMinor <= company.lifetimeProductionGrossMinor, '첫 완주 스냅샷의 생산 매출이 다릅니다.');
  need(progress.goals.GATE07?.completedAt === snapshot.atSeconds && progress.goals.Q30?.completedAt === snapshot.atSeconds,
    'GATE07·Q30·첫 완주 스냅샷의 승인 시간이 다릅니다.');
  need(progress.viewedEndingIds.includes(snapshot.endingId) && (progress.activeEndingTheme === null || progress.viewedEndingIds.includes(progress.activeEndingTheme)), '첫 결말·현재 테마의 기록관 권리가 없습니다.');
  need(company.contracts.K08?.completedAt !== null && company.contracts.K08?.completedAt !== undefined && company.contracts.K08.completedAt <= snapshot.atSeconds, 'K08 완료 이전에 본편이 승인됐습니다.');
  for (const run of state.meta.branchHistory) need(run.startedAt >= snapshot.atSeconds, '첫 완주 이전에 지사를 시작했습니다.');
  const firstBranch=state.extension?.history.checkpoint?.meta.branchFirstStartedAt;
  if(firstBranch!==undefined&&firstBranch!==null)need(firstBranch>=snapshot.atSeconds,'첫 완주 이전에 보관된 지사를 시작했습니다.');
  if (state.meta.branch) need(state.meta.branch.startedAt >= snapshot.atSeconds, '첫 완주 이전에 지사를 시작했습니다.');
  if (state.meta.ipo.issuedAt !== null) need(state.meta.ipo.issuedAt >= snapshot.atSeconds, '첫 완주 이전에 자사 신주를 발행했습니다.');
}

function historicalHoldingCount(state: GameState): number {
  const checkpoint=state.extension?.history.checkpoint?.market.real;
  const holdings: Record<string, bigint> = Object.fromEntries(MARKET_SYMBOLS.map(symbol=>[symbol,checkpoint?.holdings[symbol].quantity??0n])); let maximum = checkpoint?.maximumHoldingCount??0;
  for (const entry of state.market.realAccount.ledger) {
    if ((entry.kind !== 'BUY' && entry.kind !== 'SELL') || !entry.symbol || !entry.quantity) continue;
    holdings[entry.symbol] = (holdings[entry.symbol] ?? 0n) + (entry.kind === 'BUY' ? entry.quantity : -entry.quantity);
    maximum = Math.max(maximum, Object.values(holdings).filter(quantity => quantity > 0n).length);
  }
  return maximum;
}

function historicalCompanyChoices(state: GameState): { placed: number; stage2Placed: number; synergy: number; portfolioProducts: number; reservation: boolean; decorations: number } {
  const company = state.company;
  const archived=state.extension?.history.checkpoint?.choices;
  const historyStaff = Object.fromEntries(Object.entries(company.staff).map(([id, person]) => [id, { ...person, placement: 'bench' as const, slot: null }]));
  const historicalCompany: CompanyState = { ...company, staff: historyStaff };
  let placed = Math.max(archived?.placed??0,Object.values(company.staff).filter(person => person.placement !== 'bench').length);
  let stage2Placed = Math.max(archived?.stage2Placed??0,['S02', 'D02', 'O02'].filter(id => company.staff[id]!.placement !== 'bench').length);
  let synergy = Math.max(archived?.synergy??0,getActiveSynergyIds(company).length);
  let portfolioProducts = Math.max(archived?.portfolioProducts??0,company.portfolio.length);
  let reservation = Boolean(archived?.reservation||company.upgradeReservation !== null);
  for (const receipt of Object.values(company.commandReceipts)) {
    if (!receipt.ok) continue;
    const command = parseSignature(receipt.signature);
    if (!command) continue;
    if (command['type'] === 'set_staff_placements' && Array.isArray(command['placements'])) {
      for (const placement of command['placements']) {
        if (!object(placement) || typeof placement['staffId'] !== 'string' || !STAFF_IDS.includes(placement['staffId'])) continue;
        const person = historicalCompany.staff[placement['staffId']]!;
        if (placement['placement'] === 'active' || placement['placement'] === 'mentor' || placement['placement'] === 'bench') person.placement = placement['placement'];
      }
      placed = Math.max(placed, Object.values(historicalCompany.staff).filter(person => person.placement !== 'bench').length);
      stage2Placed = Math.max(stage2Placed, ['S02', 'D02', 'O02'].filter(id => historicalCompany.staff[id]!.placement !== 'bench').length);
      synergy = Math.max(synergy, getActiveSynergyIds(historicalCompany).length);
    }
    if (command['type'] === 'set_portfolio' && Array.isArray(command['portfolio']) && command['portfolio'].every(entry => object(entry) && PRODUCT_IDS.includes(String(entry['productId'])) && integer(entry['shareBps'], 1, 10_000)))
      portfolioProducts = Math.max(portfolioProducts, command['portfolio'].length);
    if (command['type'] === 'set_upgrade_reservation') reservation = true;
  }
  const decorations: Record<string, string | null> = Object.fromEntries(DECORATION_SLOTS.map(slot => [slot, null]));
  let maximumDecorations = Math.max(archived?.decorations??0,new Set(Object.values(state.progress.decorations).filter(item => item !== null)).size);
  for (const receipt of Object.values(state.commandReceipts)) {
    if (!receipt.result.ok) continue;
    const intent = parseSignature(receipt.signature);
    if (!intent || intent['type'] !== 'set_decoration' || !object(intent['payload'])) continue;
    const payload = intent['payload'];
    if (typeof payload['slot'] !== 'string' || !DECORATION_SLOTS.includes(payload['slot'])) continue;
    if (payload['decorationId'] === null || (typeof payload['decorationId'] === 'string' && state.progress.ownedRewards.includes(payload['decorationId']))) decorations[payload['slot']] = payload['decorationId'];
    maximumDecorations = Math.max(maximumDecorations, new Set(Object.values(decorations).filter(item => item !== null)).size);
  }
  return { placed, stage2Placed, synergy, portfolioProducts, reservation, decorations: maximumDecorations };
}

function assertGoalsAndRewards(state: GameState): void {
  const { company, progress } = state;
  const readReportIds = progress.facts.readReportIds;
  if (Array.isArray(readReportIds)) for (const id of readReportIds) {
    const plan = /^plan-([1-9]\d*)$/.exec(id);
    const disclosure = /^own-period-([1-9]\d*)$/.exec(id);
    const resumePrefix = `resume:${state.lineageId}:`;
    const resume = id.startsWith(resumePrefix) ? /^(\d+):(\d+)$/.exec(id.slice(resumePrefix.length)) : null;
    need(id === 'business-current' || id === 'investment-current' || id === state.resumeReport?.id
      || Boolean(plan && integer(Number(plan[1]), 1, progress.planId))
      || Boolean(disclosure && state.meta.ipo.disclosures.some(item => item.periodId === Number(disclosure[1])))
      || Boolean(state.extension?.history.checkpoint?.archivedReadReportIds.includes(id))
      || state.meta.branchHistory.some(item=>id===`branch-${item.id}`)||state.meta.companyPeriods.some(item=>id===`company-period-${item.id}`)
      || Boolean(resume && integer(Number(resume[1]), 0, company.companySeconds) && integer(Number(resume[2]))), '실제 회사·투자·계획·복귀·자사 공시 외의 보고서 읽음 기록입니다.');
  }
  const observations = { ...companyObservations(company, getCompanyView(company, companyContext(state)), progress), ...gameObservations(state) };
  const historicalMetrics = new Set([
    'companyCashMinorAtApproval', 'confirmedDepartmentCapacityMaxToMinRatio',
    'everAssignedStage2DepartmentStaffCount', 'everSimultaneouslyAssignedDistinctDepartmentStaffCount',
    'activeProductCountAtConfirmedPortfolio', 'portfolioShareTotalBpsAtConfirmedPortfolio',
    'namedSynergyActiveCountAtConfirmedPlacement', 'validUpgradeReservationConfigured',
    'simultaneouslyOwnedPositiveQuantitySymbols', 'distinctPlacedDecorationDefinitionCount',
    'allocatedKnowledgePointCount', 'consecutiveProfitableCompanyPeriods', 'companyCashMinor',
    'completedRepresentativeBck03Count', 'eligibleNormalOperatingProfitMinor',
    'sandbox.minimumDepartmentCapacity', 'comparisonSeen', 'finalLayoutSaved', 'goalSuccessIds',
    'finalRecordSaved', 'validDifferentFullLayoutComparisonSeen',
  ]);
  for (const goal of GOAL_CATALOG) {
    const record = progress.goals[goal.id]!;
    if (record.completedAt === null) continue;
    for (const prerequisite of goal.prerequisiteGoalIds) need(progress.goals[prerequisite]?.completedAt !== null && progress.goals[prerequisite]?.completedAt !== undefined
      && progress.goals[prerequisite]!.completedAt! <= record.completedAt, `${goal.id} 완료에 앞선 ${prerequisite}의 기록이 없습니다.`);
    if (goal.release === 'P2') need(company.campaignCompleted && record.completedAt >= progress.completionSnapshot!.atSeconds, '본편 완주 전의 확장 목표입니다.');
    if (goal.category === 'main') need(Math.ceil(Number(goal.id.slice(1)) / 5) <= company.officeStage, '사무실 해금 전의 본편 과제입니다.');
    for (const condition of goal.conditions) {
      if ((goal.category === 'gate' && condition.metric === 'officeStage') || condition.scope === 'branch_run') continue;
      if (historicalMetrics.has(condition.metric)) continue;
      need(conditionMet(condition, observations), `${goal.id} 완료 조건의 실제 원본 증거가 없습니다: ${condition.metric}`);
    }
  }
  for (const gate of ECONOMY.gates) {
    const record = progress.goals[gate.id]!;
    need((record.completedAt !== null) === company.approvedGateIds.includes(gate.id), `${gate.id} 회사 승인·목표 이력이 다릅니다.`);
  }
  need((progress.goals.Q01!.completedAt !== null) === company.onboardingGrantRecorded, 'Q01 도입금의 완료 기록이 다릅니다.');
  for (const id of Object.keys(progress.scenes)) need(storyUnlocked(state, id), '미해금 이야기의 읽음 기록입니다.');
  if (progress.goals.A12!.completedAt !== null) need(historicalHoldingCount(state) >= 3, '실계좌 3종 분산 보유의 거래 원본이 없습니다.');
  const choices = historicalCompanyChoices(state);
  if (progress.goals.Q07!.completedAt !== null) need(choices.stage2Placed >= 1, '2단계 직원의 실제 배치 기록이 없습니다.');
  if (progress.goals.Q18!.completedAt !== null) need(choices.placed >= 3, '직원 3명의 실제 동시 배치 기록이 없습니다.');
  if (progress.goals['OP-TEAM']!.completedAt !== null) need(choices.synergy >= 1, '실제 이름 있는 팀 시너지 기록이 없습니다.');
  if (progress.goals['OP-BALANCE']!.completedAt !== null) need(choices.portfolioProducts >= 2, '두 제품의 실제 배분 기록이 없습니다.');
  if (progress.goals['OP-RESERVE']!.completedAt !== null) need(choices.reservation, '자동 강화 규칙을 저장한 원본 기록이 없습니다.');
  if (progress.goals.A21!.completedAt !== null) need(choices.decorations >= 6, '여섯 장식의 실제 동시 배치 기록이 없습니다.');
  if (progress.goals['LG-004']!.completedAt !== null) need(state.extension?.history.checkpoint?.meta.branchRepresentativeReady||state.meta.branchHistory.some(run => run.largeContractCompletedCount >= 3 && run.departmentLevels.every(level => level >= 10) && run.eligibleProfitMinor >= 1_000_000n)
    || Boolean(state.meta.branch && (state.meta.branch.company.contracts.BCK03?.completedCount ?? 0) >= 3 && Object.values(state.meta.branch.company.departments).every(department => department.level >= 10) && state.meta.branch.company.operatingNetMinor >= 1_000_000n), '지사 대표 계약·레벨·운영 수익 원본이 없습니다.');
  if (progress.goals['LG-007']!.completedAt !== null) need(state.meta.knowledge.productionPoints + state.meta.knowledge.purchasePoints >= 1 || state.meta.knowledge.lastRespecAt !== null, '지식 배분·재배분의 실제 기록이 없습니다.');
  if (progress.goals['LG-008']!.completedAt !== null) need((state.extension?.history.checkpoint?.meta.everTwoProfitable||state.meta.consecutiveProfitableCompanyPeriods>=2||state.meta.companyPeriods.some((period, index) => index > 0 && period.operatingProfitMinor > 0n && state.meta.companyPeriods[index - 1]!.operatingProfitMinor > 0n)) && state.meta.ipo.tutorialCompleted, '자사 상장 준비의 연속 흑자·튜토리얼 원본이 없습니다.');
  for (const id of EVENT_IDS) if (progress.goals[id]!.completedAt !== null) need(state.events.projects[id].completedCount >= 1, '독립 체험 목표의 실제 완료 기록이 없습니다.');
  const expectedRewards = new Set([...BASE_REWARDS, ...state.events.ownedRewardIds, ...state.meta.knowledge.ownedDecorationIds]);
  if(state.schemaVersion===2)for(const project of GROWTH_PROJECTS)if(state.extension.projects[project.id]?.status==='completed')expectedRewards.add(project.rewardId);
  for (const id of progress.claimIds) {
    const match = /^(OV-00[1-6]):plan:([1-9]\d*)$/.exec(id);
    if (match) {
      const planId = Number(match[2]); need(integer(planId, 1, progress.planId), '개인 계획 보상 청구의 세션이 잘못됐습니다.');
      const plan = progress.planHistory.find(item => item.id === planId);
      if (plan) need(plan.completedSessionGoalIds.includes(match[1]!), '미완료 개인 계획의 보상 청구입니다.');
    } else {
      need(GOAL_BY_ID.has(id) && !id.startsWith('OV-') && progress.goals[id]?.claimed, '보상 청구 ID·목표 상태가 다릅니다.');
    }
  }
  for (const goal of GOAL_CATALOG) {
    const record = progress.goals[goal.id]!;
    const key = goal.id.startsWith('OV-') ? `${goal.id}:plan:${progress.planId}` : goal.id;
    need(record.claimed === progress.claimIds.includes(key), `${goal.id} 청구 표식과 영구 보상 키가 다릅니다.`);
    if (record.claimed) for (const reward of goal.reward.items) expectedRewards.add(reward);
  }
  need(progress.ownedRewards.length === expectedRewards.size && progress.ownedRewards.every(reward => expectedRewards.has(reward)), '정본 청구·체험·지식 외의 보상 권리가 있습니다.');
  const plan = progress.planHistory.at(-1);
  if (plan) {
    const currentCompleted = GOAL_IDS.filter(id => id.startsWith('OV-') && progress.goals[id]!.completedAt !== null);
    need(currentCompleted.length === plan.completedSessionGoalIds.length && currentCompleted.every(id => plan.completedSessionGoalIds.includes(id)), '현재 개인 계획과 목표 완료 기록이 다릅니다.');
    need(currentCompleted.every(id => progress.goals[id]!.completedAt! >= plan.atSeconds), '현재 계획 저장 이전의 세션 완료 기록입니다.');
  }
}

function assertResumeReport(value: unknown, state: GameState): void {
  if (value === null) return;
  need(object(value) && keys(value, ['id', 'wallGapMs', 'recognizedSeconds', 'discardedSeconds', 'grossMinor', 'operatingNetMinor', 'cashChangeMinor', 'marketCashChangeMinor', 'completedIds', 'acknowledged']), '복귀 보고서 구조가 잘못됐습니다.');
  need(text(value['id'], 200) && integer(value['wallGapMs']) && integer(value['recognizedSeconds'], 0, 86_400)
    && integer(value['discardedSeconds']) && typeof value['acknowledged'] === 'boolean', '복귀 보고서 실제 시간·인정 시간·확인이 잘못됐습니다.');
  const wholeSeconds = Math.floor(value['wallGapMs'] / 1000);
  need(value['recognizedSeconds'] === Math.min(wholeSeconds, 86_400) && value['discardedSeconds'] === Math.max(wholeSeconds - 86_400, 0)
    && value['recognizedSeconds'] <= state.company.companySeconds, '복귀 보고서의 24시간 인정·제외 계산이 다릅니다.');
  need(natural(value['grossMinor']) && value['grossMinor'] <= state.company.lifetimeProductionGrossMinor && natural(value['operatingNetMinor'])
    && value['operatingNetMinor'] <= value['grossMinor'] && value['grossMinor'] - value['operatingNetMinor'] >= value['grossMinor'] / 5n
    && value['grossMinor'] - value['operatingNetMinor'] <= (value['grossMinor'] + 4n) / 5n, '복귀 생산 매출·20% 운영비 계산이 다릅니다.');
  need(typeof value['cashChangeMinor'] === 'bigint' && typeof value['marketCashChangeMinor'] === 'bigint' && names(value['completedIds'], GOAL_IDS, GOAL_IDS.length), '복귀 현금 변화·완료 ID가 잘못됐습니다.');
}

function assertGameCore(value: unknown, legacy: boolean): void {
  assertBoundedTree(value);
  need(object(value) && keys(value, ['schemaVersion', 'economyVersion', 'contentVersion', 'lineageId', 'revision', 'clock', 'company', 'market', 'meta', 'events', 'progress', 'resumeReport', 'commandReceipts', ...(legacy ? [] : ['extension'])]), '게임 저장의 필수 필드가 없거나 지원하지 않는 필드가 있습니다.');
  need(value['schemaVersion'] === (legacy?1:2) && value['economyVersion'] === (legacy?'1.0':'1.1') && value['contentVersion'] === (legacy?'1.0':'1.1'), '지원하지 않는 미래 버전·경제·콘텐츠 저장입니다.');
  need(text(value['lineageId'], 120) && integer(value['revision']), '저장 계보·변경 순번이 잘못됐습니다.');
  need(object(value['clock']) && keys(value['clock'], ['wallAnchorMs', 'simulationSeconds']) && integer(value['clock']['wallAnchorMs']) && integer(value['clock']['simulationSeconds']), '벽 시계·회사 정수 초 저장이 잘못됐습니다.');
  need(validateCompanyState(value['company']), '회사 생산·직원·연구·제품·원장 상태가 잘못됐습니다.');
  if(!legacy)assertEconomyExtension(value['extension'],value['company']);
  const history=legacy?undefined:(value['extension'] as EconomyExtension).history;
  const checkpoint=history?.checkpoint;
  if(checkpoint)need(typeof value['lineageId']==='string'&&validateHistoryCheckpoint(checkpoint,value['lineageId'],value['company'].companySeconds,history!.epoch)&&checkpoint.sealedAtSeconds===history!.sealedAtSeconds,'보관 요약의 해시·구간·금액 증거가 잘못됐습니다.');
  need(validateMarketState(value['market'],checkpoint?.market), '가상 주식의 가격·잔고·거래 이력이 잘못됐습니다.');
  need(validateMetaState(value['meta'],checkpoint?.meta), '지사·지식·자사 상장 이력이 잘못됐습니다.');
  need(validateEventState(value['events']), '독립 체험의 용량·목표·소유권 이력이 잘못됐습니다.');
  assertProgressShape(value['progress'], value['company'],legacy);
  need(object(value['commandReceipts']), '명령 영구 결과 맵이 없습니다.');
  for (const [id, receipt] of Object.entries(value['commandReceipts'])) {
    need(text(id, 200) && object(receipt) && keys(receipt, ['signature', 'result']) && typeof receipt['signature'] === 'string' && parseSignature(receipt['signature']) !== null
      && object(receipt['result']) && keys(receipt['result'], ['ok', 'code', 'message']) && typeof receipt['result']['ok'] === 'boolean' && text(receipt['result']['code'], 120) && text(receipt['result']['message'], 1000), '명령 영구 결과·요청 내용이 잘못됐습니다.');
  }
  const state = value as unknown as GameState;
  if(checkpoint){need(checkpoint.claimedPlanThroughId<=Math.max(0,state.progress.planId-30),'보관된 계획 청구 구간이 최근 30개 계획을 넘습니다.');for(const id of state.progress.claimIds){const match=/^OV-00[1-6]:plan:(\d+)$/.exec(id);if(match)need(Number(match[1])>checkpoint.claimedPlanThroughId,'보관된 과거 계획을 다시 청구했습니다.');}}
  if(!legacy)for(const notice of state.progress.notifications)if(notice.id.startsWith('growth:'))need(state.extension.projects[notice.id.slice(7)]?.completedAt===notice.atSeconds,'고객 프로젝트 실제 완료 시각과 알림이 다릅니다.');
  if(!legacy&&state.extension.plan){const plan=state.extension.plan;need(plan.planId===state.progress.planId,'현재 개인 계획 회차가 고정 목표와 다릅니다.');
    if(plan.comparedProductIds.length)need(plan.comparedProductIds.length>=2&&plan.comparedProductIds.every(id=>state.company.products[id]?.status==='launched')&&state.progress.sessionFacts['plan.distinctProductComparisons']===plan.comparedProductIds.length,'선택한 비교 제품과 계획 기록이 다릅니다.');
    if(plan.beforeNet)need(plan.beforePortfolio.length>=1&&plan.beforePortfolio.every(p=>p.shareBps>0&&state.company.products[p.productId]?.status==='launched')&&new Set(plan.beforePortfolio.map(p=>p.productId)).size===plan.beforePortfolio.length&&plan.beforePortfolio.reduce((sum,p)=>sum+p.shareBps,0)===10000&&state.progress.sessionFacts['plan.beforeSnapshotSaved']===true,'비교 전 실제 배분과 저장 사실이 다릅니다.');
    if(plan.afterNet){need(plan.beforeNet!==null&&state.progress.sessionFacts['plan.afterSnapshotSaved']===true,'비교 전후 저장 사실이 없습니다.');const difference=plan.afterNet.numerator*plan.beforeNet.denominator-plan.beforeNet.numerator*plan.afterNet.denominator;need(state.progress.sessionFacts['plan.comparisonConclusion']===(difference>0n?'better':difference<0n?'worse':'same'),'정확한 계획 수익 비교 결론이 다릅니다.');}
  }
  need(state.clock.simulationSeconds === state.company.companySeconds && state.meta.lastCompanySeconds === state.company.companySeconds
    && state.market.tick === Math.floor(state.company.companySeconds / 900), '본사·지사·시장·벽 시계의 회사 시간 축이 다릅니다.');
  assertEconomicCrossChecks(state); assertSnapshot(state); assertGoalsAndRewards(state); assertResumeReport(state.resumeReport, state);
}

/** Untrusted 1.0 data is validated before any defaults are added. */
export function assertLegacyGameState(value:unknown):asserts value is LegacyGameState { assertGameCore(value,true); }
export function assertGameState(value:unknown):asserts value is GameState { assertGameCore(value,false); }

function assertEconomyExtension(value:unknown,company:CompanyState):void {
  need(object(value)&&keys(value,['activatedAtSeconds','customerSegment','weightedQuantityBps','projects','plan','history']),'새 경제 확장 구조가 잘못됐습니다.');
  need(integer(value['activatedAtSeconds'],0,company.companySeconds)&&CUSTOMER_SEGMENTS.includes(value['customerSegment'] as typeof CUSTOMER_SEGMENTS[number]),'새 경제 적용 시각·고객군이 잘못됐습니다.');
  need(object(value['weightedQuantityBps'])&&keys(value['weightedQuantityBps'],PRODUCT_IDS),'제품별 정확한 수요 원장이 없습니다.');
  for(const id of PRODUCT_IDS){const weighted=value['weightedQuantityBps'][id];const quantity=company.products[id]!.quantityMicro;need(natural(weighted)&&weighted>=quantity*5000n&&weighted<=quantity*50000n,'제품 수요 가중 판매량 범위가 잘못됐습니다.');}
  need(object(value['projects'])&&keys(value['projects'],GROWTH_PROJECTS.map(p=>p.id)),'고객 프로젝트 목록이 잘못됐습니다.');
  let active=0;let paid=0n;
  for(const def of GROWTH_PROJECTS){const project=value['projects'][def.id];need(object(project)&&keys(project,['status','startedAt','completedAt','eligibleSeconds','creditedQuantityMicro','paidMinor']),'고객 프로젝트 상태가 잘못됐습니다.');
    need(['available','active','completed'].includes(String(project['status']))&&integer(project['eligibleSeconds'])&&natural(project['creditedQuantityMicro'])&&natural(project['paidMinor']),'프로젝트 운영 기록이 잘못됐습니다.');
    if(project['status']==='available')need(project['startedAt']===null&&project['completedAt']===null&&project['eligibleSeconds']===0&&project['creditedQuantityMicro']===0n&&project['paidMinor']===0n,'미시작 프로젝트에 실적이 있습니다.');
    else {need(integer(project['startedAt'],value['activatedAtSeconds'],company.companySeconds)&&project['paidMinor']===def.costMinor&&project['eligibleSeconds']<=company.companySeconds-project['startedAt'],'프로젝트 투자·적격 운영시간이 잘못됐습니다.');paid+=def.costMinor;
      need(company.officeStage>=def.stage&&(!def.afterFlagship||company.contracts.K08?.status==='completed')&&(!def.afterCampaign||company.campaignCompleted),'해금 전 고객 프로젝트입니다.');
      const delivered=def.requiredProductId?company.products[def.requiredProductId]!.quantityMicro:Object.values(company.products).reduce((sum,p)=>sum+p.quantityMicro,0n);need(project['creditedQuantityMicro']<=delivered,'프로젝트 납품이 실제 판매량을 넘습니다.');
      if(project['status']==='active'){active++;need(project['completedAt']===null,'진행 중 프로젝트 완료 시각이 있습니다.');}
      else need(integer(project['completedAt'],project['startedAt'],company.companySeconds)&&project['eligibleSeconds']>=def.durationSeconds&&project['creditedQuantityMicro']>=def.targetQuantityMicro,'실제 납품·운영시간 이전에 프로젝트를 완료했습니다.');
    }
  }
  need(active<=1&&(company.ledgerTotals.growth_project??0n)===-paid,'프로젝트 슬롯·실제 투자 원장이 다릅니다.');
  need(value['plan']===null||object(value['plan']),'개인 계획은 객체여야 합니다.');
  if(object(value['plan'])){const plan=value['plan'];need(keys(plan,['planId','atSeconds','nextAction','blockedReason','comparedProductIds','beforeNet','afterNet','comparisonAtSeconds','beforePortfolio','beforeConfiguration'])&&integer(plan['planId'],1)&&integer(plan['atSeconds'],0,company.companySeconds)&&text(plan['nextAction'],300)&&typeof plan['blockedReason']==='string'&&plan['blockedReason'].length<=300&&names(plan['comparedProductIds'],PRODUCT_IDS,3)&&Array.isArray(plan['beforePortfolio'])&&plan['beforePortfolio'].length<=3&&(plan['beforeConfiguration']===null||text(plan['beforeConfiguration'],10000)),'개인 계획의 구체 행동·제품·시간이 잘못됐습니다.');
    for(const key of ['beforeNet','afterNet']){const item=plan[key];need(item===null||object(item)&&keys(item,['numerator','denominator'])&&natural(item['numerator'])&&typeof item['denominator']==='bigint'&&item['denominator']>0n,'계획의 정확한 비교 수익이 잘못됐습니다.');}
    need(plan['comparisonAtSeconds']===null||integer(plan['comparisonAtSeconds'],plan['atSeconds'],company.companySeconds),'계획 비교 시각이 잘못됐습니다.');
    for(const p of plan['beforePortfolio'])need(object(p)&&keys(p,['productId','shareBps'])&&PRODUCT_IDS.includes(String(p['productId']))&&integer(p['shareBps'],0,10000),'계획 비교 배분이 잘못됐습니다.');
  }
  need(object(value['history'])&&keys(value['history'],['epoch','sealedAtSeconds','archiveCount','previousArchiveHash',...Object.hasOwn(value['history'],'checkpoint')?['checkpoint']:[]])&&integer(value['history']['epoch'])&&integer(value['history']['sealedAtSeconds'],0,company.companySeconds)&&value['history']['archiveCount']===value['history']['epoch']&&(value['history']['epoch']===0?value['history']['previousArchiveHash']===null&&!Object.hasOwn(value['history'],'checkpoint'):object(value['history']['checkpoint'])&&typeof value['history']['previousArchiveHash']==='string'&&/^[a-f0-9]{64}$/.test(value['history']['previousArchiveHash'])),'기록 보관 체크포인트가 잘못됐습니다.');
}

export function validateGameState(value: unknown): value is GameState {
  try { assertGameState(value); return true; }
  catch (error: unknown) { if (error instanceof SaveValidationError) return false; throw error; }
}
