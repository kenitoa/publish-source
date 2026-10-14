import { WORLD, ECONOMY } from './catalog';

export interface StoryLine { speaker:string; characterId?:string; text:string }
export interface StoryDefinition { id:string; title:string; imageId:string; officeStage:number; lines:StoryLine[] }
const speakers:Record<string,string>={지안:'F00',코디네이터:'B00',서하늘:'B00',윤해솔:'N01',장도윤:'N02',배온유:'N03'};
export const MAIN_STORIES:StoryDefinition[]=WORLD.sections.filter(section=>/^11\.[2-7] /.test(section.heading)).map((section,index)=>{
  const first=section.paragraphs?.[0] ?? '';
  const lines:StoryLine[]=first.split('\n').filter(Boolean).map(line=>{
    const split=line.indexOf(':');
    const speaker=split>=0?line.slice(0,split).trim():'회사 노트';
    const text=(split>=0?line.slice(split+1):line).trim().replace(/^['‘]|['’]$/g,'');
    const characterId=speakers[speaker];
    return characterId?{speaker,text,characterId}:{speaker,text};
  });
  return {id:`STORY0${index+1}`,title:section.heading.replace(/^11\.\d+ Act \d+ 주요 장면 [—-] /,''),imageId:`STORY0${index+1}`,officeStage:index+1,lines};
});

export const RIVAL_STORIES:StoryDefinition[]=[
  {id:'N01',title:'윤해솔 · 작은 약속을 빠르게',imageId:'STORY03',officeStage:3,lines:[{speaker:'윤해솔',characterId:'N01',text:'빠르게 보내면 그만큼 많은 약속을 지킬 수 있어요. 한 팀만 빠르면 모두 빠른 건 아니니까요. 연결을 한번 봐요.'}]},
  {id:'N02',title:'장도윤 · 오래 써도 좋은 것',imageId:'STORY03',officeStage:3,lines:[{speaker:'장도윤',characterId:'N02',text:'오래 쓰게 만들면, 두 번째 약속도 생기겠죠. 먼저 고칠 하나를 스스로 정하면 됩니다.'}]},
  {id:'N03',title:'배온유 · 함께 커지는 자리',imageId:'STORY03',officeStage:3,lines:[{speaker:'배온유',characterId:'N03',text:'그 약속을 이어갈 팀도 같이 커야 해요. 큰 회사는 책상 수보다 함께 배운 일이 많을 수 있어요.'}]},
];

export const ENDING_STORIES:StoryDefinition[]=[
  {id:'E01',title:'작은 약속이 빠르게 이어졌다',imageId:'END01',officeStage:6,lines:[{speaker:'지안',characterId:'F00',text:'작은 부탁도 오래 기다리게 두지 않는 회사가 되겠습니다.'},{speaker:'윤해솔',characterId:'N01',text:'속도는 숫자보다 약속을 지켰을 때 기억됩니다.'},{speaker:'회사 노트',text:'어제의 작은 책상에서 오늘의 약속으로. 내일의 회사도 이어집니다.'}]},
  {id:'E02',title:'오래 쓰이는 답을 만들었다',imageId:'END02',officeStage:6,lines:[{speaker:'지안',characterId:'F00',text:'고객이 다음에도 같은 제품을 찾는 회사가 되겠습니다.'},{speaker:'장도윤',characterId:'N02',text:'고친 흔적은 약점이 아니라 오래 남으려 했다는 기록이죠.'},{speaker:'회사 노트',text:'완벽해서 남은 것이 아니라, 끝까지 고쳐서 남은 대표작. 내일의 회사도 이어집니다.'}]},
  {id:'E03',title:'함께 커지는 자리를 남겼다',imageId:'END03',officeStage:6,lines:[{speaker:'지안',characterId:'F00',text:'혼자 빨리 가기보다, 다음 사람도 할 수 있는 자리를 만들겠습니다.'},{speaker:'배온유',characterId:'N03',text:'큰 회사는 책상 수보다 함께 배운 일이 많을 수 있어요.'},{speaker:'회사 노트',text:'처음에는 빈 의자였지만, 이제는 서로의 이름을 아는 자리. 내일의 회사도 이어집니다.'}]},
];

/** Short implementation manuscripts follow the 39-episode triggers of GDD 5.9. */
const anecdotes:Record<string,[string,string,string]>={
  B00:['계약 확인은 제가 이어 갈게요. 대표님은 다음 투자를 골라 주세요. 의자를 빌려 시작했지만, 오늘의 작은 약속은 우리 이름으로 남길 수 있어요.',
    '돌아오셨네요. 자리를 비운 시간과 실제 이어진 시간을 따로 적어 두었어요. 서두르지 않아도 됩니다. 오늘 결정할 한 가지만 골라 주세요.',
    '이제 고객이 찾아올 본사가 생겼네요. 창문이 커져도 제가 맡을 반복 업무는 같습니다. 대표님이 다른 선택을 할 여유가 생긴 게 더 반가워요.'],
  S01:['안녕하세요, 민서예요. 첫 고객님의 이름부터 적어 두었습니다. 아직 책상은 작지만 부탁을 기억해 두면, 다음 연락이 왔을 때 반갑게 맞을 수 있어요.',
    '첫 고객님이 다시 연락했어요. 이번엔 우리를 알고 계시네요. 같은 안내를 반복한 시간이 헛된 건 아니었나 봐요. 이제 다음 질문도 차분히 들어 볼게요.',
    '우리 배너가 동네 가게에 걸렸어요. 도현 님과 처음 들었던 부탁을 떠올렸습니다. 큰 기능보다 고객이 원한 한 줄이 먼저 보이니 마음이 놓여요.'],
  S02:['저는 유나예요. 공개된 소식에서 확실한 사실과 추측을 나눠 적겠습니다. 내일의 주가를 맞히겠다는 약속보다, 오늘의 판단 이유를 남기는 편이 좋아요.',
    '같은 표를 오래 봤더니, 뉴스 한 줄보다 기업의 일이 먼저 보이네요. 모르는 부분도 그대로 표시해 두겠습니다. 확신하는 척하는 보고서는 만들고 싶지 않아요.',
    '지역 브랜드의 다음 날을 은재 님과 함께 살펴봤어요. 출시 당일의 숫자만 보면 놓치는 이야기가 있습니다. 고객이 다시 쓰는 이유도 우리 기록에 남겨요.'],
  S03:['건우입니다. 큰 계약도 한 번에 모두 해결하려 하면 막막하죠. 필요한 일을 순서대로 나눠 보겠습니다. 오늘 우리가 지킬 수 있는 범위부터 약속하면 됩니다.',
    '계약을 쪼개 적어 두니 팀이 다음 일을 묻지 않아도 되네요. 서두르는 대신 누가 무엇을 기다리는지 확인했습니다. 그게 오늘의 작은 진전이라고 생각해요.',
    '플랫폼을 기다리던 고객에게 첫 결과를 보냈습니다. 긴 계약의 끝에는 큰 숫자보다 많은 작은 확인이 있더군요. 마지막 납품까지 같은 속도로 책임지겠습니다.'],
  S04:['세진입니다. 서로 다른 조직이 같은 말을 쓴다고 같은 뜻인 건 아니더군요. 먼저 각자의 기대를 연결하겠습니다. 큰 회사가 되어도 대화의 첫 줄은 중요해요.',
    '파트너들과 일할 때 질문을 한 장에 모아 두었습니다. 답을 빨리 내기보다 같은 문제를 보고 있는지 확인했죠. 우리 팀에도 그 기록을 남기고 싶어요.',
    '도시 프로젝트의 통로가 열렸네요. 여러 회사의 작은 기능이 연결된 결과입니다. 어느 한 곳의 성과로만 설명하지 않고, 함께 만든 약속을 소개하겠습니다.'],
  D01:['도현입니다. 사용자가 처음 성공하는 순간을 좋아해요. 기능을 많이 넣기보다 필요한 일이 끝나는지 확인하겠습니다. 민서 님이 들은 부탁부터 같이 볼까요?',
    '같은 기능을 여러 번 고치면서, 처음 써 보는 사람의 망설임을 알게 됐어요. 설명이 줄었다면 코드를 덜 쓴 날도 성과겠죠. 다음 화면도 그렇게 살펴볼게요.',
    '작은 매장 앱을 실제로 써 보는 모습을 봤습니다. 버튼이 많아서 좋은 게 아니라 일이 끝나서 좋다는 말이 남았어요. 첫 성공을 다음 성공으로 이어 가겠습니다.'],
  D02:['서윤입니다. 복잡한 절차에서 없어도 되는 한 단계를 찾아볼게요. 사람을 더 바쁘게 만드는 기획은 피하고 싶어요. 우선 우리 팀이 하는 일을 같이 그려 봐요.',
    '처음에는 표를 더 크게 만들었는데, 지금은 덜 적어도 알아보게 됐어요. 익숙해진 순서를 새 동료에게 설명해 보니 남길 것과 줄일 것이 분명해졌습니다.',
    '교육 패키지를 준비하면서 제품 비중도 다시 봤습니다. 모든 일을 동시에 크게 하기보다 우리 팀에 맞는 조합이 중요하네요. 선택의 이유도 함께 설명하겠습니다.'],
  D03:['하린입니다. 재현할 수 있는 문제를 기록하겠습니다. 실수를 감추는 대신 다시 풀 수 있는 순서로 남기면 좋겠어요. 실패의 횟수보다 같은 질문을 줄이고 싶어요.',
    '문제를 적어 두니 같은 질문을 두 번 하지 않아도 되네요. 지수 님이 고객의 설명을 끝까지 듣고, 제가 다시 확인했습니다. 기록 한 줄이 다음 사람의 시간을 아꼈어요.',
    '개선 도구가 출시됐네요. 처음에는 불편을 모으는 노트였는데 이제는 함께 고치는 방법이 됐습니다. 오래 쓰이는 제품에는 고친 흔적도 보이게 남기겠습니다.'],
  D04:['태오입니다. 처음 만든 시스템의 가치를 먼저 살펴보겠습니다. 규모가 커졌다는 이유로 모든 것을 버릴 필요는 없죠. 여기까지 이어 온 약속부터 이해하고 싶어요.',
    '초기 시스템이 여기까지 버텼네요. 바꿀 부분과 그대로 남길 부분을 나눠 적었습니다. 다음 동료가 같은 질문을 반복하지 않도록 결정 이유도 같이 남기겠습니다.',
    '대표 제품이 출시됐습니다. 처음 빌린 책상에서 만든 작은 흐름이 이 제품 안에도 남아 있어요. 새 기능을 더했지만, 이미 지킨 약속까지 지우지는 않았습니다.'],
  O01:['수빈입니다. 작은 부탁을 끝까지 마무리하겠습니다. 앱을 닫아도 약속은 이어져야 하니까요. 지금 누가 기다리는지, 어느 통로가 좁은지 먼저 확인해 둘게요.',
    '대표님이 쉬는 동안에도 정해진 업무는 이어졌어요. 놓친 시간을 벌충하려고 서두르지 않아도 됩니다. 오늘 처리할 한 가지를 정하면 제가 그 끝을 챙길게요.',
    '예약 안내 서비스가 나왔네요. 도착 시간을 알려 주니 고객도 기다리는 이유를 알게 됐어요. 보내는 속도뿐 아니라 기다리는 사람의 불안도 줄이고 싶습니다.'],
  O02:['지수입니다. 고객이 문제를 설명하는 동안 끝까지 듣겠습니다. 같은 단어라도 상황은 다를 수 있죠. 바로 답을 고르기 전에 무엇이 멈췄는지 같이 확인할게요.',
    '하린 님의 기록에 고객이 겪은 순서를 덧붙였습니다. 원인을 바로 알지 못해도 다음 확인은 안내할 수 있더군요. 기다리는 동안의 설명도 지원이라고 생각해요.',
    '고객 교육 자료를 보니 예전에 들었던 질문이 정리돼 있네요. 질문을 없애려는 게 아니라 누구나 답을 찾게 만들고 싶었어요. 다음 고객의 설명도 잘 듣겠습니다.'],
  O03:['은재입니다. 오늘의 납품 다음에 어떤 사용 경험이 이어지는지 보겠습니다. 끝냈다는 표시만 남기면 다음 부탁을 놓칠 수 있죠. 다시 찾아올 길도 함께 확인할게요.',
    '유나 님과 고객의 다음 날을 살펴봤어요. 출시 소식보다 다시 쓰는 이유가 더 오래 남네요. 당장 크게 보이지 않는 운영 기록도 계속 챙겨 두겠습니다.',
    '물류 안내 서비스가 이어졌습니다. 이동하는 동안에도 다음 사람이 필요한 정보를 볼 수 있네요. 한 번의 완료가 다음 일의 시작이 되도록 통로를 정리하겠습니다.'],
  O04:['우진입니다. 조직이 커질수록 사람의 시간을 잊기 쉬워요. 기다리는 일이 어디에 쌓이는지 살펴보겠습니다. 건물의 크기보다 연결된 약속이 먼저 보여야 하니까요.',
    '팀의 일이 많아져도 설명할 한 줄은 남겨 두었습니다. 오래 걸리는 일을 재촉하기 전에 막힌 이유부터 확인했죠. 누구나 다음 행동을 알 수 있는 운영을 만들고 싶어요.',
    '건물이 커져도, 누가 기다리고 있는지는 놓치지 맙시다. 도시 대시보드에 많은 숫자가 있지만 그 뒤에는 사람이 있어요. 다음 담당자도 같은 마음으로 볼 수 있게 남기겠습니다.'],
};
const linkedProducts:Record<string,string>={S01:'P02',S02:'P06',S03:'P07',S04:'P11',D01:'P04',D02:'P05',D03:'P09',D04:'P12',O01:'P03',O02:'P05',O03:'P08',O04:'P10'};
export interface StaffAnecdote extends StoryDefinition {staffId:string;trigger:'hire'|'rank'|'product'|'resume'|'office';productId?:string}
export const STAFF_STORIES:StaffAnecdote[]=Object.entries(anecdotes).flatMap(([staffId,texts])=>texts.map((text,index)=>{
  const definition=ECONOMY.staff.roles.find(person=>person.id===staffId);
  const productId=linkedProducts[staffId];
  const trigger=staffId==='B00'?(index===0?'hire':index===1?'resume':'office'):(index===0?'hire':index===1?'rank':'product');
  const base:StaffAnecdote={id:`STAFF_${staffId}_${index+1}`,title:`${definition?.name ?? '서하늘'} · ${['첫 인사','이어 온 시간','다음 약속'][index]}`,imageId:'TEAM01',officeStage:1,staffId,trigger,lines:[{speaker:definition?.name ?? '서하늘',characterId:staffId,text}]};
  return productId?{...base,productId}:base;
}));
