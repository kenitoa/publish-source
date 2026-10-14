export const EVENT_IDS = ['EV01', 'EV02', 'EV03'] as const;
export type EventId = (typeof EVENT_IDS)[number];
export type EventDepartment = 'sales' | 'development' | 'delivery';
export type EventCard = 'guide' | 'maker' | 'connector';
export type EventProduct = 'A' | 'B' | 'C';
export type EventGoal = 'result' | 'count';
export type EventLayout = Record<EventCard, EventDepartment | null>;
export type EventStatus = 'AVAILABLE' | 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
export interface EventProject {
  id: EventId; status: EventStatus; run: number; revision: number;
  points: number; capacity: Record<EventDepartment, number>;
  layout: EventLayout; comparisonSeen: boolean; goalSuccessIds: string[];
  selection: { product: EventProduct; goal: EventGoal } | null;
  completedCount: number; resultSnapshot: Record<EventDepartment, number> | null;
}
export interface EventState {
  activeId: EventId | null; projects: Record<EventId, EventProject>;
  ownedRewardIds: string[]; receipts: Record<string, { signature: string; result: EventResult }>;
}
export interface EventResult { ok: boolean; code: string; message: string; preview?: Record<EventDepartment, number> }
export type EventCommand =
  | { type: 'start'; eventId: EventId }
  | { type: 'pause' }
  | { type: 'restart'; eventId: EventId }
  | { type: 'upgrade'; department: EventDepartment }
  | { type: 'compare'; layout?: EventLayout }
  | { type: 'apply-product'; product: EventProduct; goal: EventGoal }
  | { type: 'apply-layout'; layout: EventLayout }
  | { type: 'save' }
  | { type: 'claim'; eventId: EventId };

const departments: EventDepartment[] = ['sales', 'development', 'delivery'];
const cards: EventCard[] = ['guide', 'maker', 'connector'];
const specialty: Record<EventCard, EventDepartment> = { guide: 'sales', maker: 'development', connector: 'delivery' };
export const EVENT_REWARDS: Record<EventId, string[]> = {
  EV01: ['decor_event_fair', 'scene_EV01'],
  EV02: ['decor_customer_memo', 'scene_EV02'],
  EV03: ['decor_together_photo', 'scene_EV03'],
};
export const EVENT_PRODUCT_RESULTS: Record<EventProduct, { throughput: number; netTenths: number }> = {
  A: { throughput: 6, netTenths: 240 },
  B: { throughput: 3, netTenths: 216 },
  C: { throughput: 2, netTenths: 252 },
};

function initial(id: EventId, run = 1, completedCount = 0): EventProject {
  return { id, status: 'AVAILABLE', run, revision: 0, points: id === 'EV01' ? 9 : 0,
    capacity: id === 'EV01' ? { sales: 4, development: 2, delivery: 3 } : { sales: 3, development: 3, delivery: 3 },
    layout: { guide: null, maker: null, connector: null }, comparisonSeen: false,
    goalSuccessIds: [], selection: null, completedCount, resultSnapshot: null };
}
export function createEventState(): EventState {
  return { activeId: null, projects: { EV01: initial('EV01'), EV02: initial('EV02'), EV03: initial('EV03') }, ownedRewardIds: [], receipts: {} };
}
export function eventUnlocked(id: EventId, companyAct: number): boolean {
  return companyAct >= (id === 'EV01' ? 2 : id === 'EV02' ? 3 : 4);
}
export function validEventLayout(layout: EventLayout, full = false): boolean {
  if (!layout || Object.keys(layout).length !== 3 || !cards.every(card => Object.hasOwn(layout, card))) return false;
  const occupied: EventDepartment[] = [];
  for (const card of cards) {
    const slot = layout[card];
    if (slot === null && !full) continue;
    if (slot === null || !departments.includes(slot) || occupied.includes(slot)) return false;
    occupied.push(slot);
  }
  return !full || occupied.length === 3;
}
export function eventLayoutCapacity(layout: EventLayout): Record<EventDepartment, number> {
  const capacity = { sales: 3, development: 3, delivery: 3 };
  for (const card of cards) {
    const slot = layout[card];
    if (slot !== null) capacity[slot] += specialty[card] === slot ? 3 : 1;
  }
  return capacity;
}
export function moveEventCard(layout: EventLayout, card: EventCard, department: EventDepartment): EventLayout {
  const next = { ...layout };
  const occupied = cards.find(other => other !== card && next[other] === department);
  if (occupied) next[occupied] = next[card];
  next[card] = department;
  return next;
}
export function applyEventCommand(current: EventState, command: EventCommand, companyAct: number, requestId: string): { state: EventState; result: EventResult } {
  if (!command || !['start','pause','restart','upgrade','compare','apply-product','apply-layout','save','claim'].includes(command.type)) return {state:current,result:{ok:false,code:'INVALID_COMMAND',message:'지원하지 않는 체험 명령입니다.'}};
  const signature = JSON.stringify(command);
  const prior = current.receipts[requestId];
  if (prior) return { state: current, result: prior.signature === signature ? prior.result : { ok: false, code: 'REQUEST_CONFLICT', message: '같은 요청의 내용이 달라졌습니다.' } };
  const state = structuredClone(current);
  const done = (ok: boolean, code: string, message: string, preview?: Record<EventDepartment, number>) => {
    const result: EventResult = preview ? { ok, code, message, preview } : { ok, code, message };
    state.receipts[requestId] = { signature, result };
    return { state, result };
  };
  if (!requestId.trim()) return { state: current, result: { ok: false, code: 'INVALID_REQUEST', message: '요청 식별자가 없습니다.' } };
  if (command.type === 'start' || command.type === 'restart' || command.type === 'claim') {
    if (!EVENT_IDS.includes(command.eventId) || !eventUnlocked(command.eventId, companyAct)) return done(false, 'LOCKED', '본편의 다음 장에서 열리는 체험입니다.');
    let project = state.projects[command.eventId];
    if (command.type === 'claim') {
      if (project.status === 'ARCHIVED') return done(true, 'ALREADY_CLAIMED', '이미 받은 외형과 장면입니다.');
      if (project.status !== 'COMPLETED') return done(false, 'NOT_COMPLETED', '먼저 체험의 조건을 완료해 주세요.');
      state.ownedRewardIds = [...new Set([...state.ownedRewardIds, ...EVENT_REWARDS[project.id]])];
      project.status = 'ARCHIVED'; project.revision += 1;
      return done(true, 'CLAIMED', '무료 외형과 완료 장면을 기록관에 남겼습니다.');
    }
    if (command.type === 'start' && (project.status === 'COMPLETED' || project.status === 'ARCHIVED')) return done(false, 'RESTART_REQUIRED', '기존 결과를 보거나 무료 재시작을 선택해 주세요.');
    if (state.activeId && state.activeId !== command.eventId) {
      const previous = state.projects[state.activeId];
      if (previous.status === 'ACTIVE') previous.status = 'PAUSED';
    }
    if (command.type === 'restart') {
      project = initial(project.id, project.run + 1, project.completedCount);
      state.projects[project.id] = project;
    }
    project.status = 'ACTIVE'; project.revision += 1; state.activeId = project.id;
    return done(true, 'ACTIVE', '체험을 이어갑니다. 회사와 투자 계좌는 그대로 운영됩니다.');
  }
  const project = state.activeId ? state.projects[state.activeId] : null;
  if (!project || project.status !== 'ACTIVE') return done(false, 'NO_ACTIVE_EVENT', '먼저 체험을 시작해 주세요.');
  if (command.type === 'pause') {
    project.status = 'PAUSED'; project.revision += 1; state.activeId = null;
    return done(true, 'PAUSED', '진행을 보관했습니다. 언제든 이어 할 수 있습니다.');
  }
  if (command.type === 'upgrade') {
    if (project.id !== 'EV01' || !departments.includes(command.department)) return done(false, 'INVALID_ACTION', '이 체험에서는 해당 업그레이드를 할 수 없습니다.');
    const start = { sales: 4, development: 2, delivery: 3 };
    if (project.capacity[command.department] >= start[command.department] + 2) return done(false, 'CAP_REACHED', '이 부서는 체험 증가 상한 +2에 도달했습니다.');
    if (project.points < 3) return done(false, 'NOT_ENOUGH_POINTS', '작업점수 3W가 필요합니다. 무료 초기화로 다시 선택할 수 있습니다.');
    project.points -= 3; project.capacity[command.department] += 1; project.revision += 1;
    return done(true, 'UPGRADED', '체험 부서의 처리량을 올렸습니다.');
  }
  if (command.type === 'compare') {
    if (project.id === 'EV03') {
      if (!command.layout || !validEventLayout(command.layout, true) || JSON.stringify(cards.map(card => command.layout?.[card])) === JSON.stringify(cards.map(card => project.layout[card]))) return done(false, 'INVALID_COMPARISON', '현재와 다른 유효한 전체 배치를 비교해 주세요.');
      project.comparisonSeen = true; project.revision += 1;
      return done(true, 'COMPARED', '다른 배치의 처리량을 비교했습니다. 실제 배치는 그대로입니다.', eventLayoutCapacity(command.layout));
    }
    project.comparisonSeen = true; project.revision += 1;
    return done(true, 'COMPARED', project.id === 'EV01' ? '초기 15분 예시 30W와 현재 처리량을 비교했습니다. 실제 시간이 흐른 보상은 아닙니다.' : 'A 24점·B 21.6점·C 25.2점/분과 완료 건수를 비교했습니다.');
  }
  if (command.type === 'apply-product') {
    if (project.id !== 'EV02' || !['A', 'B', 'C'].includes(command.product) || !['result', 'count'].includes(command.goal)) return done(false, 'INVALID_ACTION', '유효한 체험 제품과 목표를 선택해 주세요.');
    project.selection = { product: command.product, goal: command.goal };
    const values = EVENT_PRODUCT_RESULTS[command.product];
    const success = command.goal === 'result' ? values.netTenths >= 250 : values.throughput >= 5;
    const id = command.goal === 'result' ? 'EV02-02' : 'EV02-03';
    if (success && !project.goalSuccessIds.includes(id)) project.goalSuccessIds.push(id);
    project.revision += 1;
    return done(true, success ? 'GOAL_SUCCESS' : 'TRY_ANOTHER', success ? '선택한 목표를 만족했습니다.' : '이 목표에는 다른 제품이 더 잘 맞습니다. 무료로 다시 고를 수 있습니다.');
  }
  if (command.type === 'apply-layout') {
    if (project.id !== 'EV03' || !validEventLayout(command.layout)) return done(false, 'INVALID_LAYOUT', '카드와 부서의 중복 없는 배치를 선택해 주세요.');
    project.layout = { ...command.layout }; project.capacity = eventLayoutCapacity(project.layout); project.revision += 1;
    return done(true, 'LAYOUT_APPLIED', '체험 배치를 적용했습니다. 본업 직원의 소속과 능력은 그대로입니다.');
  }
  const minimum = Math.min(...departments.map(department => project.capacity[department]));
  const complete = project.comparisonSeen && (project.id === 'EV01' ? minimum >= 4 : project.id === 'EV02' ? ['EV02-02', 'EV02-03'].every(id => project.goalSuccessIds.includes(id)) : minimum >= 6 && validEventLayout(project.layout, true));
  if (!complete) return done(false, 'GOALS_INCOMPLETE', '조건·비교 확인·실제 적용을 모두 완료한 뒤 저장해 주세요.');
  project.status = 'COMPLETED'; project.completedCount += 1; project.resultSnapshot = { ...project.capacity }; project.revision += 1; state.activeId = null;
  return done(true, 'COMPLETED', '체험 결과를 저장했습니다. 무료 외형은 한 번만 받을 수 있습니다.');
}

export function validateEventState(value: unknown): value is EventState {
  const record = (input: unknown): input is Record<string,unknown> => typeof input==='object'&&input!==null&&!Array.isArray(input);
  const count = (input: unknown): input is number => typeof input==='number'&&Number.isSafeInteger(input)&&input>=0;
  if (!record(value)||!(value['activeId']===null||(typeof value['activeId']==='string'&&EVENT_IDS.some(id=>id===value['activeId'])))||!record(value['projects'])||Object.keys(value['projects']).length!==3||!Array.isArray(value['ownedRewardIds'])||
    !value['ownedRewardIds'].every(id=>typeof id==='string'&&Object.values(EVENT_REWARDS).flat().includes(id))||new Set(value['ownedRewardIds']).size!==value['ownedRewardIds'].length||!record(value['receipts']))return false;
  for(const raw of Object.values(value['receipts']))if(!record(raw)||typeof raw['signature']!=='string'||!record(raw['result'])||typeof raw['result']['ok']!=='boolean'||typeof raw['result']['code']!=='string'||typeof raw['result']['message']!=='string')return false;
  let activeCount=0;
  for(const id of EVENT_IDS) {
    const raw=value['projects'][id];
    if(!record(raw)||raw['id']!==id||!['AVAILABLE','ACTIVE','PAUSED','COMPLETED','ARCHIVED'].includes(String(raw['status']))||!count(raw['run'])||raw['run']<1||!count(raw['revision'])||!count(raw['points'])||!count(raw['completedCount'])||typeof raw['comparisonSeen']!=='boolean'||!record(raw['capacity'])||
      !record(raw['layout'])||!validEventLayout(raw['layout'] as EventLayout)||!Array.isArray(raw['goalSuccessIds'])||new Set(raw['goalSuccessIds']).size!==raw['goalSuccessIds'].length)return false;
    for(const department of departments)if(!count(raw['capacity'][department]))return false;
    const project=raw as unknown as EventProject;
    if(project.completedCount>project.run||project.points>9)return false;
    if(project.status==='ACTIVE'){activeCount+=1;if(value['activeId']!==id)return false;}
    else if(value['activeId']===id)return false;
    if(project.id==='EV01') {
      const start={sales:4,development:2,delivery:3};const spent=departments.reduce((sum,d)=>sum+project.capacity[d]-start[d],0);
      if(departments.some(d=>project.capacity[d]<start[d]||project.capacity[d]>start[d]+2)||project.points!==9-spent*3||project.selection!==null||project.goalSuccessIds.length!==0)return false;
    } else if(project.points!==0)return false;
    if(project.id==='EV02') {
      if(project.goalSuccessIds.some(goal=>!['EV02-02','EV02-03'].includes(goal))||departments.some(d=>project.capacity[d]!==3))return false;
      if(project.selection!==null&&(!record(project.selection)||!['A','B','C'].includes(project.selection.product)||!['result','count'].includes(project.selection.goal)))return false;
    } else if(project.id==='EV03') {
      const expected=eventLayoutCapacity(project.layout);
      if(departments.some(d=>project.capacity[d]!==expected[d])||project.selection!==null||project.goalSuccessIds.length!==0)return false;
    }
    if(project.status==='COMPLETED'||project.status==='ARCHIVED') {
      if(!project.comparisonSeen||project.completedCount<1||!record(project.resultSnapshot)||departments.some(d=>project.resultSnapshot?.[d]!==project.capacity[d]))return false;
      const minimum=Math.min(...departments.map(d=>project.capacity[d]));
      if(project.id==='EV01'?minimum<4:project.id==='EV02'?!['EV02-02','EV02-03'].every(goal=>project.goalSuccessIds.includes(goal)):minimum<6||!validEventLayout(project.layout,true))return false;
    } else if(project.resultSnapshot!==null)return false;
    if(project.status==='ARCHIVED'&&!EVENT_REWARDS[id].every(reward=>(value['ownedRewardIds'] as string[]).includes(reward)))return false;
    if(EVENT_REWARDS[id].some(reward=>(value['ownedRewardIds'] as string[]).includes(reward))&&(!EVENT_REWARDS[id].every(reward=>(value['ownedRewardIds'] as string[]).includes(reward))||project.completedCount<1))return false;
  }
  return activeCount===(value['activeId']===null?0:1);
}
