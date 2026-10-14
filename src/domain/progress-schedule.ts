import { GOAL_CATALOG, type GoalCondition } from '../content/catalog';
import { getOperatingReserveMinor, getStaffRank } from './company';
import type { CompanyEvent, CompanyState } from './company-types';
import { companyContext, type GameState } from './game';

type ObservedCounter = 'productionGross' | 'maximumProductMicro' | 'branchOperatingNet';
interface NumericBoundary { counter: ObservedCounter; target: bigint; operator: string }

function counterFor(condition: GoalCondition): ObservedCounter | null {
  if (condition.metric === 'lifetimeProductionGrossMinor') return 'productionGross';
  if (condition.metric === 'maxProductLifetimeDeliveredMicro') return 'maximumProductMicro';
  if (condition.scope === 'branch_run' && condition.metric === 'eligibleNormalOperatingProfitMinor') return 'branchOperatingNet';
  return null;
}

// The authoring catalog is the authority, including future numeric milestones.
// No sampling interval or hand-written duplicate achievement values are used.
const boundaries: readonly NumericBoundary[] = GOAL_CATALOG.flatMap(goal => goal.conditions.flatMap(condition => {
  const counter = counterFor(condition);
  return counter && typeof condition.target === 'number' && Number.isSafeInteger(condition.target)
    ? [{ counter, target: BigInt(condition.target), operator: condition.operator }] : [];
}));

function compare(value: bigint, boundary: NumericBoundary): boolean {
  switch (boundary.operator) {
    case '>=': case 'gte': return value >= boundary.target;
    case '>': case 'gt': return value > boundary.target;
    case '<=': case 'lte': return value <= boundary.target;
    case '<': case 'lt': return value < boundary.target;
    case '=': case '==': case 'eq': return value === boundary.target;
    default: return false;
  }
}

function maximumProductMicro(company: CompanyState): bigint {
  return Object.values(company.products).reduce((maximum, product) => product.quantityMicro > maximum ? product.quantityMicro : maximum, 0n);
}

function companyStructureChanged(before: CompanyState, after: CompanyState): boolean {
  if (before.id !== after.id || before.officeStage !== after.officeStage || before.coordinatorHired !== after.coordinatorHired
    || before.onboardingGrantRecorded !== after.onboardingGrantRecorded || before.campaignCompleted !== after.campaignCompleted
    || before.successfulPaidReservationUpgradeCount !== after.successfulPaidReservationUpgradeCount
    || before.focusEndsAt !== after.focusEndsAt
    || before.researchJob?.id !== after.researchJob?.id || before.productJob?.id !== after.productJob?.id
    || before.completedResearchIds.length !== after.completedResearchIds.length
    || before.researchQueue.length !== after.researchQueue.length || before.productQueue.length !== after.productQueue.length
    || before.approvedGateIds.length !== after.approvedGateIds.length || before.portfolio.length !== after.portfolio.length) return true;
  for (const department of ['sales', 'development', 'delivery'] as const) if (before.departments[department].level !== after.departments[department].level) return true;
  for (let index = 0; index < after.portfolio.length; index++) if (before.portfolio[index]?.productId !== after.portfolio[index]!.productId || before.portfolio[index]?.shareBps !== after.portfolio[index]!.shareBps) return true;
  for (const [id, person] of Object.entries(after.staff)) {
    const old = before.staff[id];
    if (!old || old.hired !== person.hired || old.placement !== person.placement || old.slot !== person.slot || getStaffRank(old.xp) !== getStaffRank(person.xp)) return true;
  }
  for (const [id, product] of Object.entries(after.products)) if (before.products[id]?.status !== product.status) return true;
  for (const [id, contract] of Object.entries(after.contracts)) if (before.contracts[id]?.status !== contract.status || before.contracts[id]?.completedCount !== contract.completedCount) return true;
  return false;
}

/** Evaluate on the exact first eligible company second, rather than polling. */
export function shouldEvaluateProgress(before: GameState, after: GameState, events: readonly CompanyEvent[], commandsPresent: boolean): boolean {
  if (commandsPresent || events.length > 0 || before.company.companySeconds === 0) return true;
  // The first ending snapshot is created after the command's quest evaluation.
  // Its identity goal must resolve again at this same boundary, even when the
  // ensuing automation has no economic changes.
  if (after.company.campaignCompleted && after.progress.completionSnapshot
    && after.progress.goals[`EN-${after.progress.completionSnapshot.endingId}`]?.completedAt === null) return true;
  if (companyStructureChanged(before.company, after.company)) return true;
  if(before.extension.customerSegment!==after.extension.customerSegment||Object.keys(after.extension.projects).some(id=>before.extension.projects[id]?.status!==after.extension.projects[id]?.status))return true;
  if (before.market.tick !== after.market.tick || before.market.revision !== after.market.revision
    || before.meta.companyPeriods.length !== after.meta.companyPeriods.length || before.meta.ipo.disclosures.length !== after.meta.ipo.disclosures.length
    || before.meta.ipo.status !== after.meta.ipo.status || before.meta.ipo.quote?.id !== after.meta.ipo.quote?.id
    || before.meta.branchHistory.length !== after.meta.branchHistory.length
    || before.meta.knowledge.productionPoints !== after.meta.knowledge.productionPoints || before.meta.knowledge.purchasePoints !== after.meta.knowledge.purchasePoints) return true;
  if (before.meta.branch?.id !== after.meta.branch?.id) return true;
  if (before.meta.branch && after.meta.branch && companyStructureChanged(before.meta.branch.company, after.meta.branch.company)) return true;
  const valuesBefore = {
    productionGross: before.company.lifetimeProductionGrossMinor,
    maximumProductMicro: maximumProductMicro(before.company),
    branchOperatingNet: before.meta.branch?.company.operatingNetMinor ?? 0n,
  };
  const valuesAfter = {
    productionGross: after.company.lifetimeProductionGrossMinor,
    maximumProductMicro: maximumProductMicro(after.company),
    branchOperatingNet: after.meta.branch?.company.operatingNetMinor ?? 0n,
  };
  if (boundaries.some(boundary => compare(valuesBefore[boundary.counter], boundary) !== compare(valuesAfter[boundary.counter], boundary))) return true;
  // IPO readiness has a dynamic reserve operand. It can become true during an
  // otherwise quiet earning second after its discrete prerequisites are met.
  if (after.company.campaignCompleted && after.meta.ipo.tutorialCompleted && after.meta.consecutiveProfitableCompanyPeriods >= 2
    && after.progress.goals['LG-008']?.completedAt === null) {
    const reserve = getOperatingReserveMinor(after.company, companyContext(after));
    if (before.company.cashMinor < reserve && after.company.cashMinor >= reserve) return true;
  }
  return false;
}
