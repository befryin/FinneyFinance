import { db, transactionTypes } from "@workspace/db";
import { logger } from "./logger";

export async function seedTransactionTypes() {
  const typesCount = await db.select().from(transactionTypes);
  if (typesCount.length > 0) {
    return;
  }

  logger.info("Seeding default transaction types...");

  const defaultTypes = [
    // Standard outflows
    { id: crypto.randomUUID(), name: "Buy", cashImpact: "decrease", costBasisImpact: "increase", sharesImpact: "increase", isSystem: true },
    { id: crypto.randomUUID(), name: "Withdrawal", cashImpact: "decrease", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Transfer Out", cashImpact: "decrease", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Fee", cashImpact: "decrease", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Tax", cashImpact: "decrease", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    
    // Standard inflows
    { id: crypto.randomUUID(), name: "Sell", cashImpact: "increase", costBasisImpact: "decrease", sharesImpact: "decrease", isSystem: true },
    { id: crypto.randomUUID(), name: "Dividend", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Interest", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Deposit", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Contribution", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Transfer In", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Capital Gain Distribution", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Stock Lending", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    
    // Neutral cash impacts or special handling
    { id: crypto.randomUUID(), name: "Return of Capital", cashImpact: "none", costBasisImpact: "decrease", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Distribution", cashImpact: "none", costBasisImpact: "none", sharesImpact: "none", isSystem: true }, // Neutral or specific logic
    { id: crypto.randomUUID(), name: "Reinvested Dividend", cashImpact: "none", costBasisImpact: "increase", sharesImpact: "increase", isSystem: true },
    { id: crypto.randomUUID(), name: "Currency Conversion", cashImpact: "decrease", costBasisImpact: "none", sharesImpact: "none", isSystem: true }, // Decreases source cash, increases target
    { id: crypto.randomUUID(), name: "Cash", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true }, // Cash adjustments
    { id: crypto.randomUUID(), name: "Stock Split", cashImpact: "none", costBasisImpact: "none", sharesImpact: "increase", isSystem: true },
  ];

  for (const type of defaultTypes) {
    try {
      await db.insert(transactionTypes).values(type);
    } catch (e) {
      // Ignore unique constraint errors if concurrent seeding
    }
  }
}
