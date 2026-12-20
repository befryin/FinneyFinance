import assert from 'node:assert/strict';
import {
  calculateRealizedGainsPerSell,
  computeLots,
  partitionTransactionsByTaxPool,
  isTaxableAccountType,
} from '../src/tax';
import type { Transaction, TransactionTypeDef } from '../src/types';

const typeDefs: TransactionTypeDef[] = [
  { id: '1', name: 'Buy', cashImpact: 'decrease', costBasisImpact: 'increase', sharesImpact: 'increase', isSystem: true },
  { id: '2', name: 'Sell', cashImpact: 'increase', costBasisImpact: 'decrease', sharesImpact: 'decrease', isSystem: true },
  { id: '3', name: 'Return of Capital', cashImpact: 'none', costBasisImpact: 'decrease', sharesImpact: 'none', isSystem: true },
  { id: '4', name: 'Reinvested Dividend', cashImpact: 'none', costBasisImpact: 'increase', sharesImpact: 'increase', isSystem: true },
  { id: '5', name: 'Reinvested Capital Gain', cashImpact: 'none', costBasisImpact: 'increase', sharesImpact: 'none', isSystem: true },
  { id: '6', name: 'Stock Split', cashImpact: 'none', costBasisImpact: 'none', sharesImpact: 'increase', isSystem: true },
];
const typeMap = new Map(typeDefs.map(t => [t.name.toLowerCase(), t]));

console.log('--- Starting CRA Tax & Superficial Loss Tests ---');

// 1. CRA ITA s. 54 Full Superficial Loss Denial + ACB Add-Back
{
  const txs: Transaction[] = [
    // Buy 100 @ $100 = $10,000 ACB
    { id: 'b1', accountId: 'nr1', securityId: 's1', date: '2025-01-10', type: 'Buy', shares: 100, pricePerShare: 100, amount: 10000, currency: 'CAD' },
    // Sell 100 @ $80 = $8,000 -> raw loss = -$2,000
    { id: 's1', accountId: 'nr1', securityId: 's1', date: '2025-06-01', type: 'Sell', shares: 100, pricePerShare: 80, amount: 8000, currency: 'CAD' },
    // Rebuy 100 @ $82 within 30 days (June 15) and hold past July 1 -> 100% superficial loss denied!
    { id: 'b2', accountId: 'nr1', securityId: 's1', date: '2025-06-15', type: 'Buy', shares: 100, pricePerShare: 82, amount: 8200, currency: 'CAD' },
    // Later sell all 100 @ $110 on Oct 1 -> ACB should be $8,200 + $2,000 denied loss = $10,200 => gain = $800
    { id: 's2', accountId: 'nr1', securityId: 's1', date: '2025-10-01', type: 'Sell', shares: 100, pricePerShare: 110, amount: 11000, currency: 'CAD' },
  ];
  const rows = calculateRealizedGainsPerSell(txs, 's1', 'XEQT.TO', typeMap);
  assert.equal(rows.length, 2);
  assert.ok(Math.abs(rows[0]!.gain) < 1e-6, `Expected full superficial loss denial (gain=0), got ${rows[0]!.gain}`);
  assert.ok(Math.abs((rows[0]!.superficialLossDenied || 0) - 2000) < 1e-6);
  assert.ok(Math.abs(rows[1]!.acbRemoved - 10200) < 1e-6, `Denied loss must be added back to ACB ($10,200), got ${rows[1]!.acbRemoved}`);
  assert.ok(Math.abs(rows[1]!.gain - 800) < 1e-6, `Final gain must be $800, got ${rows[1]!.gain}`);
  console.log('✓ CRA 61-day full superficial loss denial & ACB add-back passed');
}

// 2. CRA Proportional Superficial Loss Denial (partial rebuy: sell 100, rebuy 40 => 40% denied, 60% allowed)
{
  const txs: Transaction[] = [
    { id: 'b1', accountId: 'nr1', securityId: 's1', date: '2025-01-10', type: 'Buy', shares: 100, pricePerShare: 100, amount: 10000, currency: 'CAD' },
    { id: 's1', accountId: 'nr1', securityId: 's1', date: '2025-06-01', type: 'Sell', shares: 100, pricePerShare: 80, amount: 8000, currency: 'CAD' },
    { id: 'b2', accountId: 'nr1', securityId: 's1', date: '2025-06-10', type: 'Buy', shares: 40, pricePerShare: 80, amount: 3200, currency: 'CAD' },
  ];
  const rows = calculateRealizedGainsPerSell(txs, 's1', 'XEQT.TO', typeMap);
  assert.equal(rows.length, 1);
  // Raw loss = -$2,000; 40/100 denied = $800; allowed loss = -$1,200
  assert.ok(Math.abs((rows[0]!.superficialLossDenied || 0) - 800) < 1e-6);
  assert.ok(Math.abs(rows[0]!.gain - (-1200)) < 1e-6);
  console.log('✓ CRA proportional superficial loss denial passed');
}

// 3. No superficial loss denial if position is completely exited before day +30
{
  const txs: Transaction[] = [
    { id: 'b1', accountId: 'nr1', securityId: 's1', date: '2025-05-20', type: 'Buy', shares: 100, pricePerShare: 100, amount: 10000, currency: 'CAD' },
    // Sell all 100 at a loss on June 1 (bought within prior 30d, BUT 0 shares remain held at July 1!)
    { id: 's1', accountId: 'nr1', securityId: 's1', date: '2025-06-01', type: 'Sell', shares: 100, pricePerShare: 80, amount: 8000, currency: 'CAD' },
  ];
  const rows = calculateRealizedGainsPerSell(txs, 's1', 'XEQT.TO', typeMap);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.superficialLossDenied, undefined);
  assert.equal(rows[0]!.gain, -2000, 'Complete exit with 0 shares held at day +30 is NOT a superficial loss');
  console.log('✓ Complete exit within 30 days (not superficial) passed');
}

// 4. CRA ITA s. 40(3): Excess Return of Capital creates deemed capital gain & floors ACB at $0
{
  const txs: Transaction[] = [
    { id: 'b1', accountId: 'nr1', securityId: 's1', date: '2025-01-01', type: 'Buy', shares: 10, pricePerShare: 10, amount: 100, currency: 'CAD' },
    { id: 'roc1', accountId: 'nr1', securityId: 's1', date: '2025-12-31', type: 'Return of Capital', amount: 140, currency: 'CAD' },
    { id: 's1', accountId: 'nr1', securityId: 's1', date: '2026-02-01', type: 'Sell', shares: 10, pricePerShare: 12, amount: 120, currency: 'CAD' },
  ];
  const rows = calculateRealizedGainsPerSell(txs, 's1', 'REIT.TO', typeMap);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]!.isDeemedRocGain, true);
  assert.equal(rows[0]!.gain, 40, 'Excess ROC of $40 above $100 ACB must be realized as deemed capital gain');
  assert.equal(rows[1]!.acbRemoved, 0, 'ACB after excess ROC must be $0');
  assert.equal(rows[1]!.gain, 120, 'Subsequent sale at $120 with $0 ACB has $120 gain');
  console.log('✓ ITA s. 40(3) ROC deemed capital gain passed');
}

// 5. Tax pool partitioning: excludes registered accounts, pools personal Non-Registered, isolates Corporate
{
  assert.equal(isTaxableAccountType('TFSA'), false);
  assert.equal(isTaxableAccountType('RRSP'), false);
  assert.equal(isTaxableAccountType('RESP'), false);
  assert.equal(isTaxableAccountType('FHSA'), false);
  assert.equal(isTaxableAccountType('LIRA'), false);
  assert.equal(isTaxableAccountType('Non-Registered'), true);
  assert.equal(isTaxableAccountType('Corporate'), true);

  const accounts = [
    { id: 'tfsa', type: 'TFSA', ownership: 'Individual' },
    { id: 'nr1', type: 'Non-Registered', ownership: 'Individual' },
    { id: 'nr2', type: 'Non-Registered', ownership: 'Individual' },
    { id: 'corp', type: 'Non-Registered', ownership: 'Corporate' },
  ];
  const txs: Transaction[] = [
    { id: 't1', accountId: 'tfsa', securityId: 's1', date: '2025-01-01', type: 'Buy', shares: 100, pricePerShare: 50, amount: 5000, currency: 'CAD' },
    { id: 't2', accountId: 'nr1', securityId: 's1', date: '2025-01-01', type: 'Buy', shares: 10, pricePerShare: 100, amount: 1000, currency: 'CAD' },
    { id: 't3', accountId: 'nr2', securityId: 's1', date: '2025-02-01', type: 'Buy', shares: 10, pricePerShare: 120, amount: 1200, currency: 'CAD' },
    { id: 't4', accountId: 'corp', securityId: 's1', date: '2025-01-01', type: 'Buy', shares: 10, pricePerShare: 200, amount: 2000, currency: 'CAD' },
  ];
  const pools = partitionTransactionsByTaxPool(txs, accounts);
  assert.equal(pools.size, 2, 'Should produce 2 pools: personal Individual + Corporate (TFSA excluded)');
  assert.equal(pools.get('personal:individual')?.transactions.length, 2, 'Personal nr1 + nr2 pooled together');
  assert.equal(pools.get('corp:corporate')?.transactions.length, 1, 'Corporate isolated in its own pool');
  console.log('✓ CRA tax-entity ACB pooling & registered exclusion passed');
}

// 6. Oversell capping & negative input normalization in calculateRealizedGainsPerSell & computeLots
{
  const txs: Transaction[] = [
    { id: 'b1', accountId: 'nr1', securityId: 's1', date: '2025-01-01', type: 'Buy', shares: 10, pricePerShare: 50, amount: -500, commission: -5, currency: 'CAD' },
    { id: 's1', accountId: 'nr1', securityId: 's1', date: '2025-02-01', type: 'Sell', shares: -15, pricePerShare: 60, amount: 900, commission: -10, currency: 'CAD' },
  ];
  const rows = calculateRealizedGainsPerSell(txs, 's1', 'ABC', typeMap);
  assert.equal(rows.length, 1);
  // Capped to 10 held shares: ACB removed = 505 (never > bookValue)
  assert.ok(Math.abs(rows[0]!.acbRemoved - 505) < 1e-6);

  const { openLots, disposals } = computeLots(txs, 's1', 'ABC', typeMap);
  assert.equal(openLots.length, 0);
  assert.equal(disposals.length, 1);
  assert.equal(disposals[0]!.sharesSold, 10);
  console.log('✓ Oversell capping & negative sign normalization passed');
}

console.log('--- ALL TAX & SUPERFICIAL LOSS TESTS PASSED SUCCESSFULLY ---');
