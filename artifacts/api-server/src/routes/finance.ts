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
  if (req.user?.role === "admin") {
    res.json(allAccts);
    return;
  }

  // Filter based on perms
  const perms = await db.select().from(accountPermissions).where(eq(accountPermissions.userId, req.user!.id));
  const allowedIds = perms.map(p => p.accountId);
  const filtered = allAccts.filter(a => allowedIds.includes(a.id));
  res.json(filtered);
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

export default router;
