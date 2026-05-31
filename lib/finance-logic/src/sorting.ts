import { Transaction, TransactionTypeDef } from './types';

export function getChronologicalOrder(t: Transaction, typeMap?: Map<string, TransactionTypeDef>): number {
  const type = t.type.toLowerCase();
  
  if (['deposit', 'contribution', 'transfer in', 'dividend', 'interest', 'return of capital', 'capital gain distribution', 'cash', 'stock lending'].includes(type)) {
    return 0;
  }
  if (type === 'sell') return 1;
  if (type === 'currency_conversion' || type === 'currency conversion') return 2;
  if (['buy', 'reinvested dividend'].includes(type)) return 3;
  if (['withdrawal', 'transfer out', 'fee', 'tax'].includes(type)) return 4;
  
  if (typeMap) {
    const tDef = typeMap.get(type);
    if (tDef) {
      if (tDef.cashImpact === 'increase') return 0;
      if (tDef.cashImpact === 'decrease') return 4;
    }
  }
  
  return 5;
}

export function sortTransactionsChronologically(
  transactions: Transaction[], 
  typeMap?: Map<string, TransactionTypeDef>
): Transaction[] {
  return [...transactions].sort((a, b) => {
    const dateDiff = a.date.localeCompare(b.date);
    if (dateDiff !== 0) return dateDiff;
    
    const cmpType = getChronologicalOrder(a, typeMap) - getChronologicalOrder(b, typeMap);
    if (cmpType !== 0) return cmpType;
    
    // Tie breaker is string comparison of ID to ensure stable deterministic sort
    return a.id.localeCompare(b.id);
  });
}
