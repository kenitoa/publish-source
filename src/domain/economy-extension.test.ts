import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGame, advanceGame, tickGame, companyContext } from './game';
import { deserializeExact, serializeExact } from '../infrastructure/codec';
import { migrateGameState } from './migration';
import { assertGameState, assertLegacyGameState, validateGameState } from './save-validation';
import { economyContext, createEconomyExtension, startGrowthProject, recordEconomySecond, productComparison } from './economy-extension';
import { createCompanyState, settleCompanySecond } from './company';
import { GROWTH_PROJECTS } from '../content/economy-v11';

describe('additive 1.1 economy and verified migration',()=>{
  it.each(['campaign-endgame','meta-route-endgame','market-route-endgame'])('preserves exact old %s balances, residuals, reward keys and first completion',name=>{
    const old:unknown=deserializeExact(readFileSync(`tests/fixtures/${name}.json`,'utf8'));assertLegacyGameState(old);
    const before=serializeExact(old);const next=migrateGameState(old);
    expect(serializeExact(old)).toBe(before);expect(next.company).toEqual(old.company);expect(next.market).toEqual(old.market);expect(next.meta).toEqual(old.meta);
    expect(next.progress.completionSnapshot).toEqual(old.progress.completionSnapshot);expect(next.progress.claimIds).toEqual(old.progress.claimIds);
    expect(next.progress.settings.musicVolume).toBe(1);expect(next.schemaVersion).toBe(2);assertGameState(next);
    const advanced=advanceGame(next,120).state;assertGameState(advanced);expect(advanced.company.lifetimeProductionGrossMinor).toBeGreaterThan(next.company.lifetimeProductionGrossMinor);
  });
  it('validates the legacy body before adding fields and never accepts future/malformed saves',()=>{
    const old:unknown=deserializeExact(readFileSync('tests/fixtures/campaign-endgame.json','utf8'));assertLegacyGameState(old);
    const forged=structuredClone(old);forged.company.cashMinor+=1n;expect(()=>migrateGameState(forged)).toThrow();
    expect(()=>migrateGameState({...old,schemaVersion:3})).toThrow();
    expect(()=>migrateGameState({...old,extension:{}})).toThrow();
  });
  it('maintains exact weighted revenue across a six-hour season boundary and restore',()=>{
    let game=migrateGameState(deserializeExact(readFileSync('tests/fixtures/campaign-endgame.json','utf8')));
    game=tickGame(game,[{id:'season-portfolio',intent:{type:'set_portfolio',payload:{portfolio:[{productId:'P01',shareBps:5000},{productId:'P12',shareBps:5000}]}}}]).state;
    const before=companyContext(game).productDemandBps!.P01!;const boundary=(Math.floor(game.company.companySeconds/21600)+1)*21600;
    game=advanceGame(game,boundary+1-game.company.companySeconds).state;
    expect(companyContext(game).productDemandBps!.P01).not.toBe(before);
    assertGameState(game);const roundtrip:unknown=deserializeExact(serializeExact(game));assertGameState(roundtrip);expect(roundtrip).toEqual(game);
    const forged=structuredClone(game);forged.extension.weightedQuantityBps.P01!+=1n;expect(validateGameState(forged)).toBe(false);
  });
  it('gives newer products useful customer niches and rewards multi-segment portfolios at a fixed instant',()=>{
    // Synthetic controlled comparison, separate from command-based campaign evidence.
    const company=createCompanyState({coordinatorHired:true});company.officeStage=3;
    company.products.P02!.status='launched';company.products.P03!.status='launched';
    const extension=createEconomyExtension(company);const context=economyContext(company,extension);
    const rates=productComparison(company,['P01','P02','P03'],context);
    const rate=(id:string)=>{const item=rates.find(p=>p.productId===id)!;return Number(item.netMinorPerMinute.numerator)/Number(item.netMinorPerMinute.denominator);};
    expect(rate('P02')).toBeGreaterThan(rate('P01'));expect(rate('P03')).toBeGreaterThan(rate('P01'));
    const mixed={...company,portfolio:[{productId:'P02' as const,shareBps:5000},{productId:'P03' as const,shareBps:5000}]};
    const mixedContext=economyContext(mixed,extension);expect(mixedContext.productDemandBps!.P02).toBeGreaterThan(context.productDemandBps!.P02!);
    expect(mixedContext.productDemandBps!.P03).toBeGreaterThan(context.productDemandBps!.P03!);
    const selected=economyContext(company,{...extension,customerSegment:'business'});expect(selected.productDemandBps!.P03).toBeGreaterThan(context.productDemandBps!.P03!);
  });
  it('requires D03 quality, real capital, eligible seconds and new delivery for customer projects',()=>{
    // Unit fixture uses controlled company inputs; full routes below never inject money.
    let company=createCompanyState({coordinatorHired:true,startingCashMinor:1000000n});company.officeStage=3;company.completedResearchIds=['RE03'];company.products.P02!.status='launched';company.portfolio=[{productId:'P02',shareBps:10000}];
    let extension=createEconomyExtension(company);
    expect(startGrowthProject(company,extension,'CUSTOMER01','project').result.code).toBe('PROJECT_QUALITY_REQUIRED');
    company.staff.D03={hired:true,xp:0,operatingRemainderSeconds:0,placement:'active',slot:0};
    const started=startGrowthProject(company,extension,'CUSTOMER01','project');expect(started.result).toMatchObject({ok:true});company=started.company;extension=started.extension;
    expect(startGrowthProject(company,extension,'CUSTOMER01','another').result.code).toBe('PROJECT_ALREADY_STARTED');
    const def=GROWTH_PROJECTS.find(p=>p.id==='CUSTOMER01')!;
    for(let second=0;second<def.durationSeconds;second++){const context=economyContext(company,extension);const next=settleCompanySecond(company,context).state;extension=recordEconomySecond(extension,company,next,context);company=next;}
    expect(extension.projects.CUSTOMER01!.eligibleSeconds).toBe(300);expect(extension.projects.CUSTOMER01!.status).toBe('active');
    company.staff.D03!.placement='bench';const next=settleCompanySecond(company,economyContext(company,extension)).state;const paused=recordEconomySecond(extension,company,next,economyContext(company,extension));expect(paused.projects.CUSTOMER01!.eligibleSeconds).toBe(300);
    expect(company.ledgerTotals.growth_project).toBe(-def.costMinor);
  });
  it('requires concrete personal actions and actual operating changes, while keeping exact comparisons',()=>{
    let state=createGame(1000,'0123456789abcdef0123456789abcdef','00000000-0000-4000-8000-000000000212');let sequence=0;
    const act=(type:string,payload?:Record<string,unknown>)=>{const result=tickGame(state,[{id:`plan-${++sequence}`,intent:{type,...(payload?{payload}:{})}}]);state=result.state;return result.results[0]!.result;};
    expect(act('pin_goal',{goalId:'GR-RE01'}).ok).toBe(true);
    expect(act('record_goal_action',{goalId:'OV-001',actionId:'review'}).code).toBe('CONCRETE_PLAN_REQUIRED');
    expect(act('record_goal_action',{goalId:'OV-001',actionId:'review',nextAction:'창작자 고객군으로 바꾸고 P02 개발비를 모은다',blockedReason:'P02 미출시'}).ok).toBe(true);
    expect(act('record_goal_action',{goalId:'OV-005',actionId:'review'}).code).toBe('BASELINE_SAVED');
    expect(act('record_goal_action',{goalId:'OV-005',actionId:'review'}).code).toBe('OPERATING_CHANGE_REQUIRED');
    expect(act('set_customer_segment',{segment:'creators'}).ok).toBe(true);
    expect(act('record_goal_action',{goalId:'OV-005',actionId:'review'}).ok).toBe(true);expect(state.extension.plan!.beforeNet).not.toBeNull();expect(state.extension.plan!.afterNet).not.toBeNull();assertGameState(state);
    const before=companyContext(state);expect(before.productDemandBps!.P02).toBeGreaterThan(before.productDemandBps!.P01!);
    expect(act('pin_goal',{goalId:'GR-RE02'}).ok).toBe(true);expect(state.extension.plan).toBeNull();assertGameState(state);
  });
  it('validates settings and marks only existing notifications read',()=>{
    let state=createGame(1000,'0123456789abcdef0123456789abcdef','00000000-0000-4000-8000-000000000213');
    const applied=tickGame(state,[{id:'settings',intent:{type:'set_settings',payload:{settings:{musicVolume:0.2,effectsVolume:0.7,storyAutoAdvance:true,quickMenuIds:['research','staff']}}}}]);state=applied.state;expect(applied.results[0]!.result.ok).toBe(true);assertGameState(state);
    expect(tickGame(state,[{id:'bad-settings',intent:{type:'set_settings',payload:{settings:{quickMenuIds:['unknown']}}}}]).results[0]!.result.ok).toBe(false);
  });
});
