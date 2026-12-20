import type { Transaction, TransactionTypeDef } from './types';

function isInKindSecurityTransfer(t: Transaction, type: string): boolean {
  return (
    (type === 'transfer in' || type === 'transfer out') &&
    Boolean(t.securityId) &&
    Math.abs(t.shares || 0) > 0
  );
}

export function calculateRunningBalances(
  chronologicalTxs: Transaction[],
  typeMap?: Map<string, TransactionTypeDef>,
  initialBalances: Record<string, number> = {},
): Record<string, number> {
  const balances: Record<string, number> = {};
  for (const [k, v] of Object.entries(initialBalances)) {
    const ccy = (k || 'CAD').toUpperCase();
    balances[ccy] = (balances[ccy] || 0) + (Number(v) || 0);
  }

  for (const t of chronologicalTxs) {
    const type = (t.type || '').toLowerCase();
    const ccy = (t.currency || 'CAD').toUpperCase();
    const hasSharesAndPrice = t.shares && (t.pricePerShare != null || t.price != null);
    const amt = (hasSharesAndPrice && (type === 'buy' || type === 'sell'))
      ? Math.abs(t.shares! * (t.pricePerShare != null ? t.pricePerShare : t.price!)!)
      : Math.abs(t.amount || 0);
    const c = Math.abs(t.commission || 0);

    if (balances[ccy] === undefined) balances[ccy] = 0;

    // Preserve signed cash adjustments (negative Cash decreases balance)
    if (type === 'cash') {
      const signedAmt = Number(t.amount || 0);
      balances[ccy] += signedAmt - c;
    } else if (isInKindSecurityTransfer(t, type)) {
      // In-kind security transfers move shares, not cash (only deduct commission if any)
      balances[ccy] -= c;
    } else if (type === 'currency_conversion' || type === 'currency conversion') {
      balances[ccy] -= amt + c;
      if (t.targetCurrency) {
        const targetCcy = t.targetCurrency.toUpperCase();
        if (balances[targetCcy] === undefined) balances[targetCcy] = 0;
        balances[targetCcy] += Math.abs(t.targetAmount || 0);
      }
    } else {
      const tDef = typeMap ? typeMap.get(type) : undefined;
      if (tDef) {
        if (tDef.cashImpact === 'increase') {
          balances[ccy] += amt - c;
        } else if (tDef.cashImpact === 'decrease') {
          balances[ccy] -= amt + c;
        } else {
          balances[ccy] -= c;
        }
      } else {
        // Fallback when no typeMap is provided (aligned with seedTransactionTypes)
        if ([
          'deposit',
          'contribution',
          'transfer in',
          'dividend',
          'interest',
          'capital gain distribution',
          'stock lending',
        ].includes(type)) {
          balances[ccy] += amt - c;
        } else if (['withdrawal', 'transfer out', 'fee', 'tax', 'buy'].includes(type)) {
          balances[ccy] -= amt + c;
        } else if (type === 'sell') {
          balances[ccy] += amt - c;
        } else if (['reinvested dividend', 'reinvested capital gain', 'return of capital', 'stock split', 'split'].includes(type)) {
          balances[ccy] -= c;
        }
      }
    }

    for (const curr of Object.keys(balances)) {
      balances[curr] = Math.round((balances[curr] + Number.EPSILON) * 100) / 100;
    }
  }

  for (const curr of Object.keys(balances)) {
    balances[curr] = Math.round((balances[curr] + Number.EPSILON) * 100) / 100;
  }

  return balances;
}
