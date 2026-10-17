import { describe,expect,it } from 'vitest';
import { createGame, companyContext } from '../domain/game';
import { applyMarketCommand } from '../domain/market';
import { buildGameView } from './view-model';
import { GROWTH_PROJECTS } from '../content/economy-v11';

const runtime={busy:false,readOnly:false,loading:false,savedAt:null,error:null};
const initial=()=>createGame(0,'0123456789abcdef0123456789abcdef','11111111-1111-4111-8111-111111111111');
describe('improved player-facing evidence',()=>{
  it('shows actual practice fees and cash deltas without granting real investment performance',()=>{
    const state=initial();let market=state.market;
    for(const side of ['BUY','SELL'] as const){const receipt=applyMarketCommand(market,state.company,{id:`practice-${side}`,type:'market-order',practice:true,symbol:'LIFE',side,quantity:1n,quote:{ruleVersion:market.ruleVersion,tick:market.tick,snapshotRevision:market.snapshotRevision}},{companyContext:companyContext(state)});expect(receipt.result.ok).toBe(true);market=receipt.state;}
    const view=buildGameView({...state,market},runtime);const evidence=view.market.practice.learning!.roundTrip!;
    expect(evidence.equalPrice).toBe(true);expect(BigInt(evidence.cashChangeMinor)).toBe(-BigInt(evidence.feeMinor));expect(view.market.profitMinor).toBe('0');expect(view.market.dividendMinor).toBe('0');
    expect(view.market.practice.transactions).toHaveLength(2);expect(view.achievements.find(item=>item.id==='A09')?.complete).toBe(false);
  });
  it('exposes all six later investments and distinguishes permanent knowledge from transfer cash',()=>{
    const state=initial();const original=structuredClone(state);const view=buildGameView(state,runtime);
    expect(view.growth?.projects).toHaveLength(6);expect(view.growth?.projects.every(project=>project.unlocked===false)).toBe(true);
    expect(view.meta.knowledgeThreshold?.nextTargetMinor).toBe('1000000');expect(view.meta.knowledgeThreshold?.grantedIfSettled).toBe(0);
    for (const project of GROWTH_PROJECTS) {
      expect(view.decorations.find(item=>item.id===project.rewardId)?.source).toBe(`${project.name} 완료 · 장식 전용`);
    }
    expect(state).toEqual(original);
  });
  it('keeps real FIFO order and separately explains job, prerequisite and cash waits',()=>{
    const state=initial();state.company.researchQueue=['RE02','RE03'];state.company.cashMinor=0n;
    let queue=buildGameView(state,runtime).company.queues!.find(item=>item.kind==='research')!;
    expect(queue.entries.map(item=>item.id)).toEqual(['RE02','RE03']);expect(queue.entries[0]?.reason).toContain('완료 필요');expect(queue.entries[1]?.reason).toContain('앞선 예약');
    state.company.officeStage=2;state.company.completedResearchIds=['RE01'];queue=buildGameView(state,runtime).company.queues!.find(item=>item.kind==='research')!;expect(queue.entries[0]?.reason).toContain('자금 대기');
    const original=structuredClone(state);buildGameView(state,runtime);expect(state).toEqual(original);
  });
});
