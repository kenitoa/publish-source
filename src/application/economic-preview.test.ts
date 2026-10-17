import { describe, expect, it } from 'vitest';
import { applyCompanyCommand, createCompanyState, fractionToNumber, getCompanyView } from '../domain/company';
import { createEconomyExtension, economyContext } from '../domain/economy-extension';
import { previewEconomicChoice } from './economic-preview';

describe('fixed-time economic decisions',()=>{
  it('uses the exact purchase rules and never mutates production, cash, receipts or time',()=>{
    const company=createCompanyState({coordinatorHired:true});const original=structuredClone(company);
    const intent={type:'upgrade',department:'delivery',targetLevel:2} as const;
    const preview=previewEconomicChoice(company,{},intent);
    const actual=applyCompanyCommand(company,{id:'actual-upgrade',type:'upgrade_department',department:'delivery',targetLevel:2});
    expect(preview.ok).toBe(true);expect(preview.after.netMinorPerMinute).toBe(fractionToNumber(getCompanyView(actual.state).netMinorPerMinute));
    expect(preview.after.capacity.find(entry=>entry.id==='delivery')?.value).toBe(getCompanyView(actual.state).departments.find(entry=>entry.id==='delivery')?.capacityWorkPerMinute);
    expect(preview.before.bottleneckNames).toEqual(['개발']);expect(preview.after.bottleneckNames).toEqual(['개발']);expect(company).toEqual(original);
  });
  it('recalculates customer diversity after a portfolio change using the same economy context',()=>{
    const company=createCompanyState({coordinatorHired:true});company.officeStage=3;company.products['P02']!.status='launched';
    const extension=createEconomyExtension(company);const before=economyContext(company,extension);
    const portfolio=[{productId:'P01' as const,shareBps:5000},{productId:'P02' as const,shareBps:5000}];
    const preview=previewEconomicChoice(company,before,{type:'portfolio',portfolio},next=>economyContext(next,extension));
    const actual=applyCompanyCommand(company,{id:'actual-portfolio',type:'set_portfolio',portfolio},before);
    expect(preview.ok).toBe(true);expect(preview.after.netMinorPerMinute).toBe(fractionToNumber(getCompanyView(actual.state,economyContext(actual.state,extension)).netMinorPerMinute));
    expect(economyContext(actual.state,extension).productDemandBps).not.toEqual(before.productDemandBps);
  });
  it('separates hypothetical completed research from actual progress and preserves a rejected placement',()=>{
    const company=createCompanyState({coordinatorHired:true});const original=structuredClone(company);
    const research=previewEconomicChoice(company,{}, {type:'research',researchId:'RE02'});
    const completed={...company,completedResearchIds:[...company.completedResearchIds,'RE02']};
    expect(research.after.netMinorPerMinute).toBe(fractionToNumber(getCompanyView(completed).netMinorPerMinute));expect(research.message).toContain('연구 완료 시 예상 효과');
    const rejected=previewEconomicChoice(company,{}, {type:'staff',placements:[{staffId:'S01',placement:'active',slot:0}]});
    expect(rejected.ok).toBe(false);expect(rejected.before).toEqual(rejected.after);expect(company).toEqual(original);
  });
});
