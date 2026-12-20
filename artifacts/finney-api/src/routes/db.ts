import { Router } from "express";
import * as schema from "@workspace/db";
import { db } from "@workspace/db";
import { eq, inArray, and, or, getTableColumns, desc, asc, isNull } from "drizzle-orm";
import { requireAuth, AuthRequest } from "../middlewares/auth";
import crypto from "crypto";
import { computeAllowedDomains } from "../lib/domains";
import { recalculateAccountHoldingsSync } from "../lib/holdingsSync";
import { logger } from "../lib/logger";

const router = Router();
router.use(requireAuth);

async function logAudit(req: AuthRequest, action: string, tableName: string, recordId: string, oldData: any, newData: any) {
  if (tableName === 'auditTrail' || tableName === 'audit_trail') return;
  try {
    await db.insert(schema.auditTrail).values({
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      userId: req.user?.id || null,
      username: req.user?.username || null,
      action,
      tableName,
      recordId: recordId || "N/A",
      oldData: oldData ? JSON.stringify(oldData) : null,
      newData: newData ? JSON.stringify(newData) : null,
    });
  } catch (err: any) {
    console.error("Failed to write to audit trail:", err.message);
  }
}

const ADMIN_ONLY_READ_TABLES = ['users', 'auditTrail'];
const ADMIN_ONLY_WRITE_TABLES = ['users', 'accountPermissions', 'portfolioPermissions', 'auditTrail', 'appSettings'];

function checkTableRestrictions(req: AuthRequest, tableName: string, action: 'read' | 'write' = 'read'): boolean {
  if (req.user?.role !== 'admin') {
    if (action === 'read' && ADMIN_ONLY_READ_TABLES.includes(tableName)) {
      return false;
    }
    if (action === 'write' && ADMIN_ONLY_WRITE_TABLES.includes(tableName)) {
      return false;
    }
  }
  return true;
}

function getTable(tableName: string) {
  const table = (schema as any)[tableName];
  if (!table) throw new Error(`Table ${tableName} not found`);
  return table;
}

function serializeStringColumns(table: any, body: any) {
  const columns = getTableColumns(table);
  const serializeRow = (row: any) => {
    if (!row || typeof row !== 'object') return row;
    const result = { ...row };
    for (const key of Object.keys(result)) {
      const col = columns[key] as any;
      if (col && result[key] !== null && result[key] !== undefined && col.dataType === 'string' && typeof result[key] === 'object') {
        result[key] = JSON.stringify(result[key]);
      }
    }
    return result;
  };

  if (Array.isArray(body)) {
    return body.map(serializeRow);
  }
  return serializeRow(body);
}

function normalizeBulkPayload(table: any, body: any[]) {
  const columns = getTableColumns(table);
  const columnKeys = Object.keys(columns);
  
  return body.map(row => {
    const normalizedRow: Record<string, any> = {};
    for (const key of columnKeys) {
      const col = columns[key] as any;
      let val = row[key];
      if (val === undefined) {
        val = col.default !== undefined ? col.default : null;
      }
      if (val !== null && val !== undefined && col.dataType === 'string' && typeof val === 'object') {
        val = JSON.stringify(val);
      }
      normalizedRow[key] = val;
    }
    return normalizedRow;
  });
}

// Helper to get allowed accounts for current user (least-privilege: explicit grants only)
async function getAllowedAccountIds(userId: string, requireEdit = false): Promise<string[]> {
  const acctPerms = await db
    .select()
    .from(schema.accountPermissions)
    .where(eq(schema.accountPermissions.userId, userId));

  const directAccountIds = acctPerms
    .filter((p) => !requireEdit || p.permissionLevel === "edit")
    .map((p) => p.accountId);

  const explicitlyRestrictedToView = new Set(
    acctPerms.filter((p) => p.permissionLevel !== "edit").map((p) => p.accountId)
  );

  const portPerms = await db
    .select()
    .from(schema.portfolioPermissions)
    .where(eq(schema.portfolioPermissions.userId, userId));

  const portIds = portPerms
    .filter((p) => !requireEdit || p.permissionLevel === "edit")
    .map((p) => p.portfolioId);

  let portfolioAccountIds: string[] = [];
  if (portIds.length > 0) {
    const acctsInPortfolios = await db
      .select({ id: schema.accounts.id })
      .from(schema.accounts)
      .where(inArray(schema.accounts.portfolioId, portIds));
    portfolioAccountIds = acctsInPortfolios
      .map((a) => a.id)
      .filter((id) => !requireEdit || !explicitlyRestrictedToView.has(id));
  }

  return Array.from(new Set([...directAccountIds, ...portfolioAccountIds]));
}

// Helper to get allowed portfolios for current user (least-privilege: explicit grants only)
async function getAllowedPortfolioIds(userId: string, requireEdit = false): Promise<string[]> {
  const portPerms = await db
    .select()
    .from(schema.portfolioPermissions)
    .where(eq(schema.portfolioPermissions.userId, userId));

  const directPortfolioIds = portPerms
    .filter((p) => !requireEdit || p.permissionLevel === "edit")
    .map((p) => p.portfolioId);

  if (requireEdit) {
    return Array.from(new Set(directPortfolioIds));
  }

  const acctPerms = await db
    .select()
    .from(schema.accountPermissions)
    .where(eq(schema.accountPermissions.userId, userId));
  const directAccountIds = acctPerms.map((p) => p.accountId);
  let acctPortfolioIds: string[] = [];
  if (directAccountIds.length > 0) {
    const accts = await db
      .select({ portfolioId: schema.accounts.portfolioId })
      .from(schema.accounts)
      .where(inArray(schema.accounts.id, directAccountIds));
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

// GET /api/db/:table
router.get("/:table", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam, 'read')) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    const table = getTable(tableParam);

    // Non-admin querying accountPermissions: return direct account permissions + inherited portfolio permissions
    if (req.user?.role !== 'admin' && tableParam === 'accountPermissions') {
      const userId = req.user!.id;
      const directPerms = await db
        .select()
        .from(schema.accountPermissions)
        .where(eq(schema.accountPermissions.userId, userId));
      const directAccountIdSet = new Set(directPerms.map((p) => p.accountId));

      const portPerms = await db
        .select()
        .from(schema.portfolioPermissions)
        .where(eq(schema.portfolioPermissions.userId, userId));

      const inheritedPerms: typeof directPerms = [];
      if (portPerms.length > 0) {
        const portIds = portPerms.map((p) => p.portfolioId);
        const portPermMap = new Map(portPerms.map((p) => [p.portfolioId, p.permissionLevel]));
        const accts = await db
          .select({ id: schema.accounts.id, portfolioId: schema.accounts.portfolioId })
          .from(schema.accounts)
          .where(inArray(schema.accounts.portfolioId, portIds));

        for (const acct of accts) {
          if (!directAccountIdSet.has(acct.id) && acct.portfolioId) {
            inheritedPerms.push({
              id: `inherited-${userId}-${acct.id}`,
              userId,
              accountId: acct.id,
              permissionLevel: portPermMap.get(acct.portfolioId) || "view",
            });
          }
        }
      }

      res.json([...directPerms, ...inheritedPerms]);
      return;
    }

    let query = db.select().from(table);
    
    const filters: any[] = [];
    
    if (req.user?.role !== 'admin' && tableParam === 'portfolioPermissions') {
      filters.push(eq(table.userId, req.user!.id));
    }

    // Auto-apply RLS for tables with accountId (excluding permission table)
    if (req.user?.role !== 'admin' && table.accountId && tableParam !== 'accountPermissions') {
      const allowedIds = await getAllowedAccountIds(req.user!.id);
      if (allowedIds.length === 0) {
        res.json([]); // No access
        return;
      }
      // In ledgerSplits, split rows without an explicit accountId inherit from the parent transaction
      if (tableParam === 'ledgerSplits') {
        const allowedTxSubquery = db
          .select({ id: schema.ledgerTransactions.id })
          .from(schema.ledgerTransactions)
          .where(inArray(schema.ledgerTransactions.accountId, allowedIds));
        filters.push(
          or(
            inArray(table.accountId, allowedIds),
            inArray(table.transactionId, allowedTxSubquery)
          )
        );
      } else {
        filters.push(inArray(table.accountId, allowedIds));
      }
    }
    
    // Auto-apply RLS for accounts table
    if (req.user?.role !== 'admin' && tableParam === 'accounts') {
      const allowedAcctIds = await getAllowedAccountIds(req.user!.id);
      if (allowedAcctIds.length === 0) {
        res.json([]);
        return;
      }
      filters.push(inArray(table.id, allowedAcctIds));
    }
    
    // Auto-apply RLS for tables with portfolioId (excluding accounts and permissions) or portfolios table itself
    if (req.user?.role !== 'admin' && table.portfolioId && tableParam !== 'accounts' && tableParam !== 'portfolioPermissions') {
      const allowedIds = await getAllowedPortfolioIds(req.user!.id);
      if (allowedIds.length === 0) {
        res.json([]);
        return;
      }
      filters.push(inArray(table.portfolioId, allowedIds));
    } else if (req.user?.role !== 'admin' && req.params.table === 'portfolios') {
      const allowedIds = await getAllowedPortfolioIds(req.user!.id);
      if (allowedIds.length === 0) {
        res.json([]);
        return;
      }
      filters.push(inArray(table.id, allowedIds));
    }

    for (const [key, value] of Object.entries(req.query)) {
      if (key === 'sort' || key === 'limit') continue;

      if (key.endsWith('_in')) {
        const fieldName = key.replace('_in', '');
        if (!table[fieldName]) {
          res.status(400).json({ error: `Invalid filter column '${fieldName}' for table '${tableParam}'` });
          return;
        }
        filters.push(inArray(table[fieldName], (value as string).split(',')));
      } else {
        if (!table[key]) {
          res.status(400).json({ error: `Invalid filter column '${key}' for table '${tableParam}'` });
          return;
        }
        let val: any = value;
        if (val === 'true') val = true;
        if (val === 'false') val = false;
        filters.push(eq(table[key], val));
      }
    }

    if (filters.length > 0) {
      // @ts-ignore
      query = query.where(filters.length === 1 ? filters[0] : and(...filters));
    }
    
    if (req.query.sort) {
      let sortField = req.query.sort as string;
      const isDescending = sortField.startsWith('-');
      if (isDescending) sortField = sortField.substring(1);
      if (table[sortField]) {
        // @ts-ignore
        query = query.orderBy(isDescending ? desc(table[sortField]) : asc(table[sortField]));
      }
    }

    if (req.query.limit) {
      const limitVal = parseInt(req.query.limit as string);
      if (!isNaN(limitVal)) {
        // @ts-ignore
        query = query.limit(limitVal);
      }
    }

    let results = await query;

    // Deserialize JSON string fields on distributionImports for frontend consistency
    if (tableParam === 'distributionImports') {
      results = results.map((row: any) => {
        if (typeof row.breakdown === 'string') {
          try {
            return { ...row, breakdown: JSON.parse(row.breakdown) };
          } catch {
            return { ...row, breakdown: {} };
          }
        }
        return { ...row, breakdown: row.breakdown || {} };
      });
    }

    // Censorship/sanitization of sensitive fields in appSettings for non-admin users
    if (req.user?.role !== 'admin' && tableParam === 'appSettings') {
      results = results.map((row: any) => {
        const sanitized = { ...row };
        if ('fmpApiKey' in sanitized) {
          sanitized.fmpApiKey = sanitized.fmpApiKey ? "********" : null;
        }
        return sanitized;
      });
    }

    res.json(results);
    return;
  } catch (err: any) {
    logger.error(err, `GET /db/${req.params.table} failed`);
    res.status(500).json({ error: "Internal Server Error" });
    return;
  }
});

// Helper to check edit access for single or bulk items
async function checkEditAccessBulk(
  req: AuthRequest,
  table: any,
  items: { id?: string; accountId?: string; portfolioId?: string; transactionId?: string; transferAccountId?: string }[]
): Promise<boolean> {
  if (req.user?.role === 'admin') return true;
  if (!req.user?.id) return false;

  const tableName = req.params?.table as string;
  // Block non-admins from modifying global config / auth tables
  if (['accountPermissions', 'portfolioPermissions', 'users', 'appSettings', 'auditTrail'].includes(tableName)) {
    return false;
  }

  // Global lookup tables: require user to have at least one 'edit' permission, and protect system rows
  if (!table.accountId && !table.portfolioId && tableName !== 'portfolios' && tableName !== 'accounts') {
    const hasEdit = await userHasAnyEditPermission(req.user.id);
    if (!hasEdit) return false;

    if (table.isSystem && table.id) {
      const itemIds = items.map((i) => i.id).filter(Boolean) as string[];
      if (itemIds.length > 0) {
        const existingRows = await db.select().from(table).where(inArray(table.id, itemIds));
        if (existingRows.some((r: any) => r.isSystem === true)) {
          return false;
        }
      }
    }
    return true;
  }

  const [editableAccountList, editablePortfolioList] = await Promise.all([
    getAllowedAccountIds(req.user.id, true),
    getAllowedPortfolioIds(req.user.id, true),
  ]);
  const editableAccounts = new Set(editableAccountList);
  const editablePortfolios = new Set(editablePortfolioList);

  if (editableAccounts.size === 0 && editablePortfolios.size === 0) {
    return false;
  }

  // Always fetch existing DB records for any items that have an id to prevent accountId/portfolioId spoofing
  const idsToFetch = Array.from(new Set(items.map((item) => item.id).filter(Boolean) as string[]));
  const fetchedRecordsMap = new Map<string, any>();
  if (idsToFetch.length > 0 && table.id) {
    const records = await db.select().from(table).where(inArray(table.id, idsToFetch));
    for (const record of records) {
      fetchedRecordsMap.set(record.id, record);
    }
  }

  // For ledgerSplits, resolve parent transaction accountIds when split.accountId is omitted/null
  const txIdToAccountMap = new Map<string, string>();
  if (tableName === 'ledgerSplits') {
    const txIds = new Set<string>();
    for (const item of items) {
      if (item.transactionId) txIds.add(item.transactionId);
      if (item.id && fetchedRecordsMap.has(item.id)) {
        const existing = fetchedRecordsMap.get(item.id);
        if (existing?.transactionId) txIds.add(existing.transactionId);
      }
    }
    if (txIds.size > 0) {
      const parentTxs = await db
        .select({ id: schema.ledgerTransactions.id, accountId: schema.ledgerTransactions.accountId })
        .from(schema.ledgerTransactions)
        .where(inArray(schema.ledgerTransactions.id, Array.from(txIds)));
      for (const tx of parentTxs) {
        txIdToAccountMap.set(tx.id, tx.accountId);
      }
    }
  }

  for (const item of items) {
    const existing = item.id ? fetchedRecordsMap.get(item.id) : null;

    if (tableName === 'accounts') {
      if (existing) {
        if (!editableAccounts.has(existing.id)) return false;
        if (item.portfolioId && item.portfolioId !== existing.portfolioId && !editablePortfolios.has(item.portfolioId)) {
          return false;
        }
      } else {
        if (!item.portfolioId || !editablePortfolios.has(item.portfolioId)) return false;
      }
      continue;
    }

    if (tableName === 'portfolios') {
      if (existing) {
        if (!editablePortfolios.has(existing.id)) return false;
      } else {
        return false; // Creating new top-level portfolios requires admin
      }
      continue;
    }

    if (tableName === 'ledgerSplits') {
      const candidateAccountIds = new Set<string>();
      if (existing) {
        const existingAcct = existing.accountId || (existing.transactionId ? txIdToAccountMap.get(existing.transactionId) : undefined);
        if (!existingAcct) return false;
        candidateAccountIds.add(existingAcct);
      }
      if (item.accountId || item.transactionId || !existing) {
        const targetAcct = item.accountId || (item.transactionId ? txIdToAccountMap.get(item.transactionId) : undefined);
        if (!targetAcct) return false;
        candidateAccountIds.add(targetAcct);
      }
      if (candidateAccountIds.size === 0) return false;
      for (const accId of candidateAccountIds) {
        if (!editableAccounts.has(accId)) return false;
      }
      continue;
    }

    if (table.accountId) {
      if (existing) {
        if (!existing.accountId || !editableAccounts.has(existing.accountId)) return false;
        if (item.accountId && !editableAccounts.has(item.accountId)) return false;
        if (existing.transferAccountId && !editableAccounts.has(existing.transferAccountId)) return false;
      } else {
        if (!item.accountId || !editableAccounts.has(item.accountId)) return false;
      }
      if (item.transferAccountId && !editableAccounts.has(item.transferAccountId)) return false;
      continue;
    }

    if (table.portfolioId) {
      if (existing) {
        if (!existing.portfolioId || !editablePortfolios.has(existing.portfolioId)) return false;
        if (item.portfolioId && !editablePortfolios.has(item.portfolioId)) return false;
      } else {
        if (!item.portfolioId || !editablePortfolios.has(item.portfolioId)) return false;
      }
      continue;
    }
  }

  return true;
}

async function checkEditAccess(
  req: AuthRequest,
  table: any,
  bodyOrId: { id?: string; accountId?: string; portfolioId?: string; transactionId?: string; transferAccountId?: string }
): Promise<boolean> {
  return checkEditAccessBulk(req, table, [bodyOrId]);
}

// POST /api/db/:table (Single Add)
router.post("/:table", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam, 'write')) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    const table = getTable(tableParam);
    if (!(await checkEditAccess(req, table, req.body))) {
      res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
      return;
    }
    const serializedBody = serializeStringColumns(table, req.body);
    db.transaction((tx) => {
      tx.insert(table).values(serializedBody).run();
      if (tableParam === 'transactions' && serializedBody.accountId) {
        recalculateAccountHoldingsSync(serializedBody.accountId, tx);
      }
      if (tableParam === 'accounts' && req.user?.id && serializedBody.id) {
        const existingPerm = tx
          .select()
          .from(schema.accountPermissions)
          .where(
            and(
              eq(schema.accountPermissions.userId, req.user.id),
              eq(schema.accountPermissions.accountId, serializedBody.id)
            )
          )
          .get();
        if (!existingPerm) {
          tx.insert(schema.accountPermissions)
            .values({
              id: crypto.randomUUID(),
              userId: req.user.id,
              accountId: serializedBody.id,
              permissionLevel: "edit",
            })
            .run();
        }
      }
    }, { behavior: "immediate" });

    // Audit Log
    const recordId = req.body.id || "N/A";
    await logAudit(req, "insert", tableParam, recordId, null, req.body);

    res.json({ success: true });
    return;
  } catch (err: any) {
    logger.error(err, `POST /db/${req.params.table} failed`);
    res.status(500).json({ error: "Internal Server Error" });
    return;
  }
});

// POST /api/db/:table/bulk (Bulk Add)
router.post("/:table/bulk", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam, 'write')) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    const table = getTable(tableParam);
    if (Array.isArray(req.body) && req.body.length > 0) {
      // Security fix: Validate edit permissions for EVERY item in the bulk request
      if (!(await checkEditAccessBulk(req, table, req.body))) {
        res.status(403).json({ error: "You do not have edit permission for one or more items in the batch" });
        return;
      }
      const normalizedPayload = normalizeBulkPayload(table, req.body);
      db.transaction((tx) => {
        tx.insert(table).values(normalizedPayload).run();
        if (tableParam === 'transactions') {
          const affectedAccounts = new Set<string>();
          for (const row of normalizedPayload) {
            if (row.accountId) affectedAccounts.add(row.accountId);
          }
          for (const accId of affectedAccounts) {
            recalculateAccountHoldingsSync(accId, tx);
          }
        }
      }, { behavior: "immediate" });

      // Audit Log
      await logAudit(req, "bulk_insert", tableParam, "bulk", null, req.body);
    }
    res.json({ success: true });
    return;
  } catch (err: any) {
    logger.error(err, `POST /db/${req.params.table}/bulk failed`);
    res.status(500).json({ error: "Internal Server Error" });
    return;
  }
});

// PUT /api/db/:table/bulk (Bulk Put / Upsert)
router.put("/:table/bulk", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam, 'write')) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    const table = getTable(tableParam);
    if (Array.isArray(req.body) && req.body.length > 0) {
      // Security fix: Validate edit permissions for EVERY item in the bulk request
      if (!(await checkEditAccessBulk(req, table, req.body))) {
        res.status(403).json({ error: "You do not have edit permission for one or more items in the batch" });
        return;
      }
      const ids = req.body.map(item => item.id).filter(Boolean);
      let oldItems: any[] = [];
      const normalizedPayload = normalizeBulkPayload(table, req.body);

      // Execute inside a synchronous atomic database transaction to prevent data loss and race conditions
      db.transaction((tx) => {
        if (ids.length > 0 && table.id) {
          oldItems = tx.select().from(table).where(inArray(table.id, ids)).all();
          tx.delete(table).where(inArray(table.id, ids)).run();
        }
        tx.insert(table).values(normalizedPayload).run();
        if (tableParam === 'transactions') {
          const affectedAccounts = new Set<string>();
          for (const row of oldItems) {
            if (row.accountId) affectedAccounts.add(row.accountId);
          }
          for (const row of normalizedPayload) {
            if (row.accountId) affectedAccounts.add(row.accountId);
          }
          for (const accId of affectedAccounts) {
            recalculateAccountHoldingsSync(accId, tx);
          }
        }
      }, { behavior: "immediate" });

      // Audit Log
      await logAudit(req, "bulk_update", tableParam, "bulk", oldItems, req.body);
    }
    res.json({ success: true });
    return;
  } catch (err: any) {
    logger.error(err, `PUT /db/${req.params.table}/bulk failed`);
    res.status(500).json({ error: "Internal Server Error" });
    return;
  }
});

// PATCH /api/db/:table/:id
router.patch("/:table/:id", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam, 'write')) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    const table = getTable(tableParam);
    if (!(await checkEditAccess(req, table, { ...req.body, id: req.params.id as string }))) {
      res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
      return;
    }

    let oldRecord: any = null;
    const serializedBody = serializeStringColumns(table, req.body);

    db.transaction((tx) => {
      if (table.id) {
        oldRecord = tx.select().from(table).where(eq(table.id, req.params.id)).get() || null;
      }
      if (tableParam === "appSettings") {
        serializedBody.allowedDomains = computeAllowedDomains({
          ...oldRecord,
          ...serializedBody,
        });
      }
      tx.update(table).set(serializedBody).where(eq(table.id, req.params.id)).run();

      if (tableParam === "transactions") {
        const affectedAccounts = new Set<string>();
        if (oldRecord?.accountId) affectedAccounts.add(oldRecord.accountId);
        if (serializedBody.accountId) affectedAccounts.add(serializedBody.accountId);
        for (const accId of affectedAccounts) {
          recalculateAccountHoldingsSync(accId, tx);
        }
      }
    }, { behavior: "immediate" });

    // Audit Log
    await logAudit(req, "update", tableParam, req.params.id as string, oldRecord, req.body);

    res.json({ success: true });
    return;
  } catch (err: any) {
    logger.error(err, `PATCH /db/${req.params.table}/${req.params.id} failed`);
    res.status(500).json({ error: "Internal Server Error" });
    return;
  }
});

function cascadeDeleteAccountsInTx(tx: any, accountIds: string[]) {
  if (accountIds.length === 0) return;
  const accountTxIds = tx
    .select({ id: schema.ledgerTransactions.id })
    .from(schema.ledgerTransactions)
    .where(inArray(schema.ledgerTransactions.accountId, accountIds))
    .all()
    .map((t: { id: string }) => t.id);
  if (accountTxIds.length > 0) {
    tx.delete(schema.ledgerSplits).where(inArray(schema.ledgerSplits.transactionId, accountTxIds)).run();
  }
  tx.delete(schema.ledgerSplits).where(inArray(schema.ledgerSplits.accountId, accountIds)).run();
  tx.delete(schema.ledgerTransactions).where(inArray(schema.ledgerTransactions.accountId, accountIds)).run();
  tx.delete(schema.ledgerRecurringTransactions).where(inArray(schema.ledgerRecurringTransactions.accountId, accountIds)).run();
  tx.delete(schema.transactions).where(inArray(schema.transactions.accountId, accountIds)).run();
  tx.delete(schema.holdings).where(inArray(schema.holdings.accountId, accountIds)).run();
  tx.delete(schema.contributionRecords).where(inArray(schema.contributionRecords.accountId, accountIds)).run();
  tx.delete(schema.accountPermissions).where(inArray(schema.accountPermissions.accountId, accountIds)).run();
}

function cascadeDeletePortfoliosInTx(tx: any, portfolioIds: string[]) {
  if (portfolioIds.length === 0) return;
  const portfolioAccountIds = tx
    .select({ id: schema.accounts.id })
    .from(schema.accounts)
    .where(inArray(schema.accounts.portfolioId, portfolioIds))
    .all()
    .map((a: { id: string }) => a.id);
  if (portfolioAccountIds.length > 0) {
    cascadeDeleteAccountsInTx(tx, portfolioAccountIds);
    tx.delete(schema.accounts).where(inArray(schema.accounts.id, portfolioAccountIds)).run();
  }
  tx.delete(schema.portfolioPermissions).where(inArray(schema.portfolioPermissions.portfolioId, portfolioIds)).run();
  tx.delete(schema.distributionImports).where(inArray(schema.distributionImports.portfolioId, portfolioIds)).run();
}

// DELETE /api/db/:table/:id
router.delete("/:table/:id", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam, 'write')) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    const table = getTable(tableParam);
    const recordId = req.params.id as string;
    if (!(await checkEditAccess(req, table, { id: recordId }))) {
      res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
      return;
    }

    const isAdmin = req.user?.role === 'admin';
    const editableAccounts = isAdmin
      ? null
      : new Set(await getAllowedAccountIds(req.user!.id, true));

    let oldRecord: any = null;
    db.transaction((tx) => {
      if (table.id) {
        oldRecord = tx.select().from(table).where(eq(table.id, recordId)).get() || null;
      }

      if (tableParam === 'portfolios' && !isAdmin && editableAccounts) {
        const childAccounts = tx
          .select({ id: schema.accounts.id })
          .from(schema.accounts)
          .where(eq(schema.accounts.portfolioId, recordId))
          .all();
        if (childAccounts.some((a: { id: string }) => !editableAccounts.has(a.id))) {
          throw new Error("FORBIDDEN_CASCADE");
        }
      }

      if (tableParam === 'ledgerTransactions') {
        tx.delete(schema.ledgerSplits).where(eq(schema.ledgerSplits.transactionId, recordId)).run();
      } else if (tableParam === 'accounts') {
        cascadeDeleteAccountsInTx(tx, [recordId]);
      } else if (tableParam === 'portfolios') {
        cascadeDeletePortfoliosInTx(tx, [recordId]);
      }

      const affectedTxAccounts = new Set<string>();
      if (tableParam === 'transactions' && oldRecord) {
        if (oldRecord.accountId) affectedTxAccounts.add(oldRecord.accountId);
        if (oldRecord.transferTransactionId) {
          const paired = tx
            .select()
            .from(schema.transactions)
            .where(eq(schema.transactions.transferTransactionId, oldRecord.transferTransactionId))
            .all()
            .filter((p: any) => p.id !== recordId);
          for (const leg of paired) {
            if (!isAdmin && editableAccounts && !editableAccounts.has(leg.accountId)) {
              throw new Error("FORBIDDEN_CASCADE");
            }
            tx.delete(schema.transactions).where(eq(schema.transactions.id, leg.id)).run();
            if (leg.accountId) affectedTxAccounts.add(leg.accountId);
          }
        }
      }

      tx.delete(table).where(eq(table.id, recordId)).run();

      for (const accId of affectedTxAccounts) {
        recalculateAccountHoldingsSync(accId, tx);
      }
    }, { behavior: "immediate" });

    // Audit Log
    await logAudit(req, "delete", tableParam, recordId, oldRecord, null);

    res.json({ success: true });
    return;
  } catch (err: any) {
    if (err?.message === "FORBIDDEN_CASCADE") {
      res.status(403).json({ error: "You do not have edit permission for one or more related accounts" });
      return;
    }
    logger.error(err, `DELETE /db/${req.params.table}/${req.params.id} failed`);
    res.status(500).json({ error: "Internal Server Error" });
    return;
  }
});

// DELETE /api/db/:table (Delete with filters or clear all)
router.delete("/:table", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam, 'write')) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    const table = getTable(tableParam);

    // Security fix: Non-admins cannot perform unfiltered bulk deletes on global tables
    if (
      req.user?.role !== 'admin' &&
      !table.accountId &&
      !table.portfolioId &&
      tableParam !== 'portfolios' &&
      !req.query.id &&
      !req.query.id_in
    ) {
      res.status(403).json({ error: "Bulk delete on global tables is not allowed for non-admin users" });
      return;
    }

    // Require scoped filter for non-admins
    if (req.user?.role !== 'admin' && 
        !req.query.id &&
        !req.query.id_in &&
        !req.query.accountId && 
        !req.query.portfolioId && 
        !req.query.accountId_in && 
        !req.query.portfolioId_in &&
        !(tableParam === 'ledgerSplits' && (req.query.transactionId || req.query.transactionId_in))
    ) {
      res.status(403).json({ error: "You do not have permission to modify this table globally" });
      return;
    }

    // Check access if id or id_in is passed
    if (req.query.id) {
      const targetId = req.query.id as string;
      if (!(await checkEditAccess(req, table, { id: targetId }))) {
        res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
        return;
      }
    }
    if (req.query.id_in) {
      const ids = (req.query.id_in as string).split(',').filter(Boolean);
      if (ids.length === 0 || !(await checkEditAccessBulk(req, table, ids.map(id => ({ id }))))) {
        res.status(403).json({ error: "You do not have edit permission for one or more items in the batch" });
        return;
      }
    }
    
    // Check access if transactionId_in is passed for ledgerSplits
    if (tableParam === 'ledgerSplits' && req.query.transactionId_in) {
      const txIds = (req.query.transactionId_in as string).split(',').filter(Boolean);
      if (txIds.length === 0) {
        res.status(400).json({ error: "Invalid transactionId_in filter" });
        return;
      }
      const itemsToCheck = txIds.map(transactionId => ({ transactionId }));
      if (!(await checkEditAccessBulk(req, table, itemsToCheck))) {
        res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
        return;
      }
    }
    
    // Check access if transactionId is passed for ledgerSplits
    if (tableParam === 'ledgerSplits' && req.query.transactionId) {
      const txId = req.query.transactionId as string;
      if (!(await checkEditAccess(req, table, { transactionId: txId }))) {
        res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
        return;
      }
    }
    
    // Check access if accountId is passed
    if (req.query.accountId) {
      if (!(await checkEditAccess(req, table, { accountId: req.query.accountId as string }))) {
        res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
        return;
      }
    }
    // Check access if portfolioId is passed
    if (req.query.portfolioId) {
      if (!(await checkEditAccess(req, table, { portfolioId: req.query.portfolioId as string }))) {
        res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
        return;
      }
    }
    // Check access if accountId_in is passed
    if (req.query.accountId_in) {
      const accountIds = (req.query.accountId_in as string).split(',').filter(Boolean);
      if (accountIds.length === 0 || !(await checkEditAccessBulk(req, table, accountIds.map(accountId => ({ accountId }))))) {
        res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
        return;
      }
    }
    // Check access if portfolioId_in is passed
    if (req.query.portfolioId_in) {
      const portfolioIds = (req.query.portfolioId_in as string).split(',').filter(Boolean);
      if (portfolioIds.length === 0 || !(await checkEditAccessBulk(req, table, portfolioIds.map(portfolioId => ({ portfolioId }))))) {
        res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
        return;
      }
    }

    const filters: any[] = [];
    for (const [key, value] of Object.entries(req.query)) {
      if (key.endsWith('_in')) {
        const fieldName = key.replace('_in', '');
        if (table[fieldName]) {
          filters.push(inArray(table[fieldName], (value as string).split(',').filter(Boolean)));
        }
      } else {
        if (table[key]) {
          let val: any = value;
          if (val === 'true') val = true;
          if (val === 'false') val = false;
          filters.push(eq(table[key], val));
        }
      }
    }

    if (req.user?.role !== 'admin' && filters.length === 0) {
      res.status(403).json({ error: "At least one valid filter is required for non-admin delete" });
      return;
    }

    const isAdmin = req.user?.role === 'admin';
    const [editableAccountList, editablePortfolioList] = isAdmin
      ? [[], []]
      : await Promise.all([
          getAllowedAccountIds(req.user!.id, true),
          getAllowedPortfolioIds(req.user!.id, true),
        ]);
    const editableAccounts = new Set(editableAccountList);
    const editablePortfolios = new Set(editablePortfolioList);

    // Capture, authorize every matched row, and delete atomically inside a synchronous transaction
    let oldRecords: any[] = [];
    db.transaction((tx) => {
      let query = tx.select().from(table);
      if (filters.length > 0) {
        // @ts-ignore
        query = query.where(filters.length === 1 ? filters[0] : and(...filters));
      }
      oldRecords = query.all();

      if (!isAdmin && oldRecords.length > 0) {
        if (tableParam === 'accounts') {
          if (oldRecords.some((r: any) => !editableAccounts.has(r.id))) {
            throw new Error("FORBIDDEN_RECORD");
          }
        } else if (tableParam === 'portfolios') {
          const pIds = oldRecords.map((r: any) => r.id).filter(Boolean);
          if (pIds.some((pid: string) => !editablePortfolios.has(pid))) {
            throw new Error("FORBIDDEN_RECORD");
          }
          if (pIds.length > 0) {
            const childAccounts = tx
              .select({ id: schema.accounts.id })
              .from(schema.accounts)
              .where(inArray(schema.accounts.portfolioId, pIds))
              .all();
            if (childAccounts.some((a: { id: string }) => !editableAccounts.has(a.id))) {
              throw new Error("FORBIDDEN_RECORD");
            }
          }
        } else if (tableParam === 'ledgerSplits') {
          const parentTxIds = Array.from(
            new Set(oldRecords.map((r: any) => r.transactionId).filter(Boolean) as string[])
          );
          const parentMap = new Map<string, string>();
          if (parentTxIds.length > 0) {
            const parents = tx
              .select({ id: schema.ledgerTransactions.id, accountId: schema.ledgerTransactions.accountId })
              .from(schema.ledgerTransactions)
              .where(inArray(schema.ledgerTransactions.id, parentTxIds))
              .all();
            for (const p of parents) parentMap.set(p.id, p.accountId);
          }
          for (const r of oldRecords) {
            if (r.accountId && !editableAccounts.has(r.accountId)) {
              throw new Error("FORBIDDEN_RECORD");
            }
            const parentAcct = r.transactionId ? parentMap.get(r.transactionId) : undefined;
            if (!parentAcct || !editableAccounts.has(parentAcct)) {
              throw new Error("FORBIDDEN_RECORD");
            }
          }
        } else if (table.accountId) {
          if (oldRecords.some((r: any) => !r.accountId || !editableAccounts.has(r.accountId))) {
            throw new Error("FORBIDDEN_RECORD");
          }
        } else if (table.portfolioId) {
          if (oldRecords.some((r: any) => !r.portfolioId || !editablePortfolios.has(r.portfolioId))) {
            throw new Error("FORBIDDEN_RECORD");
          }
        }
      }

      const deletedIds = oldRecords.map((r: any) => r.id).filter(Boolean) as string[];
      const deletedIdSet = new Set(deletedIds);
      const affectedTxAccounts = new Set<string>();

      if (deletedIds.length > 0) {
        if (tableParam === 'ledgerTransactions') {
          tx.delete(schema.ledgerSplits).where(inArray(schema.ledgerSplits.transactionId, deletedIds)).run();
        } else if (tableParam === 'accounts') {
          cascadeDeleteAccountsInTx(tx, deletedIds);
        } else if (tableParam === 'portfolios') {
          cascadeDeletePortfoliosInTx(tx, deletedIds);
        } else if (tableParam === 'transactions') {
          const linkIds = Array.from(
            new Set(oldRecords.map((r: any) => r.transferTransactionId).filter(Boolean) as string[])
          );
          for (const r of oldRecords) {
            if (r.accountId) affectedTxAccounts.add(r.accountId);
          }
          if (linkIds.length > 0) {
            const paired = tx
              .select()
              .from(schema.transactions)
              .where(inArray(schema.transactions.transferTransactionId, linkIds))
              .all()
              .filter((p: any) => !deletedIdSet.has(p.id));
            for (const leg of paired) {
              if (!isAdmin && !editableAccounts.has(leg.accountId)) {
                throw new Error("FORBIDDEN_RECORD");
              }
              tx.delete(schema.transactions).where(eq(schema.transactions.id, leg.id)).run();
              if (leg.accountId) affectedTxAccounts.add(leg.accountId);
            }
          }
        }
      }

      if (filters.length > 0) {
        // @ts-ignore
        tx.delete(table).where(filters.length === 1 ? filters[0] : and(...filters)).run();
      } else {
        tx.delete(table).run();
      }

      for (const accId of affectedTxAccounts) {
        recalculateAccountHoldingsSync(accId, tx);
      }
    }, { behavior: "immediate" });
    
    // Audit Log
    await logAudit(req, "bulk_delete", tableParam, "bulk", oldRecords, null);
    
    res.json({ success: true });
    return;
  } catch (err: any) {
    if (err?.message === "FORBIDDEN_RECORD") {
      res.status(403).json({ error: "You do not have edit permission for one or more matched records" });
      return;
    }
    logger.error(err, `DELETE /db/${req.params.table} failed`);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

export default router;
