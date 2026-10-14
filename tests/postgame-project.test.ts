import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deserializeExact } from '../src/infrastructure/codec';
import { migrateGameState } from '../src/domain/migration';
import { tickGame, advanceGame } from '../src/domain/game';
import { assertGameState } from '../src/domain/save-validation';
import { GROWTH_PROJECTS } from '../src/content/economy-v11';

describe('authentic postcampaign capital choice',()=>{
  it('spends the documented 500MC without rewriting operations or first completion, then grants its cosmetic only after real time and delivery',()=>{
    let state=migrateGameState(deserializeExact(readFileSync('tests/fixtures/economy-quality-portfolio-v11-endgame.json','utf8')));
    const before=state;const snapshot=structuredClone(before.progress.completionSnapshot);const def=GROWTH_PROJECTS.find(project=>project.id==='LEGACY01')!;
    expect(def.costMinor).toBe(50000000000n);expect(before.progress.ownedRewards).not.toContain(def.rewardId);
    const intent={type:'start_growth_project',payload:{projectId:'LEGACY01'}};
    const started=tickGame(state,[{id:'postgame-museum-investment',intent}]);expect(started.results[0]!.result.ok).toBe(true);state=started.state;
    expect(state.company.cashMinor-before.company.cashMinor).toBe(state.company.operatingNetMinor-before.company.operatingNetMinor-def.costMinor);
    expect(state.company.cumulativeOperatingCostMinor).toBe(state.company.lifetimeProductionGrossMinor*2000n/10000n);
    expect(state.company.ledgerTotals.growth_project!-(before.company.ledgerTotals.growth_project??0n)).toBe(-def.costMinor);
    expect(state.extension.projects.LEGACY01!.paidMinor).toBe(def.costMinor);expect(state.progress.completionSnapshot).toEqual(snapshot);expect(state.progress.ownedRewards).not.toContain(def.rewardId);assertGameState(state);
    state=advanceGame(state,def.durationSeconds-1).state;expect(state.extension.projects.LEGACY01!.status).toBe('active');expect(state.progress.ownedRewards).not.toContain(def.rewardId);
    state=tickGame(state).state;expect(state.extension.projects.LEGACY01!.status).toBe('completed');expect(state.extension.projects.LEGACY01!.creditedQuantityMicro).toBeGreaterThanOrEqual(def.targetQuantityMicro);expect(state.progress.ownedRewards).toContain(def.rewardId);expect(state.progress.completionSnapshot).toEqual(snapshot);assertGameState(state);
    const paid=state.company.ledgerTotals.growth_project;state=tickGame(state,[{id:'postgame-museum-investment',intent}]).state;expect(state.company.ledgerTotals.growth_project).toBe(paid);assertGameState(state);
  });
});
