import type { Transaction, TransactionTypeDef } from './types';

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const DAYS_PER_YEAR = 365; // Standard ACT/365 convention (Excel XIRR, CFA Institute, GIPS)

/**
 * Formats a Date into a local calendar YYYY-MM-DD string (avoids UTC evening date shifts).
 */
export function toLocalIsoDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Parses an ISO date string ('YYYY-MM-DD' or ISO timestamp) or Date into UTC midnight ms.
 * Eliminates local timezone & DST off-by-one day-count distortions.
 */
export function parseDateUtcMs(input: string | Date): number {
  if (input instanceof Date) {
    const ms = input.getTime();
    if (!isFinite(ms)) return NaN;
    return Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate());
  }
  if (typeof input === 'string') {
    const trimmed = input.trim();
    const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) {
      return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    }
    const parsed = new Date(trimmed);
    if (isFinite(parsed.getTime())) {
      return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
    }
  }
  return NaN;
}

function fxConvert(
  amount: number,
  fromCurrency: string | null | undefined,
  toCurrency: string | null | undefined,
  usdCadRate: number,
): number {
  if (!isFinite(amount)) return 0;
  const from = (fromCurrency || 'CAD').toUpperCase();
  const to = (toCurrency || 'CAD').toUpperCase();
  if (from === to) return amount;
  const rate = isFinite(usdCadRate) && usdCadRate > 0 ? usdCadRate : 1;
  if (to === 'CAD' && from === 'USD') return amount * rate;
  if (to === 'USD' && from === 'CAD') return amount / rate;
  return amount;
}

/**
 * Returns true if the transaction represents an internal transfer where both
 * source and destination accounts belong to the active filtered scope.
 */
export function isInternalTransfer(
  tx: Transaction,
  scopeAccountIds?: Set<string> | null,
): boolean {
  if (!scopeAccountIds || scopeAccountIds.size === 0) return false;
  if (!tx.transferAccountId) return false;
  return scopeAccountIds.has(tx.accountId) && scopeAccountIds.has(tx.transferAccountId);
}

/**
 * Computes gross native transaction amount matching Finney's holdings & balances convention.
 */
export function getTransactionGrossAmount(tx: Transaction): number {
  const type = (tx.type || '').toLowerCase().trim();
  const hasSharesAndPrice =
    tx.shares != null &&
    Number(tx.shares) !== 0 &&
    (tx.pricePerShare != null || tx.price != null);
  if (hasSharesAndPrice && (type === 'buy' || type === 'sell')) {
    const unitPrice = tx.pricePerShare != null ? Number(tx.pricePerShare) : Number(tx.price);
    if (isFinite(unitPrice) && unitPrice > 0) {
      return Math.abs(Number(tx.shares) * unitPrice);
    }
  }
  return Math.abs(Number(tx.amount) || 0);
}

/**
 * Classifies a transaction's external cash flow for Modified Dietz (+ = inflow, - = outflow)
 * and XIRR (- = investor outlay, + = investor receipt; i.e. exact opposite sign of Dietz).
 */
export function getExternalCashFlow(
  tx: Transaction,
  isSecurityLevel: boolean,
  scopeAccountIds?: Set<string> | null,
): number {
  const type = (tx.type || '').toLowerCase().trim();
  const rawAmt = Number(tx.amount) || 0;
  const comm = Math.abs(Number(tx.commission) || 0);

  // Internal transfers between two accounts inside the same filtered scope have zero net external flow
  if (
    (type === 'transfer in' || type === 'transfer out') &&
    isInternalTransfer(tx, scopeAccountIds)
  ) {
    return 0;
  }

  if (isSecurityLevel) {
    // At security level:
    // - Buying / transferring shares in is capital invested (+CF)
    // - Selling / transferring shares out and receiving cash dividends/distributions is capital returned (-CF)
    // - DRIP (Reinvested Dividend / Reinvested Capital Gain) and Stock Split stay inside the security (0 CF)
    if (type === 'buy') {
      const gross = getTransactionGrossAmount(tx);
      return gross > 0 || comm > 0 ? gross + comm : 0;
    }
    if (type === 'contribution' || type === 'transfer in' || type === 'deposit') {
      const gross = getTransactionGrossAmount(tx);
      return gross > 0 ? gross : 0;
    }
    if (type === 'sell') {
      const gross = getTransactionGrossAmount(tx);
      return gross > 0 ? -(Math.max(0, gross - comm)) : 0;
    }
    if (type === 'withdrawal' || type === 'transfer out') {
      const gross = getTransactionGrossAmount(tx);
      return gross > 0 ? -gross : 0;
    }
    if (
      type === 'dividend' ||
      type === 'interest' ||
      type === 'distribution' ||
      type === 'return of capital' ||
      type === 'roc' ||
      type === 'rtrncapx' ||
      type === 'capital gain distribution' ||
      type === 'stock lending'
    ) {
      const netIncome = Math.max(0, Math.abs(rawAmt) - comm);
      return netIncome > 0 ? -netIncome : 0;
    }
    if (type === 'fee' || type === 'tax') {
      return Math.abs(rawAmt);
    }
    if (type === 'cash') {
      return rawAmt;
    }
    return 0;
  }

  // Portfolio level:
  // - Only external capital inflows/outflows are cash flows.
  // - Buys, sells, dividends, interest, fees, taxes, and FX conversions are internal to the portfolio
  //   (fees/taxes naturally reduce ending portfolio value, producing GIPS net-of-fees returns).
  if (type === 'contribution' || type === 'transfer in' || type === 'deposit') {
    return Math.abs(rawAmt);
  }
  if (type === 'withdrawal' || type === 'transfer out') {
    return -Math.abs(rawAmt);
  }
  if (type === 'cash') {
    return rawAmt; // Preserve sign: positive = cash injection, negative = cash removal
  }
  return 0;
}

export interface ModifiedDietzOptions {
  isSecurityLevel?: boolean;
  scopeAccountIds?: Set<string> | null;
  /** 'end-of-day' (default GIPS convention: w = (end - t)/totalDays) or 'start-of-day' */
  flowTiming?: 'end-of-day' | 'start-of-day';
}

/**
 * GIPS-aligned Modified Dietz return (%) with UTC day-count precision,
 * internal-transfer exclusion, security-level dividend/commission support,
 * and negative/zero denominator protection.
 */
export function calculateModifiedDietz(
  transactions: Transaction[],
  startValue: number,
  endValue: number,
  startDate: string,
  endDate: string,
  options: ModifiedDietzOptions = {},
): number {
  const { isSecurityLevel = false, scopeAccountIds = null, flowTiming = 'end-of-day' } = options;

  let netCashFlows = 0;
  let timeWeightedCashFlows = 0;
  let totalInflows = 0;

  const start = parseDateUtcMs(startDate);
  const end = parseDateUtcMs(endDate);
  const totalDays = (end - start) / MS_PER_DAY;

  if (!isFinite(totalDays) || totalDays <= 0) return 0;

  for (const t of transactions) {
    const tDate = parseDateUtcMs(t.date);
    if (!isFinite(tDate) || tDate < start || tDate > end) continue;

    const cf = getExternalCashFlow(t, isSecurityLevel, scopeAccountIds);
    if (cf === 0) continue;

    const daysRemaining = (end - tDate) / MS_PER_DAY;
    const rawWeight =
      flowTiming === 'start-of-day'
        ? (daysRemaining + 1) / totalDays
        : daysRemaining / totalDays;
    const weight = Math.min(1, Math.max(0, rawWeight));

    netCashFlows += cf;
    timeWeightedCashFlows += cf * weight;
    if (cf > 0) totalInflows += cf;
  }

  const dollarGain = endValue - startValue - netCashFlows;
  const adjustedStart = startValue + timeWeightedCashFlows;

  if (adjustedStart > 1e-9) {
    return (dollarGain / adjustedStart) * 100;
  }

  // Guard against negative or zero Modified Dietz denominator (e.g. large early withdrawal
  // exceeding starting value after gains, or flow on final day with $0 start).
  // Use positive capital-at-risk base so a positive gain never flips sign to a fake loss.
  const fallbackBase = Math.max(startValue, totalInflows, Math.abs(netCashFlows));
  if (fallbackBase > 1e-9) {
    return (dollarGain / fallbackBase) * 100;
  }
  return 0;
}

/**
 * Geometrically links an array of sub-period percentage returns into a cumulative TWR (%).
 */
export function calculateTWR(periodReturns: number[]): number {
  if (periodReturns.length === 0) return 0;
  let compound = 1;
  for (const r of periodReturns) {
    if (!isFinite(r)) continue;
    compound *= 1 + r / 100;
  }
  return (compound - 1) * 100;
}

export interface TwrSubPeriod {
  startValue: number;
  endValue: number;
  /** External cash flow during this sub-period (+ = inflow, - = outflow) */
  externalCashFlow?: number;
  /** 'end' (default GIPS valuation immediately before cash flow) or 'start' (flow at period start) */
  flowTiming?: 'start' | 'end';
}

/**
 * GIPS True Time-Weighted Rate of Return (TWR %) across sub-periods split at cash flow dates.
 * Safely skips zero-capital sub-periods (e.g. liquidated account awaiting re-entry).
 */
export function calculateTrueTWR(subPeriods: TwrSubPeriod[]): number {
  if (subPeriods.length === 0) return 0;
  let compound = 1;
  let hasActivePeriod = false;

  for (const sp of subPeriods) {
    const cf = Number(sp.externalCashFlow) || 0;
    const timing = sp.flowTiming ?? 'end';

    let subReturn: number | null = null;
    if (timing === 'start') {
      const denom = sp.startValue + cf;
      if (denom > 1e-9) {
        subReturn = (sp.endValue - denom) / denom;
      }
    } else {
      if (sp.startValue > 1e-9) {
        subReturn = (sp.endValue - cf - sp.startValue) / sp.startValue;
      }
    }

    if (subReturn !== null && isFinite(subReturn)) {
      compound *= 1 + subReturn;
      hasActivePeriod = true;
    }
  }

  return hasActivePeriod ? (compound - 1) * 100 : 0;
}

/**
 * Annualizes a cumulative percentage return using ACT/365.
 * Strict GIPS rule: returns null for periods shorter than 1 year (365 days)
 * to prevent misleading extrapolation of short-term volatility.
 */
export function annualizeReturn(
  cumulativeReturnPct: number,
  periodDays: number,
): number | null {
  if (!isFinite(cumulativeReturnPct) || !isFinite(periodDays) || periodDays < DAYS_PER_YEAR) {
    return null;
  }
  const growth = 1 + cumulativeReturnPct / 100;
  if (growth <= 0) return -100;
  return (Math.pow(growth, DAYS_PER_YEAR / periodDays) - 1) * 100;
}

/**
 * Computes ACT/365 Extended Internal Rate of Return (XIRR) as a decimal (0.10 = 10% p.a.).
 * Consolidates same-day flows, guards against zero-day spans, and uses Newton-Raphson
 * with an outward-from-zero bracketed bisection solver for guaranteed convergence.
 */
export function xirr(flows: Array<{ date: Date; amount: number }>, guess = 0.1): number | null {
  // Consolidate flows occurring on the same UTC calendar day for numerical stability
  const dayMap = new Map<number, number>();
  for (const f of flows) {
    if (!isFinite(f.amount) || f.amount === 0) continue;
    const ms = parseDateUtcMs(f.date);
    if (!isFinite(ms)) continue;
    dayMap.set(ms, (dayMap.get(ms) || 0) + f.amount);
  }

  const sorted = Array.from(dayMap.entries())
    .filter(([, amt]) => Math.abs(amt) > 1e-9)
    .sort((a, b) => a[0] - b[0])
    .map(([ms, amount]) => ({ ms, amount }));

  if (sorted.length < 2) return null;

  const hasPositive = sorted.some((f) => f.amount > 0);
  const hasNegative = sorted.some((f) => f.amount < 0);
  if (!hasPositive || !hasNegative) return null;

  const t0 = sorted[0]!.ms;
  const tLast = sorted[sorted.length - 1]!.ms;
  const spanDays = (tLast - t0) / MS_PER_DAY;
  // Cannot define an annualized rate over a 0-day span
  if (spanDays <= 0) return null;

  const totalAbsFlow = sorted.reduce((s, f) => s + Math.abs(f.amount), 0);
  const npvTol = Math.max(1e-7, 1e-7 * totalAbsFlow);

  const times = sorted.map((f) => (f.ms - t0) / (MS_PER_DAY * DAYS_PER_YEAR));
  const amounts = sorted.map((f) => f.amount);

  const npv = (rate: number): number => {
    const base = 1 + rate;
    if (base <= 0) return NaN;
    let sum = 0;
    for (let i = 0; i < amounts.length; i++) {
      sum += amounts[i]! / Math.pow(base, times[i]!);
    }
    return sum;
  };

  const dnpv = (rate: number): number => {
    const base = 1 + rate;
    if (base <= 0) return NaN;
    let sum = 0;
    for (let i = 0; i < amounts.length; i++) {
      const t = times[i]!;
      if (t === 0) continue;
      sum -= (t * amounts[i]!) / Math.pow(base, t + 1);
    }
    return sum;
  };

  // 1. Newton-Raphson across sensible starting guesses near 0
  const guesses = Array.from(new Set([guess, 0.0, 0.08, -0.1, 0.25, -0.35, 0.6, -0.7]));
  for (const g of guesses) {
    let rate = g;
    for (let i = 0; i < 100; i++) {
      const v = npv(rate);
      if (!isFinite(v)) break;
      if (Math.abs(v) <= npvTol) return rate;
      const d = dnpv(rate);
      if (!isFinite(d) || Math.abs(d) < 1e-14) break;
      const step = v / d;
      // Dampen huge jumps to keep Newton inside domain (-1, +inf)
      const clampedStep = Math.max(-0.5, Math.min(2.0, step));
      const next = rate - clampedStep;
      if (!isFinite(next) || next <= -0.999999) break;
      if (Math.abs(next - rate) < 1e-9 && Math.abs(npv(next)) <= npvTol * 10) {
        return next;
      }
      rate = Math.min(1000, Math.max(-0.99999, next));
    }
    if (isFinite(rate) && Math.abs(npv(rate)) <= npvTol) {
      return rate;
    }
  }

  // 2. Bracketed bisection scanning OUTWARD from 0 so we prefer the economically realistic root
  const brackets: Array<[number, number]> = [
    [0.0, 0.1],
    [-0.1, 0.0],
    [0.1, 0.3],
    [-0.3, -0.1],
    [0.3, 0.7],
    [-0.6, -0.3],
    [0.7, 1.5],
    [-0.85, -0.6],
    [1.5, 4.0],
    [-0.95, -0.85],
    [4.0, 15.0],
    [-0.995, -0.95],
    [15.0, 100.0],
    [-0.9999, -0.995],
    [100.0, 1000.0],
  ];

  for (const [loInit, hiInit] of brackets) {
    let lo = loInit;
    let hi = hiInit;
    let fLo = npv(lo);
    let fHi = npv(hi);
    if (!isFinite(fLo) || !isFinite(fHi)) continue;
    if (Math.abs(fLo) <= npvTol) return lo;
    if (Math.abs(fHi) <= npvTol) return hi;
    if (fLo * fHi < 0) {
      for (let iter = 0; iter < 120; iter++) {
        const mid = (lo + hi) / 2;
        const fMid = npv(mid);
        if (!isFinite(fMid)) break;
        if (Math.abs(fMid) <= npvTol || hi - lo < 1e-10) return mid;
        if (fLo * fMid < 0) {
          hi = mid;
          fHi = fMid;
        } else {
          lo = mid;
          fLo = fMid;
        }
      }
    }
  }

  return null;
}

export interface MwrrResult {
  /** Annualized ACT/365 XIRR (decimal, e.g. 0.12 = 12% p.a.) */
  annualizedRate: number | null;
  /** Non-annualized holding-period money-weighted return (decimal) */
  cumulativeRate: number | null;
  /** GIPS-compliant display rate: cumulative for <365 days, annualized for >=365 days */
  displayRate: number | null;
  /** True when periodDays >= 365 (displayRate is annualized); false when sub-year (cumulative) */
  isAnnualized: boolean;
  /** Calendar day span from first cash flow to terminal valuation */
  periodDays: number;
  /** Net dollar profit/loss across all flows (terminal value + withdrawals - contributions) */
  dollarGain: number;
}

/**
 * GIPS-compliant Money-Weighted Rate of Return (MWRR) summary.
 * Never annualizes sub-1-year display returns to prevent short-horizon distortion.
 */
export function calculateMWRR(flows: Array<{ date: Date; amount: number }>): MwrrResult {
  const valid = flows
    .filter((f) => isFinite(f.amount) && f.amount !== 0 && isFinite(parseDateUtcMs(f.date)))
    .map((f) => ({ ms: parseDateUtcMs(f.date), amount: f.amount }))
    .sort((a, b) => a.ms - b.ms);

  if (valid.length < 2) {
    return {
      annualizedRate: null,
      cumulativeRate: null,
      displayRate: null,
      isAnnualized: false,
      periodDays: 0,
      dollarGain: 0,
    };
  }

  const periodDays = Math.round((valid[valid.length - 1]!.ms - valid[0]!.ms) / MS_PER_DAY);
  const dollarGain = valid.reduce((s, f) => s + f.amount, 0);
  const annualizedRate = xirr(flows);

  let cumulativeRate: number | null = null;
  if (annualizedRate !== null && periodDays > 0) {
    const base = 1 + annualizedRate;
    cumulativeRate = base > 0 ? Math.pow(base, periodDays / DAYS_PER_YEAR) - 1 : -1;
  }

  const isAnnualized = periodDays >= DAYS_PER_YEAR;
  const displayRate = isAnnualized ? annualizedRate : cumulativeRate;

  return {
    annualizedRate,
    cumulativeRate,
    displayRate,
    isAnnualized,
    periodDays,
    dollarGain,
  };
}

export interface BuildXirrOptions {
  asOfDate?: Date | string;
  scopeAccountIds?: Set<string> | null;
}

export function buildXirrFlows(
  transactions: Transaction[],
  currentValue: number,
  isSecurityLevel: boolean = false,
  options: BuildXirrOptions = {},
): Array<{ date: Date; amount: number }> {
  const flows: Array<{ date: Date; amount: number }> = [];
  const { asOfDate, scopeAccountIds = null } = options;

  for (const t of transactions) {
    const cf = getExternalCashFlow(t, isSecurityLevel, scopeAccountIds);
    if (cf === 0) continue;
    const ms = parseDateUtcMs(t.date);
    if (!isFinite(ms)) continue;
    // XIRR sign convention: investor outlay is negative (-cf), investor receipt is positive (+ -cf)
    flows.push({ date: new Date(ms), amount: -cf });
  }

  if (flows.length === 0) return [];

  const terminalMs =
    asOfDate !== undefined
      ? parseDateUtcMs(asOfDate)
      : parseDateUtcMs(toLocalIsoDate(new Date()));

  if (currentValue > 0 && isFinite(terminalMs)) {
    flows.push({ date: new Date(terminalMs), amount: currentValue });
  }
  flows.sort((a, b) => a.date.getTime() - b.date.getTime());

  return flows;
}

/**
 * Build XIRR flows for a specific period.
 * Uses the historical portfolio value as the initial "investment" at the period start,
 * includes all intermediate external cash flows within the window,
 * and uses the current portfolio value as the terminal flow.
 */
export function buildXirrFlowsForPeriod(
  transactions: Transaction[],
  startDate: Date | string,
  historicalValue: number,
  currentValue: number,
  options: BuildXirrOptions & { isSecurityLevel?: boolean } = {},
): Array<{ date: Date; amount: number }> {
  const flows: Array<{ date: Date; amount: number }> = [];
  const { asOfDate, scopeAccountIds = null, isSecurityLevel = false } = options;

  const startMs = parseDateUtcMs(startDate);
  const endMs =
    asOfDate !== undefined
      ? parseDateUtcMs(asOfDate)
      : parseDateUtcMs(toLocalIsoDate(new Date()));

  if (!isFinite(startMs) || !isFinite(endMs)) return [];

  // Initial investment at period start (negative = capital invested)
  if (historicalValue > 0) {
    flows.push({ date: new Date(startMs), amount: -historicalValue });
  }

  for (const t of transactions) {
    const tMs = parseDateUtcMs(t.date);
    if (!isFinite(tMs) || tMs < startMs || tMs > endMs) continue;

    const cf = getExternalCashFlow(t, isSecurityLevel, scopeAccountIds);
    if (cf === 0) continue;
    flows.push({ date: new Date(tMs), amount: -cf });
  }

  if (flows.length === 0) return [];

  // Terminal value (positive = value received)
  if (currentValue > 0) {
    flows.push({ date: new Date(endMs), amount: currentValue });
  }
  flows.sort((a, b) => a.date.getTime() - b.date.getTime());

  return flows;
}

export function calculateDollarGainLoss(
  bookValue: number,
  marketValue: number,
): { dollar: number; percent: number } {
  const dollar = marketValue - bookValue;
  const percent = bookValue > 0 ? (dollar / bookValue) * 100 : 0;
  return { dollar, percent };
}

export function calculateUnrealizedGain(
  holding: { shares: number; averageCost: number },
  currentPrice: number,
): { gain: number; gainPercent: number } {
  const marketValue = holding.shares * currentPrice;
  const bookValue = holding.shares * holding.averageCost;
  const gain = marketValue - bookValue;
  const gainPercent = bookValue > 0 ? (gain / bookValue) * 100 : 0;
  return { gain, gainPercent };
}

export interface HoldingTotalReturnInput {
  transactions: Transaction[];
  homeMarketValue: number;
  homeBookValue: number;
  homeCurrency: string;
  usdCadRate: number;
  accountCurrencyMap: Map<string, string>;
  scopeAccountIds?: Set<string> | null;
}

export interface HoldingTotalReturnResult {
  totalBuys: number;
  totalSells: number;
  totalIncome: number;
  totalFees: number;
  totalReturn: number;
  totalReturnPct: number;
  usedBookValueFallback: boolean;
}

/**
 * Computes total economic return (unrealized + realized + cash income - fees/commissions)
 * for a holding or consolidated security in homeCurrency.
 * - Includes brokerage commissions on Buys (+comm) and Sells (-comm).
 * - Excludes DRIP (Reinvested Dividend / Reinvested Capital Gain) from buys and cash income
 *   so reinvested shares are reflected in market value without inflating out-of-pocket capital.
 * - Handles in-kind Transfer In / Transfer Out (excluding internal transfers within scope).
 * - Falls back cleanly to (homeMarketValue - homeBookValue) + income - fees when no buy history exists.
 */
export function calculateHoldingTotalReturn(
  input: HoldingTotalReturnInput,
): HoldingTotalReturnResult {
  const {
    transactions,
    homeMarketValue,
    homeBookValue,
    homeCurrency,
    usdCadRate,
    accountCurrencyMap,
    scopeAccountIds = null,
  } = input;

  const safeRate = isFinite(usdCadRate) && usdCadRate > 0 ? usdCadRate : 1;
  let totalBuys = 0;
  let totalSells = 0;
  let totalIncome = 0;
  let totalFees = 0;

  for (const t of transactions) {
    const typeLower = (t.type || '').toLowerCase().trim();
    if (
      (typeLower === 'transfer in' || typeLower === 'transfer out') &&
      isInternalTransfer(t, scopeAccountIds)
    ) {
      continue;
    }

    const acctCcy = accountCurrencyMap.get(t.accountId) || 'CAD';
    const ccy = (t.currency || acctCcy).toUpperCase();
    const txFx =
      t.exchangeRate != null && isFinite(Number(t.exchangeRate)) && Number(t.exchangeRate) > 0 && Number(t.exchangeRate) !== 1
        ? Number(t.exchangeRate)
        : safeRate;

    const grossNative = getTransactionGrossAmount(t);
    const commNative = Math.abs(Number(t.commission) || 0);

    if (typeLower === 'buy') {
      totalBuys += fxConvert(grossNative + commNative, ccy, homeCurrency, txFx);
    } else if (typeLower === 'transfer in') {
      totalBuys += fxConvert(grossNative, ccy, homeCurrency, txFx);
    } else if (typeLower === 'sell') {
      totalSells += fxConvert(Math.max(0, grossNative - commNative), ccy, homeCurrency, txFx);
    } else if (typeLower === 'transfer out') {
      totalSells += fxConvert(grossNative, ccy, homeCurrency, txFx);
    } else if (
      typeLower === 'dividend' ||
      typeLower === 'interest' ||
      typeLower === 'distribution' ||
      typeLower === 'capital gain distribution' ||
      typeLower === 'return of capital' ||
      typeLower === 'roc' ||
      typeLower === 'rtrncapx' ||
      typeLower === 'stock lending'
    ) {
      totalIncome += fxConvert(Math.max(0, Math.abs(Number(t.amount) || 0) - commNative), ccy, homeCurrency, txFx);
    } else if (typeLower === 'fee' || typeLower === 'tax') {
      totalFees += fxConvert(Math.abs(Number(t.amount) || 0), ccy, homeCurrency, txFx);
    }
    // Reinvested Dividend & Reinvested Capital Gain intentionally excluded from buys & cash income
  }

  if (totalBuys > 1e-9) {
    const totalReturn = homeMarketValue + totalSells + totalIncome - totalBuys - totalFees;
    const totalReturnPct = (totalReturn / totalBuys) * 100;
    return {
      totalBuys,
      totalSells,
      totalIncome,
      totalFees,
      totalReturn,
      totalReturnPct,
      usedBookValueFallback: false,
    };
  }

  // Fallback when no Buy / Transfer In transactions exist (e.g. opening-balance position)
  const totalReturn = homeMarketValue - homeBookValue + totalIncome - totalFees;
  const totalReturnPct = homeBookValue > 1e-9 ? (totalReturn / homeBookValue) * 100 : 0;
  return {
    totalBuys,
    totalSells,
    totalIncome,
    totalFees,
    totalReturn,
    totalReturnPct,
    usedBookValueFallback: true,
  };
}

export interface PeriodReturnHolding {
  accountId: string;
  securityId: string;
  symbol: string;
  shares: number;
  homeMarketValue: number;
  averageCost: number;
  currency?: string | null;
}

export interface PeriodReturnSecurity {
  id: string;
  symbol: string;
  currency?: string | null;
}

export interface PeriodReturnPrice {
  price: number;
  currency?: string | null;
}

export interface PeriodPortfolioReturnInput {
  transactions: Transaction[];
  currentHoldings: PeriodReturnHolding[];
  /** Current cash balances across filtered accounts, keyed by currency ('CAD', 'USD', etc.) */
  currentCash: Record<string, number>;
  /** Historical start-of-period prices keyed by symbol (including 'USDCAD=X') */
  historicalPrices: Record<string, number | null | undefined>;
  /** Optional historical end-of-period prices keyed by symbol (for historical endDate < today) */
  endHistoricalPrices?: Record<string, number | null | undefined>;
  /** Current live prices keyed by symbol */
  currentPrices: Map<string, PeriodReturnPrice>;
  securitiesById: Map<string, PeriodReturnSecurity>;
  accountCurrencyMap: Map<string, string>;
  txTypeMap?: Map<string, TransactionTypeDef>;
  startDate: string;
  endDate: string;
  homeCurrency: string;
  currentFxRate: number;
  scopeAccountIds: Set<string>;
  /** Optional: restrict calculation to a single security (security-level Modified Dietz including dividends) */
  securityId?: string | null;
  /**
   * When true (default), returns null if fewer than 50% of start-of-period securities value
   * has a genuine historical market price (or trade price near startDate). Prevents fabricated
   * returns when historical price fetches fail or return empty.
   */
  requireHistoricalPrices?: boolean;
}

export interface PeriodPortfolioReturnResult {
  startValue: number;
  endValue: number;
  netExternalCashFlows: number;
  weightedCashFlows: number;
  dollarGain: number;
  /** Cumulative Modified Dietz return (%) over [startDate, endDate] */
  cumulativePct: number;
  /** Annualized CAGR (%) — strictly null when periodDays < 365 per GIPS */
  annualizedPct: number | null;
  periodDays: number;
  /** Fraction (0..1) of start-of-period securities value priced with genuine historical prices */
  historicalPriceCoverage: number;
  /** Symbols held at startDate that lacked a genuine historical price */
  missingHistoricalSymbols: string[];
}

const DEFAULT_TX_CASH_IMPACT: Record<string, 'increase' | 'decrease' | 'none'> = {
  buy: 'decrease',
  withdrawal: 'decrease',
  'transfer out': 'decrease',
  fee: 'decrease',
  tax: 'decrease',
  sell: 'increase',
  dividend: 'increase',
  interest: 'increase',
  deposit: 'increase',
  contribution: 'increase',
  'transfer in': 'increase',
  'capital gain distribution': 'increase',
  'stock lending': 'increase',
  cash: 'increase',
  'currency conversion': 'decrease',
  currency_conversion: 'decrease',
  'return of capital': 'none',
  roc: 'none',
  rtrncapx: 'none',
  distribution: 'none',
  'reinvested dividend': 'none',
  'rinvested dividend': 'none',
  'reinvested capital gain': 'none',
  'stock split': 'none',
};

const TRADE_PRICE_TX_TYPES = new Set([
  'buy',
  'sell',
  'reinvested dividend',
  'rinvested dividend',
  'reinvested capital gain',
]);

/**
 * Unwinds shares over a list of start dates to determine the exact minimal set of
 * security symbols actually held at the start of any requested period (plus 'USDCAD=X').
 * Avoids requesting hundreds of delisted/synthetic historical symbols from market data APIs.
 */
export function getRequiredHistoricalSymbols(input: {
  transactions: Transaction[];
  currentHoldings: Array<{ accountId: string; securityId: string; shares: number }>;
  securitiesById: Map<string, PeriodReturnSecurity>;
  startDates: string[];
  endDate: string;
  scopeAccountIds: Set<string>;
  securityId?: string | null;
}): string[] {
  const {
    transactions,
    currentHoldings,
    securitiesById,
    startDates,
    endDate,
    scopeAccountIds,
    securityId = null,
  } = input;

  const endMs = parseDateUtcMs(endDate);
  const validStarts = startDates
    .map((d) => parseDateUtcMs(d))
    .filter((ms) => isFinite(ms) && ms <= endMs)
    .sort((a, b) => b - a); // most recent start date first (descending)

  if (validStarts.length === 0) return [];

  const earliestStartMs = validStarts[validStarts.length - 1]!;
  const isSecurityLevel = Boolean(securityId);

  const sharesMap = new Map<string, number>();
  for (const h of currentHoldings) {
    if (!scopeAccountIds.has(h.accountId)) continue;
    if (isSecurityLevel && h.securityId !== securityId) continue;
    const sh = Number(h.shares) || 0;
    if (sh > 0) {
      sharesMap.set(h.securityId, (sharesMap.get(h.securityId) || 0) + sh);
    }
  }

  const relevantTxs = transactions
    .filter((t) => {
      if (!t.securityId || !scopeAccountIds.has(t.accountId)) return false;
      if (isSecurityLevel && t.securityId !== securityId) return false;
      const ms = parseDateUtcMs(t.date);
      return isFinite(ms) && ms >= earliestStartMs;
    })
    .sort((a, b) => parseDateUtcMs(b.date) - parseDateUtcMs(a.date));

  const unwindShareOnly = (tx: Transaction) => {
    if (!tx.securityId) return;
    const typeLower = (tx.type || '').toLowerCase().trim();
    const curShares = sharesMap.get(tx.securityId) || 0;
    const txShares = Math.abs(Number(tx.shares) || 0);
    if (
      typeLower === 'buy' ||
      typeLower === 'reinvested dividend' ||
      typeLower === 'rinvested dividend' ||
      typeLower === 'reinvested capital gain'
    ) {
      sharesMap.set(tx.securityId, curShares - txShares);
    } else if (typeLower === 'sell') {
      sharesMap.set(tx.securityId, curShares + txShares);
    } else if (typeLower === 'transfer in' && txShares > 0) {
      sharesMap.set(tx.securityId, curShares - txShares);
    } else if (typeLower === 'transfer out' && txShares > 0) {
      sharesMap.set(tx.securityId, curShares + txShares);
    } else if (typeLower === 'stock split' || typeLower === 'split') {
      if (tx.splitRatio && Number(tx.splitRatio) > 0 && Number(tx.splitRatio) !== 1) {
        sharesMap.set(tx.securityId, curShares / Number(tx.splitRatio));
      } else if (txShares > 0) {
        sharesMap.set(tx.securityId, curShares - txShares);
      }
    }
  };

  const neededSymbols = new Set<string>();
  const recordActiveSymbols = () => {
    for (const [secId, sh] of sharesMap.entries()) {
      if (sh > 1e-5) {
        const sym = securitiesById.get(secId)?.symbol;
        if (sym && sym !== 'USDCAD=X') neededSymbols.add(sym);
      }
    }
  };

  // Unwind from today down through each start date milestone
  let txIdx = 0;
  // First unwind anything strictly after endDate
  while (txIdx < relevantTxs.length && parseDateUtcMs(relevantTxs[txIdx]!.date) > endMs) {
    unwindShareOnly(relevantTxs[txIdx]!);
    txIdx++;
  }
  recordActiveSymbols();

  for (const sMs of validStarts) {
    while (txIdx < relevantTxs.length && parseDateUtcMs(relevantTxs[txIdx]!.date) >= sMs) {
      unwindShareOnly(relevantTxs[txIdx]!);
      txIdx++;
    }
    recordActiveSymbols();
  }

  if (neededSymbols.size > 0) {
    neededSymbols.add('USDCAD=X');
  }
  return Array.from(neededSymbols);
}

/**
 * Unified, GIPS-aligned period return calculator for portfolios, account subsets, or single securities.
 * Reconstructs start-of-period shares and cash balances accurately by unwinding all share and cash
 * events (including splits, DRIPs, in-kind transfers, signed cash adjustments, and commissions),
 * excludes internal transfers within scope, values starting balances at historical prices & FX,
 * and computes Modified Dietz cumulative return + GIPS-compliant annualization (>=365 days only).
 */
export function calculatePeriodPortfolioReturn(
  input: PeriodPortfolioReturnInput,
): PeriodPortfolioReturnResult | null {
  const {
    transactions,
    currentHoldings,
    currentCash,
    historicalPrices,
    endHistoricalPrices,
    currentPrices,
    securitiesById,
    accountCurrencyMap,
    txTypeMap,
    startDate,
    endDate,
    homeCurrency,
    currentFxRate,
    scopeAccountIds,
    securityId = null,
    requireHistoricalPrices = true,
  } = input;

  const startMs = parseDateUtcMs(startDate);
  const endMs = parseDateUtcMs(endDate);
  const totalDays = (endMs - startMs) / MS_PER_DAY;
  if (!isFinite(totalDays) || totalDays <= 0) return null;

  const isSecurityLevel = Boolean(securityId);
  const safeCurrentFx = isFinite(currentFxRate) && currentFxRate > 0 ? currentFxRate : 1;
  const rawHistFx = historicalPrices['USDCAD=X'];
  const histFxRate =
    rawHistFx != null && isFinite(rawHistFx) && rawHistFx > 0 ? rawHistFx : safeCurrentFx;
  const rawEndFx = endHistoricalPrices?.['USDCAD=X'];
  const endFxRate =
    rawEndFx != null && isFinite(rawEndFx) && rawEndFx > 0 ? rawEndFx : safeCurrentFx;

  // Filter transactions to active account scope (and security if single-security mode)
  const scopedTxs = transactions.filter((t) => {
    if (!scopeAccountIds.has(t.accountId)) return false;
    if (isSecurityLevel && t.securityId !== securityId) return false;
    return true;
  });

  // Helper: estimate missing price ONLY from genuine trade transactions (Buy/Sell/DRIP)
  // within a strict proximity window of targetMs. NEVER uses Dividend/Interest/ROC payouts
  // (where amount/shares equals dividend-per-share, NOT share price!) and never pulls stale
  // prices from years away for short measurement windows.
  const estimatePriceFromTx = (
    secId: string,
    targetMs: number,
    maxDistanceDays: number,
  ): number | null => {
    let bestPrice: number | null = null;
    let minDiff = Infinity;
    const maxDiffMs = maxDistanceDays * MS_PER_DAY;

    for (const tx of scopedTxs) {
      if (tx.securityId !== secId) continue;
      const typeLower = (tx.type || '').toLowerCase().trim();
      if (!TRADE_PRICE_TX_TYPES.has(typeLower)) continue;

      let p = tx.pricePerShare ?? tx.price ?? null;
      if (p == null || Number(p) <= 0) {
        if (tx.amount && tx.shares && Number(tx.shares) !== 0) {
          p = Math.abs(Number(tx.amount)) / Math.abs(Number(tx.shares));
        }
      }
      if (p == null || !isFinite(Number(p)) || Number(p) <= 0) continue;

      const txMs = parseDateUtcMs(tx.date);
      if (!isFinite(txMs)) continue;
      const diff = Math.abs(txMs - targetMs);
      if (diff <= maxDiffMs && diff < minDiff) {
        minDiff = diff;
        bestPrice = Number(p);
      }
    }
    return bestPrice;
  };

  // Start with current holdings shares (summed across accounts in scope)
  const holdingsAtEnd = currentHoldings.filter(
    (h) => scopeAccountIds.has(h.accountId) && (!isSecurityLevel || h.securityId === securityId),
  );

  // If endDate is before today, unwind transactions AFTER endDate first so we evaluate true endDate holdings/cash
  const startShares = new Map<string, number>();
  for (const h of holdingsAtEnd) {
    startShares.set(h.securityId, (startShares.get(h.securityId) || 0) + (Number(h.shares) || 0));
  }

  const startCash: Record<string, number> = {};
  if (!isSecurityLevel) {
    for (const [ccy, bal] of Object.entries(currentCash)) {
      startCash[ccy.toUpperCase()] = Number(bal) || 0;
    }
    if (startCash['CAD'] === undefined) startCash['CAD'] = 0;
    if (startCash['USD'] === undefined) startCash['USD'] = 0;
  }

  const unwindSingleTx = (tx: Transaction, sharesMap: Map<string, number>, cashMap: Record<string, number> | null) => {
    const typeLower = (tx.type || '').toLowerCase().trim();

    // 1. Unwind shares backwards
    if (tx.securityId) {
      const curShares = sharesMap.get(tx.securityId) || 0;
      const txShares = Math.abs(Number(tx.shares) || 0);
      if (
        typeLower === 'buy' ||
        typeLower === 'reinvested dividend' ||
        typeLower === 'rinvested dividend' ||
        typeLower === 'reinvested capital gain'
      ) {
        sharesMap.set(tx.securityId, curShares - txShares);
      } else if (typeLower === 'sell') {
        sharesMap.set(tx.securityId, curShares + txShares);
      } else if (typeLower === 'transfer in' && txShares > 0) {
        sharesMap.set(tx.securityId, curShares - txShares);
      } else if (typeLower === 'transfer out' && txShares > 0) {
        sharesMap.set(tx.securityId, curShares + txShares);
      } else if (typeLower === 'stock split' || typeLower === 'split') {
        if (tx.splitRatio && Number(tx.splitRatio) > 0 && Number(tx.splitRatio) !== 1) {
          sharesMap.set(tx.securityId, curShares / Number(tx.splitRatio));
        } else if (txShares > 0) {
          sharesMap.set(tx.securityId, curShares - txShares);
        }
      }
    }

    // 2. Unwind cash backwards (portfolio level only)
    if (!cashMap) return;
    const acctCcy = accountCurrencyMap.get(tx.accountId) || 'CAD';
    const ccy = (tx.currency || acctCcy).toUpperCase();
    const targetCcy = tx.targetCurrency ? tx.targetCurrency.toUpperCase() : undefined;
    const comm = Math.abs(Number(tx.commission) || 0);

    if (cashMap[ccy] === undefined) cashMap[ccy] = 0;

    if (typeLower === 'currency conversion' || typeLower === 'currency_conversion') {
      const amt = getTransactionGrossAmount(tx);
      cashMap[ccy] += amt + comm;
      if (targetCcy) {
        if (cashMap[targetCcy] === undefined) cashMap[targetCcy] = 0;
        cashMap[targetCcy] -= Math.abs(Number(tx.targetAmount) || 0);
      }
      return;
    }

    // Signed Cash adjustment: preserve sign when unwinding backwards!
    if (typeLower === 'cash') {
      const signedAmt = Number(tx.amount) || 0;
      cashMap[ccy] -= signedAmt - comm;
      return;
    }

    // In-kind security transfers with shares don't change account cash balance
    if ((typeLower === 'transfer in' || typeLower === 'transfer out') && tx.securityId && Number(tx.shares) > 0) {
      return;
    }

    const amt = getTransactionGrossAmount(tx);
    const typeDef = txTypeMap?.get(typeLower);
    const impact =
      (typeDef?.cashImpact as 'increase' | 'decrease' | 'none' | undefined) ||
      DEFAULT_TX_CASH_IMPACT[typeLower] ||
      'none';

    if (impact === 'increase') {
      cashMap[ccy] -= amt - comm;
    } else if (impact === 'decrease') {
      cashMap[ccy] += amt + comm;
    } else {
      cashMap[ccy] += comm;
    }
  };

  // Unwind any transactions strictly AFTER endDate to get true endDate state (when historical endDate is selected)
  const txsAfterEnd = scopedTxs
    .filter((t) => {
      const ms = parseDateUtcMs(t.date);
      return isFinite(ms) && ms > endMs;
    })
    .sort((a, b) => parseDateUtcMs(b.date) - parseDateUtcMs(a.date));

  for (const tx of txsAfterEnd) {
    unwindSingleTx(tx, startShares, isSecurityLevel ? null : startCash);
  }

  // Compute ending value at endDate
  const hasExplicitEndPrices = Boolean(
    endHistoricalPrices && Object.keys(endHistoricalPrices).length > 0,
  );
  let endValue = 0;
  if (txsAfterEnd.length === 0 && !hasExplicitEndPrices) {
    const endSecVal = holdingsAtEnd.reduce((s, h) => s + (Number(h.homeMarketValue) || 0), 0);
    let endCashVal = 0;
    if (!isSecurityLevel) {
      for (const [ccy, bal] of Object.entries(startCash)) {
        endCashVal += fxConvert(bal, ccy, homeCurrency, endFxRate);
      }
    }
    endValue = endSecVal + endCashVal;
  } else {
    // Re-value endDate shares using endHistoricalPrices, nearby trade price, or current price
    const endProxDays = Math.min(21, Math.max(7, Math.round(totalDays * 0.25)));
    for (const [secId, shares] of startShares.entries()) {
      if (shares <= 1e-6) continue;
      const sec = securitiesById.get(secId);
      const sym = sec?.symbol || '';
      const liveEntry = sym ? currentPrices.get(sym) : undefined;
      const endHistPx = sym ? endHistoricalPrices?.[sym] : null;
      const px =
        (endHistPx != null && isFinite(endHistPx) && endHistPx > 0 ? endHistPx : null) ??
        estimatePriceFromTx(secId, endMs, endProxDays) ??
        (liveEntry && liveEntry.price > 0 ? liveEntry.price : null) ??
        (holdingsAtEnd.find((h) => h.securityId === secId)?.averageCost ?? 0);
      const priceCcy = liveEntry?.currency || sec?.currency || homeCurrency;
      endValue += fxConvert(shares * px, priceCcy, homeCurrency, endFxRate);
    }
    if (!isSecurityLevel) {
      for (const [ccy, bal] of Object.entries(startCash)) {
        endValue += fxConvert(bal, ccy, homeCurrency, endFxRate);
      }
    }
  }

  // Now unwind transactions inside [startDate, endDate] in reverse chronological order
  // and simultaneously accumulate Modified Dietz external cash flows!
  const txsInPeriod = scopedTxs
    .filter((t) => {
      const ms = parseDateUtcMs(t.date);
      return isFinite(ms) && ms >= startMs && ms <= endMs;
    })
    .sort((a, b) => parseDateUtcMs(b.date) - parseDateUtcMs(a.date));

  let netExternalCashFlows = 0;
  let weightedCashFlows = 0;
  let totalInflows = 0;

  for (const tx of txsInPeriod) {
    unwindSingleTx(tx, startShares, isSecurityLevel ? null : startCash);

    const cfNative = getExternalCashFlow(tx, isSecurityLevel, scopeAccountIds);
    if (cfNative === 0) continue;

    const txMs = parseDateUtcMs(tx.date);
    const weight = Math.min(1, Math.max(0, (endMs - txMs) / MS_PER_DAY / totalDays));

    const acctCcy = accountCurrencyMap.get(tx.accountId) || 'CAD';
    const ccy = (tx.currency || acctCcy).toUpperCase();
    // Prefer recorded historical exchangeRate on transaction; else linearly interpolate between histFx and currentFx
    const txFx =
      tx.exchangeRate != null && isFinite(Number(tx.exchangeRate)) && Number(tx.exchangeRate) > 0 && Number(tx.exchangeRate) !== 1
        ? Number(tx.exchangeRate)
        : safeCurrentFx + (histFxRate - safeCurrentFx) * weight;

    const cfHome = fxConvert(cfNative, ccy, homeCurrency, txFx);
    netExternalCashFlows += cfHome;
    weightedCashFlows += cfHome * weight;
    if (cfHome > 0) totalInflows += cfHome;
  }

  // Value reconstructed start-of-period securities at historical prices & historical FX
  let beginSecuritiesVal = 0;
  let realHistoricalPricedVal = 0;
  let hasStartSecurities = false;
  const missingHistoricalSymbols: string[] = [];
  const startProximityDays = Math.min(21, Math.max(7, Math.round(totalDays * 0.25)));

  for (const [secId, shares] of startShares.entries()) {
    if (shares <= 1e-5) continue;
    const sec = securitiesById.get(secId);
    const symbol = sec?.symbol;
    if (!symbol || symbol === 'USDCAD=X') continue;

    hasStartSecurities = true;

    let hp = historicalPrices[symbol];
    let hasGenuineHistPrice = hp != null && isFinite(hp) && hp > 0;

    if (!hasGenuineHistPrice) {
      // Only accept a genuine Buy/Sell/DRIP trade price near startDate
      const txPx = estimatePriceFromTx(secId, startMs, startProximityDays);
      if (txPx != null && txPx > 0) {
        hp = txPx;
        hasGenuineHistPrice = true;
      }
    }

    if (!hasGenuineHistPrice) {
      missingHistoricalSymbols.push(symbol);
      // Neutral fallback to current live price (0% price change assumption) rather than
      // fabricating gains from ancient cost basis or dividend payouts
      const liveEntry = currentPrices.get(symbol);
      if (liveEntry && liveEntry.price > 0) {
        hp = liveEntry.price;
      } else {
        const curH = holdingsAtEnd.find((h) => h.securityId === secId);
        if (curH && curH.averageCost > 0) hp = curH.averageCost;
      }
    }

    if (hp != null && isFinite(hp) && hp > 0) {
      const liveEntry = currentPrices.get(symbol);
      const priceCcy = liveEntry?.currency || sec?.currency || 'USD';
      const homeVal = fxConvert(shares * hp, priceCcy, homeCurrency, histFxRate);
      beginSecuritiesVal += homeVal;
      if (hasGenuineHistPrice) {
        realHistoricalPricedVal += homeVal;
      }
    }
  }

  const historicalPriceCoverage =
    beginSecuritiesVal > 1e-6 ? realHistoricalPricedVal / beginSecuritiesVal : 1;

  // If historical prices are required and fewer than 50% of starting securities value has a
  // genuine historical price (e.g. market history fetch failed), return null rather than a
  // misleading or distorted return.
  if (requireHistoricalPrices && hasStartSecurities && historicalPriceCoverage < 0.5) {
    return null;
  }

  let beginCashVal = 0;
  if (!isSecurityLevel) {
    for (const [ccy, bal] of Object.entries(startCash)) {
      beginCashVal += fxConvert(bal, ccy, homeCurrency, histFxRate);
    }
  }

  const startValue = beginSecuritiesVal + beginCashVal;
  const dollarGain = endValue - startValue - netExternalCashFlows;
  const adjustedStart = startValue + weightedCashFlows;

  let cumulativePct = 0;
  if (adjustedStart > 1e-9) {
    cumulativePct = (dollarGain / adjustedStart) * 100;
  } else {
    const fallbackBase = Math.max(startValue, totalInflows, Math.abs(netExternalCashFlows));
    if (fallbackBase > 1e-9) {
      cumulativePct = (dollarGain / fallbackBase) * 100;
    }
  }

  const periodDays = Math.round(totalDays);
  const annualizedPct = annualizeReturn(cumulativePct, periodDays);

  return {
    startValue,
    endValue,
    netExternalCashFlows,
    weightedCashFlows,
    dollarGain,
    cumulativePct,
    annualizedPct,
    periodDays,
    historicalPriceCoverage,
    missingHistoricalSymbols,
  };
}
