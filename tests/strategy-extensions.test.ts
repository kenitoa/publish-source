import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { verifyGreedyCampaignRoute } from '../scripts/verify-campaign-route';
import { verifyMarketRoute, verifyMetaRoute } from '../scripts/verify-meta-route';
import { deserializeExact, serializeExact } from '../src/infrastructure/codec';
import { migrateGameState } from '../src/domain/migration';
import { assertGameState } from '../src/domain/save-validation';

describe('real expanded strategy evidence',()=>{
  it.skipIf(process.env['RUN_EXTENDED_STRATEGIES']!=='1')('compares fast/stable branches from the same authentic company and two independent saved market seeds',()=>{
    mkdirSync('output/verification',{recursive:true});
    const initial=migrateGameState(deserializeExact(readFileSync('tests/fixtures/campaign-endgame.json','utf8')));
    const branches=[];
    for(const condition of ['fast','stable'] as const){const route=verifyMetaRoute(initial,{branchCondition:condition});assertGameState(route.state);branches.push(route.report.branch);writeFileSync(`output/verification/branch-${condition}-report.json`,JSON.stringify(route.report,null,2),'utf8');writeFileSync(`output/verification/branch-${condition}-journal.json`,JSON.stringify(route.journal,null,2),'utf8');}
    expect(branches[0]!.condition).toBe('fast');expect(branches[1]!.condition).toBe('stable');expect(BigInt(branches[1]!.bonusPaidMinor)).toBeGreaterThan(BigInt(branches[0]!.bonusPaidMinor));expect(branches.every(b=>b.knowledgeGranted==='1'&&b.duplicateTransferMinor==='0')).toBe(true);
    const markets=[];
    for(const seed of ['11112222333344445555666677778888','abcdefabcdefabcdefabcdefabcdefab']){
      const campaign=verifyGreedyCampaignRoute({strategy:'innovation',seed});const route=verifyMarketRoute(campaign.state);assertGameState(route.state);
      expect(route.report.dividendRights).toBe('2');expect(Object.values(route.report.checks).every(Boolean)).toBe(true);
      markets.push({seed,campaignSeconds:campaign.state.company.companySeconds,...route.report});
      writeFileSync(`output/verification/market-seed-${seed}-journal.json`,JSON.stringify({campaign:campaign.journal,market:route.journal},null,2),'utf8');writeFileSync(`tests/fixtures/market-seed-${seed}-v11-endgame.json`,serializeExact(route.state),'utf8');
    }
    expect(markets[0]!.seed).not.toBe(markets[1]!.seed);
    writeFileSync('output/verification/strategy-extensions-report.json',JSON.stringify({status:'PASS',version:'1.1',branches,markets,directEconomicStateWrites:0,scope:'Two actual branch strategies and two independent full campaigns plus actual investment routes. Multiple seeds establish reproducibility, not equal expected returns.'},null,2),'utf8');
  },300000);
});
