import Decimal from 'decimal.js';
import { MARKET } from '../content/catalog';
import type { CompanyContext, CompanyState } from './company-types';
import { creditCompanyCash, debitCompanyCash, getOperatingReserveMinor } from './company';
import type { AccountCheckpoint, HistoryCheckpoint } from './history-checkpoint';

const D = Decimal.clone({ precision: 34, rounding: Decimal.ROUND_HALF_UP });
export const MARKET_SYMBOLS = ['LIFE', 'MORN', 'CLOUD', 'DATA', 'ROAD', 'BLUE'] as const;
export type MarketSymbol = (typeof MARKET_SYMBOLS)[number];
export type MarketIndustry = 'consumer' | 'software' | 'logistics';
export type MarketSide = 'BUY' | 'SELL';
export type MarketRelease = 'P0' | 'P1';
export const ISSUED_SHARES = 1_000_000_000_000n;
export const PRICE_MINIMUM = 10n;
export const PRICE_MAXIMUM = 1_000_000n;
export interface Holding { quantity: bigint; costMinor: bigint }
export interface QuoteIdentity { ruleVersion: string; tick: number; snapshotRevision: number }
export interface MarketQuote extends QuoteIdentity { symbol: MarketSymbol; side: MarketSide; quantity: bigint; priceMinor: bigint; grossMinor: bigint; feeMinor: bigint; totalMinor: bigint; netMinor: bigint }
export interface MarketLedgerEntry {
  id: string; kind: 'BUY' | 'SELL' | 'DIVIDEND' | 'DEPOSIT' | 'WITHDRAWAL' | 'BUDGET' | 'CANCELLED' | 'EXPIRED';
  atSeconds: number; tick: number; revision: number; snapshotRevision: number; ruleVersion: string;
  cashBeforeMinor: bigint; cashAfterMinor: bigint; amountMinor: bigint;
  requestId?: string; orderId?: string; symbol?: MarketSymbol; quantity?: bigint;
  priceMinor?: bigint; grossMinor?: bigint; feeMinor?: bigint; removedCostBasisMinor?: bigint;
  realizedProfitMinor?: bigint; earningsPeriodId?: number; perShareMinor?: bigint;
}
export interface LimitOrder {
  id: string; creationSequence: number; symbol: MarketSymbol; side: MarketSide;
  originalQuantity: bigint; filledQuantity: bigint; remainingQuantity: bigint;
  limitPriceMinor: bigint; createdTick: number; expiryTick: number;
  cumulativeGrossMinor: bigint; chargedFeeMinor: bigint; reservedCashMinor: bigint;
  status: 'OPEN' | 'PARTIAL' | 'FILLED' | 'CANCELLED' | 'EXPIRED';
}
export interface InvestmentAccount {
  practice: boolean; cashMinor: bigint; budgetMinor: bigint;
  totalDepositsMinor: bigint; totalWithdrawalsMinor: bigint;
  cycleStartedAt: number; nextRenewalAt: number; cycleIndex: number; canRecontract: boolean;
  holdings: Record<MarketSymbol, Holding>; orders: LimitOrder[]; ledger: MarketLedgerEntry[];
  sequence: number; realizedProfitMinor: bigint; dividendsMinor: bigint;
  hasBeenUsed: boolean;
}
export interface IssuerEarnings {
  periodId: number; tick: number; grossMinor: bigint; costMinor: bigint; profitMinor: bigint;
  cashBeforeDividendMinor: bigint; cashAfterDividendMinor: bigint; epsMinor: bigint;
  dividendPerShareMinor: bigint; totalDividendMinor: bigint; fundamentalBeforeDividendMinor: bigint;
}
export interface IssuerState {
  symbol: MarketSymbol; name: string; industry: MarketIndustry; active: boolean; createdTick: number;
  priceMinor: bigint; fundamentalMinor: bigint; cashMinor: bigint; debtMinor: bigint;
  grossMinor: bigint; operatingCostMinor: bigint; operatingProfitMinor: bigint;
  sentiment: string; demandState: string; previousDemandEffect: string;
  epsRemainderMinor: bigint; periodId: number; lastEarningsTick: number;
  newsDemandSumBps: number; newsCostSumBps: number;
  priceHistory: { tick: number; priceMinor: bigint }[]; earnings: IssuerEarnings[];
  publishedBandMinor: [bigint, bigint];
}
export interface MarketNews { id: string; templateId: string; name: string; startTick: number; expiryTick: number; industry?: MarketIndustry; symbol?: MarketSymbol; demandDeltaBps: number; costDeltaBps: number; priceEffect: string }
export interface MarketResult { ok: boolean; code: string; message: string }
export interface MarketState {
  schemaVersion: 1; ruleVersion: string; seed: string; release: MarketRelease;
  tick: number; snapshotRevision: number; revision: number; p1StartedTick: number | null; pendingP1ActivationTick: number | null;
  industries: Record<MarketIndustry, string>; rng: Record<string, number>;
  issuers: Record<MarketSymbol, IssuerState>; news: MarketNews[];
  realAccount: InvestmentAccount; practiceAccount: InvestmentAccount;
  previousCloseOwned: Record<MarketSymbol, bigint>; dividendKeys: string[];
  npcDividendCashMinor: bigint; introductionDispositions: Partial<Record<MarketSymbol, 'READ' | 'SKIPPED'>>;
  receipts: Record<string, { signature: string; result: MarketResult }>;
}
export type MarketCommand =
  | { type: 'approve-budget'; id: string; budgetMinor: bigint; recharge?: boolean }
  | { type: 'withdraw'; id: string; amountMinor: bigint }
  | { type: 'reset-practice'; id: string }
  | { type: 'read-introduction'; id: string; symbol: MarketSymbol; disposition: 'READ' | 'SKIPPED' }
  | { type: 'activate-p1'; id: string }
  | { type: 'market-order'; id: string; practice?: boolean; symbol: MarketSymbol; side: MarketSide; quantity: bigint; quote: QuoteIdentity }
  | { type: 'limit-order'; id: string; practice?: boolean; symbol: MarketSymbol; side: MarketSide; quantity: bigint; limitPriceMinor: bigint; expiryTicks: 16 | 48 | 96 }
  | { type: 'cancel-order'; id: string; practice?: boolean; orderId: string };
export interface MarketContext { companyContext?: CompanyContext; reserveMinor?: bigint }
export interface MarketReceipt { state: MarketState; company: CompanyState; result: MarketResult }

const industries: MarketIndustry[] = ['consumer', 'software', 'logistics'];
const abs = (value: bigint) => value < 0n ? -value : value;
const min = (...values: bigint[]) => values.reduce((a, b) => a < b ? a : b);
const max = (...values: bigint[]) => values.reduce((a, b) => a > b ? a : b);
const dec = (value: bigint | string | number) => new D(typeof value === 'bigint' ? value.toString() : value);
const round = (value: Decimal) => BigInt(value.toFixed(0, Decimal.ROUND_HALF_UP));
const floor = (value: Decimal) => BigInt(value.toFixed(0, Decimal.ROUND_FLOOR));
const clampDecimal = (value: Decimal, low: string, high: string) => D.max(low, D.min(high, value));
const clampMoney = (value: bigint) => max(PRICE_MINIMUM, min(PRICE_MAXIMUM, value));
export const tradeFeeMinor = (grossMinor: bigint): bigint => (grossMinor + 99n) / 100n;
const isSymbol = (symbol: string): symbol is MarketSymbol => MARKET_SYMBOLS.some(value => value === symbol);
const validQuantity = (quantity: bigint) => typeof quantity === 'bigint' && quantity >= 1n && quantity <= 9_007_199_254_740_991n;
function parameters(symbol: MarketSymbol) { const found = MARKET.issuers.find(issuer => issuer.symbol === symbol); if (!found) throw new Error('Unknown issuer'); return found; }

/** SHA-256 is used only for the documented deterministic, non-secret RNG seed. */
export function sha256Ascii(value: string): string {
  if ([...value].some(character => character.charCodeAt(0) > 127)) throw new Error('Seed input must be ASCII');
  const bytes = new TextEncoder().encode(value);
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes); padded[bytes.length] = 0x80;
  new DataView(padded.buffer).setBigUint64(padded.length - 8, BigInt(bytes.length) * 8n, false);
  const k = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  const hash = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const rotate = (n: number, bits: number) => ((n >>> bits) | (n << (32 - bits))) >>> 0;
  const view = new DataView(padded.buffer);
  for (let offset = 0; offset < padded.length; offset += 64) {
    const words = Array<number>(64).fill(0);
    for (let i = 0; i < 16; i += 1) words[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const a = words[i - 15]!; const b = words[i - 2]!;
      words[i] = (words[i - 16]! + (rotate(a, 7) ^ rotate(a, 18) ^ (a >>> 3)) + words[i - 7]! + (rotate(b, 17) ^ rotate(b, 19) ^ (b >>> 10))) >>> 0;
    }
    let [a,b,c,d,e,f,g,h] = hash as [number,number,number,number,number,number,number,number];
    for (let i = 0; i < 64; i += 1) {
      const t1 = (h + (rotate(e,6) ^ rotate(e,11) ^ rotate(e,25)) + ((e & f) ^ (~e & g)) + k[i]! + words[i]!) >>> 0;
      const t2 = ((rotate(a,2) ^ rotate(a,13) ^ rotate(a,22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h=g; g=f; f=e; e=(d+t1)>>>0; d=c; c=b; b=a; a=(t1+t2)>>>0;
    }
    [a,b,c,d,e,f,g,h].forEach((n, i) => { hash[i] = (hash[i]! + n) >>> 0; });
  }
  return hash.map(n => n.toString(16).padStart(8, '0')).join('');
}
export function nextXorshift32(value: number): number {
  if (!Number.isInteger(value) || value <= 0 || value > 0xffffffff) throw new Error('Invalid RNG state');
  let x = value >>> 0; x = (x ^ (x << 13)) >>> 0; x = (x ^ (x >>> 17)) >>> 0; return (x ^ (x << 5)) >>> 0;
}
export function initialStreamState(seed: string, key: string): number { return Number.parseInt(sha256Ascii(`${seed}|${key}`).slice(0, 8), 16) || 1; }
export function marketRandom(state: MarketState, key: string): Decimal {
  const next = nextXorshift32(state.rng[key] ?? initialStreamState(state.seed, key));
  state.rng[key] = next; return dec(next).plus('0.5').div(4294967296);
}
function uniform(state: MarketState, key: string, low: string, high: string): Decimal { return dec(low).plus(dec(high).minus(low).mul(marketRandom(state, key))); }
function newSeed(): string { return [...crypto.getRandomValues(new Uint32Array(4))].map(n => n.toString(16).padStart(8, '0')).join(''); }
function account(practice: boolean): InvestmentAccount {
  const holdings = Object.fromEntries(MARKET_SYMBOLS.map(symbol => [symbol, { quantity: 0n, costMinor: 0n }])) as Record<MarketSymbol, Holding>;
  return { practice, cashMinor: practice ? 100000n : 0n, budgetMinor: practice ? 100000n : 0n,
    totalDepositsMinor: 0n, totalWithdrawalsMinor: 0n, cycleStartedAt: 0, nextRenewalAt: 0,
    cycleIndex: 0, canRecontract: false, holdings, orders: [], ledger: [], sequence: 0,
    realizedProfitMinor: 0n, dividendsMinor: 0n, hasBeenUsed: false };
}
export function createMarketState(seed = newSeed(), release: MarketRelease = 'P1'): MarketState {
  if (!/^[0-9a-f]{32}$/.test(seed)) throw new Error('Market seed must be 32 lowercase hexadecimal characters');
  if (release!=='P0'&&release!=='P1')throw new Error('Unknown market release');
  const issuers = {} as Record<MarketSymbol, IssuerState>;
  const rng: Record<string, number> = {};
  for (const symbol of MARKET_SYMBOLS) {
    const p = parameters(symbol); const active = release === 'P1' || p.introducedIn === 'P0';
    const price = BigInt(p.initialPriceMinor); const fundamental = BigInt(p.initialFundamentalMinor);
    const scale = 1_000_000_000n;
    issuers[symbol] = { symbol, name: p.name, industry: p.industry as MarketIndustry, active, createdTick: 0,
      priceMinor: price, fundamentalMinor: fundamental, cashMinor: BigInt(p.initialCashPer1000SharesMinor) * scale,
      debtMinor: BigInt(p.initialDebtPer1000SharesMinor) * scale,
      grossMinor: BigInt(p.initialGrossPer1000SharesMinor) * scale,
      operatingCostMinor: (BigInt(p.initialGrossPer1000SharesMinor) - BigInt(p.initialOperatingProfitPer1000SharesMinor)) * scale,
      operatingProfitMinor: BigInt(p.initialOperatingProfitPer1000SharesMinor) * scale,
      sentiment: '0', demandState: '0', previousDemandEffect: '0', epsRemainderMinor: 0n,
      periodId: 0, lastEarningsTick: 0, newsDemandSumBps: 0, newsCostSumBps: 0,
      priceHistory: [{ tick: 0, priceMinor: price }], earnings: [],
      publishedBandMinor: [fundamental * BigInt(p.publicFundamentalBandBps[0]!) / 10000n, (fundamental * BigInt(p.publicFundamentalBandBps[1]!) + 9999n) / 10000n] };
    if (active) for (const suffix of ['price', 'earnings']) rng[`issuer:${symbol}:${suffix}`] = initialStreamState(seed, `issuer:${symbol}:${suffix}`);
  }
  for (const industry of industries) rng[`industry:${industry}`] = initialStreamState(seed, `industry:${industry}`);
  for (const key of ['news:decision', 'news:template', 'news:target', 'ipo:demand']) rng[key] = initialStreamState(seed, key);
  return { schemaVersion: 1, ruleVersion: 'market-v1-decimal34-xorshift32', seed, release,
    tick: 0, snapshotRevision: 0, revision: 0, p1StartedTick: release==='P1'?0:null, pendingP1ActivationTick: null,
    industries: { consumer: '0', software: '0', logistics: '0' }, rng, issuers, news: [],
    realAccount: account(false), practiceAccount: account(true),
    previousCloseOwned: Object.fromEntries(MARKET_SYMBOLS.map(symbol => [symbol, 0n])) as Record<MarketSymbol, bigint>,
    dividendKeys: [], npcDividendCashMinor: 0n, introductionDispositions: {}, receipts: {} };
}
export function buyReservation(order: LimitOrder): bigint {
  if (order.side !== 'BUY' || !['OPEN', 'PARTIAL'].includes(order.status)) return 0n;
  const remainingGross = order.limitPriceMinor * order.remainingQuantity;
  return remainingGross + tradeFeeMinor(order.cumulativeGrossMinor + remainingGross) - order.chargedFeeMinor;
}
export function reservedCashMinor(accountState: InvestmentAccount): bigint { return accountState.orders.reduce((sum, order) => sum + buyReservation(order), 0n); }
export function freeCashMinor(accountState: InvestmentAccount): bigint { return accountState.cashMinor - reservedCashMinor(accountState); }
export function reservedShares(accountState: InvestmentAccount, symbol: MarketSymbol): bigint {
  return accountState.orders.filter(order => order.symbol === symbol && order.side === 'SELL' && ['OPEN', 'PARTIAL'].includes(order.status)).reduce((sum, order) => sum + order.remainingQuantity, 0n);
}
export function acquisitionCostMinor(accountState: InvestmentAccount): bigint { return MARKET_SYMBOLS.reduce((sum, symbol) => sum + accountState.holdings[symbol].costMinor, 0n); }
export function issuerReservedCostMinor(accountState: InvestmentAccount, symbol: MarketSymbol): bigint { return accountState.orders.filter(order => order.symbol === symbol).reduce((sum, order) => sum + buyReservation(order), 0n); }
export function portfolioValueMinor(state: MarketState, practice = false): bigint {
  const a = practice ? state.practiceAccount : state.realAccount;
  return a.cashMinor + MARKET_SYMBOLS.reduce((sum, symbol) => sum + a.holdings[symbol].quantity * state.issuers[symbol].priceMinor, 0n);
}
export function portfolioPerformanceMinor(state: MarketState): bigint { return portfolioValueMinor(state) + state.realAccount.totalWithdrawalsMinor - state.realAccount.totalDepositsMinor; }
export function getInvestmentBudgetView(state: MarketState, company: CompanyState, context: MarketContext = {}): { unlocked: boolean; reserveMinor: bigint; maxBudgetMinor: bigint; suggestedBudgetMinor: bigint; outstandingTransferMinor: bigint; cycleRemainingSeconds: number } {
  const a=state.realAccount;const reserve=context.reserveMinor??getOperatingReserveMinor(company,context.companyContext);
  const outstanding=max(0n,a.totalDepositsMinor-a.totalWithdrawalsMinor);
  const base=max(0n,company.cashMinor+(a.budgetMinor===0n?0n:outstanding)-reserve);
  return {unlocked:!company.branch&&company.officeStage>=2&&company.lifetimeProductionGrossMinor>=150000n,reserveMinor:reserve,maxBudgetMinor:base*3000n/10000n,suggestedBudgetMinor:base*1000n/10000n,outstandingTransferMinor:outstanding,cycleRemainingSeconds:a.budgetMinor===0n||a.canRecontract?0:Math.max(0,a.nextRenewalAt-company.companySeconds)};
}
export function quoteMarketOrder(state: MarketState, symbol: MarketSymbol, side: MarketSide, quantity: bigint): MarketQuote {
  if (!isSymbol(symbol) || !state.issuers[symbol].active || !validQuantity(quantity) || !['BUY','SELL'].includes(side)) throw new Error('Invalid market quote input');
  const price = state.issuers[symbol].priceMinor; const gross = price * quantity; const fee = tradeFeeMinor(gross);
  return { ruleVersion: state.ruleVersion, tick: state.tick, snapshotRevision: state.snapshotRevision, symbol, side, quantity,
    priceMinor: price, grossMinor: gross, feeMinor: fee, totalMinor: gross + fee, netMinor: gross - fee };
}
export function maximumBuyQuantity(state: MarketState, accountState: InvestmentAccount, symbol: MarketSymbol, priceMinor = state.issuers[symbol].priceMinor): bigint {
  if (priceMinor <= 0n) return 0n;
  const issuerCost = accountState.holdings[symbol].costMinor + issuerReservedCostMinor(accountState, symbol);
  const cost = accountState.practice ? freeCashMinor(accountState) : min(freeCashMinor(accountState), max(0n, accountState.budgetMinor - acquisitionCostMinor(accountState) - reservedCashMinor(accountState)), max(0n, accountState.budgetMinor * 4000n / 10000n - issuerCost));
  let low = 0n; let high = min(max(0n, cost / priceMinor), ISSUED_SHARES - accountState.holdings[symbol].quantity, 9_007_199_254_740_991n);
  while (low < high) { const middle = (low + high + 1n) / 2n; const gross = middle * priceMinor; if (gross + tradeFeeMinor(gross) <= cost) low = middle; else high = middle - 1n; }
  return low;
}
function ledger(state: MarketState, accountState: InvestmentAccount, entry: Omit<MarketLedgerEntry, 'id' | 'tick' | 'revision' | 'snapshotRevision' | 'ruleVersion'>): void {
  accountState.sequence += 1;
  accountState.ledger.push({ ...entry, id: `${accountState.practice ? 'practice' : 'real'}:${accountState.sequence}`, tick: state.tick,
    revision: state.revision, snapshotRevision: state.snapshotRevision, ruleVersion: state.ruleVersion });
}
function renew(accountState: InvestmentAccount, seconds: number): void {
  if (!accountState.practice && accountState.budgetMinor > 0n && seconds >= accountState.nextRenewalAt) {
    const elapsedCycles = Math.floor((seconds - accountState.nextRenewalAt) / 86400) + 1;
    accountState.cycleStartedAt = accountState.nextRenewalAt + (elapsedCycles - 1) * 86400;
    accountState.nextRenewalAt += elapsedCycles * 86400; accountState.cycleIndex += elapsedCycles; accountState.canRecontract = true;
  }
}
function fill(state: MarketState, accountState: InvestmentAccount, symbol: MarketSymbol, side: MarketSide, quantity: bigint, price: bigint, atSeconds: number, requestId?: string, order?: LimitOrder): void {
  const before = accountState.cashMinor; const gross = quantity * price;
  const fee = order ? tradeFeeMinor(order.cumulativeGrossMinor + gross) - order.chargedFeeMinor : tradeFeeMinor(gross);
  const holding = accountState.holdings[symbol]; let removed = 0n; let profit = 0n;
  if (side === 'BUY') {
    accountState.cashMinor -= gross + fee; holding.quantity += quantity; holding.costMinor += gross + fee;
  } else {
    removed = quantity === holding.quantity ? holding.costMinor : holding.costMinor * quantity / holding.quantity;
    accountState.cashMinor += gross - fee; holding.quantity -= quantity; holding.costMinor -= removed;
    profit = gross - fee - removed; accountState.realizedProfitMinor += profit;
  }
  if (order) {
    order.filledQuantity += quantity; order.remainingQuantity -= quantity; order.cumulativeGrossMinor += gross; order.chargedFeeMinor += fee;
    order.status = order.remainingQuantity === 0n ? 'FILLED' : 'PARTIAL'; order.reservedCashMinor = buyReservation(order);
  }
  accountState.hasBeenUsed = true;
  ledger(state, accountState, { kind: side, atSeconds, cashBeforeMinor: before, cashAfterMinor: accountState.cashMinor,
    amountMinor: accountState.cashMinor - before, symbol, quantity, priceMinor: price, grossMinor: gross, feeMinor: fee,
    removedCostBasisMinor: removed, realizedProfitMinor: profit, ...(requestId ? { requestId } : {}), ...(order ? { orderId: order.id } : {}) });
}
function endOrder(state: MarketState, accountState: InvestmentAccount, order: LimitOrder, status: 'CANCELLED' | 'EXPIRED', atSeconds: number): void {
  order.status = status; order.reservedCashMinor = 0n;
  ledger(state, accountState, { kind: status, atSeconds, cashBeforeMinor: accountState.cashMinor, cashAfterMinor: accountState.cashMinor, amountMinor: 0n, orderId: order.id, symbol: order.symbol });
}
function assertAccount(accountState: InvestmentAccount): void {
  if (accountState.cashMinor < 0n || freeCashMinor(accountState) < 0n) throw new Error('Investment cash invariant violated');
  for (const symbol of MARKET_SYMBOLS) { const h = accountState.holdings[symbol]; if (h.quantity < 0n || h.quantity > ISSUED_SHARES || h.costMinor < 0n || (h.quantity === 0n && h.costMinor !== 0n) || reservedShares(accountState,symbol) > h.quantity) throw new Error('Investment holdings invariant violated'); }
}
export function applyMarketCommand(current: MarketState, company: CompanyState, command: MarketCommand, context: MarketContext = {}): MarketReceipt {
  if (!command || typeof command.id !== 'string' || !command.id.trim()) return { state: current, company, result: { ok: false, code: 'INVALID_REQUEST', message: '요청 식별자가 없습니다.' } };
  const signature = JSON.stringify(command, (_key, value: unknown) => typeof value === 'bigint' ? `${value}n` : value);
  const prior = current.receipts[command.id];
  if (prior) return { state: current, company, result: prior.signature === signature ? prior.result : { ok: false, code: 'REQUEST_CONFLICT', message: '같은 요청의 내용이 달라졌습니다.' } };
  const state = structuredClone(current); let nextCompany = company;
  const seconds = company.companySeconds; renew(state.realAccount, seconds);
  const finish = (ok: boolean, code: string, message: string): MarketReceipt => {
    const result = { ok, code, message }; state.receipts[command.id] = { signature, result }; state.revision += 1;
    assertAccount(state.realAccount); assertAccount(state.practiceAccount); return { state, company: nextCompany, result };
  };
  if (!command.id.trim()) return { state: current, company, result: { ok: false, code: 'INVALID_REQUEST', message: '요청 식별자가 없습니다.' } };
  if (command.type === 'read-introduction') {
    if (!isSymbol(command.symbol) || !['READ','SKIPPED'].includes(command.disposition)) return finish(false, 'INVALID_INPUT', '유효한 기업 소개를 선택해 주세요.');
    state.introductionDispositions[command.symbol] = command.disposition; return finish(true, 'INTRODUCTION_RECORDED', '기업 소개를 기록했습니다. 실제 매수는 별도 선택입니다.');
  }
  if (command.type === 'activate-p1') {
    if (state.release === 'P1') return finish(true, 'ALREADY_P1', '본편 시장을 사용 중입니다.');
    state.release = 'P1'; state.p1StartedTick=state.tick; state.pendingP1ActivationTick = (Math.floor(state.tick / 96) + 1) * 96;
    return finish(true, 'P1_SCHEDULED', '새 종목은 다음 회사일 경계에 열립니다. 기존 자산은 유지됩니다.');
  }
  if (command.type === 'reset-practice') { state.practiceAccount = account(true); return finish(true, 'PRACTICE_RESET', '연습 계좌만 초기화했습니다. 실제 회사와 시장 가격은 그대로입니다.'); }
  if(company.branch)return finish(false,'BRANCH_ACCOUNT_NOT_ALLOWED','투자 거래는 본사 계좌에서 진행합니다. 지사 지원금은 이전하지 않습니다.');
  const a = 'practice' in command && command.practice ? state.practiceAccount : state.realAccount;
  const reserve = context.reserveMinor ?? getOperatingReserveMinor(company, context.companyContext);
  const eligible = company.officeStage >= 2 && company.lifetimeProductionGrossMinor >= 150000n;
  if (!a.practice && !eligible) return finish(false, 'EXCHANGE_LOCKED', '사무실 2단계와 본업 총매출 1,500 C에서 실전 메뉴가 열립니다.');
  if (command.type === 'approve-budget') {
    const b = command.budgetMinor;
    if (typeof b !== 'bigint' || b < 1n) return finish(false, 'INVALID_BUDGET', '예산은 0.01C 이상의 정수 최소 단위여야 합니다.');
    const first = a.budgetMinor === 0n;
    if (!first && !a.canRecontract) return finish(false, 'BUDGET_CYCLE_LOCKED', '현재 약정의 24시간이 지난 뒤 다시 승인할 수 있습니다.');
    const outstanding = max(0n, a.totalDepositsMinor - a.totalWithdrawalsMinor);
    const base = max(0n, company.cashMinor + (first ? 0n : outstanding) - reserve);
    if (b > base * 3000n / 10000n && (first || b !== a.budgetMinor || command.recharge === true)) return finish(false, 'BUDGET_TOO_HIGH', '준비금을 남긴 기준 자금의 30%를 넘을 수 없습니다. 기존 예산 보존은 추가 입금 없이 가능합니다.');
    const reduce = b < a.budgetMinor;
    if (acquisitionCostMinor(a) > b || MARKET_SYMBOLS.some(symbol => a.holdings[symbol].costMinor > b * 4000n / 10000n)) return finish(false, 'COST_LIMIT', '보유 취득원가가 새 한도를 초과합니다. 기존 주문은 취소하지 않았습니다.');
    if (!reduce && (acquisitionCostMinor(a) + reservedCashMinor(a) > b || MARKET_SYMBOLS.some(symbol => a.holdings[symbol].costMinor + issuerReservedCostMinor(a,symbol) > b * 4000n / 10000n))) return finish(false, 'RESERVATION_LIMIT', '새 약정에서 예약 원가 한도를 확인해 주세요.');
    const deposit = first ? b : command.recharge ? min(max(0n,b-outstanding),max(0n,company.cashMinor-reserve)) : 0n;
    if (deposit>0n && company.cashMinor - deposit < reserve) return finish(false, 'RESERVE_REQUIRED', '본업의 15분 준비금을 남겨야 합니다.');
    if (reduce) for (const order of a.orders) if (['OPEN','PARTIAL'].includes(order.status)) endOrder(state,a,order,'CANCELLED',seconds);
    const before = a.cashMinor;
    if (deposit > 0n) { nextCompany = debitCompanyCash(company, deposit, 'investment_transfer', command.id); a.cashMinor += deposit; a.totalDepositsMinor += deposit; }
    a.budgetMinor = b; a.cycleStartedAt = seconds; a.nextRenewalAt = seconds + 86400; a.canRecontract = false;
    ledger(state,a,{ kind: deposit > 0n ? 'DEPOSIT' : 'BUDGET', atSeconds:seconds, cashBeforeMinor:before,cashAfterMinor:a.cashMinor,amountMinor:deposit,requestId:command.id });
    return finish(true,'BUDGET_APPROVED','운용 약정을 저장했습니다. 24시간 동안 자동 추가 입금은 없습니다.');
  }
  if (command.type === 'withdraw') {
    if (typeof command.amountMinor !== 'bigint' || command.amountMinor < 1n || command.amountMinor > freeCashMinor(a)) return finish(false,'FREE_CASH_REQUIRED','예약되지 않은 투자 현금만 회사로 출금할 수 있습니다.');
    const before = a.cashMinor; a.cashMinor -= command.amountMinor; a.totalWithdrawalsMinor += command.amountMinor;
    nextCompany = creditCompanyCash(company, command.amountMinor, 'investment_withdrawal', command.id);
    ledger(state,a,{kind:'WITHDRAWAL',atSeconds:seconds,cashBeforeMinor:before,cashAfterMinor:a.cashMinor,amountMinor:-command.amountMinor,requestId:command.id});
    return finish(true,'WITHDRAWN','회사 지갑으로 옮겼습니다. 내부 이동은 투자 이익이 아닙니다.');
  }
  if (command.type === 'cancel-order') {
    const order = a.orders.find(value => value.id === command.orderId);
    if (!order) return finish(false,'ORDER_NOT_FOUND','해당 주문을 찾을 수 없습니다.');
    if (order.status === 'FILLED') return finish(false,'ALREADY_FILLED','이미 체결한 주식과 수수료는 취소되지 않습니다.');
    if (['CANCELLED','EXPIRED'].includes(order.status)) return finish(true,'ALREADY_CLOSED','이미 잔여 예약이 해제된 주문입니다.');
    endOrder(state,a,order,'CANCELLED',seconds); return finish(true,'CANCELLED','미체결 잔여 예약만 해제했습니다.');
  }
  if (command.type !== 'market-order' && command.type !== 'limit-order') return finish(false,'INVALID_COMMAND','지원하지 않는 시장 명령입니다.');
  if (!isSymbol(command.symbol) || !state.issuers[command.symbol].active || !['BUY','SELL'].includes(command.side) || !validQuantity(command.quantity)) return finish(false,'INVALID_ORDER','활성 종목과 양의 정수 주수를 선택해 주세요.');
  const issuer = state.issuers[command.symbol];
  if (command.type === 'market-order') {
    if (!command.quote || command.quote.ruleVersion !== state.ruleVersion || command.quote.tick !== state.tick || command.quote.snapshotRevision !== state.snapshotRevision) return finish(false,'QUOTE_CHANGED','시세가 바뀌었습니다. 새 가격과 총비용을 다시 확인해 주세요.');
    if (command.side === 'BUY' && command.quantity > maximumBuyQuantity(state,a,command.symbol)) return finish(false,'BUY_LIMIT','자유 현금·전체 예산·수수료 포함 종목 40% 한도를 확인해 주세요.');
    if (command.side === 'SELL' && command.quantity > a.holdings[command.symbol].quantity - reservedShares(a,command.symbol)) return finish(false,'SHARES_RESERVED','미예약 보유 주식이 부족합니다.');
    fill(state,a,command.symbol,command.side,command.quantity,issuer.priceMinor,seconds,command.id);
    return finish(true,'FILLED','현재 확인 시세로 전량 체결했습니다. 수수료와 원가를 원장에 기록했습니다.');
  }
  if (state.release !== 'P1') return finish(false,'P1_REQUIRED','지정가는 본편 시장에서 열립니다.');
  if (a.orders.filter(order => ['OPEN','PARTIAL'].includes(order.status)).length >= 8) return finish(false,'ORDER_COUNT_LIMIT','미완료 지정가 주문은 계좌 전체 8건까지입니다.');
  if (typeof command.limitPriceMinor !== 'bigint' || command.limitPriceMinor < PRICE_MINIMUM || command.limitPriceMinor > PRICE_MAXIMUM || ![16,48,96].includes(command.expiryTicks)) return finish(false,'INVALID_LIMIT','조건 가격은 0.10~10,000 C, 만료는 16·48·96회 시장 정산입니다.');
  if (command.side === 'BUY' && command.quantity > maximumBuyQuantity(state,a,command.symbol,command.limitPriceMinor)) return finish(false,'RESERVATION_LIMIT','최대 대금과 수수료를 예약할 현금·원가 한도가 부족합니다.');
  if (command.side === 'SELL' && command.quantity > a.holdings[command.symbol].quantity - reservedShares(a,command.symbol)) return finish(false,'SHARES_RESERVED','이미 예약되지 않은 보유 주식만 예약할 수 있습니다.');
  a.sequence += 1; const order: LimitOrder = { id:`${a.practice?'practice':'real'}:order:${a.sequence}`,creationSequence:a.sequence,
    symbol:command.symbol,side:command.side,originalQuantity:command.quantity,filledQuantity:0n,remainingQuantity:command.quantity,
    limitPriceMinor:command.limitPriceMinor,createdTick:state.tick,expiryTick:state.tick+command.expiryTicks,cumulativeGrossMinor:0n,chargedFeeMinor:0n,reservedCashMinor:0n,status:'OPEN' };
  order.reservedCashMinor = buyReservation(order); a.orders.push(order);
  return finish(true,'OPEN','잔여 최대 비용과 주식을 예약했습니다. 다음 시장 정산부터 조건을 평가합니다.');
}

function newsEffects(state: MarketState, issuer: IssuerState, tick: number): { demand: number; cost: number; price: Decimal } {
  let demand=0; let cost=0; let price=dec(0);
  for (const news of state.news) if (news.startTick <= tick && tick < news.expiryTick && (news.symbol === issuer.symbol || news.industry === issuer.industry)) { demand+=news.demandDeltaBps;cost+=news.costDeltaBps;price=price.plus(news.priceEffect); }
  return { demand,cost,price:clampDecimal(price,'-0.02','0.02') };
}
function generateNews(state: MarketState): void {
  state.news = state.news.filter(news => news.expiryTick > state.tick);
  if (state.release !== 'P1' || state.tick % 8 !== 0 || state.news.length >= 2) return;
  if (marketRandom(state,'news:decision').gte('0.30')) return;
  const p = MARKET.news[marketRandom(state,'news:template').mul(4).floor().toNumber()]!;
  if (state.news.some(news => news.templateId === p.id)) return;
  const selected = p.id === 'N04' ? MARKET_SYMBOLS.filter(symbol => state.issuers[symbol].active && state.issuers[symbol].industry === 'software') : [];
  const symbol = selected.length ? selected[marketRandom(state,'news:target').mul(selected.length).floor().toNumber()] : undefined;
  const industry = 'industries' in p && p.industries ? p.industries[0] as MarketIndustry : undefined;
  state.news.push({id:`${p.id}:${state.tick}`,templateId:p.id,name:p.name,startTick:state.tick,expiryTick:state.tick+p.durationTicks,
    demandDeltaBps:'demandDeltaBps' in p ? p.demandDeltaBps ?? 0 : 0,costDeltaBps:'operatingCostDeltaBps' in p ? p.operatingCostDeltaBps ?? 0 : 0,
    priceEffect:dec(p.priceEffect).toString(),...(industry ? {industry} : {}),...(symbol ? {symbol} : {})});
}
export function settleIssuerEarnings(state: MarketState, issuer: IssuerState): { epsMinor: bigint; fundamentalBeforeDividendMinor: bigint; operatingReserveMinor: bigint } {
  const p = parameters(issuer.symbol); const scale = 1_000_000_000n;
  const initialGross = BigInt(p.initialGrossPer1000SharesMinor)*scale; const initialProfit=BigInt(p.initialOperatingProfitPer1000SharesMinor)*scale; const initialCost=initialGross-initialProfit;
  const newsDemand=dec(issuer.newsDemandSumBps).div(96).div(10000); const newsCost=dec(issuer.newsCostSumBps).div(96).div(10000);
  const z=clampDecimal(dec(issuer.demandState).mul('0.70').plus(uniform(state,`issuer:${issuer.symbol}:earnings`,'-0.03','0.03')),'-0.15','0.15');
  const grossExpected=round(dec(initialGross).mul(dec(1).plus(newsDemand).plus(z)));
  const costExpected=round(dec(initialCost).mul(dec(1).plus(newsCost).plus(z.mul('0.4'))));
  const expectedProfit=grossExpected-costExpected;
  const operationScale=expectedProfit >= 0n ? dec(1) : D.min(1,dec(issuer.cashMinor).div(abs(expectedProfit).toString()));
  const gross=floor(dec(grossExpected).mul(operationScale)); const cost=min(floor(dec(costExpected).mul(operationScale)),issuer.cashMinor+gross);
  const profit=gross-cost; const oldProfit=issuer.operatingProfitMinor;
  issuer.cashMinor+=profit; const operatingReserve=cost/4n;
  const numerator=profit+issuer.epsRemainderMinor; const eps=numerator/ISSUED_SHARES;issuer.epsRemainderMinor=numerator-eps*ISSUED_SHARES;
  const profitDelta=dec(profit-oldProfit).div(max(abs(oldProfit),initialProfit/4n).toString());
  const demandEffect=z.plus(newsDemand);const demandDelta=demandEffect.minus(issuer.previousDemandEffect);
  const growth=clampDecimal(profitDelta.mul('0.15').plus(demandDelta.mul('0.5')).minus(issuer.cashMinor<operatingReserve?'0.03':'0'),'-0.05','0.05');
  const fundamental=clampMoney(round(dec(issuer.fundamentalMinor).mul(dec(1).plus(growth)).plus(eps.toString())));
  issuer.fundamentalMinor=fundamental;issuer.grossMinor=gross;issuer.operatingCostMinor=cost;issuer.operatingProfitMinor=profit;
  issuer.demandState=z.toString();issuer.previousDemandEffect=demandEffect.toString();issuer.newsDemandSumBps=0;issuer.newsCostSumBps=0;
  issuer.periodId+=1;issuer.lastEarningsTick=state.tick;
  return {epsMinor:eps,fundamentalBeforeDividendMinor:fundamental,operatingReserveMinor:operatingReserve};
}
export function dividendPerShare(profitMinor: bigint,cashMinor: bigint,reserveMinor: bigint,payoutBps: number,priceMinor: bigint,fundamentalMinor: bigint,issuedShares=ISSUED_SHARES): bigint {
  const candidate=min(max(0n,profitMinor)*BigInt(payoutBps)/10000n,max(0n,cashMinor-reserveMinor),issuedShares*max(0n,min(priceMinor,fundamentalMinor)-PRICE_MINIMUM));
  return candidate/issuedShares;
}
function payDividend(state: MarketState,issuer: IssuerState,reserveMinor: bigint,realRights: bigint,practiceRights: bigint,atSeconds:number): bigint {
  const key=`${issuer.symbol}:${issuer.periodId}`;
  if (state.dividendKeys.includes(key)) return 0n;
  const d=dividendPerShare(issuer.operatingProfitMinor,issuer.cashMinor,reserveMinor,parameters(issuer.symbol).payoutBpsP1,issuer.priceMinor,issuer.fundamentalMinor);
  const total=d*ISSUED_SHARES;issuer.cashMinor-=total;issuer.priceMinor-=d;issuer.fundamentalMinor-=d;state.npcDividendCashMinor+=(ISSUED_SHARES-realRights)*d;
  state.dividendKeys.push(key);
  for (const [a,rights] of [[state.realAccount,realRights],[state.practiceAccount,practiceRights]] as const) {
    const before=a.cashMinor;const paid=rights*d;a.cashMinor+=paid;a.dividendsMinor+=paid;
    if (paid>0n) ledger(state,a,{kind:'DIVIDEND',atSeconds,cashBeforeMinor:before,cashAfterMinor:a.cashMinor,amountMinor:paid,symbol:issuer.symbol,quantity:rights,earningsPeriodId:issuer.periodId,perShareMinor:d});
  }
  return d;
}
function fillLimitOrders(state:MarketState,a:InvestmentAccount,atSeconds:number):void {
  for (const symbol of MARKET_SYMBOLS) {
    const issuer=state.issuers[symbol];if (!issuer.active) continue;
    let capacity=max(20n,a.budgetMinor*2000n/(10000n*issuer.priceMinor));let direction:MarketSide|null=null;
    const eligible=a.orders.filter(order=>order.symbol===symbol && ['OPEN','PARTIAL'].includes(order.status) && order.createdTick<state.tick).sort((x,y)=>x.creationSequence-y.creationSequence || x.id.localeCompare(y.id));
    for (const order of eligible) {
      if (capacity===0n) break;
      if (direction && direction!==order.side) continue;
      if (order.side==='BUY' ? issuer.priceMinor>order.limitPriceMinor : issuer.priceMinor<order.limitPriceMinor) continue;
      const q=min(order.remainingQuantity,capacity,order.side==='BUY'?ISSUED_SHARES-a.holdings[symbol].quantity:order.remainingQuantity);
      if (q===0n) continue;
      fill(state,a,symbol,order.side,q,issuer.priceMinor,atSeconds,undefined,order);capacity-=q;direction=order.side;
    }
  }
}
export function advanceMarketBoundary(current:MarketState,companySeconds:number):MarketState {
  if (!Number.isSafeInteger(companySeconds) || companySeconds<0) throw new Error('Invalid company time');
  const target=Math.floor(companySeconds/900);
  if (target<current.tick) throw new Error('Market cannot rewind');
  if (target===current.tick && (current.realAccount.budgetMinor===0n || companySeconds<current.realAccount.nextRenewalAt)) return current;
  const state=structuredClone(current);
  while (state.tick<target) {
    const previousTick=state.tick;state.tick+=1;state.revision+=1;const seconds=state.tick*900;
    renew(state.realAccount,seconds);
    for (const a of [state.realAccount,state.practiceAccount]) for (const order of a.orders) if (['OPEN','PARTIAL'].includes(order.status) && order.expiryTick<=state.tick) endOrder(state,a,order,'EXPIRED',seconds);
    const realRights=Object.fromEntries(MARKET_SYMBOLS.map(symbol=>[symbol,state.realAccount.holdings[symbol].quantity])) as Record<MarketSymbol,bigint>;
    const practiceRights=Object.fromEntries(MARKET_SYMBOLS.map(symbol=>[symbol,state.practiceAccount.holdings[symbol].quantity])) as Record<MarketSymbol,bigint>;
    state.previousCloseOwned=realRights;
    for (const symbol of MARKET_SYMBOLS) if (state.issuers[symbol].active) { const issuer=state.issuers[symbol];const effects=newsEffects(state,issuer,previousTick);issuer.newsDemandSumBps+=effects.demand;issuer.newsCostSumBps+=effects.cost; }
    if (state.pendingP1ActivationTick===state.tick) {
      for (const symbol of MARKET_SYMBOLS) if (!state.issuers[symbol].active) {const issuer=state.issuers[symbol];issuer.active=true;issuer.createdTick=state.tick;issuer.lastEarningsTick=state.tick;issuer.priceHistory=[{tick:state.tick,priceMinor:issuer.priceMinor}];for (const suffix of ['price','earnings']) state.rng[`issuer:${symbol}:${suffix}`]=initialStreamState(state.seed,`issuer:${symbol}:${suffix}`);}
      state.pendingP1ActivationTick=null;
    }
    generateNews(state);
    for (const industry of industries) state.industries[industry]=clampDecimal(dec(state.industries[industry]).mul('0.85').plus(uniform(state,`industry:${industry}`,'-0.004','0.004')),'-0.010','0.010').toString();
    for (const symbol of MARKET_SYMBOLS) {
      const issuer=state.issuers[symbol];if (!issuer.active || issuer.createdTick===state.tick) continue;
      const p=parameters(symbol);
      const earningsDue=state.tick>issuer.createdTick && state.tick-issuer.lastEarningsTick===96;
      const earnings=earningsDue?settleIssuerEarnings(state,issuer):null;
      issuer.sentiment=clampDecimal(dec(issuer.sentiment).mul('0.80').plus(uniform(state,`issuer:${symbol}:price`,dec(p.sentimentInnovationAmplitude).negated().toString(),dec(p.sentimentInnovationAmplitude).toString())),'-0.025','0.025').toString();
      const effect=state.release==='P1'?newsEffects(state,issuer,state.tick).price:dec(0);
      const logReturn=clampDecimal(dec(issuer.fundamentalMinor).div(issuer.priceMinor.toString()).ln().tanh().mul('0.004').plus(state.industries[issuer.industry]).plus(issuer.sentiment).plus(effect),'-0.06','0.06');
      issuer.priceMinor=clampMoney(round(dec(issuer.priceMinor).mul(logReturn.exp())));
      if (earnings) {
        const beforeDividend=issuer.cashMinor;
        const d=state.release==='P1'?payDividend(state,issuer,earnings.operatingReserveMinor,realRights[symbol],practiceRights[symbol],seconds):0n;
        issuer.earnings.push({periodId:issuer.periodId,tick:state.tick,grossMinor:issuer.grossMinor,costMinor:issuer.operatingCostMinor,profitMinor:issuer.operatingProfitMinor,cashBeforeDividendMinor:beforeDividend,cashAfterDividendMinor:issuer.cashMinor,epsMinor:earnings.epsMinor,dividendPerShareMinor:d,totalDividendMinor:d*ISSUED_SHARES,fundamentalBeforeDividendMinor:earnings.fundamentalBeforeDividendMinor});
        issuer.publishedBandMinor=[issuer.fundamentalMinor*BigInt(p.publicFundamentalBandBps[0]!)/10000n,(issuer.fundamentalMinor*BigInt(p.publicFundamentalBandBps[1]!)+9999n)/10000n];
      }
      issuer.priceHistory.push({tick:state.tick,priceMinor:issuer.priceMinor});issuer.priceHistory=issuer.priceHistory.slice(-96);
      if (issuer.cashMinor<0n || issuer.priceMinor<PRICE_MINIMUM || issuer.fundamentalMinor<PRICE_MINIMUM || abs(issuer.epsRemainderMinor)>=ISSUED_SHARES) throw new Error('Issuer financial invariant violated');
    }
    state.snapshotRevision+=1;
    if (state.release==='P1') {fillLimitOrders(state,state.realAccount,seconds);fillLimitOrders(state,state.practiceAccount,seconds);}
    assertAccount(state.realAccount);assertAccount(state.practiceAccount);
  }
  renew(state.realAccount,companySeconds);
  return state;
}

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const unsigned = (value: unknown): value is bigint => typeof value === 'bigint' && value >= 0n;
const integer = (value: unknown, minimum = 0): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum;
const uniqueStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string') && new Set(value).size === value.length;
function boundedDecimal(value: unknown, low: string, high: string): value is string {
  if (typeof value !== 'string' || value.length > 80) return false;
  try { const n = dec(value); return n.isFinite() && n.gte(low) && n.lte(high); } catch { return false; }
}
function validLedgerEntry(value: unknown): value is MarketLedgerEntry {
  if (!object(value) || typeof value['id'] !== 'string' || !['BUY','SELL','DIVIDEND','DEPOSIT','WITHDRAWAL','BUDGET','CANCELLED','EXPIRED'].includes(String(value['kind'])) ||
    !integer(value['atSeconds']) || !integer(value['tick']) || !integer(value['revision']) || !integer(value['snapshotRevision']) || typeof value['ruleVersion'] !== 'string' ||
    !unsigned(value['cashBeforeMinor']) || !unsigned(value['cashAfterMinor']) || typeof value['amountMinor'] !== 'bigint') return false;
  for (const key of ['quantity','priceMinor','grossMinor','feeMinor','removedCostBasisMinor','perShareMinor']) if (key in value && !unsigned(value[key])) return false;
  if ('realizedProfitMinor' in value && typeof value['realizedProfitMinor'] !== 'bigint') return false;
  if ('earningsPeriodId' in value && !integer(value['earningsPeriodId'], 1)) return false;
  for (const key of ['requestId','orderId']) if (key in value && typeof value[key] !== 'string') return false;
  return !('symbol' in value) || (typeof value['symbol'] === 'string' && isSymbol(value['symbol']));
}
function validLimitOrder(value: unknown): value is LimitOrder {
  if (!object(value) || typeof value['id'] !== 'string' || !integer(value['creationSequence'],1) || typeof value['symbol'] !== 'string' || !isSymbol(value['symbol']) || !['BUY','SELL'].includes(String(value['side'])) ||
    !integer(value['createdTick']) || !integer(value['expiryTick']) || !['OPEN','PARTIAL','FILLED','CANCELLED','EXPIRED'].includes(String(value['status']))) return false;
  for (const key of ['originalQuantity','filledQuantity','remainingQuantity','limitPriceMinor','cumulativeGrossMinor','chargedFeeMinor','reservedCashMinor']) if (!unsigned(value[key])) return false;
  const order = value as unknown as LimitOrder;
  return order.originalQuantity >= 1n && order.originalQuantity <= ISSUED_SHARES && order.originalQuantity === order.filledQuantity + order.remainingQuantity &&
    order.limitPriceMinor >= PRICE_MINIMUM && order.limitPriceMinor <= PRICE_MAXIMUM && [16,48,96].includes(order.expiryTick-order.createdTick) &&
    order.chargedFeeMinor === tradeFeeMinor(order.cumulativeGrossMinor) && order.reservedCashMinor === buyReservation(order) &&
    (order.status !== 'OPEN' || order.filledQuantity === 0n) && (order.status !== 'PARTIAL' || (order.filledQuantity > 0n && order.remainingQuantity > 0n)) &&
    (order.status !== 'FILLED' || order.remainingQuantity === 0n);
}
function validAccount(value: unknown, practice: boolean, state: MarketState, checkpoint?: AccountCheckpoint): value is InvestmentAccount {
  if (!object(value) || value['practice'] !== practice || !object(value['holdings']) || !Array.isArray(value['orders']) || !value['orders'].every(validLimitOrder) ||
    !Array.isArray(value['ledger']) || !value['ledger'].every(validLedgerEntry) || !integer(value['cycleStartedAt']) || !integer(value['nextRenewalAt']) ||
    !integer(value['cycleIndex']) || !integer(value['sequence']) || typeof value['canRecontract'] !== 'boolean' || typeof value['hasBeenUsed'] !== 'boolean' || typeof value['realizedProfitMinor'] !== 'bigint') return false;
  for (const key of ['cashMinor','budgetMinor','totalDepositsMinor','totalWithdrawalsMinor','dividendsMinor']) if (!unsigned(value[key])) return false;
  if (Object.keys(value['holdings']).length !== MARKET_SYMBOLS.length) return false;
  for (const symbol of MARKET_SYMBOLS) {
    const holding = value['holdings'][symbol];
    if (!object(holding) || !unsigned(holding['quantity']) || !unsigned(holding['costMinor'])) return false;
  }
  const a = value as unknown as InvestmentAccount;
  if (a.orders.filter(order => ['OPEN','PARTIAL'].includes(order.status)).length > 8 || new Set(a.orders.map(order => order.id)).size !== a.orders.length ||
    new Set(a.ledger.map(entry => entry.id)).size !== a.ledger.length || a.orders.some(order => order.creationSequence > a.sequence || order.createdTick > state.tick ||
      (['OPEN','PARTIAL'].includes(order.status) && order.expiryTick <= state.tick) || (order.status === 'EXPIRED' && order.expiryTick > state.tick))) return false;
  if (practice && (a.budgetMinor !== 100000n || a.totalDepositsMinor !== 0n || a.totalWithdrawalsMinor !== 0n || a.nextRenewalAt !== 0 || a.cycleIndex !== 0)) return false;
  if (!practice && a.budgetMinor > 0n && (a.nextRenewalAt !== a.cycleStartedAt + 86400 || a.cycleStartedAt > state.tick * 900 + 899)) return false;
  let cash = checkpoint?.cashMinor ?? (practice ? 100000n : 0n); let deposits = checkpoint?.totalDepositsMinor ?? 0n; let withdrawals = checkpoint?.totalWithdrawalsMinor ?? 0n; let dividends = checkpoint?.dividendsMinor ?? 0n; let realized = checkpoint?.realizedProfitMinor ?? 0n;
  const reconstructed = checkpoint ? structuredClone(checkpoint.holdings) : Object.fromEntries(MARKET_SYMBOLS.map(symbol => [symbol, {quantity:0n,costMinor:0n}])) as Record<MarketSymbol,Holding>;
  const fills = new Map<string,{quantity:bigint,gross:bigint,fee:bigint}>(Object.entries(checkpoint?.orderFills ?? {}));
  if (checkpoint && a.sequence < checkpoint.sequence) return false;
  for (const entry of a.ledger) {
    if (entry.ruleVersion !== state.ruleVersion || entry.tick > state.tick || entry.snapshotRevision > state.snapshotRevision || entry.revision > state.revision || entry.cashBeforeMinor !== cash || entry.cashAfterMinor !== cash + entry.amountMinor) return false;
    if (entry.kind === 'BUY' || entry.kind === 'SELL') {
      if (!entry.symbol || !unsigned(entry.quantity) || entry.quantity < 1n || entry.quantity > ISSUED_SHARES || !unsigned(entry.priceMinor) || entry.priceMinor < PRICE_MINIMUM || entry.priceMinor > PRICE_MAXIMUM ||
        !unsigned(entry.grossMinor) || entry.grossMinor !== entry.quantity * entry.priceMinor || !unsigned(entry.feeMinor) || !unsigned(entry.removedCostBasisMinor) || typeof entry.realizedProfitMinor !== 'bigint') return false;
      let expectedFee = tradeFeeMinor(entry.grossMinor);
      if (entry.orderId) { const before = fills.get(entry.orderId) ?? {quantity:0n,gross:0n,fee:0n}; expectedFee=tradeFeeMinor(before.gross+entry.grossMinor)-before.fee;fills.set(entry.orderId,{quantity:before.quantity+entry.quantity,gross:before.gross+entry.grossMinor,fee:before.fee+entry.feeMinor}); }
      if (entry.feeMinor !== expectedFee) return false;
      const h = reconstructed[entry.symbol];
      if (entry.kind === 'BUY') {
        if (entry.amountMinor !== -entry.grossMinor-entry.feeMinor || entry.removedCostBasisMinor !== 0n || entry.realizedProfitMinor !== 0n) return false;
        h.quantity += entry.quantity;h.costMinor += entry.grossMinor+entry.feeMinor;
      } else {
        if (entry.quantity > h.quantity) return false;
        const removed = entry.quantity === h.quantity ? h.costMinor : h.costMinor*entry.quantity/h.quantity;
        if (entry.amountMinor !== entry.grossMinor-entry.feeMinor || entry.removedCostBasisMinor !== removed || entry.realizedProfitMinor !== entry.amountMinor-removed) return false;
        h.quantity -= entry.quantity;h.costMinor -= removed;realized+=entry.realizedProfitMinor;
      }
    } else if (entry.kind === 'DEPOSIT') { if (practice || entry.amountMinor <= 0n) return false;deposits+=entry.amountMinor; }
    else if (entry.kind === 'WITHDRAWAL') { if (practice || entry.amountMinor >= 0n) return false;withdrawals-=entry.amountMinor; }
    else if (entry.kind === 'DIVIDEND') {
      if (!entry.symbol || !unsigned(entry.quantity) || entry.quantity !== reconstructed[entry.symbol].quantity || entry.quantity > ISSUED_SHARES || !unsigned(entry.perShareMinor) || !integer(entry.earningsPeriodId,1) || entry.amountMinor !== entry.quantity*entry.perShareMinor) return false;
      const issuerResult=state.issuers[entry.symbol].earnings.find(earnings=>earnings.periodId===entry.earningsPeriodId);
      if (!issuerResult || issuerResult.tick!==entry.tick || issuerResult.dividendPerShareMinor!==entry.perShareMinor) return false;
      dividends+=entry.amountMinor;
    } else if (entry.amountMinor !== 0n) return false;
    cash=entry.cashAfterMinor;
  }
  if (cash!==a.cashMinor || deposits!==a.totalDepositsMinor || withdrawals!==a.totalWithdrawalsMinor || dividends!==a.dividendsMinor || realized!==a.realizedProfitMinor) return false;
  for (const order of a.orders) { const filled=fills.get(order.id)??{quantity:0n,gross:0n,fee:0n};if(order.filledQuantity!==filled.quantity || order.cumulativeGrossMinor!==filled.gross || order.chargedFeeMinor!==filled.fee) return false; }
  if ([...fills.keys()].some(id=>!a.orders.some(order=>order.id===id))) return false;
  for (const symbol of MARKET_SYMBOLS) if (a.holdings[symbol].quantity!==reconstructed[symbol].quantity || a.holdings[symbol].costMinor!==reconstructed[symbol].costMinor) return false;
  if (!practice && (acquisitionCostMinor(a)+reservedCashMinor(a)>a.budgetMinor || MARKET_SYMBOLS.some(symbol=>a.holdings[symbol].costMinor+issuerReservedCostMinor(a,symbol)>a.budgetMinor*4000n/10000n))) return false;
  try { assertAccount(a);return true; } catch { return false; }
}
/** Reject malformed or contradictory local backups; this is not an anti-cheat service. */
export function validateMarketState(value: unknown, checkpoint?: HistoryCheckpoint['market']): value is MarketState {
  try {
    if (!object(value) || value['schemaVersion']!==1 || value['ruleVersion']!=='market-v1-decimal34-xorshift32' || typeof value['seed']!=='string' || !/^[0-9a-f]{32}$/.test(value['seed']) ||
      !['P0','P1'].includes(String(value['release'])) || !integer(value['tick']) || !integer(value['snapshotRevision']) || value['snapshotRevision']!==value['tick'] || !integer(value['revision']) || value['revision']<value['snapshotRevision'] ||
      !(value['p1StartedTick']===null||(integer(value['p1StartedTick'])&&value['p1StartedTick']<=value['tick'])) || (value['release']==='P0')!==(value['p1StartedTick']===null) ||
      !(value['pendingP1ActivationTick']===null || (integer(value['pendingP1ActivationTick'],1) && value['pendingP1ActivationTick']%96===0 && value['pendingP1ActivationTick']>value['tick'])) ||
      !object(value['industries']) || !industries.every(industry=>boundedDecimal((value['industries'] as Record<string,unknown>)[industry],'-0.010','0.010')) ||
      !object(value['rng']) || !Object.values(value['rng']).every(rng=>integer(rng,1)&&rng<=0xffffffff) || !object(value['issuers']) || Object.keys(value['issuers']).length!==6 ||
      !object(value['previousCloseOwned']) || Object.keys(value['previousCloseOwned']).length!==6 || !uniqueStrings(value['dividendKeys']) || !unsigned(value['npcDividendCashMinor']) ||
      !object(value['introductionDispositions']) || Object.entries(value['introductionDispositions']).some(([symbol,disposition])=>!isSymbol(symbol)||!['READ','SKIPPED'].includes(String(disposition))) ||
      !object(value['receipts']) || Object.entries(value['receipts']).some(([id,receipt])=>!id.trim()||!object(receipt)||typeof receipt['signature']!=='string'||!object(receipt['result'])||typeof receipt['result']['ok']!=='boolean'||typeof receipt['result']['code']!=='string'||typeof receipt['result']['message']!=='string') ||
      !Array.isArray(value['news']) || value['news'].length>2) return false;
    const state=value as unknown as MarketState;
    const expectedRngKeys=[...industries.map(industry=>`industry:${industry}`),'news:decision','news:template','news:target','ipo:demand',...MARKET_SYMBOLS.flatMap(symbol=>state.issuers[symbol]?.active?[`issuer:${symbol}:price`,`issuer:${symbol}:earnings`]:[])];
    if(Object.keys(state.rng).length!==expectedRngKeys.length||!expectedRngKeys.every(key=>Object.hasOwn(state.rng,key)))return false;
    let totalDividends=0n;
    for(const symbol of MARKET_SYMBOLS) {
      const raw=(value['issuers'] as Record<string,unknown>)[symbol];const p=parameters(symbol);
      if(!object(raw)||raw['symbol']!==symbol||raw['name']!==p.name||raw['industry']!==p.industry||typeof raw['active']!=='boolean'||!integer(raw['createdTick'])||!integer(raw['lastEarningsTick'])||!integer(raw['periodId'])||
        !boundedDecimal(raw['sentiment'],'-0.025','0.025')||!boundedDecimal(raw['demandState'],'-0.15','0.15')||!boundedDecimal(raw['previousDemandEffect'],'-1','1')||typeof raw['epsRemainderMinor']!=='bigint'||abs(raw['epsRemainderMinor'])>=ISSUED_SHARES||
        !integer(raw['newsDemandSumBps'],-10000000)||!integer(raw['newsCostSumBps'],-10000000)||typeof raw['operatingProfitMinor']!=='bigint'||!Array.isArray(raw['earnings'])||!Array.isArray(raw['priceHistory'])||!Array.isArray(raw['publishedBandMinor'])||raw['publishedBandMinor'].length!==2) return false;
      for(const key of ['priceMinor','fundamentalMinor','cashMinor','debtMinor','grossMinor','operatingCostMinor']) if(!unsigned(raw[key]))return false;
      const issuer=state.issuers[symbol];
      if(issuer.priceMinor<PRICE_MINIMUM||issuer.priceMinor>PRICE_MAXIMUM||issuer.fundamentalMinor<PRICE_MINIMUM||issuer.fundamentalMinor>PRICE_MAXIMUM||issuer.debtMinor!==BigInt(p.initialDebtPer1000SharesMinor)*1000000000n||
        issuer.operatingProfitMinor!==issuer.grossMinor-issuer.operatingCostMinor||issuer.createdTick>state.tick||issuer.createdTick%96!==0||issuer.lastEarningsTick!==issuer.createdTick+issuer.periodId*96||issuer.lastEarningsTick>state.tick||
        !unsigned(state.previousCloseOwned[symbol])||state.previousCloseOwned[symbol]>ISSUED_SHARES||issuer.priceHistory.length<1||issuer.priceHistory.length>96||
        issuer.priceHistory.some((history,index)=>!object(history)||!integer(history.tick)||!unsigned(history.priceMinor)||history.priceMinor<PRICE_MINIMUM||history.priceMinor>PRICE_MAXIMUM||(index>0&&history.tick!==issuer.priceHistory[index-1]!.tick+1))||
        issuer.priceHistory.at(-1)?.priceMinor!==issuer.priceMinor||issuer.earnings.length+(checkpoint?.issuers[symbol].periodCount ?? 0)!==issuer.periodId||!issuer.publishedBandMinor.every(unsigned)) return false;
      if(issuer.active) { if(issuer.priceHistory.at(-1)?.tick!==state.tick || !['price','earnings'].every(suffix=>Object.hasOwn(state.rng,`issuer:${symbol}:${suffix}`)))return false; }
      else if(p.introducedIn==='P0'||issuer.createdTick!==0||issuer.periodId!==0||issuer.priceMinor!==BigInt(p.initialPriceMinor)||issuer.cashMinor!==BigInt(p.initialCashPer1000SharesMinor)*1000000000n)return false;
      if(issuer.publishedBandMinor[0]!==issuer.fundamentalMinor*BigInt(p.publicFundamentalBandBps[0]!)/10000n||issuer.publishedBandMinor[1]!==(issuer.fundamentalMinor*BigInt(p.publicFundamentalBandBps[1]!)+9999n)/10000n)return false;
      const prefix = checkpoint?.issuers[symbol];
      const initialCash=BigInt(p.initialCashPer1000SharesMinor)*1000000000n;
      if(prefix && (prefix.cashMinor!==initialCash+prefix.profitSumMinor-prefix.totalDividendMinor || prefix.remainderMinor!==prefix.profitSumMinor-prefix.epsSumMinor*ISSUED_SHARES))return false;
      let issuerCash=prefix?.cashMinor ?? initialCash;let profitSum=prefix?.profitSumMinor ?? 0n;let epsSum=prefix?.epsSumMinor ?? 0n;let priorRemainder=prefix?.remainderMinor ?? 0n;
      totalDividends+=prefix?.totalDividendMinor ?? 0n;
      for(const [index,e] of issuer.earnings.entries()) {
        const period=index+1+(prefix?.periodCount ?? 0);
        if(!object(e)||e.periodId!==period||e.tick!==issuer.createdTick+period*96||typeof e.profitMinor!=='bigint'||typeof e.epsMinor!=='bigint')return false;
        for(const key of ['grossMinor','costMinor','cashBeforeDividendMinor','cashAfterDividendMinor','dividendPerShareMinor','totalDividendMinor','fundamentalBeforeDividendMinor'])if(!unsigned(e[key as keyof IssuerEarnings]))return false;
        if(e.profitMinor!==e.grossMinor-e.costMinor||e.cashBeforeDividendMinor!==issuerCash+e.profitMinor||e.cashAfterDividendMinor!==e.cashBeforeDividendMinor-e.totalDividendMinor||e.totalDividendMinor!==e.dividendPerShareMinor*ISSUED_SHARES||
          (state.release==='P0'&&e.totalDividendMinor!==0n))return false;
        if(e.epsMinor!==(e.profitMinor+priorRemainder)/ISSUED_SHARES)return false;
        priorRemainder=e.profitMinor+priorRemainder-e.epsMinor*ISSUED_SHARES;
        issuerCash=e.cashAfterDividendMinor;profitSum+=e.profitMinor;epsSum+=e.epsMinor;totalDividends+=e.totalDividendMinor;
      }
      if(issuerCash!==issuer.cashMinor||profitSum-epsSum*ISSUED_SHARES!==issuer.epsRemainderMinor)return false;
      const last=issuer.earnings.at(-1);if(last&&(last.grossMinor!==issuer.grossMinor||last.costMinor!==issuer.operatingCostMinor))return false;
    }
    for(const raw of state.news) {
      if(!object(raw)||typeof raw.templateId!=='string')return false;
      const p=MARKET.news.find(news=>news.id===raw.templateId);
      if(!p||raw.id!==`${p.id}:${raw.startTick}`||raw.name!==p.name||!integer(raw.startTick,1)||raw.startTick%8!==0||raw.startTick>state.tick||raw.expiryTick!==raw.startTick+p.durationTicks||raw.expiryTick<=state.tick||raw.priceEffect!==dec(p.priceEffect).toString()||
        raw.demandDeltaBps!==('demandDeltaBps' in p?p.demandDeltaBps??0:0)||raw.costDeltaBps!==('operatingCostDeltaBps' in p?p.operatingCostDeltaBps??0:0))return false;
      if(p.id==='N04' ? (!raw.symbol||!isSymbol(raw.symbol)||state.issuers[raw.symbol].industry!=='software'||raw.industry!==undefined) : raw.industry!==('industries' in p?p.industries?.[0]:undefined)||raw.symbol!==undefined)return false;
    }
    const practiceReset = Object.values(state.receipts).some(receipt => receipt.result.ok && receipt.result.code === 'PRACTICE_RESET');
    if(new Set(state.news.map(news=>news.templateId)).size!==state.news.length||!validAccount(value['realAccount'],false,state,checkpoint?.real)||!validAccount(value['practiceAccount'],true,state,practiceReset ? undefined : checkpoint?.practice))return false;
    const expectedKeys=MARKET_SYMBOLS.flatMap(symbol=>state.issuers[symbol].earnings.filter(e=>state.p1StartedTick!==null&&e.tick>state.p1StartedTick).map(e=>`${symbol}:${e.periodId}`));
    if(expectedKeys.length!==state.dividendKeys.length||!expectedKeys.every(key=>state.dividendKeys.includes(key))||totalDividends-state.realAccount.dividendsMinor!==state.npcDividendCashMinor)return false;
    return state.release==='P0' ? MARKET_SYMBOLS.every(symbol=>state.issuers[symbol].active===(parameters(symbol).introducedIn==='P0'))&&state.dividendKeys.length===0&&state.pendingP1ActivationTick===null : MARKET_SYMBOLS.every(symbol=>state.issuers[symbol].active||state.pendingP1ActivationTick!==null);
  } catch { return false; }
}
