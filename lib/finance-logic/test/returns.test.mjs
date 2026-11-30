import assert from "node:assert/strict";
import {
  calculateModifiedDietz,
  calculateTWR,
  xirr,
  buildXirrFlows,
  buildXirrFlowsForPeriod,
} from "../src/returns.ts";

console.log("--- Starting Return Calculation Tests ---");

// 1. calculateModifiedDietz — mid-year contribution
{
  const txs = [
    {
      id: "1",
      accountId: "a1",
      date: "2025-07-01",
      type: "Contribution",
      amount: 500,
      currency: "CAD",
    },
    // Out-of-range transaction should be ignored
    {
      id: "2",
      accountId: "a1",
      date: "2024-12-01",
      type: "Contribution",
      amount: 9999,
      currency: "CAD",
    },
  ];
  const r = calculateModifiedDietz(txs, 1000, 1650, "2025-01-01", "2026-01-01");
  // Expected: 150 / (1000 + 500 * 184/365) = 11.9803%
  assert.ok(Math.abs(r - 11.9803) < 0.01, `Expected ~11.98%, got ${r}`);
  console.log("✓ calculateModifiedDietz mid-year contribution & range filter passed");
}

// 2. calculateModifiedDietz — negative withdrawal sign normalization & signed cash adjustment
{
  const txs = [
    {
      id: "1",
      accountId: "a1",
      date: "2025-07-01",
      type: "Withdrawal",
      amount: -200, // stored negative should still be treated as outflow (-200)
      currency: "CAD",
    },
    {
      id: "2",
      accountId: "a1",
      date: "2025-07-01",
      type: "Cash",
      amount: -100, // negative cash adjustment is outflow (-100)
      currency: "CAD",
    },
  ];
  // Net CF = -300, endValue = 850, startValue = 1000 => Gain = 850 - 1000 - (-300) = +150
  const r = calculateModifiedDietz(txs, 1000, 850, "2025-01-01", "2026-01-01");
  // Denominator = 1000 - 300 * (184/365) = 848.767 => 150 / 848.767 = 17.6727%
  assert.ok(Math.abs(r - 17.6727) < 0.01, `Expected ~17.67%, got ${r}`);
  console.log("✓ calculateModifiedDietz withdrawal & signed cash tests passed");
}

// 3. calculateTWR
{
  const twr = calculateTWR([10, -10]);
  // (1.1 * 0.9 - 1) * 100 = -1%
  assert.ok(Math.abs(twr - -1) < 1e-9);
  assert.equal(calculateTWR([]), 0);
  console.log("✓ calculateTWR tests passed");
}

// 4. xirr — standard positive, steep negative (bisection fallback), small balance, invalid same-sign
{
  const rPos = xirr([
    { date: new Date("2025-01-01"), amount: -1000 },
    { date: new Date("2026-01-01"), amount: 1100 },
  ]);
  assert.ok(rPos !== null && Math.abs(rPos - 0.1) < 0.002, `Expected ~0.10, got ${rPos}`);

  // Steep loss (-80% in 1 year)
  const rNeg = xirr([
    { date: new Date("2025-01-01"), amount: -1000 },
    { date: new Date("2026-01-01"), amount: 200 },
  ]);
  assert.ok(rNeg !== null && Math.abs(rNeg - -0.8) < 0.005, `Expected ~-0.80, got ${rNeg}`);

  // Small balance ($10 -> $11 in 1 year = +10%, tests relative tolerance)
  const rSmall = xirr([
    { date: new Date("2025-01-01"), amount: -10 },
    { date: new Date("2026-01-01"), amount: 11 },
  ]);
  assert.ok(rSmall !== null && Math.abs(rSmall - 0.1) < 0.002, `Expected ~0.10, got ${rSmall}`);

  // Same-sign cash flows => null
  const rInvalid = xirr([
    { date: new Date("2025-01-01"), amount: -1000 },
    { date: new Date("2026-01-01"), amount: -500 },
  ]);
  assert.equal(rInvalid, null);
  console.log("✓ xirr tests passed");
}

// 5. buildXirrFlows — portfolio vs security level & signed cash
{
  const txs = [
    { id: "1", accountId: "a1", date: "2025-01-01", type: "Contribution", amount: 1000, currency: "CAD" },
    { id: "2", accountId: "a1", date: "2025-01-02", type: "Buy", amount: 1000, currency: "CAD", securityId: "s1" },
    { id: "3", accountId: "a1", date: "2025-06-01", type: "Dividend", amount: 50, currency: "CAD", securityId: "s1" },
    { id: "4", accountId: "a1", date: "2025-07-01", type: "Cash", amount: -100, currency: "CAD" },
  ];

  const portFlows = buildXirrFlows(txs, 1100, false);
  // Portfolio level: Contribution (-1000), Cash adjustment (+100), terminal (+1100) — Buy & Dividend excluded
  assert.equal(portFlows.length, 3);
  assert.equal(portFlows[0].amount, -1000);
  assert.equal(portFlows[1].amount, 100);
  assert.equal(portFlows[2].amount, 1100);

  const periodFlows = buildXirrFlowsForPeriod(
    txs,
    new Date("2025-03-01"),
    1050,
    1100,
  );
  // Start value (-1050), Cash adjustment (+100), terminal (+1100)
  assert.equal(periodFlows.length, 3);
  assert.equal(periodFlows[0].amount, -1050);
  assert.equal(periodFlows[1].amount, 100);
  assert.equal(periodFlows[2].amount, 1100);
  console.log("✓ buildXirrFlows & buildXirrFlowsForPeriod tests passed");
}

console.log("--- ALL RETURN CALCULATION TESTS PASSED SUCCESSFULLY ---");
