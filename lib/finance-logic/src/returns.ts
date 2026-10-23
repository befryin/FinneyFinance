import { Holding, Transaction } from './types';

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

  if (totalDays <= 0) return 0;

  for (const t of transactions) {
    const type = (t.type || '').toLowerCase().trim();
    if (type === 'contribution' || type === 'transfer in' || type === 'deposit' || type === 'cash') {
      netCashFlows += t.amount;
      const tDate = new Date(t.date).getTime();
      const weight = Math.max(0, (end - tDate) / (1000 * 60 * 60 * 24)) / totalDays;
      timeWeightedCashFlows += t.amount * weight;
    } else if (type === 'withdrawal' || type === 'transfer out') {
      netCashFlows -= t.amount;
      const tDate = new Date(t.date).getTime();
      const weight = Math.max(0, (end - tDate) / (1000 * 60 * 60 * 24)) / totalDays;
      timeWeightedCashFlows -= t.amount * weight;
    }
  }

  const adjustedStart = startValue + timeWeightedCashFlows;
  if (adjustedStart === 0) {
    if (netCashFlows !== 0) {
      return ((endValue - startValue - netCashFlows) / netCashFlows) * 100;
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
  if (flows.length < 2) return null;
  const t0 = flows[0]!.date.getTime();
  const years = (d: Date) => (d.getTime() - t0) / (1000 * 60 * 60 * 24 * 365.25);
  const npv = (rate: number) =>
    flows.reduce((s, f) => s + f.amount / Math.pow(1 + rate, years(f.date)), 0);
  const dnpv = (rate: number) =>
    flows.reduce((s, f) => {
      const t = years(f.date);
      return s - (t * f.amount) / Math.pow(1 + rate, t + 1);
    }, 0);

  let rate = guess;
  for (let i = 0; i < 100; i++) {
    const v = npv(rate);
    const d = dnpv(rate);
    if (Math.abs(d) < 1e-12) break;
    const next = rate - v / d;
    if (Math.abs(next - rate) < 1e-7) return next;
    rate = next;
    if (rate < -0.999) rate = -0.999;
  }
  return Math.abs(npv(rate)) < 1 ? rate : null;
}

export function buildXirrFlows(
  transactions: Transaction[],
  currentValue: number,
  isSecurityLevel: boolean = false,
): Array<{ date: Date; amount: number }> {
  const flows: Array<{ date: Date; amount: number }> = [];

  for (const t of transactions) {
    const type = (t.type || '').toLowerCase().trim();
    if (isSecurityLevel) {
      if (type === 'buy' || type === 'contribution' || type === 'transfer in' || type === 'deposit' || type === 'cash') {
        flows.push({ date: new Date(t.date), amount: -Math.abs(t.amount) });
      } else if (type === 'sell' || type === 'withdrawal' || type === 'transfer out') {
        flows.push({ date: new Date(t.date), amount: Math.abs(t.amount) });
      } else if (type === 'dividend' || type === 'interest' || type === 'distribution' || type === 'return of capital' || type === 'capital gain distribution') {
        flows.push({ date: new Date(t.date), amount: Math.abs(t.amount) });
      }
    } else {
      if (type === 'contribution' || type === 'transfer in' || type === 'deposit' || type === 'cash') {
        flows.push({ date: new Date(t.date), amount: -Math.abs(t.amount) });
      } else if (type === 'withdrawal' || type === 'transfer out') {
        flows.push({ date: new Date(t.date), amount: Math.abs(t.amount) });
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
    if (type === 'contribution' || type === 'transfer in' || type === 'deposit' || type === 'cash') {
      flows.push({ date: new Date(t.date), amount: -Math.abs(t.amount) });
    } else if (type === 'withdrawal' || type === 'transfer out') {
      flows.push({ date: new Date(t.date), amount: Math.abs(t.amount) });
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

