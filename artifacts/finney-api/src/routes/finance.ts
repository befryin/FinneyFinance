import { Router } from "express";
import {
  db,
  portfolios,
  accounts,
  transactions,
  holdings,
  accountPermissions,
  portfolioPermissions,
  transactionTypes,
  securities,
  assetCategories,
  appSettings,
  cdsTaxBreakdowns,
  ledgerTransactions,
  ledgerSplits,
  auditTrail,
  expenseCategories,
  autoCategoryRules,
  ledgerRecurringTransactions,
  contributionRecords,
} from "@workspace/db";
import { eq, inArray, and, gt, ne, or, like } from "drizzle-orm";
import { requireAuth, AuthRequest } from "../middlewares/auth";
import {
  calculateHoldings,
  calculateRunningBalances,
  sortTransactionsChronologically,
} from "@workspace/finance-logic";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { spawn, spawnSync } from "child_process";
import readline from "readline";
import { logger } from "../lib/logger";
import { recalculateAccountHoldingsSync } from "../lib/holdingsSync";

const router = Router();
router.use(requireAuth);

const YahooFinance = require("yahoo-finance2").default;
const yahooFinance = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

const CACHE_DIR = path.join(process.cwd(), "data", "cached_profiles");
fs.mkdirSync(CACHE_DIR, { recursive: true });

const ALLOWED_IMPORT_ROOT = path.resolve(
  process.env.FINNEY_IMPORT_DIR || path.join(process.cwd(), "data", "imports"),
);

function resolveAllowedImportDirectory(inputDir: unknown): string | null {
  if (!inputDir || typeof inputDir !== "string") return null;
  const resolvedRoot = fs.existsSync(ALLOWED_IMPORT_ROOT)
    ? fs.realpathSync(ALLOWED_IMPORT_ROOT)
    : ALLOWED_IMPORT_ROOT;
  const candidate = path.resolve(inputDir.trim());
  const normalized = fs.existsSync(candidate) ? fs.realpathSync(candidate) : candidate;
  if (
    normalized === resolvedRoot ||
    normalized.startsWith(resolvedRoot + path.sep)
  ) {
    return normalized;
  }
  return null;
}

function resolvePythonScriptPath(scriptFilename: string): string {
  const currentDir =
    typeof __dirname !== "undefined"
      ? __dirname
      : path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), "scripts", scriptFilename),
    path.resolve(process.cwd(), "../../scripts", scriptFilename),
    path.resolve(currentDir, "../../../../scripts", scriptFilename),
    path.resolve(currentDir, "../../../scripts", scriptFilename),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return candidates[0]!;
}

let cachedPythonBin: string | null = null;
function getPythonBinary(): string {
  if (cachedPythonBin) return cachedPythonBin;
  const candidates = [process.env.PYTHON_BIN, "python3", "python"].filter(
    (b): b is string => Boolean(b),
  );
  for (const bin of candidates) {
    try {
      const check = spawnSync(bin, ["--version"], { stdio: "ignore", timeout: 3000 });
      if (check.status === 0) {
        cachedPythonBin = bin;
        return bin;
      }
    } catch {
      // try next
    }
  }
  return "python3";
}

async function canMutateGlobalSecurity(
  req: AuthRequest,
  securityId: string,
): Promise<boolean> {
  if (req.user?.role === "admin") return true;
  if (!req.user?.id) return false;
  const editableList = await getAllowedAccountIds(req.user.id, true);
  if (editableList.length === 0) return false;
  const editableSet = new Set(editableList);

  const [txAccts, holdingAccts] = await Promise.all([
    db
      .selectDistinct({ accountId: transactions.accountId })
      .from(transactions)
      .where(eq(transactions.securityId, securityId)),
    db
      .selectDistinct({ accountId: holdings.accountId })
      .from(holdings)
      .where(eq(holdings.securityId, securityId)),
  ]);

  const referencingAccounts = new Set<string>();
  for (const r of txAccts) if (r.accountId) referencingAccounts.add(r.accountId);
  for (const r of holdingAccts) if (r.accountId) referencingAccounts.add(r.accountId);

  for (const accId of referencingAccounts) {
    if (!editableSet.has(accId)) return false;
  }
  return true;
}

function validateFmpBaseUrl(rawUrl?: string | null): string {
  const candidate = (rawUrl || "https://financialmodelingprep.com")
    .trim()
    .replace(/\/$/, "");
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("Invalid FMP Base URL");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("FMP Base URL must use HTTPS");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host !== "financialmodelingprep.com" &&
    !host.endsWith(".financialmodelingprep.com")
  ) {
    throw new Error(
      "FMP Base URL hostname must be financialmodelingprep.com",
    );
  }
  return `${parsed.origin}${parsed.pathname}`.replace(/\/$/, "");
}

async function getAllowedAccountIds(
  userId: string,
  requireEdit = false,
): Promise<string[]> {
  const acctPerms = await db
    .select()
    .from(accountPermissions)
    .where(eq(accountPermissions.userId, userId));
  const directAccountIds = acctPerms
    .filter((p) => !requireEdit || p.permissionLevel === "edit")
    .map((p) => p.accountId);
  const explicitlyRestrictedToView = new Set(
    acctPerms
      .filter((p) => p.permissionLevel !== "edit")
      .map((p) => p.accountId),
  );

  const portPerms = await db
    .select()
    .from(portfolioPermissions)
    .where(eq(portfolioPermissions.userId, userId));
  const portIds = portPerms
    .filter((p) => !requireEdit || p.permissionLevel === "edit")
    .map((p) => p.portfolioId);

  let portfolioAccountIds: string[] = [];
  if (portIds.length > 0) {
    const acctsInPortfolios = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(inArray(accounts.portfolioId, portIds));
    portfolioAccountIds = acctsInPortfolios
      .map((a) => a.id)
      .filter((id) => !requireEdit || !explicitlyRestrictedToView.has(id));
  }

  return Array.from(new Set([...directAccountIds, ...portfolioAccountIds]));
}

async function getAllowedPortfolioIds(
  userId: string,
  requireEdit = false,
): Promise<string[]> {
  const portPerms = await db
    .select()
    .from(portfolioPermissions)
    .where(eq(portfolioPermissions.userId, userId));
  const directPortfolioIds = portPerms
    .filter((p) => !requireEdit || p.permissionLevel === "edit")
    .map((p) => p.portfolioId);

  if (requireEdit) {
    return Array.from(new Set(directPortfolioIds));
  }

  const acctPerms = await db
    .select()
    .from(accountPermissions)
    .where(eq(accountPermissions.userId, userId));
  const directAccountIds = acctPerms.map((p) => p.accountId);
  let acctPortfolioIds: string[] = [];
  if (directAccountIds.length > 0) {
    const accts = await db
      .select({ portfolioId: accounts.portfolioId })
      .from(accounts)
      .where(inArray(accounts.id, directAccountIds));
    acctPortfolioIds = accts.map((a) => a.portfolioId).filter(Boolean);
  }

  return Array.from(new Set([...directPortfolioIds, ...acctPortfolioIds]));
}

async function userHasAnyEditPermission(userId: string): Promise<boolean> {
  const [editableAccounts, editablePortfolios] = await Promise.all([
    getAllowedAccountIds(userId, true),
    getAllowedPortfolioIds(userId, true),
  ]);
  return editableAccounts.length > 0 || editablePortfolios.length > 0;
}

// Helper to check if a user has access to an account (least-privilege: explicit grants only)
async function checkAccountAccess(
  req: AuthRequest,
  accountId: string,
  level: "view" | "edit" = "view",
) {
  if (req.user?.role === "admin") return true;
  if (!req.user?.id) return false;

  const perms = await db
    .select()
    .from(accountPermissions)
    .where(
      and(
        eq(accountPermissions.userId, req.user.id),
        eq(accountPermissions.accountId, accountId),
      ),
    );

  if (perms.length > 0) {
    if (level === "edit" && perms[0].permissionLevel !== "edit") return false;
    return true;
  }

  // Check parent portfolio permission
  const acct = await db.select().from(accounts).where(eq(accounts.id, accountId));
  if (acct.length > 0 && acct[0].portfolioId) {
    const portPerms = await db
      .select()
      .from(portfolioPermissions)
      .where(
        and(
          eq(portfolioPermissions.userId, req.user.id),
          eq(portfolioPermissions.portfolioId, acct[0].portfolioId),
        ),
      );
    if (portPerms.length > 0) {
      if (level === "edit" && portPerms[0].permissionLevel !== "edit") return false;
      return true;
    }
  }

  return false;
}

// Fetch Portfolios (filtered by user permissions for non-admins)
router.get("/portfolios", async (req: AuthRequest, res) => {
  if (req.user?.role === "admin") {
    const allPorts = await db.select().from(portfolios);
    res.json(allPorts);
    return;
  }
  const allowedIds = await getAllowedPortfolioIds(req.user!.id);
  if (allowedIds.length === 0) {
    res.json([]);
    return;
  }
  const allowedPorts = await db
    .select()
    .from(portfolios)
    .where(inArray(portfolios.id, allowedIds));
  res.json(allowedPorts);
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
    createdAt: createdAt || new Date().toISOString(),
  });
  res.json({ success: true });
});

// Accounts
router.get("/accounts", async (req: AuthRequest, res) => {
  try {
    let filtered;
    if (req.user?.role === "admin") {
      filtered = await db.select().from(accounts);
    } else {
      const allowedIds = await getAllowedAccountIds(req.user!.id);
      if (allowedIds.length === 0) {
        res.json([]);
        return;
      }
      filtered = await db
        .select()
        .from(accounts)
        .where(inArray(accounts.id, allowedIds));
    }

    const accountIds = filtered.map((a) => a.id);
    if (accountIds.length === 0) {
      res.json([]);
      return;
    }

    // Calculate balances based on transactions
    const allTxs = await db
      .select()
      .from(transactions)
      .where(inArray(transactions.accountId, accountIds));
    const allLedgerTxs = await db
      .select()
      .from(ledgerTransactions)
      .where(
        or(
          inArray(ledgerTransactions.accountId, accountIds),
          inArray(ledgerTransactions.transferAccountId, accountIds),
        ),
      );
    const allTxTypes = await db.select().from(transactionTypes);
    const txTypeMap = new Map<string, (typeof allTxTypes)[0]>();
    for (const t of allTxTypes) {
      txTypeMap.set(t.name.toLowerCase(), t);
    }

    const balancesByAccount = new Map<string, Record<string, number>>();
    for (const id of accountIds) {
      balancesByAccount.set(id, {});
    }

    const accountCurrencyMap = new Map<string, string>();
    for (const acct of filtered) {
      accountCurrencyMap.set(acct.id, acct.currency);
    }

    const txsByAccount = new Map<string, (typeof allTxs)>();
    for (const tx of allTxs) {
      let list = txsByAccount.get(tx.accountId);
      if (!list) {
        list = [];
        txsByAccount.set(tx.accountId, list);
      }
      list.push(tx);
    }

    for (const [accId, acctTxs] of txsByAccount.entries()) {
      const chronologicalTxs = sortTransactionsChronologically(
        acctTxs as any,
        txTypeMap as any,
      );
      const calculatedBalances = calculateRunningBalances(
        chronologicalTxs as any,
        txTypeMap as any,
        {},
      );
      balancesByAccount.set(accId, calculatedBalances);
    }

    for (const tx of allLedgerTxs) {
      if (balancesByAccount.has(tx.accountId)) {
        const currency = accountCurrencyMap.get(tx.accountId) || "CAD";
        const bals = balancesByAccount.get(tx.accountId)!;
        if (bals[currency] === undefined) bals[currency] = 0;
        bals[currency] += tx.amount;
      }
      if (tx.transferAccountId && balancesByAccount.has(tx.transferAccountId)) {
        const currency = accountCurrencyMap.get(tx.transferAccountId) || "CAD";
        const bals = balancesByAccount.get(tx.transferAccountId)!;
        if (bals[currency] === undefined) bals[currency] = 0;
        bals[currency] -= tx.amount;
      }
    }

    // Round currency balances to 2 decimal places to eliminate IEEE-754 float drift
    for (const bals of balancesByAccount.values()) {
      for (const curr of Object.keys(bals)) {
        bals[curr] = Math.round((bals[curr] + Number.EPSILON) * 100) / 100;
      }
    }

    const enriched = filtered.map((a) => ({
      ...a,
      balances: balancesByAccount.get(a.id) || {},
    }));

    res.json(enriched);
  } catch (err: any) {
    logger.error(err, "GET /accounts failed");
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// Single batched endpoint to check whether accounts have any associated financial records
router.get("/accounts/data-presence", async (req: AuthRequest, res) => {
  try {
    let accountIds: string[];
    if (req.user?.role === "admin") {
      const allAccts = await db.select({ id: accounts.id }).from(accounts);
      accountIds = allAccts.map((a) => a.id);
    } else {
      accountIds = await getAllowedAccountIds(req.user!.id);
    }

    if (accountIds.length === 0) {
      res.json({});
      return;
    }

    const [txAccts, ledgerAccts, holdingAccts, contribAccts, splitAccts] =
      await Promise.all([
        db
          .selectDistinct({ accountId: transactions.accountId })
          .from(transactions)
          .where(inArray(transactions.accountId, accountIds)),
        db
          .selectDistinct({ accountId: ledgerTransactions.accountId })
          .from(ledgerTransactions)
          .where(inArray(ledgerTransactions.accountId, accountIds)),
        db
          .selectDistinct({ accountId: holdings.accountId })
          .from(holdings)
          .where(inArray(holdings.accountId, accountIds)),
        db
          .selectDistinct({ accountId: contributionRecords.accountId })
          .from(contributionRecords)
          .where(inArray(contributionRecords.accountId, accountIds)),
        db
          .selectDistinct({ accountId: ledgerSplits.accountId })
          .from(ledgerSplits)
          .where(inArray(ledgerSplits.accountId, accountIds)),
      ]);

    const populatedSet = new Set<string>();
    for (const r of txAccts) if (r.accountId) populatedSet.add(r.accountId);
    for (const r of ledgerAccts) if (r.accountId) populatedSet.add(r.accountId);
    for (const r of holdingAccts) if (r.accountId) populatedSet.add(r.accountId);
    for (const r of contribAccts) if (r.accountId) populatedSet.add(r.accountId);
    for (const r of splitAccts) if (r.accountId) populatedSet.add(r.accountId);

    const presence: Record<string, boolean> = {};
    for (const id of accountIds) {
      presence[id] = populatedSet.has(id);
    }

    res.json(presence);
  } catch (err: any) {
    logger.error(err, "GET /accounts/data-presence failed");
    res.status(500).json({ error: "Internal Server Error" });
  }
});

router.post("/accounts", async (req: AuthRequest, res) => {
  if (req.user?.role !== "admin") {
    res.status(403).json({ error: "Only admins can create accounts" });
    return;
  }
  const { id, portfolioId, name, type, institution, currency } = req.body;
  const accountId = id || crypto.randomUUID();

  db.transaction(
    (tx) => {
      tx.insert(accounts)
        .values({
          id: accountId,
          portfolioId,
          name,
          type,
          institution,
          currency,
        })
        .run();
      // Auto-grant creator edit access
      tx.insert(accountPermissions)
        .values({
          id: crypto.randomUUID(),
          userId: req.user!.id,
          accountId,
          permissionLevel: "edit",
        })
        .run();
    },
    { behavior: "immediate" },
  );

  res.json({ success: true, id: accountId });
});

// Transactions
router.get(
  "/accounts/:accountId/transactions",
  async (req: AuthRequest, res) => {
    const { accountId } = req.params;

    if (accountId === "all") {
      if (req.user?.role === "admin") {
        const txs = await db.select().from(transactions);
        res.json(txs);
        return;
      } else {
        const allowedIds = await getAllowedAccountIds(req.user!.id);
        if (allowedIds.length === 0) {
          res.json([]);
          return;
        }
        const txs = await db
          .select()
          .from(transactions)
          .where(inArray(transactions.accountId, allowedIds));
        res.json(txs);
        return;
      }
    }

    const canView = await checkAccountAccess(req, accountId as string, "view");
    if (!canView) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const txs = await db
      .select()
      .from(transactions)
      .where(eq(transactions.accountId, accountId as string));
    res.json(txs);
  },
);

router.post(
  "/accounts/:accountId/transactions",
  async (req: AuthRequest, res) => {
    const accountId = req.params.accountId as string;
    const canEdit = await checkAccountAccess(req, accountId, "edit");
    if (!canEdit) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const body = req.body;
    if (!body || typeof body !== "object") {
      res.status(400).json({ error: "Invalid transaction payload" });
      return;
    }

    if (
      typeof body.date !== "string" ||
      !body.date.trim() ||
      typeof body.type !== "string" ||
      !body.type.trim() ||
      typeof body.amount !== "number" ||
      !Number.isFinite(body.amount) ||
      typeof body.currency !== "string" ||
      !body.currency.trim()
    ) {
      res.status(400).json({ error: "date, type, finite amount, and currency are required" });
      return;
    }

    if (body.transferAccountId) {
      const canEditTarget = await checkAccountAccess(req, String(body.transferAccountId), "edit");
      if (!canEditTarget) {
        res.status(403).json({ error: "Forbidden: no edit permission for transfer target account" });
        return;
      }
    }

    const txId =
      typeof body.id === "string" && body.id.trim() ? body.id.trim() : crypto.randomUUID();

    // Explicitly whitelist columns and ALWAYS bind accountId from the authorized URL param
    const safeRow = {
      id: txId,
      accountId,
      date: body.date,
      type: body.type,
      amount: body.amount,
      currency: body.currency,
      targetCurrency: typeof body.targetCurrency === "string" ? body.targetCurrency : null,
      targetAmount: typeof body.targetAmount === "number" && Number.isFinite(body.targetAmount) ? body.targetAmount : null,
      securityId: typeof body.securityId === "string" ? body.securityId : null,
      shares: typeof body.shares === "number" && Number.isFinite(body.shares) ? body.shares : null,
      pricePerShare: typeof body.pricePerShare === "number" && Number.isFinite(body.pricePerShare) ? body.pricePerShare : null,
      commission: typeof body.commission === "number" && Number.isFinite(body.commission) ? body.commission : null,
      exchangeRate: typeof body.exchangeRate === "number" && Number.isFinite(body.exchangeRate) ? body.exchangeRate : 1.0,
      categoryId: typeof body.categoryId === "string" ? body.categoryId : null,
      description: typeof body.description === "string" ? body.description : null,
      isManual: Boolean(body.isManual),
      splitRatio: typeof body.splitRatio === "number" && Number.isFinite(body.splitRatio) ? body.splitRatio : null,
      transferAccountId: typeof body.transferAccountId === "string" ? body.transferAccountId : null,
      transferTransactionId: typeof body.transferTransactionId === "string" ? body.transferTransactionId : null,
      status: typeof body.status === "string" ? body.status : "cleared",
    };

    db.transaction(
      (txClient) => {
        txClient.insert(transactions).values(safeRow).run();
        recalculateAccountHoldingsSync(accountId, txClient);
      },
      { behavior: "immediate" },
    );

    res.json({ success: true, id: txId });
  },
);

export { recalculateAccountHoldingsSync };

export async function recalculateAccountHoldings(
  accountId: string,
  txClient?: any,
) {
  recalculateAccountHoldingsSync(accountId, txClient);
}

router.post(
  "/accounts/:accountId/recalculate-holdings",
  async (req: AuthRequest, res) => {
    const { accountId } = req.params;
    const canEdit = await checkAccountAccess(req, accountId as string, "edit");
    if (!canEdit) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    recalculateAccountHoldingsSync(accountId as string);
    res.json({ success: true });
  },
);

router.post("/transactions/bulk-delete", async (req: AuthRequest, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    res.status(400).json({ error: "ids array is required" });
    return;
  }

  try {
    const existingTxs = await db
      .select()
      .from(transactions)
      .where(inArray(transactions.id, ids));
    if (existingTxs.length === 0) {
      res.json({ success: true, count: 0 });
      return;
    }

    const accountIds = Array.from(new Set(existingTxs.map((t) => t.accountId)));
    for (const acctId of accountIds) {
      const canEdit = await checkAccountAccess(req, acctId, "edit");
      if (!canEdit) {
        res
          .status(403)
          .json({
            error: `Forbidden: you lack edit access for account ${acctId}`,
          });
        return;
      }
    }

    db.transaction(
      (txClient) => {
        txClient.delete(transactions).where(inArray(transactions.id, ids)).run();

        for (const acctId of accountIds) {
          recalculateAccountHoldingsSync(acctId, txClient);
        }

        txClient
          .insert(auditTrail)
          .values({
            id: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
            userId: req.user?.id || "anonymous",
            username: req.user?.username || null,
            action: "bulk_delete",
            tableName: "transactions",
            recordId: "bulk",
            oldData: JSON.stringify({ count: existingTxs.length, ids }),
            newData: null,
          })
          .run();
      },
      { behavior: "immediate" },
    );

    res.json({ success: true, count: existingTxs.length });
  } catch (err: any) {
    logger.error(err, "POST /transactions/bulk-delete failed");
    res.status(500).json({ error: "Internal Server Error" });
  }
});

router.post("/transactions/bulk-update", async (req: AuthRequest, res) => {
  const { ids, updates } = req.body;
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    !updates ||
    typeof updates !== "object"
  ) {
    res
      .status(400)
      .json({ error: "ids array and updates object are required" });
    return;
  }

  try {
    const existingTxs = await db
      .select()
      .from(transactions)
      .where(inArray(transactions.id, ids));
    if (existingTxs.length === 0) {
      res.json({ success: true, count: 0 });
      return;
    }

    const affectedAccountIds = new Set(existingTxs.map((t) => t.accountId));
    if (updates.accountId) {
      affectedAccountIds.add(updates.accountId);
    }

    for (const acctId of Array.from(affectedAccountIds)) {
      const canEdit = await checkAccountAccess(req, acctId, "edit");
      if (!canEdit) {
        res
          .status(403)
          .json({
            error: `Forbidden: you lack edit access for account ${acctId}`,
          });
        return;
      }
    }

    db.transaction(
      (txClient) => {
        txClient
          .update(transactions)
          .set(updates)
          .where(inArray(transactions.id, ids))
          .run();

        for (const acctId of Array.from(affectedAccountIds)) {
          recalculateAccountHoldingsSync(acctId, txClient);
        }

        txClient
          .insert(auditTrail)
          .values({
            id: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
            userId: req.user?.id || "anonymous",
            username: req.user?.username || null,
            action: "bulk_update",
            tableName: "transactions",
            recordId: "bulk",
            oldData: JSON.stringify({ count: existingTxs.length, ids }),
            newData: JSON.stringify(updates),
          })
          .run();
      },
      { behavior: "immediate" },
    );

    res.json({ success: true, count: existingTxs.length });
  } catch (err: any) {
    logger.error(err, "POST /transactions/bulk-update failed");
    res.status(500).json({ error: "Internal Server Error" });
  }
});

router.post(
  "/accounts/:accountId/clear-transactions",
  async (req: AuthRequest, res) => {
    const accountId = req.params.accountId as string;
    const canEdit = await checkAccountAccess(req, accountId, "edit");
    if (!canEdit) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    try {
      const acct = await db
        .select()
        .from(accounts)
        .where(eq(accounts.id, accountId))
        .get();
      if (!acct) {
        res.status(404).json({ error: "Account not found" });
        return;
      }

      const isBanking = [
        "Checking",
        "Savings",
        "Credit Card",
        "Cash",
        "Line of Credit",
        "Expenses",
      ].includes(acct.type);

      db.transaction(
        (txClient) => {
          if (isBanking) {
            const txIds = txClient
              .select({ id: ledgerTransactions.id })
              .from(ledgerTransactions)
              .where(eq(ledgerTransactions.accountId, accountId))
              .all()
              .map((t) => t.id);
            if (txIds.length > 0) {
              txClient
                .delete(ledgerSplits)
                .where(inArray(ledgerSplits.transactionId, txIds))
                .run();
            }
            txClient
              .delete(ledgerSplits)
              .where(eq(ledgerSplits.accountId, accountId))
              .run();
            txClient
              .delete(ledgerTransactions)
              .where(eq(ledgerTransactions.accountId, accountId))
              .run();
          } else {
            txClient
              .delete(transactions)
              .where(eq(transactions.accountId, accountId))
              .run();
            txClient
              .delete(holdings)
              .where(eq(holdings.accountId, accountId))
              .run();
          }
        },
        { behavior: "immediate" },
      );

      res.json({ success: true });
    } catch (err: any) {
      logger.error(
        `Failed to clear transactions for account ${accountId}: ${err.message}`,
      );
      res.status(500).json({ error: "Internal Server Error" });
    }
  },
);

router.post(
  "/transaction-types/:id/reassign-and-delete",
  async (req: AuthRequest, res) => {
    if (req.user?.role !== "admin") {
      res
        .status(403)
        .json({ error: "Only admins can reassign transaction types" });
      return;
    }
    const { id } = req.params;
    const { replacementTypeName } = req.body;

    try {
      const typeId = id as string;
      const typeToDelete = await db
        .select()
        .from(transactionTypes)
        .where(eq(transactionTypes.id, typeId))
        .get();
      if (!typeToDelete) {
        res.status(404).json({ error: "Transaction type not found" });
        return;
      }
      if (typeToDelete.isSystem) {
        res
          .status(400)
          .json({ error: "Cannot delete a system transaction type" });
        return;
      }

      if (!replacementTypeName) {
        const existingTxs = await db
          .select()
          .from(transactions)
          .where(eq(transactions.type, typeToDelete.name))
          .limit(1);
        if (existingTxs.length > 0) {
          res
            .status(400)
            .json({
              error:
                "Transactions exist for this type. A replacement type is required.",
            });
          return;
        }
      }

      db.transaction(
        (txClient) => {
          if (replacementTypeName) {
            const affectedTxs = txClient
              .select({ accountId: transactions.accountId })
              .from(transactions)
              .where(eq(transactions.type, typeToDelete.name))
              .all();
            const affectedAccountIds = [
              ...new Set(affectedTxs.map((t) => t.accountId)),
            ];

            txClient
              .update(transactions)
              .set({ type: replacementTypeName })
              .where(eq(transactions.type, typeToDelete.name))
              .run();

            for (const accId of affectedAccountIds) {
              recalculateAccountHoldingsSync(accId, txClient);
            }
          }

          txClient
            .delete(transactionTypes)
            .where(eq(transactionTypes.id, typeId))
            .run();
        },
        { behavior: "immediate" },
      );

      res.json({ success: true });
    } catch (err: any) {
      logger.error(err, "DELETE /transaction-types/:id failed");
      res.status(500).json({ error: "Internal Server Error" });
    }
  },
);

export async function fetchAndSaveFmpData(id: string): Promise<any> {
  const sec = await db
    .select()
    .from(securities)
    .where(eq(securities.id, id))
    .get();
  if (!sec) {
    throw new Error("Security not found");
  }

  const settings = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, "default"))
    .get();
  const baseUrl = validateFmpBaseUrl(settings?.fmpBaseUrl);
  const apiKey = settings?.fmpApiKey?.trim();

  if (!apiKey) {
    throw new Error("FMP API Key not configured in Settings");
  }

  const symbol = sec.symbol;
  const cleanSymbol = encodeURIComponent(symbol.trim().toUpperCase());

  const headers = {
    apikey: apiKey,
    "User-Agent": "Finney/1.0",
  };

  // 1. Fetch Profile Data
  const profileUrl = `${baseUrl}/stable/profile?symbol=${cleanSymbol}&apikey=${apiKey}`;
  const profileRes = await fetch(profileUrl, { headers, signal: AbortSignal.timeout(12000) });
  if (!profileRes.ok) {
    let errorDetails = "";
    try {
      const errJson = (await profileRes.json()) as any;
      errorDetails =
        errJson["Error Message"] || errJson.error || JSON.stringify(errJson);
    } catch (_) {
      try {
        errorDetails = await profileRes.text();
      } catch (__) {}
    }
    if (profileRes.status === 402) {
      throw new Error(
        `FMP API Error (HTTP 402: Payment Required): The '${symbol}' profile or ETF endpoint is restricted under your current Financial Modeling Prep subscription tier.${errorDetails ? " " + errorDetails : ""}`,
      );
    }
    throw new Error(
      `Failed to fetch FMP profile (HTTP ${profileRes.status}${errorDetails ? ": " + errorDetails : ""})`,
    );
  }
  const profileData = (await profileRes.json()) as any;

  if (profileData && profileData["Error Message"]) {
    throw new Error(`FMP API Error: ${profileData["Error Message"]}`);
  }

  const profile = Array.isArray(profileData) ? profileData[0] : null;

  if (!profile) {
    throw new Error(`No FMP profile found for symbol ${symbol}`);
  }

  // 2. Fetch ETF details if applicable
  const isEtf =
    profile.isEtf || profile.isFund || sec.type.toUpperCase() === "ETF";

  let sectorWeights: any[] = [];
  let countryWeights: any[] = [];
  let holdingsList: any[] = [];
  let etfMer: number | null = null;

  if (isEtf) {
    // Fetch Sector Weightings
    try {
      const sectorUrl = `${baseUrl}/stable/etf/sector-weightings?symbol=${cleanSymbol}&apikey=${apiKey}`;
      const res = await fetch(sectorUrl, { headers, signal: AbortSignal.timeout(12000) });
      if (res.ok) {
        const data = (await res.json()) as any;
        if (data && data["Error Message"]) {
          logger.warn(
            `FMP Sector Weightings API error for ${symbol}: ${data["Error Message"]}`,
          );
        } else {
          sectorWeights = data as any[];
        }
      } else {
        logger.warn(
          `FMP Sector Weightings fetch returned HTTP ${res.status} for ${symbol}`,
        );
      }
    } catch (e) {
      logger.warn(`FMP Sector Weightings fetch failed for ${symbol}: ${e}`);
    }

    // Fetch Country Weightings
    try {
      const countryUrl = `${baseUrl}/stable/etf/country-weightings?symbol=${cleanSymbol}&apikey=${apiKey}`;
      const res = await fetch(countryUrl, { headers, signal: AbortSignal.timeout(12000) });
      if (res.ok) {
        const data = (await res.json()) as any;
        if (data && data["Error Message"]) {
          logger.warn(
            `FMP Country Weightings API error for ${symbol}: ${data["Error Message"]}`,
          );
        } else {
          countryWeights = data as any[];
        }
      } else {
        logger.warn(
          `FMP Country Weightings fetch returned HTTP ${res.status} for ${symbol}`,
        );
      }
    } catch (e) {
      logger.warn(`FMP Country Weightings fetch failed for ${symbol}: ${e}`);
    }

    // Fetch Holdings
    try {
      const holdingsUrl = `${baseUrl}/stable/etf/holdings?symbol=${cleanSymbol}&apikey=${apiKey}`;
      const res = await fetch(holdingsUrl, { headers, signal: AbortSignal.timeout(12000) });
      if (res.ok) {
        const data = (await res.json()) as any;
        if (data && data["Error Message"]) {
          logger.warn(
            `FMP Holdings API error for ${symbol}: ${data["Error Message"]}`,
          );
        } else {
          holdingsList = data as any[];
        }
      } else {
        logger.warn(
          `FMP Holdings fetch returned HTTP ${res.status} for ${symbol}`,
        );
      }
    } catch (e) {
      logger.warn(`FMP Holdings fetch failed for ${symbol}: ${e}`);
    }

    // Fetch ETF Info (for Expense Ratio / MER)
    try {
      const infoUrl1 = `${baseUrl}/stable/etf/info?symbol=${cleanSymbol}&apikey=${apiKey}`;
      let infoRes = await fetch(infoUrl1, { headers, signal: AbortSignal.timeout(12000) });
      if (!infoRes.ok) {
        const infoUrl2 = `${baseUrl}/api/v4/etf-info?symbol=${cleanSymbol}&apikey=${apiKey}`;
        infoRes = await fetch(infoUrl2, { headers, signal: AbortSignal.timeout(12000) });
      }
      if (infoRes.ok) {
        const infoData = (await infoRes.json()) as any;
        if (infoData && infoData["Error Message"]) {
          logger.warn(
            `FMP ETF Info API error for ${symbol}: ${infoData["Error Message"]}`,
          );
        } else {
          const info = Array.isArray(infoData) ? infoData[0] : infoData;
          if (info && info.expenseRatio != null) {
            const ratio = parseFloat(info.expenseRatio);
            if (ratio < 0.05) {
              etfMer = ratio * 100;
            } else {
              etfMer = ratio;
            }
          }
        }
      }
    } catch (e) {
      logger.warn(`FMP ETF Info fetch failed for ${symbol}: ${e}`);
    }
  }

  // 3. Map Allocations to assetCategories
  const allCats = await db.select().from(assetCategories);
  const catMap = new Map(allCats.map((c) => [c.name.toLowerCase(), c.id]));
  const getCatId = (name: string) => catMap.get(name.toLowerCase()) || null;

  const canEqId = getCatId("Canadian Equity");
  const usEqId = getCatId("US Equity");
  const intEqId = getCatId("International Equity");
  const fiId = getCatId("Fixed Income");
  const cashId = getCatId("Cash");
  const reId = getCatId("Real Estate");
  const cryptoId = getCatId("Crypto");
  const otherId = getCatId("Other");

  function parseWeight(val: any): number {
    if (val == null) return 0;
    let num = 0;
    if (typeof val === "number") {
      num = val;
    } else if (typeof val === "string") {
      num = parseFloat(val.replace("%", "").trim());
    }
    if (isNaN(num)) return 0;
    return num / 100.0;
  }

  const computedAllocations: { categoryId: string; weight: number }[] = [];

  if (!isEtf) {
    let allocatedCatId = usEqId;
    const industry = (profile.industry || "").toLowerCase();
    const sector = (profile.sector || "").toLowerCase();
    const country = (profile.country || "").toLowerCase();

    if (industry.includes("reit") || sector.includes("real estate")) {
      allocatedCatId = reId || otherId;
    } else if (
      industry.includes("cryptocurrency") ||
      symbol.includes("BTC") ||
      symbol.includes("ETH")
    ) {
      allocatedCatId = cryptoId || otherId;
    } else {
      if (
        symbol.endsWith(".TO") ||
        symbol.endsWith(".V") ||
        country === "ca" ||
        country === "canada"
      ) {
        allocatedCatId = canEqId;
      } else if (
        country === "us" ||
        country === "united states" ||
        profile.exchangeShortName === "NYSE" ||
        profile.exchangeShortName === "NASDAQ"
      ) {
        allocatedCatId = usEqId;
      } else {
        allocatedCatId = intEqId;
      }
    }

    if (allocatedCatId) {
      computedAllocations.push({ categoryId: allocatedCatId, weight: 1.0 });
    }
  } else {
    const fundName = (profile.companyName || "").toLowerCase();
    const fundDesc = (profile.description || "").toLowerCase();
    const fundIndustry = (profile.industry || "").toLowerCase();

    const isBondEtf =
      (fundName.includes("bond") ||
        fundName.includes("fixed income") ||
        fundName.includes("treasury") ||
        fundName.includes("aggregate") ||
        fundDesc.includes("aggregate bond") ||
        fundIndustry.includes("government bonds") ||
        fundIndustry.includes("fixed income")) &&
      !(
        fundName.includes("equity") ||
        fundName.includes("stock") ||
        fundName.includes("all-in-one") ||
        fundName.includes("growth") ||
        fundName.includes("balanced") ||
        symbol === "VGRO.TO" ||
        symbol === "XEQT.TO"
      );

    if (isBondEtf && fiId) {
      computedAllocations.push({ categoryId: fiId, weight: 1.0 });
    } else {
      let fixedIncomeWeight = 0;
      let cashWeight = 0;

      const bondKeywords = [
        "bond",
        "treasury",
        "deb",
        "note",
        "debt",
        "corp",
        "govt",
        "government",
        "fixed income",
        "vab.to",
        "zag.to",
        "xbb.to",
        "vbg.to",
        "vbu.to",
      ];
      const cashKeywords = [
        "cash",
        "money market",
        "savings",
        "cad",
        "usd",
        "eur",
        "cash equivalents",
        "cash & equivalents",
      ];

      for (const hold of holdingsList) {
        const holdName = (hold.name || "").toLowerCase();
        const holdSym = (hold.asset || "").toLowerCase();
        const w = parseWeight(hold.weightPercentage);

        const isBondHolding = bondKeywords.some(
          (kw) => holdName.includes(kw) || holdSym.includes(kw),
        );
        const isCashHolding = cashKeywords.some(
          (kw) => holdName.includes(kw) || holdSym.includes(kw),
        );

        if (isBondHolding) {
          fixedIncomeWeight += w;
        } else if (isCashHolding) {
          cashWeight += w;
        }
      }

      const totalNonEquity = fixedIncomeWeight + cashWeight;
      const equityWeight = Math.max(0, 1.0 - totalNonEquity);

      let canadaWeight = 0;
      let usWeight = 0;
      let intlWeight = 0;

      for (const cw of countryWeights) {
        const country = (cw.country || "").toLowerCase();
        const w = parseWeight(cw.weightPercentage);

        if (country === "canada") {
          canadaWeight += w;
        } else if (country === "united states" || country === "us") {
          usWeight += w;
        } else {
          intlWeight += w;
        }
      }

      const totalCountry = canadaWeight + usWeight + intlWeight;

      if (totalCountry > 0) {
        const canRatio = canadaWeight / totalCountry;
        const usRatio = usWeight / totalCountry;
        const intlRatio = intlWeight / totalCountry;

        if (canEqId && canRatio > 0)
          computedAllocations.push({
            categoryId: canEqId,
            weight: Number((equityWeight * canRatio).toFixed(4)),
          });
        if (usEqId && usRatio > 0)
          computedAllocations.push({
            categoryId: usEqId,
            weight: Number((equityWeight * usRatio).toFixed(4)),
          });
        if (intEqId && intlRatio > 0)
          computedAllocations.push({
            categoryId: intEqId,
            weight: Number((equityWeight * intlRatio).toFixed(4)),
          });
      } else {
        let fallbackEqId = usEqId;
        if (symbol.endsWith(".TO") || symbol.endsWith(".V")) {
          fallbackEqId = canEqId;
        }
        if (fallbackEqId) {
          computedAllocations.push({
            categoryId: fallbackEqId,
            weight: Number(equityWeight.toFixed(4)),
          });
        }
      }

      if (fiId && fixedIncomeWeight > 0)
        computedAllocations.push({
          categoryId: fiId,
          weight: Number(fixedIncomeWeight.toFixed(4)),
        });
      if (cashId && cashWeight > 0)
        computedAllocations.push({
          categoryId: cashId,
          weight: Number(cashWeight.toFixed(4)),
        });
    }
  }

  // 4. Update Database
  const updateObj: any = {};

  if (computedAllocations.length > 0) {
    updateObj.assetAllocations = JSON.stringify(computedAllocations);
  }
  if (sectorWeights.length > 0) {
    updateObj.sectorWeightings = JSON.stringify(
      sectorWeights.map((sw) => ({
        sector: sw.sector,
        weight: parseWeight(sw.weightPercentage),
      })),
    );
  }
  if (countryWeights.length > 0) {
    updateObj.geographicWeightings = JSON.stringify(
      countryWeights.map((cw) => ({
        country: cw.country,
        weight: parseWeight(cw.weightPercentage),
      })),
    );
  }
  const expenseRatio =
    profile.expenseRatio !== undefined
      ? profile.expenseRatio
      : profile.expense_ratio;
  if (etfMer !== null) {
    updateObj.mer = etfMer;
  } else if (expenseRatio != null) {
    const ratio = parseFloat(expenseRatio);
    updateObj.mer = ratio < 0.05 ? ratio * 100 : ratio;
  }
  const lastDiv =
    profile.lastDividend !== undefined ? profile.lastDividend : profile.lastDiv;
  if (lastDiv != null && profile.price != null && profile.price > 0) {
    updateObj.yield = Number(((lastDiv / profile.price) * 100).toFixed(4));
  }
  if (profile.description) {
    updateObj.summary = profile.description;
  }
  if (profile.companyName) {
    updateObj.name = profile.companyName;
  }
  if (profile.website) {
    updateObj.homepageUrl = profile.website;
  }
  if (profile.currency) {
    updateObj.currency = profile.currency;
  }

  if (Object.keys(updateObj).length > 0) {
    await db.update(securities).set(updateObj).where(eq(securities.id, id));
  }

  return updateObj;
}

// POST /securities/:id/update-allocation
router.post(
  "/securities/:id/update-allocation",
  async (req: AuthRequest, res) => {
    const id = req.params.id as string;
    if (!(await canMutateGlobalSecurity(req, id))) {
      res.status(403).json({ error: "Forbidden: insufficient permissions to modify this security" });
      return;
    }
    try {
      const sec = await db
        .select()
        .from(securities)
        .where(eq(securities.id, id))
        .get();
      if (!sec) {
        res.status(404).json({ error: "Security not found" });
        return;
      }

      // Attempt Yahoo Finance first (free and comprehensive for all international & Canadian tickers)
      let updateSuccess = false;
      try {
        await fetchAndSaveYahooData(id);
        updateSuccess = true;
      } catch (yahooErr: any) {
        logger.warn(
          `Yahoo data fetch failed for ${sec.symbol}: ${yahooErr.message}. Trying FMP...`,
        );
        try {
          await fetchAndSaveFmpData(id);
          updateSuccess = true;
        } catch (fmpErr: any) {
          throw new Error(
            `Could not update allocations from Yahoo Finance (${yahooErr.message}) or FMP (${fmpErr.message})`,
          );
        }
      }

      const updatedSec = await db
        .select()
        .from(securities)
        .where(eq(securities.id, id))
        .get();
      res.json({
        success: true,
        name: updatedSec?.name,
        assetAllocations: updatedSec?.assetAllocations
          ? JSON.parse(updatedSec.assetAllocations)
          : null,
        mer: updatedSec?.mer,
        yield: updatedSec?.yield,
        summary: updatedSec?.summary,
        sectorWeightings: updatedSec?.sectorWeightings
          ? JSON.parse(updatedSec.sectorWeightings)
          : null,
        geographicWeightings: updatedSec?.geographicWeightings
          ? JSON.parse(updatedSec.geographicWeightings)
          : null,
      });
    } catch (err: any) {
      logger.error(
        { err, id },
        "Error in POST /securities/:id/update-allocation",
      );
      res
        .status(500)
        .json({ error: err.message || "Failed to update allocation" });
    }
  },
);

// POST /securities/merge
router.post("/securities/merge", async (req: AuthRequest, res) => {
  if (req.user?.role !== "admin") {
    res.status(403).json({ error: "Admin access required to merge global securities" });
    return;
  }

  const { sourceId, destinationId, nameOption, newName, newSymbol } = req.body;
  if (!sourceId || !destinationId || sourceId === destinationId) {
    res
      .status(400)
      .json({
        error: "Valid, distinct source and destination security IDs are required",
      });
    return;
  }

  try {
    const srcSec = await db
      .select()
      .from(securities)
      .where(eq(securities.id, sourceId))
      .get();
    const destSec = await db
      .select()
      .from(securities)
      .where(eq(securities.id, destinationId))
      .get();

    if (!srcSec || !destSec) {
      res
        .status(404)
        .json({ error: "Source or destination security not found" });
      return;
    }

    let finalName = destSec.name;
    let finalSymbol = destSec.symbol;

    if (nameOption === "source") {
      finalName = srcSec.name;
      finalSymbol = srcSec.symbol;
    } else if (nameOption === "new") {
      if (!newName || !newSymbol) {
        res
          .status(400)
          .json({
            error: "New name and symbol are required for nameOption 'new'",
          });
        return;
      }
      finalName = newName;
      finalSymbol = newSymbol;
    }

    db.transaction(
      (txClient) => {
        // Update destination security
        txClient
          .update(securities)
          .set({ name: finalName, symbol: finalSymbol })
          .where(eq(securities.id, destinationId))
          .run();

        // Update transactions referencing source to destination
        txClient
          .update(transactions)
          .set({ securityId: destinationId })
          .where(eq(transactions.securityId, sourceId))
          .run();

        // Delete source security
        txClient.delete(securities).where(eq(securities.id, sourceId)).run();

        // Clean up holdings and recalculate for all affected accounts
        const affectedTx = txClient
          .select({ accountId: transactions.accountId })
          .from(transactions)
          .where(eq(transactions.securityId, destinationId))
          .all();
        const affectedAccounts = Array.from(
          new Set(affectedTx.map((t) => t.accountId)),
        );

        txClient.delete(holdings).where(eq(holdings.securityId, sourceId)).run();
        txClient
          .delete(holdings)
          .where(eq(holdings.securityId, destinationId))
          .run();

        for (const accId of affectedAccounts) {
          recalculateAccountHoldingsSync(accId, txClient);
        }
      },
      { behavior: "immediate" },
    );

    res.json({ success: true });
  } catch (err: any) {
    logger.error(err, "POST /securities/merge failed");
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// POST /categories/merge
router.post("/categories/merge", async (req: AuthRequest, res) => {
  if (req.user?.role !== "admin") {
    res.status(403).json({ error: "Admin access required to merge global categories" });
    return;
  }

  const { sourceId, destinationId } = req.body;
  if (!sourceId || !destinationId) {
    res
      .status(400)
      .json({ error: "Source and destination category IDs are required" });
    return;
  }
  if (sourceId === destinationId) {
    res
      .status(400)
      .json({ error: "Source and destination categories must be different" });
    return;
  }

  try {
    const srcCat = await db
      .select()
      .from(expenseCategories)
      .where(eq(expenseCategories.id, sourceId))
      .get();
    const destCat = await db
      .select()
      .from(expenseCategories)
      .where(eq(expenseCategories.id, destinationId))
      .get();

    if (!srcCat || !destCat) {
      res
        .status(404)
        .json({ error: "Source or destination category not found" });
      return;
    }

    if (srcCat.isSystem) {
      res
        .status(400)
        .json({
          error: "System categories cannot be merged as a source category",
        });
      return;
    }

    // Wrap in synchronous SQLite transaction
    const result = db.transaction(
      (txClient) => {
        // 1. Update ledger transactions
        const updatedLedgerTx = txClient
          .update(ledgerTransactions)
          .set({ categoryId: destinationId })
          .where(eq(ledgerTransactions.categoryId, sourceId))
          .returning({ id: ledgerTransactions.id })
          .all();

        // 2. Update ledger splits
        const updatedSplits = txClient
          .update(ledgerSplits)
          .set({ categoryId: destinationId })
          .where(eq(ledgerSplits.categoryId, sourceId))
          .returning({ id: ledgerSplits.id })
          .all();

        // 3. Update investment transactions
        const updatedTx = txClient
          .update(transactions)
          .set({ categoryId: destinationId })
          .where(eq(transactions.categoryId, sourceId))
          .returning({ id: transactions.id })
          .all();

        // 4. Update auto-category rules
        const updatedRules = txClient
          .update(autoCategoryRules)
          .set({ assignCategoryId: destinationId })
          .where(eq(autoCategoryRules.assignCategoryId, sourceId))
          .returning({ id: autoCategoryRules.id })
          .all();

        // 5. Update recurring transactions
        const updatedRecurring = txClient
          .update(ledgerRecurringTransactions)
          .set({ categoryId: destinationId })
          .where(eq(ledgerRecurringTransactions.categoryId, sourceId))
          .returning({ id: ledgerRecurringTransactions.id })
          .all();

        // Also update any recurring transactions with splits JSON
        const allRecurringWithSplits = txClient
          .select()
          .from(ledgerRecurringTransactions)
          .all();

        for (const rec of allRecurringWithSplits) {
          if (rec.splits && rec.splits.includes(sourceId)) {
            try {
              const splitsArr = JSON.parse(rec.splits);
              let modified = false;
              for (const s of splitsArr) {
                if (s.categoryId === sourceId) {
                  s.categoryId = destinationId;
                  modified = true;
                }
              }
              if (modified) {
                txClient
                  .update(ledgerRecurringTransactions)
                  .set({ splits: JSON.stringify(splitsArr) })
                  .where(eq(ledgerRecurringTransactions.id, rec.id))
                  .run();
              }
            } catch {
              // Ignore parse errors on splits
            }
          }
        }

        // 6. Delete source category
        txClient
          .delete(expenseCategories)
          .where(eq(expenseCategories.id, sourceId))
          .run();

        // 7. Record in audit trail
        txClient
          .insert(auditTrail)
          .values({
            id: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
            userId: req.user?.id || "anonymous",
            username: req.user?.username || null,
            action: "merge_categories",
            tableName: "expense_categories",
            recordId: destinationId,
            oldData: JSON.stringify(srcCat),
            newData: JSON.stringify({
              mergedInto: destCat,
              affectedCounts: {
                ledgerTransactions: updatedLedgerTx.length,
                ledgerSplits: updatedSplits.length,
                transactions: updatedTx.length,
                rules: updatedRules.length,
                recurring: updatedRecurring.length,
              },
            }),
          })
          .run();

        return {
          success: true,
          sourceCategory: srcCat,
          destinationCategory: destCat,
          affectedCounts: {
            ledgerTransactions: updatedLedgerTx.length,
            ledgerSplits: updatedSplits.length,
            transactions: updatedTx.length,
            rules: updatedRules.length,
            recurring: updatedRecurring.length,
            total:
              updatedLedgerTx.length +
              updatedSplits.length +
              updatedTx.length +
              updatedRules.length +
              updatedRecurring.length,
          },
        };
      },
      { behavior: "immediate" },
    );

    res.json(result);
  } catch (err: any) {
    logger.error(err, "POST /categories/merge failed");
    res
      .status(500)
      .json({ error: err.message || "Failed to merge categories" });
  }
});

// POST /securities/:id/update-security-info
router.post(
  "/securities/:id/update-security-info",
  async (req: AuthRequest, res) => {
    const id = req.params.id as string;
    if (!(await canMutateGlobalSecurity(req, id))) {
      res.status(403).json({ error: "Forbidden: insufficient permissions to modify this security" });
      return;
    }
    const {
      symbol,
      name,
      type,
      currency,
      mer,
      yield: yld,
      summary,
      assetAllocations,
    } = req.body;

    if (!symbol || !symbol.trim()) {
      res.status(400).json({ error: "Symbol is required" });
      return;
    }

    try {
      // 1. Get the current security
      const currentSec = await db
        .select()
        .from(securities)
        .where(eq(securities.id, id))
        .get();
      if (!currentSec) {
        res.status(404).json({ error: "Security not found" });
        return;
      }

      const newSymbol = symbol.trim().toUpperCase();
      const newName = name?.trim() || currentSec.name;

      // 2. Check if another security already has the new symbol
      const existingSec = await db
        .select()
        .from(securities)
        .where(and(eq(securities.symbol, newSymbol), ne(securities.id, id)))
        .get();

      let merged = false;
      let finalSecurityId = id;

      db.transaction(
        (txClient) => {
          if (existingSec) {
            merged = true;
            finalSecurityId = existingSec.id;

            const oldTxs = txClient
              .select({ accountId: transactions.accountId })
              .from(transactions)
              .where(eq(transactions.securityId, id))
              .all();
            const affectedAccountIds = [
              ...new Set(oldTxs.map((t) => t.accountId)),
            ];

            txClient
              .update(transactions)
              .set({ securityId: existingSec.id })
              .where(eq(transactions.securityId, id))
              .run();

            txClient.delete(holdings).where(eq(holdings.securityId, id)).run();
            txClient.delete(securities).where(eq(securities.id, id)).run();

            const updateObj: any = {};
            if (newName) updateObj.name = newName;
            if (type !== undefined) updateObj.type = type;
            if (currency !== undefined) updateObj.currency = currency;
            if (mer !== undefined) updateObj.mer = mer;
            if (yld !== undefined) updateObj.yield = yld;
            if (summary !== undefined) updateObj.summary = summary;
            if (assetAllocations !== undefined)
              updateObj.assetAllocations = assetAllocations;

            if (Object.keys(updateObj).length > 0) {
              txClient
                .update(securities)
                .set(updateObj)
                .where(eq(securities.id, existingSec.id))
                .run();
            }

            for (const accId of affectedAccountIds) {
              recalculateAccountHoldingsSync(accId, txClient);
            }
          } else {
            const updateObj: any = {
              symbol: newSymbol,
              name: newName,
              ...(type !== undefined ? { type } : {}),
              ...(currency !== undefined ? { currency } : {}),
              mer: mer !== undefined ? mer : null,
              yield: yld !== undefined ? yld : null,
              summary: summary !== undefined ? summary : null,
              assetAllocations:
                assetAllocations !== undefined ? assetAllocations : null,
            };

            txClient
              .update(securities)
              .set(updateObj)
              .where(eq(securities.id, id))
              .run();

            const affectedTxs = txClient
              .select({ accountId: transactions.accountId })
              .from(transactions)
              .where(eq(transactions.securityId, id))
              .all();
            const affectedAccountIds = [
              ...new Set(affectedTxs.map((t) => t.accountId)),
            ];
            for (const accId of affectedAccountIds) {
              recalculateAccountHoldingsSync(accId, txClient);
            }
          }
        },
        { behavior: "immediate" },
      );

      const finalSec = await db
        .select()
        .from(securities)
        .where(eq(securities.id, finalSecurityId))
        .get();
      res.json({
        success: true,
        merged,
        security: finalSec,
      });
    } catch (err: any) {
      logger.error(err, "POST /securities/:id/update-security-info failed");
      res.status(500).json({ error: "Internal Server Error" });
    }
  },
);

// GET /securities/:id/fmp-raw-data
router.get("/securities/:id/fmp-raw-data", async (req: AuthRequest, res) => {
  if (req.user?.role !== "admin") {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  const id = req.params.id as string;
  const endpoint = req.query.endpoint as string;

  try {
    const sec = await db
      .select()
      .from(securities)
      .where(eq(securities.id, id))
      .get();
    if (!sec) {
      res.status(404).json({ error: "Security not found" });
      return;
    }

    const settings = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, "default"))
      .get();
    const baseUrl = validateFmpBaseUrl(settings?.fmpBaseUrl);
    const apiKey = settings?.fmpApiKey?.trim();

    if (!apiKey) {
      res.status(400).json({ error: "FMP API Key not configured in Settings" });
      return;
    }

    const cleanSymbol = encodeURIComponent(sec.symbol.trim().toUpperCase());
    let url = "";

    if (endpoint === "profile") {
      url = `${baseUrl}/stable/profile?symbol=${cleanSymbol}&apikey=${apiKey}`;
    } else if (endpoint === "sector-weightings") {
      url = `${baseUrl}/stable/etf/sector-weightings?symbol=${cleanSymbol}&apikey=${apiKey}`;
    } else if (endpoint === "country-weightings") {
      url = `${baseUrl}/stable/etf/country-weightings?symbol=${cleanSymbol}&apikey=${apiKey}`;
    } else if (endpoint === "holdings") {
      url = `${baseUrl}/stable/etf/holdings?symbol=${cleanSymbol}&apikey=${apiKey}`;
    } else if (endpoint === "info") {
      url = `${baseUrl}/stable/etf/info?symbol=${cleanSymbol}&apikey=${apiKey}`;
    } else {
      res.status(400).json({ error: "Invalid FMP endpoint specified" });
      return;
    }

    const fmpRes = await fetch(url, {
      headers: {
        apikey: apiKey,
        "User-Agent": "Finney/1.0",
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!fmpRes.ok) {
      if (endpoint === "info") {
        const fallbackUrl = `${baseUrl}/api/v4/etf-info?symbol=${cleanSymbol}&apikey=${apiKey}`;
        const fallbackRes = await fetch(fallbackUrl, {
          headers: {
            apikey: apiKey,
            "User-Agent": "Finney/1.0",
          },
          signal: AbortSignal.timeout(12000),
        });
        if (fallbackRes.ok) {
          const data = (await fallbackRes.json()) as any;
          if (data && data["Error Message"]) {
            res.status(400).json({ error: data["Error Message"] });
            return;
          }
          res.json(data);
          return;
        }
      }

      let errorDetails = "";
      try {
        const errJson = (await fmpRes.json()) as any;
        errorDetails =
          errJson["Error Message"] || errJson.error || JSON.stringify(errJson);
      } catch (_) {
        try {
          errorDetails = await fmpRes.text();
        } catch (__) {}
      }
      if (fmpRes.status === 402) {
        res.status(402).json({
          error: `FMP API returned HTTP 402 (Payment Required): The '${endpoint}' endpoint or symbol '${sec.symbol}' is restricted under your current Financial Modeling Prep subscription tier.${errorDetails ? " " + errorDetails : ""}`,
        });
        return;
      }
      res
        .status(fmpRes.status)
        .json({
          error: `FMP API returned HTTP ${fmpRes.status}${errorDetails ? ": " + errorDetails : ""}`,
        });
      return;
    }

    const data = (await fmpRes.json()) as any;
    if (data && data["Error Message"]) {
      res.status(400).json({ error: data["Error Message"] });
      return;
    }
    res.json(data);
  } catch (err: any) {
    logger.error({ err }, "Error in GET /securities/:id/fmp-raw-data");
    res.status(500).json({ error: err.message || "Internal Server Error" });
  }
});

// POST /test-fmp-connection (mounted under /api/finance)
router.post("/test-fmp-connection", async (req: AuthRequest, res) => {
  if (req.user?.role !== "admin") {
    res.status(403).json({ error: "Only admins can test FMP connection" });
    return;
  }
  try {
    const settings = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, "default"))
      .get();
    let baseUrl: string;
    try {
      baseUrl = validateFmpBaseUrl(req.body.baseUrl || settings?.fmpBaseUrl);
    } catch (urlErr: any) {
      res.status(400).json({ error: urlErr.message });
      return;
    }
    const apiKey = (req.body.apiKey || settings?.fmpApiKey || "").trim();

    if (!apiKey) {
      res.status(400).json({ error: "FMP API Key is empty" });
      return;
    }

    const testSymbol = (req.body.symbol || "AAPL").trim().toUpperCase();
    const url = `${baseUrl}/stable/profile?symbol=${encodeURIComponent(testSymbol)}&apikey=${apiKey}`;

    const response = await fetch(url, {
      headers: {
        apikey: apiKey,
        "User-Agent": "Finney/1.0",
      },
      signal: AbortSignal.timeout(12000),
    });

    let body: any = null;
    let rawText = "";
    try {
      body = await response.json();
    } catch (_) {
      try {
        rawText = await response.text();
      } catch (__) {}
    }

    if (!response.ok) {
      const errorMsg = body?.["Error Message"] || body?.error || rawText;
      if (response.status === 402) {
        res.status(402).json({
          status: 402,
          success: false,
          error: `HTTP 402 Payment Required: FMP restricted '${testSymbol}'. ${errorMsg || "This endpoint/ticker requires a paid plan."}`,
          details: errorMsg,
        });
        return;
      }
      res.status(response.status).json({
        status: response.status,
        success: false,
        error: `FMP API returned HTTP ${response.status}: ${errorMsg || response.statusText}`,
        details: errorMsg,
      });
      return;
    }

    if (body && body["Error Message"]) {
      res.status(400).json({
        status: 400,
        success: false,
        error: `FMP API Error: ${body["Error Message"]}`,
        details: body["Error Message"],
      });
      return;
    }

    const profile = Array.isArray(body) ? body[0] : body;
    res.json({
      status: 200,
      success: true,
      message: `Successfully connected to FMP API! Profile fetched for ${testSymbol} (${profile?.companyName || profile?.symbol || "OK"}).`,
      profile,
    });
  } catch (err: any) {
    logger.error({ err }, "Error testing FMP connection");
    res
      .status(500)
      .json({ error: err.message || "Failed to test FMP connection" });
  }
});

// GET /securities/:id/cached-profile (deprecated, return empty page with explanation)
router.get("/securities/:id/cached-profile", async (req: AuthRequest, res) => {
  res.setHeader("Content-Type", "text/html");
  res.send(
    "<html><body><h3>FMP API mode is active</h3><p>Flat-file HTML caching has been disabled in favor of dynamic FMP components.</p></body></html>",
  );
});

// POST /securities/:id/refresh-profile-cache (legacy endpoint redirect)
router.post(
  "/securities/:id/refresh-profile-cache",
  async (req: AuthRequest, res) => {
    const id = req.params.id as string;
    if (!(await canMutateGlobalSecurity(req, id))) {
      res.status(403).json({ error: "Forbidden: insufficient permissions to modify this security" });
      return;
    }
    try {
      await fetchAndSaveFmpData(id);
      res.json({ success: true });
    } catch (err: any) {
      logger.error(
        { err, id },
        "Error in POST /securities/:id/refresh-profile-cache",
      );
      const is402 =
        err.message?.includes("402") ||
        err.message?.includes("Payment Required");
      res
        .status(is402 ? 402 : 500)
        .json({ error: err.message || "Internal Server Error" });
    }
  },
);

// POST /securities/:id/refresh-fmp-data
router.post(
  "/securities/:id/refresh-fmp-data",
  async (req: AuthRequest, res) => {
    const id = req.params.id as string;
    if (!(await canMutateGlobalSecurity(req, id))) {
      res.status(403).json({ error: "Forbidden: insufficient permissions to modify this security" });
      return;
    }
    try {
      await fetchAndSaveFmpData(id);
      res.json({ success: true });
    } catch (err: any) {
      logger.error(
        { err, id },
        "Error in POST /securities/:id/refresh-fmp-data",
      );
      const is402 =
        err.message?.includes("402") ||
        err.message?.includes("Payment Required");
      res
        .status(is402 ? 402 : 500)
        .json({ error: err.message || "Internal Server Error" });
    }
  },
);

// GET /securities/:id/yahoo-raw-data
router.get("/securities/:id/yahoo-raw-data", async (req: AuthRequest, res) => {
  const id = req.params.id as string;
  try {
    const sec = await db
      .select()
      .from(securities)
      .where(eq(securities.id, id))
      .get();
    if (!sec) {
      res.status(404).json({ error: "Security not found" });
      return;
    }
    const symbol = sec.symbol;
    const cleanSymbol = symbol.trim().toUpperCase();

    const data = await yahooFinance.quoteSummary(cleanSymbol, {
      modules: [
        "summaryDetail",
        "assetProfile",
        "defaultKeyStatistics",
        "topHoldings",
        "fundProfile",
        "fundPerformance",
        "price",
      ],
    });
    res.json(data);
  } catch (err: any) {
    logger.error({ err, id }, "Error in GET /securities/:id/yahoo-raw-data");
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// POST /securities/:id/refresh-yahoo-data
router.post(
  "/securities/:id/refresh-yahoo-data",
  async (req: AuthRequest, res) => {
    const id = req.params.id as string;
    if (!(await canMutateGlobalSecurity(req, id))) {
      res.status(403).json({ error: "Forbidden: insufficient permissions to modify this security" });
      return;
    }
    const { symbol } = req.body || {};
    try {
      const updatedSec = await fetchAndSaveYahooData(id, symbol);
      res.json({ success: true, security: updatedSec });
    } catch (err: any) {
      logger.error(
        { err, id },
        "Error in POST /securities/:id/refresh-yahoo-data",
      );
      res.status(500).json({ error: err.message || "Failed to fetch Yahoo data" });
    }
  },
);

export async function fetchAndSaveYahooData(
  id: string,
  overrideSymbol?: string,
): Promise<any> {
  const sec = await db
    .select()
    .from(securities)
    .where(eq(securities.id, id))
    .get();
  if (!sec) {
    throw new Error("Security not found");
  }

  const symbol = overrideSymbol ? overrideSymbol.trim().toUpperCase() : sec.symbol;
  const cleanSymbol = symbol.trim().toUpperCase();

  let data: any = null;
  const candidateSymbols = [cleanSymbol];
  if (cleanSymbol.endsWith(".TO")) {
    candidateSymbols.push(cleanSymbol.replace(/\.TO$/, ".NE"));
    candidateSymbols.push(cleanSymbol.replace(/\.TO$/, ".V"));
    candidateSymbols.push(cleanSymbol.replace(/\.TO$/, ""));
  } else if (cleanSymbol.endsWith(".NE")) {
    candidateSymbols.push(cleanSymbol.replace(/\.NE$/, ".TO"));
  } else if (!cleanSymbol.includes(".")) {
    candidateSymbols.push(cleanSymbol + ".TO");
    candidateSymbols.push(cleanSymbol + ".NE");
    candidateSymbols.push(cleanSymbol + ".V");
  }

  for (const sym of candidateSymbols) {
    try {
      data = await yahooFinance.quoteSummary(sym, {
        modules: [
          "summaryDetail",
          "assetProfile",
          "defaultKeyStatistics",
          "topHoldings",
          "fundProfile",
          "price",
        ],
      });
      if (data && (data.price || data.topHoldings || data.summaryDetail)) {
        break;
      }
    } catch {
      // try next candidate
    }
  }

  if (!data) {
    throw new Error(`Yahoo Finance data not found for ${cleanSymbol}`);
  }

  const quoteType = data.price?.quoteType?.toUpperCase();
  const isEtf =
    data.fundProfile?.legalType === "Exchange Traded Fund" ||
    quoteType === "ETF" ||
    (sec.type && sec.type.toUpperCase() === "ETF");

  let inferredType: string | null = null;
  if (
    data.fundProfile?.legalType === "Exchange Traded Fund" ||
    quoteType === "ETF"
  ) {
    inferredType = "ETF";
  } else if (quoteType === "EQUITY") {
    inferredType = "Stock";
  } else if (quoteType === "MUTUALFUND") {
    inferredType = "Mutual Fund";
  }

  let mer: number | null = null;
  const rawMer =
    data.defaultKeyStatistics?.expenseRatio ??
    data.fundProfile?.feesExpensesInvestment?.annualReportExpenseRatio;
  if (rawMer != null) {
    mer = Number((rawMer * 100).toFixed(4));
  }

  let yld: number | null = null;
  const rawYield =
    data.summaryDetail?.yield ??
    data.summaryDetail?.dividendYield ??
    data.defaultKeyStatistics?.yield;
  if (rawYield != null) {
    yld = Number((rawYield * 100).toFixed(4));
  }

  const name = data.price?.longName || data.price?.shortName || sec.name;
  const summary =
    data.assetProfile?.longBusinessSummary ||
    data.assetProfile?.description ||
    sec.summary;
  const homepageUrl = data.assetProfile?.website || sec.homepageUrl;

  const computedAllocations: any[] = [];
  const allCats = await db.select().from(assetCategories);
  const catMap = new Map(allCats.map((c) => [c.name.toLowerCase(), c.id]));

  const canEqId = catMap.get("canadian equity");
  const usEqId = catMap.get("us equity");
  const intEqId = catMap.get("international equity");
  const fiId = catMap.get("fixed income");
  const cashId = catMap.get("cash");

  const cashPos = data.topHoldings?.cashPosition ?? 0;
  const bondPos = data.topHoldings?.bondPosition ?? 0;
  const stockPos = data.topHoldings?.stockPosition ?? 0;

  if (isEtf) {
    const cashWeight = cashPos;
    const fixedIncomeWeight = bondPos;
    const equityWeight = Math.max(0, 1.0 - cashWeight - fixedIncomeWeight);

    let canadaWeight = 0;
    let usWeight = 0;
    let intlWeight = 0;

    const holdingsList = data.topHoldings?.holdings || [];
    for (const h of holdingsList) {
      const nameStr = (h.holdingName || "").toLowerCase();
      const symStr = (h.symbol || "").toLowerCase();
      const weight = h.holdingPercent || 0;

      const isUS =
        nameStr.includes("u.s.") ||
        nameStr.includes("us ") ||
        nameStr.includes("us-") ||
        nameStr.includes("united states") ||
        nameStr.includes("s&p 500") ||
        nameStr.includes("s&p") ||
        nameStr.includes("nasdaq") ||
        nameStr.includes("american") ||
        nameStr.includes("russell") ||
        symStr.startsWith("vti") ||
        symStr.startsWith("voo") ||
        symStr.startsWith("ivv") ||
        symStr.startsWith("vun") ||
        symStr.startsWith("caus") ||
        symStr.startsWith("fcuv") ||
        symStr.startsWith("fcuq") ||
        symStr.startsWith("fcul") ||
        symStr.startsWith("fcum") ||
        symStr.startsWith("zsp") ||
        symStr.startsWith("zue") ||
        symStr.startsWith("xuu") ||
        symStr.startsWith("xus");

      const isIntl =
        nameStr.includes("international") ||
        nameStr.includes("developed") ||
        nameStr.includes("emerging") ||
        nameStr.includes("europe") ||
        nameStr.includes("asia") ||
        nameStr.includes("eafe") ||
        nameStr.includes("global") ||
        nameStr.includes("world") ||
        nameStr.includes("all-world") ||
        nameStr.includes("ex-north america") ||
        nameStr.includes("pacific") ||
        nameStr.includes("japan") ||
        nameStr.includes("china") ||
        symStr.startsWith("viu") ||
        symStr.startsWith("vee") ||
        symStr.startsWith("vxus") ||
        symStr.startsWith("cade") ||
        symStr.startsWith("caem") ||
        symStr.startsWith("casv") ||
        symStr.startsWith("fciv") ||
        symStr.startsWith("fciq") ||
        symStr.startsWith("fcil") ||
        symStr.startsWith("fcim") ||
        symStr.startsWith("zdm") ||
        symStr.startsWith("zem") ||
        symStr.startsWith("zea") ||
        symStr.startsWith("xef") ||
        symStr.startsWith("xec") ||
        symStr.startsWith("xaw");

      const isCanada =
        nameStr.includes("canada") ||
        nameStr.includes("canadian") ||
        nameStr.includes("tsx") ||
        nameStr.includes("s&p/tsx") ||
        symStr.startsWith("vcn") ||
        symStr.startsWith("xiu") ||
        symStr.startsWith("cace") ||
        symStr.startsWith("fccv") ||
        symStr.startsWith("fccl") ||
        symStr.startsWith("zcn") ||
        symStr.startsWith("xic");

      if (isCanada) {
        canadaWeight += weight;
      } else if (isUS) {
        usWeight += weight;
      } else if (isIntl) {
        intlWeight += weight;
      } else {
        if (
          symStr.endsWith(".to") ||
          symStr.endsWith(".v") ||
          symStr.endsWith(".ne")
        ) {
          canadaWeight += weight;
        } else {
          usWeight += weight;
        }
      }
    }

    const totalCountry = canadaWeight + usWeight + intlWeight;
    if (totalCountry > 0) {
      const canRatio = canadaWeight / totalCountry;
      const usRatio = usWeight / totalCountry;
      const intlRatio = intlWeight / totalCountry;

      if (canEqId && canRatio > 0)
        computedAllocations.push({
          categoryId: canEqId,
          weight: Number((equityWeight * canRatio).toFixed(4)),
        });
      if (usEqId && usRatio > 0)
        computedAllocations.push({
          categoryId: usEqId,
          weight: Number((equityWeight * usRatio).toFixed(4)),
        });
      if (intEqId && intlRatio > 0)
        computedAllocations.push({
          categoryId: intEqId,
          weight: Number((equityWeight * intlRatio).toFixed(4)),
        });
    } else {
      let fallbackEqId = usEqId;
      if (
        cleanSymbol.endsWith(".TO") ||
        cleanSymbol.endsWith(".V") ||
        cleanSymbol.endsWith(".NE")
      ) {
        fallbackEqId = canEqId;
      }
      if (fallbackEqId) {
        computedAllocations.push({
          categoryId: fallbackEqId,
          weight: Number(equityWeight.toFixed(4)),
        });
      }
    }

    if (fiId && fixedIncomeWeight > 0)
      computedAllocations.push({
        categoryId: fiId,
        weight: Number(fixedIncomeWeight.toFixed(4)),
      });
    if (cashId && cashWeight > 0)
      computedAllocations.push({
        categoryId: cashId,
        weight: Number(cashWeight.toFixed(4)),
      });
  } else {
    let categoryId = usEqId;
    if (
      cleanSymbol.endsWith(".TO") ||
      cleanSymbol.endsWith(".V") ||
      cleanSymbol.endsWith(".NE")
    ) {
      categoryId = canEqId;
    } else if (
      data.price?.exchange === "PNK" ||
      data.price?.exchange === "LSE"
    ) {
      categoryId = intEqId;
    }
    if (categoryId) {
      computedAllocations.push({ categoryId, weight: 1.0 });
    }
  }

  let sectorWeightings: any[] = [];
  const rawSectors = data.topHoldings?.sectorWeightings || [];
  for (const item of rawSectors) {
    const entry = Object.entries(item)[0];
    if (entry) {
      const [key, val] = entry;
      const readableName = key
        .replace(/_/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());
      sectorWeightings.push({
        sector: readableName,
        weight: Number((Number(val) * 100).toFixed(4)),
      });
    }
  }

  const currency = data.price?.currency;

  const updateObj: any = {};
  if (overrideSymbol) updateObj.symbol = cleanSymbol;
  if (inferredType) updateObj.type = inferredType;
  if (computedAllocations.length > 0)
    updateObj.assetAllocations = JSON.stringify(computedAllocations);
  if (sectorWeightings.length > 0)
    updateObj.sectorWeightings = JSON.stringify(sectorWeightings);
  updateObj.geographicWeightings = null;
  if (mer !== null) updateObj.mer = mer;
  if (yld !== null) updateObj.yield = yld;
  if (name) updateObj.name = name;
  if (summary) updateObj.summary = summary;
  if (homepageUrl) updateObj.homepageUrl = homepageUrl;
  if (currency) updateObj.currency = currency.toUpperCase();

  if (Object.keys(updateObj).length > 0) {
    await db.update(securities).set(updateObj).where(eq(securities.id, id));
  }

  const updatedSec = await db
    .select()
    .from(securities)
    .where(eq(securities.id, id))
    .get();

  return updatedSec;
}

export async function runStartupProfileCaching() {
  try {
    const activeSecuritiesList = await db
      .select({ id: securities.id, symbol: securities.symbol })
      .from(securities)
      .innerJoin(holdings, eq(securities.id, holdings.securityId))
      .where(gt(holdings.shares, 0));

    if (activeSecuritiesList.length === 0) return;

    logger.info(
      `Starting background security profile caching check for ${activeSecuritiesList.length} active holdings...`,
    );

    const settings = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, "default"))
      .get();
    const apiKey = settings?.fmpApiKey?.trim();

    // Refresh if needed, i.e. if the security details are missing allocations or summary
    for (const sec of activeSecuritiesList) {
      try {
        const fullSec = await db
          .select()
          .from(securities)
          .where(eq(securities.id, sec.id))
          .get();
        if (fullSec && (!fullSec.assetAllocations || !fullSec.summary)) {
          let fetched = false;
          if (apiKey) {
            try {
              await fetchAndSaveFmpData(sec.id);
              fetched = true;
            } catch (fmpErr: any) {
              logger.warn(
                `FMP startup fetch failed for ${fullSec.symbol} (${fmpErr.message}). Falling back to Yahoo Finance...`,
              );
            }
          }
          if (!fetched) {
            await fetchAndSaveYahooData(sec.id);
          }
        }
      } catch (err: any) {
        logger.error(
          `Failed background metadata fetch for security ${sec.symbol} (${sec.id}): ${err.message}`,
        );
      }
    }
    logger.info("Background security profile caching check completed.");
  } catch (err: any) {
    logger.error(
      `Error in background startup security caching: ${err.message}`,
    );
  }
}

async function ensureReinvestedCapitalGainType() {
  const existing = await db
    .select()
    .from(transactionTypes)
    .where(eq(transactionTypes.name, "Reinvested Capital Gain"));
  if (existing.length === 0) {
    logger.info("Seeding transaction type: Reinvested Capital Gain");
    await db.insert(transactionTypes).values({
      id: crypto.randomUUID(),
      name: "Reinvested Capital Gain",
      cashImpact: "none",
      costBasisImpact: "increase",
      sharesImpact: "none",
      isSystem: true,
    });
  }
}

router.post(
  "/accounts/:accountId/process-cds",
  async (req: AuthRequest, res) => {
    const accountId = req.params.accountId as string;
    const canEdit = await checkAccountAccess(req, accountId, "edit");
    if (!canEdit) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const { pdfDirectory } = req.body;
    const directory = resolveAllowedImportDirectory(pdfDirectory);
    if (!directory) {
      res.status(400).json({
        error: `Invalid or disallowed PDF directory. Must reside within ${ALLOWED_IMPORT_ROOT}`,
      });
      return;
    }

    if (!fs.existsSync(directory)) {
      res.status(400).json({ error: `Directory not found: ${directory}` });
      return;
    }

    // Set up chunked streaming
    res.setHeader("Content-Type", "application/json-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    // Fetch Canadian holdings in this account to check against
    const accHoldings = await db
      .select()
      .from(holdings)
      .where(eq(holdings.accountId, accountId));
    const accSecurities = await db.select().from(securities);
    const secMap = new Map(accSecurities.map((s) => [s.id, s]));

    // Clean symbols of holdings to match CDS (e.g. VGRO.TO -> VGRO)
    const canadianHoldingTickers = new Set<string>();
    for (const h of accHoldings) {
      const sec = secMap.get(h.securityId);
      if (sec && sec.currency === "CAD") {
        const cleanSymbol = sec.symbol.split(".")[0].toUpperCase();
        canadianHoldingTickers.add(cleanSymbol);
      }
    }

    logger.info(
      `Starting CDS PDF parse process for account ${accountId} in dir ${directory}`,
    );

    // Spawn the python process cleanly with error/disconnect handling and sequential async line consumption
    const scriptPath = resolvePythonScriptPath("extract_cds.py");
    const pyProcess = spawn(getPythonBinary(), [scriptPath, directory]);

    let clientDisconnected = false;
    req.on("close", () => {
      clientDisconnected = true;
      if (!pyProcess.killed) {
        pyProcess.kill("SIGTERM");
      }
    });

    pyProcess.on("error", (err: any) => {
      logger.error({ err }, "Failed to spawn CDS Python process");
      if (!res.writableEnded) {
        res.write(
          JSON.stringify({
            status: "error",
            error: `Failed to launch Python parser: ${err.message}`,
          }) + "\n",
        );
        res.end();
      }
    });

    pyProcess.stderr.on("data", (data: any) => {
      logger.error(`CDS Python Stderr: ${data.toString()}`);
    });

    const rl = readline.createInterface({
      input: pyProcess.stdout,
      terminal: false,
    });

    try {
      for await (const line of rl) {
        if (clientDisconnected || res.writableEnded) break;
        try {
          const data = JSON.parse(line);
          res.write(JSON.stringify(data) + "\n");

          if (data.status === "completed") {
            const {
              ticker,
              year,
              method,
              totalDistribution,
              filename,
              pdfPath,
              boxes,
            } = data;
            const cleanTicker = ticker.trim().toUpperCase();

            const boxColumns = [
              21, 23, 24, 25, 26, 29, 30, 31, 33, 34, 37, 38, 39, 42, 49, 50, 51,
            ];
            const boxData: any = {};
            for (const num of boxColumns) {
              boxData[`box${num}`] = boxes[num.toString()] || 0.0;
            }

            const existing = await db
              .select()
              .from(cdsTaxBreakdowns)
              .where(
                and(
                  eq(cdsTaxBreakdowns.ticker, cleanTicker),
                  eq(cdsTaxBreakdowns.year, parseInt(year)),
                  eq(cdsTaxBreakdowns.filename, filename),
                ),
              );

            if (existing.length > 0) {
              await db
                .update(cdsTaxBreakdowns)
                .set({
                  method,
                  totalDistribution: parseFloat(totalDistribution) || 0.0,
                  ...boxData,
                  pdfPath,
                  fetchedAt: new Date().toISOString(),
                })
                .where(eq(cdsTaxBreakdowns.id, existing[0].id));
            } else {
              await db.insert(cdsTaxBreakdowns).values({
                id: crypto.randomUUID(),
                ticker: cleanTicker,
                year: parseInt(year),
                method,
                totalDistribution: parseFloat(totalDistribution) || 0.0,
                ...boxData,
                filename,
                pdfPath,
                fetchedAt: new Date().toISOString(),
              });
            }
          }
        } catch (err: any) {
          logger.error(`Error processing streamed CDS log line: ${err.message}`);
        }
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  },
);

router.post(
  "/accounts/:accountId/apply-cds-ledger",
  async (req: AuthRequest, res) => {
    const accountId = req.params.accountId as string;
    const canEdit = await checkAccountAccess(req, accountId, "edit");
    if (!canEdit) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const { ticker, year } = req.body;
    if (!ticker || !year) {
      res.status(400).json({ error: "Missing ticker or year" });
      return;
    }

    try {
      // Ensure "Reinvested Capital Gain" transaction type exists in DB
      await ensureReinvestedCapitalGainType();

      // 1. Get the security ID
      const cleanTicker = ticker.trim().toUpperCase();
      const sec = await db
        .select()
        .from(securities)
        .where(eq(securities.symbol, cleanTicker))
        .get();

      // Fallback: search for clean symbol if ticker has suffix (e.g. cleanTicker === VGRO but DB has VGRO.TO)
      let matchedSec = sec;
      if (!matchedSec) {
        const allSecs = await db.select().from(securities);
        matchedSec = allSecs.find(
          (s) => s.symbol.split(".")[0].toUpperCase() === cleanTicker,
        );
      }

      if (!matchedSec) {
        res
          .status(404)
          .json({ error: `Security ${ticker} not found in database.` });
        return;
      }

      // 2. Fetch CDS Tax Breakdown for this ticker and year
      const breakdowns = await db
        .select()
        .from(cdsTaxBreakdowns)
        .where(
          and(
            eq(cdsTaxBreakdowns.ticker, cleanTicker),
            eq(cdsTaxBreakdowns.year, parseInt(year)),
          ),
        );

      if (breakdowns.length === 0) {
        res
          .status(404)
          .json({
            error: `No parsed CDS T3/T5 data found for ${ticker} in ${year}.`,
          });
        return;
      }

      const breakdown = breakdowns[0];

      // 3. Calculate shares held on Dec 31 of that year
      const targetDate = `${year}-12-31`;
      const txs = await db
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.accountId, accountId),
            eq(transactions.securityId, matchedSec.id),
          ),
        );

      // Filter transactions up to Dec 31
      const txsBeforeYearEnd = txs.filter(
        (t) => t.date.split("T")[0] <= targetDate,
      );

      const allTxTypes = await db.select().from(transactionTypes);
      const txTypeMap = new Map<string, (typeof allTxTypes)[0]>();
      for (const t of allTxTypes) {
        txTypeMap.set(t.name.toLowerCase(), t);
      }

      const calculatedHoldings = calculateHoldings(
        txsBeforeYearEnd as any,
        accountId,
        txTypeMap as any,
      );
      const matchedHolding = calculatedHoldings.find(
        (h) => h.securityId === matchedSec!.id,
      );
      let sharesHeld = matchedHolding ? matchedHolding.shares : 0;

      // If sold before Dec 31, check whether the user held units during the tax year
      // (e.g. received quarterly distributions prior to selling)
      if (sharesHeld <= 0) {
        const yearStart = `${year}-01-01`;
        const txsInYear = txsBeforeYearEnd.filter(
          (t) => t.date.split("T")[0]! >= yearStart,
        );
        const distDates = txsInYear
          .filter((t) =>
            ["dividend", "distribution", "reinvested dividend"].includes(
              (t.type || "").toLowerCase(),
            ),
          )
          .map((t) => t.date.split("T")[0]!)
          .sort();
        if (distDates.length > 0) {
          // Average share count across distribution dates in the tax year
          let sumShares = 0;
          for (const dDate of distDates) {
            const hAtDate = calculateHoldings(
              txsBeforeYearEnd.filter((t) => t.date.split("T")[0]! <= dDate) as any,
              accountId,
              txTypeMap as any,
            ).find((h) => h.securityId === matchedSec!.id);
            sumShares += hAtDate?.shares || 0;
          }
          sharesHeld = sumShares / distDates.length;
        }
      }

      if (sharesHeld <= 0) {
        res
          .status(400)
          .json({
            error: `No shares of ${ticker} were held in this account during ${year}.`,
          });
        return;
      }

      // 4. Calculate box values (box42 = ROC per unit; box21 = capital gains per unit,
      // only treated as non-cash reinvested CG when explicitly requested or when no cash distribution covered it)
      const rocPerUnit = breakdown.box42 || 0.0;
      const cgPerUnit = req.body.applyBox21AsReinvested === false ? 0.0 : (breakdown.box21 || 0.0);

      const rocAmount = sharesHeld * rocPerUnit;
      const cgAmount = sharesHeld * cgPerUnit;
      const secCurrency = matchedSec.currency || "CAD";

      const createdTxs: { type: string; amount: number }[] = [];

      db.transaction(
        (txClient) => {
          // Delete ONLY previous CDS-tagged adjustment transactions to preserve manual Dec 31 entries
          txClient
            .delete(transactions)
            .where(
              and(
                eq(transactions.accountId, accountId),
                eq(transactions.securityId, matchedSec.id),
                eq(transactions.date, targetDate),
                like(transactions.description, "[CDS T3/T5 Adjustment]%"),
                inArray(transactions.type, [
                  "Return of Capital",
                  "Reinvested Capital Gain",
                ]),
              ),
            )
            .run();

          if (rocAmount > 0) {
            const rocTxId = crypto.randomUUID();
            txClient
              .insert(transactions)
              .values({
                id: rocTxId,
                accountId,
                securityId: matchedSec.id,
                date: targetDate,
                type: "Return of Capital",
                amount: parseFloat(rocAmount.toFixed(4)),
                currency: secCurrency,
                isManual: true,
                description: `[CDS T3/T5 Adjustment] Return of Capital (Box 42) for ${cleanTicker} (${sharesHeld.toFixed(4)} shares @ $${rocPerUnit.toFixed(6)}/unit)`,
              })
              .run();
            createdTxs.push({ type: "Return of Capital", amount: rocAmount });
          }

          if (cgAmount > 0) {
            const cgTxId = crypto.randomUUID();
            txClient
              .insert(transactions)
              .values({
                id: cgTxId,
                accountId,
                securityId: matchedSec.id,
                date: targetDate,
                type: "Reinvested Capital Gain",
                amount: parseFloat(cgAmount.toFixed(4)),
                currency: secCurrency,
                isManual: true,
                description: `[CDS T3/T5 Adjustment] Reinvested Capital Gain (Box 21) for ${cleanTicker} (${sharesHeld.toFixed(4)} shares @ $${cgPerUnit.toFixed(6)}/unit)`,
              })
              .run();
            createdTxs.push({
              type: "Reinvested Capital Gain",
              amount: cgAmount,
            });
          }

          // Recalculate account holdings atomically inside the same transaction
          recalculateAccountHoldingsSync(accountId, txClient);
        },
        { behavior: "immediate" },
      );

      res.json({
        success: true,
        sharesHeld,
        transactionsCreated: createdTxs,
      });
    } catch (err: any) {
      logger.error(
        `Error applying CDS tax adjustments to ledger: ${err.message}`,
      );
      res.status(500).json({ error: "Internal Server Error" });
    }
  },
);

router.post("/import-tddi/process", async (req: AuthRequest, res) => {
  if (req.user?.role !== "admin") {
    res.status(403).json({ error: "Admin access required for server-side PDF import" });
    return;
  }

  const { directory } = req.body;
  const resolvedDir = resolveAllowedImportDirectory(directory);
  if (!resolvedDir) {
    res.status(400).json({
      error: `Invalid or disallowed import directory. Must reside within ${ALLOWED_IMPORT_ROOT}`,
    });
    return;
  }

  if (!fs.existsSync(resolvedDir)) {
    res.status(400).json({ error: `Directory not found: ${resolvedDir}` });
    return;
  }

  res.setHeader("Content-Type", "application/json-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  logger.info(`Starting TD Statement PDF parse process in dir ${resolvedDir}`);

  const scriptPath = resolvePythonScriptPath("parse_tddi.py");
  const pyProcess = spawn(getPythonBinary(), [scriptPath, resolvedDir]);

  let clientDisconnected = false;
  req.on("close", () => {
    clientDisconnected = true;
    if (!pyProcess.killed) {
      pyProcess.kill("SIGTERM");
    }
  });

  pyProcess.on("error", (err: any) => {
    logger.error({ err }, "Failed to spawn TDDI Python process");
    if (!res.writableEnded) {
      res.write(
        JSON.stringify({
          status: "error",
          error: `Failed to launch Python parser: ${err.message}`,
        }) + "\n",
      );
      res.end();
    }
  });

  pyProcess.stderr.on("data", (data: any) => {
    logger.error(`TDDI Parser Python Stderr: ${data.toString()}`);
  });

  const rl = readline.createInterface({
    input: pyProcess.stdout,
    terminal: false,
  });

  try {
    for await (const line of rl) {
      if (clientDisconnected || res.writableEnded) break;
      res.write(line + "\n");
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

export default router;
