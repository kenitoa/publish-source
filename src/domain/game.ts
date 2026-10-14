import { ECONOMY, RESEARCH, GOAL_BY_ID } from '../content/catalog';
import { MAIN_STORIES,RIVAL_STORIES,STAFF_STORIES,ENDING_STORIES } from '../content/story';
import { createCompanyState,settleCompanySecond,resolveCompanyCompletions,runCompanyAutomation,applyCompanyCommand,getCompanyView,getActiveSynergyIds,fractionToNumber } from './company';
import type { CompanyState,CompanyContext,CompanyCommand,DepartmentId,ProductId,StaffPlacement,PortfolioEntry } from './company-types';
import { createMarketState,advanceMarketBoundary,applyMarketCommand,MARKET_SYMBOLS } from './market';
import type { MarketState,MarketCommand,MarketSymbol,QuoteIdentity } from './market';
import { createMetaState,settleMetaSecond,resolveMetaCompletions,advanceMetaBoundary,runMetaAutomation,applyMetaCommand,knowledgeCompanyContext,branchSettlementPreview } from './meta';
import type { MetaState,MetaCommand } from './meta';
import { createEventState,applyEventCommand,EVENT_IDS } from './event';
import type { EventState,EventCommand,EventId,EventLayout,EventDepartment,EventCard } from './event';
import { createProgress,evaluateProgress,completedQuestIds,claimGoal,pinGoal,makeCompletionSnapshot,goalStatus,companyObservations } from './progress';
import type { ProgressState,GoalObservations,EndingId } from './progress';
import type { ClockState } from './clock';
import { shouldEvaluateProgress } from './progress-schedule';
import { createEconomyExtension, economyContext, recordEconomySecond, startGrowthProject, type EconomyExtension } from './economy-extension';
import { CUSTOMER_SEGMENTS, GROWTH_PROJECTS } from '../content/economy-v11';

class InputError extends Error {}

export interface PlayerIntent {type:string;payload?:Record<string,unknown>}
export interface GameCommand {id:string;intent:PlayerIntent}
export interface GameResult {ok:boolean;code:string;message:string}
export interface ResumeReport {
  id:string; wallGapMs:number; recognizedSeconds:number; discardedSeconds:number;
  grossMinor:bigint; operatingNetMinor:bigint; cashChangeMinor:bigint;
  marketCashChangeMinor:bigint; completedIds:string[]; acknowledged:boolean;
}
export interface GameState {
  schemaVersion:2;economyVersion:'1.1';contentVersion:'1.1';lineageId:string;
  revision:number;clock:ClockState;company:CompanyState;market:MarketState;meta:MetaState;
  events:EventState;progress:ProgressState;resumeReport:ResumeReport|null;
  commandReceipts:Record<string,{signature:string;result:GameResult}>;
  extension:EconomyExtension;
}
export interface GameTick {state:GameState;results:{id:string;result:GameResult}[];completedIds:string[]}
export type LegacyGameState = Omit<GameState,'schemaVersion'|'economyVersion'|'contentVersion'|'extension'|'progress'> & {
  schemaVersion:1;economyVersion:'1.0';contentVersion:'1.0';progress:Omit<ProgressState,'settings'> & {settings:Omit<ProgressState['settings'],'musicVolume'|'effectsVolume'|'storyAutoAdvance'|'quickMenuIds'>};
};

export function createGame(nowMs:number,seed?:string,lineageId=crypto.randomUUID()):GameState {
  const company=createCompanyState({id:`${lineageId}:main`});
  const state:GameState={schemaVersion:2,economyVersion:'1.1',contentVersion:'1.1',lineageId,revision:0,
    clock:{wallAnchorMs:nowMs,simulationSeconds:0},company,market:createMarketState(seed),meta:createMetaState(company),events:createEventState(),progress:createProgress(),resumeReport:null,commandReceipts:{},extension:createEconomyExtension(company)};
  evaluateProgress(state.progress,company,getCompanyView(company),gameObservations(state));
  return state;
}
export function companyContext(state:GameState):CompanyContext {
  if(!Object.hasOwn(state,'extension'))return {...knowledgeCompanyContext(state.meta),completedQuestIds:completedQuestIds(state.progress)};
  return {...knowledgeCompanyContext(state.meta),...economyContext(state.company,state.extension),completedQuestIds:completedQuestIds(state.progress)};
}
function signature(intent:PlayerIntent):string {
  return JSON.stringify(intent,(_key,item:unknown)=>typeof item==='bigint'?{integer:item.toString()}:item);
}
function record(value:unknown):Record<string,unknown> {
  if(value===null || typeof value!=='object' || Array.isArray(value))throw new InputError('입력 내용이 올바르지 않습니다.');
  return value as Record<string,unknown>;
}
function text(payload:Record<string,unknown>,key:string,max=120):string {
  const value=payload[key];if(typeof value!=='string'||value.length<1||value.length>max)throw new InputError('입력 항목을 다시 확인해 주세요.');return value;
}
function integer(payload:Record<string,unknown>,key:string,min=0,max=Number.MAX_SAFE_INTEGER):number {
  const value=payload[key];if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min||value>max)throw new InputError('정수 범위의 입력이 필요합니다.');return value;
}
function exact(payload:Record<string,unknown>,key:string,min=0n,max=10n**40n):bigint {
  const value=payload[key];
  if(typeof value!=='string'||!/^\d{1,40}$/.test(value))throw new InputError('소수 없는 최소단위 금액이나 수량을 입력해 주세요.');
  const result=BigInt(value);if(result<min||result>max)throw new InputError('입력 값이 허용 범위를 벗어났습니다.');return result;
}
function department(payload:Record<string,unknown>):DepartmentId {
  const value=text(payload,'department');if(value!=='sales'&&value!=='development'&&value!=='delivery')throw new InputError('부서를 선택해 주세요.');return value;
}
function symbol(payload:Record<string,unknown>):MarketSymbol {
  const value=text(payload,'symbol');if(!MARKET_SYMBOLS.some(item=>item===value))throw new InputError('종목을 찾을 수 없습니다.');return value as MarketSymbol;
}
function product(payload:Record<string,unknown>):ProductId {
  const value=text(payload,'productId');if(!ECONOMY.products.some(item=>item.id===value))throw new InputError('제품을 찾을 수 없습니다.');return value as ProductId;
}
function disposition(payload:Record<string,unknown>):'read'|'skipped' {
  const value=payload.disposition??'read';if(value==='READ')return 'read';if(value==='SKIPPED')return 'skipped';if(value!=='read'&&value!=='skipped')throw new InputError('읽기 상태를 확인해 주세요.');return value;
}

export function parseCompanyCommand(type:string,payload:Record<string,unknown>,id:string):CompanyCommand|null {
  switch(type) {
    case 'claim_onboarding_grant':return {type,id};
    case 'hire_coordinator':return {type,id};
    case 'hire_staff':return {type,id,staffId:text(payload,'staffId')};
    case 'upgrade_department':return {type,id,department:department(payload),targetLevel:integer(payload,'targetLevel',1,50),...(payload.expectedCostMinor===undefined?{}:{expectedCostMinor:exact(payload,'expectedCostMinor')})};
    case 'set_staff_placements': {
      if(!Array.isArray(payload.placements)||payload.placements.length>12)throw new InputError('직원 배치를 확인해 주세요.');
      const placements=payload.placements.map((item:unknown)=>{
        const value=record(item);const placement=value.placement;
        if(placement!=='active'&&placement!=='mentor'&&placement!=='bench')throw new InputError('배치 종류를 확인해 주세요.');
        return {staffId:text(value,'staffId'),placement:placement as StaffPlacement,slot:placement==='bench'?null:integer(value,'slot',0,1)};
      });return {type,id,placements};
    }
    case 'set_portfolio': {
      if(!Array.isArray(payload.portfolio)||payload.portfolio.length<1||payload.portfolio.length>3)throw new InputError('제품 배분을 확인해 주세요.');
      const portfolio:PortfolioEntry[]=payload.portfolio.map((item:unknown)=>{const value=record(item);return {productId:product(value),shareBps:integer(value,'shareBps',0,10000)};});
      return {type,id,portfolio};
    }
    case 'start_product':case 'queue_product':case 'cancel_queued_product':return {type,id,productId:product(payload)};
    case 'start_research':case 'queue_research':case 'cancel_queued_research':return {type,id,researchId:text(payload,'researchId')};
    case 'cancel_research':return {type,id};
    case 'accept_contract':case 'cancel_contract':return {type,id,contractId:text(payload,'contractId')};
    case 'replace_contract':return {type,id,oldContractId:text(payload,'oldContractId'),newContractId:text(payload,'newContractId')};
    case 'set_upgrade_reservation':return {type,id,department:department(payload),targetLevel:integer(payload,'targetLevel',1,50),budgetMinor:exact(payload,'budgetMinor'),userCashFloorMinor:exact(payload,'userCashFloorMinor'),active:payload.active!==false};
    case 'pause_upgrade_reservation':case 'activate_focus':return {type,id};
    case 'approve_gate':return {type,id,gateId:text(payload,'gateId')};
    default:return null;
  }
}
function parseMarketCommand(type:string,payload:Record<string,unknown>,id:string):MarketCommand|null {
  switch(type) {
    case 'approve_budget':return {type:'approve-budget',id,budgetMinor:exact(payload,'budgetMinor'),recharge:payload.recharge===true};
    case 'withdraw_investment':return {type:'withdraw',id,amountMinor:exact(payload,'amountMinor',1n)};
    case 'practice_reset':return {type:'reset-practice',id};
    case 'read_stock_intro':return {type:'read-introduction',id,symbol:symbol(payload),disposition:disposition(payload)==='read'?'READ':'SKIPPED'};
    case 'market_order':case 'practice_order': {
      const side=payload.side;if(side!=='BUY'&&side!=='SELL')throw new InputError('매수 또는 매도를 선택해 주세요.');
      if(payload.kind==='limit') {
        const expiry=integer(payload,'expiryTicks');if(expiry!==16&&expiry!==48&&expiry!==96)throw new InputError('지정가 만료기간을 선택해 주세요.');
        return {type:'limit-order',id,practice:type==='practice_order',symbol:symbol(payload),side,quantity:exact(payload,'quantity',1n,9007199254740991n),limitPriceMinor:exact(payload,'limitPriceMinor',10n,1000000n),expiryTicks:expiry};
      }
      const raw=record(payload.quote);const quote:QuoteIdentity={ruleVersion:text(raw,'ruleVersion'),tick:integer(raw,'tick'),snapshotRevision:integer(raw,'snapshotRevision')};
      return {type:'market-order',id,practice:type==='practice_order',symbol:symbol(payload),side,quantity:exact(payload,'quantity',1n,9007199254740991n),quote};
    }
    case 'limit_order': {
      const side=payload.side;if(side!=='BUY'&&side!=='SELL')throw new InputError('매수 또는 매도를 선택해 주세요.');
      const expiry=integer(payload,'expiryTicks');if(expiry!==16&&expiry!==48&&expiry!==96)throw new InputError('지정가 만료기간을 선택해 주세요.');
      return {type:'limit-order',id,practice:payload.practice===true,symbol:symbol(payload),side,quantity:exact(payload,'quantity',1n,9007199254740991n),limitPriceMinor:exact(payload,'limitPriceMinor',10n,1000000n),expiryTicks:expiry};
    }
    case 'cancel_order':return {type:'cancel-order',id,practice:payload.practice===true,orderId:text(payload,'orderId',200)};
    default:return null;
  }
}
function eventId(payload:Record<string,unknown>):EventId {
  const value=text(payload,'eventId');if(!EVENT_IDS.some(item=>item===value))throw new InputError('프로젝트를 찾을 수 없습니다.');return value as EventId;
}
function eventLayout(value:unknown):EventLayout {
  const raw=record(value);const layout:EventLayout={guide:null,maker:null,connector:null};
  if(Object.keys(raw).length!==3)throw new InputError('프로젝트 카드 배치를 확인해 주세요.');
  for(const card of ['guide','maker','connector'] as EventCard[]) {
    const target=raw[card];if(target!==null&&target!=='sales'&&target!=='development'&&target!=='delivery')throw new InputError('프로젝트 부서를 확인해 주세요.');layout[card]=target as EventDepartment|null;
  }return layout;
}
function parseEventCommand(payload:Record<string,unknown>):EventCommand {
  const raw=record(payload.command);const type=text(raw,'type');
  switch(type) {
    case 'start':case 'restart':case 'claim':return {type,eventId:eventId(raw)};
    case 'pause':case 'save':return {type};
    case 'upgrade':return {type,department:department(raw)};
    case 'compare':return raw.layout===undefined?{type}:{type,layout:eventLayout(raw.layout)};
    case 'apply-layout':return {type,layout:eventLayout(raw.layout)};
    case 'apply-product': {
      const goal=raw.goal;const selected=raw.product;if(goal!=='result'&&goal!=='count'||selected!=='A'&&selected!=='B'&&selected!=='C')throw new InputError('프로젝트 제품과 목표를 선택해 주세요.');return {type,goal,product:selected};
    }
    default:throw new InputError('지원하지 않는 프로젝트 행동입니다.');
  }
}
function parseMetaCommand(payload:Record<string,unknown>,id:string):MetaCommand {
  const raw=record(payload.command);const type=text(raw,'type');
  switch(type) {
    case 'start-branch':case 'switch-branch-condition': {
      const condition=raw.condition;if(condition!=='fast'&&condition!=='stable')throw new InputError('지사 운영 조건을 선택해 주세요.');
      return type==='start-branch'?{type,id,condition}:{type,id,condition,confirmCancel:raw.confirmCancel===true};
    }
    case 'abandon-branch':return {type,id,confirmed:raw.confirmed===true};
    case 'settle-branch':case 'confirm-ipo-tutorial':case 'create-ipo-quote':return {type,id};
    case 'branch-command': {
      const nested=record(raw.command);const nestedType=text(nested,'type');
      const command=parseCompanyCommand(nestedType,nested,`${id}:branch`);if(!command)throw new InputError('지원하지 않는 지사 경영 행동입니다.');return {type,id,command};
    }
    case 'allocate-knowledge':return {type,id,productionPoints:integer(raw,'productionPoints',0,10),purchasePoints:integer(raw,'purchasePoints',0,10)};
    case 'issue-ipo':return {type,id,newShares:exact(raw,'newShares',1n,250n),quoteId:text(raw,'quoteId',200)};
    case 'set-dividend-policy': {const payout=integer(raw,'payoutBps');if(payout!==0&&payout!==1000)throw new InputError('배당 정책을 선택해 주세요.');return {type,id,payoutBps:payout};}
    default:throw new InputError('지원하지 않는 그룹 행동입니다.');
  }
}

export function gameObservations(state:GameState):GoalObservations {
  const archived=state.extension?.history.checkpoint;
  const account=state.market.realAccount;
  const trades=account.ledger.filter(entry=>entry.kind==='BUY'||entry.kind==='SELL');
  const bought=new Set<string>(archived?.market.real.boughtSymbols??[]);let pairs=archived?.market.real.buySellPairs??0;
  for(const trade of trades){if(trade.kind==='BUY'&&trade.symbol)bought.add(trade.symbol);if(trade.kind==='SELL'&&trade.symbol&&bought.has(trade.symbol))pairs+=1;}
  const completedBranch=state.meta.branchHistory.filter(run=>run.status==='SETTLED');
  const values:GoalObservations={
    sameIssuerConfirmedBuyThenSellPairs:pairs,
    positiveNpcDividendPayoutCount:(archived?.market.real.dividendCount??0)+account.ledger.filter(entry=>entry.kind==='DIVIDEND'&&entry.amountMinor>0n).length,
    allSixIssuerIntroductionDispositionCount:Object.keys(state.market.introductionDispositions).length,
    simultaneouslyOwnedPositiveQuantitySymbols:Object.values(account.holdings).filter(holding=>holding.quantity>0n).length,
    confirmedRealBuyFillCount:(archived?.market.real.buyCount??0)+trades.filter(entry=>entry.kind==='BUY').length,
    confirmedRealSellFillCount:(archived?.market.real.sellCount??0)+trades.filter(entry=>entry.kind==='SELL').length,
    completedBranchRunCount:(archived?.meta.settledBranchCount??0)+completedBranch.length,settledBranchRunCount:(archived?.meta.settledBranchCount??0)+completedBranch.length,
    createdBranchRunCount:(archived?.meta.branchCount??0)+state.meta.branchHistory.length+(state.meta.branch?1:0),
    paidKnowledgeTotal:state.meta.knowledge.paidKnowledgeTotal,
    allocatedKnowledgePointCount:state.meta.knowledge.productionPoints+state.meta.knowledge.purchasePoints,
    consecutiveProfitableCompanyPeriods:state.meta.consecutiveProfitableCompanyPeriods,
    ipoDisclosureTutorialComplete:state.meta.ipo.tutorialCompleted,
    confirmedPlayerCompanyIssuanceCount:state.meta.ipo.status==='LISTED'?1:0,
    postIpoCompanyDisclosureCount:(archived?.meta.disclosureCount??0)+state.meta.ipo.disclosures.length,
    reserveMinor:getCompanyView(state.company,companyContext(state)).reserveMinor,
    namedSynergyActiveCountAtConfirmedPlacement:getActiveSynergyIds(state.company).length,
    successfulPaidDepartmentReservationUpgradeCount:state.company.successfulPaidReservationUpgradeCount,
  };
  // Preserve learning confirmations separately from actual financial facts.
  values['learning.readPublicIssuerDisclosureCount']=Array.isArray(state.progress.facts.publicStockReportReadIds)?state.progress.facts.publicStockReportReadIds.length:0;
  if(state.meta.branch){
    const company=state.meta.branch.company;const preview=branchSettlementPreview(state.meta.branch);
    values['branch_run:departments.minimumLevel']=Math.min(...Object.values(company.departments).map(item=>item.level));
    values['branch_run:completedRepresentativeBck03Count']=company.contracts.BCK03?.completedCount??0;
    values['branch_run:eligibleNormalOperatingProfitMinor']=preview.eligibleProfitMinor;
  }
  for(const id of EVENT_IDS){
    const project=state.events.projects[id];const scope=`event_run:${id}:`;
    values[scope+'sandbox.minimumDepartmentCapacity']=Math.min(...Object.values(project.capacity));
    values[scope+'comparisonSeen']=project.comparisonSeen;
    values[scope+'validDifferentFullLayoutComparisonSeen']=project.comparisonSeen;
    values[scope+'goalSuccessIds']=project.goalSuccessIds;
    values[scope+'finalLayoutSaved']=project.status==='COMPLETED'||project.status==='ARCHIVED';
    values[scope+'finalRecordSaved']=project.status==='COMPLETED'||project.status==='ARCHIVED';
  }
  return values;
}

const reviewFacts:Record<string,string>={
  'IN-002':'learning.samePriceRoundTripFeeExampleAcknowledged',
  'IN-003':'learning.reserveAndInitialBudgetExampleAcknowledged',
  'IN-008':'learning.limitReservationCancelExpiryExampleAcknowledged',
  'IN-009':'learning.dividendExDividendExampleAcknowledged',
  'LG-001':'learning.campaignRecollectionAcknowledged',
  'LG-002':'learning.branchAssetBoundaryAcknowledged',
  'LG-006':'learning.knowledgeStatementAcknowledged',
  'LG-010':'learning.postIpoDisclosureAcknowledged',
  'OP-BOTTLENECK':'bottleneckComparisonReviewed',
  'OP-QUALITY':'qualityEligibilityExplanationReviewed',
};
function reviewGoal(state:GameState,payload:Record<string,unknown>):GameResult {
  const id=text(payload,'goalId');const action=text(payload,'actionId');
  if(action!=='review'||!GOAL_BY_ID.has(id))return {ok:false,code:'INVALID_LEARNING_ACTION',message:'목표에 맞는 실제 행동을 선택해 주세요.'};
  if(id.startsWith('OV-')&&state.progress.planId<1)return {ok:false,code:'PLAN_REQUIRED',message:'먼저 다음 목표를 하나 골라 고정하고 저장해 주세요.'};
  const definition=GOAL_BY_ID.get(id)!;
  const observations={...companyObservations(state.company,getCompanyView(state.company,companyContext(state)),state.progress),...gameObservations(state)};
  if(goalStatus(definition,state.progress,state.company,observations)==='LOCKED')return {ok:false,code:'GOAL_LOCKED',message:'선행 목표와 해금 조건을 먼저 확인해 주세요. 설명 미리보기는 기록을 바꾸지 않습니다.'};
  if(id==='LG-010'&&state.meta.ipo.disclosures.length<1)return {ok:false,code:'DISCLOSURE_REQUIRED',message:'첫 상장 후 공시가 나온 뒤 실제 보고서를 확인해 주세요.'};
  if(reviewFacts[id]){state.progress.facts[reviewFacts[id]]=true;return {ok:true,code:'REVIEWED',message:'학습 내용을 확인했습니다. 실제 거래나 완료 사실을 대신하지 않습니다.'};}
  if(id==='IN-001'){state.progress.facts['learning.practiceAccountOpened']=true;return {ok:true,code:'PRACTICE_OPENED',message:'회사와 분리된 연습 계좌를 확인했습니다.'};}
  if(id==='IN-005'){
    state.progress.facts['learning.budgetChoiceDisposition']='declined';return {ok:true,code:'BUDGET_DECLINED',message:'이번에는 본업을 유지하기로 기록했습니다. 자동 입금은 없습니다.'};
  }
  if(id==='IN-010'){state.progress.facts['learning.investmentReportAcknowledgementRoute']='worked_example';return {ok:true,code:'EXAMPLE_REVIEWED',message:'투자 복귀 보고 예시를 확인했습니다.'};}
  if(id==='OV-001'){
    if(state.progress.planId<1)return {ok:false,code:'PLAN_REQUIRED',message:'먼저 다음 목표를 하나 골라 고정해 주세요.'};
    const action=typeof payload.nextAction==='string'?payload.nextAction.trim():state.extension.plan?.nextAction;
    const blocked=typeof payload.blockedReason==='string'?payload.blockedReason.trim():'';
    if(!action||action.length>300||blocked.length>300)return {ok:false,code:'CONCRETE_PLAN_REQUIRED',message:'다음에 할 실제 행동을 1~300자로 적어 주세요. 막힌 이유도 함께 남길 수 있습니다.'};
    const previousPlan=state.extension.plan;
    state.extension={...state.extension,plan:previousPlan?{...previousPlan,nextAction:action,blockedReason:blocked}:{planId:state.progress.planId,atSeconds:state.company.companySeconds,nextAction:action,blockedReason:blocked,comparedProductIds:[],beforeNet:null,afterNet:null,comparisonAtSeconds:null,beforePortfolio:[],beforeConfiguration:null}};
    state.progress.sessionFacts['plan.targetDefined']=true;state.progress.sessionFacts['plan.nextActionConfirmed']=true;state.progress.sessionFacts['plan.saved']=true;
  }else if(id==='OV-002'){
    if(Object.values(state.company.products).filter(item=>item.status==='launched').length<2)return {ok:false,code:'MORE_PRODUCTS_REQUIRED',message:'비교할 제품을 두 개 이상 출시하고 제품 화면에서 조건을 확인해 주세요.'};
    const ids=payload.productIds;
    if(!Array.isArray(ids)||ids.length<2||ids.length>3||new Set(ids).size!==ids.length||ids.some(item=>typeof item!=='string'||state.company.products[item]?.status!=='launched'))return {ok:false,code:'CONCRETE_COMPARISON_REQUIRED',message:'실제 출시한 서로 다른 제품 2~3개를 선택해 비교해 주세요.'};
    const plan=state.extension.plan??{planId:state.progress.planId,atSeconds:state.company.companySeconds,nextAction:'선택한 제품의 순수익과 병목 비교',blockedReason:'',comparedProductIds:[],beforeNet:null,afterNet:null,comparisonAtSeconds:null,beforePortfolio:[],beforeConfiguration:null};
    state.extension={...state.extension,plan:{...plan,comparedProductIds:ids as ProductId[],comparisonAtSeconds:state.company.companySeconds}};
    state.progress.sessionFacts['plan.distinctProductComparisons']=ids.length;state.progress.sessionFacts['plan.comparisonBasisSaved']=true;
  }else if(id==='OV-003'){
    const pinned=state.progress.pinnedGoalId??'';
    const candidate=pinned.startsWith('GR-')?pinned.slice(3):pinned.startsWith('GP-')?pinned.slice(3):null;
    if(!candidate)return {ok:false,code:'JOB_PLAN_REQUIRED',message:'계획할 연구나 제품 목표를 하나 골라 고정해 주세요.'};
    const research=RESEARCH.research.find(item=>item.id===candidate);const product=ECONOMY.products.find(item=>item.id===candidate);
    const job=research?state.company.researchJob:state.company.productJob;
    const started=job?.entityId===candidate;
    const done=research?state.company.completedResearchIds.includes(candidate):state.company.products[candidate]?.status==='launched';
    const blocked=research?state.company.officeStage<research.office||research.requires.some(item=>!state.company.completedResearchIds.includes(item))||state.company.cashMinor<BigInt(research.cost_c)*100n||job!==null:
      product?state.company.officeStage<product.unlockStage||product.prerequisiteResearchIds.some(item=>!state.company.completedResearchIds.includes(item))||state.company.cashMinor<BigInt(product.developmentFeeMinor)||job!==null:false;
    if(done||(!started&&!blocked))return {ok:false,code:'START_OR_BLOCKED_PLAN_REQUIRED',message:done?'이미 완료된 작업입니다. 다음 연구나 제품을 골라 주세요.':'작업 조건이 준비됐습니다. 연결 화면에서 실제 작업을 시작한 뒤 계획을 확인해 주세요.'};
    state.progress.sessionFacts['plan.jobCandidateSaved']=true;state.progress.sessionFacts['plan.startOrBlockedPlanRecorded']=true;
  }else if(id==='OV-004'){
    if(!state.resumeReport?.acknowledged||state.progress.planId<1)return {ok:false,code:'RETURN_PLAN_REQUIRED',message:'복귀 보고서를 확인하고 다음 목표를 저장해 주세요.'};
    state.progress.sessionFacts['plan.reportAcknowledged']=true;state.progress.sessionFacts['plan.remainingGoalReviewed']=true;state.progress.sessionFacts['plan.nextPlanSaved']=true;
  }else if(id==='OV-005'){
    const exactNet=getCompanyView(state.company,companyContext(state)).netMinorPerMinute;const net=fractionToNumber(exactNet);
    const configuration=signature({type:'operating-configuration',payload:{departments:state.company.departments,placements:Object.fromEntries(Object.entries(state.company.staff).map(([key,p])=>[key,{hired:p.hired,placement:p.placement,slot:p.slot}])),portfolio:state.company.portfolio,research:state.company.completedResearchIds,customer:state.extension.customerSegment,projects:Object.fromEntries(Object.entries(state.extension.projects).map(([key,p])=>[key,p.status]))}});
    const plan=state.extension.plan??{planId:state.progress.planId,atSeconds:state.company.companySeconds,nextAction:'운영 변경 전후 순수익 비교',blockedReason:'',comparedProductIds:[],beforeNet:null,afterNet:null,comparisonAtSeconds:null,beforePortfolio:[],beforeConfiguration:null};
    if(plan.beforeNet===null){state.extension={...state.extension,plan:{...plan,beforeNet:exactNet,beforePortfolio:state.company.portfolio.map(p=>({...p})),beforeConfiguration:configuration}};state.progress.sessionBaselineNet=net;state.progress.sessionFacts['plan.beforeSnapshotSaved']=true;return {ok:true,code:'BASELINE_SAVED',message:'현재 수익과 배분을 저장했습니다. 실제 운영 선택을 바꾼 뒤 비교해 주세요.'};}
    if(plan.beforeConfiguration===configuration)return {ok:false,code:'OPERATING_CHANGE_REQUIRED',message:'배분·배치·연구·부서·고객군 중 실제 운영 선택을 바꾼 뒤 비교해 주세요.'};
    state.extension={...state.extension,plan:{...plan,afterNet:exactNet,comparisonAtSeconds:state.company.companySeconds}};
    state.progress.sessionFacts['plan.afterSnapshotSaved']=true;
    const difference=exactNet.numerator*plan.beforeNet.denominator-plan.beforeNet.numerator*exactNet.denominator;
    state.progress.sessionFacts['plan.comparisonConclusion']=difference>0n?'better':difference<0n?'worse':'same';
  }else return {ok:false,code:'ACTUAL_ACTION_REQUIRED',message:'이 목표는 실제 행동이 필요합니다. 연결된 화면에서 진행해 주세요.'};
  return {ok:true,code:'PLAN_RECORDED',message:'개인 계획을 기록했습니다. 제품 출시나 연구 완료 조건은 그대로입니다.'};
}

function applyIntentToMutable(state:GameState,command:GameCommand):GameResult {
  const {type}=command.intent;const payload=command.intent.payload??{};const id=command.id;
  const companyCommand=parseCompanyCommand(type,payload,id);
  if(companyCommand){
    if(type==='claim_onboarding_grant')state.progress.scenes.STORY01='read';
    const applied=applyCompanyCommand(state.company,companyCommand,companyContext(state));state.company=applied.state;
    if(applied.result.ok){
      if(type==='set_staff_placements')state.progress.facts.staffPlacementConfirmed=true;
      if(type==='set_portfolio')state.progress.facts.portfolioConfirmed=true;
    }return applied.result;
  }
  const marketCommand=parseMarketCommand(type,payload,id);
  if(marketCommand){
    const applied=applyMarketCommand(state.market,state.company,marketCommand,{companyContext:companyContext(state)});state.market=applied.state;state.company=applied.company;
    if(applied.result.ok){
      if(type==='approve_budget')state.progress.facts['learning.budgetChoiceDisposition']='approved';
      if(type==='read_stock_intro'&&disposition(payload)==='read'){
        const prior=state.progress.facts.publicStockReportReadIds;state.progress.facts.publicStockReportReadIds=[...new Set([...(Array.isArray(prior)?prior:[]),symbol(payload)])];
      }
    }return applied.result;
  }
  switch(type){
    case 'tutorial_skip': {
      state.progress.scenes.STORY01='skipped';state.progress.companyNameConfirmed=true;
      let applied=applyCompanyCommand(state.company,{type:'claim_onboarding_grant',id:id+':grant'},companyContext(state));state.company=applied.state;
      if(!applied.result.ok)return applied.result;
      if(!state.company.coordinatorHired){applied=applyCompanyCommand(state.company,{type:'hire_coordinator',id:id+':coordinator'},companyContext(state));state.company=applied.state;}
      return applied.result;
    }
    case 'confirm_name': {
      const name=typeof payload.name==='string'?payload.name.trim():state.progress.companyName;
      const length=Array.from(new Intl.Segmenter('ko',{granularity:'grapheme'}).segment(name)).length;
      if(length<1||length>20||Array.from(name).some(character=>{const code=character.codePointAt(0)??0;return code<=31||code===127;}))return {ok:false,code:'INVALID_NAME',message:'회사 이름은 제어문자 없이 1~20개 표시문자로 입력해 주세요.'};
      state.progress.companyName=name;state.progress.companyNameConfirmed=true;break;
    }
    case 'claim_quest':case 'claim_achievement': {
      const goalId=typeof payload.goalId==='string'?payload.goalId:text(payload,'id');return {...claimGoal(state.progress,goalId),code:'GOAL_REWARD'};
    }
    case 'pin_goal': {const goalId=typeof payload.goalId==='string'?payload.goalId:text(payload,'id');const result=pinGoal(state.progress,goalId,state.company.companySeconds);if(result.ok)state.extension={...state.extension,plan:null};return {...result,code:'GOAL_PINNED'};}
    case 'set_strategy': {
      const strategy=payload.strategy??payload.value;if(strategy!=='speed'&&strategy!=='quality'&&strategy!=='together')throw new InputError('회사 운영 선호를 선택해 주세요.');
      state.progress.strategyPreference=strategy;break;
    }
    case 'set_ending': {
      if(state.company.campaignCompleted)return {ok:false,code:'COMPLETION_LOCKED',message:'첫 완주의 선택은 기록에 보존됩니다. 기록관에서 다른 결말을 볼 수 있습니다.'};
      const ending=payload.endingId??payload.value;if(ending!=='E01'&&ending!=='E02'&&ending!=='E03')throw new InputError('결말을 선택해 주세요.');state.progress.endingStyleChoice=ending;break;
    }
    case 'read_story': {
      const sceneId=text(payload,'sceneId');const scene=[...MAIN_STORIES,...RIVAL_STORIES,...STAFF_STORIES,...ENDING_STORIES].find(item=>item.id===sceneId);
      if(!scene||!storyUnlocked(state,sceneId))return {ok:false,code:'STORY_LOCKED',message:'회사의 다음 이야기가 열리면 읽을 수 있습니다.'};
      state.progress.scenes[sceneId]=disposition(payload);
      if(ENDING_STORIES.some(item=>item.id===sceneId))state.progress.viewedEndingIds=[...new Set([...state.progress.viewedEndingIds,sceneId as EndingId])];
      if(sceneId==='STORY01'&&!state.company.onboardingGrantRecorded){const applied=applyCompanyCommand(state.company,{type:'claim_onboarding_grant',id:id+':grant'},companyContext(state));state.company=applied.state;return applied.result;}
      break;
    }
    case 'view_ending':case 'set_theme': {
      if(type==='set_theme'&&payload.theme==='default'){state.progress.activeEndingTheme=null;break;}
      const ending=payload.endingId??payload.theme;if(ending!=='E01'&&ending!=='E02'&&ending!=='E03')throw new InputError('결말 테마를 선택해 주세요.');
      if(!state.company.campaignCompleted)return {ok:false,code:'CAMPAIGN_REQUIRED',message:'회사 완주 이후에 결말 기록을 볼 수 있습니다.'};
      if(type==='set_theme'&&!state.progress.viewedEndingIds.includes(ending))return {ok:false,code:'THEME_NOT_OWNED',message:'기록관에서 이 결말을 확인하면 같은 가치의 무료 테마가 열립니다.'};
      if(type==='view_ending')state.progress.viewedEndingIds=[...new Set([...state.progress.viewedEndingIds,ending as EndingId])];state.progress.activeEndingTheme=ending;break;
    }
    case 'read_report': {
      const reportId=text(payload,'reportId',200);
      if(reportId==='business-current')state.progress.facts.businessReportCalculationExpanded=true;
      else if(state.resumeReport?.id===reportId){state.resumeReport.acknowledged=true;state.progress.facts.acknowledgedResumeReportWallGapMs=state.resumeReport.wallGapMs;state.progress.facts.resumeReportSettlementSucceeded=true;}
      else if(reportId==='investment-current')state.progress.facts['learning.investmentReportAcknowledgementRoute']='actual_report';
      else if(state.progress.planId>0&&reportId===`plan-${state.progress.planId}`){ /* Reading a report does not complete another plan action. */ }
      else if(state.meta.ipo.disclosures.some(disclosure=>reportId===`own-period-${disclosure.periodId}`))state.progress.facts['learning.postIpoDisclosureAcknowledged']=true;
      else if(state.meta.branchHistory.some(branch=>reportId===`branch-${branch.id}`)||state.meta.companyPeriods.some(period=>reportId===`company-period-${period.id}`)){ /* Actual branch/operating records, not a worked example. */ }
      else return {ok:false,code:'REPORT_NOT_FOUND',message:'확인할 보고서를 찾을 수 없습니다.'};
      {const prior=state.progress.facts.readReportIds;state.progress.facts.readReportIds=[...new Set([...Array.isArray(prior)?prior:[],reportId])].slice(-100);}
      break;
    }
    case 'read_explainer': {
      const explainer=text(payload,'id');const mapping:Record<string,string>={offline:'offlineRulesExplanationConfirmed',bottleneck:'bottleneckComparisonReviewed',quality:'qualityEligibilityExplanationReviewed',fees:'learning.samePriceRoundTripFeeExampleAcknowledged',budget:'learning.reserveAndInitialBudgetExampleAcknowledged',dividends:'learning.dividendExDividendExampleAcknowledged',limits:'learning.limitReservationCancelExpiryExampleAcknowledged'};
      const metric=mapping[explainer];if(!metric)throw new InputError('설명 항목을 찾을 수 없습니다.');state.progress.facts[metric]=true;break;
    }
    case 'record_goal_action':return reviewGoal(state,payload);
    case 'practice_start':state.progress.facts['learning.practiceAccountOpened']=true;break;
    case 'set_decoration': {
      const slot=text(payload,'slot');if(!Object.hasOwn(state.progress.decorations,slot))throw new InputError('장식 자리를 선택해 주세요.');
      const decoration=payload.decorationId;
      if(decoration!==null&&(typeof decoration!=='string'||!state.progress.ownedRewards.includes(decoration)))return {ok:false,code:'DECOR_NOT_OWNED',message:'보관함에 있는 장식을 골라 주세요.'};
      state.progress.decorations[slot]=decoration as string|null;break;
    }
    case 'event_action': {
      const applied=applyEventCommand(state.events,parseEventCommand(payload),state.company.officeStage,id);state.events=applied.state;
      state.progress.ownedRewards=[...new Set([...state.progress.ownedRewards,...state.events.ownedRewardIds])];return applied.result;
    }
    case 'branch_action':case 'ipo_action': {
      const applied=applyMetaCommand(state.meta,state.company,parseMetaCommand(payload,id),{seed:state.market.seed,companyContext:companyContext(state)});state.meta=applied.state;state.company=applied.company;
      state.progress.ownedRewards=[...new Set([...state.progress.ownedRewards,...state.meta.knowledge.ownedDecorationIds])];return applied.result;
    }
    case 'set_settings': {
      const settings=record(payload.settings??payload);const current={...state.progress.settings};
      for(const key of ['reducedMotion','largeText','highContrast','hideMarketBadge','storyAutoAdvance'] as const)if(settings[key]!==undefined){if(typeof settings[key]!=='boolean')throw new InputError('설정 값을 확인해 주세요.');current[key]=settings[key];}
      const muted=settings.muted??settings.soundMuted;if(muted!==undefined){if(typeof muted!=='boolean')throw new InputError('음소거 설정을 확인해 주세요.');current.soundMuted=muted;}
      if(settings.volume!==undefined){if(typeof settings.volume!=='number'||!Number.isFinite(settings.volume)||settings.volume<0||settings.volume>1)throw new InputError('음량 범위를 확인해 주세요.');current.volume=settings.volume;}
      for(const key of ['musicVolume','effectsVolume'] as const)if(settings[key]!==undefined){const value=settings[key];if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1)throw new InputError('음량은 0~1 범위여야 합니다.');current[key]=value;}
      if(settings.quickMenuIds!==undefined){const ids=settings.quickMenuIds;if(!Array.isArray(ids)||ids.length>2||new Set(ids).size!==ids.length||ids.some(item=>typeof item!=='string'||!['home','departments','staff','products','research','contracts','market','goals','events','group','archive','decor','settings'].includes(item)))throw new InputError('빠른 메뉴는 서로 다른 메뉴 두 개까지 선택해 주세요.');current.quickMenuIds=ids as string[];}
      state.progress.settings=current;
      break;
    }
    case 'mark_notifications_read': {
      const ids=payload.ids;if(!Array.isArray(ids)||ids.length>100||ids.some(item=>typeof item!=='string'))throw new InputError('읽을 알림 목록을 확인해 주세요.');
      for(const notice of state.progress.notifications)if(ids.includes(notice.id))notice.read=true;break;
    }
    case 'set_customer_segment': {
      const value=payload.segment;if(!CUSTOMER_SEGMENTS.some(item=>item===value))throw new InputError('고객군을 선택해 주세요.');
      state.extension={...state.extension,customerSegment:value as EconomyExtension['customerSegment']};break;
    }
    case 'start_growth_project': {
      const applied=startGrowthProject(state.company,state.extension,text(payload,'projectId'),id);state.company=applied.company;state.extension=applied.extension;return applied.result;
    }
    case 'save':break;
    default:return {ok:false,code:'UNSUPPORTED_ACTION',message:'지원하지 않는 행동입니다.'};
  }
  return {ok:true,code:'APPLIED',message:'회사에 기록했습니다.'};
}

export function storyUnlocked(state:GameState,id:string):boolean {
  const main=[...MAIN_STORIES,...RIVAL_STORIES].find(story=>story.id===id);if(main)return state.company.officeStage>=main.officeStage;
  if(ENDING_STORIES.some(story=>story.id===id))return state.company.campaignCompleted;
  const story=STAFF_STORIES.find(item=>item.id===id);if(!story)return false;
  if(story.staffId==='B00')return state.company.coordinatorHired&&(story.trigger==='hire'||story.trigger==='resume'&&state.resumeReport!==null||story.trigger==='office'&&state.company.officeStage>=3);
  const person=state.company.staff[story.staffId];if(!person?.hired)return false;
  return story.trigger==='hire'||story.trigger==='rank'&&person.xp>=60||story.trigger==='product'&&state.company.products[story.productId??'']?.status==='launched';
}

export function applyGameCommand(current:GameState,command:GameCommand):{state:GameState;result:GameResult} {
  if(current.extension.history.epoch>0&&!command.id.startsWith(`${current.lineageId}:e${current.extension.history.epoch}:`))return {state:current,result:{ok:false,code:'ARCHIVED_REQUEST',message:'이전 기록 구간의 명령입니다. 현재 화면에서 새 요청으로 다시 진행해 주세요.'}};
  const serialized=signature(command.intent);const prior=current.commandReceipts[command.id];
  if(prior)return {state:current,result:prior.signature===serialized?prior.result:{ok:false,code:'REQUEST_CONFLICT',message:'같은 요청의 내용이 달라졌습니다.'}};
  const state={...current,progress:structuredClone(current.progress)};
  let result:GameResult;
  try{result=applyIntentToMutable(state,command);}catch(error:unknown){if(!(error instanceof InputError))throw error;result={ok:false,code:'INVALID_INPUT',message:error.message};}
  // A rule rejection can retain explicitly confirmed tutorial substeps. Domain
  // commands themselves return atomic success/failure without partial spending.
  state.commandReceipts={...current.commandReceipts,[command.id]:{signature:serialized,result}};
  evaluateProgress(state.progress,state.company,getCompanyView(state.company,companyContext(state)),gameObservations(state));
  makeCompletionSnapshot(state.progress,state.company);return {state,result};
}

export interface GameAdvanceOptions { forceProgressEvaluation?:boolean }
export function tickGame(current:GameState,commands:readonly GameCommand[]=[],options:GameAdvanceOptions={}):GameTick {
  let state={...current};
  const context=companyContext(state);
  const settled=settleCompanySecond(state.company,context);state.company=settled.state;
  state.extension=recordEconomySecond(current.extension,current.company,state.company,context);
  const completedGrowth=GROWTH_PROJECTS.filter(project=>current.extension.projects[project.id]?.status!=='completed'&&state.extension.projects[project.id]?.status==='completed');
  if(completedGrowth.length){state.progress=structuredClone(state.progress);state.progress.ownedRewards=[...new Set([...state.progress.ownedRewards,...completedGrowth.map(project=>project.rewardId)])];for(const project of completedGrowth)state.progress.notifications.push({id:`growth:${project.id}`,title:`${project.name} · 완료, 용량 +${project.capacityBonusBps/100}%`,atSeconds:state.company.companySeconds,read:false});state.progress.notifications=state.progress.notifications.slice(-100);}
  const metaSettled=settleMetaSecond(state.meta,state.company,context);state.meta=metaSettled.state;state.company=metaSettled.company;
  const resolved=resolveCompanyCompletions(state.company);state.company=resolved.state;state.meta=resolveMetaCompletions(state.meta);
  const metaBoundary=advanceMetaBoundary(state.meta,state.company,context);state.meta=metaBoundary.state;state.company=metaBoundary.company;
  state.market=advanceMarketBoundary(state.market,state.company.companySeconds);
  const evaluateBefore=options.forceProgressEvaluation||shouldEvaluateProgress(current,state,[...settled.events,...resolved.events],commands.length>0);
  const completedIds:string[]=[];
  if(evaluateBefore){state.progress=structuredClone(state.progress);completedIds.push(...evaluateProgress(state.progress,state.company,getCompanyView(state.company,companyContext(state)),gameObservations(state)));}
  const results:{id:string;result:GameResult}[]=[];
  for(const command of commands){const applied=applyGameCommand(state,command);state=applied.state;results.push({id:command.id,result:applied.result});}
  const beforeAutomation=state;
  const automated=runCompanyAutomation(state.company,companyContext(state));state={...state,company:automated.state};
  state.meta=runMetaAutomation(state.meta,companyContext(state));
  if(options.forceProgressEvaluation||shouldEvaluateProgress(beforeAutomation,state,automated.events,false)){
    state.progress=structuredClone(state.progress);completedIds.push(...evaluateProgress(state.progress,state.company,getCompanyView(state.company,companyContext(state)),gameObservations(state)));
  }
  if(!state.progress.completionSnapshot&&state.company.campaignCompleted){state.progress=structuredClone(state.progress);makeCompletionSnapshot(state.progress,state.company);}
  state.clock={...state.clock,simulationSeconds:state.company.companySeconds};state.revision=current.revision+1;
  return {state,results,completedIds};
}

export function advanceGame(current:GameState,seconds:number,commands:readonly GameCommand[]=[],options:GameAdvanceOptions={}):GameTick {
  if(!Number.isSafeInteger(seconds)||seconds<0||seconds>86400)throw new InputError('회사 정산은 0~24시간 범위입니다.');
  let state=current;const results:GameTick['results']=[];const completedIds:string[]=[];
  for(let index=0;index<seconds;index++){const tick=tickGame(state,index===0?commands:[],options);state=tick.state;results.push(...tick.results);completedIds.push(...tick.completedIds);}
  return {state,results,completedIds:[...new Set(completedIds)]};
}
