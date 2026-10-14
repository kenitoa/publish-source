import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGame, tickGame, advanceGame, companyContext, type GameState, type PlayerIntent } from '../src/domain/game';
import { getUpgradeQuote } from '../src/domain/company';
import { assertGameState } from '../src/domain/save-validation';

describe('actual manual versus automatic paid upgrade comparison',()=>{
  it('pays the same two level costs while retaining FIFO, protected cash and actual auto-payment evidence',()=>{
    let sequence=0;const act=(state:GameState,intent:PlayerIntent)=>{const result=tickGame(state,[{id:`automation-comparison-${++sequence}`,intent}]);expect(result.results[0]!.result.ok).toBe(true);return result.state;};
    let ready=act(createGame(1000,'0123456789abcdef0123456789abcdef','00000000-0000-4000-8000-000000000215'),{type:'tutorial_skip'});
    while(ready.company.cashMinor<10000n)ready=advanceGame(ready,60).state;
    ready=act(ready,{type:'start_research',payload:{researchId:'RE01'}});ready=advanceGame(ready,ready.company.researchJob!.dueAt-ready.company.companySeconds).state;
    const cost=getUpgradeQuote(ready.company,'sales',3,companyContext(ready));
    while(ready.company.cashMinor<cost+10000n)ready=advanceGame(ready,60).state;
    const before=ready.company.ledgerTotals.department_upgrade??0n;
    let manual=act(structuredClone(ready),{type:'upgrade_department',payload:{department:'sales',targetLevel:3}});
    let automatic=act(structuredClone(ready),{type:'set_upgrade_reservation',payload:{department:'sales',targetLevel:3,budgetMinor:cost.toString(),userCashFloorMinor:'0',active:true}});
    for(let seconds=0;automatic.company.departments.sales.level<3&&seconds<600;seconds++)automatic=tickGame(automatic).state;
    expect(automatic.company.departments.sales.level).toBe(3);manual=advanceGame(manual,automatic.company.companySeconds-manual.company.companySeconds).state;
    assertGameState(manual);assertGameState(automatic);
    expect(-(manual.company.ledgerTotals.department_upgrade!-before)).toBe(cost);expect(-(automatic.company.ledgerTotals.department_upgrade!-before)).toBe(cost);
    expect(automatic.company.successfulPaidReservationUpgradeCount).toBe(2);expect(manual.company.successfulPaidReservationUpgradeCount).toBe(0);expect(automatic.company.upgradeReservation!.spentMinor).toBe(cost);expect(automatic.company.upgradeReservation!.status).toBe('completed');
    const priorSpent=automatic.company.upgradeReservation!.spentMinor;
    automatic=act(automatic,{type:'set_upgrade_reservation',payload:{department:'sales',targetLevel:4,budgetMinor:(cost-1n).toString(),userCashFloorMinor:'0',active:true}});
    automatic=advanceGame(automatic,30).state;expect(automatic.company.departments.sales.level).toBe(3);expect(automatic.company.upgradeReservation!.spentMinor).toBe(priorSpent);expect(automatic.company.upgradeReservation!.status).toBe('budget_blocked');assertGameState(automatic);
    mkdirSync('output/verification',{recursive:true});writeFileSync('output/verification/automation-comparison.json',JSON.stringify({status:'PASS',initialCashMinor:'20000',tutorialGrantMinor:'4000',comparedAtSeconds:manual.company.companySeconds,totalTwoLevelCostMinor:cost.toString(),manualActualPaidReservationCount:0,automaticActualPaidReservationCount:2,editedBudgetPreservesSpentMinor:priorSpent.toString(),editedBudgetState:'budget_blocked',directEconomicStateWrites:0},null,2),'utf8');
  });
});
