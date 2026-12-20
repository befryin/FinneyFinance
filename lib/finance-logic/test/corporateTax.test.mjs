import assert from 'node:assert';
import {
  calculateCcpcInvestmentTax,
  CCPC_PROVINCE_RATES,
  RDTOH_ADDITION_RATE,
  DIVIDEND_REFUND_RATE,
  DIVIDEND_TO_REFUND_FACTOR,
} from '../src/corporateTax.ts';

// Test 1: Standard Ontario capital gain flow-through
const onRates = CCPC_PROVINCE_RATES['ON'];
const results = calculateCcpcInvestmentTax({
  capitalGain: 1000,
  proceeds: 3000,
  acbRemoved: 2000,
  corporateAiiRate: onRates.corporateAiiRate, // 50.17%
  personalNonEligibleDivRate: onRates.personalNonEligibleDivRate, // 47.74%
  personalEligibleDivRate: onRates.personalEligibleDivRate, // 39.34%
  personalCapitalGainsRate: 53.53,
});

console.log('--- Test 1: Standard Ontario CCPC Capital Gain ($1,000) ---');
console.log('Capital Dividend (CDA addition):', results.cdaAddition);
assert.strictEqual(results.cdaAddition, 500, 'CDA addition must be exactly 50% ($500)');
assert.strictEqual(results.taxableCapitalGain, 500, 'Taxable capital gain must be 50% ($500)');

console.log('Upfront Corporate Tax (50.17% on $500):', results.corporateTaxPayable.toFixed(2));
assert.ok(Math.abs(results.corporateTaxPayable - 250.85) < 0.01, 'Upfront corp tax should be ~$250.85');

console.log('Refundable Tax (nRDTOH @ 30.67% on $500):', results.refundableTaxAddition.toFixed(2));
assert.ok(Math.abs(results.refundableTaxAddition - 153.33) < 0.1, 'nRDTOH addition should be ~$153.33');

console.log('Permanent Corp Tax (19.5% on $500):', results.permanentCorporateTax.toFixed(2));
assert.ok(Math.abs(results.permanentCorporateTax - 97.52) < 0.1, 'Permanent corp tax should be ~$97.52');

console.log('Min Non-Eligible Dividend to release nRDTOH:', results.minNonEligibleDividendForNewRdtoh.toFixed(2));
assert.ok(Math.abs(results.minNonEligibleDividendForNewRdtoh - 400.0) < 0.5, 'Min non-eligible dividend should be ~$400');

console.log('Personal Tax on Non-Eligible Dividend (47.74%):', results.flowThrough.shareholderNonEligibleDivTax.toFixed(2));
assert.ok(Math.abs(results.flowThrough.shareholderNonEligibleDivTax - 190.96) < 0.5, 'Shareholder personal tax should be ~$190.96');

console.log('Total Cash Received by Shareholder:', results.flowThrough.netProceedsAfterAllTaxes.toFixed(2));
// ACB ($2,000) + CDA ($500) + Net Non-Eligible Dividend ($400 - $190.96 = $209.04) = $2,709.04
assert.ok(Math.abs(results.flowThrough.netProceedsAfterAllTaxes - 2709.04) < 1.0, 'Net cash should be ~$2,709.04');

console.log('Personal Direct Ownership Net Proceeds:', results.personalComparison.personalNetProceeds.toFixed(2));
// Proceeds ($3,000) - Tax ($500 * 53.53% = $267.65) = $2,732.35
assert.ok(Math.abs(results.personalComparison.personalNetProceeds - 2732.35) < 1.0, 'Personal net proceeds should be ~$2,732.35');

console.log('Integration Slippage:', results.personalComparison.integrationCostOrSavings.toFixed(2));
// $2,732.35 - $2,709.04 = ~$23.31 on $1,000 gain (~2.33% standard integration slippage)
assert.ok(results.personalComparison.integrationCostOrSavings > 0, 'Integration slippage should be positive for Ontario passive investment income');

// Test 2: Pre-existing eRDTOH and GRIP
console.log('\n--- Test 2: Existing eRDTOH ($383.33) and GRIP ($1,000) ---');
const resultsWithGrip = calculateCcpcInvestmentTax({
  capitalGain: 1000,
  proceeds: 3000,
  acbRemoved: 2000,
  corporateAiiRate: onRates.corporateAiiRate,
  personalNonEligibleDivRate: onRates.personalNonEligibleDivRate,
  personalEligibleDivRate: onRates.personalEligibleDivRate,
  personalCapitalGainsRate: 53.53,
  existingERdtoh: 383.33,
  existingGrip: 1000,
});
console.log('Eligible Dividend Paid (from GRIP):', resultsWithGrip.flowThrough.eligibleDividendPaid.toFixed(2));
assert.ok(Math.abs(resultsWithGrip.flowThrough.eligibleDividendPaid - 1000.0) < 1.0, 'Eligible dividend should release ~$1,000 based on eRDTOH / (115/300)');

// Verify pre-existing GRIP/eRDTOH does NOT pollute trade-level effective tax rate above 100%
assert.ok(
  resultsWithGrip.flowThrough.effectiveCombinedTaxRateOnGain < 50 && resultsWithGrip.flowThrough.effectiveCombinedTaxRateOnGain > 20,
  `Trade effective tax rate must remain strictly trade-attributable (~28.85%), got ${resultsWithGrip.flowThrough.effectiveCombinedTaxRateOnGain}`,
);

// Test 3: Exact statutory CRA fractions (92/300 and 115/300)
assert.strictEqual(RDTOH_ADDITION_RATE, 92 / 300, 'RDTOH addition rate must be exact 92/300');
assert.strictEqual(DIVIDEND_REFUND_RATE, 115 / 300, 'Dividend refund rate must be exact 115/300');

// Test 4: Capital loss reduces CDA (negative cdaAddition) and produces $0 corporate tax
const lossRes = calculateCcpcInvestmentTax({
  capitalGain: -1000,
  proceeds: 1000,
  acbRemoved: 2000,
  corporateAiiRate: onRates.corporateAiiRate,
  personalNonEligibleDivRate: onRates.personalNonEligibleDivRate,
  personalEligibleDivRate: onRates.personalEligibleDivRate,
  personalCapitalGainsRate: 53.53,
});
assert.strictEqual(lossRes.cdaAddition, -500, 'Capital loss must reduce CDA by 50% (-$500)');
assert.strictEqual(lossRes.corporateTaxPayable, 0);
assert.strictEqual(lossRes.flowThrough.capitalDividend, 0);

// Test 5: corporateCashRetainedAfterRefund subtracts CDA dividend and ignores pre-existing nRDTOH
const retainedRes = calculateCcpcInvestmentTax({
  capitalGain: 1000,
  proceeds: 3000,
  acbRemoved: 2000,
  corporateAiiRate: onRates.corporateAiiRate,
  personalNonEligibleDivRate: onRates.personalNonEligibleDivRate,
  personalEligibleDivRate: onRates.personalEligibleDivRate,
  personalCapitalGainsRate: 53.53,
  existingNRdtoh: 5000,
  extractAcbTaxFree: false,
});
// Retained = 3000 - 250.85 (corp tax) - 500 (CDA) - 400 (non-elig div) + 153.33 (trade nRDTOH refund) = 2002.48
assert.ok(
  Math.abs(retainedRes.corporateCashRetainedAfterRefund - 2002.48) < 0.5,
  `Expected retained corporate cash ~$2002.48, got ${retainedRes.corporateCashRetainedAfterRefund}`,
);
assert.ok(
  Math.abs(retainedRes.flowThrough.totalCashReceivedByShareholder - 709.04) < 0.5,
  'When extractAcbTaxFree=false, shareholder cash should exclude $2,000 ACB principal',
);

console.log('\nAll corporate tax logic assertions passed successfully!');
