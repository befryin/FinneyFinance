import { Router } from "express";
import * as schema from "@workspace/db";
import { db } from "@workspace/db";
import { eq, inArray, and, or, getTableColumns, desc, asc, isNull } from "drizzle-orm";
import { requireAuth, AuthRequest } from "../middlewares/auth";
import crypto from "crypto";
import { computeAllowedDomains } from "../lib/domains";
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

// Check if user has explicit restrictions configured in the system
async function hasAnyExplicitPermissions(userId: string): Promise<boolean> {
  const [acctPerms, portPerms] = await Promise.all([
    db.select({ id: schema.accountPermissions.id }).from(schema.accountPermissions).where(eq(schema.accountPermissions.userId, userId)).limit(1),
    db.select({ id: schema.portfolioPermissions.id }).from(schema.portfolioPermissions).where(eq(schema.portfolioPermissions.userId, userId)).limit(1),
  ]);
  return acctPerms.length > 0 || portPerms.length > 0;
}

// Helper to get allowed accounts for current user
async function getAllowedAccountIds(userId: string): Promise<string[]> {
  const hasPerms = await hasAnyExplicitPermissions(userId);
  if (!hasPerms) {
    // Unrestricted household default: user has access to all accounts
    const allAccounts = await db.select({ id: schema.accounts.id }).from(schema.accounts);
    return allAccounts.map(a => a.id);
  }

  const acctPerms = await db.select().from(schema.accountPermissions).where(eq(schema.accountPermissions.userId, userId));
  const directAccountIds = acctPerms.map(p => p.accountId);

  const portPerms = await db.select().from(schema.portfolioPermissions).where(eq(schema.portfolioPermissions.userId, userId));
  const portIds = portPerms.map(p => p.portfolioId);

  let portfolioAccountIds: string[] = [];
  if (portIds.length > 0) {
    const acctsInPortfolios = await db.select({ id: schema.accounts.id }).from(schema.accounts).where(inArray(schema.accounts.portfolioId, portIds));
    portfolioAccountIds = acctsInPortfolios.map(a => a.id);
  }

  return Array.from(new Set([...directAccountIds, ...portfolioAccountIds]));
}

// Helper to get allowed portfolios for current user
async function getAllowedPortfolioIds(userId: string): Promise<string[]> {
  const hasPerms = await hasAnyExplicitPermissions(userId);
  if (!hasPerms) {
    // Unrestricted household default: user has access to all portfolios
    const allPortfolios = await db.select({ id: schema.portfolios.id }).from(schema.portfolios);
    return allPortfolios.map(p => p.id);
  }

  const portPerms = await db.select().from(schema.portfolioPermissions).where(eq(schema.portfolioPermissions.userId, userId));
  const directPortfolioIds = portPerms.map(p => p.portfolioId);

  const acctPerms = await db.select().from(schema.accountPermissions).where(eq(schema.accountPermissions.userId, userId));
  const directAccountIds = acctPerms.map(p => p.accountId);
  let acctPortfolioIds: string[] = [];
  if (directAccountIds.length > 0) {
    const accts = await db.select({ portfolioId: schema.accounts.portfolioId }).from(schema.accounts).where(inArray(schema.accounts.id, directAccountIds));
    acctPortfolioIds = accts.map(a => a.portfolioId).filter(Boolean);
  }

  return Array.from(new Set([...directPortfolioIds, ...acctPortfolioIds]));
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
    let query = db.select().from(table);
    
    const filters: any[] = [];
    
    // Non-admin querying permissions table: only return their own permissions
    if (req.user?.role !== 'admin' && tableParam === 'accountPermissions') {
      filters.push(eq(table.userId, req.user!.id));
    } else if (req.user?.role !== 'admin' && tableParam === 'portfolioPermissions') {
      filters.push(eq(table.userId, req.user!.id));
    }

    // Auto-apply RLS for tables with accountId (excluding permission table)
    if (req.user?.role !== 'admin' && table.accountId && tableParam !== 'accountPermissions') {
      const hasExplicit = await hasAnyExplicitPermissions(req.user!.id);
      if (hasExplicit) {
        const allowedIds = await getAllowedAccountIds(req.user!.id);
        if (allowedIds.length === 0) {
          res.json([]); // No access
          return;
        }
        // In ledgerSplits, split rows without an explicit accountId inherit from the parent transaction
        if (tableParam === 'ledgerSplits') {
          filters.push(or(inArray(table.accountId, allowedIds), isNull(table.accountId)));
        } else {
          filters.push(inArray(table.accountId, allowedIds));
        }
      }
    }
    
    // Auto-apply RLS for accounts table
    if (req.user?.role !== 'admin' && tableParam === 'accounts') {
      const hasExplicit = await hasAnyExplicitPermissions(req.user!.id);
      if (hasExplicit) {
        const allowedPortIds = await getAllowedPortfolioIds(req.user!.id);
        const allowedAcctIds = await getAllowedAccountIds(req.user!.id);
        
        const portfolioFilter = allowedPortIds.length > 0 ? inArray(table.portfolioId, allowedPortIds) : null;
        const accountFilter = allowedAcctIds.length > 0 ? inArray(table.id, allowedAcctIds) : null;
        
        if (portfolioFilter && accountFilter) {
          filters.push(or(portfolioFilter, accountFilter));
        } else if (portfolioFilter) {
          filters.push(portfolioFilter);
        } else if (accountFilter) {
          filters.push(accountFilter);
        } else {
          res.json([]);
          return;
        }
      }
    }
    
    // Auto-apply RLS for tables with portfolioId (excluding accounts and permissions) or portfolios table itself
    if (req.user?.role !== 'admin' && table.portfolioId && tableParam !== 'accounts' && tableParam !== 'portfolioPermissions') {
      const hasExplicit = await hasAnyExplicitPermissions(req.user!.id);
      if (hasExplicit) {
        const allowedIds = await getAllowedPortfolioIds(req.user!.id);
        if (allowedIds.length === 0) {
          res.json([]);
          return;
        }
        filters.push(inArray(table.portfolioId, allowedIds));
      }
    } else if (req.user?.role !== 'admin' && req.params.table === 'portfolios') {
      const hasExplicit = await hasAnyExplicitPermissions(req.user!.id);
      if (hasExplicit) {
        const allowedIds = await getAllowedPortfolioIds(req.user!.id);
        if (allowedIds.length === 0) {
          res.json([]);
          return;
        }
        filters.push(inArray(table.id, allowedIds));
      }
    }

    for (const [key, value] of Object.entries(req.query)) {
      if (key === 'sort' || key === 'limit') continue;
      
      if (key.endsWith('_in')) {
        const fieldName = key.replace('_in', '');
        if (table[fieldName]) {
          filters.push(inArray(table[fieldName], (value as string).split(',')));
        }
      } else {
        if (table[key]) {
          // If the field is boolean in drizzle, parse it
          let val: any = value;
          if (val === 'true') val = true;
          if (val === 'false') val = false;
          filters.push(eq(table[key], val));
        }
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

// Helper to check edit access
async function checkEditAccess(
  req: AuthRequest, 
  table: any, 
  bodyOrId: { id?: string; accountId?: string; portfolioId?: string }
): Promise<boolean> {
  if (req.user?.role === 'admin') return true;

  const tableName = req.params?.table as string;
  // Block non-admins from modifying global config / auth tables
  if (['accountPermissions', 'portfolioPermissions', 'users', 'appSettings', 'auditTrail'].includes(tableName)) {
    return false;
  }
  
  if (!table.accountId && !table.portfolioId && tableName !== 'portfolios') return true; // Global tables allow edit by anyone for now

  // If user has no explicit restrictions configured, default to household edit access
  const hasExplicit = await hasAnyExplicitPermissions(req.user!.id);
  if (!hasExplicit) return true;
  
  // Check account access
  let accountIdToCheck = bodyOrId.accountId;
  // Check portfolio access
  let portfolioIdToCheck = bodyOrId.portfolioId;
  
  if (tableName === 'accounts' && bodyOrId.id) {
    accountIdToCheck = bodyOrId.id;
  }
  
  if (!accountIdToCheck && !portfolioIdToCheck && bodyOrId.id) {
    // We are deleting or patching, need to find the record first
    const rows = await db.select().from(table).where(eq(table.id, bodyOrId.id));
    const record = rows[0] || null;
    if (record) {
      accountIdToCheck = record.accountId;
      portfolioIdToCheck = record.portfolioId;
      if (tableName === 'portfolios') portfolioIdToCheck = record.id;
      if (tableName === 'accounts') accountIdToCheck = record.id;
    }
  } else if (tableName === 'portfolios' && bodyOrId.id) {
     portfolioIdToCheck = bodyOrId.id;
  }
  
  if (accountIdToCheck) {
    const perms = await db.select().from(schema.accountPermissions).where(
      and(
        eq(schema.accountPermissions.userId, req.user!.id),
        eq(schema.accountPermissions.accountId, accountIdToCheck)
      )
    );
    if (perms.length > 0) {
      if (perms[0].permissionLevel === 'edit') return true;
    } else {
      // Inherit from parent portfolio if configured
      const accts = await db.select().from(schema.accounts).where(eq(schema.accounts.id, accountIdToCheck));
      if (accts.length > 0 && accts[0].portfolioId) {
        const portPerms = await db.select().from(schema.portfolioPermissions).where(
          and(
            eq(schema.portfolioPermissions.userId, req.user!.id),
            eq(schema.portfolioPermissions.portfolioId, accts[0].portfolioId)
          )
        );
        if (portPerms.length > 0 && portPerms[0].permissionLevel === 'edit') return true;
      }
    }
    return false;
  }
  
  if (portfolioIdToCheck) {
    const perms = await db.select().from(schema.portfolioPermissions).where(
      and(
        eq(schema.portfolioPermissions.userId, req.user!.id),
        eq(schema.portfolioPermissions.portfolioId, portfolioIdToCheck)
      )
    );
    if (perms.length === 0 || perms[0].permissionLevel !== 'edit') return false;
  }
  
  return true;
}

async function checkEditAccessBulk(
  req: AuthRequest,
  table: any,
  items: { id?: string; accountId?: string; portfolioId?: string }[]
): Promise<boolean> {
  if (req.user?.role === 'admin') return true;

  const tableName = req.params?.table as string;
  // Block non-admins from modifying global config / auth tables
  if (['accountPermissions', 'portfolioPermissions', 'users', 'appSettings', 'auditTrail'].includes(tableName)) {
    return false;
  }
  
  if (!table.accountId && !table.portfolioId && tableName !== 'portfolios') return true; // Global tables allow edit by anyone for now

  // If user has no explicit restrictions configured, default to household edit access
  const hasExplicit = await hasAnyExplicitPermissions(req.user!.id);
  if (!hasExplicit) return true;

  // Fetch records for any items that only have an ID but lack explicit accountId/portfolioId
  const idsToFetch = items.filter(item => !item.accountId && !item.portfolioId && item.id).map(item => item.id as string);
  const fetchedRecordsMap = new Map<string, any>();
  if (idsToFetch.length > 0) {
    const records = await db.select().from(table).where(inArray(table.id, idsToFetch));
    for (const record of records) {
      fetchedRecordsMap.set(record.id, record);
    }
  }

  const accountIdsToCheck = new Set<string>();
  const portfolioIdsToCheck = new Set<string>();

  for (const item of items) {
    let accountId = item.accountId;
    let portfolioId = item.portfolioId;

    if (tableName === 'accounts' && item.id) {
      accountId = item.id;
    }
    if (tableName === 'portfolios' && item.id) {
      portfolioId = item.id;
    }

    if (!accountId && !portfolioId && item.id) {
      const record = fetchedRecordsMap.get(item.id);
      if (record) {
        accountId = record.accountId;
        portfolioId = record.portfolioId;
        if (tableName === 'portfolios') portfolioId = record.id;
        if (tableName === 'accounts') accountId = record.id;
      }
    }

    if (accountId) accountIdsToCheck.add(accountId);
    if (portfolioId) portfolioIdsToCheck.add(portfolioId);
  }

  if (accountIdsToCheck.size > 0) {
    const accountIds = Array.from(accountIdsToCheck);
    const perms = await db.select().from(schema.accountPermissions).where(
      and(
        eq(schema.accountPermissions.userId, req.user!.id),
        inArray(schema.accountPermissions.accountId, accountIds)
      )
    );
    const allowedAccounts = new Set(
      perms.filter(p => p.permissionLevel === 'edit').map(p => p.accountId)
    );
    for (const accId of accountIds) {
      if (!allowedAccounts.has(accId)) {
        // Check portfolio inheritance
        const accts = await db.select().from(schema.accounts).where(eq(schema.accounts.id, accId));
        if (accts.length > 0 && accts[0].portfolioId) {
          const portPerms = await db.select().from(schema.portfolioPermissions).where(
            and(
              eq(schema.portfolioPermissions.userId, req.user!.id),
              eq(schema.portfolioPermissions.portfolioId, accts[0].portfolioId)
            )
          );
          if (portPerms.length > 0 && portPerms[0].permissionLevel === 'edit') continue;
        }
        return false;
      }
    }
  }

  if (portfolioIdsToCheck.size > 0) {
    const portfolioIds = Array.from(portfolioIdsToCheck);
    const perms = await db.select().from(schema.portfolioPermissions).where(
      and(
        eq(schema.portfolioPermissions.userId, req.user!.id),
        inArray(schema.portfolioPermissions.portfolioId, portfolioIds)
      )
    );
    const allowedPortfolios = new Set(
      perms.filter(p => p.permissionLevel === 'edit').map(p => p.portfolioId)
    );
    for (const portId of portfolioIds) {
      if (!allowedPortfolios.has(portId)) return false;
    }
  }

  return true;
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
    await db.insert(table).values(serializedBody);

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
      await db.insert(table).values(normalizedPayload);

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

      // Execute inside an atomic database transaction to prevent data loss and read race conditions
      await db.transaction(async (tx) => {
        if (ids.length > 0 && table.id) {
          oldItems = await tx.select().from(table).where(inArray(table.id, ids));
          await tx.delete(table).where(inArray(table.id, ids));
        }
        await tx.insert(table).values(normalizedPayload);
      });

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
    if (!(await checkEditAccess(req, table, { id: req.params.id as string }))) {
      res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
      return;
    }

    // Fetch old record
    let oldRecord = null;
    if (table.id) {
      const rows = await db.select().from(table).where(eq(table.id, req.params.id));
      oldRecord = rows[0] || null;
    }

    const serializedBody = serializeStringColumns(table, req.body);
    if (tableParam === "appSettings") {
      serializedBody.allowedDomains = computeAllowedDomains({
        ...oldRecord,
        ...serializedBody
      });
    }
    await db.update(table).set(serializedBody).where(eq(table.id, req.params.id));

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

// DELETE /api/db/:table/:id
router.delete("/:table/:id", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam, 'write')) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    const table = getTable(tableParam);
    if (!(await checkEditAccess(req, table, { id: req.params.id as string }))) {
      res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
      return;
    }

    // Fetch old record
    let oldRecord = null;
    if (table.id) {
      const rows = await db.select().from(table).where(eq(table.id, req.params.id));
      oldRecord = rows[0] || null;
    }

    await db.delete(table).where(eq(table.id, req.params.id));

    // Audit Log
    await logAudit(req, "delete", tableParam, req.params.id as string, oldRecord, null);

    res.json({ success: true });
    return;
  } catch (err: any) {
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

    // Security fix: Non-admins cannot perform bulk deletes on global tables
    if (req.user?.role !== 'admin' && !table.accountId && !table.portfolioId && tableParam !== 'portfolios') {
      res.status(403).json({ error: "Bulk delete on global tables is not allowed for non-admin users" });
      return;
    }

    // Rough check: if they try to clear the table, require admin unless they filter by accountId
    if (req.user?.role !== 'admin' && 
        !req.query.accountId && 
        !req.query.portfolioId && 
        !req.query.accountId_in && 
        !req.query.portfolioId_in &&
        !(tableParam === 'ledgerSplits' && (req.query.transactionId || req.query.transactionId_in))
    ) {
      res.status(403).json({ error: "You do not have permission to modify this table globally" });
      return;
    }
    
    // Check access if transactionId_in is passed for ledgerSplits
    if (tableParam === 'ledgerSplits' && req.query.transactionId_in) {
      const txIds = (req.query.transactionId_in as string).split(',');
      if (txIds.length > 0) {
        const txs = await db.select({ accountId: schema.ledgerTransactions.accountId })
          .from(schema.ledgerTransactions)
          .where(inArray(schema.ledgerTransactions.id, txIds));
        
        const accountIds = Array.from(new Set(txs.map(t => t.accountId)));
        const itemsToCheck = accountIds.map(accountId => ({ accountId }));
        if (!(await checkEditAccessBulk(req, table, itemsToCheck))) {
          res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
          return;
        }
      }
    }
    
    // Check access if transactionId is passed for ledgerSplits
    if (tableParam === 'ledgerSplits' && req.query.transactionId) {
      const txId = req.query.transactionId as string;
      const txs = await db.select({ accountId: schema.ledgerTransactions.accountId })
        .from(schema.ledgerTransactions)
        .where(eq(schema.ledgerTransactions.id, txId));
      if (txs.length > 0) {
        const accountId = txs[0].accountId;
        if (!(await checkEditAccess(req, table, { accountId }))) {
          res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
          return;
        }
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
        const accountIds = (req.query.accountId_in as string).split(',');
        const itemsToCheck = accountIds.map(accountId => ({ accountId }));
        if (!(await checkEditAccessBulk(req, table, itemsToCheck))) {
          res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
          return;
        }
    }
    // Check access if portfolioId_in is passed
    if (req.query.portfolioId_in) {
        const portfolioIds = (req.query.portfolioId_in as string).split(',');
        const itemsToCheck = portfolioIds.map(portfolioId => ({ portfolioId }));
        if (!(await checkEditAccessBulk(req, table, itemsToCheck))) {
          res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
          return;
        }
    }

    const filters: any[] = [];
    for (const [key, value] of Object.entries(req.query)) {
      if (key.endsWith('_in')) {
        const fieldName = key.replace('_in', '');
        if (table[fieldName]) {
          filters.push(inArray(table[fieldName], (value as string).split(',')));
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

    // Capture and delete atomically
    let oldRecords: any[] = [];
    await db.transaction(async (tx) => {
      let query = tx.select().from(table);
      if (filters.length > 0) {
        // @ts-ignore
        query = query.where(filters.length === 1 ? filters[0] : and(...filters));
      }
      oldRecords = await query;

      if (filters.length > 0) {
        // @ts-ignore
        await tx.delete(table).where(filters.length === 1 ? filters[0] : and(...filters));
      } else {
        await tx.delete(table);
      }
    });
    
    // Audit Log
    await logAudit(req, "bulk_delete", tableParam, "bulk", oldRecords, null);
    
    res.json({ success: true });
    return;
  } catch (err: any) {
    logger.error(err, `DELETE /db/${req.params.table} failed`);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

export default router;
