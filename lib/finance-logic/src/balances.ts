import { Transaction, TransactionTypeDef } from './types';

export function calculateRunningBalances(
  chronologicalTxs: Transaction[], 
  typeMap?: Map<string, TransactionTypeDef>,
  initialBalances: Record<string, number> = {}
): Record<string, number> {
  const balances = { ...initialBalances };

  for (const t of chronologicalTxs) {
    const type = t.type.toLowerCase();
    const hasSharesAndPrice = t.shares && (t.pricePerShare != null || t.price != null);
    const amt = (hasSharesAndPrice && (type === 'buy' || type === 'sell'))
      ? Math.abs(t.shares! * (t.pricePerShare != null ? t.pricePerShare : t.price!)!)
      : Math.abs(t.amount || 0);
    const c = Math.abs(t.commission || 0);
    
    if (balances[t.currency] === undefined) balances[t.currency] = 0;
    
    const tDef = typeMap ? typeMap.get(type) : undefined;
    
    if (type === 'currency_conversion' || type === 'currency conversion') {
      balances[t.currency] -= (amt + c);
      if (t.targetCurrency) {
        if (balances[t.targetCurrency] === undefined) balances[t.targetCurrency] = 0;
        balances[t.targetCurrency] += Math.abs(t.targetAmount || 0);
      }
    } else if (tDef) {
      if (tDef.cashImpact === 'increase') {
        balances[t.currency] += (amt - c);
      } else if (tDef.cashImpact === 'decrease') {
        balances[t.currency] -= (amt + c);
      } else {
        balances[t.currency] -= c;
      }
    } else {
      // Fallback if no typeMap provided
      if (['deposit', 'contribution', 'transfer in', 'dividend', 'interest', 'capital gain distribution', 'cash', 'return of capital', 'stock lending'].includes(type)) {
        balances[t.currency] += (amt - c);
      } else if (['withdrawal', 'transfer out', 'fee', 'tax', 'buy', 'reinvested dividend'].includes(type)) {
        balances[t.currency] -= (amt + c);
      } else if (type === 'sell') {
        balances[t.currency] += (amt - c);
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
