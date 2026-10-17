import { ECONOMY } from './catalog';

export interface StoryLine { speaker:string; characterId?:string; text:string }
export interface StoryDefinition { id:string; title:string; imageId:string; officeStage:number; lines:StoryLine[] }

export const MAIN_STORIES:StoryDefinition[]=[
  {id:'STORY01',title:'창업',imageId:'STORY01',officeStage:1,lines:[
    {speaker:'지안',characterId:'F00',text:'사무실은 좁지만 일단 시작해 보죠. 첫 주문은 뭔가요?'},
    {speaker:'이웃 고객',text:'가게 주문 자료를 정리해 주세요. 밀린 주문부터 확인할 수 있으면 좋겠어요.'},
    {speaker:'지안',characterId:'F00',text:'네. 주문 접수부터 납품까지 확인해 볼게요.'},
    {speaker:'매니저',characterId:'B00',text:'반복 업무는 제가 맡겠습니다. 대표님은 부서와 제품을 관리해 주세요.'},
    {speaker:'지안',characterId:'F00',text:'그럼 매니저 채용부터 확인할게요.'},
    {speaker:'이웃 고객',text:'완성되면 연락 주세요. 가게에서 써 볼게요.'},
  ]},
  {id:'STORY02',title:'사업 확장',imageId:'STORY02',officeStage:2,lines:[
    {speaker:'지안',characterId:'F00',text:'새 사무실은 좀 넓네요. 제품도 늘려 볼까요?'},
    {speaker:'윤해솔',characterId:'N01',text:'주문부터 확인해 봐요. 납품이 밀리고 있어요.'},
    {speaker:'지안',characterId:'F00',text:'개발은 끝났는데 고객에게 보내는 속도가 느리네요.'},
    {speaker:'윤해솔',characterId:'N01',text:'세 부서 중 가장 느린 부서가 생산량을 결정해요.'},
    {speaker:'지안',characterId:'F00',text:'납품 부서부터 강화해야겠어요.'},
    {speaker:'윤해솔',characterId:'N01',text:'강화 전후 생산량도 비교해 보세요.'},
  ]},
  {id:'STORY03',title:'경영 전략',imageId:'STORY03',officeStage:3,lines:[
    {speaker:'윤해솔',characterId:'N01',text:'저는 납품 속도를 먼저 봐요. 주문이 밀리면 생산부터 조정하죠.'},
    {speaker:'장도윤',characterId:'N02',text:'저는 품질을 챙깁니다. 품질 조건이 있는 계약도 있으니까요.'},
    {speaker:'배온유',characterId:'N03',text:'저는 직원 배치부터 봐요. 조합에 따라 효과가 달라지거든요.'},
    {speaker:'지안',characterId:'F00',text:'셋 다 하려면 돈이 꽤 들겠네요.'},
    {speaker:'장도윤',characterId:'N02',text:'지금 필요한 것부터 고르세요. 전략은 나중에 바꿔도 됩니다.'},
    {speaker:'지안',characterId:'F00',text:'회사 현황을 보고 우선순위를 정할게요.'},
  ]},
  {id:'STORY04',title:'매출 분석',imageId:'STORY04',officeStage:4,lines:[
    {speaker:'지안',characterId:'F00',text:'매출은 늘었는데 어떤 제품이 유리한지 모르겠어요.'},
    {speaker:'장도윤',characterId:'N02',text:'단가와 분당 생산량을 같이 보세요.'},
    {speaker:'지안',characterId:'F00',text:'운영비를 뺀 순이익도 비교해야겠네요.'},
    {speaker:'장도윤',characterId:'N02',text:'네. 비싼 제품도 작업량이 많으면 생산이 느릴 수 있어요.'},
    {speaker:'지안',characterId:'F00',text:'현재 부서 용량에 맞춰 배분을 바꿔 볼게요.'},
    {speaker:'장도윤',characterId:'N02',text:'바꾸기 전 수치를 저장하면 비교하기 편합니다.'},
  ]},
  {id:'STORY05',title:'자동 운영',imageId:'STORY05',officeStage:5,lines:[
    {speaker:'지안',characterId:'F00',text:'며칠 쉬었는데 회사는 그대로네요.'},
    {speaker:'배온유',characterId:'N03',text:'네. 접속하지 않은 동안에도 최대 24시간까지 운영돼요.'},
    {speaker:'지안',characterId:'F00',text:'보고서에 생산 수익과 끝난 작업이 나와 있네요.'},
    {speaker:'배온유',characterId:'N03',text:'인정된 시간 이후에는 멈춥니다. 초과 시간도 보고서에서 볼 수 있어요.'},
    {speaker:'지안',characterId:'F00',text:'남은 연구부터 확인해야겠어요.'},
    {speaker:'배온유',characterId:'N03',text:'다음 목표를 저장해 두면 다시 접속했을 때 찾기 쉬워요.'},
  ]},
  {id:'STORY06',title:'대표 기업',imageId:'STORY06',officeStage:6,lines:[
    {speaker:'지안',characterId:'F00',text:'이제 대표 제품과 마지막 계약이 남았네요.'},
    {speaker:'윤해솔',characterId:'N01',text:'생산량을 확인하세요. 납품할 수량이 많습니다.'},
    {speaker:'장도윤',characterId:'N02',text:'선행 연구도 빠뜨리지 말고요.'},
    {speaker:'배온유',characterId:'N03',text:'직원 채용과 배치도 점검해 보세요.'},
    {speaker:'지안',characterId:'F00',text:'마지막으로 어떤 회사가 됐는지 정하면 되겠군요.'},
    {speaker:'세 대표',text:'성장, 품질, 인재 중에서 고르세요. 엔딩 뒤에도 경영은 계속할 수 있어요.'},
  ]},
];

export const RIVAL_STORIES:StoryDefinition[]=[
  {id:'N01',title:'윤해솔 · 성장',imageId:'STORY03',officeStage:3,lines:[{speaker:'윤해솔',characterId:'N01',text:'주문이 밀리면 가장 느린 부서부터 봐요. 강화했을 때 생산량이 얼마나 늘어나는지도 확인하고요.'}]},
  {id:'N02',title:'장도윤 · 품질',imageId:'STORY03',officeStage:3,lines:[{speaker:'장도윤',characterId:'N02',text:'품질 연구를 하면 받을 수 있는 계약이 늘어요. 필요한 점수와 연구 비용부터 비교해 보세요.'}]},
  {id:'N03',title:'배온유 · 인재',imageId:'STORY03',officeStage:3,lines:[{speaker:'배온유',characterId:'N03',text:'직원은 채용한 뒤 배치해야 효과가 있어요. 시너지 조합과 멘토 슬롯도 확인해 보세요.'}]},
];

export const ENDING_STORIES:StoryDefinition[]=[
  {id:'E01',title:'성장',imageId:'END01',officeStage:6,lines:[
    {speaker:'지안',characterId:'F00',text:'첫 주문을 받던 때보다 규모가 많이 커졌네요. 앞으로도 생산과 납품에 투자하겠습니다.'},
    {speaker:'윤해솔',characterId:'N01',text:'대표 계약까지 마쳤군요. 다음에는 더 큰 주문도 받을 수 있겠어요.'},
    {speaker:'회사 기록',text:'성장 엔딩 완료. 본사 경영, 지사 운영, 상장을 계속할 수 있습니다.'},
  ]},
  {id:'E02',title:'품질',imageId:'END02',officeStage:6,lines:[
    {speaker:'지안',characterId:'F00',text:'대표 제품을 출시했습니다. 앞으로도 연구와 제품 개선에 투자하겠습니다.'},
    {speaker:'장도윤',characterId:'N02',text:'이제 다음 제품을 준비해도 되겠군요. 기존 제품의 품질도 계속 챙기세요.'},
    {speaker:'회사 기록',text:'품질 엔딩 완료. 본사 경영, 지사 운영, 상장을 계속할 수 있습니다.'},
  ]},
  {id:'E03',title:'인재',imageId:'END03',officeStage:6,lines:[
    {speaker:'지안',characterId:'F00',text:'직원들과 대표 계약을 마쳤습니다. 앞으로도 채용과 교육에 투자하겠습니다.'},
    {speaker:'배온유',characterId:'N03',text:'팀이 꽤 커졌네요. 직원 배치와 숙련도를 확인하면서 운영해 봐요.'},
    {speaker:'회사 기록',text:'인재 엔딩 완료. 본사 경영, 지사 운영, 상장을 계속할 수 있습니다.'},
  ]},
];

/** Each employee retains the three original episode IDs and unlock triggers. */
const anecdotes:Record<string,[string,string,string]>={
  B00:[
    '서하늘입니다. 주문 접수와 반복 업무를 맡을게요. 대표님은 부서 투자와 제품 개발을 관리해 주세요.',
    '다녀오셨어요? 접속하지 않은 동안의 수익과 완료된 작업을 정리했습니다.',
    '이사 정리 끝났습니다. 이전 사무실의 직원과 제품도 모두 확인했어요.',
  ],
  S01:[
    '민서입니다. 영업을 맡았어요. 고객 명단과 주문 내용부터 정리하겠습니다.',
    '단골 고객에게 다시 주문이 왔어요. 이전 상담 내역을 적어 둔 게 도움이 됐네요.',
    '홍보 배너가 나왔네요. 가게 이름과 연락처가 잘 보이는지 고객에게 확인해 볼게요.',
  ],
  S02:[
    '유나입니다. 공개된 기업 소식과 영업 자료를 정리할게요. 확인 안 된 내용은 따로 표시하겠습니다.',
    '기업별 자료 정리가 끝났어요. 실적과 뉴스 날짜를 같이 적어 뒀습니다.',
    '브랜드 사이트가 출시됐네요. 은재 님과 고객의 재방문 기록을 확인하고 있어요.',
  ],
  S03:[
    '건우입니다. 큰 계약을 맡겠습니다. 납품할 제품과 수량부터 확인할게요.',
    '계약별 담당자와 일정을 정리했습니다. 다음 작업은 표에서 바로 볼 수 있어요.',
    '예약 플랫폼을 고객에게 소개했습니다. 사용법 문의가 오면 제가 먼저 확인하겠습니다.',
  ],
  S04:[
    '세진입니다. 기업 간 계약을 담당할게요. 파트너가 요구하는 기능부터 확인하겠습니다.',
    '파트너들의 문의를 정리했어요. 공통으로 필요한 기능도 몇 개 보입니다.',
    '기업 연동 기능이 나왔네요. 각 회사의 연결 상태를 확인한 뒤 고객에게 안내하겠습니다.',
  ],
  D01:[
    '도현입니다. 개발을 맡았습니다. 민서 님이 정리한 고객 요청부터 볼게요.',
    '처음 쓰는 고객이 자주 묻는 부분을 고쳤어요. 버튼 설명도 줄였습니다.',
    '매장 관리 앱이 나왔습니다. 주문 확인부터 매출 조회까지 테스트했어요.',
  ],
  D02:[
    '서윤입니다. 작업 절차와 화면을 설계합니다. 지금 업무 순서부터 확인할게요.',
    '새 직원도 따라 할 수 있게 작업 순서를 정리했어요. 중복된 확인 절차는 뺐습니다.',
    '교육 패키지 준비가 끝났어요. 제품을 처음 쓰는 고객에게 안내하면 됩니다.',
  ],
  D03:[
    '하린입니다. 품질 검사를 맡을게요. 문제가 생기면 재현 순서부터 적겠습니다.',
    '지수 님이 받은 문의로 오류를 재현했어요. 수정 후 같은 순서로 다시 확인했습니다.',
    '데이터 보고서가 나왔네요. 집계 기준과 누락된 항목이 없는지 확인했습니다.',
  ],
  D04:[
    '태오입니다. 시스템 개발을 맡겠습니다. 현재 구조와 처리 한도부터 확인할게요.',
    '사용량이 늘어 느려진 부분을 고쳤습니다. 기존 기능도 다시 점검했어요.',
    '통합 업무 플랫폼 출시가 끝났습니다. 기존 서비스에서 쓰던 기능도 옮겨 뒀어요.',
  ],
  O01:[
    '수빈입니다. 납품을 담당할게요. 밀린 주문과 출고 순서부터 확인하겠습니다.',
    '접수된 주문은 계속 처리하고 있습니다. 완료 건은 보고서에 적어 뒀어요.',
    '예약 안내 서비스가 나왔네요. 고객이 예약 시간을 바로 확인할 수 있게 됐어요.',
  ],
  O02:[
    '지수입니다. 고객 지원을 맡았어요. 어떤 상황에서 문제가 생겼는지부터 물어볼게요.',
    '고객이 알려 준 사용 순서를 하린 님에게 전달했어요. 원인을 찾을 때 도움이 됐대요.',
    '교육 자료에 자주 묻는 질문을 추가했어요. 다음 문의부터 안내할 수 있습니다.',
  ],
  O03:[
    '은재입니다. 납품 이후의 이용 현황을 확인할게요. 재주문과 문의도 정리하겠습니다.',
    '유나 님과 재방문 기록을 봤어요. 출시 후에도 자주 쓰는 기능이 따로 있네요.',
    '배송 관리 기능이 나왔습니다. 담당자가 바뀌어도 배송 상태를 확인할 수 있어요.',
  ],
  O04:[
    '우진입니다. 운영 전체를 점검할게요. 어느 부서에 일이 쌓이는지부터 보겠습니다.',
    '대기 중인 작업의 원인을 정리했어요. 인력 부족과 작업량 초과를 따로 표시했습니다.',
    '에너지 관리 기능이 나왔습니다. 사용량이 늘어나는 시간부터 확인해 볼게요.',
  ],
};
const linkedProducts:Record<string,string>={S01:'P02',S02:'P06',S03:'P07',S04:'P11',D01:'P04',D02:'P05',D03:'P09',D04:'P12',O01:'P03',O02:'P05',O03:'P08',O04:'P10'};
export interface StaffAnecdote extends StoryDefinition {staffId:string;trigger:'hire'|'rank'|'product'|'resume'|'office';productId?:string}
export const STAFF_STORIES:StaffAnecdote[]=Object.entries(anecdotes).flatMap(([staffId,texts])=>texts.map((text,index)=>{
  const definition=ECONOMY.staff.roles.find(person=>person.id===staffId);
  const productId=linkedProducts[staffId];
  const trigger=staffId==='B00'?(index===0?'hire':index===1?'resume':'office'):(index===0?'hire':index===1?'rank':'product');
  const name=staffId==='B00'?'매니저':definition?.name ?? '서하늘';
  const episode=staffId==='B00'?['채용','복귀 보고','사무실 이전'][index]:['입사','숙련도 상승','제품 출시'][index];
  const base:StaffAnecdote={id:`STAFF_${staffId}_${index+1}`,title:`${name} · ${episode}`,imageId:'TEAM01',officeStage:1,staffId,trigger,lines:[{speaker:name,characterId:staffId,text}]};
  return productId?{...base,productId}:base;
}));
