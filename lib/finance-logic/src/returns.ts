import type { Transaction } from './types';

export function calculateModifiedDietz(
  transactions: Transaction[],
  startValue: number,
  endValue: number,
  startDate: string,
  endDate: string,
): number {
  let netCashFlows = 0;
  let timeWeightedCashFlows = 0;

  const start = new Date(startDate).getTime();
  const end = new Date(endDate).getTime();
  const totalDays = (end - start) / (1000 * 60 * 60 * 24);

  if (!isFinite(totalDays) || totalDays <= 0) return 0;

  for (const t of transactions) {
    const tDate = new Date(t.date).getTime();
    if (!isFinite(tDate) || tDate < start || tDate > end) continue;

    const type = (t.type || '').toLowerCase().trim();
    const rawAmt = Number(t.amount) || 0;
    let cf = 0;

    if (type === 'contribution' || type === 'transfer in' || type === 'deposit') {
      cf = Math.abs(rawAmt);
    } else if (type === 'withdrawal' || type === 'transfer out') {
      cf = -Math.abs(rawAmt);
    } else if (type === 'cash') {
      cf = rawAmt;
    } else {
      continue;
    }

    const weight = Math.min(1, Math.max(0, (end - tDate) / (1000 * 60 * 60 * 24) / totalDays));
    netCashFlows += cf;
    timeWeightedCashFlows += cf * weight;
  }

  const adjustedStart = startValue + timeWeightedCashFlows;
  if (Math.abs(adjustedStart) < 1e-9) {
    if (Math.abs(netCashFlows) > 1e-9) {
      return ((endValue - startValue - netCashFlows) / Math.abs(netCashFlows)) * 100;
    }
    return 0;
  }

  return ((endValue - startValue - netCashFlows) / adjustedStart) * 100;
}

export function calculateTWR(periodReturns: number[]): number {
  if (periodReturns.length === 0) return 0;
  let compound = 1;
  for (const r of periodReturns) {
    compound *= (1 + r / 100);
  }
  return (compound - 1) * 100;
}

export function xirr(flows: Array<{ date: Date; amount: number }>, guess = 0.1): number | null {
  const validFlows = flows.filter(f => isFinite(f.amount) && f.amount !== 0 && isFinite(f.date.getTime()));
  if (validFlows.length < 2) return null;

  const hasPositive = validFlows.some(f => f.amount > 0);
  const hasNegative = validFlows.some(f => f.amount < 0);
  if (!hasPositive || !hasNegative) return null;

  const sorted = [...validFlows].sort((a, b) => a.date.getTime() - b.date.getTime());
  const t0 = sorted[0]!.date.getTime();
  const totalAbsFlow = sorted.reduce((s, f) => s + Math.abs(f.amount), 0);
  const npvTol = Math.max(1e-4, 1e-6 * totalAbsFlow);

  const years = (d: Date) => (d.getTime() - t0) / (1000 * 60 * 60 * 24 * 365.25);
  const npv = (rate: number) =>
    sorted.reduce((s, f) => s + f.amount / Math.pow(1 + rate, years(f.date)), 0);
  const dnpv = (rate: number) =>
    sorted.reduce((s, f) => {
      const t = years(f.date);
      return s - (t * f.amount) / Math.pow(1 + rate, t + 1);
    }, 0);

  // 1. Try Newton-Raphson across multiple starting guesses
  const guesses = Array.from(new Set([guess, 0.0, 0.25, -0.25, 0.5, -0.5]));
  for (const g of guesses) {
    let rate = g;
    for (let i = 0; i < 100; i++) {
      const v = npv(rate);
      if (!isFinite(v)) break;
      if (Math.abs(v) <= npvTol) return rate;
      const d = dnpv(rate);
      if (!isFinite(d) || Math.abs(d) < 1e-12) break;
      const next = rate - v / d;
      if (!isFinite(next)) break;
      if (Math.abs(next - rate) < 1e-7 && Math.abs(npv(next)) <= npvTol * 10) {
        return next;
      }
      rate = Math.min(100, Math.max(-0.9999, next));
    }
    if (isFinite(rate) && Math.abs(npv(rate)) <= npvTol) {
      return rate;
    }
  }

  // 2. Bracketed bisection fallback for steep/multi-flow cash streams
  const grid = [-0.999, -0.95, -0.8, -0.5, -0.2, 0.0, 0.1, 0.3, 0.6, 1.0, 2.0, 5.0, 10.0];
  for (let i = 0; i < grid.length - 1; i++) {
    let lo = grid[i]!;
    let hi = grid[i + 1]!;
    let fLo = npv(lo);
    let fHi = npv(hi);
    if (!isFinite(fLo) || !isFinite(fHi)) continue;
    if (Math.abs(fLo) <= npvTol) return lo;
    if (Math.abs(fHi) <= npvTol) return hi;
    if (fLo * fHi < 0) {
      for (let iter = 0; iter < 100; iter++) {
        const mid = (lo + hi) / 2;
        const fMid = npv(mid);
        if (!isFinite(fMid)) break;
        if (Math.abs(fMid) <= npvTol || (hi - lo) < 1e-8) return mid;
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

export function buildXirrFlows(
  transactions: Transaction[],
  currentValue: number,
  isSecurityLevel: boolean = false,
): Array<{ date: Date; amount: number }> {
  const flows: Array<{ date: Date; amount: number }> = [];

  for (const t of transactions) {
    const type = (t.type || '').toLowerCase().trim();
    const rawAmt = Number(t.amount) || 0;
    if (rawAmt === 0) continue;

    if (isSecurityLevel) {
      if (type === 'buy' || type === 'contribution' || type === 'transfer in' || type === 'deposit') {
        flows.push({ date: new Date(t.date), amount: -Math.abs(rawAmt) });
      } else if (type === 'cash') {
        flows.push({ date: new Date(t.date), amount: -rawAmt });
      } else if (type === 'sell' || type === 'withdrawal' || type === 'transfer out') {
        flows.push({ date: new Date(t.date), amount: Math.abs(rawAmt) });
      } else if (type === 'dividend' || type === 'interest' || type === 'distribution' || type === 'return of capital' || type === 'capital gain distribution') {
        flows.push({ date: new Date(t.date), amount: Math.abs(rawAmt) });
      }
    } else {
      if (type === 'contribution' || type === 'transfer in' || type === 'deposit') {
        flows.push({ date: new Date(t.date), amount: -Math.abs(rawAmt) });
      } else if (type === 'cash') {
        flows.push({ date: new Date(t.date), amount: -rawAmt });
      } else if (type === 'withdrawal' || type === 'transfer out') {
        flows.push({ date: new Date(t.date), amount: Math.abs(rawAmt) });
      }
    }
  }

  if (flows.length === 0) return [];

  if (currentValue > 0) {
    flows.push({ date: new Date(), amount: currentValue });
  }
  flows.sort((a, b) => a.date.getTime() - b.date.getTime());

  return flows;
}

/**
 * Build XIRR flows for a specific period.
 * Uses the historical portfolio value as the initial "investment" at the period start,
 * includes all intermediate cash flows (contributions, withdrawals) within the window,
 * and uses the current portfolio value as the terminal flow.
 */
export function buildXirrFlowsForPeriod(
  transactions: Transaction[],
  startDate: Date,
  historicalValue: number,
  currentValue: number,
): Array<{ date: Date; amount: number }> {
  const flows: Array<{ date: Date; amount: number }> = [];

  // Initial investment at period start (negative = money invested)
  if (historicalValue > 0) {
    flows.push({ date: startDate, amount: -historicalValue });
  }

  // Intermediate cash flows within the period
  const startMs = startDate.getTime();
  const now = Date.now();
  for (const t of transactions) {
    const tMs = new Date(t.date).getTime();
    if (tMs < startMs || tMs > now) continue;

    const type = (t.type || '').toLowerCase().trim();
    const rawAmt = Number(t.amount) || 0;
    if (rawAmt === 0) continue;

    if (type === 'contribution' || type === 'transfer in' || type === 'deposit') {
      flows.push({ date: new Date(t.date), amount: -Math.abs(rawAmt) });
    } else if (type === 'cash') {
      flows.push({ date: new Date(t.date), amount: -rawAmt });
    } else if (type === 'withdrawal' || type === 'transfer out') {
      flows.push({ date: new Date(t.date), amount: Math.abs(rawAmt) });
    }
    // Buy/Sell/Dividends are internal to the portfolio — they don't represent
    // external cash flows for a portfolio-level XIRR
  }

  if (flows.length === 0) return [];

  // Terminal value today (positive = money received)
  if (currentValue > 0) {
    flows.push({ date: new Date(), amount: currentValue });
  }
  flows.sort((a, b) => a.date.getTime() - b.date.getTime());

  return flows;
}

export function calculateDollarGainLoss(bookValue: number, marketValue: number): { dollar: number; percent: number } {
  const dollar = marketValue - bookValue;
  const percent = bookValue > 0 ? (dollar / bookValue) * 100 : 0;
  return { dollar, percent };
}

export function calculateUnrealizedGain(holding: { shares: number, averageCost: number }, currentPrice: number): { gain: number; gainPercent: number } {
  const marketValue = holding.shares * currentPrice;
  const bookValue = holding.shares * holding.averageCost;
  const gain = marketValue - bookValue;
  const gainPercent = bookValue > 0 ? (gain / bookValue) * 100 : 0;
  return { gain, gainPercent };
}
