import { Router } from "express";
import { db, portfolios, accounts, transactions, holdings, accountPermissions, transactionTypes } from "@workspace/db";
import { eq, inArray, and } from "drizzle-orm";
import { requireAuth, AuthRequest } from "../middlewares/auth";

const router = Router();
router.use(requireAuth);

// Helper to check if a user has access to an account
async function checkAccountAccess(req: AuthRequest, accountId: string, level: "view" | "edit" = "view") {
  if (req.user?.role === "admin") return true;
  if (!req.user?.id) return false;

  const perms = await db.select().from(accountPermissions).where(
    and(
      eq(accountPermissions.userId, req.user.id),
      eq(accountPermissions.accountId, accountId)
    )
  );

  if (perms.length === 0) return false;
  if (level === "edit" && perms[0].permissionLevel !== "edit") return false;
  
  return true;
}

// Fetch Portfolios (for now we return all, or just those they have accounts for)
router.get("/portfolios", async (req: AuthRequest, res) => {
  const allPorts = await db.select().from(portfolios);
  res.json(allPorts);
});

router.post("/portfolios", async (req: AuthRequest, res) => {
  if (req.user?.role !== "admin") {
    res.status(403).json({ error: "Only admins can create portfolios" });
    return;
  }
  const { id, name, baseCurrency, createdAt } = req.body;
  await db.insert(portfolios).values({
    id: id || crypto.randomUUID(),
    name,
    baseCurrency: baseCurrency || "CAD",
    createdAt: createdAt || new Date().toISOString()
  });
  res.json({ success: true });
});

// Accounts
router.get("/accounts", async (req: AuthRequest, res) => {
  const allAccts = await db.select().from(accounts);
  
  let filtered = allAccts;
  if (req.user?.role !== "admin") {
    const perms = await db.select().from(accountPermissions).where(eq(accountPermissions.userId, req.user!.id));
    const allowedIds = perms.map(p => p.accountId);
    filtered = allAccts.filter(a => allowedIds.includes(a.id));
  }

  const accountIds = filtered.map(a => a.id);
  if (accountIds.length === 0) {
    res.json([]);
    return;
  }

  // Calculate balances based on transactions
  const allTxs = await db.select().from(transactions).where(inArray(transactions.accountId, accountIds));
  const allTxTypes = await db.select().from(transactionTypes);
  const txTypeMap = new Map<string, typeof allTxTypes[0]>();
  for (const t of allTxTypes) {
    txTypeMap.set(t.name.toLowerCase(), t);
  }

  const balancesByAccount = new Map<string, Record<string, number>>();
  for (const id of accountIds) {
    balancesByAccount.set(id, {});
  }

  for (const tx of allTxs) {
    const bals = balancesByAccount.get(tx.accountId)!;
    if (bals[tx.currency] === undefined) bals[tx.currency] = 0;
    
    const amt = Math.abs(tx.amount || 0);
    const c = Math.abs(tx.commission || 0);
    
    if (tx.type.toLowerCase() === "currency_conversion" || tx.type.toLowerCase() === "currency conversion") {
      bals[tx.currency] -= (amt + c); // subtract from source currency
      if (tx.targetCurrency) {
        if (bals[tx.targetCurrency] === undefined) bals[tx.targetCurrency] = 0;
        bals[tx.targetCurrency] += Math.abs(tx.targetAmount || 0);
      }
      continue;
    }

    const typeDef = txTypeMap.get(tx.type.toLowerCase());
    if (typeDef) {
      if (typeDef.cashImpact === 'increase') {
        bals[tx.currency] += (amt - c);
      } else if (typeDef.cashImpact === 'decrease') {
        bals[tx.currency] -= (amt + c);
      } else {
        bals[tx.currency] -= c;
      }
    }
  }

  const enriched = filtered.map(a => ({
    ...a,
    balances: balancesByAccount.get(a.id) || {}
  }));

  res.json(enriched);
});

router.post("/accounts", async (req: AuthRequest, res) => {
  if (req.user?.role !== "admin") {
    res.status(403).json({ error: "Only admins can create accounts" });
    return;
  }
  const { id, portfolioId, name, type, institution, currency } = req.body;
  await db.insert(accounts).values({
    id: id || crypto.randomUUID(),
    portfolioId,
    name,
    type,
    institution,
    currency
  });
  // Auto-grant admin edit access
  await db.insert(accountPermissions).values({
    id: crypto.randomUUID(),
    userId: req.user!.id,
    accountId: id,
    permissionLevel: "edit"
  });
  res.json({ success: true });
});

// Transactions
router.get("/accounts/:accountId/transactions", async (req: AuthRequest, res) => {
  const { accountId } = req.params;
  
  if (accountId === "all") {
    if (req.user?.role === "admin") {
      const txs = await db.select().from(transactions);
      res.json(txs);
      return;
    } else {
      const perms = await db.select().from(accountPermissions).where(eq(accountPermissions.userId, req.user!.id));
      const allowedIds = perms.map(p => p.accountId);
      if (allowedIds.length === 0) {
        res.json([]);
        return;
      }
      const txs = await db.select().from(transactions).where(inArray(transactions.accountId, allowedIds));
      res.json(txs);
      return;
    }
  }

  const canView = await checkAccountAccess(req, accountId as string, "view");
  if (!canView) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const txs = await db.select().from(transactions).where(eq(transactions.accountId, accountId as string));
  res.json(txs);
});

router.post("/accounts/:accountId/transactions", async (req: AuthRequest, res) => {
  const { accountId } = req.params;
  const canEdit = await checkAccountAccess(req, accountId as string, "edit");
  if (!canEdit) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const tx = req.body;
  await db.insert(transactions).values({
    id: tx.id || crypto.randomUUID(),
    accountId: accountId as string,
    ...tx
  });
  res.json({ success: true });
});

export async function recalculateAccountHoldings(accountId: string) {
  const txs = await db.select().from(transactions).where(eq(transactions.accountId, accountId));
  const allTxTypes = await db.select().from(transactionTypes);
  const txTypeMap = new Map<string, typeof allTxTypes[0]>();
  for (const t of allTxTypes) {
    txTypeMap.set(t.name.toLowerCase(), t);
  }
  
  const holdingsMap = new Map<string, { shares: number, costBase: number }>();
  for (const tx of txs) {
    if (!tx.securityId) continue;
    
    const typeDef = txTypeMap.get(tx.type.toLowerCase());
    if (!typeDef) continue;
    
    // Skip if there's no impact on shares or cost basis
    if (typeDef.sharesImpact === 'none' && typeDef.costBasisImpact === 'none') continue;

    const current = holdingsMap.get(tx.securityId) || { shares: 0, costBase: 0 };
    const shares = Math.abs(tx.shares || 0);
    const amount = Math.abs(tx.amount || 0);

    // Apply share impacts
    if (typeDef.sharesImpact === 'increase') {
      current.shares += shares;
    } else if (typeDef.sharesImpact === 'decrease') {
      current.shares -= shares;
    }

    // Apply cost basis impacts
    if (typeDef.costBasisImpact === 'increase') {
      current.costBase += amount;
    } else if (typeDef.costBasisImpact === 'decrease') {
      // If it's a Sell, the cost base is reduced proportionally based on average cost of shares sold
      if (tx.type.toLowerCase() === 'sell') {
        const prevShares = current.shares + shares; // current.shares was just reduced above
        if (prevShares > 0) {
          const avgCost = current.costBase / prevShares;
          current.costBase -= shares * avgCost;
        }
      } else {
        // Simple reduction (e.g. Return of Capital)
        current.costBase -= amount;
      }
    }

    holdingsMap.set(tx.securityId, current);
  }

  await db.delete(holdings).where(eq(holdings.accountId, accountId));

  const newHoldings = [];
  for (const [secId, data] of holdingsMap.entries()) {
    if (data.shares > 0.0001) {
      newHoldings.push({
        id: crypto.randomUUID(),
        accountId,
        securityId: secId,
        shares: data.shares,
        averageCost: data.costBase / data.shares
      });
    }
  }

  if (newHoldings.length > 0) {
    await db.insert(holdings).values(newHoldings);
  }
}

router.post("/accounts/:accountId/recalculate-holdings", async (req: AuthRequest, res) => {
  const { accountId } = req.params;
  const canEdit = await checkAccountAccess(req, accountId as string, "edit");
  if (!canEdit) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  await recalculateAccountHoldings(accountId as string);
  res.json({ success: true });
});

router.post("/transaction-types/:id/reassign-and-delete", async (req: AuthRequest, res) => {
  if (req.user?.role !== "admin") {
    res.status(403).json({ error: "Only admins can reassign transaction types" });
    return;
  }
  const { id } = req.params;
  const { replacementTypeName } = req.body;

  try {
    const typeId = id as string;
    const typeToDelete = await db.select().from(transactionTypes).where(eq(transactionTypes.id, typeId)).get();
    if (!typeToDelete) {
      res.status(404).json({ error: "Transaction type not found" });
      return;
    }
    if (typeToDelete.isSystem) {
      res.status(400).json({ error: "Cannot delete a system transaction type" });
      return;
    }

    if (replacementTypeName) {
      // Find affected accounts before reassigning
      const affectedTxs = await db.select({ accountId: transactions.accountId }).from(transactions).where(eq(transactions.type, typeToDelete.name));
      const affectedAccountIds = [...new Set(affectedTxs.map(t => t.accountId))];

      // Reassign transactions
      await db.update(transactions)
        .set({ type: replacementTypeName })
        .where(eq(transactions.type, typeToDelete.name));
        
      // Recalculate holdings for affected accounts
      for (const accId of affectedAccountIds) {
        await recalculateAccountHoldings(accId);
      }
    } else {
      // Check if there are any transactions using this type
      const existingTxs = await db.select().from(transactions).where(eq(transactions.type, typeToDelete.name)).limit(1);
      if (existingTxs.length > 0) {
        res.status(400).json({ error: "Transactions exist for this type. A replacement type is required." });
        return;
      }
    }

    // Now delete the type
    await db.delete(transactionTypes).where(eq(transactionTypes.id, typeId));
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
