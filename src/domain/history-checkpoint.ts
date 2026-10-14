import { getActiveSynergyIds } from './company';
import type { GameState } from './game';
import { MARKET_SYMBOLS, ISSUED_SHARES, sha256Ascii, tradeFeeMinor, type Holding, type InvestmentAccount, type MarketSymbol } from './market';

export interface AccountCheckpoint {
  sequence: number; cashMinor: bigint; totalDepositsMinor: bigint; totalWithdrawalsMinor: bigint;
  realizedProfitMinor: bigint; dividendsMinor: bigint; holdings: Record<MarketSymbol, Holding>;
  orderFills: Record<string, { quantity: bigint; gross: bigint; fee: bigint }>;
  boughtSymbols: MarketSymbol[]; buyCount: number; sellCount: number; buySellPairs: number;
  dividendCount: number; nonTradeSequenceCount: number; unpairedSellCount: number; maximumHoldingCount: number;
}
export interface IssuerCheckpoint {
  periodCount: number; cashMinor: bigint; profitSumMinor: bigint; epsSumMinor: bigint;
  remainderMinor: bigint; totalDividendMinor: bigint;
}
export interface MetaCheckpoint {
  periodCount: number; grossMinor: bigint; costMinor: bigint; profitMinor: bigint; consecutiveProfitable: number; everTwoProfitable: boolean;
  branchCount: number; settledBranchCount: number; branchLifetimeProfitMinor: bigint; branchPaidKnowledge: bigint;
  branchTransferredMinor: bigint; branchLastEndedAt: number; branchFirstStartedAt: number | null; branchRepresentativeReady: boolean;
  disclosureCount: number; disclosureLastPeriodId: number; founderDividendMinor: bigint; npcDividendMinor: bigint; totalDividendMinor: bigint;
}
export interface ChoiceCheckpoint {
  placed: number; stage2Placed: number; synergy: number; portfolioProducts: number; reservation: boolean; decorations: number;
}
export interface HistoryCheckpoint {
  schemaVersion: 1; lineageId: string; sealedAtSeconds: number; marketTick: number; epoch: number;
  market: { real: AccountCheckpoint; practice: AccountCheckpoint; issuers: Record<MarketSymbol, IssuerCheckpoint> };
  meta: MetaCheckpoint; choices: ChoiceCheckpoint; claimedPlanThroughId: number; archivedPlanClaimCounts: Record<string, number>; archivedReadReportIds: string[]; digest: string;
}
export interface HistoryArchive {
  schemaVersion: 1; lineageId: string; epoch: number; sealedAtSeconds: number;
  previousArchiveHash: string | null; previousCheckpoint: HistoryCheckpoint | null;
  nextCheckpoint: HistoryCheckpoint; removed: {
    commandReceipts: GameState['commandReceipts']; companyReceipts: GameState['company']['commandReceipts'];
    companyLedger: GameState['company']['ledger']; branchCompanyLedger: GameState['company']['ledger'];
    branchCompanyReceipts: GameState['company']['commandReceipts']; marketReceipts: GameState['market']['receipts']; metaReceipts: GameState['meta']['receipts'];
    realLedger: InvestmentAccount['ledger']; practiceLedger: InvestmentAccount['ledger'];
    closedRealOrders: InvestmentAccount['orders']; closedPracticeOrders: InvestmentAccount['orders'];
    issuerEarnings: Record<MarketSymbol, GameState['market']['issuers']['LIFE']['earnings']>;
    companyPeriods: GameState['meta']['companyPeriods']; branchHistory: GameState['meta']['branchHistory'];
    disclosures: GameState['meta']['ipo']['disclosures']; claimIds: string[];
  };
}
/** ASCII, stable key order, exact integers. Used for the summary and archive SHA chain. */
export function historyCanonicalText(value: unknown): string {
  function normalize(node: unknown): unknown {
    if (typeof node === 'bigint') return { integer: node.toString() };
    if (Array.isArray(node)) return node.map(normalize);
    if (node !== null && typeof node === 'object') return Object.fromEntries(Object.entries(node).sort(([a], [b]) => a.localeCompare(b, 'en')).map(([key, item]) => [key, normalize(item)]));
    return node;
  }
  return JSON.stringify(normalize(value)).replace(/[\u007f-\uffff]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
}
export function historyArchiveHash(archive: HistoryArchive): string { return sha256Ascii(historyCanonicalText(archive)); }
export function checkpointDigest(checkpoint: Omit<HistoryCheckpoint, 'digest'>): string { return sha256Ascii(historyCanonicalText(checkpoint)); }
export function verifyCheckpointDigest(value: HistoryCheckpoint): boolean {
  const { digest, ...summary } = value; return /^[0-9a-f]{64}$/.test(digest) && checkpointDigest(summary) === digest;
}
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const count = (value: unknown, maximum = Number.MAX_SAFE_INTEGER): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maximum;
const unsigned = (value: unknown): value is bigint => typeof value === 'bigint' && value >= 0n;
const signed = (value: unknown): value is bigint => typeof value === 'bigint';
const keys = (value: Record<string, unknown>, names: string[]): boolean => Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));
/** Validate summaries before using any of their balances as reconstruction anchors. */
export function validateHistoryCheckpoint(value: unknown, lineageId: string, seconds: number, epoch: number): value is HistoryCheckpoint {
  try {
    if (!object(value) || !keys(value, ['schemaVersion','lineageId','sealedAtSeconds','marketTick','epoch','market','meta','choices','claimedPlanThroughId','archivedPlanClaimCounts','archivedReadReportIds','digest']) || value['schemaVersion'] !== 1 || value['lineageId'] !== lineageId || value['epoch'] !== epoch || !count(value['sealedAtSeconds'], seconds) || value['marketTick'] !== Math.floor(value['sealedAtSeconds'] / 900) || !count(value['claimedPlanThroughId']) || !object(value['archivedPlanClaimCounts']) || !keys(value['archivedPlanClaimCounts'], ['OV-001','OV-002','OV-003','OV-004','OV-005','OV-006']) || !Object.values(value['archivedPlanClaimCounts']).every(n => count(n, value['claimedPlanThroughId'] as number)) || !Array.isArray(value['archivedReadReportIds']) || value['archivedReadReportIds'].length > 100 || !value['archivedReadReportIds'].every(id => typeof id === 'string' && id.length <= 500) || new Set(value['archivedReadReportIds']).size !== value['archivedReadReportIds'].length || typeof value['digest'] !== 'string' || !object(value['market']) || !keys(value['market'], ['real','practice','issuers']) || !object(value['market']['issuers']) || !keys(value['market']['issuers'], [...MARKET_SYMBOLS])) return false;
    for (const name of ['real','practice']) {
      const raw = value['market'][name];
      if (!object(raw) || !keys(raw, ['sequence','cashMinor','totalDepositsMinor','totalWithdrawalsMinor','realizedProfitMinor','dividendsMinor','holdings','orderFills','boughtSymbols','buyCount','sellCount','buySellPairs','dividendCount','nonTradeSequenceCount','unpairedSellCount','maximumHoldingCount']) || !count(raw['sequence']) || !signed(raw['realizedProfitMinor']) || !object(raw['holdings']) || !keys(raw['holdings'], [...MARKET_SYMBOLS]) || !object(raw['orderFills']) || Object.keys(raw['orderFills']).length > 8 || !Array.isArray(raw['boughtSymbols']) || raw['boughtSymbols'].length > 6 || new Set(raw['boughtSymbols']).size !== raw['boughtSymbols'].length || !raw['boughtSymbols'].every(symbol => MARKET_SYMBOLS.includes(symbol))) return false;
      for (const key of ['cashMinor','totalDepositsMinor','totalWithdrawalsMinor','dividendsMinor']) if (!unsigned(raw[key])) return false;
      for (const key of ['buyCount','sellCount','buySellPairs','dividendCount','nonTradeSequenceCount','unpairedSellCount']) if (!count(raw[key], raw['sequence'])) return false;
      if (!count(raw['maximumHoldingCount'], raw['boughtSymbols'].length) || Number(raw['buySellPairs']) + Number(raw['unpairedSellCount']) !== raw['sellCount'] || Number(raw['buyCount']) + Number(raw['sellCount']) + Number(raw['dividendCount']) + Number(raw['nonTradeSequenceCount']) !== raw['sequence'] || Number(raw['buyCount']) < raw['boughtSymbols'].length || raw['buyCount'] === 0 && raw['boughtSymbols'].length !== 0) return false;
      let cost = 0n;
      for (const symbol of MARKET_SYMBOLS) { const holding = raw['holdings'][symbol]; if (!object(holding) || !keys(holding, ['quantity','costMinor']) || !unsigned(holding['quantity']) || holding['quantity'] > ISSUED_SHARES || !unsigned(holding['costMinor']) || (holding['quantity'] === 0n && holding['costMinor'] !== 0n)) return false; cost += holding['costMinor']; }
      if (raw['cashMinor'] !== (name === 'practice' ? 100000n : raw['totalDepositsMinor'] as bigint - (raw['totalWithdrawalsMinor'] as bigint)) + (raw['realizedProfitMinor'] as bigint) + (raw['dividendsMinor'] as bigint) - cost) return false;
      if (name === 'practice' && (raw['totalDepositsMinor'] !== 0n || raw['totalWithdrawalsMinor'] !== 0n)) return false;
      for (const [id, fill] of Object.entries(raw['orderFills'])) if (!id.startsWith(`${name}:order:`) || !object(fill) || !keys(fill, ['quantity','gross','fee']) || !unsigned(fill['quantity']) || !unsigned(fill['gross']) || !unsigned(fill['fee']) || fill['fee'] !== tradeFeeMinor(fill['gross'])) return false;
    }
    for (const symbol of MARKET_SYMBOLS) {
      const raw = value['market']['issuers'][symbol];
      if (!object(raw) || !keys(raw, ['periodCount','cashMinor','profitSumMinor','epsSumMinor','remainderMinor','totalDividendMinor']) || !count(raw['periodCount'], Math.floor(value['sealedAtSeconds'] / 86400)) || !unsigned(raw['cashMinor']) || !unsigned(raw['totalDividendMinor']) || !['profitSumMinor','epsSumMinor','remainderMinor'].every(key => signed(raw[key])) || raw['remainderMinor'] !== (raw['profitSumMinor'] as bigint) - (raw['epsSumMinor'] as bigint) * ISSUED_SHARES || (raw['remainderMinor'] as bigint) <= -ISSUED_SHARES || (raw['remainderMinor'] as bigint) >= ISSUED_SHARES) return false;
    }
    const meta = value['meta'];
    if (!object(meta) || !keys(meta, ['periodCount','grossMinor','costMinor','profitMinor','consecutiveProfitable','everTwoProfitable','branchCount','settledBranchCount','branchLifetimeProfitMinor','branchPaidKnowledge','branchTransferredMinor','branchLastEndedAt','branchFirstStartedAt','branchRepresentativeReady','disclosureCount','disclosureLastPeriodId','founderDividendMinor','npcDividendMinor','totalDividendMinor']) || typeof meta['everTwoProfitable'] !== 'boolean') return false;
    for (const key of ['periodCount','consecutiveProfitable','branchCount','settledBranchCount','disclosureCount','disclosureLastPeriodId']) if (!count(meta[key])) return false;
    for (const key of ['grossMinor','costMinor','profitMinor','branchLifetimeProfitMinor','branchPaidKnowledge','branchTransferredMinor','founderDividendMinor','npcDividendMinor','totalDividendMinor']) if (!unsigned(meta[key])) return false;
    if (!count(meta['branchLastEndedAt'], value['sealedAtSeconds']) || !(meta['branchFirstStartedAt'] === null || count(meta['branchFirstStartedAt'], Number(meta['branchLastEndedAt']))) || typeof meta['branchRepresentativeReady'] !== 'boolean' || Number(meta['settledBranchCount']) > Number(meta['branchCount']) || Number(meta['consecutiveProfitable']) > Number(meta['periodCount']) || Number(meta['consecutiveProfitable']) >= 2 && meta['everTwoProfitable'] !== true || Number(meta['settledBranchCount']) > 0 && meta['branchRepresentativeReady'] !== true || meta['branchCount'] === 0 && (meta['branchFirstStartedAt'] !== null || meta['branchLastEndedAt'] !== 0 || meta['branchRepresentativeReady'] !== false) || Number(meta['periodCount']) > Math.floor(value['sealedAtSeconds'] / 86400) || meta['profitMinor'] !== (meta['grossMinor'] as bigint) - (meta['costMinor'] as bigint) || meta['totalDividendMinor'] !== (meta['founderDividendMinor'] as bigint) + (meta['npcDividendMinor'] as bigint)) return false;
    const choices = value['choices'];
    if (!object(choices) || !keys(choices, ['placed','stage2Placed','synergy','portfolioProducts','reservation','decorations']) || !count(choices['placed'], 12) || !count(choices['stage2Placed'], 3) || !count(choices['synergy'], 6) || !count(choices['portfolioProducts'], 3) || typeof choices['reservation'] !== 'boolean' || !count(choices['decorations'], 6)) return false;
    return verifyCheckpointDigest(value as unknown as HistoryCheckpoint);
  } catch { return false; }
}
/** Archives are an inspection artifact, never an executable save or a source of new rights. */
export function verifyHistoryArchive(value: unknown, expectedPreviousHash?: string | null, expectedHash?: string): value is HistoryArchive {
  try {
    if (!object(value) || !keys(value, ['schemaVersion','lineageId','epoch','sealedAtSeconds','previousArchiveHash','previousCheckpoint','nextCheckpoint','removed']) || value['schemaVersion'] !== 1 || typeof value['lineageId'] !== 'string' || !count(value['epoch']) || value['epoch'] < 1 || !count(value['sealedAtSeconds']) || !(value['previousArchiveHash'] === null || typeof value['previousArchiveHash'] === 'string' && /^[0-9a-f]{64}$/.test(value['previousArchiveHash'])) || (expectedPreviousHash !== undefined && value['previousArchiveHash'] !== expectedPreviousHash) || !validateHistoryCheckpoint(value['nextCheckpoint'], value['lineageId'], value['sealedAtSeconds'], value['epoch'])) return false;
    if (value['nextCheckpoint'].sealedAtSeconds !== value['sealedAtSeconds'] || (value['epoch'] === 1 ? value['previousCheckpoint'] !== null || value['previousArchiveHash'] !== null : value['previousArchiveHash'] === null || !validateHistoryCheckpoint(value['previousCheckpoint'], value['lineageId'], value['sealedAtSeconds'], value['epoch'] - 1))) return false;
    const raw = value['removed'];
    if (!object(raw) || !keys(raw, ['commandReceipts','companyReceipts','companyLedger','branchCompanyLedger','branchCompanyReceipts','marketReceipts','metaReceipts','realLedger','practiceLedger','closedRealOrders','closedPracticeOrders','issuerEarnings','companyPeriods','branchHistory','disclosures','claimIds'])) return false;
    for (const name of ['companyLedger','branchCompanyLedger']) { if (!Array.isArray(raw[name]) || raw[name].length > 2000) return false; for (const row of raw[name]) if (!object(row) || typeof row['id'] !== 'string' || typeof row['reason'] !== 'string' || !count(row['atSeconds'], value['sealedAtSeconds']) || !signed(row['amountMinor'])) return false; }
    for (const name of ['commandReceipts','marketReceipts','metaReceipts','companyReceipts','branchCompanyReceipts']) {
      const receipts = raw[name]; if (!object(receipts) || Object.keys(receipts).length > 10000) return false;
      for (const [id, receipt] of Object.entries(receipts)) {
        if (!id || !object(receipt) || typeof receipt['signature'] !== 'string') return false;
        const result = name.endsWith('CompanyReceipts') || name === 'companyReceipts' ? receipt : receipt['result'];
        if (!object(result) || typeof result['ok'] !== 'boolean' || typeof result['code'] !== 'string' || typeof result['message'] !== 'string') return false;
      }
    }
    for (const name of ['realLedger','practiceLedger']) {
      if (!Array.isArray(raw[name]) || raw[name].length > 10000) return false;
      let previousAfter: bigint | undefined;
      for (const entry of raw[name]) {
        if (!object(entry) || typeof entry['id'] !== 'string' || !['BUY','SELL','DIVIDEND','DEPOSIT','WITHDRAWAL','BUDGET','CANCELLED','EXPIRED'].includes(String(entry['kind'])) || !count(entry['atSeconds'], value['sealedAtSeconds']) || !count(entry['tick'], Math.floor(value['sealedAtSeconds'] / 900)) || entry['tick'] !== Math.floor(entry['atSeconds'] / 900) || !unsigned(entry['cashBeforeMinor']) || !unsigned(entry['cashAfterMinor']) || !signed(entry['amountMinor']) || entry['cashAfterMinor'] !== entry['cashBeforeMinor'] + entry['amountMinor'] || previousAfter !== undefined && entry['cashBeforeMinor'] !== previousAfter) return false;
        previousAfter = entry['cashAfterMinor'];
        if (entry['kind'] === 'BUY' || entry['kind'] === 'SELL') { if (!unsigned(entry['quantity']) || !unsigned(entry['priceMinor']) || !unsigned(entry['grossMinor']) || entry['grossMinor'] !== entry['quantity'] * entry['priceMinor'] || !unsigned(entry['feeMinor']) || !unsigned(entry['removedCostBasisMinor']) || !signed(entry['realizedProfitMinor'])) return false; }
        if (entry['kind'] === 'DIVIDEND' && (!unsigned(entry['quantity']) || !unsigned(entry['perShareMinor']) || entry['amountMinor'] !== entry['quantity'] * entry['perShareMinor'])) return false;
      }
      const next = value['nextCheckpoint'].market[name === 'realLedger' ? 'real' : 'practice'];
      if (previousAfter !== undefined && next.cashMinor !== previousAfter) return false;
      const priorCheckpoint=value['previousCheckpoint'] as HistoryCheckpoint|null;
      const reset=name==='practiceLedger'&&Object.values(raw['marketReceipts'] as Record<string,{result:{code:string;ok:boolean}}>).some(receipt=>receipt.result.ok&&receipt.result.code==='PRACTICE_RESET');
      const prior=reset?undefined:priorCheckpoint?.market[name==='realLedger'?'real':'practice'];
      const held=prior?structuredClone(prior.holdings):Object.fromEntries(MARKET_SYMBOLS.map(symbol=>[symbol,{quantity:0n,costMinor:0n}])) as Record<MarketSymbol,Holding>;
      const bought=new Set(prior?.boughtSymbols??[]);let buys=prior?.buyCount??0;let sells=prior?.sellCount??0;let pairs=prior?.buySellPairs??0;let dividendCount=prior?.dividendCount??0;
      let maximum=prior?.maximumHoldingCount??0;let deposits=prior?.totalDepositsMinor??0n;let withdrawals=prior?.totalWithdrawalsMinor??0n;let dividends=prior?.dividendsMinor??0n;let realized=prior?.realizedProfitMinor??0n;
      let cash=prior?.cashMinor??(name==='practiceLedger'?100000n:0n);
      for(const rawEntry of raw[name]){
        const entry=rawEntry as GameState['market']['realAccount']['ledger'][number];if(entry.cashBeforeMinor!==cash)return false;cash=entry.cashAfterMinor;
        if(entry.kind==='BUY'||entry.kind==='SELL'){
          if(!entry.symbol||!MARKET_SYMBOLS.includes(entry.symbol)||!entry.quantity||entry.priceMinor!<10n||entry.priceMinor!>1_000_000n)return false;
          const holding=held[entry.symbol];
          if(entry.kind==='BUY'){buys++;bought.add(entry.symbol);if(entry.amountMinor!==-entry.grossMinor!-entry.feeMinor!||entry.removedCostBasisMinor!==0n||entry.realizedProfitMinor!==0n)return false;holding.quantity+=entry.quantity;holding.costMinor+=entry.grossMinor!+entry.feeMinor!;}
          else{sells++;if(bought.has(entry.symbol))pairs++;if(entry.quantity>holding.quantity)return false;const cost=entry.quantity===holding.quantity?holding.costMinor:holding.costMinor*entry.quantity/holding.quantity;if(entry.removedCostBasisMinor!==cost||entry.realizedProfitMinor!==entry.amountMinor-cost||entry.amountMinor!==entry.grossMinor!-entry.feeMinor!)return false;holding.quantity-=entry.quantity;holding.costMinor-=cost;realized+=entry.realizedProfitMinor!;}
        }else if(entry.kind==='DEPOSIT'){if(name==='practiceLedger'||entry.amountMinor<=0n)return false;deposits+=entry.amountMinor;}
        else if(entry.kind==='WITHDRAWAL'){if(name==='practiceLedger'||entry.amountMinor>=0n)return false;withdrawals-=entry.amountMinor;}
        else if(entry.kind==='DIVIDEND'){if(!entry.symbol||entry.quantity!==held[entry.symbol].quantity||entry.amountMinor<=0n)return false;dividends+=entry.amountMinor;dividendCount++;}
        else if(entry.amountMinor!==0n)return false;
        maximum=Math.max(maximum,Object.values(held).filter(holding=>holding.quantity>0n).length);
      }
      if(next.cashMinor!==cash||next.totalDepositsMinor!==deposits||next.totalWithdrawalsMinor!==withdrawals||next.dividendsMinor!==dividends||next.realizedProfitMinor!==realized||next.buyCount!==buys||next.sellCount!==sells||next.buySellPairs!==pairs||next.dividendCount!==dividendCount||next.maximumHoldingCount!==maximum||next.boughtSymbols.length!==bought.size||next.boughtSymbols.some(symbol=>!bought.has(symbol))||MARKET_SYMBOLS.some(symbol=>next.holdings[symbol].quantity!==held[symbol].quantity||next.holdings[symbol].costMinor!==held[symbol].costMinor))return false;
    }
    for (const name of ['closedRealOrders','closedPracticeOrders']) {
      if (!Array.isArray(raw[name]) || raw[name].length > 10000) return false;
      for (const order of raw[name]) if (!object(order) || typeof order['id'] !== 'string' || !['FILLED','CANCELLED','EXPIRED'].includes(String(order['status'])) || !unsigned(order['originalQuantity']) || !unsigned(order['filledQuantity']) || !unsigned(order['remainingQuantity']) || order['originalQuantity'] !== order['filledQuantity'] + order['remainingQuantity'] || !unsigned(order['cumulativeGrossMinor']) || order['chargedFeeMinor'] !== tradeFeeMinor(order['cumulativeGrossMinor'])) return false;
    }
    if (!object(raw['issuerEarnings']) || !keys(raw['issuerEarnings'], [...MARKET_SYMBOLS])) return false;
    const previous = value['previousCheckpoint'] as HistoryCheckpoint | null; const next = value['nextCheckpoint'];
    for (const symbol of MARKET_SYMBOLS) {
      const rows = raw['issuerEarnings'][symbol]; if (!Array.isArray(rows) || rows.length > 10000) return false;
      let profit = previous?.market.issuers[symbol].profitSumMinor ?? 0n; let eps = previous?.market.issuers[symbol].epsSumMinor ?? 0n; let dividend = previous?.market.issuers[symbol].totalDividendMinor ?? 0n;
      for (const [index, row] of rows.entries()) { if (!object(row) || row['periodId'] !== (previous?.market.issuers[symbol].periodCount ?? 0) + index + 1 || !unsigned(row['grossMinor']) || !unsigned(row['costMinor']) || !signed(row['profitMinor']) || row['profitMinor'] !== row['grossMinor'] - row['costMinor'] || !signed(row['epsMinor']) || !unsigned(row['totalDividendMinor']) || !unsigned(row['dividendPerShareMinor']) || row['totalDividendMinor'] !== row['dividendPerShareMinor'] * ISSUED_SHARES || !unsigned(row['cashBeforeDividendMinor']) || !unsigned(row['cashAfterDividendMinor']) || row['cashAfterDividendMinor'] !== row['cashBeforeDividendMinor'] - row['totalDividendMinor']) return false; profit += row['profitMinor']; eps += row['epsMinor']; dividend += row['totalDividendMinor']; }
      const after = next.market.issuers[symbol]; if (after.periodCount !== (previous?.market.issuers[symbol].periodCount ?? 0) + rows.length || after.profitSumMinor !== profit || after.epsSumMinor !== eps || after.totalDividendMinor !== dividend) return false;
    }
    if (!Array.isArray(raw['companyPeriods']) || !Array.isArray(raw['branchHistory']) || !Array.isArray(raw['disclosures']) || !Array.isArray(raw['claimIds']) || !raw['claimIds'].every(id => typeof id === 'string' && /^OV-\d+:plan:\d+$/.test(id))) return false;
    let gross = previous?.meta.grossMinor ?? 0n; let cost = previous?.meta.costMinor ?? 0n; let profit = previous?.meta.profitMinor ?? 0n;
    for (const [index, row] of raw['companyPeriods'].entries()) { if (!object(row) || row['id'] !== (previous?.meta.periodCount ?? 0) + index + 1 || row['endedAt'] !== Number(row['id']) * 86400 || !unsigned(row['grossMinor']) || !unsigned(row['operatingCostMinor']) || !unsigned(row['operatingProfitMinor']) || row['operatingProfitMinor'] !== row['grossMinor'] - row['operatingCostMinor']) return false; gross += row['grossMinor']; cost += row['operatingCostMinor']; profit += row['operatingProfitMinor']; }
    if (next.meta.periodCount !== (previous?.meta.periodCount ?? 0) + raw['companyPeriods'].length || next.meta.grossMinor !== gross || next.meta.costMinor !== cost || next.meta.profitMinor !== profit) return false;
    let transfers = previous?.meta.branchTransferredMinor ?? 0n; let lifetime = previous?.meta.branchLifetimeProfitMinor ?? 0n; let settled = previous?.meta.settledBranchCount ?? 0;
    for (const row of raw['branchHistory']) { if (!object(row) || typeof row['id'] !== 'string' || !['SETTLED','ABANDONED'].includes(String(row['status'])) || !unsigned(row['eligibleProfitMinor']) || !unsigned(row['transferredMinor']) || !unsigned(row['nonOperatingSpendMinor']) || !unsigned(row['bonusPaidMinor']) || !unsigned(row['remainingCashDestroyedMinor']) || 20000n + row['eligibleProfitMinor'] + row['bonusPaidMinor'] - row['nonOperatingSpendMinor'] !== row['transferredMinor'] + row['remainingCashDestroyedMinor']) return false; transfers += row['transferredMinor']; if (row['status'] === 'SETTLED') { settled++; lifetime += row['eligibleProfitMinor']; } }
    if (next.meta.branchCount !== (previous?.meta.branchCount ?? 0) + raw['branchHistory'].length || next.meta.branchTransferredMinor !== transfers || next.meta.branchLifetimeProfitMinor !== lifetime || next.meta.settledBranchCount !== settled) return false;
    let founder = previous?.meta.founderDividendMinor ?? 0n; let npc = previous?.meta.npcDividendMinor ?? 0n;
    for (const row of raw['disclosures']) { if (!object(row) || !count(row['periodId']) || !unsigned(row['founderDividendMinor']) || !unsigned(row['npcDividendMinor']) || row['totalDividendMinor'] !== row['founderDividendMinor'] + row['npcDividendMinor']) return false; founder += row['founderDividendMinor']; npc += row['npcDividendMinor']; }
    if (next.meta.disclosureCount !== (previous?.meta.disclosureCount ?? 0) + raw['disclosures'].length || next.meta.founderDividendMinor !== founder || next.meta.npcDividendMinor !== npc) return false;
    const claimCounts = { ...Object.fromEntries(['OV-001','OV-002','OV-003','OV-004','OV-005','OV-006'].map(id => [id, 0])), ...previous?.archivedPlanClaimCounts };
    for (const id of raw['claimIds']) { const match = /^(OV-00[1-6]):plan:(\d+)$/.exec(id as string); if (!match || Number(match[2]) <= (previous?.claimedPlanThroughId ?? 0) || Number(match[2]) > next.claimedPlanThroughId) return false; claimCounts[match[1]!] = (claimCounts[match[1]!] ?? 0) + 1; }
    if (Object.entries(claimCounts).some(([id, total]) => next.archivedPlanClaimCounts[id] !== total)) return false;
    return expectedHash === undefined || historyArchiveHash(value as unknown as HistoryArchive) === expectedHash;
  } catch { return false; }
}
export function shouldSealHistory(state: GameState): boolean {
  return Object.keys(state.commandReceipts).length >= 300 || Object.keys(state.company.commandReceipts).length >= 300
    || Object.keys(state.market.receipts).length >= 300 || Object.keys(state.meta.receipts).length >= 300
    || Boolean(state.meta.branch && Object.keys(state.meta.branch.company.commandReceipts).length >= 300)
    || state.market.realAccount.ledger.length >= 200 || state.market.practiceAccount.ledger.length >= 200
    || state.company.ledger.length >= 1800 || Boolean(state.meta.branch && state.meta.branch.company.ledger.length >= 1800)
    || state.meta.companyPeriods.length >= 32 || state.meta.branchHistory.length >= 32
    || state.progress.claimIds.filter(id => id.startsWith('OV-')).length >= 200 || MARKET_SYMBOLS.some(symbol => state.market.issuers[symbol].earnings.length >= 32);
}
function accountCheckpoint(account: InvestmentAccount, previous?: AccountCheckpoint, wasReset = false): AccountCheckpoint {
  const reset = wasReset || account.practice && previous && account.sequence < previous.sequence;
  const seed = reset ? undefined : previous;
  const bought = new Set<MarketSymbol>(seed?.boughtSymbols ?? []);
  let buyCount = seed?.buyCount ?? 0; let sellCount = seed?.sellCount ?? 0; let pairs = seed?.buySellPairs ?? 0; let dividendCount = seed?.dividendCount ?? 0;
  const quantities = Object.fromEntries(MARKET_SYMBOLS.map(symbol => [symbol, seed?.holdings[symbol].quantity ?? 0n])) as Record<MarketSymbol, bigint>;
  let maximumHoldingCount = seed?.maximumHoldingCount ?? 0;
  for (const entry of account.ledger) {
    if (entry.kind === 'BUY' && entry.symbol) { bought.add(entry.symbol); buyCount++; quantities[entry.symbol] += entry.quantity!; }
    if (entry.kind === 'SELL' && entry.symbol) { sellCount++; if (bought.has(entry.symbol)) pairs++; quantities[entry.symbol] -= entry.quantity!; }
    if (entry.kind === 'DIVIDEND' && entry.amountMinor > 0n) dividendCount++;
    maximumHoldingCount = Math.max(maximumHoldingCount, Object.values(quantities).filter(quantity => quantity > 0n).length);
  }
  return { sequence: account.sequence, cashMinor: account.cashMinor, totalDepositsMinor: account.totalDepositsMinor,
    totalWithdrawalsMinor: account.totalWithdrawalsMinor, realizedProfitMinor: account.realizedProfitMinor, dividendsMinor: account.dividendsMinor,
    holdings: structuredClone(account.holdings), orderFills: Object.fromEntries(account.orders.filter(order => ['OPEN', 'PARTIAL'].includes(order.status)).map(order => [order.id, { quantity: order.filledQuantity, gross: order.cumulativeGrossMinor, fee: order.chargedFeeMinor }])),
    boughtSymbols: [...bought], buyCount, sellCount, buySellPairs: pairs, dividendCount, nonTradeSequenceCount: account.sequence - buyCount - sellCount - dividendCount, unpairedSellCount: sellCount - pairs, maximumHoldingCount };
}
function choices(state: GameState, previous?: ChoiceCheckpoint): ChoiceCheckpoint {
  const company = structuredClone(state.company);
  const seed: ChoiceCheckpoint = { placed: 0, stage2Placed: 0, synergy: 0, portfolioProducts: 1, reservation: false, decorations: 0, ...previous };
  function observe(): void {
    seed.placed = Math.max(seed.placed, Object.values(company.staff).filter(person => person.placement !== 'bench').length);
    seed.stage2Placed = Math.max(seed.stage2Placed, ['S02', 'D02', 'O02'].filter(id => company.staff[id]!.placement !== 'bench').length);
    seed.synergy = Math.max(seed.synergy, getActiveSynergyIds(company).length);
  }
  observe();
  for (const person of Object.values(company.staff)) { person.placement = 'bench'; person.slot = null; }
  for (const receipt of Object.values(company.commandReceipts)) {
    if (!receipt.ok) continue;
    const command = JSON.parse(receipt.signature) as Record<string, unknown>;
    if (command['type'] === 'set_staff_placements' && Array.isArray(command['placements'])) for (const raw of command['placements']) {
      const placement = raw as { staffId: string; placement: 'active' | 'mentor' | 'bench'; slot: number | null };
      if (company.staff[placement.staffId]) { company.staff[placement.staffId]!.placement = placement.placement; company.staff[placement.staffId]!.slot = placement.slot; }
    }
    observe();
    if (command['type'] === 'set_portfolio' && Array.isArray(command['portfolio'])) seed.portfolioProducts = Math.max(seed.portfolioProducts, command['portfolio'].length);
    if (command['type'] === 'set_upgrade_reservation') seed.reservation = true;
  }
  seed.portfolioProducts = Math.max(seed.portfolioProducts, company.portfolio.length); seed.reservation ||= company.upgradeReservation !== null;
  const decorations = { ...state.progress.decorations };
  seed.decorations = Math.max(seed.decorations, new Set(Object.values(decorations).filter(value => value !== null)).size);
  for (const receipt of Object.values(state.commandReceipts)) {
    if (!receipt.result.ok) continue;
    const intent = JSON.parse(receipt.signature) as { type: string; payload?: { slot?: string; decorationId?: string | null } };
    if (intent.type === 'set_decoration' && intent.payload?.slot && Object.hasOwn(decorations, intent.payload.slot) && intent.payload.decorationId !== undefined) decorations[intent.payload.slot] = intent.payload.decorationId;
    seed.decorations = Math.max(seed.decorations, new Set(Object.values(decorations).filter(value => value !== null)).size);
  }
  return seed;
}
/** Seal only a validated state. Infrastructure commits this pair in one transaction. */
export function planHistorySeal(current: GameState): { state: GameState; archive: HistoryArchive } {
  const state = structuredClone(current); const old = state.extension.history.checkpoint;
  const issuerEarnings = {} as HistoryArchive['removed']['issuerEarnings'];
  const issuerCheckpoints = {} as Record<MarketSymbol, IssuerCheckpoint>;
  for (const symbol of MARKET_SYMBOLS) {
    const issuer = state.market.issuers[symbol]; const removed = issuer.earnings.splice(0, Math.max(0, issuer.earnings.length - 2)); issuerEarnings[symbol] = removed;
    const prior = old?.market.issuers[symbol];
    const initialCash = issuer.cashMinor - issuer.earnings.reduce((sum, e) => sum + e.profitMinor - e.totalDividendMinor, 0n) - removed.reduce((sum, e) => sum + e.profitMinor - e.totalDividendMinor, 0n);
    const profitSumMinor = (prior?.profitSumMinor ?? 0n) + removed.reduce((sum, e) => sum + e.profitMinor, 0n);
    const epsSumMinor = (prior?.epsSumMinor ?? 0n) + removed.reduce((sum, e) => sum + e.epsMinor, 0n);
    issuerCheckpoints[symbol] = { periodCount: (prior?.periodCount ?? 0) + removed.length, cashMinor: removed.at(-1)?.cashAfterDividendMinor ?? prior?.cashMinor ?? initialCash,
      profitSumMinor, epsSumMinor, remainderMinor: profitSumMinor - epsSumMinor * ISSUED_SHARES, totalDividendMinor: (prior?.totalDividendMinor ?? 0n) + removed.reduce((sum, e) => sum + e.totalDividendMinor, 0n) };
  }
  const companyPeriods = state.meta.companyPeriods.splice(0, Math.max(0, state.meta.companyPeriods.length - 2));
  const branchHistory = state.meta.branchHistory.splice(0);
  const disclosures = state.meta.ipo.disclosures.splice(0, Math.max(0, state.meta.ipo.disclosures.length - 2));
  const priorMeta = old?.meta; let consecutiveProfitable = priorMeta?.consecutiveProfitable ?? 0; let everTwoProfitable = priorMeta?.everTwoProfitable ?? false;
  for (const period of companyPeriods) { consecutiveProfitable = period.operatingProfitMinor > 0n ? consecutiveProfitable + 1 : 0; everTwoProfitable ||= consecutiveProfitable >= 2; }
  const meta: MetaCheckpoint = {
    periodCount: (priorMeta?.periodCount ?? 0) + companyPeriods.length,
    grossMinor: (priorMeta?.grossMinor ?? 0n) + companyPeriods.reduce((sum, p) => sum + p.grossMinor, 0n),
    costMinor: (priorMeta?.costMinor ?? 0n) + companyPeriods.reduce((sum, p) => sum + p.operatingCostMinor, 0n),
    profitMinor: (priorMeta?.profitMinor ?? 0n) + companyPeriods.reduce((sum, p) => sum + p.operatingProfitMinor, 0n), consecutiveProfitable, everTwoProfitable,
    branchCount: (priorMeta?.branchCount ?? 0) + branchHistory.length,
    settledBranchCount: (priorMeta?.settledBranchCount ?? 0) + branchHistory.filter(b => b.status === 'SETTLED').length,
    branchLifetimeProfitMinor: (priorMeta?.branchLifetimeProfitMinor ?? 0n) + branchHistory.filter(b => b.status === 'SETTLED').reduce((sum, b) => sum + b.eligibleProfitMinor, 0n),
    branchPaidKnowledge: state.meta.knowledge.paidKnowledgeTotal,
    branchTransferredMinor: (priorMeta?.branchTransferredMinor ?? 0n) + branchHistory.reduce((sum, b) => sum + b.transferredMinor, 0n),
    branchLastEndedAt: branchHistory.at(-1)?.endedAt ?? priorMeta?.branchLastEndedAt ?? 0,
    branchFirstStartedAt: priorMeta?.branchFirstStartedAt ?? branchHistory[0]?.startedAt ?? null,
    branchRepresentativeReady: Boolean(priorMeta?.branchRepresentativeReady || branchHistory.some(b => b.largeContractCompletedCount >= 3 && b.departmentLevels.every(level => level >= 10) && b.eligibleProfitMinor >= 1_000_000n)),
    disclosureCount: (priorMeta?.disclosureCount ?? 0) + disclosures.length,
    disclosureLastPeriodId: disclosures.at(-1)?.periodId ?? priorMeta?.disclosureLastPeriodId ?? 0,
    founderDividendMinor: (priorMeta?.founderDividendMinor ?? 0n) + disclosures.reduce((sum, d) => sum + d.founderDividendMinor, 0n),
    npcDividendMinor: (priorMeta?.npcDividendMinor ?? 0n) + disclosures.reduce((sum, d) => sum + d.npcDividendMinor, 0n),
    totalDividendMinor: (priorMeta?.totalDividendMinor ?? 0n) + disclosures.reduce((sum, d) => sum + d.totalDividendMinor, 0n),
  };
  const claimedPlanThroughId = Math.max(0, state.progress.planId - 30);
  const removedClaimIds = state.progress.claimIds.filter(id => { const match = /^(OV-00[1-6]):plan:(\d+)$/.exec(id); return match !== null && Number(match[2]) <= claimedPlanThroughId; });
  const archivedPlanClaimCounts = { ...Object.fromEntries(['OV-001','OV-002','OV-003','OV-004','OV-005','OV-006'].map(id => [id, 0])), ...old?.archivedPlanClaimCounts };
  for (const id of removedClaimIds) { const goal = id.split(':')[0]!; archivedPlanClaimCounts[goal] = (archivedPlanClaimCounts[goal] ?? 0) + 1; }
  const base: Omit<HistoryCheckpoint, 'digest'> = { schemaVersion: 1, lineageId: state.lineageId, sealedAtSeconds: state.company.companySeconds,
    marketTick: state.market.tick, epoch: state.extension.history.epoch + 1,
    market: { real: accountCheckpoint(state.market.realAccount, old?.market.real), practice: accountCheckpoint(state.market.practiceAccount, old?.market.practice, Object.values(state.market.receipts).some(receipt => receipt.result.code === 'PRACTICE_RESET' && receipt.result.ok)), issuers: issuerCheckpoints },
    meta, choices: choices(current, old?.choices), claimedPlanThroughId, archivedPlanClaimCounts, archivedReadReportIds: Array.isArray(state.progress.facts.readReportIds) ? [...state.progress.facts.readReportIds] : [] };
  const nextCheckpoint: HistoryCheckpoint = { ...base, digest: checkpointDigest(base) };
  const archive: HistoryArchive = { schemaVersion: 1, lineageId: state.lineageId, epoch: base.epoch, sealedAtSeconds: base.sealedAtSeconds,
    previousArchiveHash: state.extension.history.previousArchiveHash, previousCheckpoint: old ?? null, nextCheckpoint,
    removed: { commandReceipts: state.commandReceipts, companyReceipts: state.company.commandReceipts, companyLedger: state.company.ledger.splice(0, Math.max(0,state.company.ledger.length-256)), branchCompanyLedger: state.meta.branch?.company.ledger.splice(0, Math.max(0,state.meta.branch.company.ledger.length-256)) ?? [], branchCompanyReceipts: state.meta.branch?.company.commandReceipts ?? {}, marketReceipts: state.market.receipts, metaReceipts: state.meta.receipts,
      realLedger: state.market.realAccount.ledger.splice(0), practiceLedger: state.market.practiceAccount.ledger.splice(0),
      closedRealOrders: state.market.realAccount.orders.filter(order => !['OPEN', 'PARTIAL'].includes(order.status)), closedPracticeOrders: state.market.practiceAccount.orders.filter(order => !['OPEN', 'PARTIAL'].includes(order.status)),
      issuerEarnings, companyPeriods, branchHistory, disclosures, claimIds: removedClaimIds } };
  state.commandReceipts = {}; state.company.commandReceipts = {}; state.market.receipts = {}; state.meta.receipts = {};
  if (state.meta.branch) state.meta.branch.company.commandReceipts = {};
  state.market.realAccount.orders = state.market.realAccount.orders.filter(order => ['OPEN', 'PARTIAL'].includes(order.status));
  state.market.practiceAccount.orders = state.market.practiceAccount.orders.filter(order => ['OPEN', 'PARTIAL'].includes(order.status));
  state.market.dividendKeys = MARKET_SYMBOLS.flatMap(symbol => state.market.issuers[symbol].earnings.filter(e => state.market.p1StartedTick !== null && e.tick > state.market.p1StartedTick).map(e => `${symbol}:${e.periodId}`));
  state.meta.ipo.dividendKeys = state.meta.ipo.disclosures.map(d => `OWN:${d.periodId}`);
  state.progress.claimIds = state.progress.claimIds.filter(id => !archive.removed.claimIds.includes(id));
  state.extension.history = { epoch: base.epoch, sealedAtSeconds: base.sealedAtSeconds, archiveCount: state.extension.history.archiveCount + 1,
    previousArchiveHash: historyArchiveHash(archive), checkpoint: nextCheckpoint };
  return { state, archive };
}
