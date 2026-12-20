import assert from "node:assert/strict";
import {
  calculateModifiedDietz,
  calculateTWR,
  calculateTrueTWR,
  annualizeReturn,
  xirr,
  calculateMWRR,
  buildXirrFlows,
  buildXirrFlowsForPeriod,
  calculateHoldingTotalReturn,
  calculatePeriodPortfolioReturn,
  getRequiredHistoricalSymbols,
} from "../src/returns.ts";

console.log("--- Starting Rigorous Return Calculation & GIPS Audit Tests ---");

function assertClose(actual, expected, tol, msg) {
  assert.ok(
    actual !== null && actual !== undefined && Math.abs(actual - expected) <= tol,
    `${msg}: expected ${expected} ± ${tol}, got ${actual}`,
  );
}

// =========================================================================
// 1. calculateModifiedDietz — standard, signed cash, internal transfers,
//    security-level dividends/commissions, negative-denominator guard
// =========================================================================
{
  const txs = [
    { id: "1", accountId: "a1", date: "2025-07-01", type: "Contribution", amount: 500, currency: "CAD" },
    // Out-of-range transaction should be ignored
    { id: "2", accountId: "a1", date: "2024-12-01", type: "Contribution", amount: 9999, currency: "CAD" },
  ];
  const r = calculateModifiedDietz(txs, 1000, 1650, "2025-01-01", "2026-01-01");
  // Expected: 150 / (1000 + 500 * 184/365) = 11.9803%
  assertClose(r, 11.9803, 0.005, "Modified Dietz mid-year contribution");

  // Negative withdrawal sign normalization & signed Cash adjustment
  const txs2 = [
    { id: "1", accountId: "a1", date: "2025-07-01", type: "Withdrawal", amount: -200, currency: "CAD" },
    { id: "2", accountId: "a1", date: "2025-07-01", type: "Cash", amount: -100, currency: "CAD" },
  ];
  // Net CF = -300, Gain = 850 - 1000 - (-300) = +150
  // Denom = 1000 - 300 * (184/365) = 848.7671 => 17.6727%
  const r2 = calculateModifiedDietz(txs2, 1000, 850, "2025-01-01", "2026-01-01");
  assertClose(r2, 17.6727, 0.005, "Modified Dietz withdrawal & signed Cash");

  // Internal transfer between two accounts INSIDE scope must be ignored
  const scope = new Set(["a1", "a2"]);
  const internalTxs = [
    { id: "t1", accountId: "a1", transferAccountId: "a2", date: "2025-03-01", type: "Transfer Out", amount: 5000, currency: "CAD" },
    // Delayed settlement 2 days later in a2
    { id: "t2", accountId: "a2", transferAccountId: "a1", date: "2025-03-03", type: "Transfer In", amount: 5000, currency: "CAD" },
  ];
  const rInternal = calculateModifiedDietz(internalTxs, 10000, 11000, "2025-01-01", "2026-01-01", {
    scopeAccountIds: scope,
  });
  // Exact 10.0% — zero distortion from internal transfer!
  assertClose(rInternal, 10.0, 1e-6, "Internal transfer excluded when both accounts in scope");

  // Single-account view (only a2 in scope): Transfer In from a1 IS an external inflow!
  const rSingleAcct = calculateModifiedDietz([internalTxs[1]], 1000, 6600, "2025-01-01", "2026-01-01", {
    scopeAccountIds: new Set(["a2"]),
  });
  // Gain = 6600 - 1000 - 5000 = +600; Denom = 1000 + 5000 * (304/365) = 5164.38 => 11.618%
  assertClose(rSingleAcct, 11.618, 0.01, "Transfer In counted as external when source is outside scope");

  // Security-level Modified Dietz: includes cash dividends and Buy commissions, excludes DRIP!
  const secTxs = [
    { id: "d1", accountId: "a1", securityId: "s1", date: "2025-07-01", type: "Dividend", amount: 60, currency: "CAD" },
    { id: "dr1", accountId: "a1", securityId: "s1", date: "2025-09-01", type: "Reinvested Dividend", amount: 30, shares: 3, currency: "CAD" },
  ];
  // Start $1000, End $1030 (includes $30 DRIP shares), plus $60 cash dividend paid out mid-year!
  // Gain = 1030 - 1000 - (-60) = +$90; Denom = 1000 - 60*(184/365) = 969.753 => +9.2807%
  const rSec = calculateModifiedDietz(secTxs, 1000, 1030, "2025-01-01", "2026-01-01", {
    isSecurityLevel: true,
  });
  assertClose(rSec, 9.2807, 0.01, "Security-level Modified Dietz includes cash dividend & excludes DRIP");

  // Negative denominator guard: Start $1000, gains +$100 on day 1, withdraws $1050 on day 2, ends $50
  const bigWithdraw = [
    { id: "w1", accountId: "a1", date: "2025-01-02", type: "Withdrawal", amount: 1050, currency: "CAD" },
  ];
  const rGuarded = calculateModifiedDietz(bigWithdraw, 1000, 50, "2025-01-01", "2026-01-01");
  // Dollar gain is +$100; MUST be positive (approx +9.52%), NEVER negative (-212%)!
  assert.ok(rGuarded > 0 && rGuarded < 15, `Expected positive guarded return, got ${rGuarded}`);

  console.log("✓ Test 1: calculateModifiedDietz (GIPS, internal transfers, security dividends, negative-denom guard) passed");
}

// =========================================================================
// 2. calculateTWR & calculateTrueTWR (GIPS sub-period linking)
// =========================================================================
{
  const twr = calculateTWR([10, -10]);
  assertClose(twr, -1, 1e-9, "calculateTWR geometric linking");
  assert.equal(calculateTWR([]), 0);

  // CFA textbook TWR invariance test:
  // Market goes +20% in H1, then -10% in H2 -> True TWR MUST be (1.20 * 0.90 - 1) = +8.00%
  // regardless of huge mid-year $100,000 external cash inflow!
  // H1: Start $10,000, grows to $12,000 (+20%), then investor deposits $100,000 at end of H1 (endValue = $112,000)
  // H2: Start $112,000, drops -10% to $100,800 (no flow)
  const trueTwrEnd = calculateTrueTWR([
    { startValue: 10000, endValue: 112000, externalCashFlow: 100000, flowTiming: "end" },
    { startValue: 112000, endValue: 100800, externalCashFlow: 0, flowTiming: "end" },
  ]);
  assertClose(trueTwrEnd, 8.0, 1e-9, "True TWR invariant to large mid-year deposit (end timing)");

  // Start-of-period flow timing equivalent + liquidated $0 sub-period safely skipped
  const trueTwrStart = calculateTrueTWR([
    { startValue: 10000, endValue: 12000, externalCashFlow: 0, flowTiming: "start" },
    { startValue: 0, endValue: 0, externalCashFlow: 0, flowTiming: "start" }, // empty account gap skipped
    { startValue: 12000, endValue: 100800, externalCashFlow: 100000, flowTiming: "start" },
  ]);
  assertClose(trueTwrStart, 8.0, 1e-9, "True TWR start timing & zero-capital gap skip");

  console.log("✓ Test 2: calculateTWR & calculateTrueTWR (GIPS sub-period linking) passed");
}

// =========================================================================
// 3. annualizeReturn — Strict GIPS Sub-Year Rule (< 365 days => null)
// =========================================================================
{
  assert.equal(annualizeReturn(5, 30), null, "30-day return must NOT be annualized");
  assert.equal(annualizeReturn(12, 180), null, "180-day return must NOT be annualized");
  assert.equal(annualizeReturn(15, 364), null, "364-day return must NOT be annualized");
  assertClose(annualizeReturn(10, 365), 10, 1e-9, "365-day annualized == cumulative");
  assertClose(annualizeReturn(44, 730), 20, 1e-9, "2-year +44% cumulative == +20% CAGR");
  assertClose(annualizeReturn(33.1, 1095), 10, 1e-6, "3-year +33.1% cumulative == +10% CAGR");
  assert.equal(annualizeReturn(-100, 730), -100, "Total loss annualizes to -100%");

  console.log("✓ Test 3: annualizeReturn (GIPS sub-year prohibition & multi-year CAGR) passed");
}

// =========================================================================
// 4. xirr (ACT/365 Excel match) & calculateMWRR (GIPS sub-year display)
// =========================================================================
{
  // Exact 365-day year: -$1000 -> +$1100 = exact 10.0000% (ACT/365)
  const rPos = xirr([
    { date: new Date("2025-01-01"), amount: -1000 },
    { date: new Date("2026-01-01"), amount: 1100 },
  ]);
  assertClose(rPos, 0.1, 1e-7, "XIRR exact ACT/365 +10%");

  // Steep loss (-80% in 1 year)
  const rNeg = xirr([
    { date: new Date("2025-01-01"), amount: -1000 },
    { date: new Date("2026-01-01"), amount: 200 },
  ]);
  assertClose(rNeg, -0.8, 1e-6, "XIRR steep -80% loss");

  // Multi-bagger (+250% in 1 year)
  const rHigh = xirr([
    { date: new Date("2025-01-01"), amount: -1000 },
    { date: new Date("2026-01-01"), amount: 3500 },
  ]);
  assertClose(rHigh, 2.5, 1e-6, "XIRR +250% multi-bagger");

  // Small balance ($10 -> $11 in 1 year = exact +10%)
  const rSmall = xirr([
    { date: new Date("2025-01-01"), amount: -10 },
    { date: new Date("2026-01-01"), amount: 11 },
  ]);
  assertClose(rSmall, 0.1, 1e-6, "XIRR small balance precision");

  // Multi-flow Excel XIRR benchmark:
  // 2025-01-01: -10000, 2025-04-01: -5000, 2025-09-01: +3000, 2026-01-01: +13500
  const multiFlows = [
    { date: new Date("2025-01-01"), amount: -10000 },
    { date: new Date("2025-04-01"), amount: -5000 },
    { date: new Date("2025-09-01"), amount: 3000 },
    { date: new Date("2026-01-01"), amount: 13500 },
  ];
  const rMulti = xirr(multiFlows);
  assert.ok(rMulti !== null, "Multi-flow XIRR converged");
  // Verify exact NPV(rMulti) == 0 under ACT/365!
  const t0 = Date.UTC(2025, 0, 1);
  const npvCheck = multiFlows.reduce((s, f) => {
    const yrs = (f.date.getTime() - t0) / (86400000 * 365);
    return s + f.amount / Math.pow(1 + rMulti, yrs);
  }, 0);
  assertClose(npvCheck, 0, 1e-3, "Multi-flow XIRR satisfies NPV == 0");

  // Zero-day span (all flows on same date) MUST return null (fixes old +10% bogus bug!)
  const rZeroDay = xirr([
    { date: new Date("2025-06-01"), amount: -1000 },
    { date: new Date("2025-06-01"), amount: 1000 },
  ]);
  assert.equal(rZeroDay, null, "Zero-day span XIRR returns null");

  // Same-sign cash flows => null
  const rInvalid = xirr([
    { date: new Date("2025-01-01"), amount: -1000 },
    { date: new Date("2026-01-01"), amount: -500 },
  ]);
  assert.equal(rInvalid, null, "Same-sign XIRR returns null");

  // calculateMWRR GIPS sub-year rule:
  // 10-day +2% gain -> annualized would be +106%, displayRate MUST be cumulative +2.0%!
  const mwrrSubYear = calculateMWRR([
    { date: new Date("2026-01-01"), amount: -1000 },
    { date: new Date("2026-01-11"), amount: 1020 },
  ]);
  assert.equal(mwrrSubYear.isAnnualized, false, "10-day MWRR is NOT annualized");
  assert.equal(mwrrSubYear.periodDays, 10);
  assertClose(mwrrSubYear.displayRate, 0.02, 1e-6, "10-day MWRR displayRate == cumulative +2.0%");
  assertClose(mwrrSubYear.dollarGain, 20, 1e-6, "10-day MWRR dollarGain == +$20");

  // 2-year +21% gain -> displayRate MUST be annualized +10.0% p.a.!
  const mwrrMultiYear = calculateMWRR([
    { date: new Date("2024-01-01"), amount: -1000 },
    { date: new Date("2025-12-31"), amount: 1210 }, // 730 days = 2.0 ACT/365 years
  ]);
  assert.equal(mwrrMultiYear.isAnnualized, true, "2-year MWRR IS annualized");
  assertClose(mwrrMultiYear.displayRate, 0.1, 1e-6, "2-year MWRR displayRate == +10.0% p.a.");
  assertClose(mwrrMultiYear.cumulativeRate, 0.21, 1e-6, "2-year MWRR cumulativeRate == +21.0%");

  console.log("✓ Test 4: xirr (ACT/365, zero-day guard) & calculateMWRR (GIPS sub-year rule) passed");
}

// =========================================================================
// 5. buildXirrFlows & buildXirrFlowsForPeriod (commissions, DRIP, scope)
// =========================================================================
{
  const txs = [
    { id: "1", accountId: "a1", date: "2025-01-01", type: "Contribution", amount: 1000, currency: "CAD" },
    { id: "2", accountId: "a1", date: "2025-01-02", type: "Buy", amount: 990, commission: 10, currency: "CAD", securityId: "s1" },
    { id: "3", accountId: "a1", date: "2025-06-01", type: "Dividend", amount: 50, currency: "CAD", securityId: "s1" },
    { id: "4", accountId: "a1", date: "2025-07-01", type: "Cash", amount: -100, currency: "CAD" },
    { id: "5", accountId: "a1", date: "2025-08-01", type: "Reinvested Dividend", amount: 25, shares: 1, currency: "CAD", securityId: "s1" },
  ];

  // Portfolio level: Contribution (-1000), Cash adjustment (+100), terminal (+1100)
  const portFlows = buildXirrFlows(txs, 1100, false, { asOfDate: "2026-01-01" });
  assert.equal(portFlows.length, 3);
  assert.equal(portFlows[0].amount, -1000);
  assert.equal(portFlows[1].amount, 100);
  assert.equal(portFlows[2].amount, 1100);

  // Security level: Buy includes $10 commission (-1000), Dividend (+50), DRIP excluded, terminal (+1100)
  const secFlows = buildXirrFlows(
    txs.filter((t) => t.securityId === "s1"),
    1100,
    true,
    { asOfDate: "2026-01-01" },
  );
  assert.equal(secFlows.length, 3);
  assert.equal(secFlows[0].amount, -1000, "Security Buy flow includes $10 commission");
  assert.equal(secFlows[1].amount, 50, "Security cash Dividend flow included");
  assert.equal(secFlows[2].amount, 1100);

  const periodFlows = buildXirrFlowsForPeriod(
    txs,
    "2025-03-01",
    1050,
    1100,
    { asOfDate: "2026-01-01" },
  );
  assert.equal(periodFlows.length, 3);
  assert.equal(periodFlows[0].amount, -1050);
  assert.equal(periodFlows[1].amount, 100);
  assert.equal(periodFlows[2].amount, 1100);

  console.log("✓ Test 5: buildXirrFlows & buildXirrFlowsForPeriod passed");
}

// =========================================================================
// 6. calculateHoldingTotalReturn — commissions, DRIP, opening balance fallback
// =========================================================================
{
  const acctCcy = new Map([["a1", "CAD"], ["a2", "CAD"]]);

  // Case A: Buy $1000 + $10 comm, DRIP $50 (excluded), Cash Div $40, Sell $500 - $5 comm, Current MV $700
  // Out-of-pocket buys = $1010, Net sells = $495, Cash income = $40
  // Total return = 700 + 495 + 40 - 1010 = +$225 (+22.277%)
  const resA = calculateHoldingTotalReturn({
    transactions: [
      { id: "1", accountId: "a1", securityId: "s1", date: "2025-01-01", type: "Buy", shares: 100, pricePerShare: 10, amount: 1000, commission: 10, currency: "CAD" },
      { id: "2", accountId: "a1", securityId: "s1", date: "2025-03-01", type: "Reinvested Dividend", shares: 5, amount: 50, currency: "CAD" },
      { id: "3", accountId: "a1", securityId: "s1", date: "2025-06-01", type: "Dividend", amount: 40, currency: "CAD" },
      { id: "4", accountId: "a1", securityId: "s1", date: "2025-09-01", type: "Sell", shares: 50, pricePerShare: 10, amount: 500, commission: 5, currency: "CAD" },
    ],
    homeMarketValue: 700,
    homeBookValue: 530,
    homeCurrency: "CAD",
    usdCadRate: 1.4,
    accountCurrencyMap: acctCcy,
  });
  assertClose(resA.totalBuys, 1010, 1e-6, "Buys include commission");
  assertClose(resA.totalSells, 495, 1e-6, "Sells deduct commission");
  assertClose(resA.totalIncome, 40, 1e-6, "Cash income excludes DRIP");
  assertClose(resA.totalReturn, 225, 1e-6, "Total return exact");
  assertClose(resA.totalReturnPct, (225 / 1010) * 100, 1e-4, "Total return % exact");

  // Case B: Opening-balance holding with NO buy transactions (fixes old +100% fake return bug!)
  const resOpening = calculateHoldingTotalReturn({
    transactions: [
      { id: "d1", accountId: "a1", securityId: "s2", date: "2025-06-01", type: "Dividend", amount: 450, currency: "CAD" },
    ],
    homeMarketValue: 10000,
    homeBookValue: 9000,
    homeCurrency: "CAD",
    usdCadRate: 1.4,
    accountCurrencyMap: acctCcy,
  });
  assert.equal(resOpening.usedBookValueFallback, true);
  assertClose(resOpening.totalReturn, 1450, 1e-6, "Opening holding total return = (10000-9000)+450 = +1450");
  assertClose(resOpening.totalReturnPct, (1450 / 9000) * 100, 1e-4, "Opening holding total return % = +16.11%");

  console.log("✓ Test 6: calculateHoldingTotalReturn (commissions, DRIP, opening-balance fallback) passed");
}

// =========================================================================
// 7. calculatePeriodPortfolioReturn — full end-to-end audit scenarios!
// =========================================================================
{
  const secs = new Map([
    ["s1", { id: "s1", symbol: "XEQT.TO", currency: "CAD" }],
    ["s2", { id: "s2", symbol: "VTI", currency: "USD" }],
  ]);
  const acctCcy = new Map([["a1", "CAD"], ["a2", "USD"]]);
  const livePrices = new Map([
    ["XEQT.TO", { price: 33, currency: "CAD" }],
    ["VTI", { price: 220, currency: "USD" }],
  ]);

  // Scenario 7A: Complete liquidation of s1 during the year (sold all 100 sh @ $33 with $10 comm)
  // Start of year: 100 sh XEQT @ $30 ($3,000), Cash $0 -> StartValue = $3,000
  // End of year: 0 sh XEQT, Cash $3,290 -> EndValue = $3,290; Gain = +$290 (+9.6667%)
  const resSoldOut = calculatePeriodPortfolioReturn({
    transactions: [
      { id: "s1-sell", accountId: "a1", securityId: "s1", date: "2025-06-15", type: "Sell", shares: 100, pricePerShare: 33, amount: 3300, commission: 10, currency: "CAD" },
    ],
    currentHoldings: [],
    currentCash: { CAD: 3290, USD: 0 },
    historicalPrices: { "XEQT.TO": 30, "USDCAD=X": 1.35 },
    currentPrices: livePrices,
    securitiesById: secs,
    accountCurrencyMap: acctCcy,
    startDate: "2025-01-01",
    endDate: "2026-01-01",
    homeCurrency: "CAD",
    currentFxRate: 1.4,
    scopeAccountIds: new Set(["a1"]),
  });
  assert.ok(resSoldOut !== null);
  assertClose(resSoldOut.startValue, 3000, 1e-6, "Sold-out position reconstructed startValue == $3000");
  assertClose(resSoldOut.endValue, 3290, 1e-6, "Sold-out endValue == $3290");
  assertClose(resSoldOut.dollarGain, 290, 1e-6, "Sold-out dollarGain == +$290 (net of $10 comm)");
  assertClose(resSoldOut.cumulativePct, (290 / 3000) * 100, 1e-4, "Sold-out cumulativePct == +9.6667%");
  assertClose(resSoldOut.annualizedPct, (290 / 3000) * 100, 1e-4, "1-year annualizedPct == cumulativePct");

  // Scenario 7B: Signed negative Cash adjustment unwind + Stock Split (2-for-1)
  // Start: 50 sh XEQT @ $60 (pre-split!) = $3,000, Cash $1,000 -> StartValue = $4,000
  // Mid-year: 2-for-1 split -> now 100 sh; negative Cash adjustment -$400 -> Cash $600
  // End: 100 sh @ $33 ($3,300) + Cash $600 = $3,900
  // Net external CF = -$400; Gain = 3900 - 4000 - (-400) = +$300!
  const resSplitCash = calculatePeriodPortfolioReturn({
    transactions: [
      { id: "sp1", accountId: "a1", securityId: "s1", date: "2025-05-01", type: "Stock Split", splitRatio: 2, amount: 0, currency: "CAD" },
      { id: "c1", accountId: "a1", date: "2025-07-01", type: "Cash", amount: -400, currency: "CAD" },
    ],
    currentHoldings: [
      { accountId: "a1", securityId: "s1", symbol: "XEQT.TO", shares: 100, homeMarketValue: 3300, averageCost: 25, currency: "CAD" },
    ],
    currentCash: { CAD: 600, USD: 0 },
    historicalPrices: { "XEQT.TO": 60, "USDCAD=X": 1.4 },
    currentPrices: livePrices,
    securitiesById: secs,
    accountCurrencyMap: acctCcy,
    startDate: "2025-01-01",
    endDate: "2026-01-01",
    homeCurrency: "CAD",
    currentFxRate: 1.4,
    scopeAccountIds: new Set(["a1"]),
  });
  assert.ok(resSplitCash !== null);
  assertClose(resSplitCash.startValue, 4000, 1e-6, "Pre-split shares (50 @ $60) + unwound signed Cash ($1000) == $4000");
  assertClose(resSplitCash.netExternalCashFlows, -400, 1e-6, "Signed negative Cash preserved as -$400");
  assertClose(resSplitCash.dollarGain, 300, 1e-6, "Dollar gain == +$300");

  // Scenario 7C: In-kind Transfer In of 100 sh XEQT ($3,000) mid-year -> grows to $3,300 (+10%)
  // Old Holdings.tsx double-counted this; fixed engine must report exact +$300 gain!
  const resInKind = calculatePeriodPortfolioReturn({
    transactions: [
      { id: "ti1", accountId: "a1", securityId: "s1", date: "2025-07-01", type: "Transfer In", shares: 100, amount: 3000, currency: "CAD" },
    ],
    currentHoldings: [
      { accountId: "a1", securityId: "s1", symbol: "XEQT.TO", shares: 100, homeMarketValue: 3300, averageCost: 30, currency: "CAD" },
    ],
    currentCash: { CAD: 0, USD: 0 },
    historicalPrices: { "XEQT.TO": 28, "USDCAD=X": 1.4 },
    currentPrices: livePrices,
    securitiesById: secs,
    accountCurrencyMap: acctCcy,
    startDate: "2025-01-01",
    endDate: "2026-01-01",
    homeCurrency: "CAD",
    currentFxRate: 1.4,
    scopeAccountIds: new Set(["a1"]),
  });
  assert.ok(resInKind !== null);
  assertClose(resInKind.startValue, 0, 1e-6, "In-kind transfer unwound to 0 starting shares");
  assertClose(resInKind.netExternalCashFlows, 3000, 1e-6, "In-kind transfer counted once as +$3000 external inflow");
  assertClose(resInKind.dollarGain, 300, 1e-6, "In-kind transfer dollar gain == +$300");

  // Scenario 7D: Sub-year period (90 days) strictly has annualizedPct === null per GIPS!
  const resSubYear = calculatePeriodPortfolioReturn({
    transactions: [],
    currentHoldings: [
      { accountId: "a1", securityId: "s1", symbol: "XEQT.TO", shares: 100, homeMarketValue: 3300, averageCost: 30, currency: "CAD" },
    ],
    currentCash: { CAD: 0, USD: 0 },
    historicalPrices: { "XEQT.TO": 30, "USDCAD=X": 1.4 },
    currentPrices: livePrices,
    securitiesById: secs,
    accountCurrencyMap: acctCcy,
    startDate: "2025-10-01",
    endDate: "2025-12-30",
    homeCurrency: "CAD",
    currentFxRate: 1.4,
    scopeAccountIds: new Set(["a1"]),
  });
  assert.ok(resSubYear !== null);
  assertClose(resSubYear.cumulativePct, 10, 1e-6, "90-day cumulative return == +10%");
  assert.equal(resSubYear.annualizedPct, null, "90-day period MUST NOT be annualized (GIPS)");

  // Scenario 7E: Single-security mode with cash dividend (Reports.tsx fix!)
  const resSingleSec = calculatePeriodPortfolioReturn({
    transactions: [
      { id: "div1", accountId: "a1", securityId: "s1", date: "2025-07-01", type: "Dividend", amount: 150, currency: "CAD" },
    ],
    currentHoldings: [
      { accountId: "a1", securityId: "s1", symbol: "XEQT.TO", shares: 100, homeMarketValue: 3000, averageCost: 30, currency: "CAD" },
    ],
    currentCash: { CAD: 99999, USD: 0 }, // Cash must be ignored in single-security mode!
    historicalPrices: { "XEQT.TO": 30, "USDCAD=X": 1.4 },
    currentPrices: livePrices,
    securitiesById: secs,
    accountCurrencyMap: acctCcy,
    startDate: "2025-01-01",
    endDate: "2026-01-01",
    homeCurrency: "CAD",
    currentFxRate: 1.4,
    scopeAccountIds: new Set(["a1"]),
    securityId: "s1",
  });
  assert.ok(resSingleSec !== null);
  assertClose(resSingleSec.startValue, 3000, 1e-6, "Single-security ignores account cash");
  assertClose(resSingleSec.dollarGain, 150, 1e-6, "Single-security includes $150 cash dividend");
  assert.ok(resSingleSec.cumulativePct > 5.0 && resSingleSec.cumulativePct < 5.2, "Single-security return reflects dividend yield");

  console.log("✓ Test 7: calculatePeriodPortfolioReturn (liquidations, splits, signed cash, in-kind transfers, GIPS sub-year, single-security) passed");
}

// =========================================================================
// 8. 150-Scenario Synthetic Known-Rate Stress Test (XIRR, MWRR, True TWR, Dietz)
// =========================================================================
{
  let seed = 0x243f6a88;
  const rand = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const MS_DAY = 86400000;
  const baseMs = Date.UTC(2020, 0, 1);

  for (let trial = 0; trial < 150; trial++) {
    // True constant annualized return in [-60%, +120%]
    const trueRate = -0.6 + rand() * 1.8;
    // Span between 15 days and 1825 days (5 years)
    const spanDays = 15 + Math.floor(rand() * 1810);
    const startMs = baseMs;
    const endMs = baseMs + spanDays * MS_DAY;

    // Initial deposit
    const initialDeposit = 1000 + rand() * 50000;
    const flowEvents = [{ day: 0, cf: initialDeposit }];

    // Add 1..6 random intermediate contributions & partial withdrawals (keeping portfolio value positive)
    const nFlows = 1 + Math.floor(rand() * 6);
    const flowDays = new Set([0]);
    for (let k = 0; k < nFlows; k++) {
      const d = 1 + Math.floor(rand() * (spanDays - 1));
      if (flowDays.has(d)) continue;
      flowDays.add(d);
    }
    const sortedDays = Array.from(flowDays).sort((a, b) => a - b);

    // Simulate exact compounded portfolio path & build True TWR sub-periods + XIRR flows + Dietz txs
    let value = initialDeposit;
    let prevDay = 0;
    const subPeriods = [];
    const xirrFlows = [{ date: new Date(startMs), amount: -initialDeposit }];
    const dietzTxs = [];

    for (let i = 1; i < sortedDays.length; i++) {
      const curDay = sortedDays[i];
      const dt = curDay - prevDay;
      const beforeFlowValue = value * Math.pow(1 + trueRate, dt / 365);

      // Deposit or withdrawal (never withdraw > 70% of current value so balance stays positive)
      const isDeposit = rand() > 0.35;
      const cf = isDeposit
        ? 500 + rand() * 20000
        : -(beforeFlowValue * (0.1 + rand() * 0.6));

      const afterFlowValue = beforeFlowValue + cf;
      subPeriods.push({
        startValue: value,
        endValue: afterFlowValue,
        externalCashFlow: cf,
        flowTiming: "end",
      });

      const dIso = new Date(startMs + curDay * MS_DAY).toISOString().slice(0, 10);
      xirrFlows.push({ date: new Date(startMs + curDay * MS_DAY), amount: -cf });
      dietzTxs.push({
        id: `tx-${trial}-${i}`,
        accountId: "a1",
        date: dIso,
        type: cf >= 0 ? "Contribution" : "Withdrawal",
        amount: Math.abs(cf),
        currency: "CAD",
      });

      value = afterFlowValue;
      prevDay = curDay;
    }

    // Final leg to endMs
    const finalDt = spanDays - prevDay;
    const endValue = value * Math.pow(1 + trueRate, finalDt / 365);
    subPeriods.push({
      startValue: value,
      endValue,
      externalCashFlow: 0,
      flowTiming: "end",
    });
    xirrFlows.push({ date: new Date(endMs), amount: endValue });

    const expectedCumRate = Math.pow(1 + trueRate, spanDays / 365) - 1;

    // 1. XIRR MUST recover trueRate to < 1e-4 across all 150 randomized multi-flow schedules!
    const solvedXirr = xirr(xirrFlows);
    assertClose(solvedXirr, trueRate, 1e-4, `[trial ${trial}] XIRR recovery (span=${spanDays}d)`);

    // 2. MWRR MUST enforce GIPS sub-year rule!
    const mwrr = calculateMWRR(xirrFlows);
    assert.equal(mwrr.isAnnualized, spanDays >= 365, `[trial ${trial}] MWRR isAnnualized flag`);
    assertClose(
      mwrr.displayRate,
      spanDays >= 365 ? trueRate : expectedCumRate,
      1e-4,
      `[trial ${trial}] MWRR GIPS displayRate`,
    );

    // 3. True TWR MUST recover exact expectedCumRate * 100 regardless of random deposits/withdrawals!
    const trueTwrPct = calculateTrueTWR(subPeriods);
    assertClose(trueTwrPct, expectedCumRate * 100, 1e-4, `[trial ${trial}] True TWR exact recovery`);

    // 4. Modified Dietz MUST be finite and match sign of dollarGain!
    const startIso = new Date(startMs).toISOString().slice(0, 10);
    const endIso = new Date(endMs).toISOString().slice(0, 10);
    const mdPct = calculateModifiedDietz(dietzTxs, initialDeposit, endValue, startIso, endIso);
    assert.ok(isFinite(mdPct), `[trial ${trial}] Modified Dietz finite`);
    const netCf = dietzTxs.reduce(
      (s, t) => s + (t.type === "Contribution" ? t.amount : -t.amount),
      0,
    );
    const dollarGain = endValue - initialDeposit - netCf;
    if (Math.abs(dollarGain) > 1) {
      assert.equal(
        Math.sign(mdPct),
        Math.sign(dollarGain),
        `[trial ${trial}] Modified Dietz sign matches dollarGain (${dollarGain} vs ${mdPct}%)`,
      );
    }
  }

  console.log("✓ Test 8: 150-scenario known-rate synthetic stress test (XIRR, MWRR, True TWR, Dietz) passed");
}

// =========================================================================
// 9. Regression Test: Dividend amount/shares & Stale Buy Price NEVER Inflate Returns!
//    (Locks down exact root cause of reported 293.61% 1-month overinflation)
// =========================================================================
{
  const secs = new Map([
    ["s-xbal", { id: "s-xbal", symbol: "XBAL.TO", currency: "CAD" }],
    ["s-old", { id: "s-old", symbol: "OLD1999.TO", currency: "CAD" }],
    ["s-cash", { id: "s-cash", symbol: "RG_S1500", currency: "CAD" }],
  ]);
  const acctCcy = new Map([["a1", "CAD"]]);
  const livePrices = new Map([["XBAL.TO", { price: 35.27, currency: "CAD" }]]);
  const txs = [
    // Ancient 2018 buy at $20/sh
    { id: "b1", accountId: "a1", securityId: "s-xbal", date: "2018-03-01", type: "Buy", shares: 45174, pricePerShare: 20, amount: 903480, currency: "CAD" },
    // Dividend row that stores eligible shares (45174) and payout ($12648 -> $0.28/sh!)
    { id: "d1", accountId: "a1", securityId: "s-xbal", date: "2026-11-18", type: "Dividend", shares: 45174, amount: 12648.72, currency: "CAD" },
    // Delisted 1999 stock sold in 2005
    { id: "o1", accountId: "a1", securityId: "s-old", date: "1999-05-01", type: "Buy", shares: 100, pricePerShare: 10, amount: 1000, currency: "CAD" },
    { id: "o2", accountId: "a1", securityId: "s-old", date: "2005-05-01", type: "Sell", shares: 100, pricePerShare: 15, amount: 1500, currency: "CAD" },
    // Cash tx attached to synthetic security ID
    { id: "c1", accountId: "a1", securityId: "s-cash", date: "2026-02-27", type: "Cash", amount: 500, currency: "CAD" },
  ];
  const curHoldings = [
    { accountId: "a1", securityId: "s-xbal", symbol: "XBAL.TO", shares: 45174, homeMarketValue: 45174 * 35.27, averageCost: 31.5, currency: "CAD" },
  ];

  // A. When historicalPrices is empty (e.g. Yahoo fetch failed), MUST return null (NOT +12,000% from $0.28 dividend!)
  const resEmpty = calculatePeriodPortfolioReturn({
    transactions: txs,
    currentHoldings: curHoldings,
    currentCash: { CAD: 0, USD: 0 },
    historicalPrices: {},
    currentPrices: livePrices,
    securitiesById: secs,
    accountCurrencyMap: acctCcy,
    startDate: "2026-11-20",
    endDate: "2026-12-20",
    homeCurrency: "CAD",
    currentFxRate: 1.4,
    scopeAccountIds: new Set(["a1"]),
  });
  assert.equal(resEmpty, null, "Empty historicalPrices MUST return null, never fabricate return from Dividend or ancient Buy");

  // B. Even with requireHistoricalPrices: false, MUST use neutral currentPrice (0%), NEVER $0.28 dividend or $20 2018 buy!
  const resRelaxed = calculatePeriodPortfolioReturn({
    transactions: txs,
    currentHoldings: curHoldings,
    currentCash: { CAD: 0, USD: 0 },
    historicalPrices: {},
    currentPrices: livePrices,
    securitiesById: secs,
    accountCurrencyMap: acctCcy,
    startDate: "2026-11-20",
    endDate: "2026-12-20",
    homeCurrency: "CAD",
    currentFxRate: 1.4,
    scopeAccountIds: new Set(["a1"]),
    requireHistoricalPrices: false,
  });
  assert.ok(resRelaxed !== null);
  assertClose(resRelaxed.cumulativePct, 0, 1e-6, "Missing hist price falls back neutrally to 0%, never dividend-per-share");
  assert.equal(resRelaxed.historicalPriceCoverage, 0);
  assert.deepEqual(resRelaxed.missingHistoricalSymbols, ["XBAL.TO"]);

  // C. getRequiredHistoricalSymbols MUST include only XBAL.TO + USDCAD=X (excluding 1999 delisted stock & RG_S1500!)
  const reqSyms = getRequiredHistoricalSymbols({
    transactions: txs,
    currentHoldings: curHoldings,
    securitiesById: secs,
    startDates: ["2026-11-20", "2021-12-20"],
    endDate: "2026-12-20",
    scopeAccountIds: new Set(["a1"]),
  });
  assert.deepEqual(reqSyms.sort(), ["USDCAD=X", "XBAL.TO"]);

  console.log("✓ Test 9: Regression test (Dividend share-price pollution, stale Buy & minimal symbol scoping) passed");
}

console.log("--- ALL RETURN CALCULATION & GIPS AUDIT TESTS PASSED SUCCESSFULLY ---");
