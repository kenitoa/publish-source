import { applyCompanyCommand, fractionToNumber, getCompanyView } from '../domain/company';
import { RESEARCH } from '../content/catalog';
import type { CompanyContext, CompanyState, DepartmentId, PortfolioEntry, StaffPlacement } from '../domain/company-types';

export type EconomicPreviewIntent =
  | { type: 'upgrade'; department: DepartmentId; targetLevel: number; scope?: 'main' | 'branch' }
  | { type: 'portfolio'; portfolio: PortfolioEntry[]; scope?: 'main' | 'branch' }
  | { type: 'staff'; placements: { staffId: string; placement: StaffPlacement; slot: number | null }[]; scope?: 'main' | 'branch' }
  | { type: 'hire'; staffId:string;scope?:'main'|'branch' }
  | { type: 'research'; researchId: string; scope?: 'main' | 'branch' }
  | { type: 'knowledge'; productionPoints: number; purchasePoints: number };
export interface EconomicSnapshot {
  netMinorPerMinute: number; grossMinorPerMinute: number; quality: number;
  bottleneckNames: string[]; capacity: { id: DepartmentId; value: number }[];
}
export interface EconomicPreviewResult { ok: boolean; message: string; atSeconds: number; before: EconomicSnapshot; after: EconomicSnapshot }
const names: Record<DepartmentId, string> = { sales: '영업', development: '개발', delivery: '납품' };
function snapshot(company: CompanyState, context: CompanyContext): EconomicSnapshot {
  const view = getCompanyView(company, context);
  return { netMinorPerMinute: fractionToNumber(view.netMinorPerMinute), grossMinorPerMinute: fractionToNumber(view.grossMinorPerMinute), quality: view.qualityScore,
    bottleneckNames: [...new Set(view.products.filter(product => product.shareBps > 0).flatMap(product => product.bottleneckDepartments))].map(id => names[id]),
    capacity: view.departments.map(department => ({ id: department.id, value: department.capacityWorkPerMinute })) };
}
/** A fixed-time, same-domain comparison. Never settles time, draws RNG, or mutates a save. */
export function previewEconomicChoice(current: CompanyState, context: CompanyContext, intent: EconomicPreviewIntent, recalculateContext?: (company: CompanyState) => CompanyContext): EconomicPreviewResult {
  const before = snapshot(current, context); let projected = structuredClone(current); let nextContext = context;
  let ok = true; let message = '현재 회사 시각·시장 수요·직원 경험·집중 상태를 고정한 비교입니다. 실제 적용 정산에서는 조건이 달라질 수 있습니다.';
  if (intent.type === 'research') {
    const definition = RESEARCH.research.find(research => research.id === intent.researchId);
    if (!definition) { ok = false; message = '연구를 찾을 수 없습니다.'; }
    else if (!projected.completedResearchIds.includes(intent.researchId)) { projected.completedResearchIds.push(intent.researchId); message = '이 연구가 완료되었다고 가정한 비교입니다. 연구 도중의 시간·비용·다른 동시 변화는 포함하지 않습니다.'; }
  } else if (intent.type === 'knowledge') {
    if (![intent.productionPoints, intent.purchasePoints].every(value => Number.isInteger(value) && value >= 0 && value <= 10)) { ok = false; message = '각 노하우 점수는 0~10점입니다.'; }
    else nextContext = { ...context, knowledgeCapacityBonusBps: intent.productionPoints * 200, upgradeDiscountBps: intent.purchasePoints * 100 };
  } else {
    const receipt = applyCompanyCommand(projected, intent.type === 'upgrade'
      ? { id: 'preview-only', type: 'upgrade_department', department: intent.department, targetLevel: intent.targetLevel }
      : intent.type === 'portfolio' ? { id: 'preview-only', type: 'set_portfolio', portfolio: intent.portfolio }
      : intent.type === 'hire' ? {id:'preview-only',type:'hire_staff',staffId:intent.staffId}
      : { id: 'preview-only', type: 'set_staff_placements', placements: intent.placements }, context);
    ok = receipt.result.ok;
    if (ok) projected = receipt.state; else message = receipt.result.message;
  }
  if (ok && recalculateContext && intent.type !== 'knowledge') nextContext = recalculateContext(projected);
  return { ok, message, atSeconds: current.companySeconds, before, after: ok ? snapshot(projected, nextContext) : before };
}
