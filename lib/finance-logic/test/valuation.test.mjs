import assert from "node:assert/strict";
import {
  convertCurrency,
  calculateAccountCash,
  valueHolding,
} from "../src/valuation.ts";

console.log("--- Starting Valuation & FX Tests ---");

// 1. convertCurrency
{
  assert.equal(convertCurrency(100, "CAD", "CAD", 1.4), 100);
  assert.equal(convertCurrency(100, "USD", "CAD", 1.4), 140);
  assert.ok(Math.abs(convertCurrency(140, "CAD", "USD", 1.4) - 100) < 1e-9);
  // Case-insensitive & fallback to 1 when rate <= 0
  assert.equal(convertCurrency(100, "usd", "cad", 1.35), 135);
  assert.equal(convertCurrency(100, "USD", "CAD", 0), 100);
  assert.equal(convertCurrency(100, "USD", "CAD", -1), 100);
  assert.equal(convertCurrency(NaN, "USD", "CAD", 1.4), 0);
  console.log("✓ convertCurrency tests passed");
}

// 2. calculateAccountCash
{
  const cashCAD = calculateAccountCash({ CAD: 1000, USD: 500 }, "CAD", 1.4);
  assert.equal(cashCAD.totalCAD, 1000);
  assert.equal(cashCAD.totalUSD, 500);
  assert.equal(cashCAD.totalHome, 1700);

  const cashUSD = calculateAccountCash({ CAD: 1400, USD: 500 }, "USD", 1.4);
  assert.ok(Math.abs(cashUSD.totalHome - 1500) < 1e-9);

  const emptyCash = calculateAccountCash(null, "CAD", 1.4);
  assert.equal(emptyCash.totalHome, 0);
  console.log("✓ calculateAccountCash tests passed");
}

// 3. valueHolding — USD security valued in CAD home currency
{
  const val = valueHolding(
    { accountId: "a1", securityId: "s1", shares: 10, averageCost: 100 },
    { id: "s1", symbol: "AAPL", currency: "USD" },
    { id: "a1", currency: "USD" },
    { symbol: "AAPL", price: 120, currency: "USD", change: 2 },
    "CAD",
    1.4,
  );

  assert.equal(val.bookValue, 1000);
  assert.equal(val.homeBookValue, 1400);
  assert.equal(val.marketValue, 1200);
  assert.equal(val.homeMarketValue, 1680);
  assert.equal(val.gain, 280);
  assert.ok(Math.abs(val.gainPct - 20) < 1e-9);
  assert.equal(val.dayChange, 20);
  assert.equal(val.homeDayChange, 28);
  assert.ok(Math.abs(val.dayChangePct - (2 / 118) * 100) < 1e-9);
  console.log("✓ valueHolding USD->CAD tests passed");
}

// 4. valueHolding — Missing or zero price falls back to book value
{
  const valMissing = valueHolding(
    { accountId: "a1", securityId: "s1", shares: 10, averageCost: 50 },
    { id: "s1", symbol: "PRIV", currency: "CAD" },
    { id: "a1", currency: "CAD" },
    null,
    "CAD",
    1.4,
  );
  assert.equal(valMissing.homeMarketValue, 500);
  assert.equal(valMissing.gain, 0);

  const valZeroPrice = valueHolding(
    { accountId: "a1", securityId: "s1", shares: 10, averageCost: 50 },
    { id: "s1", symbol: "PRIV", currency: "CAD" },
    { id: "a1", currency: "CAD" },
    { symbol: "PRIV", price: 0, currency: "CAD" },
    "CAD",
    1.4,
  );
  assert.equal(valZeroPrice.homeMarketValue, 500);
  assert.equal(valZeroPrice.gain, 0);
  console.log("✓ valueHolding missing/zero price fallback tests passed");
}

// 5. valueHolding — Explicit bookValue override & changePct fallback (percentage points)
{
  const val = valueHolding(
    { accountId: "a1", securityId: "s1", shares: 10, averageCost: 50, bookValue: 480 },
    { id: "s1", symbol: "XEQT.TO", currency: "CAD" },
    { id: "a1", currency: "CAD" },
    { symbol: "XEQT.TO", price: 60, currency: "CAD", change: null, changePct: 2.5 },
    "CAD",
    1.4,
  );
  assert.equal(val.homeBookValue, 480);
  assert.equal(val.homeMarketValue, 600);
  assert.equal(val.gain, 120);
  assert.equal(val.gainPct, 25);
  assert.ok(Math.abs(val.dayChangePct - 2.5) < 1e-9);

  // Small sub-1% day move (e.g. +0.42%) must NOT be multiplied by 100
  const valSmallMove = valueHolding(
    { accountId: "a1", securityId: "s1", shares: 10, averageCost: 50, bookValue: 500 },
    { id: "s1", symbol: "XEQT.TO", currency: "CAD" },
    { id: "a1", currency: "CAD" },
    { symbol: "XEQT.TO", price: 50.21, currency: "CAD", change: null, changePct: 0.42 },
    "CAD",
    1.4,
  );
  assert.ok(Math.abs(valSmallMove.dayChangePct - 0.42) < 1e-9);
  console.log("✓ valueHolding bookValue override & changePct fallback tests passed");
}

console.log("--- ALL VALUATION TESTS PASSED SUCCESSFULLY ---");
