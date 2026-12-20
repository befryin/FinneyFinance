import assert from 'node:assert/strict';
import { sortTransactionsChronologically } from '../src/sorting';
import { calculateHoldings } from '../src/holdings';
import type { Transaction, TransactionTypeDef } from '../src/types';

const typeDefs: TransactionTypeDef[] = [
  { id: '1', name: 'Buy', cashImpact: 'decrease', costBasisImpact: 'increase', sharesImpact: 'increase', isSystem: true },
  { id: '2', name: 'Sell', cashImpact: 'increase', costBasisImpact: 'decrease', sharesImpact: 'decrease', isSystem: true },
  { id: '3', name: 'Return of Capital', cashImpact: 'none', costBasisImpact: 'decrease', sharesImpact: 'none', isSystem: true },
  { id: '4', name: 'Reinvested Dividend', cashImpact: 'none', costBasisImpact: 'increase', sharesImpact: 'increase', isSystem: true },
  { id: '5', name: 'Stock Split', cashImpact: 'none', costBasisImpact: 'none', sharesImpact: 'increase', isSystem: true },
  { id: '6', name: 'Deposit', cashImpact: 'increase', costBasisImpact: 'none', sharesImpact: 'none', isSystem: true },
  { id: '7', name: 'Transfer In', cashImpact: 'increase', costBasisImpact: 'none', sharesImpact: 'none', isSystem: true },
  { id: '8', name: 'Transfer Out', cashImpact: 'decrease', costBasisImpact: 'none', sharesImpact: 'none', isSystem: true },
];
const typeMap = new Map(typeDefs.map(t => [t.name.toLowerCase(), t]));

console.log('--- Starting Sorting & Holdings Tests ---');

// 1. Same-day Buy + Sell must process Buy BEFORE Sell (even with mixed ISO timestamps)
{
  const txs: Transaction[] = [
    { id: 'sell-1', accountId: 'a1', securityId: 's1', date: '2025-05-01', type: 'Sell', shares: 10, pricePerShare: 110, amount: 1100, currency: 'CAD' },
    { id: 'buy-1', accountId: 'a1', securityId: 's1', date: '2025-05-01T14:30:00Z', type: 'Buy', shares: 10, pricePerShare: 100, amount: 1000, currency: 'CAD' },
  ];
  const sorted = sortTransactionsChronologically(txs, typeMap);
  assert.equal(sorted[0]!.id, 'buy-1', 'Same-day Buy must sort before Sell');
  assert.equal(sorted[1]!.id, 'sell-1');

  const holdings = calculateHoldings(txs, 'a1', typeMap);
  assert.equal(holdings.length, 0, 'Same-day Buy 10 + Sell 10 must leave 0 phantom shares');
  console.log('✓ Same-day Buy + Sell ordering & zero phantom shares passed');
}

// 2. Same-day Stock Split + Buy must process Split BEFORE Buy (never doubling newly bought shares)
{
  const txs: Transaction[] = [
    { id: 'buy-0', accountId: 'a1', securityId: 's1', date: '2025-01-01', type: 'Buy', shares: 10, pricePerShare: 100, amount: 1000, currency: 'CAD' },
    { id: 'buy-1', accountId: 'a1', securityId: 's1', date: '2025-06-01', type: 'Buy', shares: 5, pricePerShare: 50, amount: 250, currency: 'CAD' },
    { id: 'split-1', accountId: 'a1', securityId: 's1', date: '2025-06-01', type: 'Stock Split', splitRatio: 2, amount: 0, currency: 'CAD' },
  ];
  const holdings = calculateHoldings(txs, 'a1', typeMap);
  assert.equal(holdings.length, 1);
  // 10 * 2 (split) + 5 (post-split buy) = 25 shares; cost = 1000 + 250 = 1250 => avg = 50
  assert.equal(holdings[0]!.shares, 25);
  assert.equal(holdings[0]!.averageCost, 50);
  console.log('✓ Same-day Stock Split before Buy passed');
}

// 3. Reverse split (splitRatio = 0.25 -> 1-for-4 consolidation)
{
  const txs: Transaction[] = [
    { id: 'b1', accountId: 'a1', securityId: 's1', date: '2025-01-01', type: 'Buy', shares: 100, pricePerShare: 5, amount: 500, currency: 'CAD' },
    { id: 'sp1', accountId: 'a1', securityId: 's1', date: '2025-02-01', type: 'Stock Split', splitRatio: 0.25, amount: 0, currency: 'CAD' },
  ];
  const holdings = calculateHoldings(txs, 'a1', typeMap);
  assert.equal(holdings[0]!.shares, 25);
  assert.equal(holdings[0]!.averageCost, 20);
  console.log('✓ Reverse stock split passed');
}

// 4. ROC exceeding costBase floors averageCost at $0 (never negative ACB)
{
  const txs: Transaction[] = [
    { id: 'b1', accountId: 'a1', securityId: 's1', date: '2025-01-01', type: 'Buy', shares: 10, pricePerShare: 10, amount: 100, currency: 'CAD' },
    { id: 'roc1', accountId: 'a1', securityId: 's1', date: '2025-12-31', type: 'Return of Capital', amount: 150, currency: 'CAD' },
  ];
  const holdings = calculateHoldings(txs, 'a1', typeMap);
  assert.equal(holdings[0]!.shares, 10);
  assert.equal(holdings[0]!.averageCost, 0, 'ROC must never create negative ACB');
  console.log('✓ ROC ACB floor at $0 passed');
}

// 5. In-kind security Transfer In & Transfer Out preserve shares and proportional ACB
{
  const txs: Transaction[] = [
    { id: 'ti1', accountId: 'a1', securityId: 's1', date: '2025-01-01', type: 'Transfer In', shares: 20, amount: 2000, currency: 'CAD' },
    { id: 'to1', accountId: 'a1', securityId: 's1', date: '2025-03-01', type: 'Transfer Out', shares: 5, amount: 500, currency: 'CAD' },
  ];
  const holdings = calculateHoldings(txs, 'a1', typeMap);
  assert.equal(holdings.length, 1);
  assert.equal(holdings[0]!.shares, 15);
  assert.equal(holdings[0]!.averageCost, 100);
  console.log('✓ In-kind security Transfer In/Out passed');
}

console.log('--- ALL SORTING & HOLDINGS TESTS PASSED SUCCESSFULLY ---');
