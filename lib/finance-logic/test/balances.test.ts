import assert from 'node:assert/strict';
import { calculateRunningBalances } from '../src/balances';
import type { Transaction, TransactionTypeDef } from '../src/types';

const typeDefs: TransactionTypeDef[] = [
  { id: '1', name: 'Contribution', cashImpact: 'increase', costBasisImpact: 'none', sharesImpact: 'none', isSystem: true },
  { id: '2', name: 'Buy', cashImpact: 'decrease', costBasisImpact: 'increase', sharesImpact: 'increase', isSystem: true },
  { id: '3', name: 'Sell', cashImpact: 'increase', costBasisImpact: 'decrease', sharesImpact: 'decrease', isSystem: true },
  { id: '4', name: 'Dividend', cashImpact: 'increase', costBasisImpact: 'none', sharesImpact: 'none', isSystem: true },
  { id: '5', name: 'Reinvested Dividend', cashImpact: 'none', costBasisImpact: 'increase', sharesImpact: 'increase', isSystem: true },
  { id: '6', name: 'Return of Capital', cashImpact: 'none', costBasisImpact: 'decrease', sharesImpact: 'none', isSystem: true },
  { id: '7', name: 'Transfer In', cashImpact: 'increase', costBasisImpact: 'none', sharesImpact: 'none', isSystem: true },
  { id: '8', name: 'Transfer Out', cashImpact: 'decrease', costBasisImpact: 'none', sharesImpact: 'none', isSystem: true },
  { id: '9', name: 'Cash', cashImpact: 'increase', costBasisImpact: 'none', sharesImpact: 'none', isSystem: true },
];

const typeMap = new Map(typeDefs.map(t => [t.name.toLowerCase(), t]));

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: crypto.randomUUID(),
    accountId: 'acc1',
    date: '2025-01-01',
    type: 'Contribution',
    amount: 0,
    currency: 'CAD',
    ...overrides,
  };
}

console.log('--- Starting Running Balances Tests ---');

// 1. Buy with commission (with and without typeMap)
{
  const buyTx = makeTx({ type: 'Buy', amount: 516.7, commission: 29, date: '2025-02-12' });
  const b1 = calculateRunningBalances([buyTx], typeMap, { CAD: 4655.23 });
  assert.equal(b1.CAD, 4109.53, 'Buy with commission should deduct amount + commission');

  const b2 = calculateRunningBalances([buyTx], undefined, { CAD: 4655.23 });
  assert.equal(b2.CAD, 4109.53, 'Fallback Buy with commission should match typeMap');
  console.log('✓ Buy with commission tests passed');
}

// 2. Sell with commission (with and without typeMap)
{
  const sellTx = makeTx({ type: 'Sell', amount: 118790.01, commission: 81, date: '2025-04-15' });
  const b1 = calculateRunningBalances([sellTx], typeMap, { CAD: 42615.69 });
  assert.equal(b1.CAD, 161324.7, 'Sell with commission should add amount - commission');

  const b2 = calculateRunningBalances([sellTx], undefined, { CAD: 42615.69 });
  assert.equal(b2.CAD, 161324.7, 'Fallback Sell with commission should match typeMap');
  console.log('✓ Sell with commission tests passed');
}

// 3. Contribution then Buy sequence & zero/null commissions
{
  const contribTx = makeTx({ type: 'Contribution', amount: 2850, date: '2025-02-06' });
  const buyTx = makeTx({ type: 'Buy', amount: 516.7, commission: 29, date: '2025-02-12' });
  const b = calculateRunningBalances([contribTx, buyTx], typeMap, { CAD: 1805.23 });
  assert.equal(b.CAD, 4109.53);

  const bZero = calculateRunningBalances([makeTx({ type: 'Buy', amount: 100, commission: 0 })], typeMap, { CAD: 1000 });
  assert.equal(bZero.CAD, 900);
  const bNull = calculateRunningBalances([makeTx({ type: 'Buy', amount: 100, commission: null as any })], typeMap, { CAD: 1000 });
  assert.equal(bNull.CAD, 900);
  console.log('✓ Sequence and null/zero commission tests passed');
}

// 4. Signed Cash adjustments preserve negative sign
{
  const negCash = makeTx({ type: 'Cash', amount: -250.5, date: '2025-03-01' });
  const b = calculateRunningBalances([negCash], typeMap, { CAD: 1000 });
  assert.equal(b.CAD, 749.5, 'Negative Cash adjustment must reduce cash, not add');
  console.log('✓ Signed Cash adjustment test passed');
}

// 5. Fallback mode: Reinvested Dividend & ROC must NOT alter cash; in-kind security transfers must NOT alter cash
{
  const drip = makeTx({ type: 'Reinvested Dividend', securityId: 's1', shares: 2, amount: 100 });
  const roc = makeTx({ type: 'Return of Capital', securityId: 's1', amount: 50 });
  const inKindIn = makeTx({ type: 'Transfer In', securityId: 's1', shares: 10, amount: 500 });
  const inKindOut = makeTx({ type: 'Transfer Out', securityId: 's1', shares: 5, amount: 250, commission: 10 });
  const bNoMap = calculateRunningBalances([drip, roc, inKindIn, inKindOut], undefined, { cad: 1000 });
  assert.equal(bNoMap.CAD, 990, 'DRIP/ROC/in-kind transfers should only deduct explicit commission, with uppercase currency keys');

  const bWithMap = calculateRunningBalances([drip, roc, inKindIn, inKindOut], typeMap, { CAD: 1000 });
  assert.equal(bWithMap.CAD, 990);
  console.log('✓ DRIP, ROC, in-kind transfer, and currency case normalization tests passed');
}

// 6. Currency conversion
{
  const fx = makeTx({
    type: 'Currency Conversion',
    amount: 1400,
    commission: 10,
    currency: 'CAD',
    targetCurrency: 'usd',
    targetAmount: 1000,
  });
  const b = calculateRunningBalances([fx], typeMap, { CAD: 2000, USD: 0 });
  assert.equal(b.CAD, 590);
  assert.equal(b.USD, 1000);
  console.log('✓ Currency conversion test passed');
}

console.log('--- ALL BALANCES TESTS PASSED SUCCESSFULLY ---');
