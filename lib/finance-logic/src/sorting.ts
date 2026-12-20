import type { Transaction, TransactionTypeDef } from './types';

export const BANKING_ACCOUNT_TYPES = [
  'Checking',
  'Savings',
  'Credit Card',
  'Cash',
  'Line of Credit',
  'Expenses',
] as const;

export const BANKING_ACCOUNT_TYPE_SET = new Set<string>(BANKING_ACCOUNT_TYPES);

export function isBankingAccountType(type: string | null | undefined): boolean {
  return !!type && BANKING_ACCOUNT_TYPE_SET.has(type);
}

/**
 * Returns the intraday chronological processing priority for same-day transactions.
 * Order ensures:
 *   0: Stock splits (effective at open before same-day trades)
 *   1: Cash & in-kind inflows (Deposit, Contribution, Transfer In, Dividend, Interest, Cash)
 *   2: Currency conversions (FX funds available before buys)
 *   3: Acquisitions & cost-basis additions (Buy, Reinvested Dividend, Reinvested Capital Gain)
 *   4: Cost-basis reductions on held shares (Return of Capital)
 *   5: Disposals (Sell) — MUST run AFTER same-day Buy & Stock Split so gains/holdings are accurate
 *   6: Outflows (Withdrawal, Transfer Out, Fee, Tax)
 */
export function getChronologicalOrder(t: Transaction, typeMap?: Map<string, TransactionTypeDef>): number {
  const type = (t.type || '').toLowerCase();

  if (type === 'stock split' || type === 'split') return 0;

  if ([
    'deposit',
    'contribution',
    'transfer in',
    'dividend',
    'interest',
    'distribution',
    'capital gain distribution',
    'cash',
    'stock lending',
  ].includes(type)) {
    return 1;
  }

  if (type === 'currency_conversion' || type === 'currency conversion') return 2;

  if (['buy', 'reinvested dividend', 'reinvested capital gain'].includes(type)) return 3;

  if (type === 'return of capital') return 4;

  if (type === 'sell') return 5;

  if (['withdrawal', 'transfer out', 'fee', 'tax'].includes(type)) return 6;

  if (typeMap) {
    const tDef = typeMap.get(type);
    if (tDef) {
      if (tDef.sharesImpact === 'increase') return 3;
      if (tDef.sharesImpact === 'decrease') return 5;
      if (tDef.cashImpact === 'increase') return 1;
      if (tDef.cashImpact === 'decrease') return 6;
    }
  }

  return 7;
}

export function normalizeDateKey(date: string | null | undefined): string {
  if (!date) return '';
  return date.length >= 10 ? date.slice(0, 10) : date;
}

export function sortTransactionsChronologically(
  transactions: Transaction[],
  typeMap?: Map<string, TransactionTypeDef>,
): Transaction[] {
  return [...transactions].sort((a, b) => {
    const dateDiff = normalizeDateKey(a.date).localeCompare(normalizeDateKey(b.date));
    if (dateDiff !== 0) return dateDiff;

    const cmpType = getChronologicalOrder(a, typeMap) - getChronologicalOrder(b, typeMap);
    if (cmpType !== 0) return cmpType;

    // Deterministic tie-breaker
    return (a.id || '').localeCompare(b.id || '');
  });
}
