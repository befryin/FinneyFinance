import assert from "node:assert/strict";
import {
  computeAllocationMatrix,
  parseSecurityAllocations,
  type AllocationMatrixInput,
  type AllocationMatrixResult,
  type MatrixAccount,
  type MatrixAssetCategory,
  type MatrixHolding,
  type MatrixPortfolio,
  type MatrixSecurity,
} from "../src/allocationMatrix.ts";
import type { ValuationPrice } from "../src/valuation.ts";

console.log("--- Starting Allocation Matrix & Trade Modeling Tests ---");

const EPS = 1e-6;
function assertClose(actual: number, expected: number, label: string, eps = EPS) {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${label}: expected ${expected}, got ${actual} (diff ${Math.abs(actual - expected)})`,
  );
}

/**
 * Verifies every mathematical conservation & reconciliation invariant
 * on any AllocationMatrixResult.
 */
function assertAllInvariants(result: AllocationMatrixResult, label: string) {
  const { summary, categoryTotals, accountTotals, holdingTotals, holdingRows, buyRows, applicableCategories } = result;

  // 1. Category current values sum to currentTotalHome
  const sumCatCurrent = categoryTotals.reduce((s, c) => s + c.currentValueHome, 0);
  assertClose(sumCatCurrent, summary.currentTotalHome, `[${label}] sum(cat.currentValueHome) == currentTotalHome`);

  // 2. Category modeled values sum to modeledTotalHome
  const sumCatModeled = categoryTotals.reduce((s, c) => s + c.modeledValueHome, 0);
  assertClose(sumCatModeled, summary.modeledTotalHome, `[${label}] sum(cat.modeledValueHome) == modeledTotalHome`);

  // 3. Category percentages sum to 100% (when total > 0)
  if (summary.currentTotalHome > 0) {
    const sumCurPct = categoryTotals.reduce((s, c) => s + c.currentPct, 0);
    assertClose(sumCurPct, 100, `[${label}] sum(cat.currentPct) == 100`);
  }
  if (summary.modeledTotalHome > 0) {
    const sumModPct = categoryTotals.reduce((s, c) => s + c.modeledPct, 0);
    assertClose(sumModPct, 100, `[${label}] sum(cat.modeledPct) == 100`);
  }

  // 4. Sum of percentage point shifts equals 0 when both totals > 0
  if (summary.currentTotalHome > 0 && summary.modeledTotalHome > 0) {
    const sumDeltaPct = categoryTotals.reduce((s, c) => s + c.deltaPct, 0);
    assertClose(sumDeltaPct, 0, `[${label}] sum(cat.deltaPct) == 0`);
  }

  // 5. No negative category values
  for (const c of categoryTotals) {
    assert.ok(c.currentValueHome >= -EPS, `[${label}] cat ${c.name} currentValueHome non-negative`);
    assert.ok(c.modeledValueHome >= -EPS, `[${label}] cat ${c.name} modeledValueHome non-negative`);
  }

  // 6. Account totals sum to portfolio current & modeled totals
  const sumAcctCur = accountTotals.reduce((s, a) => s + a.currentValueHome, 0);
  const sumAcctMod = accountTotals.reduce((s, a) => s + a.modeledValueHome, 0);
  assertClose(sumAcctCur, summary.currentTotalHome, `[${label}] sum(account.currentValueHome) == currentTotalHome`);
  assertClose(sumAcctMod, summary.modeledTotalHome, `[${label}] sum(account.modeledValueHome) == modeledTotalHome`);

  // 7. Account category totals cross-reconcile with global Category Totals for every applicable category
  for (const cat of applicableCategories) {
    const sumAcctCatCur = accountTotals.reduce((s, a) => s + (a.currentCategoryValuesHome[cat.id] || 0), 0);
    const sumAcctCatMod = accountTotals.reduce((s, a) => s + (a.modeledCategoryValuesHome[cat.id] || 0), 0);
    const globalCat = categoryTotals.find((c) => c.categoryId === cat.id)!;
    assertClose(sumAcctCatCur, globalCat.currentValueHome, `[${label}] cross-check account cur cat ${cat.name}`);
    assertClose(sumAcctCatMod, globalCat.modeledValueHome, `[${label}] cross-check account mod cat ${cat.name}`);
  }

  // 8. Holding totals sum to holdings totals
  const sumHoldCur = holdingTotals.reduce((s, h) => s + h.currentValueHome, 0);
  const sumHoldMod = holdingTotals.reduce((s, h) => s + h.modeledValueHome, 0);
  assertClose(sumHoldCur, summary.currentHoldingsTotalHome, `[${label}] sum(holdingTotals.current) == currentHoldingsTotal`);
  assertClose(sumHoldMod, summary.modeledHoldingsTotalHome, `[${label}] sum(holdingTotals.modeled) == modeledHoldingsTotal`);

  // 9. Every holding row's category weights sum to 100% and category values sum to holding value
  for (const r of holdingRows) {
    const wSum = Object.values(r.categoryWeights).reduce((s, v) => s + v, 0);
    assertClose(wSum, 100, `[${label}] holding ${r.symbol}@${r.accountName} weights == 100%`);
    const curCatSum = Object.values(r.currentCategoryValuesHome).reduce((s, v) => s + v, 0);
    const modCatSum = Object.values(r.modeledCategoryValuesHome).reduce((s, v) => s + v, 0);
    assertClose(curCatSum, r.currentMarketValueHome, `[${label}] holding ${r.symbol} cur cat sum`);
    assertClose(modCatSum, r.modeledMarketValueHome, `[${label}] holding ${r.symbol} mod cat sum`);
  }

  // 10. Every active buy row's category weights sum to 100% and category values sum to amountHome
  for (const b of buyRows) {
    if (!b.isActive) continue;
    const wSum = Object.values(b.categoryWeights).reduce((s, v) => s + v, 0);
    assertClose(wSum, 100, `[${label}] buy ${b.symbol} weights == 100%`);
    const modCatSum = Object.values(b.modeledCategoryValuesHome).reduce((s, v) => s + v, 0);
    assertClose(modCatSum, b.amountHome, `[${label}] buy ${b.symbol} mod cat sum`);
  }
}

// Shared test fixtures
const CATEGORIES: MatrixAssetCategory[] = [
  { id: "cat-can", name: "Canadian Equity", color: "#ef4444" },
  { id: "cat-us", name: "US Equity", color: "#3b82f6" },
  { id: "cat-intl", name: "International Equity", color: "#8b5cf6" },
  { id: "cat-fi", name: "Fixed Income", color: "#10b981" },
  { id: "cat-re", name: "Real Estate", color: "#f59e0b" },
  { id: "cat-cash", name: "Cash", color: "#64748b" },
  { id: "cat-other", name: "Other", color: "#94a3b8" },
];

const PORTFOLIOS: MatrixPortfolio[] = [
  { id: "p-personal", name: "Personal" },
  { id: "p-corp", name: "Holding Corp" },
];

const ACCOUNTS: MatrixAccount[] = [
  { id: "a-tfsa", portfolioId: "p-personal", name: "TFSA", type: "TFSA", currency: "CAD", balances: { CAD: 2000 } },
  { id: "a-rrsp", portfolioId: "p-personal", name: "RRSP", type: "RRSP", currency: "CAD", balances: { CAD: 1000, USD: 500 } },
  { id: "a-nonreg", portfolioId: "p-corp", name: "Corp Non-Reg", type: "Non-Registered", currency: "CAD", balances: { CAD: 5000 } },
  { id: "a-chk", portfolioId: "p-personal", name: "Checking", type: "Checking", currency: "CAD", balances: { CAD: 10000 } },
];

const SECURITIES: MatrixSecurity[] = [
  {
    id: "s-xeqt",
    symbol: "XEQT.TO",
    name: "iShares Core Equity ETF",
    type: "ETF",
    currency: "CAD",
    assetAllocations: JSON.stringify([
      { categoryId: "cat-can", weight: 0.25 },
      { categoryId: "cat-us", weight: 0.45 },
      { categoryId: "cat-intl", weight: 0.30 },
    ]),
  },
  {
    id: "s-vti",
    symbol: "VTI",
    name: "Vanguard Total Stock Market ETF",
    type: "ETF",
    currency: "USD",
    // Legacy 0..100 weight format from seed.ts!
    assetAllocations: JSON.stringify([{ categoryId: "cat-us", weight: 100 }]),
  },
  {
    id: "s-zag",
    symbol: "ZAG.TO",
    name: "BMO Aggregate Bond ETF",
    type: "ETF",
    currency: "CAD",
    assetAllocations: JSON.stringify([{ categoryId: "cat-fi", weight: 1.0 }]),
  },
  {
    id: "s-partial",
    symbol: "PART.TO",
    name: "Partial Allocation Fund",
    type: "ETF",
    currency: "CAD",
    assetAllocations: JSON.stringify([{ categoryId: "cat-can", weight: 0.70 }]), // 30% missing -> Other
  },
];

const PRICES: ValuationPrice[] = [
  { symbol: "XEQT.TO", price: 30, currency: "CAD" },
  { symbol: "VTI", price: 250, currency: "USD" },
  { symbol: "ZAG.TO", price: 15, currency: "CAD" },
  { symbol: "PART.TO", price: 20, currency: "CAD" },
];

const HOLDINGS: MatrixHolding[] = [
  // XEQT.TO held in BOTH TFSA and RRSP!
  { id: "h-tfsa-xeqt", accountId: "a-tfsa", securityId: "s-xeqt", shares: 100, averageCost: 25 }, // $3,000 CAD
  { id: "h-rrsp-xeqt", accountId: "a-rrsp", securityId: "s-xeqt", shares: 200, averageCost: 26 }, // $6,000 CAD
  // VTI (USD) held in RRSP: 20 sh * $250 USD * 1.40 = $7,000 CAD
  { id: "h-rrsp-vti", accountId: "a-rrsp", securityId: "s-vti", shares: 20, averageCost: 200 },
  // ZAG.TO held in Corp Non-Reg: 200 sh * $15 CAD = $3,000 CAD (cost $2,400 -> +$600 unrealized gain)
  { id: "h-corp-zag", accountId: "a-nonreg", securityId: "s-zag", shares: 200, averageCost: 12 },
];

const BASE_INPUT: AllocationMatrixInput = {
  portfolios: PORTFOLIOS,
  accounts: ACCOUNTS,
  holdings: HOLDINGS,
  securities: SECURITIES,
  prices: PRICES,
  assetCategories: CATEGORIES,
  homeCurrency: "CAD",
  usdCadRate: 1.4,
};

// =========================================================================
// TEST 1: Allocation weight parsing (0..1, legacy 0..100, remainder, override)
// =========================================================================
{
  const dec = parseSecurityAllocations(SECURITIES[0], CATEGORIES, "cat-other");
  assertClose(dec.percentWeights["cat-can"], 25, "XEQT can");
  assertClose(dec.percentWeights["cat-us"], 45, "XEQT us");
  assertClose(dec.percentWeights["cat-intl"], 30, "XEQT intl");
  assert.equal(dec.hasWeightWarning, false);

  const legacyPct = parseSecurityAllocations(SECURITIES[1], CATEGORIES, "cat-other");
  assertClose(legacyPct.percentWeights["cat-us"], 100, "VTI legacy 100 scale");
  assert.equal(legacyPct.hasWeightWarning, false);

  const partial = parseSecurityAllocations(SECURITIES[3], CATEGORIES, "cat-other");
  assertClose(partial.percentWeights["cat-can"], 70, "PART can");
  assertClose(partial.percentWeights["cat-other"], 30, "PART remainder -> Other");
  assert.equal(partial.hasWeightWarning, true);

  const overridden = parseSecurityAllocations(SECURITIES[0], CATEGORIES, "cat-other", {
    "cat-us": 60,
    "cat-fi": 40,
  });
  assertClose(overridden.percentWeights["cat-us"], 60, "Override US");
  assertClose(overridden.percentWeights["cat-fi"], 40, "Override FI");
  assertClose(overridden.percentWeights["cat-can"], 0, "Override Can cleared");

  // Over-100% custom weights normalize proportionally while raising warning
  const over100 = parseSecurityAllocations(SECURITIES[0], CATEGORIES, "cat-other", {
    "cat-us": 60,
    "cat-fi": 60,
  });
  assertClose(over100.percentWeights["cat-us"], 50, "Over-100 normalized US");
  assertClose(over100.percentWeights["cat-fi"], 50, "Over-100 normalized FI");
  assert.equal(over100.hasWeightWarning, true);

  console.log("✓ Test 1: parseSecurityAllocations (decimal, legacy 0-100, remainder, overrides) passed");
}

// =========================================================================
// TEST 2: Baseline multi-account listing, FX valuation, applicable categories & 3-way totals
// =========================================================================
{
  const res = computeAllocationMatrix(BASE_INPUT);
  assertAllInvariants(res, "baseline");

  // Checking account excluded (non-investment with no holdings)
  assert.equal(res.investmentAccounts.length, 3);
  assert.equal(res.filteredAccounts.length, 3);

  // XEQT.TO listed SEPARATELY for TFSA and RRSP (4 total holding rows)
  assert.equal(res.holdingRows.length, 4);
  const xeqtRows = res.holdingRows.filter((r) => r.symbol === "XEQT.TO");
  assert.equal(xeqtRows.length, 2);
  assert.deepEqual(xeqtRows.map((r) => r.accountName).sort(), ["RRSP", "TFSA"]);

  // Total holdings value: 3,000 + 6,000 + 7,000 + 3,000 = $19,000 CAD
  assertClose(res.summary.currentHoldingsTotalHome, 19000, "Total holdings home value");
  assertClose(res.summary.currentTotalHome, 19000, "Total current (Holdings Only)");

  // Applicable categories: only Can, US, Intl, FI (Real Estate, Cash, Other have 0%!)
  assert.deepEqual(
    res.applicableCategories.map((c) => c.id),
    ["cat-can", "cat-us", "cat-intl", "cat-fi"],
  );

  // Category totals:
  // Can Eq: 25% of 9000 = 2250
  // US Eq:  45% of 9000 (4050) + 100% of 7000 = 11050
  // Intl:   30% of 9000 = 2700
  // FI:     100% of 3000 = 3000
  const catById = Object.fromEntries(res.categoryTotals.map((c) => [c.categoryId, c]));
  assertClose(catById["cat-can"].currentValueHome, 2250, "Can Eq $");
  assertClose(catById["cat-us"].currentValueHome, 11050, "US Eq $");
  assertClose(catById["cat-intl"].currentValueHome, 2700, "Intl Eq $");
  assertClose(catById["cat-fi"].currentValueHome, 3000, "FI $");

  assertClose(catById["cat-us"].currentPct, (11050 / 19000) * 100, "US Eq %");

  // Totals by Account:
  const acctById = Object.fromEntries(res.accountTotals.map((a) => [a.accountId, a]));
  assertClose(acctById["a-tfsa"].currentValueHome, 3000, "TFSA total");
  assertClose(acctById["a-rrsp"].currentValueHome, 13000, "RRSP total (6000 + 7000)");
  assertClose(acctById["a-nonreg"].currentValueHome, 3000, "Corp Non-Reg total");
  assertClose(acctById["a-rrsp"].currentCategoryPctOfAccount["cat-us"], ((2700 + 7000) / 13000) * 100, "RRSP US Eq %");

  // Totals by Holding (XEQT.TO aggregated across 2 accounts!)
  assert.equal(res.holdingTotals.length, 3);
  const xeqtTot = res.holdingTotals.find((h) => h.symbol === "XEQT.TO")!;
  assert.equal(xeqtTot.accountCount, 2);
  assertClose(xeqtTot.currentShares, 300, "XEQT combined shares");
  assertClose(xeqtTot.currentValueHome, 9000, "XEQT combined value");
  assertClose(xeqtTot.currentCategoryValuesHome["cat-us"], 4050, "XEQT combined US Eq");

  console.log("✓ Test 2: Baseline multi-account separation, FX valuation & 3-way totals passed");
}

// =========================================================================
// TEST 3: Portfolio & Account Filtering
// =========================================================================
{
  // Filter by Portfolio: Personal only -> TFSA + RRSP ($16,000, no Fixed Income!)
  const personalRes = computeAllocationMatrix({
    ...BASE_INPUT,
    filterPortfolioIds: ["p-personal"],
  });
  assertAllInvariants(personalRes, "filter-portfolio-personal");
  assert.equal(personalRes.filteredAccounts.length, 2);
  assertClose(personalRes.summary.currentTotalHome, 16000, "Personal portfolio total");
  assert.deepEqual(
    personalRes.applicableCategories.map((c) => c.id),
    ["cat-can", "cat-us", "cat-intl"],
  );

  // Filter by Account: TFSA only -> $3,000 (100% XEQT.TO: 25/45/30)
  const tfsaRes = computeAllocationMatrix({
    ...BASE_INPUT,
    filterAccountIds: ["a-tfsa"],
  });
  assertAllInvariants(tfsaRes, "filter-account-tfsa");
  assert.equal(tfsaRes.holdingRows.length, 1);
  assertClose(tfsaRes.summary.currentTotalHome, 3000, "TFSA total");
  const tfsaUs = tfsaRes.categoryTotals.find((c) => c.categoryId === "cat-us")!;
  assertClose(tfsaUs.currentPct, 45, "TFSA US Eq exact 45%");

  // Filter by both Portfolio (Personal) and Account (Corp Non-Reg) -> intersection is empty
  const emptyInter = computeAllocationMatrix({
    ...BASE_INPUT,
    filterPortfolioIds: ["p-personal"],
    filterAccountIds: ["a-nonreg"],
  });
  assertAllInvariants(emptyInter, "filter-empty-intersection");
  assert.equal(emptyInter.holdingRows.length, 0);
  assertClose(emptyInter.summary.currentTotalHome, 0, "Empty intersection = 0");

  console.log("✓ Test 3: Portfolio and Account filtering passed");
}

// =========================================================================
// TEST 4: Full & Partial Sell Modeling (Holdings Only mode + Taxable Gain)
// =========================================================================
{
  // Full sell of VTI in RRSP (20 shares @ $250 USD = $7,000 CAD)
  // Partial sell of ZAG.TO in Corp Non-Reg (100 of 200 shares @ $15 CAD = $1,500 CAD; cost = $1,200 -> +$300 taxable gain)
  const res = computeAllocationMatrix({
    ...BASE_INPUT,
    sellModels: {
      "h-rrsp-vti": { enabled: true, sharesToSell: 20 }, // full
      "h-corp-zag": { enabled: true, sharesToSell: 100 }, // partial (50%)
    },
  });
  assertAllInvariants(res, "full-and-partial-sells");

  assert.equal(res.summary.fullSellCount, 1);
  assert.equal(res.summary.partialSellCount, 1);
  assertClose(res.summary.totalSellProceedsHome, 8500, "Total sell proceeds (7000 + 1500)");
  assertClose(res.summary.modeledTotalHome, 10500, "Remaining holdings (19000 - 8500)");
  assertClose(res.summary.uninvestedProceedsHome, 8500, "Uninvested proceeds");
  assertClose(res.summary.totalEstimatedTaxableGainHome, 300, "Taxable gain on Corp Non-Reg ZAG only");

  const vtiRow = res.holdingRows.find((r) => r.holdingId === "h-rrsp-vti")!;
  assert.equal(vtiRow.sellStatus, "full");
  assertClose(vtiRow.remainingShares, 0, "VTI remaining shares = 0");
  assertClose(vtiRow.modeledMarketValueHome, 0, "VTI modeled value = 0");

  const zagRow = res.holdingRows.find((r) => r.holdingId === "h-corp-zag")!;
  assert.equal(zagRow.sellStatus, "partial");
  assertClose(zagRow.remainingShares, 100, "ZAG remaining shares = 100");
  assertClose(zagRow.modeledMarketValueHome, 1500, "ZAG modeled value = 1500");
  assertClose(zagRow.estimatedGainLossHome, 300, "ZAG gain = +300");

  // US Equity drops from 11050/19000 (58.1579%) to 4050/10500 (38.5714%)
  const usCat = res.categoryTotals.find((c) => c.categoryId === "cat-us")!;
  assertClose(usCat.sellImpactHome, -7000, "US Eq sell impact");
  assertClose(usCat.modeledValueHome, 4050, "US Eq modeled value");
  assertClose(usCat.modeledPct, (4050 / 10500) * 100, "US Eq modeled %");

  // Clamping test: selling 999 shares of a 100-share holding clamps to 100 (full)
  const clamped = computeAllocationMatrix({
    ...BASE_INPUT,
    sellModels: {
      "h-tfsa-xeqt": { enabled: true, sharesToSell: 999 },
    },
  });
  assertAllInvariants(clamped, "clamped-sell");
  const tfsaXeqt = clamped.holdingRows.find((r) => r.holdingId === "h-tfsa-xeqt")!;
  assertClose(tfsaXeqt.sharesToSell, 100, "Clamped sell shares == 100");
  assert.equal(tfsaXeqt.sellStatus, "full");
  assertClose(tfsaXeqt.remainingShares, 0, "Clamped remaining == 0");

  console.log("✓ Test 4: Full & partial sell modeling, clamping & taxable gain estimation passed");
}

// =========================================================================
// TEST 5: Blank Entries, New Security Lookup/Buy & Edited Asset Allocations
// =========================================================================
{
  // Sell all VTI ($7,000 CAD) in RRSP, and add:
  // - One blank entry (ignored)
  // - One new custom security REIT.TO ($7,000 CAD) in RRSP with custom edited allocation: 60% Real Estate, 40% Fixed Income
  // - One excluded buy row (included: false -> ignored in totals)
  const res = computeAllocationMatrix({
    ...BASE_INPUT,
    sellModels: {
      "h-rrsp-vti": { enabled: true, sharesToSell: 20 }, // -$7,000 CAD US Eq
    },
    buyModels: [
      {
        id: "blank-1",
        accountId: "a-rrsp",
        symbol: "",
        name: "",
        currency: "CAD",
        price: 0,
        shares: 0,
        amount: 0,
        included: true,
      },
      {
        id: "buy-reit",
        accountId: "a-rrsp",
        securityId: null,
        symbol: "XRE.TO",
        name: "iShares S&P/TSX Capped REIT",
        currency: "CAD",
        price: 20,
        shares: 350,
        amount: 7000,
        included: true,
        customWeights: {
          "cat-re": 60,
          "cat-fi": 40,
        },
      },
      {
        id: "buy-excluded",
        accountId: "a-tfsa",
        symbol: "ZAG.TO",
        name: "BMO Aggregate Bond ETF",
        currency: "CAD",
        price: 15,
        shares: 100,
        amount: 1500,
        included: false,
      },
    ],
  });
  assertAllInvariants(res, "sell-and-custom-buy-swap");

  // Real Estate MUST now be included in applicableCategories automatically!
  assert.ok(
    res.applicableCategories.some((c) => c.id === "cat-re"),
    "Real Estate automatically added to applicableCategories",
  );

  // Neutral swap: sell $7k, buy $7k -> total stays $19,000, net cash flow = $0
  assertClose(res.summary.totalSellProceedsHome, 7000, "Sell proceeds = 7000");
  assertClose(res.summary.totalBuyCostHome, 7000, "Buy cost = 7000");
  assertClose(res.summary.netCashFlowHome, 0, "Net cash flow = 0");
  assertClose(res.summary.modeledTotalHome, 19000, "Modeled total preserved at 19000");
  assert.equal(res.summary.activeBuyCount, 1);

  const reCat = res.categoryTotals.find((c) => c.categoryId === "cat-re")!;
  assertClose(reCat.currentValueHome, 0, "RE current = 0");
  assertClose(reCat.buyImpactHome, 4200, "RE buy impact = 60% of 7000");
  assertClose(reCat.modeledValueHome, 4200, "RE modeled = 4200");
  assertClose(reCat.modeledPct, (4200 / 19000) * 100, "RE modeled %");

  const fiCat = res.categoryTotals.find((c) => c.categoryId === "cat-fi")!;
  assertClose(fiCat.currentValueHome, 3000, "FI current = 3000");
  assertClose(fiCat.buyImpactHome, 2800, "FI buy impact = 40% of 7000");
  assertClose(fiCat.modeledValueHome, 5800, "FI modeled = 5800");

  // Holding totals includes new modeled-only security XRE.TO
  const reitTotal = res.holdingTotals.find((h) => h.symbol === "XRE.TO")!;
  assert.equal(reitTotal.isModeledOnly, true);
  assertClose(reitTotal.modeledValueHome, 7000, "XRE.TO holding total");
  assertClose(reitTotal.categoryWeights["cat-re"], 60, "XRE.TO RE weight 60%");

  console.log("✓ Test 5: Blank entries, custom security buy & dynamic applicable categories passed");
}

// =========================================================================
// TEST 6: Include Cash & Proceeds Mode (Per-account cash + proceeds + new cash)
// =========================================================================
{
  // Starting cash:
  // TFSA: 2000 CAD
  // RRSP: 1000 CAD + 500 USD * 1.4 = 1700 CAD
  // Corp Non-Reg: 5000 CAD
  // Total starting cash = 8700 CAD; Total portfolio = 19000 + 8700 = 27700 CAD
  // Model:
  // - Sell 100% of TFSA XEQT ($3,000) -> TFSA cash becomes 2000 + 3000 = $5,000
  // - Buy $4,000 USD of VTI in RRSP ($5,600 CAD) -> RRSP had $1,700 cash, so RRSP endingCash = $0 and newCashRequired = $3,900 CAD
  const res = computeAllocationMatrix({
    ...BASE_INPUT,
    includeCash: true,
    sellModels: {
      "h-tfsa-xeqt": { enabled: true, sharesToSell: 100 }, // +$3,000 CAD in TFSA
    },
    buyModels: [
      {
        id: "buy-vti-rrsp",
        accountId: "a-rrsp",
        securityId: "s-vti",
        symbol: "VTI",
        name: "Vanguard Total Stock Market ETF",
        currency: "USD",
        price: 250,
        shares: 16,
        amount: 4000, // $4,000 USD = $5,600 CAD
        included: true,
      },
    ],
  });
  assertAllInvariants(res, "include-cash-and-proceeds");

  assertClose(res.summary.currentCashTotalHome, 8700, "Starting cash = 8700");
  assertClose(res.summary.currentTotalHome, 27700, "Starting total with cash = 27700");
  // Ending cash: TFSA 5000 + RRSP 0 + Corp 5000 = 10000
  assertClose(res.summary.endingCashHome, 10000, "Ending cash = 10000");
  // New cash required: RRSP needed 5600 - 1700 = 3900
  assertClose(res.summary.newCashRequiredHome, 3900, "New cash required = 3900");
  // Modeled total = 27700 + 3900 = 31600!
  assertClose(res.summary.modeledTotalHome, 31600, "Modeled total = 27700 + 3900 = 31600");

  // VTI holding total combines existing 20 shares + bought 16 shares = 36 shares ($12,600 CAD)
  const vtiTot = res.holdingTotals.find((h) => h.symbol === "VTI")!;
  assertClose(vtiTot.currentShares, 20, "VTI current shares");
  assertClose(vtiTot.sharesBought, 16, "VTI bought shares");
  assertClose(vtiTot.modeledShares, 36, "VTI modeled shares");
  assertClose(vtiTot.modeledValueHome, 12600, "VTI modeled value = 36 * 250 * 1.4");

  console.log("✓ Test 6: Include Cash & Proceeds mode + FX buy + per-account cash reconciliation passed");
}

// =========================================================================
// TEST 7: USD Home Currency Conversion Symmetry
// =========================================================================
{
  const usdRes = computeAllocationMatrix({
    ...BASE_INPUT,
    homeCurrency: "USD",
    usdCadRate: 1.4,
    includeCash: true,
    sellModels: {
      "h-rrsp-xeqt": { enabled: true, sharesToSell: 100 }, // 100 * 30 CAD / 1.4
    },
  });
  assertAllInvariants(usdRes, "usd-home-currency");
  // Holdings in USD: (3000 + 6000 + 3000) / 1.4 + 5000 = 8571.428571 + 5000 = 13571.428571
  assertClose(usdRes.summary.currentHoldingsTotalHome, 12000 / 1.4 + 5000, "USD home holdings total");
  // Selling at market price in cash mode preserves total portfolio value exactly
  assertClose(usdRes.summary.modeledTotalHome, usdRes.summary.currentTotalHome, "USD total conserved on cash-retained sell");

  console.log("✓ Test 7: USD home currency conversion symmetry passed");
}

// =========================================================================
// TEST 8: Target Allocation Drift Tracking
// =========================================================================
{
  const res = computeAllocationMatrix({
    ...BASE_INPUT,
    targets: {
      "cat-can": 20,
      "cat-us": 40,
      "cat-intl": 20,
      "cat-fi": 20,
    },
    sellModels: {
      "h-rrsp-vti": { enabled: true, sharesToSell: 10 }, // Sell $3,500 CAD of US Eq
    },
    buyModels: [
      {
        id: "buy-zag",
        accountId: "a-rrsp",
        securityId: "s-zag",
        symbol: "ZAG.TO",
        name: "BMO Aggregate Bond ETF",
        currency: "CAD",
        price: 15,
        shares: 3500 / 15,
        amount: 3500,
        included: true,
      },
    ],
  });
  assertAllInvariants(res, "target-drift");

  const us = res.categoryTotals.find((c) => c.categoryId === "cat-us")!;
  assert.equal(us.targetPct, 40);
  // Current US % = 11050/19000 = 58.158% (drift +18.158%)
  // Modeled US % = 7550/19000 = 39.737% (drift -0.263%) -> huge drift reduction!
  assert.ok(Math.abs(us.modeledDriftPct!) < Math.abs(us.currentDriftPct!), "Modeled trade reduced US Eq drift");

  console.log("✓ Test 8: Target allocation drift tracking passed");
}

// =========================================================================
// TEST 9: Custom Sale Price Override & Taxable Gain Accuracy
// =========================================================================
{
  // Corp Non-Reg ZAG.TO: 200 sh, avgCost $12, market price $15 ($3,000)
  // Sell 100 sh at custom limit price $18 -> proceeds $1,800, remaining 100 sh @ $15 = $1,500
  // Taxable gain = (18 - 12) * 100 = +$600
  const res = computeAllocationMatrix({
    ...BASE_INPUT,
    includeCash: true,
    sellModels: {
      "h-corp-zag": { enabled: true, sharesToSell: 100, salePrice: 18 },
    },
  });
  assertAllInvariants(res, "custom-sale-price");

  const zag = res.holdingRows.find((r) => r.holdingId === "h-corp-zag")!;
  assertClose(zag.sellProceedsHome, 1800, "Custom sale proceeds = 1800");
  assertClose(zag.modeledMarketValueHome, 1500, "Remaining shares valued at market price 1500");
  assertClose(zag.estimatedGainLossHome, 600, "Taxable gain reflects custom sale price ($18 - $12) * 100");
  // Total portfolio in cash mode rises by +$300 (1800 proceeds vs 1500 market value)
  assertClose(res.summary.modeledTotalHome, res.summary.currentTotalHome + 300, "Cash mode captures limit price premium");

  console.log("✓ Test 9: Custom sale price override & taxable gain accuracy passed");
}

// =========================================================================
// TEST 10: Missing Live Price Fallback to Book Value
// =========================================================================
{
  const privSec: MatrixSecurity = {
    id: "s-priv",
    symbol: "PRIV.FUND",
    name: "Private Debt Fund",
    type: "Mutual Fund",
    currency: "CAD",
    assetAllocations: JSON.stringify([{ categoryId: "cat-fi", weight: 1.0 }]),
  };
  const privHolding: MatrixHolding = {
    id: "h-priv",
    accountId: "a-tfsa",
    securityId: "s-priv",
    shares: 100,
    averageCost: 50, // $5,000 book value, no entry in PRICES
  };
  const res = computeAllocationMatrix({
    ...BASE_INPUT,
    securities: [...SECURITIES, privSec],
    holdings: [privHolding],
    filterAccountIds: ["a-tfsa"],
    sellModels: {
      "h-priv": { enabled: true, sharesToSell: 40 },
    },
  });
  assertAllInvariants(res, "missing-price-fallback");

  assertClose(res.summary.currentHoldingsTotalHome, 5000, "Fallback book value = 5000");
  assertClose(res.summary.totalSellProceedsHome, 2000, "40% sell proceeds = 2000");
  assertClose(res.summary.modeledHoldingsTotalHome, 3000, "60% remaining = 3000");
  assertClose(res.holdingRows[0].estimatedGainLossHome, 0, "Zero gain when sold at fallback book value");

  console.log("✓ Test 10: Missing live price fallback to book value passed");
}

// =========================================================================
// TEST 11: Buy Assigned to Filtered-Out Account Does Not Pollute Filtered View
// =========================================================================
{
  const res = computeAllocationMatrix({
    ...BASE_INPUT,
    filterPortfolioIds: ["p-personal"], // excludes a-nonreg
    buyModels: [
      {
        id: "buy-in-filtered-out",
        accountId: "a-nonreg",
        securityId: "s-zag",
        symbol: "ZAG.TO",
        name: "BMO Aggregate Bond ETF",
        currency: "CAD",
        price: 15,
        shares: 1000,
        amount: 15000,
        included: true,
      },
    ],
  });
  assertAllInvariants(res, "filtered-out-account-buy");

  assert.equal(res.summary.activeBuyCount, 0);
  assertClose(res.summary.totalBuyCostHome, 0, "Filtered-out buy excluded from totals");
  assertClose(res.summary.modeledTotalHome, 16000, "Personal portfolio unchanged");

  console.log("✓ Test 11: Filtered-out account buy isolation passed");
}

// =========================================================================
// TEST 12: Multi-Account Same Security: Sell in Acct 1 + Buy in Acct 2 + Weight Override
// =========================================================================
{
  const res = computeAllocationMatrix({
    ...BASE_INPUT,
    securityWeightOverrides: {
      "s-xeqt": { "cat-can": 20, "cat-us": 50, "cat-intl": 30 },
    },
    sellModels: {
      "h-tfsa-xeqt": { enabled: true, sharesToSell: 50 }, // -50 sh in TFSA (-$1,500)
    },
    buyModels: [
      {
        id: "buy-xeqt-rrsp",
        accountId: "a-rrsp",
        securityId: "s-xeqt",
        symbol: "XEQT.TO",
        name: "iShares Core Equity ETF",
        currency: "CAD",
        price: 30,
        shares: 80,
        amount: 2400, // +80 sh in RRSP (+$2,400)
        included: true,
      },
    ],
  });
  assertAllInvariants(res, "multi-acct-sell-buy-override");

  // Holding rows still list TFSA & RRSP XEQT separately with overridden weights (20/50/30)
  const xeqtRows = res.holdingRows.filter((r) => r.symbol === "XEQT.TO");
  assert.equal(xeqtRows.length, 2);
  assert.equal(xeqtRows[0].hasModelOverride, true);
  assertClose(xeqtRows[0].categoryWeights["cat-us"], 50, "Overridden US weight = 50%");

  // Holding total nets shares: 300 - 50 + 80 = 330 shares = $9,900
  const xeqtTot = res.holdingTotals.find((h) => h.symbol === "XEQT.TO")!;
  assertClose(xeqtTot.currentShares, 300, "XEQT current shares");
  assertClose(xeqtTot.sharesSold, 50, "XEQT sold shares");
  assertClose(xeqtTot.sharesBought, 80, "XEQT bought shares");
  assertClose(xeqtTot.modeledShares, 330, "XEQT modeled shares");
  assertClose(xeqtTot.modeledValueHome, 9900, "XEQT modeled value = 330 * 30");

  console.log("✓ Test 12: Multi-account same security sell + buy + weight override passed");
}

// =========================================================================
// TEST 13: Total Liquidation Edge Case (Zero Division / NaN Protection)
// =========================================================================
{
  const fullSellAll = {
    "h-tfsa-xeqt": { enabled: true, sharesToSell: 100 },
    "h-rrsp-xeqt": { enabled: true, sharesToSell: 200 },
    "h-rrsp-vti": { enabled: true, sharesToSell: 20 },
    "h-corp-zag": { enabled: true, sharesToSell: 200 },
  };

  // Holdings Only mode -> 0 modeled total, zero NaNs
  const liqHoldingsOnly = computeAllocationMatrix({
    ...BASE_INPUT,
    includeCash: false,
    sellModels: fullSellAll,
  });
  assertAllInvariants(liqHoldingsOnly, "total-liquidation-holdings-only");
  assertClose(liqHoldingsOnly.summary.modeledTotalHome, 0, "Total liquidation modeled total = 0");
  for (const c of liqHoldingsOnly.categoryTotals) {
    assert.ok(isFinite(c.modeledPct), `No NaN in ${c.name} modeledPct`);
    assertClose(c.modeledPct, 0, `${c.name} modeledPct = 0`);
  }

  // Cash mode -> 100% Cash, total conserved!
  const liqCashMode = computeAllocationMatrix({
    ...BASE_INPUT,
    includeCash: true,
    sellModels: fullSellAll,
  });
  assertAllInvariants(liqCashMode, "total-liquidation-cash-mode");
  assertClose(liqCashMode.summary.modeledTotalHome, liqCashMode.summary.currentTotalHome, "Cash mode conserves total on full liquidation");
  const cashCat = liqCashMode.categoryTotals.find((c) => c.categoryId === "cat-cash")!;
  assertClose(cashCat.modeledPct, 100, "Full liquidation -> 100% Cash");

  console.log("✓ Test 13: Total liquidation edge case (NaN-free in both modes) passed");
}

// =========================================================================
// TEST 14: Fractional Shares & High-Precision Multi-Currency Stress Test
// =========================================================================
{
  const fracSec: MatrixSecurity = {
    id: "s-frac",
    symbol: "VT",
    name: "Vanguard Total World Stock ETF",
    type: "ETF",
    currency: "USD",
    assetAllocations: JSON.stringify([
      { categoryId: "cat-us", weight: 0.3333 },
      { categoryId: "cat-intl", weight: 0.3333 },
      { categoryId: "cat-can", weight: 0.3334 },
    ]),
  };
  const res = computeAllocationMatrix({
    ...BASE_INPUT,
    usdCadRate: 1.3742,
    includeCash: true,
    securities: [...SECURITIES, fracSec],
    prices: [...PRICES, { symbol: "VT", price: 112.73, currency: "USD" }],
    holdings: [
      ...HOLDINGS,
      { id: "h-frac", accountId: "a-rrsp", securityId: "s-frac", shares: 12.3456, averageCost: 98.12 },
    ],
    sellModels: {
      "h-frac": { enabled: true, sharesToSell: 4.5678 },
      "h-tfsa-xeqt": { enabled: true, sharesToSell: 33.3333 },
    },
    buyModels: [
      {
        id: "buy-frac",
        accountId: "a-tfsa",
        securityId: null,
        symbol: "AVUV",
        name: "Avantis US Small Cap Value",
        currency: "USD",
        price: 91.47,
        shares: 17.8291,
        amount: 17.8291 * 91.47,
        included: true,
        customWeights: { "cat-us": 98.5, "cat-cash": 1.5 },
      },
    ],
  });
  assertAllInvariants(res, "fractional-precision-stress");
  console.log("✓ Test 14: Fractional shares & FX precision stress test passed");
}

// =========================================================================
// TEST 15: Deterministic 200-Scenario Randomized Property-Based Fuzz Test
// =========================================================================
{
  // Mulberry32 deterministic PRNG for 100% reproducible fuzz testing
  let seed = 0x517cc1b7;
  const rand = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let trial = 0; trial < 200; trial++) {
    const homeCurrency = rand() > 0.5 ? "CAD" : "USD";
    const usdCadRate = 1.2 + rand() * 0.35;
    const includeCash = rand() > 0.5;

    const filterPortfolioIds =
      rand() > 0.65 ? [PORTFOLIOS[Math.floor(rand() * PORTFOLIOS.length)].id] : [];
    const filterAccountIds =
      rand() > 0.65
        ? ACCOUNTS.slice(0, 3)
            .filter(() => rand() > 0.4)
            .map((a) => a.id)
        : [];

    const sellModels: Record<string, { enabled: boolean; sharesToSell: number; salePrice?: number }> = {};
    for (const h of HOLDINGS) {
      if (rand() > 0.45) {
        const mode = rand();
        const shares = Number(h.shares);
        const sharesToSell =
          mode < 0.3 ? shares : mode < 0.8 ? shares * rand() : shares * 1.5; // includes >100% clamp test
        sellModels[h.id] = {
          enabled: rand() > 0.15,
          sharesToSell,
          salePrice: rand() > 0.7 ? 10 + rand() * 300 : undefined,
        };
      }
    }

    const buyCount = Math.floor(rand() * 5);
    const buyModels = [];
    for (let i = 0; i < buyCount; i++) {
      const isBlank = rand() < 0.25;
      const acct = ACCOUNTS[Math.floor(rand() * 3)];
      const symPool = ["XEQT.TO", "VTI", "ZAG.TO", "CUSTOM1.TO", "NEWETF"];
      const symbol = isBlank ? "" : symPool[Math.floor(rand() * symPool.length)];
      const price = 5 + rand() * 200;
      const shares = rand() * 250;
      const customWeights: Record<string, number> = {};
      if (!isBlank && rand() > 0.3) {
        for (const cat of CATEGORIES) {
          if (rand() > 0.55) {
            customWeights[cat.id] = Math.round(rand() * 60);
          }
        }
      }
      buyModels.push({
        id: `fuzz-buy-${trial}-${i}`,
        accountId: rand() > 0.1 ? acct.id : "",
        securityId: SECURITIES.find((s) => s.symbol === symbol)?.id ?? null,
        symbol,
        name: symbol ? `Fuzz ${symbol}` : "",
        currency: rand() > 0.5 ? "CAD" : "USD",
        price,
        shares,
        amount: shares * price,
        included: rand() > 0.2,
        customWeights: Object.keys(customWeights).length > 0 ? customWeights : null,
      });
    }

    const res = computeAllocationMatrix({
      ...BASE_INPUT,
      homeCurrency,
      usdCadRate,
      includeCash,
      filterPortfolioIds,
      filterAccountIds,
      sellModels,
      buyModels,
    });

    assertAllInvariants(res, `fuzz-${trial}`);

    // Extra finite-number safety across all numeric summary fields
    for (const [k, v] of Object.entries(res.summary)) {
      if (typeof v === "number") {
        assert.ok(isFinite(v), `[fuzz-${trial}] summary.${k} must be finite, got ${v}`);
      }
    }
  }

  console.log("✓ Test 15: 200-scenario randomized property-based fuzz test passed");
}

console.log("--- ALL ALLOCATION MATRIX TESTS PASSED SUCCESSFULLY ---");
