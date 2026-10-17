import { ACHIEVEMENTS, ECONOMY, GOAL_BY_ID, GOAL_CATALOG, MARKET, RESEARCH, type GoalCondition, type GoalDefinition } from '../content/catalog';
import labels from '../content/generated/goal-labels.json';
import { ENTITY_NAMES, METRIC_COPY } from '../content/metric-copy';
import { GOAL_COPY } from '../content/goal-copy';
import { ENDING_STORIES, MAIN_STORIES, RIVAL_STORIES, STAFF_STORIES } from '../content/story';
import { GROWTH_PROJECTS, PRODUCT_SEGMENTS } from '../content/economy-v11';
import { fractionToNumber, getCompanyView, getContractEligibility, getResearchUnlocked, getStaffRank, getStaffSlotCounts, getStaffUnlocked, getUpgradeQuote } from '../domain/company';
import type { CompanyContext, CompanyState, CompanyView, DepartmentId } from '../domain/company-types';
import { companyContext, gameObservations, storyUnlocked, type GameState } from '../domain/game';
import { freeCashMinor, getInvestmentBudgetView, portfolioPerformanceMinor, portfolioValueMinor, reservedCashMinor, reservedShares, type InvestmentAccount, type LimitOrder } from '../domain/market';
import { branchSettlementPreview, ipoEligibility, knowledgeCompanyContext, knowledgeTotalForProfit } from '../domain/meta';
import { companyObservations, conditionMet, conditionValue, goalStatus, type GoalObservations, type GoalValue } from '../domain/progress';
import type { ContractUi, DecorationUi, DepartmentUi, GameViewModel, GoalUi, MarketUi, OrderUi, PageId, ProductUi, ProgressConditionUi, ResearchUi, StaffUi } from '../presentation/types';

const goalLabels:Readonly<Record<string,string>>={...labels,...METRIC_COPY};
const departments:Record<DepartmentId,string>={sales:'영업',development:'개발',delivery:'납품'};
const industries:Record<string,string>={consumer:'소비재',software:'소프트웨어',logistics:'물류'};
const stateLabels:Record<string,string>={locked:'잠김',available:'시작 가능',launched:'출시 완료',completed:'완료',active:'진행 중',researching:'연구 중',developing:'개발 중',queued:'예약',canceled:'취소',COMPLETE:'완료',CLAIMED:'보상 수령',ACTIVE:'진행 중',READY:'달성 가능',OPEN:'접수',PARTIAL:'부분 체결',FILLED:'체결',CANCELLED:'취소',EXPIRED:'만료',READ:'읽음',SKIPPED:'건너뛰기',E01:'성장',E02:'품질',E03:'인재',better:'개선',worse:'감소',same:'동일',worked_example:'계산 예시 확인',own_report:'투자 내역 확인',declined:'투자 보류',approved:'예산 승인'};
const reviewableIds=new Set(['IN-002','IN-003','IN-005','IN-008','IN-009','IN-010','LG-001','LG-002','LG-006','LG-010','OP-BOTTLENECK','OP-QUALITY','OV-001','OV-002','OV-003','OV-004','OV-005']);
const achievementConditions:Readonly<Record<string,string>>={
  A01:'매니저 채용',A02:'제품 매출 250 C',A03:'세 부서 L5',A04:'사무실 2단계 확장',A05:'직원 3명 채용',A06:'단일 제품 누적 1,000개 납품',
  A07:'연구 4개 완료',A08:'예약 업그레이드 1회 완료',A09:'회사 계좌에서 같은 종목 매수 후 매도',A10:'배당 1회 수령',A11:'6종목 소개 확인 또는 건너뛰기',A12:'3종목 동시 보유',
  A13:'사무실 4단계 확장',A14:'계약 10종 완료',A15:'직원 6명 숙련 3단계',A16:'RE10 연구 완료',A17:'사무실 6단계 확장',A18:'엔딩 선택',
  A19:'P12 대표 프로젝트 완료',A20:'본편 완료',A21:'장식 6종 배치',A22:'지사 1회 정산',A23:'자사 상장 1회',A24:'24시간 이상 미접속 후 보고서 확인',
};

function money(amount:bigint):string {
  const sign=amount<0n?'−':'';const absolute=amount<0n?-amount:amount;
  return `${sign}${(absolute/100n).toLocaleString('ko-KR')}${absolute%100n?`.${(absolute%100n).toString().padStart(2,'0')}`:''} C`;
}
function micro(amount:bigint):string {
  const sign=amount<0n?'−':'';const absolute=amount<0n?-amount:amount;
  const fraction=(absolute%1000000n).toString().padStart(6,'0').replace(/0+$/,'');
  return `${sign}${(absolute/1000000n).toLocaleString('ko-KR')}${fraction?`.${fraction}`:''}`;
}
function duration(seconds:number):string {
  const whole=Math.max(0,Math.floor(seconds));
  if(whole>=3600)return `${Math.floor(whole/3600).toLocaleString('ko-KR')}시간 ${Math.floor(whole%3600/60)}분 ${whole%60}초`;
  return whole>=60?`${Math.floor(whole/60)}분 ${whole%60}초`:`${whole}초`;
}
function namedId(value:string):string {
  if(value==='B00')return '서하늘 매니저';
  const contract=ECONOMY.contracts.definitions.find(item=>item.id===value);
  if(contract)return `${contract.id} ${namedId(contract.productId)} 계약`;
  return stateLabels[value]??ENTITY_NAMES[value]??RESEARCH.research.find(item=>item.id===value)?.name??ECONOMY.products.find(item=>item.id===value)?.name??ECONOMY.staff.roles.find(item=>item.id===value)?.name??GOAL_COPY[value]?.title??GOAL_BY_ID.get(value)?.title??value;
}
function showValue(value:GoalValue|unknown,unit:string):string {
  if(value===null||value===undefined)return '미확인';
  if(typeof value==='boolean')return value?'완료':'미완료';
  if(Array.isArray(value))return value.length?value.map(item=>typeof item==='string'?namedId(item):String(item)).join(' · '):'없음';
  if(typeof value==='bigint'||typeof value==='number') {
    if(unit==='minor'||unit==='minor_C')return money(typeof value==='bigint'?value:BigInt(value));
    if(unit==='micro_product')return `${micro(typeof value==='bigint'?value:BigInt(value))}개`;
    if(unit==='milliseconds')return duration(Number(value)/1000);
    if(unit==='level')return `L${value}`;
    if(unit==='stage')return `${value}단계`;
    if(unit==='bps')return `${Number(value)/100}%`;
    if(unit==='work_per_minute')return `${Number(value).toLocaleString('ko-KR',{maximumFractionDigits:3})} 작업/분`;
    return typeof value==='bigint'?value.toLocaleString('ko-KR'):value.toLocaleString('ko-KR',{maximumFractionDigits:4});
  }
  return typeof value==='string'?namedId(value):'정보 없음';
}
function labelFor(condition:GoalCondition):string {
  const label=goalLabels[condition.metric];if(label)return label;
  if(['staff.B00.hired','coordinator.B00.hired','coordinatorHired:B00'].includes(condition.metric))return '매니저 채용';
  const gate=/^gates\.(GATE\d+)\.approved$/.exec(condition.metric);if(gate)return `${namedId(gate[1]!)} 승인`;
  const dotted=/^(products|research|contracts)\.([^.]*)\.(status|completed)$/.exec(condition.metric);if(dotted)return `${namedId(dotted[2]!)} ${dotted[3]==='completed'?'완료':'상태'}`;
  const department=/^departments\.(sales|development|delivery)\.level$/.exec(condition.metric);
  if(department)return `${departments[department[1] as DepartmentId]} 레벨`;
  const quest=/^quest\.(Q\d+)\.state$/.exec(condition.metric);if(quest)return `${namedId(quest[1]!)} 완료`;
  const entity=/^(staffHired|productStatus|researchStatus|contractStatus|contractCreditedQuantityMicro):(.+)$/.exec(condition.metric);
  if(entity)return `${namedId(entity[2]!)} ${entity[1]==='staffHired'?'채용':entity[1]==='contractCreditedQuantityMicro'?'납품 수량':'진행 상태'}`;
  return condition.metric;
}
function conditionUi(condition:GoalCondition,observations:GoalObservations):ProgressConditionUi {
  const target=condition.target==='reserveMinor'?observations.reserveMinor:condition.target;
  const operator=['>=','gte'].includes(condition.operator)?'이상 ':['<=','lte'].includes(condition.operator)?'이하 ':['>','gt'].includes(condition.operator)?'초과 ':condition.operator==='contains'?'포함 ':'';
  return {label:labelFor(condition),current:showValue(conditionValue(observations,condition),condition.unit),target:operator+showValue(target,condition.unit),satisfied:conditionMet(condition,observations)};
}
function goalProgress(goal:GoalDefinition,observations:GoalObservations):number {
  if(goal.conditions.length===0)return 0;
  const total=goal.conditions.reduce((sum,condition)=>{
    if(conditionMet(condition,observations))return sum+1;
    const current=conditionValue(observations,condition);const target=condition.target;
    if(['>=','gte'].includes(condition.operator)&&(typeof current==='bigint'||typeof current==='number')&&(typeof target==='bigint'||typeof target==='number')&&Number(target)>0)return sum+Math.max(0,Math.min(1,Number(current)/Number(target)));
    return sum;
  },0);
  return total/goal.conditions.length*100;
}
function goalPage(goal:GoalDefinition):PageId {
  if(goal.id.startsWith('IN-'))return 'market';
  if(goal.id.startsWith('LG-'))return goal.id==='LG-001'?'archive':'group';
  if(goal.id.startsWith('EV'))return 'events';
  if(goal.id.startsWith('EN-')||goal.id.startsWith('A'))return 'archive';
  if(goal.id.startsWith('OV-'))return 'goals';
  if(goal.id==='Q01'||goal.id==='Q02'||goal.id==='Q04'||goal.category==='gate')return 'home';
  if(goal.conditions.some(condition=>/research|Research/.test(condition.metric)))return 'research';
  if(goal.conditions.some(condition=>/contract|Contract/.test(condition.metric)))return 'contracts';
  if(goal.conditions.some(condition=>/product|Product|portfolio/.test(condition.metric)))return 'products';
  if(goal.conditions.some(condition=>/staff|Staff|synergy|Synergy/.test(condition.metric)))return 'staff';
  if(goal.conditions.some(condition=>/department|Department|Capacity|bottleneck/.test(condition.metric)))return 'departments';
  return 'goals';
}
function buildGoals(state:GameState,observations:GoalObservations):GoalUi[] {
  const statuses={LOCKED:'locked',ACTIVE:'active',READY:'ready',COMPLETE:'complete',CLAIMED:'claimed'} as const;
  return GOAL_CATALOG.map(goal=>{
    const status=goalStatus(goal,state.progress,state.company,observations);
    const copy=GOAL_COPY[goal.id];
    const reward=[...(goal.reward.cashMinor?['지원금 '+money(BigInt(goal.reward.cashMinor))]:[]),...goal.reward.items.map(decorationName)].join(' · ');
    return {id:goal.id,title:copy?.title??goal.title,category:goal.category,mandatory:goal.mandatoryForCampaign,status:statuses[status],conditions:goal.conditions.map(condition=>conditionUi(condition,observations)),
      progress:['COMPLETE','CLAIMED'].includes(status)?100:goalProgress(goal,observations),actions:[...(copy?.actions??goal.actions)],hints:[...(copy?.blockedHints??goal.blockedHints),...(!copy?.blockedHints&&reviewableIds.has(goal.id)?[`계산 예시: ${goal.successExample}`]:[])],reward:reward||'달성 기록 · 추가 현금 0 C',page:goalPage(goal),claimable:status==='COMPLETE',
      reviewable:reviewableIds.has(goal.id),reviewLabel:goal.id==='IN-005'?'투자 보류':goal.id==='IN-010'?'계산 예시 확인':goal.id==='OV-005'?'운영 비교':'설명 확인'};
  });
}
function pinnedGoalView(state:GameState,goals:GoalUi[]):GoalUi|null {
  if(state.progress.planId===0)return null;
  const id=state.progress.pinnedGoalId;if(id===null)return null;
  const existing=goals.find(goal=>goal.id===id);if(existing)return existing;
  const match=/^department:(sales|development|delivery):(\d{1,2})$/.exec(id);
  if(!match)throw new Error('고정 목표의 정본을 찾을 수 없습니다.');
  const department=match[1] as DepartmentId;const target=Number(match[2]);const level=state.company.departments[department].level;
  if(target<1||target>50)throw new Error('고정 부서 목표의 범위가 잘못됐습니다.');
  const office=ECONOMY.stages.find(stage=>stage.levelCap>=target);if(!office)throw new Error('목표 레벨의 사무실 정본을 찾을 수 없습니다.');
  const met=level>=target;const locked=state.company.officeStage<office.stage;
  return {id,title:`${departments[department]} L${target}`,category:'optional',mandatory:false,status:met?'complete':locked?'locked':'active',conditions:[{label:`${departments[department]} 레벨`,current:`L${level}`,target:`L${target} 이상`,satisfied:met}],progress:Math.min(100,level/target*100),
    actions:[`${departments[department]} 부서를 L${target}까지 올리세요.`],hints:locked?[`사무실 ${office.stage}단계 확장이 필요합니다.`]:[],reward:'목표 기록 · 추가 현금 0 C',page:'departments',claimable:false};
}

function buildDepartments(company:CompanyState,view:CompanyView,context:CompanyContext):DepartmentUi[] {
  const bottlenecks=new Set(view.products.filter(product=>product.shareBps>0).flatMap(product=>product.bottleneckDepartments));
  return view.departments.map(department=>{
    const milestone=ECONOMY.departmentUpgrade.milestones.find(item=>item.level>department.level&&item.level<=department.levelCap)?.level;
    let affordable=department.level;
    for(let target=department.level+1;target<=department.levelCap;target++) {
      if(getUpgradeQuote(company,department.id,target,context)>company.cashMinor)break;
      affordable=target;
    }
    return {id:department.id,name:department.name,level:department.level,levelCap:department.levelCap,capacityWorkPerMinute:department.capacityWorkPerMinute,nextCostMinor:department.nextCostMinor?.toString()??null,
      staffBonusBps:department.staffBonusBps,researchBonusBps:department.researchBonusBps,synergyBonusBps:department.synergyBonusBps,bottleneck:bottlenecks.has(department.id),
      ...(milestone===undefined?{}:{nextMilestoneLevel:milestone}),nextMilestoneCostMinor:milestone===undefined?null:getUpgradeQuote(company,department.id,milestone,context).toString(),maxAffordableLevel:affordable,maxAffordableCostMinor:affordable===department.level?null:getUpgradeQuote(company,department.id,affordable,context).toString()};
  });
}
function buildStaff(company:CompanyState):StaffUi[] {
  return ECONOMY.staff.roles.map(definition=>{
    const person=company.staff[definition.id];if(!person)throw new Error(`${definition.id} 직원 상태가 없습니다.`);
    const unlocked=getStaffUnlocked(company,definition.id);const rank=getStaffRank(person.xp);
    const episode=STAFF_STORIES.find(story=>story.staffId===definition.id&&story.trigger==='hire');
    return {id:definition.id,name:definition.name,role:definition.role,department:definition.department as DepartmentId,unlockStage:definition.unlockStage,costMinor:BigInt(definition.hireCostMinor).toString(),hired:person.hired,
      bonusBps:definition.baseCapacityBonusBps+ECONOMY.staff.rankCapacityBonusBps[rank-1]!,rank,xp:person.xp,nextRankXp:ECONOMY.staff.rankThresholdXp[rank]??null,placement:person.placement,slot:person.slot,unlocked,
      description:`${departments[definition.department as DepartmentId]} 처리량 기본 +${definition.baseCapacityBonusBps/100}%. 실무 배치는 100%, 멘토는 절반 적용.${definition.id==='D03'?' 실무 배치 시 품질 +5. 멘토·대기는 품질 효과 없음.':''}`,
      ...(episode?{story:episode.lines.map(line=>line.text).join('\n')}:{}),...(!unlocked?{lockedReason:`사무실 ${definition.unlockStage}단계 필요`}:{})};
  });
}
function buildProducts(company:CompanyState,view:CompanyView,context:CompanyContext={}):ProductUi[] {
  return view.products.map(product=>{
    const definition=ECONOMY.products.find(item=>item.id===product.id);if(!definition)throw new Error('제품 정본이 없습니다.');
    const requirements=[...(company.officeStage<definition.unlockStage?[`사무실 ${definition.unlockStage}단계`]:[]),...definition.prerequisiteResearchIds.filter(id=>!company.completedResearchIds.includes(id)).map(id=>`${namedId(id)} 연구`)];
    return {id:product.id,name:namedId(product.id),status:product.status,unlockStage:definition.unlockStage,costMinor:product.costMinor.toString(),priceMinor:product.priceMinor.toString(),durationSeconds:product.durationSeconds,work:product.work,shareBps:product.shareBps,quantityPerMinute:fractionToNumber(product.quantityPerMinute),unlocked:product.unlocked,
      ...(requirements.length?{lockedReason:requirements.join(' · ')+' 필요'}:{}),...(company.productJob?.entityId===product.id?{dueAt:company.productJob.dueAt}:{}),
      demandBps:context.productDemandBps?.[product.id]??10000,actualPriceLabel:micro(product.priceMinor*BigInt(context.productDemandBps?.[product.id]??10000))+' C',customerLabel:{creators:'창작자',business:'기업',community:'생활'}[PRODUCT_SEGMENTS[product.id]??'community'],
      description:`1개당 작업: 영업 ${product.work.sales} · 개발 ${product.work.development} · 납품 ${product.work.delivery}. 운영비는 판매매출의 20%. ${company.branch?'지사 가격에는 본사 고객군·성장 프로젝트가 적용되지 않습니다.':'판매가는 고객층·품질·계절·제품 가치에 따라 달라집니다.'}`};
  });
}
function buildResearch(company:CompanyState):ResearchUi[] {
  return RESEARCH.research.map(definition=>{
    const unlocked=getResearchUnlocked(company,definition.id);const active=company.researchJob?.entityId===definition.id;
    const status=company.completedResearchIds.includes(definition.id)?'completed':active?'researching':company.researchQueue.includes(definition.id)?'queued':unlocked?'available':'locked';
    const reasons=[...(company.officeStage<definition.office?[`사무실 ${definition.office}단계`]:[]),...definition.requires.filter(id=>!company.completedResearchIds.includes(id)).map(id=>`${namedId(id)} 완료`)];
    return {id:definition.id,name:namedId(definition.id),status,costMinor:(BigInt(definition.cost_c)*100n).toString(),durationSeconds:definition.seconds,unlockStage:definition.office,requires:[...definition.requires],description:definition.desc,unlocked,
      ...(reasons.length?{lockedReason:reasons.join(' · ')+' 필요'}:{}),...(active&&company.researchJob?{dueAt:company.researchJob.dueAt}:{})};
  });
}
function buildContracts(company:CompanyState):ContractUi[] {
  return company.contractDefinitions.map(definition=>{
    const contract=company.contracts[definition.id];if(!contract)throw new Error('계약 상태가 없습니다.');
    const eligibility=getContractEligibility(company,definition.id);
    const product=ECONOMY.products.find(item=>item.id===definition.productId);if(!product)throw new Error('계약 제품이 없습니다.');
    const name=company.branch?`${definition.id==='BCK03'?'대표 납품':definition.id==='BCK02'?'예약 안내':'첫 자료 정리'} · ${namedId(product.id)}`:`${definition.id} · ${namedId(product.id)}`;
    return {id:definition.id,name,mode:definition.mode,productId:definition.productId,status:contract.status,unlockStage:definition.unlockStage,quantity:Number(contract.creditedQuantityMicro)/1000000,targetQuantity:Number(definition.targetQuantityMicro)/1000000,
      bonusMinor:definition.completionBonusMinor.toString(),qualityRequired:definition.minimumQualityScore,unlocked:contract.status==='active'?eligibility.canCancel:eligibility.canAccept,repeatable:definition.repeatable===true,completedCount:contract.completedCount,
      ...(eligibility.reasons.length?{lockedReason:eligibility.reasons.join(' ')}:{})};
  });
}

function buildCompanyDetails(name:string,company:CompanyState,view:CompanyView,strategy:string|null,ending:string|null):GameViewModel['company'] {
  const bottleneckIds=[...new Set(view.products.filter(product=>product.shareBps>0).flatMap(product=>product.bottleneckDepartments))];
  const reservation=company.upgradeReservation;
  return {name,stage:company.officeStage,seconds:company.companySeconds,cashMinor:company.cashMinor.toString(),grossMinor:company.lifetimeProductionGrossMinor.toString(),netMinorPerMinute:fractionToNumber(view.netMinorPerMinute),grossMinorPerMinute:fractionToNumber(view.grossMinorPerMinute),bottleneckName:bottleneckIds.map(id=>departments[id]).join(' · '),coordinatorHired:company.coordinatorHired,grantRecorded:company.onboardingGrantRecorded,qualityScore:view.qualityScore,activeStaffSlots:view.activeStaffSlots,mentorStaffSlots:view.mentorStaffSlots,productSlots:view.productSlots,focusActive:view.focusActive,focusRemaining:Math.max(0,company.focusEndsAt-company.companySeconds),focusCooldown:Math.max(0,company.nextFocusAllowedAt-company.companySeconds),completed:company.campaignCompleted,strategy,ending,researchQueue:[...company.researchQueue],productQueue:[...company.productQueue],
    reservation:reservation?{active:reservation.active,department:reservation.department,targetLevel:reservation.targetLevel,budgetMinor:reservation.budgetMinor.toString(),spentMinor:reservation.spentMinor.toString(),floorMinor:reservation.userCashFloorMinor.toString(),status:reservation.status}:null,
    ...(company.officeStage<(company.branch?3:6)?{nextOfficeStaffSlots:{stage:company.officeStage+1,...getStaffSlotCounts({...company,officeStage:company.officeStage+1})}}:{}),
    queues: (['research','product'] as const).map(kind=>{
      const queue=kind==='research'?company.researchQueue:company.productQueue;
      const current=kind==='research'?company.researchJob:company.productJob;
      const items=kind==='research'?buildResearch(company):buildProducts(company,view);
      return {kind,current:current?{name:namedId(current.entityId),remainingSeconds:Math.max(0,current.dueAt-company.companySeconds)}:null,
        entries:queue.map((id,index)=>{const item=items.find(entry=>entry.id===id)!;const reason=index>0?'앞선 예약 대기':current?'진행 작업 완료 대기':!item.unlocked?(item.lockedReason??'선행 조건 대기'):company.cashMinor<BigInt(item.costMinor)?'자금 대기':kind==='product'&&company.researchQueue.length>0&&!company.researchJob?'연구 비용 우선 처리 후 시작 조건 확인':'다음 1초 정산 시 시작';return {id,name:item.name,reason,durationSeconds:item.durationSeconds,costMinor:item.costMinor};})};
    })};
}

function orderUi(order:LimitOrder):OrderUi {
  return {id:order.id,symbol:order.symbol,side:order.side==='BUY'?'buy':'sell',quantity:Number(order.originalQuantity),remaining:Number(order.remainingQuantity),limitMinor:order.limitPriceMinor.toString(),status:order.status,expiresTick:order.expiryTick,reservedMinor:order.reservedCashMinor.toString()};
}
function accountTransactions(account:InvestmentAccount):MarketUi['transactions'] {
  return account.ledger.slice(-100).reverse().map(entry=>({id:entry.id,label:`${entry.symbol?`${entry.symbol} · `:''}${{BUY:'매수',SELL:'매도',DIVIDEND:'배당',DEPOSIT:'회사에서 입금',WITHDRAWAL:'회사로 출금',BUDGET:'예산 약정',CANCELLED:'잔여 주문 취소',EXPIRED:'주문 만료'}[entry.kind]}${entry.quantity!==undefined?` ${entry.quantity}주`:''}${entry.feeMinor!==undefined?` · 수수료 ${money(entry.feeMinor)}`:''}`,amountMinor:entry.amountMinor.toString(),at:`회사 ${duration(entry.atSeconds)}`}));
}
function practiceLearning(account:InvestmentAccount):NonNullable<MarketUi['practice']['learning']> {
  const latestBuys=new Map<string,InvestmentAccount['ledger'][number]>();let pair:{buy:InvestmentAccount['ledger'][number];sell:InvestmentAccount['ledger'][number]}|null=null;
  for(const entry of account.ledger){if(entry.symbol&&entry.quantity===1n&&entry.kind==='BUY')latestBuys.set(entry.symbol,entry);else if(entry.symbol&&entry.quantity===1n&&entry.kind==='SELL'){const buy=latestBuys.get(entry.symbol);if(buy){pair={buy,sell:entry};latestBuys.delete(entry.symbol);}}}
  const dividend=account.ledger.filter(entry=>entry.kind==='DIVIDEND').at(-1);
  return {roundTrip:pair?{symbol:pair.buy.symbol!,buyPriceMinor:pair.buy.priceMinor!.toString(),sellPriceMinor:pair.sell.priceMinor!.toString(),buyAmountMinor:pair.buy.amountMinor.toString(),sellAmountMinor:pair.sell.amountMinor.toString(),feeMinor:((pair.buy.feeMinor??0n)+(pair.sell.feeMinor??0n)).toString(),cashChangeMinor:(pair.buy.amountMinor+pair.sell.amountMinor).toString(),equalPrice:pair.buy.priceMinor===pair.sell.priceMinor}:null,
    partialOrders:account.orders.filter(order=>order.filledQuantity>0n&&order.remainingQuantity>0n).slice(-5).map(order=>({id:order.id,filled:Number(order.filledQuantity),remaining:Number(order.remainingQuantity),status:order.status})),canceledCount:account.orders.filter(order=>order.status==='CANCELLED').length,expiredCount:account.orders.filter(order=>order.status==='EXPIRED').length,
    dividend:dividend?{symbol:dividend.symbol!,quantity:Number(dividend.quantity),perShareMinor:(dividend.perShareMinor??0n).toString(),amountMinor:dividend.amountMinor.toString(),periodId:dividend.earningsPeriodId??0}:null};
}
function buildMarket(state:GameState,context:CompanyContext):MarketUi {
  const market=state.market;const account=market.realAccount;const budget=getInvestmentBudgetView(market,state.company,{companyContext:context});
  return {unlocked:budget.unlocked,lockedReason:budget.unlocked?'':'사무실 2단계 · 누적 제품 매출 1,500 C 필요',tick:market.tick,nextTickSeconds:(market.tick+1)*900-state.company.companySeconds,snapshotRevision:market.snapshotRevision,ruleVersion:market.ruleVersion,
    investmentCashMinor:account.cashMinor.toString(),freeCashMinor:freeCashMinor(account).toString(),reservedMinor:reservedCashMinor(account).toString(),budgetMinor:account.budgetMinor.toString(),maxBudgetMinor:budget.maxBudgetMinor.toString(),suggestedBudgetMinor:budget.suggestedBudgetMinor.toString(),outstandingTransferMinor:budget.outstandingTransferMinor.toString(),reserveMinor:budget.reserveMinor.toString(),valueMinor:portfolioValueMinor(market).toString(),profitMinor:portfolioPerformanceMinor(market).toString(),realizedMinor:account.realizedProfitMinor.toString(),dividendMinor:account.dividendsMinor.toString(),budgetCycleRemaining:budget.cycleRemainingSeconds,
    stocks:MARKET.issuers.filter(definition=>market.issuers[definition.symbol as keyof typeof market.issuers].active).map(definition=>{
      const symbol=definition.symbol as keyof typeof market.issuers;const issuer=market.issuers[symbol];const prior=issuer.priceHistory.at(-2)?.priceMinor??issuer.priceMinor;const latest=issuer.earnings.at(-1);
      return {symbol,name:issuer.name,industry:industries[issuer.industry]!,priceMinor:issuer.priceMinor.toString(),changeBps:Number((issuer.priceMinor-prior)*10000n/prior),quantity:Number(account.holdings[symbol].quantity),costMinor:account.holdings[symbol].costMinor.toString(),reservedShares:Number(reservedShares(account,symbol)),history:issuer.priceHistory.map(point=>({tick:point.tick,priceMinor:point.priceMinor.toString()})),description:definition.business,introductionRead:market.introductionDispositions[symbol]!==undefined,
        dividendLabel:latest?`최근 주당 ${money(latest.dividendPerShareMinor)}`:`흑자 배당률 ${definition.payoutBpsP1/100}% · 공시 전`,earningsLabel:latest?`제${latest.periodId}기 EPS ${money(latest.epsMinor)} · 참고 가격 ${money(issuer.publishedBandMinor[0])}~${money(issuer.publishedBandMinor[1])}`:'첫 공시: 다음 회사일',
        balance:{cashMinor:issuer.cashMinor.toString(),debtMinor:issuer.debtMinor.toString(),profitMinor:issuer.operatingProfitMinor.toString(),bandLowMinor:issuer.publishedBandMinor[0].toString(),bandHighMinor:issuer.publishedBandMinor[1].toString()},
        disclosures:issuer.earnings.slice(-6).reverse().map(earning=>({periodId:earning.periodId,grossMinor:earning.grossMinor.toString(),profitMinor:earning.profitMinor.toString(),cashMinor:earning.cashAfterDividendMinor.toString(),epsMinor:earning.epsMinor.toString(),dividendMinor:earning.dividendPerShareMinor.toString(),costMinor:earning.costMinor.toString(),cashBeforeMinor:earning.cashBeforeDividendMinor.toString(),tick:earning.tick,closePriceMinor:issuer.priceHistory.find(point=>point.tick===earning.tick)?.priceMinor.toString()??null}))};
    }),orders:account.orders.map(orderUi),transactions:accountTransactions(account),news:market.news.map(news=>({id:news.id,title:news.name,body:`${news.symbol?`${market.issuers[news.symbol].name}`:industries[news.industry!]} 소식 · 효과 종료까지 회사 시간 ${duration((news.expiryTick-market.tick)*900)}`,imageId:news.templateId==='N01'?'NEWS01':news.templateId==='N03'?'NEWS03':'NEWS02'})),
    practice:{active:state.progress.facts['learning.practiceAccountOpened']===true,cashMinor:market.practiceAccount.cashMinor.toString(),stocks:MARKET.issuers.map(definition=>{const symbol=definition.symbol as keyof typeof market.issuers;return {symbol,quantity:Number(market.practiceAccount.holdings[symbol].quantity),costMinor:market.practiceAccount.holdings[symbol].costMinor.toString(),reservedShares:Number(reservedShares(market.practiceAccount,symbol))};}),orders:market.practiceAccount.orders.map(orderUi),freeCashMinor:freeCashMinor(market.practiceAccount).toString(),reservedMinor:reservedCashMinor(market.practiceAccount).toString(),transactions:accountTransactions(market.practiceAccount),learning:practiceLearning(market.practiceAccount)} };
}

function buildMeta(state:GameState):GameViewModel['meta'] {
  const meta=state.meta;const available=state.company.campaignCompleted;const run=meta.branch;const preview=run?branchSettlementPreview(run):null;
  const context=knowledgeCompanyContext(meta);const eligibility=ipoEligibility(meta,state.company,companyContext(state));
  return {available,lockedReason:available?'':'본편 완료 후 개방 · 본사 자산 유지',branch:run&&preview?{
    available,status:run.status,name:'지사',cashMinor:run.company.cashMinor.toString(),grossMinor:run.company.lifetimeProductionGrossMinor.toString(),eligibleProfitMinor:preview.eligibleProfitMinor.toString(),transferMinor:preview.transferableMinor.toString(),run:(state.extension.history.checkpoint?.meta.branchCount??0)+meta.branchHistory.length+1,stage:run.company.officeStage,completed:preview.ready,
    conditions:[{label:'최소 부서 레벨',current:`L${Math.min(...Object.values(run.company.departments).map(department=>department.level))}`,target:'L10 이상',satisfied:Object.values(run.company.departments).every(department=>department.level>=10)},
      {label:'대표 납품 BCK03',current:`${run.company.contracts['BCK03']!.completedCount}회`,target:'3회 이상',satisfied:run.company.contracts['BCK03']!.completedCount>=3},
      {label:'납품 순수입',current:money(preview.eligibleProfitMinor),target:'10,000 C 이상',satisfied:preview.eligibleProfitMinor>=1000000n}],
    departments:buildDepartments(run.company,getCompanyView(run.company,context),context),products:buildProducts(run.company,getCompanyView(run.company,context),context),contracts:buildContracts(run.company),coordinatorHired:run.company.coordinatorHired,condition:run.condition,
    staff:buildStaff(run.company),research:buildResearch(run.company),companyView:buildCompanyDetails('지사',run.company,getCompanyView(run.company,context),null,null),
  }:null,knowledgeTotal:Number(meta.knowledge.paidKnowledgeTotal),productionPoints:meta.knowledge.productionPoints,discountPoints:meta.knowledge.purchasePoints,respecRemaining:meta.knowledge.lastRespecAt===null?0:Math.max(0,meta.knowledge.lastRespecAt+86400-state.company.companySeconds),
    knowledgeThreshold:{lifetimeMinor:meta.knowledge.lifetimeEligibleProfitMinor.toString(),nextTargetMinor:((meta.knowledge.paidKnowledgeTotal+1n)**2n*1000000n).toString(),remainingMinor:(((meta.knowledge.paidKnowledgeTotal+1n)**2n*1000000n)-meta.knowledge.lifetimeEligibleProfitMinor-(preview?.eligibleProfitMinor??0n)>0n?((meta.knowledge.paidKnowledgeTotal+1n)**2n*1000000n)-meta.knowledge.lifetimeEligibleProfitMinor-(preview?.eligibleProfitMinor??0n):0n).toString(),grantedIfSettled:Number(knowledgeTotalForProfit(meta.knowledge.lifetimeEligibleProfitMinor+(preview?.eligibleProfitMinor??0n))-meta.knowledge.paidKnowledgeTotal)},
    ipo:{available:eligibility.ready,issued:meta.ipo.status==='LISTED',conditions:[
      {label:'본편 완주',current:available?'완주':'진행 중',target:'완주',satisfied:available},
      {label:'본사 사무실',current:`${state.company.officeStage}단계`,target:'6단계',satisfied:state.company.officeStage>=6},
      {label:'연속 흑자 공시',current:`${meta.consecutiveProfitableCompanyPeriods}회`,target:'2회 이상 · 각 24시간',satisfied:meta.consecutiveProfitableCompanyPeriods>=2},
      {label:'15분 운영준비금',current:money(state.company.cashMinor),target:money(getCompanyView(state.company,companyContext(state)).reserveMinor)+' 이상',satisfied:state.company.cashMinor>=getCompanyView(state.company,companyContext(state)).reserveMinor},
      {label:'상장 안내',current:meta.ipo.tutorialCompleted?'확인':'미확인',target:'설명 확인',satisfied:meta.ipo.tutorialCompleted}],priceMinor:(meta.ipo.quote?.priceMinor??meta.ipo.priceMinor).toString(),maxNewShares:250,founderShares:Number(meta.ipo.founderShares),issuedShares:Number(meta.ipo.issuedQuantity),companyProceedsMinor:meta.ipo.netProceedsMinor.toString(),dividendPolicyBps:meta.ipo.payoutBps,quoteId:meta.ipo.quote?.id??null,tutorialConfirmed:meta.ipo.tutorialCompleted,
      policyWindowRemaining:meta.ipo.status==='LISTED'&&meta.ipo.lastDisclosureAt!==null?Math.max(0,meta.ipo.lastDisclosureAt+900-state.company.companySeconds):0,
      nextDisclosureSeconds:86400-state.company.companySeconds%86400,quoteExpiresSeconds:meta.ipo.quote?Math.max(0,meta.ipo.quote.expiryTick*900-state.company.companySeconds):0,personalCashMinor:meta.ipo.personalCashMinor.toString()} };
}

function decorationArt(name:string):{assetId:string;frame:number} {
  if(/책상/.test(name))return {assetId:'AT11',frame:0};
  if(/화분|식물/.test(name))return {assetId:'AT03',frame:1};
  if(/사진|액자/.test(name))return {assetId:'AT03',frame:3};
  if(/연구|노트/.test(name))return {assetId:'AT03',frame:4};
  if(/포스터/.test(name))return {assetId:'AT03',frame:5};
  if(/지도|도시|지사/.test(name))return {assetId:'AT03',frame:8};
  if(/전시|제품|박물관/.test(name))return {assetId:'AT03',frame:11};
  if(/메모|게시|기록|벽|카드/.test(name))return {assetId:'AT03',frame:2};
  if(/간판|명패|명판|이름/.test(name))return {assetId:'AT03',frame:0};
  return {assetId:'AT03',frame:7};
}
const decorationNames:Readonly<Record<string,string>>={
  '함께 만든 지도':'고객 지도',
  '도시와 맺은 약속':'유통망 기념패',
  '열린 회사 박물관':'회사 박물관',
  '품질 파트너 배지':'품질 인증 배지',
  '함께자리 사진액자':'단체 사진',
  '고객 감사 메모 장식':'감사 메모',
};
function decorationName(name:string):string { return decorationNames[name]??name; }
function buildDecorations(state:GameState):DecorationUi[] {
  const entries=new Map<string,{name:string;source:string}>();
  const add=(id:string,name:string,source:string)=>{if(!entries.has(id))entries.set(id,{name,source});};
  add('기본 책상','기본 책상','기본 장식');add('작은 화분','작은 화분','기본 장식');
  for(const achievement of ACHIEVEMENTS)add(achievement.reward,achievement.reward,`${GOAL_COPY[achievement.id]?.title??achievement.name} 업적 · 장식 전용`);
  for(const goal of GOAL_CATALOG)for(const item of goal.reward.items)if(/장식|명패|화분|식물|포스터|배지|메모|전시|사진|액자|지도|기록판|모형|램프|서가|책상|벽|노트/.test(item))add(item,item,`${GOAL_COPY[goal.id]?.title??goal.title} · 장식·기록 보상`);
  for(const [id,name] of Object.entries({decor_event_fair:'골목 박람회 간판',decor_customer_memo:'고객 감사 메모 장식',decor_together_photo:'함께자리 사진액자'}))add(id,name,'이벤트 보상 · 1회 획득');
  for(let i=1;i<=10;i++)add(`decor_knowledge_${String(i).padStart(2,'0')}`,`노하우 ${i}점 기념품`,'누적 노하우 보상 · 장식 전용');
  for(const project of GROWTH_PROJECTS)add(project.rewardId,project.rewardId,`${project.name} 완료 · 장식 전용`);
  for(const id of state.progress.ownedRewards)if(!entries.has(id)&&id.startsWith('decor_'))add(id,id,'획득 장식');
  return [...entries].map(([id,entry])=>({id,name:decorationName(entry.name),owned:state.progress.ownedRewards.includes(id),...decorationArt(entry.name),source:entry.source}));
}

function buildReports(state:GameState,view:CompanyView):GameViewModel['reports'] {
  const ids=state.progress.facts['readReportIds'];const readIds=Array.isArray(ids)?ids:[];
  const reports:GameViewModel['reports']=[{id:'business-current',title:'경영 보고서',read:state.progress.facts['businessReportCalculationExpanded']===true,lines:[
    {label:'회사 자금',value:money(state.company.cashMinor)},{label:'누적 제품 매출',value:money(state.company.lifetimeProductionGrossMinor)},
    {label:'누적 운영비',value:money(state.company.cumulativeOperatingCostMinor)},{label:'영업 순수입',value:money(state.company.operatingNetMinor)},
    {label:'분당 매출',value:`${(fractionToNumber(view.grossMinorPerMinute)/100).toLocaleString('ko-KR',{maximumFractionDigits:4})} C/분`},
    {label:'분당 순이익',value:`${(fractionToNumber(view.netMinorPerMinute)/100).toLocaleString('ko-KR',{maximumFractionDigits:4})} C/분`},
    {label:'순이익 계산',value:'제품별 병목 처리량 × 판매 비중 × 가격 × 80%. 지원금·계약 보너스·주식·배당·상장·이체 수입은 제품 매출에서 제외합니다.'},
    {label:'준비금',value:money(view.reserveMinor)+' · 기본 자동 순이익 15분을 올림한 금액'},
  ]}];
  const account=state.market.realAccount;
  reports.push({id:'investment-current',title:'투자 내역',read:readIds.includes('investment-current'),lines:[
    {label:'투자 현금',value:money(account.cashMinor)},{label:'예약금 / 주문 가능금',value:`${money(reservedCashMinor(account))} / ${money(freeCashMinor(account))}`},
    {label:'총 평가자산',value:money(portfolioValueMinor(state.market))},{label:'입출금 제외 손익',value:money(portfolioPerformanceMinor(state.market))},
    {label:'실현손익 / 누적 배당',value:`${money(account.realizedProfitMinor)} / ${money(account.dividendsMinor)}`},
    {label:'회사 입금 / 회사 출금',value:`${money(account.totalDepositsMinor)} / ${money(account.totalWithdrawalsMinor)}`},
    {label:'손익 계산',value:'투자 현금 + 주식 평가액 + 회사로 출금 − 회사에서 입금. 예약금은 투자 현금에 포함됩니다.'},
  ]});
  if(state.resumeReport) {
    const report=state.resumeReport;
    reports.unshift({id:report.id,title:'오프라인 정산',read:report.acknowledged,lines:[
      {label:'접속 공백',value:duration(report.wallGapMs/1000)},{label:'정산 시간',value:duration(report.recognizedSeconds)+' · 본사·지사·주식 공통'},
      {label:'정산 제외 시간',value:duration(report.discardedSeconds)},{label:'제품 매출',value:money(report.grossMinor)},
      {label:'영업 순수입',value:money(report.operatingNetMinor)},{label:'회사 자금 증감',value:money(report.cashChangeMinor)},
      {label:'투자 자금 증감',value:money(report.marketCashChangeMinor)},{label:'완료 기록',value:report.completedIds.length?report.completedIds.map(namedId).join(' · '):'새 완료 기록 없음'},
      {label:'정산 규칙',value:'이전 운영 조건과 가격 변화를 최대 24시간 정산합니다. 오프라인 추가 배율은 없습니다.'},
    ]});
  }
  if(state.progress.planId>0)reports.push({id:`plan-${state.progress.planId}`,title:'운영 계획',read:readIds.includes(`plan-${state.progress.planId}`),lines:[
    {label:'진행 목표',value:state.progress.pinnedGoalId?namedId(state.progress.pinnedGoalId):'목표 없음'},
    {label:'비교 기준 순이익',value:state.progress.sessionBaselineNet===null?'기준 미저장':`${(state.progress.sessionBaselineNet/100).toLocaleString('ko-KR',{maximumFractionDigits:4})} C/분`},
    {label:'현재 순이익',value:`${(fractionToNumber(view.netMinorPerMinute)/100).toLocaleString('ko-KR',{maximumFractionDigits:4})} C/분`},
    {label:'비교 결과',value:showValue(state.progress.sessionFacts['plan.comparisonConclusion'],'enum')},
    {label:'계획 기록',value:`최근 ${state.progress.planHistory.length}회 저장 · 시작·완료·복귀 확인은 개별 기록`},
    {label:'다음 할 일',value:state.extension.plan?.nextAction||'미작성'},
    {label:'대기 사유',value:state.extension.plan?.blockedReason||'없음'},
    {label:'비교 제품',value:state.extension.plan?.comparedProductIds.length?state.extension.plan.comparedProductIds.map(namedId).join(' · '):'미선택'},
  ]});
  for(const disclosure of state.meta.ipo.disclosures.slice(-10).reverse())reports.push({id:`own-period-${disclosure.periodId}`,title:`우리 회사 제${disclosure.periodId}기 공시`,read:readIds.includes(`own-period-${disclosure.periodId}`),lines:[
    {label:'24시간 제품 매출 / 운영비',value:`${money(disclosure.grossMinor)} / ${money(disclosure.operatingCostMinor)}`},
    {label:'24시간 본업 영업이익',value:money(disclosure.operatingProfitMinor)},{label:'기업 현금 지급 전 / 후',value:`${money(disclosure.cashBeforeMinor)} / ${money(disclosure.cashAfterMinor)}`},
    {label:'총발행 / 창업자 주식',value:`${state.meta.ipo.totalShares}주 / ${state.meta.ipo.founderShares}주 · 지분 ${Number(state.meta.ipo.founderShares*10000n/state.meta.ipo.totalShares)/100}%`},
    {label:'첫 신주 발행 순수입',value:money(state.meta.ipo.netProceedsMinor)},
    {label:'주당 배당 / 기업 총지급',value:`${money(disclosure.dividendPerShareMinor)} / ${money(disclosure.totalDividendMinor)}`},
    {label:'창업자 지급 / NPC 지급',value:`${money(disclosure.founderDividendMinor)} / ${money(disclosure.npcDividendMinor)}`},
    {label:'창업자 개인 자금',value:money(state.meta.ipo.personalCashMinor)+' · 장식 전용, 회사·투자 계좌로 이체 불가'},
    {label:'배당률',value:`이번 공시 흑자의 ${disclosure.payoutBps/100}% · 준비금·주가 하한 적용`},
  ]});
  for(const period of state.meta.companyPeriods.slice(-6).reverse())reports.push({id:`company-period-${period.id}`,title:`제${period.id}기 경영 실적`,read:readIds.includes(`company-period-${period.id}`),lines:[{label:'기간 종료',value:duration(period.endedAt)},{label:'제품 매출',value:money(period.grossMinor)},{label:'운영비',value:money(period.operatingCostMinor)},{label:'영업이익',value:money(period.operatingProfitMinor)},{label:'집계 범위',value:'투자·배당·계약 보너스·지사 이체·상장 수입은 영업이익에서 제외합니다.'}]});
  for(const branch of state.meta.branchHistory.slice(-10).reverse())reports.push({id:`branch-${branch.id}`,title:`지사 ${branch.id} · ${branch.status==='SETTLED'?'정산':'폐업'}`,read:readIds.includes(`branch-${branch.id}`),lines:[{label:'고객 조건',value:branch.condition==='fast'?'소량 계약':'대량 계약'},{label:'운영 시간',value:duration(branch.endedAt-branch.startedAt)},{label:'노하우 산정 순수입',value:money(branch.eligibleProfitMinor)},{label:'본사 이전금',value:money(branch.transferredMinor)},{label:'신규 노하우',value:`${branch.knowledgeGranted}점 · 누적 획득량의 차액 지급`},{label:'폐기 잔액',value:money(branch.remainingCashDestroyedMinor)},{label:'노하우 효과',value:'본사·다음 지사의 처리량과 부서 비용에 적용. 본사 직원·제품·본편 기록 유지.'}]});
  return reports;
}

function buildGrowth(state:GameState,view:CompanyView):NonNullable<GameViewModel['growth']> {
  const extension=state.extension;const active=Object.values(extension.projects).some(project=>project.status==='active');
  const segments=new Set(state.company.portfolio.filter(entry=>entry.shareBps>0).map(entry=>PRODUCT_SEGMENTS[entry.productId]));
  return {segment:extension.customerSegment,seasonLabel:['창작자 고객','기업 고객','생활 고객'][Math.floor(state.company.companySeconds/21600)%3]!,nextSeasonSeconds:21600-state.company.companySeconds%21600,diversityBonusBps:segments.size>=3?1800:segments.size>=2?1200:0,
    projects:GROWTH_PROJECTS.map(definition=>{
      const project=extension.projects[definition.id]!;
      const conditions:ProgressConditionUi[]=[{label:'사무실',current:`${state.company.officeStage}단계`,target:`${definition.stage}단계 이상`,satisfied:state.company.officeStage>=definition.stage},
        {label:'품질',current:String(view.qualityScore),target:`${definition.minimumQuality} 이상`,satisfied:view.qualityScore>=definition.minimumQuality},
        {label:'동시 운영 제품',current:`${state.company.portfolio.filter(entry=>entry.shareBps>0).length}개`,target:`${definition.minimumPortfolioProducts}개 이상`,satisfied:state.company.portfolio.filter(entry=>entry.shareBps>0).length>=definition.minimumPortfolioProducts}];
      if(definition.requiredProductId)conditions.push({label:'납품 제품',current:namedId(definition.requiredProductId),target:'출시 · 판매 비중 0% 초과',satisfied:state.company.products[definition.requiredProductId]?.status==='launched'&&state.company.portfolio.some(entry=>entry.productId===definition.requiredProductId&&entry.shareBps>0)});
      if(definition.afterFlagship)conditions.push({label:'대표작 K08 계약',current:state.company.contracts['K08']?.status==='completed'?'완료':'미완료',target:'완료',satisfied:state.company.contracts['K08']?.status==='completed'});
      if(definition.afterCampaign)conditions.push({label:'본편',current:state.company.campaignCompleted?'완주':'진행 중',target:'완주',satisfied:state.company.campaignCompleted});
      return {id:definition.id,name:definition.name,description:definition.description,status:project.status,costMinor:definition.costMinor.toString(),durationSeconds:definition.durationSeconds,elapsedSeconds:project.eligibleSeconds,quantity:Number(project.creditedQuantityMicro)/1000000,targetQuantity:Number(definition.targetQuantityMicro)/1000000,capacityBonusBps:definition.capacityBonusBps,unlocked:conditions.every(condition=>condition.satisfied)&&!active&&state.company.cashMinor>=definition.costMinor,conditions};
    })};
}

/** Pure projection: no settlement, grants, unlocks, save mutation or future RNG is performed here. */
export function buildGameView(state:GameState,runtime:GameViewModel['runtime']):GameViewModel {
  const company=state.company;const context=companyContext(state);const view=getCompanyView(company,context);
  const observations={...companyObservations(company,view,state.progress),...gameObservations(state)};
  const goals=buildGoals(state,observations);const departmentViews=buildDepartments(company,view,context);
  return {
    company:buildCompanyDetails(state.progress.companyName,company,view,state.progress.strategyPreference,state.progress.endingStyleChoice),
    departments:departmentViews,staff:buildStaff(company),products:buildProducts(company,view,context),research:buildResearch(company),contracts:buildContracts(company),goals,
    gates:ECONOMY.gates.map(gate=>{const goal=GOAL_BY_ID.get(gate.id);if(!goal)throw new Error('게이트 목표 정본이 없습니다.');const status=goalStatus(goal,state.progress,company,observations);return {id:gate.id,name:GOAL_COPY[gate.id]?.title??gate.name,nextStage:gate.nextStage,costMinor:BigInt(gate.officeFeeMinor).toString(),ready:status==='READY',completed:company.approvedGateIds.includes(gate.id),conditions:goal.conditions.map(condition=>conditionUi(condition,observations))};}),
    achievements:ACHIEVEMENTS.map(achievement=>{const record=state.progress.goals[achievement.id];if(!record)throw new Error('업적 상태가 없습니다.');return {id:achievement.id,name:GOAL_COPY[achievement.id]?.title??achievement.name,condition:achievementConditions[achievement.id]??achievement.condition,reward:decorationName(achievement.reward),complete:record.completedAt!==null,claimed:record.claimed};}),
    scenes:[...MAIN_STORIES,...RIVAL_STORIES,...ENDING_STORIES,...STAFF_STORIES].map(story=>({id:story.id,title:story.title,imageId:story.imageId,unlocked:storyUnlocked(state,story.id),read:state.progress.scenes[story.id]!==undefined||state.progress.viewedEndingIds.some(id=>id===story.id),lines:story.lines.map(line=>({...line}))})),
    decorations:buildDecorations(state),placedDecorations:Object.entries(state.progress.decorations).flatMap(([slot,id])=>id===null?[]:[{decorationId:id,slot:['sign','shelf','wall','plant','corner','desk'].indexOf(slot)}]),theme:state.progress.activeEndingTheme??'default',pinnedGoalId:state.progress.planId===0?null:state.progress.pinnedGoalId,pinnedGoal:pinnedGoalView(state,goals),
    unlockedThemeIds:company.campaignCompleted?[...state.progress.viewedEndingIds]:[],
    market:buildMarket(state,context),events:structuredClone(state.events),meta:buildMeta(state),reports:buildReports(state,view),runtime:{...runtime},
    settings:{reducedMotion:state.progress.settings.reducedMotion,largeText:state.progress.settings.largeText,highContrast:state.progress.settings.highContrast,muted:state.progress.settings.soundMuted,volume:state.progress.settings.volume,hideMarketBadge:state.progress.settings.hideMarketBadge,musicVolume:state.progress.settings.musicVolume,effectsVolume:state.progress.settings.effectsVolume,storyAutoAdvance:state.progress.settings.storyAutoAdvance,quickMenuIds:state.progress.settings.quickMenuIds.filter((id):id is PageId=>['departments','staff','products','research','contracts','market','archive','events','decor','group','settings'].includes(id))},
    notifications:state.progress.notifications.map(item=>{
      const goalId=item.id.startsWith('goal:')?item.id.slice(5):null;const goal=goalId?GOAL_BY_ID.get(goalId):null;
      const project=item.id.startsWith('growth:')?GROWTH_PROJECTS.find(entry=>entry.id===item.id.slice(7)):null;
      return {...item,title:goal?`${GOAL_COPY[goal.id]?.title??goal.title} · 달성`:project?`${project.name} · 완료, 처리량 +${project.capacityBonusBps/100}%`:item.title,page:project?'contracts':goal?goalPage(goal):'archive'};
    }),
    growth:buildGrowth(state,view),
    ...(state.extension.plan?{plan:{nextAction:state.extension.plan.nextAction,blockedReason:state.extension.plan.blockedReason,comparedProductIds:[...state.extension.plan.comparedProductIds],comparisonAtSeconds:state.extension.plan.comparisonAtSeconds}}:{}),
  };
}
