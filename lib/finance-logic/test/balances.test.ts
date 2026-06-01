/**
 * Test: calculateRunningBalances commission handling
 * Reproduces the exact scenario from the user's data:
 *   1) Contribution $2850 → balance 4655.23 (given prior balance of 1805.23)
 *   2) Buy $516.70 with $29 commission → balance should be 4109.53 (not 4138.53)
 */

import { calculateRunningBalances } from '../src/balances';
import type { Transaction, TransactionTypeDef } from '../src/types';

// Build the typeMap exactly as the frontend does
const typeDefs: TransactionTypeDef[] = [
  { id: '1', name: 'Contribution', cashImpact: 'increase', costBasisImpact: 'none', sharesImpact: 'none', isSystem: true },
  { id: '2', name: 'Buy', cashImpact: 'decrease', costBasisImpact: 'increase', sharesImpact: 'increase', isSystem: true },
  { id: '3', name: 'Sell', cashImpact: 'increase', costBasisImpact: 'decrease', sharesImpact: 'decrease', isSystem: true },
  { id: '4', name: 'Dividend', cashImpact: 'increase', costBasisImpact: 'none', sharesImpact: 'none', isSystem: true },
];

const typeMap = new Map(typeDefs.map(t => [t.name.toLowerCase(), t]));

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: crypto.randomUUID(),
    accountId: 'acc1',
    date: '2001-01-01',
    type: 'Contribution',
    amount: 0,
    currency: 'CAD',
    ...overrides,
  };
}

// ---- Test 1: Buy with commission (typeMap present) ----
console.log('=== Test 1: Buy with commission (typeMap present) ===');
let balances: Record<string, number> = { CAD: 4655.23 };
const buyTx = makeTx({ type: 'Buy', amount: 516.7, commission: 29, date: '2001-02-12' });

console.log('  Input balance:', balances);
console.log('  Transaction:', { type: buyTx.type, amount: buyTx.amount, commission: buyTx.commission });
console.log('  typeMap has "buy":', typeMap.has('buy'));
console.log('  tDef:', typeMap.get('buy'));

balances = calculateRunningBalances([buyTx], typeMap, balances);
console.log('  Output balance:', balances);
console.log('  Expected: 4109.53, Got:', balances['CAD']?.toFixed(2));
console.log('  PASS:', Math.abs(balances['CAD'] - 4109.53) < 0.01 ? '✅' : '❌');

// ---- Test 2: Buy with commission (NO typeMap - fallback) ----
console.log('\n=== Test 2: Buy with commission (NO typeMap - fallback) ===');
let balances2: Record<string, number> = { CAD: 4655.23 };
balances2 = calculateRunningBalances([buyTx], undefined, balances2);
console.log('  Output balance:', balances2);
console.log('  Expected: 4109.53, Got:', balances2['CAD']?.toFixed(2));
console.log('  PASS:', Math.abs(balances2['CAD'] - 4109.53) < 0.01 ? '✅' : '❌');

// ---- Test 3: Sell with commission (typeMap present) ----
console.log('\n=== Test 3: Sell with commission (typeMap present) ===');
let balances3: Record<string, number> = { CAD: 42615.69 };
const sellTx = makeTx({ type: 'Sell', amount: 118790.01, commission: 81, date: '2021-04-15' });
balances3 = calculateRunningBalances([sellTx], typeMap, balances3);
console.log('  Output balance:', balances3);
console.log('  Expected: 161324.70, Got:', balances3['CAD']?.toFixed(2));
console.log('  PASS:', Math.abs(balances3['CAD'] - 161324.70) < 0.01 ? '✅' : '❌');

// ---- Test 4: Sell with commission (NO typeMap - fallback) ----
console.log('\n=== Test 4: Sell with commission (NO typeMap - fallback) ===');
let balances4: Record<string, number> = { CAD: 42615.69 };
balances4 = calculateRunningBalances([sellTx], undefined, balances4);
console.log('  Output balance:', balances4);
console.log('  Expected: 161324.70, Got:', balances4['CAD']?.toFixed(2));
console.log('  PASS:', Math.abs(balances4['CAD'] - 161324.70) < 0.01 ? '✅' : '❌');

// ---- Test 5: Contribution then Buy sequence ----
console.log('\n=== Test 5: Full sequence - Contribution then Buy ===');
let balances5: Record<string, number> = { CAD: 1805.23 };
const contribTx = makeTx({ type: 'Contribution', amount: 2850, date: '2001-02-06' });
balances5 = calculateRunningBalances([contribTx], typeMap, balances5);
console.log('  After Contribution:', balances5['CAD']?.toFixed(2), '(expected 4655.23)');
balances5 = calculateRunningBalances([buyTx], typeMap, balances5);
console.log('  After Buy:', balances5['CAD']?.toFixed(2), '(expected 4109.53)');
console.log('  PASS:', Math.abs(balances5['CAD'] - 4109.53) < 0.01 ? '✅' : '❌');

// ---- Test 6: Check if commission=0 or undefined changes behavior ----
console.log('\n=== Test 6: Buy with commission=0 vs undefined ===');
let b6a: Record<string, number> = { CAD: 1000 };
const buyNoComm = makeTx({ type: 'Buy', amount: 100, commission: 0 });
b6a = calculateRunningBalances([buyNoComm], typeMap, b6a);
console.log('  commission=0 → balance:', b6a['CAD']?.toFixed(2), '(expected 900.00)');

let b6b: Record<string, number> = { CAD: 1000 };
const buyNullComm = makeTx({ type: 'Buy', amount: 100, commission: undefined });
b6b = calculateRunningBalances([buyNullComm], typeMap, b6b);
console.log('  commission=undefined → balance:', b6b['CAD']?.toFixed(2), '(expected 900.00)');

let b6c: Record<string, number> = { CAD: 1000 };
const buyNullComm2 = makeTx({ type: 'Buy', amount: 100, commission: null });
b6c = calculateRunningBalances([buyNullComm2 as any], typeMap, b6c);
console.log('  commission=null → balance:', b6c['CAD']?.toFixed(2), '(expected 900.00)');

console.log('\n=== All tests complete ===');
