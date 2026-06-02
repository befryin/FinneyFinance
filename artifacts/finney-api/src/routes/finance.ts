import { Router } from "express";
import { db, portfolios, accounts, transactions, holdings, accountPermissions, transactionTypes, securities, assetCategories } from "@workspace/db";
import { eq, inArray, and } from "drizzle-orm";
import { requireAuth, AuthRequest } from "../middlewares/auth";
import { calculateHoldings } from "@workspace/finance-logic";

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
    
    const typeLower = tx.type.toLowerCase();
    const hasSharesAndPrice = tx.shares && tx.pricePerShare != null;
    const amt = (hasSharesAndPrice && (typeLower === 'buy' || typeLower === 'sell'))
      ? Math.abs(tx.shares! * tx.pricePerShare!)
      : Math.abs(tx.amount || 0);
    const c = Math.abs(tx.commission || 0);
    
    if (typeLower === "currency_conversion" || typeLower === "currency conversion") {
      bals[tx.currency] -= (amt + c); // subtract from source currency
      if (tx.targetCurrency) {
        if (bals[tx.targetCurrency] === undefined) bals[tx.targetCurrency] = 0;
        bals[tx.targetCurrency] += Math.abs(tx.targetAmount || 0);
      }
      continue;
    }

    const typeDef = txTypeMap.get(typeLower);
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
  
  const newHoldings = calculateHoldings(txs as any, accountId, txTypeMap as any);

  await db.delete(holdings).where(eq(holdings.accountId, accountId));

  if (newHoldings.length > 0) {
    await db.insert(holdings).values(newHoldings.map(h => ({
      id: crypto.randomUUID(),
      accountId: h.accountId,
      securityId: h.securityId,
      shares: h.shares,
      averageCost: h.averageCost
    })));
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

// POST /securities/:id/update-allocation
router.post("/securities/:id/update-allocation", async (req: AuthRequest, res) => {
  const { id } = req.params;
  try {
    const sec = await db.select().from(securities).where(eq(securities.id, id)).get();
    if (!sec) {
      res.status(404).json({ error: "Security not found" });
      return;
    }
    const url = sec.portfolioInfoUrl;
    if (!url) {
      res.status(400).json({ error: "No portfolio info URL defined for this security" });
      return;
    }

    // Perform the scrape
    const response = await fetch(url, {
      headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
    });
    if (!response.ok) {
      res.status(502).json({ error: `Failed to fetch source page (HTTP ${response.status})` });
      return;
    }
    const html = await response.text();

    // Fetch all asset categories from DB so we can try to match them
    const allCats = await db.select().from(assetCategories);
    const catMap = new Map(allCats.map(c => [c.name.toLowerCase(), c.id]));

    // We can run regex matches to find percentages.
    const foundAllocations: { categoryId: string, weight: number }[] = [];
    let totalWeight = 0;

    // Loop over categories and look for matches in the page
    for (const cat of allCats) {
      // Look for: category name followed by whitespace/colon/dashes, then a percentage number
      const regexPatterns = [
        new RegExp(`${cat.name}\\s*[:\\-]?\\s*(\\d+(?:\\.\\d+)?)%`, "i"),
        new RegExp(`(\\d+(?:\\.\\d+)?)%\\s*(?:in|of)?\\s*${cat.name}`, "i"),
        new RegExp(`"${cat.name}"\\s*:\\s*(\\d+(?:\\.\\d+)?)`, "i"), // JSON style
        new RegExp(`'${cat.name}'\\s*:\\s*(\\d+(?:\\.\\d+)?)`, "i")
      ];
      for (const pattern of regexPatterns) {
        const match = html.match(pattern);
        if (match && match[1]) {
          const val = parseFloat(match[1]);
          if (val > 0 && val <= 100) {
            const weight = val / 100.0;
            foundAllocations.push({ categoryId: cat.id, weight });
            totalWeight += weight;
            break; // category matched
          }
        }
      }
    }

    // Fallback: If we couldn't match anything, look for common asset class keywords
    if (foundAllocations.length === 0) {
      const fallbackMappings = [
        { keywords: ["equity", "stock", "shares"], catId: catMap.get("equity") || catMap.get("stocks") },
        { keywords: ["fixed income", "bond", "debt"], catId: catMap.get("fixed income") || catMap.get("bonds") },
        { keywords: ["cash", "money market"], catId: catMap.get("cash") },
        { keywords: ["real estate", "reit"], catId: catMap.get("real estate") }
      ];

      for (const fallback of fallbackMappings) {
        if (!fallback.catId) continue;
        for (const kw of fallback.keywords) {
          const pattern = new RegExp(`${kw}\\s*[:\\-]?\\s*(\\d+(?:\\.\\d+)?)%`, "i");
          const match = html.match(pattern);
          if (match && match[1]) {
            const val = parseFloat(match[1]);
            if (val > 0 && val <= 100) {
              const weight = val / 100.0;
              foundAllocations.push({ categoryId: fallback.catId, weight });
              totalWeight += weight;
              break;
            }
          }
        }
      }
    }

    // Normalize weights to sum to 100% if they are close
    if (foundAllocations.length > 0) {
      if (Math.abs(totalWeight - 1.0) < 0.15) {
        foundAllocations.forEach(a => {
          a.weight = Number((a.weight / totalWeight).toFixed(4));
        });
      }
      
      const jsonAlloc = JSON.stringify(foundAllocations);
      await db.update(securities).set({ assetAllocations: jsonAlloc }).where(eq(securities.id, id));
      res.json({ success: true, assetAllocations: foundAllocations });
      return;
    }

    res.status(422).json({ error: "Could not extract asset allocations from URL content automatically. Please enter weights manually." });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
