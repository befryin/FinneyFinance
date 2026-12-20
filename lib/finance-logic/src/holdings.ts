import type { Holding, Transaction, TransactionTypeDef } from './types';
import { sortTransactionsChronologically } from './sorting';

export function calculateHoldings(
  transactions: Transaction[],
  accountId: string,
  typeMap: Map<string, TransactionTypeDef>,
): Holding[] {
  // 1. Sort transactions chronologically (Stock Split -> Inflows -> Buy/DRIP -> ROC -> Sell)
  const chronologicalTxs = sortTransactionsChronologically(transactions, typeMap);

  const holdingsMap = new Map<string, { shares: number; costBase: number }>();

  // 2. Iterate and build up Holdings
  for (const tx of chronologicalTxs) {
    if (!tx.securityId) continue;

    const txType = (tx.type || '').toLowerCase();
    const typeDef = typeMap.get(txType);
    const shares = Math.abs(tx.shares || 0);
    const hasSharesAndPrice = tx.shares && (tx.pricePerShare != null || tx.price != null);
    const amount = (hasSharesAndPrice && (txType === 'buy' || txType === 'sell'))
      ? Math.abs(tx.shares! * (tx.pricePerShare != null ? tx.pricePerShare : tx.price!)!)
      : Math.abs(tx.amount || 0);
    const commission = Math.abs(tx.commission || 0);

    const current = holdingsMap.get(tx.securityId) || { shares: 0, costBase: 0 };

    // Handle in-kind security transfers (Transfer In / Transfer Out with securityId + shares > 0)
    if ((txType === 'transfer in' || txType === 'transfer out') && shares > 0) {
      if (txType === 'transfer in') {
        current.shares += shares;
        current.costBase += amount + commission;
      } else {
        const prevShares = current.shares;
        const removedShares = Math.min(shares, prevShares);
        if (prevShares > 0 && removedShares > 0) {
          const avgCost = current.costBase / prevShares;
          current.shares = Math.max(0, prevShares - removedShares);
          current.costBase = Math.max(0, current.costBase - removedShares * avgCost);
        }
      }
      if (current.shares < 1e-9) {
        current.shares = 0;
        current.costBase = 0;
      }
      holdingsMap.set(tx.securityId, current);
      continue;
    }

    // Handle stock splits (both splitRatio and signed/unsigned share deltas, including reverse splits)
    if (txType === 'stock split' || txType === 'split') {
      if (tx.splitRatio && tx.splitRatio > 0 && tx.splitRatio !== 1) {
        current.shares *= tx.splitRatio;
      } else if (tx.shares && tx.shares !== 0) {
        const delta = typeDef?.sharesImpact === 'decrease' ? -Math.abs(tx.shares) : tx.shares;
        current.shares = Math.max(0, current.shares + delta);
      }
      if (current.shares < 1e-9) {
        current.shares = 0;
        current.costBase = 0;
      }
      holdingsMap.set(tx.securityId, current);
      continue;
    }

    if (!typeDef) continue;

    // Skip if there's no impact on shares or cost basis
    if (typeDef.sharesImpact === 'none' && typeDef.costBasisImpact === 'none') continue;

    const prevShares = current.shares;

    // Apply share impacts
    if (typeDef.sharesImpact === 'increase') {
      current.shares += shares;
    } else if (typeDef.sharesImpact === 'decrease') {
      current.shares = Math.max(0, current.shares - shares);
    }

    // Apply cost basis impacts
    if (typeDef.costBasisImpact === 'increase') {
      current.costBase += amount + commission;
    } else if (typeDef.costBasisImpact === 'decrease') {
      if (txType === 'sell' || typeDef.sharesImpact === 'decrease') {
        if (prevShares > 0) {
          const effectiveSold = Math.min(shares, prevShares);
          const avgCost = current.costBase / prevShares;
          current.costBase = Math.max(0, current.costBase - effectiveSold * avgCost);
        }
      } else {
        // Return of Capital: CRA ITA s. 40(3) — ACB floors at 0 (excess becomes a deemed capital gain)
        current.costBase = Math.max(0, current.costBase - amount);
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
        id: '',
        accountId,
        securityId: secId,
        shares: data.shares,
        averageCost: data.costBase / data.shares,
      });
    }
  }

  return result;
}
