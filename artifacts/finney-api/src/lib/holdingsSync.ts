import crypto from "crypto";
import { db, transactions, holdings, transactionTypes } from "@workspace/db";
import { eq } from "drizzle-orm";
import { calculateHoldings } from "@workspace/finance-logic";

export function recalculateAccountHoldingsSync(
  accountId: string,
  txClient?: any,
): void {
  if (!accountId) return;

  const runRecalc = (client: any) => {
    const txs = client
      .select()
      .from(transactions)
      .where(eq(transactions.accountId, accountId))
      .all();
    const allTxTypes = client.select().from(transactionTypes).all();
    const txTypeMap = new Map<string, (typeof allTxTypes)[0]>();
    for (const t of allTxTypes) {
      txTypeMap.set(t.name.toLowerCase(), t);
    }

    const newHoldings = calculateHoldings(
      txs as any,
      accountId,
      txTypeMap as any,
    );

    client.delete(holdings).where(eq(holdings.accountId, accountId)).run();

    if (newHoldings.length > 0) {
      client
        .insert(holdings)
        .values(
          newHoldings.map((h: any) => ({
            id: crypto.randomUUID(),
            accountId: h.accountId,
            securityId: h.securityId,
            shares: h.shares,
            averageCost: h.averageCost,
          })),
        )
        .run();
    }
  };

  if (txClient) {
    runRecalc(txClient);
  } else {
    db.transaction((tx) => runRecalc(tx), { behavior: "immediate" });
  }
}
