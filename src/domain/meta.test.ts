import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { advanceCompany, createCompanyState, creditCompanyCash, debitCompanyCash, getCompanyView, fractionToNumber, validateCompanyState } from './company';
import type { CompanyState } from './company-types';
import {
  advanceMetaBoundary, applyMetaCommand, branchContractDefinitions, branchSettlementPreview,
  createMetaState, getMetaEffects, integerSquareRoot, ipoEligibility, knowledgeTotalForProfit,
  resolveMetaCompletions, settleMetaSecond, validateMetaState,
  type MetaCommand, type MetaState,
} from './meta';

const SEED='0123456789abcdef0123456789abcdef';
const D=Decimal.clone({precision:34,rounding:Decimal.ROUND_HALF_UP});
function clearCompany(at=0,cash=1000000n):CompanyState {
  const main=createCompanyState({initialCompanySeconds:at,startingCashMinor:cash});
  // Domain fixtures isolate expansion permissions from the campaign progression suite.
  main.campaignCompleted=true;return main;
}
function startBranch(condition:'fast'|'stable'='fast',at=0):{state:MetaState,company:CompanyState} {
  const main=clearCompany(at);const receipt=applyMetaCommand(createMetaState(main),main,{type:'start-branch',id:'start',condition});
  expect(receipt.result.ok).toBe(true);return receipt;
}
function ipoReady():{state:MetaState,company:CompanyState} {
  const company=clearCompany(172800,10000000n);company.officeStage=6;company.operatingNetMinor=200000n;company.lifetimeProductionGrossMinor=250000n;company.cumulativeOperatingCostMinor=50000n;
  const state=createMetaState(company);state.companyPeriods=[{id:1,endedAt:86400,grossMinor:125000n,operatingCostMinor:25000n,operatingProfitMinor:100000n},{id:2,endedAt:172800,grossMinor:125000n,operatingCostMinor:25000n,operatingProfitMinor:100000n}];
  state.consecutiveProfitableCompanyPeriods=2;state.ipo.tutorialCompleted=true;
  return {state,company};
}
function command(state:MetaState,company:CompanyState,cmd:MetaCommand) {
  const receipt=applyMetaCommand(state,company,cmd,{seed:SEED});expect(receipt.result.ok,receipt.result.message).toBe(true);return receipt;
}
function completeBranchFixture(state:MetaState,eligible=1000000n):MetaState {
  const next=structuredClone(state);const branch=next.branch!.company;
  for(const department of Object.values(branch.departments))department.level=10;
  branch.contracts['BCK03']!.completedCount=3;branch.operatingNetMinor=eligible;
  branch.ledgerTotals.contract_completion_bonus=5832n;branch.ledgerTotals.department_upgrade=-930000n;
  branch.cashMinor=20000n+eligible+5832n-930000n;
  return next;
}

describe('separate branch lineage, differential knowledge and corporate IPO',()=>{
  it('requires campaign clear and preserves every main-company asset on start and abandon',()=>{
    const locked=createCompanyState();expect(applyMetaCommand(createMetaState(locked),locked,{id:'locked',type:'start-branch',condition:'fast'}).result.code).toBe('CAMPAIGN_REQUIRED');
    const started=startBranch('stable',500);const original=structuredClone(started.company);
    expect(started.state.branch!.company.cashMinor).toBe(20000n);expect(started.state.branch!.company.companySeconds).toBe(500);
    expect(started.state.branch!.company.ledger[0]!.atSeconds).toBe(500);expect(validateMetaState(started.state)).toBe(true);
    expect(applyMetaCommand(started.state,started.company,{id:'second',type:'start-branch',condition:'fast'}).result.code).toBe('BRANCH_SLOT_FULL');
    expect(applyMetaCommand(started.state,started.company,{id:'preview',type:'abandon-branch',confirmed:false}).result.code).toBe('ABANDON_CONFIRMATION_REQUIRED');
    const abandoned=command(started.state,started.company,{id:'abandon',type:'abandon-branch',confirmed:true});
    expect(abandoned.company).toEqual(original);expect(abandoned.state.branch).toBeNull();expect(abandoned.state.branchHistory[0]!.knowledgeGranted).toBe(0n);
    expect(validateMetaState(abandoned.state)).toBe(true);
    const restart=command(abandoned.state,abandoned.company,{id:'new-run',type:'start-branch',condition:'fast'});expect(restart.state.branch!.id).not.toBe(started.state.branch!.id);expect(restart.state.branch!.company.cashMinor).toBe(20000n);
  });
  it('hires B00 for 120 C, gives no second 40 C and retains normal 16 C/min production',()=>{
    const started=startBranch();const hired=command(started.state,started.company,{id:'coordinator',type:'branch-command',command:{id:'b00',type:'hire_coordinator'}});
    expect(hired.state.branch!.company.cashMinor).toBe(8000n);expect(hired.state.branch!.company.onboardingGrantRecorded).toBe(false);
    expect(fractionToNumber(getCompanyView(hired.state.branch!.company).netMinorPerMinute)).toBe(1600);
    let state=hired.state;let main=hired.company;
    for(let second=1;second<=60;second++) { main={...main,companySeconds:second};state=settleMetaSecond(state,main,{productDemandBps:{P01:20000}}).state;state=resolveMetaCompletions(state); }
    expect(state.branch!.company.cashMinor).toBe(9600n);expect(state.branch!.company.operatingNetMinor).toBe(1600n);expect(validateMetaState(state)).toBe(true);
  });
  it('uses only contract quantity/bonus customer modifiers and requires cancellation consent once',()=>{
    const started=startBranch();const current=command(started.state,started.company,{id:'accept',type:'branch-command',command:{id:'accept-bck',type:'accept_contract',contractId:'BCK01'}});
    current.state.branch!.company=advanceCompany(current.state.branch!.company,60).state;
    current.state.lastCompanySeconds=60;current.company={...current.company,companySeconds:60};
    const beforeGross=current.state.branch!.company.lifetimeProductionGrossMinor;
    expect(current.state.branch!.company.contracts['BCK01']!.creditedQuantityMicro).toBe(1000000n);
    const noConsent=applyMetaCommand(current.state,current.company,{id:'no-consent',type:'switch-branch-condition',condition:'stable'});expect(noConsent.result.code).toBe('CANCEL_CONFIRMATION_REQUIRED');
    const switched=command(noConsent.state,current.company,{id:'switch',type:'switch-branch-condition',condition:'stable',confirmCancel:true});
    expect(switched.state.branch!.company.lifetimeProductionGrossMinor).toBe(beforeGross);expect(switched.state.branch!.company.contracts['BCK01']!.creditedQuantityMicro).toBe(0n);
    expect(switched.state.branch!.company.contractDefinitions).toEqual(branchContractDefinitions('stable'));expect(validateMetaState(switched.state)).toBe(true);
    expect(applyMetaCommand(switched.state,switched.company,{id:'twice',type:'switch-branch-condition',condition:'fast'}).result.code).toBe('SWITCH_USED');
  });
  it('preserves historical completion bonuses under a different new customer condition',()=>{
    const started=startBranch();let current=command(started.state,started.company,{id:'hire',type:'branch-command',command:{id:'hire-b00',type:'hire_coordinator'}});
    current=command(current.state,current.company,{id:'accept',type:'branch-command',command:{id:'contract',type:'accept_contract',contractId:'BCK01'}});
    const actual=advanceCompany(current.state.branch!.company,600).state;
    expect(actual.contracts['BCK01']!.completedCount).toBe(1);expect(actual.ledgerTotals.contract_completion_bonus).toBe(3600n);
    current.state.branch!.company=actual;current.state.lastCompanySeconds=600;current.company={...current.company,companySeconds:600};
    const switched=command(current.state,current.company,{id:'switch',type:'switch-branch-condition',condition:'stable'});
    expect(switched.state.branch!.company.contracts['BCK01']!.completedCount).toBe(1);expect(switched.state.branch!.conditionHistory[0]!.bonusPaidMinor).toBe(3600n);
    expect(validateCompanyState(switched.state.branch!.company)).toBe(true);expect(validateMetaState(switched.state)).toBe(true);
    const forged=structuredClone(switched.state);forged.branch!.conditionHistory[0]!.bonusPaidMinor=6900n;expect(validateMetaState(forged)).toBe(false);
    const inventedDelivery=structuredClone(switched.state);
    inventedDelivery.branch!.company=creditCompanyCash(inventedDelivery.branch!.company,6900n,'contract_completion_bonus','invented-delivery');
    inventedDelivery.branch!.company.contracts['BCK01']!.completedCount=2;
    expect(validateCompanyState(inventedDelivery.branch!.company)).toBe(true);
    expect(validateMetaState(inventedDelivery)).toBe(false);
  });
  it('caps branch offices at three and applies real gate charges and stage level caps',()=>{
    const started=startBranch();let current=command(started.state,started.company,{id:'hire',type:'branch-command',command:{id:'hire',type:'hire_coordinator'}});
    let b=advanceCompany(current.state.branch!.company,1200).state;
    current.state.branch!.company=b;current.state.lastCompanySeconds=1200;current.company={...current.company,companySeconds:1200};
    for(const department of ['sales','development','delivery'] as const)current=command(current.state,current.company,{id:`level-${department}`,type:'branch-command',command:{id:`u-${department}`,type:'upgrade_department',department,targetLevel:2}});
    b=current.state.branch!.company;const cash=b.cashMinor;
    current=command(current.state,current.company,{id:'expand',type:'branch-command',command:{id:'g2',type:'approve_gate',gateId:'GATE02'}});
    expect(current.state.branch!.company.officeStage).toBe(2);expect(current.state.branch!.company.cashMinor).toBe(cash-8000n);expect(validateMetaState(current.state)).toBe(true);
    const rejected=applyMetaCommand(current.state,current.company,{id:'level11',type:'branch-command',command:{id:'u11',type:'upgrade_department',department:'sales',targetLevel:11}});expect(rejected.result.ok).toBe(false);
  });
  it('transfers only eligible surplus, discards support/bonus residue and settles once',()=>{
    const start=startBranch();const complete=completeBranchFixture(start.state);
    const preview=branchSettlementPreview(complete.branch!);expect(preview).toMatchObject({ready:true,eligibleProfitMinor:1000000n,nonOperatingSpendMinor:930000n,transferableMinor:70000n});
    const settled=command(complete,start.company,{id:'settlement',type:'settle-branch'});
    expect(settled.company.cashMinor-start.company.cashMinor).toBe(70000n);expect(settled.state.knowledge.paidKnowledgeTotal).toBe(1n);
    expect(settled.state.branchHistory[0]!.remainingCashDestroyedMinor).toBe(25832n);expect(validateMetaState(settled.state)).toBe(true);
    const repeat=applyMetaCommand(settled.state,settled.company,{id:'settlement',type:'settle-branch'});expect(repeat.company.cashMinor).toBe(settled.company.cashMinor);expect(repeat.state).toBe(settled.state);
    const newRequest=applyMetaCommand(settled.state,settled.company,{id:'settlement2',type:'settle-branch'});expect(newRequest.result.code).toBe('NO_BRANCH');
  });
  it('calculates square-root awards on cumulative A, never on stocks or abandoned runs',()=>{
    expect([1000000n,3000000n,5000000n].map(knowledgeTotalForProfit)).toEqual([1n,1n,2n]);
    expect([1000000n,4000000n,9000000n].map(knowledgeTotalForProfit)).toEqual([1n,2n,3n]);
    expect(knowledgeTotalForProfit(3999999n)).toBe(1n);expect(integerSquareRoot(10n**50n)).toBe(10n**25n);
    const start=startBranch();const abandoned=command(completeBranchFixture(start.state),start.company,{id:'abandon',type:'abandon-branch',confirmed:true});
    expect(abandoned.state.knowledge.lifetimeEligibleProfitMinor).toBe(0n);expect(abandoned.state.knowledge.paidKnowledgeTotal).toBe(0n);
  });
  it('adds unused knowledge freely but applies a 24-hour cooldown to reductions',()=>{
    const start=startBranch();const settled=command(completeBranchFixture(start.state),start.company,{id:'settle',type:'settle-branch'});
    const allocated=command(settled.state,settled.company,{id:'allocate',type:'allocate-knowledge',productionPoints:1,purchasePoints:0});
    expect(getMetaEffects(allocated.state)).toEqual({knowledgeCapacityBonusBps:200,upgradeDiscountBps:0});
    expect(applyMetaCommand(allocated.state,allocated.company,{id:'too-early',type:'allocate-knowledge',productionPoints:0,purchasePoints:1}).result.code).toBe('RESPEC_COOLDOWN');
    const state={...allocated.state,lastCompanySeconds:86400};const main={...allocated.company,companySeconds:86400};
    const changed=command(state,main,{id:'respec',type:'allocate-knowledge',productionPoints:0,purchasePoints:1});expect(getMetaEffects(changed.state).upgradeDiscountBps).toBe(100);
    expect(changed.company.cashMinor).toBe(main.cashMinor);
  });
  it('records main normal operating net only and refuses a time jump without replay',()=>{
    const company=createCompanyState({initialCompanySeconds:86399,startingCashMinor:100000n});
    company.operatingNetMinor=100000n;company.lifetimeProductionGrossMinor=125000n;company.cumulativeOperatingCostMinor=25000n;const state=createMetaState(company);
    const next={...company,companySeconds:86400,operatingNetMinor:100800n,lifetimeProductionGrossMinor:126000n,cumulativeOperatingCostMinor:25200n,cashMinor:company.cashMinor+50000n};
    const observed=settleMetaSecond(state,next).state;expect(observed.companyPeriods[0]!.operatingProfitMinor).toBe(800n);
    expect(state.companyPeriods).toEqual([]);expect(state.lastCompanySeconds).toBe(86399);expect(state.periodOpeningOperatingNetMinor).toBe(100000n);
    expect(observed.ipo).toBe(state.ipo);expect(observed.branchHistory).toBe(state.branchHistory);
    expect(()=>settleMetaSecond(observed,{...next,companySeconds:172800})).toThrow(/매 1초/);
  });
  it('locks IPO demand once, fixes a live quote and keeps its own price free of the NPC cap',()=>{
    const initial=ipoReady();expect(ipoEligibility(initial.state,initial.company).ready).toBe(true);
    const quoted=command(initial.state,initial.company,{id:'q1',type:'create-ipo-quote'});const quote=quoted.state.ipo.quote!;
    const value=new D(10000000).plus(new D(100000).times(12));expect(quote.valuationMinor).toBe(value.toString());
    expect(quote.priceMinor).toBe(BigInt(value.div(1000).times(quote.demandFactor).toFixed(0,D.ROUND_HALF_UP)));
    const preserved=command(quoted.state,creditCompanyCash(quoted.company,100n,'contract_completion_bonus','fixture-bonus'),{id:'q2',type:'create-ipo-quote'});expect(preserved.state.ipo.quote).toEqual(quote);
    const expiredState={...preserved.state,lastCompanySeconds:173699};const expiredMain={...preserved.company,companySeconds:173700};
    const expiredBefore=structuredClone(expiredState);const expired=settleMetaSecond(expiredState,expiredMain);expect(expired.state.ipo.quote).toBeNull();
    expect(expiredState).toEqual(expiredBefore);expect(expired.state.ipo).not.toBe(expiredState.ipo);
    const requoted=command(expired.state,expired.company,{id:'q3',type:'create-ipo-quote'});expect(requoted.state.ipo.rngState).toBe(quoted.state.ipo.rngState);expect(requoted.state.ipo.demandFactor).toBe(quoted.state.ipo.demandFactor);expect(validateMetaState(requoted.state)).toBe(true);
    const huge=ipoReady();huge.company.cashMinor=10n**18n;const high=command(huge.state,huge.company,{id:'large',type:'create-ipo-quote'});expect(high.state.ipo.quote!.priceMinor).toBeGreaterThan(1000000n);
  });
  it('issues at most 250 shares, credits the corporate net and never pays the founder the proceeds',()=>{
    const initial=ipoReady();const quoted=command(initial.state,initial.company,{id:'q',type:'create-ipo-quote'});const price=quoted.state.ipo.quote!.priceMinor;
    expect(applyMetaCommand(quoted.state,quoted.company,{id:'over',type:'issue-ipo',newShares:251n,quoteId:'q'}).result.code).toBe('INVALID_SHARES');
    const issued=command(quoted.state,quoted.company,{id:'issue',type:'issue-ipo',newShares:250n,quoteId:'q'});
    const gross=250n*price;const fee=(gross*2n+99n)/100n;
    expect(issued.company.cashMinor-quoted.company.cashMinor).toBe(gross-fee);expect(issued.state.ipo.personalCashMinor).toBe(0n);
    expect(issued.state.ipo.totalShares).toBe(1250n);expect(issued.state.ipo.founderShares*10000n/issued.state.ipo.totalShares).toBe(8000n);expect(validateMetaState(issued.state)).toBe(true);
    const again=applyMetaCommand(issued.state,issued.company,{id:'issue',type:'issue-ipo',newShares:250n,quoteId:'q'});expect(again.state).toBe(issued.state);
    expect(applyMetaCommand(issued.state,issued.company,{id:'issue2',type:'issue-ipo',newShares:1n,quoteId:'q'}).result.code).toBe('IPO_NOT_READY');
  });
  it('keeps half-minor equipment value exact even beyond 34 decimal digits',()=>{
    const initial=ipoReady();initial.company.cashMinor=10n**50n+500n;
    initial.company=debitCompanyCash(initial.company,1n,'department_upgrade','half-equipment');
    const quoted=command(initial.state,initial.company,{id:'high-precision',type:'create-ipo-quote'});
    const quote=quoted.state.ipo.quote!;const Oracle=Decimal.clone({precision:100,rounding:Decimal.ROUND_HALF_UP});
    const expected=new Oracle(initial.company.cashMinor.toString()).plus('0.5').plus('1200000');
    expect(quote.valuationMinor).toBe(expected.toFixed(1));
    expect(quote.priceMinor).toBe(BigInt(expected.div(1000).times(quote.demandFactor).toFixed(0,Oracle.ROUND_HALF_UP)));
    expect(validateMetaState(quoted.state)).toBe(true);
  });
  it('publishes after completion effects and conserves corporate/founder/NPC dividends once',()=>{
    const initial=ipoReady();const quoted=command(initial.state,initial.company,{id:'q',type:'create-ipo-quote'});
    let issued=command(quoted.state,quoted.company,{id:'issue',type:'issue-ipo',newShares:250n,quoteId:'q'});
    issued=command(issued.state,issued.company,{id:'policy',type:'set-dividend-policy',payoutBps:1000});
    const state={...issued.state,lastCompanySeconds:259199};const company={...issued.company,companySeconds:259200,operatingNetMinor:260000n,lifetimeProductionGrossMinor:325000n,cumulativeOperatingCostMinor:65000n,cashMinor:issued.company.cashMinor+60000n};
    const settled=settleMetaSecond(state,company);expect(settled.state.ipo.disclosures).toHaveLength(0);
    const completed=creditCompanyCash(settled.company,777n,'contract_completion_bonus','same-boundary-completion');
    const published=advanceMetaBoundary(settled.state,completed);const disclosure=published.state.ipo.disclosures[0]!;
    expect(disclosure.cashBeforeMinor).toBe(completed.cashMinor);expect(disclosure.operatingProfitMinor).toBe(60000n);expect(disclosure.dividendPerShareMinor).toBe(4n);
    expect(disclosure.totalDividendMinor).toBe(5000n);expect(disclosure.founderDividendMinor).toBe(4000n);expect(disclosure.npcDividendMinor).toBe(1000n);
    expect(completed.cashMinor-published.company.cashMinor).toBe(5000n);expect(published.state.ipo.personalCashMinor).toBe(4000n);expect(validateMetaState(published.state)).toBe(true);
    const again=advanceMetaBoundary(published.state,published.company);expect(again.company.cashMinor).toBe(published.company.cashMinor);expect(again.state).toBe(published.state);
  });
  it('rejects mixed branch definitions, forged knowledge, dilution and dividend wallets on restore',()=>{
    const start=startBranch();expect(validateMetaState(start.state)).toBe(true);
    const wrong=structuredClone(start.state);wrong.branch!.company.contractDefinitions[0]!.completionBonusMinor+=1n;expect(validateMetaState(wrong)).toBe(false);
    const gift=structuredClone(start.state);gift.knowledge.paidKnowledgeTotal=1n;expect(validateMetaState(gift)).toBe(false);
    const shares=structuredClone(start.state);shares.ipo.npcShares=1n;expect(validateMetaState(shares)).toBe(false);
    const cash=structuredClone(start.state);cash.ipo.personalCashMinor=1n;expect(validateMetaState(cash)).toBe(false);
    expect(validateMetaState({})).toBe(false);
  });
});
