import { describe, expect, it } from 'vitest';
import { createGame, tickGame } from '../domain/game';
import { applyMetaCommand } from '../domain/meta';
import { applyCompanyCommand } from '../domain/company';
import { buildGameView } from './view-model';
import { GOAL_CATALOG } from '../content/catalog';
import { GOAL_COPY } from '../content/goal-copy';

const runtime={busy:false,readOnly:false,loading:false,savedAt:null,error:null};
const seed='0123456789abcdef0123456789abcdef';
const initial=()=>createGame(0,seed,'11111111-1111-4111-8111-111111111111');

describe('authoritative presentation projection',()=>{
  it('keeps saved goal and reward identities while displaying the revised wording',()=>{
    const state=initial();
    state.progress.ownedRewards.push('함께 만든 지도','도시와 맺은 약속','열린 회사 박물관');
    state.progress.notifications.push({id:'goal:Q01',title:'예전 목표 제목',atSeconds:0,read:false});
    const before=structuredClone(state);const view=buildGameView(state,runtime);
    expect(Object.keys(GOAL_COPY).sort()).toEqual(GOAL_CATALOG.map(goal=>goal.id).sort());
    expect(view.goals.map(goal=>goal.id)).toEqual(GOAL_CATALOG.map(goal=>goal.id));
    for(const goal of view.goals)expect(goal.title).toBe(GOAL_COPY[goal.id]!.title);
    expect(view.notifications?.find(item=>item.id==='goal:Q01')).toMatchObject({id:'goal:Q01',title:'창업 지원금 · 달성',atSeconds:0,read:false});
    for(const [id,name] of [['함께 만든 지도','고객 지도'],['도시와 맺은 약속','유통망 기념패'],['열린 회사 박물관','회사 박물관']]) {
      expect(view.decorations.find(item=>item.id===id)).toMatchObject({id,name,owned:true});
    }
    expect(state).toEqual(before);
  });
  it('includes the complete playable content catalog and preserves exact money strings',()=>{
    const state=initial();const view=buildGameView(state,runtime);
    expect(view.goals).toHaveLength(147);expect(view.achievements).toHaveLength(24);expect(view.gates).toHaveLength(6);
    expect(view.staff).toHaveLength(12);expect(view.products).toHaveLength(12);expect(view.research).toHaveLength(12);expect(view.contracts).toHaveLength(12);expect(view.scenes).toHaveLength(51);
    expect(view.market.stocks).toHaveLength(6);expect(view.company.cashMinor).toBe('20000');expect(view.company.grantRecorded).toBe(false);
    expect(view.market.investmentCashMinor).toBe('0');expect(view.market.practice.cashMinor).toBe('100000');expect(view.market.practice.active).toBe(false);
    expect(view.company.netMinorPerMinute).toBe(400);expect(view.company.bottleneckName).toBe('영업 · 개발 · 납품');
    expect(view.scenes.filter(scene=>scene.id.startsWith('STAFF_'))).toHaveLength(39);expect(view.scenes.find(scene=>scene.id==='E01')!.imageId).toBe('END01');
    expect(view.pinnedGoal).toBeNull();expect(view.pinnedGoalId).toBeNull();expect(state.progress.pinnedGoalId).toBe('Q01');
    expect(JSON.stringify(view)).not.toContain(seed);expect(()=>JSON.stringify(view)).not.toThrow();
  });
  it('never changes the save, consumes a random draw or turns missing facts into successes',()=>{
    const state=initial();const before=structuredClone(state);const a=buildGameView(state,runtime);const b=buildGameView(state,runtime);
    expect(state).toEqual(before);expect(a).toEqual(b);
    expect(a.market.unlocked).toBe(false);expect(a.meta.available).toBe(false);expect(a.meta.ipo.available).toBe(false);
    expect(a.gates[0]!.ready).toBe(false);expect(a.products.find(item=>item.id==='P12')!.unlocked).toBe(false);
    expect(a.goals.find(goal=>goal.id==='A09')!.status).toBe('active');expect(a.goals.find(goal=>goal.id==='LG-005')!.status).toBe('locked');
    expect(a.goals.find(goal=>goal.id==='IN-002')!.conditions.some(condition=>!condition.satisfied)).toBe(true);
  });
  it('shows the exact multi-level milestone price and the highest affordable level',()=>{
    const state=initial();state.company.cashMinor=6000n;
    const development=buildGameView(state,runtime).departments.find(department=>department.id==='development')!;
    expect(development.nextCostMinor).toBe('3000');expect(development.nextMilestoneLevel).toBe(5);expect(development.nextMilestoneCostMinor).toBe('17053');
    expect(development.maxAffordableLevel).toBe(2);expect(development.maxAffordableCostMinor).toBe('3000');
    const receipt=applyCompanyCommand(state.company,{id:'quoted-purchase',type:'upgrade_department',department:'development',targetLevel:5,expectedCostMinor:BigInt(development.nextMilestoneCostMinor!)});
    expect(receipt.result.code).toBe('INSUFFICIENT_CASH');expect(receipt.state.departments.development.level).toBe(1);expect(receipt.state.cashMinor).toBe(6000n);
  });
  it('retains amounts above the JavaScript safe-integer limit in all money projections',()=>{
    const state=initial();state.company.cashMinor=123456789012345678901234567890n;
    const view=buildGameView(state,{...runtime,readOnly:true,error:'읽기 전용'});
    expect(view.company.cashMinor).toBe('123456789012345678901234567890');expect(view.runtime.readOnly).toBe(true);expect(view.runtime.error).toBe('읽기 전용');
    expect(view.reports.find(report=>report.id==='business-current')!.lines[0]!.value).toContain('1,234,567,890,123,456,789,012,345,678.90');
  });
  it('projects claimed achievements from real domain facts instead of preview or learning flags',()=>{
    const state=tickGame(initial(),[{id:'hire',intent:{type:'hire_coordinator'}}]).state;
    const view=buildGameView(state,runtime);expect(view.company.coordinatorHired).toBe(true);expect(view.achievements.find(item=>item.id==='A01')!.complete).toBe(true);
    expect(view.achievements.find(item=>item.id==='A01')!.claimed).toBe(false);expect(view.achievements.find(item=>item.id==='A09')!.complete).toBe(false);
    expect(view.goals.find(goal=>goal.id==='A01')!.claimable).toBe(true);
    expect(view.staff.find(person=>person.id==='S01')!.unlocked).toBe(true);expect(view.staff.find(person=>person.id==='S04')!.unlocked).toBe(false);
  });
  it('shows product/work prerequisites, a blocked quality contract and cancelable active contracts',()=>{
    const state=initial();state.company.officeStage=2;state.company.products['P03']!.status='launched';
    let view=buildGameView(state,runtime);const contract=view.contracts.find(item=>item.id==='K09')!;
    expect(contract.qualityRequired).toBe(60);expect(contract.unlocked).toBe(false);expect(contract.lockedReason).toContain('품질');
    expect(view.products.find(item=>item.id==='P06')!.lockedReason).toContain('3단계');
    state.company.contracts['K09']!.status='active';view=buildGameView(state,runtime);
    expect(view.contracts.find(item=>item.id==='K09')!.unlocked).toBe(true);
  });
  it('reports the actual wall gap, the shared 24-hour settlement and separate wallet deltas',()=>{
    const state=initial();state.resumeReport={id:'return-1',wallGapMs:30*3600000,recognizedSeconds:86400,discardedSeconds:21600,grossMinor:250000n,operatingNetMinor:200000n,cashChangeMinor:150000n,marketCashChangeMinor:1234n,completedIds:['A01'],acknowledged:false};
    const report=buildGameView(state,runtime).reports[0]!;
    expect(report.id).toBe('return-1');expect(report.read).toBe(false);
    expect(report.lines.find(line=>line.label==='접속 공백')!.value).toContain('30시간');
    expect(report.lines.find(line=>line.label==='정산 시간')!.value).toContain('24시간');
    expect(report.lines.find(line=>line.label==='정산 제외 시간')!.value).toContain('6시간');
    expect(report.lines.find(line=>line.label==='영업 순수입')!.value).toBe('2,000 C');
    expect(report.lines.find(line=>line.label==='회사 자금 증감')!.value).toBe('1,500 C');
    expect(report.lines.find(line=>line.label==='투자 자금 증감')!.value).toBe('12.34 C');
  });
  it('projects branch cash, contracts and slots from its separate company lineage',()=>{
    const state=initial();state.company.campaignCompleted=true;
    const branch=applyMetaCommand(state.meta,state.company,{id:'branch',type:'start-branch',condition:'stable'});state.meta=branch.state;
    const mainCash=state.company.cashMinor;const view=buildGameView(state,runtime);
    expect(view.company.cashMinor).toBe(mainCash.toString());expect(view.meta.branch!.cashMinor).toBe('20000');expect(view.meta.branch!.condition).toBe('stable');
    expect(view.meta.branch!.contracts.map(contract=>contract.targetQuantity)).toEqual([60,120,3.6]);
    expect(view.meta.branch!.contracts.map(contract=>contract.bonusMinor)).toEqual(['6900','30360','3726']);
    expect(view.meta.branch!.completed).toBe(false);expect(view.meta.branch!.products).toHaveLength(12);
    expect(view.meta.branch!.staff).toHaveLength(12);expect(view.meta.branch!.research).toHaveLength(12);
    expect(view.meta.branch!.companyView.cashMinor).toBe('20000');expect(view.meta.branch!.companyView.coordinatorHired).toBe(false);
  });
  it('shows a saved custom department target without changing the canonical catalog or giving a reward',()=>{
    const state=initial();state.progress.planId=1;state.progress.pinnedGoalId='department:development:10';
    const view=buildGameView(state,runtime);expect(view.goals).toHaveLength(147);
    expect(view.pinnedGoal).toMatchObject({id:'department:development:10',title:'개발 L10',status:'locked',claimable:false,page:'departments'});
    expect(view.pinnedGoal!.conditions[0]).toMatchObject({current:'L1',target:'L10 이상',satisfied:false});
    state.company.departments.development.level=10;
    expect(buildGameView(state,runtime).pinnedGoal!.status).toBe('complete');expect(state.company.cashMinor).toBe(20000n);
  });
  it('unlocks free themes only for ending recollections recorded after campaign completion',()=>{
    const state=initial();state.progress.viewedEndingIds=['E01','E03'];
    expect(buildGameView(state,runtime).unlockedThemeIds).toEqual([]);
    state.company.campaignCompleted=true;
    expect(buildGameView(state,runtime).unlockedThemeIds).toEqual(['E01','E03']);
    expect(state.progress.viewedEndingIds).toEqual(['E01','E03']);
  });
});
