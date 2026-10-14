import { ECONOMY, RESEARCH } from '../src/content/catalog';
import { getCompanyView, getProductRateMicroPerMinute, getUpgradeCostMinor, DEPARTMENT_IDS } from '../src/domain/company';
import type { DepartmentId } from '../src/domain/company-types';
import { advanceGame, companyContext, createGame, tickGame, type GameState, type PlayerIntent } from '../src/domain/game';
import { assertGameState } from '../src/domain/save-validation';
import { GROWTH_PROJECTS } from '../src/content/economy-v11';

export interface CampaignRouteStep { sequence: number; atSeconds: number; intent: PlayerIntent; resultCode: string }
export interface CampaignGateEvidence {
  id: string; atSeconds: number; grossMinor: string; cashMinor: string;
  departmentLevels: number[]; launchedProductIds: string[]; hiredStaffIds: string[]; completedResearchIds: string[];
}
export interface CampaignRouteReport {
  status: 'PASS'; seed: string; companySeconds: number; companyDays: number; elapsedWallMs: number;
  commandCount: number; simulatedSecondCount: number; initialCashMinor: string; tutorialGrantMinor: string;
  finalGrossMinor: string; finalOperatingNetMinor: string; finalCashMinor: string;
  completedMainQuestIds: string[]; approvedGateIds: string[]; chosenProductIds: string[]; chosenStaffIds: string[];
  researchClosureIds: string[]; flagshipContract: { id: string; quantityMicro: string; completedAt: number | null };
  forbiddenActions: { marketCommands: number; focusCommands: number; eventCommands: number; branchCommands: number; directEconomicStateWrites: 0 };
  gates: CampaignGateEvidence[]; strategy: string;
}
export interface CampaignRouteOptions { seed?: string; maximumCompanySeconds?: number; onProgress?: (message: string) => void; strategy?:'conservative'|'innovation'|'quality-portfolio'; onStage?:(state:GameState)=>void }

const CHOSEN_PRODUCTS = ['P01', 'P02', 'P04', 'P05', 'P07', 'P08', 'P10', 'P12'];
const CHOSEN_STAFF = ['S01', 'D01', 'O01', 'S02', 'D02', 'O02', 'S03', 'O03'];
const RE12_CLOSURE = ['RE01', 'RE02', 'RE03', 'RE04', 'RE06', 'RE07', 'RE08', 'RE09', 'RE10', 'RE12'];
const DEFAULT_SEED = '0123456789abcdef0123456789abcdef';

function ceilFraction(numerator: bigint, denominator: bigint): bigint { return (numerator + denominator - 1n) / denominator; }

/** Real playable commands and 1-second production only; no injected fixture money. */
export function verifyGreedyCampaignRoute(options: CampaignRouteOptions = {}): { state: GameState; report: CampaignRouteReport; journal: CampaignRouteStep[] } {
  const startWall = performance.now();
  const seed = options.seed ?? DEFAULT_SEED;
  const maximumSeconds = options.maximumCompanySeconds ?? 60 * 86_400;
  const strategy=options.strategy??'conservative';
  const chosenProducts=strategy==='conservative'?CHOSEN_PRODUCTS:['P01','P03','P04','P06','P07','P09','P11','P12'];
  const chosenStaff=strategy==='quality-portfolio'?['S01','D01','O01','S02','D03','O02','S03','O03']:CHOSEN_STAFF;
  let state = createGame(1000, seed, '00000000-0000-4000-8000-000000000201');
  const journal: CampaignRouteStep[] = [];
  const gates: CampaignGateEvidence[] = [];

  function advance(seconds: number): void {
    if (!Number.isSafeInteger(seconds) || seconds < 0 || state.company.companySeconds + seconds > maximumSeconds) throw new Error('The deterministic route exceeded its simulation limit.');
    let remaining = seconds;
    while (remaining > 0) {
      const chunk = Math.min(remaining, 86_400);
      state = advanceGame(state, chunk).state; remaining -= chunk;
      if (chunk === 86_400) options.onProgress?.(`Simulated ${state.company.companySeconds} company seconds; gross ${state.company.lifetimeProductionGrossMinor} minor.`);
    }
  }
  function send(intent: PlayerIntent): void {
    const sequence = journal.length + 1;
    const response = tickGame(state, [{ id: `campaign-route-${sequence}`, intent }]);
    const result = response.results[0]?.result;
    if (!result?.ok) throw new Error(`Command ${sequence} ${intent.type} rejected: ${result?.code} ${result?.message}`);
    state = response.state;
    journal.push({ sequence, atSeconds: state.company.companySeconds, intent, resultCode: result.code });
  }
  function waitCash(minimum: bigint): void {
    let tries = 0;
    while (state.company.cashMinor < minimum) {
      if (++tries > 100) throw new Error('Cash wait did not converge.');
      const rate = getCompanyView(state.company, companyContext(state)).netMinorPerMinute;
      if (rate.numerator <= 0n) throw new Error('The route cannot earn the required cash.');
      const seconds = ceilFraction((minimum - state.company.cashMinor) * 60n * rate.denominator, rate.numerator);
      advance(Number(seconds > 86_400n ? 86_400n : seconds) + 1);
    }
  }
  function waitGross(minimum: bigint): void {
    let tries = 0;
    while (state.company.lifetimeProductionGrossMinor < minimum) {
      if (++tries > 1000) throw new Error('Gross wait did not converge.');
      const rate = getCompanyView(state.company, companyContext(state)).grossMinorPerMinute;
      const seconds = ceilFraction((minimum - state.company.lifetimeProductionGrossMinor) * 60n * rate.denominator, rate.numerator);
      advance(Number(seconds > 86_400n ? 86_400n : seconds) + 1);
    }
  }
  function levels(target: number): void {
    while (DEPARTMENT_IDS.some(department => state.company.departments[department].level < target)) {
      const candidates = DEPARTMENT_IDS.filter(department => state.company.departments[department].level < target);
      const view = getCompanyView(state.company, companyContext(state));
      const department = [...candidates].sort((a, b) => {
        const capacityA = view.departments.find(item => item.id === a)!.capacityMicroWorkPerMinute;
        const capacityB = view.departments.find(item => item.id === b)!.capacityMicroWorkPerMinute;
        return capacityA < capacityB ? -1 : capacityA > capacityB ? 1 : DEPARTMENT_IDS.indexOf(a) - DEPARTMENT_IDS.indexOf(b);
      })[0]!;
      waitCash(getUpgradeCostMinor(state.company, department, undefined, companyContext(state)));
      send({ type: 'upgrade_department', payload: { department, targetLevel: state.company.departments[department].level + 1 } });
    }
  }
  function hire(ids: readonly string[]): void {
    for (const id of ids) {
      const definition = ECONOMY.staff.roles.find(person => person.id === id)!;
      if (state.company.staff[id]?.hired) continue;
      waitCash(BigInt(definition.hireCostMinor)); send({ type: 'hire_staff', payload: { staffId: id } });
    }
  }
  function placement(active: Readonly<Record<DepartmentId, readonly string[]>>, mentor: Partial<Record<DepartmentId, readonly string[]>> = {}): void {
    const placements = chosenStaff.filter(id => state.company.staff[id]?.hired).map(staffId => {
      const department = ECONOMY.staff.roles.find(person => person.id === staffId)!.department as DepartmentId;
      const activeSlot = active[department].indexOf(staffId); const mentorSlot = mentor[department]?.indexOf(staffId) ?? -1;
      return activeSlot >= 0 ? { staffId, placement: 'active', slot: activeSlot }
        : mentorSlot >= 0 ? { staffId, placement: 'mentor', slot: mentorSlot }
          : { staffId, placement: 'bench', slot: null };
    });
    send({ type: 'set_staff_placements', payload: { placements } });
  }
  function research(ids: readonly string[]): void {
    for (const id of ids) {
      if (state.company.completedResearchIds.includes(id)) continue;
      const definition = RESEARCH.research.find(item => item.id === id)!;
      waitCash(BigInt(definition.cost_c) * 100n); send({ type: 'start_research', payload: { researchId: id } });
      advance(state.company.researchJob!.dueAt - state.company.companySeconds);
      if (!state.company.completedResearchIds.includes(id)) throw new Error(`Research ${id} was not completed by its real due second.`);
    }
  }
  function develop(ids: readonly string[]): void {
    const isLaunched = (id: string): boolean => state.company.products[id]?.status === 'launched';
    for (const id of ids) {
      if (isLaunched(id)) continue;
      const definition = ECONOMY.products.find(item => item.id === id)!;
      waitCash(BigInt(definition.developmentFeeMinor)); send({ type: 'start_product', payload: { productId: id } });
      advance(state.company.productJob!.dueAt - state.company.companySeconds);
      if (!isLaunched(id)) throw new Error(`Product ${id} was not launched by its real due second.`);
    }
  }
  function gate(id: string): void {
    const definition = ECONOMY.gates.find(item => item.id === id)!;
    waitGross(BigInt(definition.lifetimeProductionGrossMinor)); waitCash(BigInt(definition.officeFeeMinor));
    send({ type: 'approve_gate', payload: { gateId: id } });
    assertGameState(state);
    gates.push({ id, atSeconds: state.company.companySeconds, grossMinor: state.company.lifetimeProductionGrossMinor.toString(), cashMinor: state.company.cashMinor.toString(),
      departmentLevels: DEPARTMENT_IDS.map(department => state.company.departments[department].level),
      launchedProductIds: Object.entries(state.company.products).filter(([, product]) => product.status === 'launched').map(([productId]) => productId),
      hiredStaffIds: Object.entries(state.company.staff).filter(([, person]) => person.hired).map(([staffId]) => staffId), completedResearchIds: [...state.company.completedResearchIds] });
    options.onProgress?.(`${id} approved at ${state.company.companySeconds} company seconds (${(state.company.companySeconds / 86_400).toFixed(3)} days).`);
    options.onStage?.(structuredClone(state));
  }

  send({ type: 'read_story', payload: { sceneId: 'STORY01', disposition: 'read' } });
  send({ type: 'confirm_name', payload: { name: '함께 남긴 약속' } });
  send({ type: 'hire_coordinator' });
  options.onStage?.(structuredClone(state));
  levels(2); gate('GATE02');

  levels(10);
  hire(chosenStaff.slice(0, 6).filter(id=>id!=='D03'));
  placement({ sales: ['S02'], development: ['D01'], delivery: ['O01'] });
  research(['RE01', 'RE02', 'RE03', 'RE04']); develop([chosenProducts[1]!]);
  if(strategy!=='conservative')send({type:'set_portfolio',payload:{portfolio:[{productId:chosenProducts[1],shareBps:10000}]}});
  send({ type: 'pin_goal', payload: { goalId: 'department:development:20' } });
  gate('GATE03');

  levels(20); hire(chosenStaff.filter(id=>!state.company.staff[id]?.hired));
  const matureActive = { sales: ['S01', 'S02'], development: ['D01', strategy==='quality-portfolio'?'D03':'D02'], delivery: ['O02', 'O03'] };
  placement(matureActive); research(['RE06']); develop([chosenProducts[2]!,chosenProducts[3]!]);
  if(strategy!=='conservative')send({type:'set_portfolio',payload:{portfolio:[{productId:chosenProducts[3],shareBps:10000}]}});
  for (const sceneId of ['N01', 'N02', 'N03']) send({ type: 'read_story', payload: { sceneId, disposition: 'read' } });
  send({ type: 'set_strategy', payload: { strategy: 'together' } }); gate('GATE04');

  levels(30); placement(matureActive, { sales: ['S03'], delivery: ['O01'] });
  research(['RE07', 'RE08', 'RE09']); develop([chosenProducts[4]!,chosenProducts[5]!]);
  if(strategy!=='conservative')send({type:'set_portfolio',payload:{portfolio:[{productId:chosenProducts[5],shareBps:10000}]}});
  send({ type: 'read_report', payload: { reportId: 'business-current' } }); gate('GATE05');

  levels(40); research(['RE10']); develop([chosenProducts[6]!]);
  if(strategy!=='conservative')send({type:'set_portfolio',payload:{portfolio:[{productId:chosenProducts[6],shareBps:10000}]}});
  send({ type: 'read_explainer', payload: { id: 'offline' } });
  send({ type: 'pin_goal', payload: { goalId: 'GR-RE12' } }); gate('GATE06');

  levels(50); research(['RE12']); develop(['P12']);
  send({ type: 'set_ending', payload: { endingId: 'E03' } });
  send({ type: 'set_portfolio', payload: { portfolio: [{ productId: 'P12', shareBps: 10_000 }] } });
  send({ type: 'accept_contract', payload: { contractId: 'K08' } });
  const contractDefinition = ECONOMY.contracts.definitions.find(contract => contract.id === 'K08')!;
  while (state.company.contracts.K08!.status !== 'completed') {
    const rate = getProductRateMicroPerMinute(state.company, 'P12', 10_000, companyContext(state));
    const remaining = BigInt(contractDefinition.targetQuantityMicro) - state.company.contracts.K08!.creditedQuantityMicro;
    const seconds = ceilFraction(remaining * 60n * rate.denominator, rate.numerator);
    advance(Number(seconds > 86_400n ? 86_400n : seconds) + 1);
  }
  if(strategy!=='conservative'){
    const projects=strategy==='quality-portfolio'?['PARTNER01','PARTNER02','PARTNER03']:['PARTNER01'];
    for(const id of projects){
      if(id==='PARTNER02')send({type:'set_portfolio',payload:{portfolio:[{productId:'P12',shareBps:7000},{productId:'P11',shareBps:3000}]}});
      if(id==='PARTNER03')send({type:'set_portfolio',payload:{portfolio:[{productId:'P12',shareBps:6000},{productId:'P11',shareBps:2000},{productId:'P07',shareBps:2000}]}});
      const def=GROWTH_PROJECTS.find(p=>p.id===id)!;waitCash(def.costMinor);send({type:'start_growth_project',payload:{projectId:id}});
      while(state.extension.projects[id]!.status!=='completed')advance(Math.max(60,def.durationSeconds-state.extension.projects[id]!.eligibleSeconds));
      assertGameState(state);
    }
  }
  gate('GATE07'); assertGameState(state);

  const questIds = Array.from({ length: 30 }, (_, index) => `Q${String(index + 1).padStart(2, '0')}`);
  if (!state.company.campaignCompleted || questIds.some(id => state.progress.goals[id]?.completedAt === null)) throw new Error('The route did not complete every original campaign quest.');
  const launched = Object.entries(state.company.products).filter(([, product]) => product.status === 'launched').map(([id]) => id);
  const hired = Object.entries(state.company.staff).filter(([, person]) => person.hired).map(([id]) => id);
  if (launched.length !== 8 || chosenProducts.some(id => !launched.includes(id)) || hired.length !== 8 || chosenStaff.some(id => !hired.includes(id))
    || state.company.completedResearchIds.length !== 10 || RE12_CLOSURE.some(id => !state.company.completedResearchIds.includes(id))) throw new Error('The route changed its chosen product, staff or minimum research closure.');
  const forbidden = { marketCommands: 0, focusCommands: 0, eventCommands: 0, branchCommands: 0, directEconomicStateWrites: 0 as const };
  for (const step of journal) {
    if (['market_order', 'practice_order', 'approve_budget', 'limit_order', 'withdraw_investment'].includes(step.intent.type)) forbidden.marketCommands++;
    if (step.intent.type === 'activate_focus') forbidden.focusCommands++;
    if (step.intent.type === 'event_action') forbidden.eventCommands++;
    if (step.intent.type === 'branch_action' || step.intent.type === 'ipo_action') forbidden.branchCommands++;
  }
  return { state, journal, report: { status: 'PASS', seed, companySeconds: state.company.companySeconds, companyDays: state.company.companySeconds / 86_400,
    elapsedWallMs: Math.round(performance.now() - startWall), commandCount: journal.length, simulatedSecondCount: state.company.companySeconds,
    initialCashMinor: (state.company.ledgerTotals.startup_capital ?? 0n).toString(), tutorialGrantMinor: (state.company.ledgerTotals.tutorial_grant ?? 0n).toString(),
    finalGrossMinor: state.company.lifetimeProductionGrossMinor.toString(), finalOperatingNetMinor: state.company.operatingNetMinor.toString(), finalCashMinor: state.company.cashMinor.toString(),
    completedMainQuestIds: questIds, approvedGateIds: [...state.company.approvedGateIds], chosenProductIds: launched, chosenStaffIds: hired, researchClosureIds: [...state.company.completedResearchIds],
    flagshipContract: { id: 'K08', quantityMicro: state.company.contracts.K08!.creditedQuantityMicro.toString(), completedAt: state.company.contracts.K08!.completedAt }, forbiddenActions: forbidden, gates,
    strategy: `${strategy}: deterministic non-optimal 1.1 route, original 200C + 40C only, eight chosen products/staff, minimum RE12 closure, real customer choices and capital spending. Company days describe this run, not a calendar completion promise.` } };
}
