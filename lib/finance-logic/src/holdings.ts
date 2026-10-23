import { Holding, Transaction, TransactionTypeDef } from './types';
import { sortTransactionsChronologically } from './sorting';

export function calculateHoldings(
  transactions: Transaction[],
  accountId: string,
  typeMap: Map<string, TransactionTypeDef>
): Holding[] {
  // 1. Sort transactions chronologically
  const chronologicalTxs = sortTransactionsChronologically(transactions, typeMap);
  
  const holdingsMap = new Map<string, { shares: number, costBase: number }>();
  
  // 2. Iterate and build up Holdings
  for (const tx of chronologicalTxs) {
    if (!tx.securityId) continue;
    
    const typeDef = typeMap.get(tx.type.toLowerCase());
    if (!typeDef) continue;
    
    // Skip if there's no impact on shares or cost basis
    if (typeDef.sharesImpact === 'none' && typeDef.costBasisImpact === 'none') continue;

    const current = holdingsMap.get(tx.securityId) || { shares: 0, costBase: 0 };
    const shares = Math.abs(tx.shares || 0);
    const txType = tx.type.toLowerCase();
    const hasSharesAndPrice = tx.shares && (tx.pricePerShare != null || tx.price != null);
    const amount = (hasSharesAndPrice && (txType === 'buy' || txType === 'sell'))
      ? Math.abs(tx.shares! * (tx.pricePerShare != null ? tx.pricePerShare : tx.price!)!)
      : Math.abs(tx.amount || 0);

    // Handle explicit stock split ratio (e.g., 2-for-1 split => splitRatio = 2)
    if ((txType === 'stock split' || txType === 'split') && tx.splitRatio && tx.splitRatio > 0 && tx.splitRatio !== 1) {
      current.shares *= tx.splitRatio;
      holdingsMap.set(tx.securityId, current);
      continue;
    }

    // Apply share impacts
    if (typeDef.sharesImpact === 'increase') {
      current.shares += shares;
    } else if (typeDef.sharesImpact === 'decrease') {
      current.shares -= shares;
    }

    // Apply cost basis impacts
    if (typeDef.costBasisImpact === 'increase') {
      current.costBase += amount + Math.abs(tx.commission || 0);
    } else if (typeDef.costBasisImpact === 'decrease') {
      // If it's a Sell, the cost base is reduced proportionally based on average cost of shares sold
      if (tx.type.toLowerCase() === 'sell') {
        const prevShares = current.shares + shares; // current.shares was just reduced above
        if (prevShares > 0) {
          const avgCost = current.costBase / prevShares;
          current.costBase -= shares * avgCost;
        }
      } else {
        // Simple reduction (e.g. Return of Capital)
        current.costBase -= amount;
      }
    }

    // Floor at 0 for bounds safety
    if (current.shares < 1e-9) {
      current.shares = 0;
      current.costBase = 0;
    }

    holdingsMap.set(tx.securityId, current);
  }

  const result: Holding[] = [];
  for (const [secId, data] of holdingsMap.entries()) {
    if (data.shares > 0.0001) {
      result.push({
        id: '', // to be assigned by DB or caller
        accountId,
        securityId: secId,
        shares: data.shares,
        averageCost: data.costBase / data.shares
      });
    }
  }

  return result;
}
