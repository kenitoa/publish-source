import { GOAL_CATALOG, GOAL_BY_ID, type GoalCondition, type GoalDefinition, ECONOMY } from '../content/catalog';
import type { CompanyState, CompanyView } from './company-types';

export type GoalValue = bigint | number | string | boolean | readonly string[] | null;
export type GoalObservations = Record<string, GoalValue>;
export type GoalStatus = 'LOCKED' | 'ACTIVE' | 'READY' | 'COMPLETE' | 'CLAIMED';
export type EndingId = 'E01' | 'E02' | 'E03';
export interface GoalRecord { completedAt: number | null; claimed: boolean }
export interface CompletionSnapshot {
  companyName: string; atSeconds: number; endingId: EndingId;
  productIds: string[]; staffIds: string[]; researchIds: string[]; grossMinor: bigint;
}
export interface PlayerSettings {
  reducedMotion: boolean; largeText: boolean; highContrast: boolean;
  soundMuted: boolean; volume: number;
  musicVolume: number; effectsVolume: number; storyAutoAdvance: boolean; quickMenuIds: string[];
  hideMarketBadge: boolean;
}
export interface ProgressState {
  companyName: string; companyNameConfirmed: boolean;
  goals: Record<string, GoalRecord>; facts: GoalObservations;
  scenes: Record<string, 'read' | 'skipped'>;
  strategyPreference: 'speed' | 'quality' | 'together' | null;
  endingStyleChoice: EndingId | null;
  completionSnapshot: CompletionSnapshot | null;
  viewedEndingIds: EndingId[]; activeEndingTheme: EndingId | null;
  ownedRewards: string[]; claimIds: string[];
  decorations: Record<string, string | null>;
  pinnedGoalId: string | null;
  planId: number; planHistory: { id: number; goalId: string; atSeconds: number; completedSessionGoalIds: string[] }[];
  sessionFacts: GoalObservations;
  sessionBaselineNet: number | null;
  notifications: { id: string; title: string; atSeconds: number; read: boolean }[];
  settings: PlayerSettings;
}

export function createProgress(): ProgressState {
  return {
    companyName: '작은 약속', companyNameConfirmed: false,
    goals: Object.fromEntries(GOAL_CATALOG.map(goal => [goal.id, { completedAt: null, claimed: false }])),
    facts: {}, scenes: {}, strategyPreference: null, endingStyleChoice: null,
    completionSnapshot: null, viewedEndingIds: [], activeEndingTheme: null,
    ownedRewards: ['기본 책상', '작은 화분'], claimIds: [],
    decorations: { sign: null, shelf: null, wall: null, plant: null, corner: null, desk: null },
    pinnedGoalId: 'Q01', planId: 0, planHistory: [], sessionFacts: {}, sessionBaselineNet: null,
    notifications: [], settings: { reducedMotion: false, largeText: false, highContrast: false, soundMuted: true, volume: 0.4, musicVolume: 1, effectsVolume: 1, storyAutoAdvance: false, quickMenuIds: ['staff', 'products'], hideMarketBadge: false },
  };
}

function goalStateValue(progress: ProgressState, id: string): string {
  const record = progress.goals[id];
  return record?.claimed ? 'CLAIMED' : record?.completedAt !== null && record?.completedAt !== undefined ? 'COMPLETE' : 'ACTIVE';
}

export function companyObservations(company: CompanyState, view: CompanyView, progress: ProgressState): GoalObservations {
  const launched = Object.entries(company.products).filter(([,product]) => product.status === 'launched').map(([id]) => id);
  const staff = Object.entries(company.staff).filter(([,person]) => person.hired);
  const placed = staff.filter(([,person]) => person.placement !== 'bench');
  const capacities = view.departments.map(department => department.capacityMicroWorkPerMinute);
  const maximum = capacities.reduce((value,current) => current > value ? current : value, 0n);
  const minimum = capacities.reduce((value,current) => current < value ? current : value, capacities[0] ?? 0n);
  const completedContracts = Object.entries(company.contracts).filter(([,contract]) => contract.status === 'completed').map(([id]) => id);
  const values: GoalObservations = {
    ...progress.facts, ...progress.sessionFacts,
    introContractDispositionRecorded: Boolean(progress.scenes.STORY01),
    tutorialGrantQ01Recorded: company.onboardingGrantRecorded,
    'staff.B00.hired': company.coordinatorHired,
    'coordinator.B00.hired': company.coordinatorHired,
    'coordinatorHired:B00': company.coordinatorHired,
    companyNameExplicitlyConfirmed: progress.companyNameConfirmed,
    releasedProductCountAmong: launched.length,
    'releasedProductCountAmong.P02_P03': launched.filter(id => id === 'P02' || id === 'P03').length,
    everAssignedStage2DepartmentStaffCount: staff.filter(([id,person]) => ['S02','D02','O02'].includes(id) && person.placement !== 'bench').length,
    // Exact inequality is used for the 1.5 boundary; display ratio is a view only.
    confirmedDepartmentCapacityMaxToMinRatio: minimum > 0n && 2n * maximum <= 3n * minimum ? 1.5 : minimum > 0n ? Number(maximum) / Number(minimum) : 999,
    releasedDistinctProductCount: launched.length,
    completedDistinctResearchCount: company.completedResearchIds.length,
    distinctCompletedResearchCount: company.completedResearchIds.length,
    completedResearchIds: company.completedResearchIds,
    'rivalIntroDispositionCountAmong.N01_N02_N03': ['N01','N02','N03'].filter(id => Boolean(progress.scenes[id])).length,
    strategyPreferenceExplicitlySaved: progress.strategyPreference !== null,
    everSimultaneouslyAssignedDistinctDepartmentStaffCount: placed.length,
    hiredDistinctDepartmentStaffCount: staff.length,
    distinctHiredDepartmentStaffCount: staff.length,
    'products.P12.status': company.products.P12?.status ?? 'locked',
    'research.RE12.status': company.completedResearchIds.includes('RE12') ? 'completed' : 'available',
    endingStyleChoiceExplicitlySaved: progress.endingStyleChoice !== null,
    endingStyleChoice: progress.endingStyleChoice,
    officeStage: company.officeStage, officeReachedStage: company.officeStage,
    lifetimeProductionGrossMinor: company.lifetimeProductionGrossMinor,
    minimumOfAllDepartmentLevels: Math.min(...Object.values(company.departments).map(department => department.level)),
    'departments.minimumLevel': Math.min(...Object.values(company.departments).map(department => department.level)),
    companyCashMinorAtApproval: company.cashMinor, companyCashMinor: company.cashMinor,
    'contracts.K08.completed': company.contracts.K08?.status === 'completed',
    maxProductLifetimeDeliveredMicro: Object.values(company.products).reduce((value,product) => product.quantityMicro > value ? product.quantityMicro : value, 0n),
    distinctCompletedCampaignContractIds: completedContracts.length,
    completedContractIds: completedContracts,
    contractBonusSettlementIds: completedContracts,
    departmentStaffWithXpAtLeast240: staff.filter(([,person]) => person.xp >= 240).length,
    campaignCompleted: company.campaignCompleted,
    distinctPlacedDecorationDefinitionCount: new Set(Object.values(progress.decorations).filter(item => item !== null)).size,
    'completionSnapshot.endingStyleChoice': progress.completionSnapshot?.endingId ?? null,
  };
  for (const [id,department] of Object.entries(company.departments)) values[`departments.${id}.level`] = department.level;
  for (const [id,product] of Object.entries(company.products)) values[`productStatus:${id}`] = product.status;
  for (const [id,person] of Object.entries(company.staff)) values[`staffHired:${id}`] = person.hired;
  for (const id of ECONOMY.gates.map(gate => gate.id)) values[`gates.${id}.approved`] = company.approvedGateIds.includes(id);
  for (const id of GOAL_CATALOG.filter(goal => goal.id.startsWith('Q')).map(goal => goal.id)) values[`quest.${id}.state`] = goalStateValue(progress,id);
  for (const [id,contract] of Object.entries(company.contracts)) {
    values[`contractStatus:${id}`] = contract.status;
    values[`contractCreditedQuantityMicro:${id}`] = contract.creditedQuantityMicro;
  }
  for (let number = 1; number <= 12; number++) {
    const id = `RE${String(number).padStart(2,'0')}`;
    values[`researchStatus:${id}`] = company.completedResearchIds.includes(id) ? 'completed' : 'available';
  }
  values.maximumStaffRankReached = staff.reduce((rank,[,person]) => Math.max(rank,person.xp >= 2160 ? 5 : person.xp >= 720 ? 4 : person.xp >= 240 ? 3 : person.xp >= 60 ? 2 : 1),0);
  values.activeProductCountAtConfirmedPortfolio = company.portfolio.filter(entry => entry.shareBps > 0).length;
  values.portfolioShareTotalBpsAtConfirmedPortfolio = company.portfolio.reduce((sum,entry) => sum + entry.shareBps,0);
  values.validUpgradeReservationConfigured = company.upgradeReservation !== null;
  return values;
}

export function conditionValue(observations: GoalObservations, condition: GoalCondition): GoalValue {
  return observations[`${condition.scope}:${condition.metric}`] ?? observations[condition.metric] ?? null;
}

export function conditionMet(condition: GoalCondition, observations: GoalObservations): boolean {
  const value = conditionValue(observations,condition);
  let target: unknown = condition.target;
  if (target === 'reserveMinor') target = observations.reserveMinor ?? 0n;
  if (value === null || target === undefined || target === null) return value === target && ['eq','=','=='].includes(condition.operator);
  if (condition.operator === 'in') return Array.isArray(target) && target.some(item => item === value);
  if (condition.operator === 'contains') return Array.isArray(value) && typeof target === 'string' && value.includes(target);
  if (typeof value === 'bigint' && typeof target === 'number' && Number.isSafeInteger(target)) target = BigInt(target);
  if (typeof value === 'number' && typeof target === 'bigint' && Number.isSafeInteger(value)) return compare(BigInt(value),target,condition.operator);
  if ((typeof value === 'number' && typeof target === 'number') || (typeof value === 'bigint' && typeof target === 'bigint')) return compare(value,target,condition.operator);
  return ['eq','=','=='].includes(condition.operator) && value === target;
}
function compare(value: bigint | number,target: bigint | number,operator: string): boolean {
  switch(operator) {
    case '=':case '==':case 'eq':return value === target;
    case '>=':case 'gte':return value >= target;
    case '<=':case 'lte':return value <= target;
    case '>':case 'gt':return value > target;
    default:return false;
  }
}

export function completedQuestIds(progress: ProgressState): string[] {
  return Object.entries(progress.goals).filter(([id,record]) => id.startsWith('Q') && record.completedAt !== null).map(([id]) => id);
}

export function goalStatus(goal: GoalDefinition,progress: ProgressState,company: CompanyState,observations: GoalObservations): GoalStatus {
  const record=progress.goals[goal.id];
  if (record?.claimed) return 'CLAIMED';
  if (record?.completedAt !== null && record?.completedAt !== undefined) return 'COMPLETE';
  if (goal.release === 'P2' && !company.campaignCompleted) return 'LOCKED';
  if (!goal.prerequisiteGoalIds.every(id => progress.goals[id]?.completedAt !== null && progress.goals[id]?.completedAt !== undefined)) return 'LOCKED';
  if (goal.category === 'main') {
    const questNumber=Number(goal.id.slice(1));
    if (Math.ceil(questNumber/5) > company.officeStage) return 'LOCKED';
  }
  return goal.conditions.every(condition => conditionMet(condition,observations)) ? 'READY' : 'ACTIVE';
}

export function evaluateProgress(progress: ProgressState,company: CompanyState,view: CompanyView,additional: GoalObservations = {}): string[] {
  const newlyCompleted: string[]=[];
  // Several passes resolve aliases and prerequisites within this atomic boundary.
  for (let pass=0;pass<4;pass++) {
    const observations={...companyObservations(company,view,progress),...additional};
    let changed=false;
    for (const goal of GOAL_CATALOG) {
      const record=progress.goals[goal.id] ?? {completedAt:null,claimed:false};
      progress.goals[goal.id]=record;
      if (record.completedAt !== null) continue;
      if (goal.category === 'gate') {
        if (!company.approvedGateIds.includes(goal.id)) continue;
      } else if (goalStatus(goal,progress,company,observations) !== 'READY') continue;
      record.completedAt=company.companySeconds;
      if (goal.id === 'Q01' && company.onboardingGrantRecorded) {
        record.claimed=true;
        if(!progress.claimIds.includes('Q01'))progress.claimIds.push('Q01');
        progress.ownedRewards=[...new Set([...progress.ownedRewards,...goal.reward.items])];
      }
      newlyCompleted.push(goal.id);changed=true;
      if(goal.id.startsWith('OV-')) {
        const plan=progress.planHistory.at(-1);
        if(plan && !plan.completedSessionGoalIds.includes(goal.id))plan.completedSessionGoalIds.push(goal.id);
      }
      progress.notifications.push({id:`goal:${goal.id}`,title:`${goal.title} · 달성`,atSeconds:company.companySeconds,read:false});
    }
    if (!changed) break;
  }
  progress.notifications=progress.notifications.slice(-100);
  return newlyCompleted;
}

export function claimGoal(progress: ProgressState,id: string): {ok:boolean;message:string} {
  const goal=GOAL_BY_ID.get(id),record=progress.goals[id];
  if (!goal || !record || record.completedAt === null) return {ok:false,message:'먼저 목표의 조건을 달성해 주세요.'};
  if (record.claimed) return {ok:true,message:'이미 받은 기록입니다.'};
  // Q01 cash belongs to the company's one-time onboarding transaction only.
  // All other cards observe existing effects or add cosmetic ownership rights.
  record.claimed=true;progress.claimIds.push(id.startsWith('OV-') ? `${id}:plan:${progress.planId}` : id);
  progress.ownedRewards=[...new Set([...progress.ownedRewards,...goal.reward.items])];
  return {ok:true,message:'회사 기록과 무료 외형을 보관했습니다.'};
}

export function pinGoal(progress: ProgressState,id: string,atSeconds:number): {ok:boolean;message:string} {
  const department=/^department:(sales|development|delivery):(\d{1,2})$/.exec(id);
  if (!GOAL_BY_ID.has(id) && !(department && Number(department[2])>=1 && Number(department[2])<=50)) return {ok:false,message:'지원되는 목표를 선택해 주세요.'};
  progress.pinnedGoalId=id;progress.facts.everSavedTarget=true;
  if (id.startsWith('GR-RE') || department) progress.facts.everPinnedResearchOrDepartmentTarget=true;
  progress.planId+=1;progress.sessionFacts={};progress.sessionBaselineNet=null;
  for(const goal of GOAL_CATALOG.filter(item=>item.id.startsWith('OV-')))progress.goals[goal.id]={completedAt:null,claimed:false};
  progress.planHistory.push({id:progress.planId,goalId:id,atSeconds,completedSessionGoalIds:[]});progress.planHistory=progress.planHistory.slice(-30);
  return {ok:true,message:'다음 목표를 하나 고정하고 저장했습니다.'};
}

export function makeCompletionSnapshot(progress: ProgressState,company: CompanyState): void {
  if (progress.completionSnapshot || !company.campaignCompleted || !progress.endingStyleChoice) return;
  progress.completionSnapshot={companyName:progress.companyName,atSeconds:company.companySeconds,endingId:progress.endingStyleChoice,
    productIds:Object.entries(company.products).filter(([,product]) => product.status==='launched').map(([id])=>id),
    staffIds:Object.entries(company.staff).filter(([,person])=>person.hired).map(([id])=>id),researchIds:[...company.completedResearchIds],grossMinor:company.lifetimeProductionGrossMinor};
  progress.viewedEndingIds=[progress.endingStyleChoice];progress.activeEndingTheme=progress.endingStyleChoice;
}
