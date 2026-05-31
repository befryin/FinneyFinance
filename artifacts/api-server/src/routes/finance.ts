import { Router } from "express";
import { db, portfolios, accounts, transactions, holdings, accountPermissions } from "@workspace/db";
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
  const balancesByAccount = new Map<string, Record<string, number>>();
  for (const id of accountIds) {
    balancesByAccount.set(id, {});
  }

  for (const tx of allTxs) {
    const bals = balancesByAccount.get(tx.accountId)!;
    if (bals[tx.currency] === undefined) bals[tx.currency] = 0;
    
    const amt = tx.amount || 0;
    
    switch (tx.type.toLowerCase()) {
      case "deposit":
      case "contribution":
      case "transfer in":
      case "dividend":
      case "interest":
      case "capital gain distribution":
      case "cash":
      case "stock lending":
        bals[tx.currency] += amt;
        break;
      case "withdrawal":
      case "transfer out":
      case "fee":
      case "tax":
        bals[tx.currency] -= amt;
        break;
      case "buy":
        bals[tx.currency] -= amt; // UI usually sets amount = shares * price + commission
        break;
      case "sell":
        bals[tx.currency] += amt; // UI usually sets amount = shares * price - commission
        break;
      case "currency_conversion":
        bals[tx.currency] -= amt; // subtract from source currency
        if (tx.targetCurrency) {
          if (bals[tx.targetCurrency] === undefined) bals[tx.targetCurrency] = 0;
          bals[tx.targetCurrency] += (tx.targetAmount || 0);
        }
        break;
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

  const canView = await checkAccountAccess(req, accountId, "view");
  if (!canView) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const txs = await db.select().from(transactions).where(eq(transactions.accountId, accountId));
  res.json(txs);
});

router.post("/accounts/:accountId/transactions", async (req: AuthRequest, res) => {
  const { accountId } = req.params;
  const canEdit = await checkAccountAccess(req, accountId, "edit");
  if (!canEdit) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const tx = req.body;
  await db.insert(transactions).values({
    id: tx.id || crypto.randomUUID(),
    accountId,
    ...tx
  });
  res.json({ success: true });
});
router.post("/accounts/:accountId/recalculate-holdings", async (req: AuthRequest, res) => {
  const { accountId } = req.params;
  const canEdit = await checkAccountAccess(req, accountId, "edit");
  if (!canEdit) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const txs = await db.select().from(transactions).where(eq(transactions.accountId, accountId));
  
  const holdingsMap = new Map<string, { shares: number, costBase: number }>();
  for (const tx of txs) {
    if (!tx.securityId) continue;
    const isBuy = tx.type === 'Buy' || tx.type === 'Reinvested Dividend';
    const isSell = tx.type === 'Sell';
    const isRoC = tx.type === 'Return of Capital';
    if (!isBuy && !isSell && !isRoC) continue;

    const current = holdingsMap.get(tx.securityId) || { shares: 0, costBase: 0 };
    const shares = tx.shares || 0;
    const amount = tx.amount || 0;

    if (isBuy) {
      current.shares += shares;
      current.costBase += amount;
    } else if (isSell) {
      if (current.shares > 0) {
        const avgCost = current.costBase / current.shares;
        current.shares -= shares;
        current.costBase -= shares * avgCost;
      }
    } else if (isRoC) {
      current.costBase -= amount;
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

  res.json({ success: true });
});

export default router;
