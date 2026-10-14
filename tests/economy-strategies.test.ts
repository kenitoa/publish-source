import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { verifyGreedyCampaignRoute } from '../scripts/verify-campaign-route';
import { serializeExact } from '../src/infrastructure/codec';
import { assertGameState } from '../src/domain/save-validation';

describe('real 1.1 strategy comparisons, no injected balances',()=>{
  it.skipIf(process.env['RUN_ECONOMY_STRATEGIES']!=='1')('replays conservative, new-product and quality/diversification campaigns with different eight-product/staff combinations',()=>{
    mkdirSync('output/verification',{recursive:true});
    const reports=[];
    for(const strategy of ['conservative','innovation','quality-portfolio'] as const){
      const route=verifyGreedyCampaignRoute({strategy,onProgress:message=>console.info(`${strategy}: ${message}`),...(strategy==='quality-portfolio'?{onStage:state=>writeFileSync(`output/verification/improved-stage-${state.company.officeStage}.json`,serializeExact(state),'utf8')}:{})});
      assertGameState(route.state);expect(route.report.completedMainQuestIds).toHaveLength(30);expect(route.report.chosenProductIds).toHaveLength(8);expect(route.report.chosenStaffIds).toHaveLength(8);expect(route.report.forbiddenActions.directEconomicStateWrites).toBe(0);
      const at=route.report.flagshipContract.completedAt!;const wait=route.report.companySeconds-at;
      const report={...route.report,afterFlagshipWaitSeconds:wait,afterFlagshipWaitShare:wait/route.report.companySeconds,completedGrowthProjectIds:Object.entries(route.state.extension.projects).filter(([,p])=>p.status==='completed').map(([id])=>id)};
      reports.push(report);
      writeFileSync(`output/verification/economy-${strategy}-report.json`,JSON.stringify(report,null,2),'utf8');
      writeFileSync(`output/verification/economy-${strategy}-journal.json`,JSON.stringify(route.journal,null,2),'utf8');
      writeFileSync(`tests/fixtures/economy-${strategy}-v11-endgame.json`,serializeExact(route.state),'utf8');
    }
    const conservative=reports[0]!,innovation=reports[1]!,quality=reports[2]!;
    expect(innovation.companySeconds).toBeLessThan(conservative.companySeconds);expect(quality.companySeconds).toBeLessThan(conservative.companySeconds);
    expect(quality.afterFlagshipWaitSeconds).toBeLessThan(580179);expect(quality.completedGrowthProjectIds).toEqual(['PARTNER01','PARTNER02','PARTNER03']);
    writeFileSync('output/verification/economy-strategy-comparison.json',JSON.stringify({status:'PASS',version:'1.1',baselineV10:{seconds:707409,flagshipAt:127230,afterFlagshipWaitSeconds:580179},reports,interpretation:'Three actual non-optimal production-only routes. Calendar completion, all strategy balance and human retention are not inferred from these runs.'},null,2),'utf8');
  },300000);
});
