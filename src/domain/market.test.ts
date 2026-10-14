import { describe, expect, it } from 'vitest';
import { createCompanyState } from './company';
import type { CompanyState } from './company-types';
import {
  advanceMarketBoundary, applyMarketCommand, createMarketState, freeCashMinor,
  ISSUED_SHARES, MARKET_SYMBOLS, maximumBuyQuantity, nextXorshift32,
  portfolioPerformanceMinor, quoteMarketOrder, reservedCashMinor, settleIssuerEarnings,
  sha256Ascii, tradeFeeMinor, validateMarketState, dividendPerShare,getInvestmentBudgetView,
  type MarketCommand, type MarketState,
} from './market';

const SEED='0123456789abcdef0123456789abcdef';
function eligibleCompany(cash=150000n):CompanyState {
  const company=createCompanyState({startingCashMinor:cash,coordinatorHired:true});
  // Market tests isolate an already-unlocked company's wallet from the campaign.
  company.officeStage=2;company.lifetimeProductionGrossMinor=150000n;
  return company;
}
function funded(budget=30000n,cash=150000n):{state:MarketState,company:CompanyState} {
  const receipt=applyMarketCommand(createMarketState(SEED),eligibleCompany(cash),{type:'approve-budget',id:'fund',budgetMinor:budget},{reserveMinor:24000n});
  expect(receipt.result.ok).toBe(true);return receipt;
}
function order(state:MarketState,company:CompanyState,id:string,side:'BUY'|'SELL',quantity:bigint,practice=false) {
  return applyMarketCommand(state,company,{type:'market-order',id,side,quantity,practice,symbol:'LIFE',quote:quoteMarketOrder(state,'LIFE',side,quantity)});
}

describe('deterministic personal market and integer investment ledger',()=>{
  it('uses standard SHA-256 and the published xorshift32 golden sequence',()=>{
    expect(sha256Ascii('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    const a=nextXorshift32(1);const b=nextXorshift32(a);const c=nextXorshift32(b);
    expect([a,b,c]).toEqual([270369,67634689,2647435461]);expect(()=>nextXorshift32(0)).toThrow();
  });
  it('replays every offline price, disclosure and news tick exactly',()=>{
    let individual=createMarketState(SEED);
    for(let tick=1;tick<=96;tick++)individual=advanceMarketBoundary(individual,tick*900);
    const batch=advanceMarketBoundary(createMarketState(SEED),86400);
    expect(batch).toEqual(individual);expect(validateMarketState(batch)).toBe(true);
    expect(MARKET_SYMBOLS.every(symbol=>batch.issuers[symbol].periodId===1)).toBe(true);
    expect(batch.dividendKeys).toHaveLength(6);
    expect(batch.issuers.LIFE.cashMinor).toBe(1600000n*1000000000n+batch.issuers.LIFE.operatingProfitMinor-batch.issuers.LIFE.earnings[0]!.totalDividendMinor);
  });
  it('reserves the source 15-minute cash and 30% first-budget maximum',()=>{
    const company=eligibleCompany();const state=createMarketState(SEED);
    expect(applyMarketCommand(state,company,{type:'approve-budget',id:'above',budgetMinor:37801n},{reserveMinor:24000n}).result.code).toBe('BUDGET_TOO_HIGH');
    const approved=funded();expect(approved.company.cashMinor).toBe(120000n);expect(approved.state.realAccount.cashMinor).toBe(30000n);
    expect(approved.state.realAccount.nextRenewalAt).toBe(86400);expect(validateMarketState(approved.state)).toBe(true);
    expect(applyMarketCommand(approved.state,approved.company,{type:'approve-budget',id:'early',budgetMinor:30000n}).result.code).toBe('BUDGET_CYCLE_LOCKED');
  });
  it('applies fee-inclusive issuer 40%, average cost and two-sided fees',()=>{
    const start=funded();expect(maximumBuyQuantity(start.state,start.state.realAccount,'LIFE')).toBe(11n);
    expect(order(start.state,start.company,'too-many','BUY',12n).result.code).toBe('BUY_LIMIT');
    const buy=order(start.state,start.company,'buy','BUY',11n);expect(buy.state.realAccount.holdings.LIFE).toEqual({quantity:11n,costMinor:11110n});
    const sell=order(buy.state,buy.company,'sell','SELL',11n);expect(sell.state.realAccount.holdings.LIFE).toEqual({quantity:0n,costMinor:0n});
    expect(sell.state.realAccount.realizedProfitMinor).toBe(-220n);expect(portfolioPerformanceMinor(sell.state)).toBe(-220n);
    const withdrawal=applyMarketCommand(sell.state,sell.company,{id:'withdraw',type:'withdraw',amountMinor:10000n});
    expect(withdrawal.company.cashMinor).toBe(130000n);expect(portfolioPerformanceMinor(withdrawal.state)).toBe(-220n);expect(validateMarketState(withdrawal.state)).toBe(true);
  });
  it('returns the first receipt once and refuses stale quotes without repricing',()=>{
    const start=funded();const cmd:MarketCommand={type:'market-order',id:'same',symbol:'LIFE',side:'BUY',quantity:1n,quote:quoteMarketOrder(start.state,'LIFE','BUY',1n)};
    const buy=applyMarketCommand(start.state,start.company,cmd);expect(applyMarketCommand(buy.state,buy.company,cmd).state).toBe(buy.state);
    expect(applyMarketCommand(buy.state,buy.company,{...cmd,quantity:2n}).result.code).toBe('REQUEST_CONFLICT');
    const advanced=advanceMarketBoundary(buy.state,900);
    const stale=applyMarketCommand(advanced,buy.company,{...cmd,id:'stale'});expect(stale.result.code).toBe('QUOTE_CHANGED');
    expect(stale.state.realAccount.cashMinor).toBe(advanced.realAccount.cashMinor);
  });
  it('separates practice money and preserves the one live price path on reset',()=>{
    const company=createCompanyState();let state=createMarketState(SEED);
    const buy=order(state,company,'practice','BUY',20n,true);expect(buy.result.ok).toBe(true);expect(buy.company).toBe(company);
    state=advanceMarketBoundary(buy.state,900);const beforeRng={...state.rng};const real=structuredClone(state.realAccount);
    const reset=applyMarketCommand(state,company,{id:'reset',type:'reset-practice'});expect(reset.state.practiceAccount.cashMinor).toBe(100000n);
    expect(reset.state.rng).toEqual(beforeRng);expect(reset.state.realAccount).toEqual(real);expect(reset.state.issuers).toEqual(state.issuers);expect(validateMarketState(reset.state)).toBe(true);
  });
  it('renews B with zero deposit and reduces orders only when the full new budget is valid',()=>{
    const initial=funded();const bought=order(initial.state,initial.company,'buy','BUY',10n);
    const opened=applyMarketCommand(bought.state,bought.company,{type:'limit-order',id:'open',symbol:'CLOUD',side:'BUY',quantity:10n,limitPriceMinor:10n,expiryTicks:96});
    expect(opened.result.ok).toBe(true);
    const matured=advanceMarketBoundary(opened.state,86400);const company={...opened.company,companySeconds:86400};
    expect(matured.realAccount.totalDepositsMinor).toBe(30000n);expect(matured.realAccount.canRecontract).toBe(true);
    // The 96-tick order expires before this approval. Add a new live reservation.
    const live=applyMarketCommand(matured,company,{type:'limit-order',id:'live',symbol:'CLOUD',side:'BUY',quantity:10n,limitPriceMinor:10n,expiryTicks:96});
    const rejected=applyMarketCommand(live.state,company,{type:'approve-budget',id:'bad-reduce',budgetMinor:20000n},{reserveMinor:24000n});
    expect(rejected.result.code).toBe('COST_LIMIT');expect(rejected.state.realAccount.orders.at(-1)!.status).toBe('OPEN');
    const reduced=applyMarketCommand(rejected.state,company,{type:'approve-budget',id:'reduce',budgetMinor:26000n},{reserveMinor:24000n});
    expect(reduced.result.ok).toBe(true);expect(reduced.state.realAccount.orders.at(-1)!.status).toBe('CANCELLED');
    expect(reduced.state.realAccount.totalDepositsMinor).toBe(30000n);expect(validateMarketState(reduced.state)).toBe(true);
  });
  it('caps open orders at eight and expires reservations before evaluating a boundary fill',()=>{
    let state=createMarketState(SEED);const company=createCompanyState();
    for(let i=0;i<8;i++)state=applyMarketCommand(state,company,{id:`o${i}`,type:'limit-order',practice:true,symbol:'LIFE',side:'BUY',quantity:1n,limitPriceMinor:10n,expiryTicks:16}).state;
    expect(applyMarketCommand(state,company,{id:'o9',type:'limit-order',practice:true,symbol:'LIFE',side:'BUY',quantity:1n,limitPriceMinor:10n,expiryTicks:16}).result.code).toBe('ORDER_COUNT_LIMIT');
    expect(reservedCashMinor(state.practiceAccount)).toBe(88n);
    state=advanceMarketBoundary(state,16*900);expect(state.practiceAccount.orders.every(o=>o.status==='EXPIRED')).toBe(true);expect(reservedCashMinor(state.practiceAccount)).toBe(0n);expect(validateMarketState(state)).toBe(true);
  });
  it('preserves an existing large budget without a deposit after the corporate reserve rises',()=>{
    const initial=funded();const matured=advanceMarketBoundary(initial.state,86400);
    const company={...initial.company,companySeconds:86400,cashMinor:500n};
    expect(getInvestmentBudgetView(matured,company,{reserveMinor:24000n}).cycleRemainingSeconds).toBe(0);
    const preserved=applyMarketCommand(matured,company,{id:'preserve',type:'approve-budget',budgetMinor:30000n},{reserveMinor:24000n});
    expect(preserved.result.ok).toBe(true);expect(preserved.company.cashMinor).toBe(500n);expect(preserved.state.realAccount.totalDepositsMinor).toBe(30000n);
    expect(preserved.state.realAccount.nextRenewalAt).toBe(172800);expect(validateMarketState(preserved.state)).toBe(true);
    const denied=applyMarketCommand(matured,company,{id:'recharge',type:'approve-budget',budgetMinor:30000n,recharge:true},{reserveMinor:24000n});
    expect(denied.result.code).toBe('BUDGET_TOO_HIGH');expect(denied.company.cashMinor).toBe(500n);
  });
  it('partially fills in tick liquidity and charges one cumulative ceil fee',()=>{
    const company=createCompanyState();let state=createMarketState(SEED);
    state=applyMarketCommand(state,company,{id:'partial',type:'limit-order',practice:true,symbol:'CLOUD',side:'BUY',quantity:80n,limitPriceMinor:1000n,expiryTicks:16}).state;
    expect(state.practiceAccount.holdings.CLOUD.quantity).toBe(0n);
    state=advanceMarketBoundary(state,900);expect(state.practiceAccount.orders[0]!.status).toBe('PARTIAL');expect(state.practiceAccount.holdings.CLOUD.quantity).toBeGreaterThan(0n);
    expect(state.practiceAccount.holdings.CLOUD.quantity).toBeLessThan(80n);
    state=advanceMarketBoundary(state,4*900);const filled=state.practiceAccount.orders[0]!;
    expect(filled.status).toBe('FILLED');expect(filled.chargedFeeMinor).toBe((filled.cumulativeGrossMinor+99n)/100n);
    expect(state.practiceAccount.ledger.filter(e=>e.orderId===filled.id).reduce((sum,e)=>sum+(e.feeMinor??0n),0n)).toBe(filled.chargedFeeMinor);
    expect(reservedCashMinor(state.practiceAccount)).toBe(0n);expect(freeCashMinor(state.practiceAccount)).toBe(state.practiceAccount.cashMinor);expect(validateMarketState(state)).toBe(true);
  });
  it('locks one issuer direction at each tick after the first actual fill',()=>{
    const company=createCompanyState();let state=createMarketState(SEED);
    state=applyMarketCommand(state,company,{id:'initial',type:'market-order',practice:true,symbol:'CLOUD',side:'BUY',quantity:40n,quote:quoteMarketOrder(state,'CLOUD','BUY',40n)}).state;
    state=applyMarketCommand(state,company,{id:'buy-order',type:'limit-order',practice:true,symbol:'CLOUD',side:'BUY',quantity:60n,limitPriceMinor:1000n,expiryTicks:16}).state;
    state=applyMarketCommand(state,company,{id:'sell-order',type:'limit-order',practice:true,symbol:'CLOUD',side:'SELL',quantity:10n,limitPriceMinor:10n,expiryTicks:16}).state;
    state=advanceMarketBoundary(state,900);expect(state.practiceAccount.orders[0]!.filledQuantity).toBeGreaterThan(0n);expect(state.practiceAccount.orders[1]!.filledQuantity).toBe(0n);
    state=advanceMarketBoundary(state,3*900);expect(state.practiceAccount.orders[1]!.status).toBe('FILLED');expect(validateMarketState(state)).toBe(true);
  });
  it('uses final prior-interval ownership, including sell reservations, for dividends',()=>{
    const initial=funded(300000n,1500000n);const first=order(initial.state,initial.company,'before','BUY',10n);
    let state=advanceMarketBoundary(first.state,95*900);let company={...first.company,companySeconds:95*900+10};
    const last=order(state,company,'last-interval','BUY',1n);state=last.state;company=last.company;
    state=applyMarketCommand(state,company,{id:'reserved-sale',type:'limit-order',symbol:'LIFE',side:'SELL',quantity:2n,limitPriceMinor:1000000n,expiryTicks:16}).state;
    state=advanceMarketBoundary(state,86400);expect(state.previousCloseOwned.LIFE).toBe(11n);
    const dividend=state.realAccount.ledger.find(e=>e.kind==='DIVIDEND'&&e.symbol==='LIFE')!;
    expect(dividend.quantity).toBe(11n);expect(dividend.amountMinor).toBe(11n*state.issuers.LIFE.earnings[0]!.dividendPerShareMinor);
    const paid=state.realAccount.dividendsMinor;const after=order(state,{...company,companySeconds:86400},'after','BUY',1n);
    expect(after.result.ok).toBe(true);expect(after.state.realAccount.dividendsMinor).toBe(paid);expect(validateMarketState(after.state)).toBe(true);
  });
  it('activates added P1 issuers at a day boundary without a historical earnings replay',()=>{
    let state=advanceMarketBoundary(createMarketState(SEED,'P0'),30*900);const oldLife=state.issuers.LIFE.cashMinor;
    state=applyMarketCommand(state,createCompanyState(),{id:'upgrade',type:'activate-p1'}).state;
    state=advanceMarketBoundary(state,96*900);expect(state.issuers.MORN.createdTick).toBe(96);expect(state.issuers.MORN.priceMinor).toBe(700n);expect(state.issuers.MORN.earnings).toHaveLength(0);
    expect(state.issuers.LIFE.cashMinor).not.toBe(oldLife);state=advanceMarketBoundary(state,192*900);
    expect(state.issuers.MORN.earnings[0]!.tick).toBe(192);expect(validateMarketState(state)).toBe(true);
  });
  it('preserves signed EPS residue and enforces zero payouts for loss or the price floor',()=>{
    const state=createMarketState(SEED);const issuer=state.issuers.LIFE;issuer.cashMinor=20n*ISSUED_SHARES;issuer.epsRemainderMinor=-(ISSUED_SHARES-1n);issuer.newsCostSumBps=96*30000;
    const oldRemainder=issuer.epsRemainderMinor;const earnings=settleIssuerEarnings(state,issuer);
    expect(issuer.operatingProfitMinor).toBeLessThan(0n);expect(issuer.cashMinor).toBeGreaterThanOrEqual(0n);
    expect(earnings.epsMinor*ISSUED_SHARES+issuer.epsRemainderMinor).toBe(issuer.operatingProfitMinor+oldRemainder);
    expect(issuer.epsRemainderMinor).toBeLessThanOrEqual(0n);
    expect(dividendPerShare(-1n,100000n,0n,2000,1000n,1000n)).toBe(0n);
    expect(dividendPerShare(1000000000000000n,1000000000000000n,0n,2000,10n,1000n)).toBe(0n);
    expect(tradeFeeMinor(1n)).toBe(1n);
  });
  it('rejects contradictory money, zero RNG, unknown symbols and duplicate ledger IDs on restore',()=>{
    const start=funded();const traded=order(start.state,start.company,'buy','BUY',1n).state;expect(validateMarketState(traded)).toBe(true);
    const cash=structuredClone(traded);cash.realAccount.cashMinor+=1n;expect(validateMarketState(cash)).toBe(false);
    const basis=structuredClone(traded);basis.realAccount.holdings.LIFE.costMinor+=1n;expect(validateMarketState(basis)).toBe(false);
    const rng=structuredClone(traded);rng.rng['industry:consumer']=0;expect(validateMarketState(rng)).toBe(false);
    const duplicate=structuredClone(traded);duplicate.realAccount.ledger.push(duplicate.realAccount.ledger[0]!);expect(validateMarketState(duplicate)).toBe(false);
    expect(validateMarketState({})).toBe(false);
  });
});
