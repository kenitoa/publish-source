import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GOAL_CATALOG } from '../src/content/catalog';
import { migrateGameState } from '../src/domain/migration';
import { companyContext, gameObservations, tickGame } from '../src/domain/game';
import { getCompanyView } from '../src/domain/company';
import { companyObservations, conditionMet, goalStatus } from '../src/domain/progress';
import { assertGameState } from '../src/domain/save-validation';
import { deserializeExact } from '../src/infrastructure/codec';

describe('all canonical goals remain compatible with additive economy',()=>{
  it('evaluates all 147 goal statuses and 239 conditions over three real legacy migrations and three actual new strategies',()=>{
    const names=['campaign-endgame','meta-route-endgame','market-route-endgame','economy-conservative-v11-endgame','economy-innovation-v11-endgame','economy-quality-portfolio-v11-endgame'];
    const fixtures=[];
    const operators=new Set(GOAL_CATALOG.flatMap(g=>g.conditions.map(c=>c.operator)));
    expect([...operators].sort()).toEqual(['<=','=','==','>=','contains','eq','gte','in']);expect(GOAL_CATALOG).toHaveLength(147);expect(GOAL_CATALOG.flatMap(g=>g.conditions)).toHaveLength(239);
    for(const name of names){
      const state=migrateGameState(deserializeExact(readFileSync(`tests/fixtures/${name}.json`,'utf8')));assertGameState(state);
      const observations={...companyObservations(state.company,getCompanyView(state.company,companyContext(state)),state.progress),...gameObservations(state)};
      const statuses=Object.fromEntries(GOAL_CATALOG.map(goal=>[goal.id,goalStatus(goal,state.progress,state.company,observations)]));
      expect(Object.keys(statuses)).toHaveLength(147);expect(Object.values(statuses).every(status=>['LOCKED','ACTIVE','READY','COMPLETE','CLAIMED'].includes(status))).toBe(true);
      for(const goal of GOAL_CATALOG)for(const condition of goal.conditions)expect(typeof conditionMet(condition,observations)).toBe('boolean');
      for(let q=1;q<=30;q++)expect(state.progress.goals[`Q${String(q).padStart(2,'0')}`]!.completedAt).not.toBeNull();
      fixtures.push({fixture:name,companySeconds:state.company.companySeconds,schemaVersion:state.schemaVersion,goalStatuses:statuses,validation:'PASS'});
    }
    const main=migrateGameState(deserializeExact(readFileSync('tests/fixtures/campaign-endgame.json','utf8')));
    const branch=tickGame(main,[{id:'coverage-branch-start',intent:{type:'branch_action',payload:{command:{type:'start-branch',condition:'stable'}}}}]);expect(branch.results[0]!.result.ok).toBe(true);assertGameState(branch.state);
    const observations=gameObservations(branch.state);expect(observations['branch_run:departments.minimumLevel']).toBe(1);expect(observations['branch_run:completedRepresentativeBck03Count']).toBe(0);expect(observations['branch_run:eligibleNormalOperatingProfitMinor']).toBe(0n);
    mkdirSync('output/verification',{recursive:true});writeFileSync('output/verification/goal-compatibility-v11.json',JSON.stringify({status:'PASS',version:'1.1',goalsReviewed:147,conditionsReviewed:239,operators:[...operators].sort(),scopes:[...new Set(GOAL_CATALOG.flatMap(g=>g.conditions.map(c=>c.scope)))].sort(),fixtures,activeBranchSourceValidation:'PASS',scope:'Every canonical goal can be evaluated and its eight operators remain supported. This is not a claim that all optional goals were completed by these six snapshots.'},null,2),'utf8');
  });
});
