import { ECONOMY } from '../content/catalog';
import { CUSTOMER_SEGMENTS, GROWTH_PROJECTS, PRODUCT_SEGMENTS, PRODUCT_VALUE_BPS, type CustomerSegment } from '../content/economy-v11';
import { debitCompanyCash, getCompanyView, getQualityScore } from './company';
import type { CompanyContext, CompanyState, ExactFraction, ProductId } from './company-types';
import type { HistoryCheckpoint } from './history-checkpoint';

export interface GrowthProjectState {
  status: 'available' | 'active' | 'completed'; startedAt: number | null; completedAt: number | null;
  eligibleSeconds: number; creditedQuantityMicro: bigint; paidMinor: bigint;
}
export interface PlanEvidence {
  planId: number; atSeconds: number; nextAction: string; blockedReason: string;
  comparedProductIds: ProductId[]; beforeNet: ExactFraction | null; afterNet: ExactFraction | null;
  comparisonAtSeconds: number | null; beforePortfolio: { productId: ProductId; shareBps: number }[];
  beforeConfiguration: string | null;
}
export interface EconomyExtension {
  activatedAtSeconds: number; customerSegment: CustomerSegment;
  weightedQuantityBps: Record<string, bigint>;
  projects: Record<string, GrowthProjectState>; plan: PlanEvidence | null;
  history: { epoch: number; sealedAtSeconds: number; archiveCount: number; previousArchiveHash: string | null; checkpoint?: HistoryCheckpoint };
}
export function createEconomyExtension(company: CompanyState): EconomyExtension {
  return { activatedAtSeconds: company.companySeconds, customerSegment: 'balanced',
    weightedQuantityBps: Object.fromEntries(Object.entries(company.products).map(([id, p]) => [id, p.quantityMicro * 10000n])),
    projects: Object.fromEntries(GROWTH_PROJECTS.map(p => [p.id, { status: 'available', startedAt: null, completedAt: null, eligibleSeconds: 0, creditedQuantityMicro: 0n, paidMinor: 0n }])),
    plan: null, history: { epoch: 0, sealedAtSeconds: company.companySeconds, archiveCount: 0, previousArchiveHash: null } };
}
export function economyContext(company: CompanyState, extension: EconomyExtension): CompanyContext {
  const season = Math.floor(company.companySeconds / 21600) % 3;
  const selected = CUSTOMER_SEGMENTS.indexOf(extension.customerSegment) - 1;
  const distinct = new Set(company.portfolio.filter(p => p.shareBps > 0).map(p => PRODUCT_SEGMENTS[p.productId])).size;
  const diversity = distinct >= 3 ? 1800 : distinct >= 2 ? 1200 : 0;
  const quality = Math.max(0, getQualityScore(company) - 50) * 30;
  const productDemandBps: Partial<Record<ProductId, number>> = {};
  const basicProductDemandBps: Partial<Record<ProductId, number>> = {};
  for (const product of ECONOMY.products) {
    const id = product.id as ProductId; const group = CUSTOMER_SEGMENTS.indexOf(PRODUCT_SEGMENTS[id]!) - 1;
    const seasonal = company.officeStage < 3 ? 10000 : group === season ? 11200 : 9400;
    const customer = selected < 0 ? 10000 : selected === group ? 11800 : 9200;
    productDemandBps[id] = Number(BigInt(PRODUCT_VALUE_BPS[id]!) * BigInt(seasonal) * BigInt(customer) * BigInt(10000 + diversity + quality) / 10000n ** 3n);
    basicProductDemandBps[id] = Number(BigInt(PRODUCT_VALUE_BPS[id]!) * BigInt(customer) * BigInt(10000 + diversity + quality) / 10000n ** 2n);
  }
  const economyCapacityBonusBps = GROWTH_PROJECTS.reduce((sum, p) => sum + (extension.projects[p.id]?.status === 'completed' ? p.capacityBonusBps : 0), 0);
  return { productDemandBps, basicProductDemandBps, economyCapacityBonusBps };
}
export function recordEconomySecond(extension: EconomyExtension, before: CompanyState, after: CompanyState, context: CompanyContext): EconomyExtension {
  const weightedQuantityBps = { ...extension.weightedQuantityBps };
  for (const [id, product] of Object.entries(after.products)) weightedQuantityBps[id] = weightedQuantityBps[id]! + (product.quantityMicro - before.products[id]!.quantityMicro) * BigInt(context.productDemandBps?.[id as ProductId] ?? 10000);
  const active = GROWTH_PROJECTS.find(p => extension.projects[p.id]?.status === 'active');
  if (!active) return { ...extension, weightedQuantityBps };
  const saved = extension.projects[active.id]!;
  const eligible = before.coordinatorHired && getQualityScore(before) >= active.minimumQuality && before.portfolio.filter(p => p.shareBps > 0).length >= active.minimumPortfolioProducts && (active.requiredProductId===null||before.portfolio.some(p=>p.productId===active.requiredProductId&&p.shareBps>0));
  let delivered = 0n;
  if (eligible) for (const p of before.portfolio) if (p.shareBps > 0 && (active.requiredProductId === null || p.productId === active.requiredProductId)) delivered += after.products[p.productId]!.quantityMicro - before.products[p.productId]!.quantityMicro;
  const progress = { ...saved, eligibleSeconds: saved.eligibleSeconds + (eligible ? 1 : 0), creditedQuantityMicro: saved.creditedQuantityMicro + delivered };
  if (progress.eligibleSeconds >= active.durationSeconds && progress.creditedQuantityMicro >= active.targetQuantityMicro) { progress.status = 'completed'; progress.completedAt = after.companySeconds; }
  return { ...extension, weightedQuantityBps, projects: { ...extension.projects, [active.id]: progress } };
}
export function startGrowthProject(company: CompanyState, extension: EconomyExtension, projectId: string, commandId: string): { company: CompanyState; extension: EconomyExtension; result: { ok: boolean; code: string; message: string } } {
  const def = GROWTH_PROJECTS.find(p => p.id === projectId); const saved = extension.projects[projectId];
  const reject = (code: string, message: string) => ({ company, extension, result: { ok: false, code, message } });
  if (!def || !saved) return reject('PROJECT_NOT_FOUND', '고객 프로젝트를 찾을 수 없습니다.');
  if (saved.status !== 'available') return reject('PROJECT_ALREADY_STARTED', '이미 시작하거나 완료한 프로젝트입니다.');
  if (Object.values(extension.projects).some(p => p.status === 'active')) return reject('PROJECT_SLOT_BUSY', '현재 고객 약속을 마친 뒤 다음 프로젝트를 선택해 주세요.');
  if (company.officeStage < def.stage || def.afterFlagship && company.contracts.K08?.status !== 'completed' || def.afterCampaign && !company.campaignCompleted) return reject('PROJECT_LOCKED', '사무실·대표작·완주 조건을 먼저 확인해 주세요.');
  if (getQualityScore(company) < def.minimumQuality) return reject('PROJECT_QUALITY_REQUIRED', `품질 ${def.minimumQuality} 이상이 필요합니다. D03 실무와 품질 연구를 비교해 주세요.`);
  if (def.requiredProductId && company.products[def.requiredProductId]?.status !== 'launched') return reject('PROJECT_PRODUCT_REQUIRED', '요구 제품을 먼저 출시해 주세요.');
  if (company.portfolio.filter(p => p.shareBps > 0).length < def.minimumPortfolioProducts) return reject('PROJECT_PORTFOLIO_REQUIRED', `${def.minimumPortfolioProducts}개 제품을 함께 운영해야 합니다.`);
  if (company.cashMinor < def.costMinor) return reject('PROJECT_CASH_REQUIRED', '고객 프로젝트의 투자금이 부족합니다.');
  const paid = debitCompanyCash(company, def.costMinor, 'growth_project', commandId);
  return { company: paid, extension: { ...extension, projects: { ...extension.projects, [projectId]: { ...saved, status: 'active', startedAt: company.companySeconds, paidMinor: def.costMinor } } }, result: { ok: true, code: 'PROJECT_STARTED', message: '사업 시작. 조건 충족 시간과 납품량을 모두 채우세요.' } };
}
export function productComparison(company: CompanyState, ids: readonly ProductId[], context: CompanyContext): { productId: ProductId; netMinorPerMinute: ExactFraction }[] {
  return ids.map(productId => ({ productId, netMinorPerMinute: getCompanyView({ ...company, portfolio: [{ productId, shareBps: 10000 }] }, context).netMinorPerMinute }));
}
