import { describe,it,expect } from 'vitest';
import { GOAL_BY_ID,GOAL_CATALOG } from '../content/catalog';
import { createCompanyState,getCompanyView } from './company';
import { createProgress,evaluateProgress,pinGoal,companyObservations,goalStatus,claimGoal } from './progress';

describe('canonical campaign and optional goals',()=>{
  it('loads all 147 detailed objectives without replacing the original campaign',()=>{
    expect(GOAL_CATALOG).toHaveLength(147);
    expect(GOAL_CATALOG.filter(goal=>goal.category==='main')).toHaveLength(30);
    expect(GOAL_CATALOG.filter(goal=>goal.category==='gate')).toHaveLength(6);
  });
  it('recognizes existing products while requiring explicit company-name confirmation',()=>{
    const company=createCompanyState();const progress=createProgress();evaluateProgress(progress,company,getCompanyView(company));
    expect(progress.goals['GP-P01']?.completedAt).toBe(0);
    expect(progress.goals.Q04?.completedAt).toBeNull();
    progress.companyNameConfirmed=true;evaluateProgress(progress,company,getCompanyView(company));
    expect(progress.goals.Q04?.completedAt).toBe(0);
  });
  it('uses a work goal for Q09 and a valid saved goal plus explanation for Q24',()=>{
    const progress=createProgress();
    expect(pinGoal(progress,'IN-001',0).ok).toBe(true);
    expect(progress.facts.everSavedTarget).toBe(true);
    expect(progress.facts.everPinnedResearchOrDepartmentTarget).toBeUndefined();
    expect(pinGoal(progress,'GR-RE01',0).ok).toBe(true);
    expect(progress.facts.everPinnedResearchOrDepartmentTarget).toBe(true);
  });
  it('latches actual balance even after later capacity changes',()=>{
    const company=createCompanyState();company.officeStage=2;company.coordinatorHired=true;
    company.approvedGateIds=['GATE02'];
    for(const department of Object.values(company.departments))department.level=2;
    const progress=createProgress();progress.goals.GATE02!.completedAt=0;
    evaluateProgress(progress,company,getCompanyView(company));
    expect(progress.goals.Q08?.completedAt).toBe(0);
    company.departments.sales.level=5;evaluateProgress(progress,company,getCompanyView(company));
    expect(progress.goals.Q08?.completedAt).toBe(0);
  });
  it('shows a ready expansion but waits for the one explicit gate approval',()=>{
    const company=createCompanyState();company.coordinatorHired=true;company.lifetimeProductionGrossMinor=25000n;company.cashMinor=8000n;
    for(const department of Object.values(company.departments))department.level=2;
    const progress=createProgress();for(let i=1;i<=4;i++)progress.goals[`Q0${i}`]!.completedAt=0;
    const gate=GOAL_BY_ID.get('GATE02')!;const view=getCompanyView(company);
    expect(goalStatus(gate,progress,company,companyObservations(company,view,progress))).toBe('READY');
    evaluateProgress(progress,company,view);expect(progress.goals.GATE02?.completedAt).toBeNull();
    company.approvedGateIds=['GATE02'];company.officeStage=2;evaluateProgress(progress,company,getCompanyView(company));
    expect(progress.goals.GATE02?.completedAt).toBe(0);expect(progress.goals.Q05?.completedAt).toBe(0);
  });
  it('never grants cash by claiming an already-completed display card',()=>{
    const company=createCompanyState();const progress=createProgress();progress.goals.Q03!.completedAt=0;
    expect(claimGoal(progress,'Q03').ok).toBe(true);expect(claimGoal(progress,'Q03').ok).toBe(true);
    expect(progress.claimIds.filter(id=>id==='Q03')).toHaveLength(1);expect(company.cashMinor).toBe(20000n);
  });
  it('investment learning is not an actual trading achievement',()=>{
    const company=createCompanyState();const progress=createProgress();
    evaluateProgress(progress,company,getCompanyView(company),{'learning.samePriceRoundTripFeeExampleAcknowledged':true,sameIssuerConfirmedBuyThenSellPairs:0});
    expect(progress.goals.A09?.completedAt).toBeNull();
    evaluateProgress(progress,company,getCompanyView(company),{sameIssuerConfirmedBuyThenSellPairs:1});
    expect(progress.goals.A09?.completedAt).toBe(0);
  });
});
