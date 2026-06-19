import { Router } from "express";
import * as schema from "@workspace/db";
import { db } from "@workspace/db";
import { eq, inArray, and, or, getTableColumns } from "drizzle-orm";
import { requireAuth, AuthRequest } from "../middlewares/auth";
import crypto from "crypto";
import { computeAllowedDomains } from "../lib/domains";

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

const ADMIN_ONLY_TABLES = ['users', 'accountPermissions', 'portfolioPermissions', 'auditTrail'];

function checkTableRestrictions(req: AuthRequest, tableName: string): boolean {
  if (req.user?.role !== 'admin' && ADMIN_ONLY_TABLES.includes(tableName)) {
    return false;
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

// Helper to get allowed accounts for current user
async function getAllowedAccountIds(userId: string): Promise<string[]> {
  const perms = await db.select().from(schema.accountPermissions).where(eq(schema.accountPermissions.userId, userId));
  return perms.map(p => p.accountId);
}

// Helper to get allowed portfolios for current user
async function getAllowedPortfolioIds(userId: string): Promise<string[]> {
  const perms = await db.select().from(schema.portfolioPermissions).where(eq(schema.portfolioPermissions.userId, userId));
  return perms.map(p => p.portfolioId);
}

// GET /api/db/:table
router.get("/:table", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam)) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    const table = getTable(tableParam);
    let query = db.select().from(table);
    
    const filters: any[] = [];
    
    // Auto-apply RLS for tables with accountId
    if (req.user?.role !== 'admin' && table.accountId) {
      const allowedIds = await getAllowedAccountIds(req.user!.id);
      if (allowedIds.length === 0) {
        res.json([]); // No access
        return;
      }
      filters.push(inArray(table.accountId, allowedIds));
    }
    
    // Auto-apply RLS for accounts table
    if (req.user?.role !== 'admin' && tableParam === 'accounts') {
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
    
    // Auto-apply RLS for tables with portfolioId (excluding accounts table) or the portfolios table itself
    if (req.user?.role !== 'admin' && table.portfolioId && tableParam !== 'accounts') {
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
    
    let results = await query;

    // Naive sorting / limiting in memory for simplicity
    if (req.query.sort) {
      let sortField = req.query.sort as string;
      const desc = sortField.startsWith('-');
      if (desc) sortField = sortField.substring(1);
      
      results.sort((a: any, b: any) => {
        if (a[sortField] < b[sortField]) return desc ? 1 : -1;
        if (a[sortField] > b[sortField]) return desc ? -1 : 1;
        return 0;
      });
    }

    if (req.query.limit) {
      results = results.slice(0, parseInt(req.query.limit as string));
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
    res.status(500).json({ error: err.message });
    return;
  }
});

// Helper to check edit access
async function checkEditAccess(req: any, table: any, bodyOrId: any) {
  if (req.user?.role === 'admin') return true;

  const tableName = req.params?.table;
  // Block non-admins from modifying global config / auth tables
  if (['accountPermissions', 'portfolioPermissions', 'users', 'appSettings'].includes(tableName)) {
    return false;
  }
  
  if (!table.accountId && !table.portfolioId && tableName !== 'portfolios') return true; // Global tables allow edit by anyone for now
  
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
    if (perms.length === 0 || perms[0].permissionLevel !== 'edit') return false;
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

// POST /api/db/:table (Single Add)
router.post("/:table", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam)) {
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
    res.status(500).json({ error: err.message });
    return;
  }
});

// POST /api/db/:table/bulk (Bulk Add)
router.post("/:table/bulk", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam)) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    const table = getTable(tableParam);
    if (Array.isArray(req.body) && req.body.length > 0) {
      // Security fix: Validate edit permissions for EVERY item in the bulk request
      for (const item of req.body) {
        if (!(await checkEditAccess(req, table, item))) {
          res.status(403).json({ error: "You do not have edit permission for one or more items in the batch" });
          return;
        }
      }
      const normalizedPayload = normalizeBulkPayload(table, req.body);
      await db.insert(table).values(normalizedPayload);

      // Audit Log
      await logAudit(req, "bulk_insert", tableParam, "bulk", null, req.body);
    }
    res.json({ success: true });
    return;
  } catch (err: any) {
    res.status(500).json({ error: err.message });
    return;
  }
});

// PUT /api/db/:table/bulk (Bulk Put / Upsert)
router.put("/:table/bulk", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam)) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    const table = getTable(tableParam);
    if (Array.isArray(req.body) && req.body.length > 0) {
      // Security fix: Validate edit permissions for EVERY item in the bulk request
      for (const item of req.body) {
        if (!(await checkEditAccess(req, table, item))) {
          res.status(403).json({ error: "You do not have edit permission for one or more items in the batch" });
          return;
        }
      }
      const ids = req.body.map(item => item.id).filter(Boolean);
      let oldItems: any[] = [];
      if (ids.length > 0 && table.id) {
        oldItems = await db.select().from(table).where(inArray(table.id, ids));
        await db.delete(table).where(inArray(table.id, ids));
      }
      const normalizedPayload = normalizeBulkPayload(table, req.body);
      await db.insert(table).values(normalizedPayload);

      // Audit Log
      await logAudit(req, "bulk_update", tableParam, "bulk", oldItems, req.body);
    }
    res.json({ success: true });
    return;
  } catch (err: any) {
    res.status(500).json({ error: err.message });
    return;
  }
});

// PATCH /api/db/:table/:id
router.patch("/:table/:id", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam)) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    const table = getTable(tableParam);
    if (!(await checkEditAccess(req, table, { id: req.params.id }))) {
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
    res.status(500).json({ error: err.message });
    return;
  }
});

// DELETE /api/db/:table/:id
router.delete("/:table/:id", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam)) {
      res.status(403).json({ error: "Access denied" });
      return;
    }
    const table = getTable(tableParam);
    if (!(await checkEditAccess(req, table, { id: req.params.id }))) {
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
    res.status(500).json({ error: err.message });
    return;
  }
});

// DELETE /api/db/:table (Delete with filters or clear all)
router.delete("/:table", async (req: AuthRequest, res) => {
  try {
    const tableParam = req.params.table as string;
    if (!checkTableRestrictions(req, tableParam)) {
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
        for (const accountId of accountIds) {
          if (!(await checkEditAccess(req, table, { accountId }))) {
            res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
            return;
          }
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
        if (!(await checkEditAccess(req, table, { accountId: req.query.accountId }))) {
          res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
          return;
        }
    }
    // Check access if portfolioId is passed
    if (req.query.portfolioId) {
        if (!(await checkEditAccess(req, table, { portfolioId: req.query.portfolioId }))) {
          res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
          return;
        }
    }
    // Check access if accountId_in is passed
    if (req.query.accountId_in) {
        const accountIds = (req.query.accountId_in as string).split(',');
        for (const accountId of accountIds) {
            if (!(await checkEditAccess(req, table, { accountId }))) {
              res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
              return;
            }
        }
    }
    // Check access if portfolioId_in is passed
    if (req.query.portfolioId_in) {
        const portfolioIds = (req.query.portfolioId_in as string).split(',');
        for (const portfolioId of portfolioIds) {
            if (!(await checkEditAccess(req, table, { portfolioId }))) {
              res.status(403).json({ error: "You do not have edit permission for this account or portfolio" });
              return;
            }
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

    // Capture old records
    let oldRecords: any[] = [];
    let query = db.select().from(table);
    if (filters.length > 0) {
      // @ts-ignore
      query = query.where(filters.length === 1 ? filters[0] : and(...filters));
    }
    oldRecords = await query;

    if (filters.length > 0) {
      // @ts-ignore
      await db.delete(table).where(filters.length === 1 ? filters[0] : and(...filters));
    } else {
      await db.delete(table);
    }
    
    // Audit Log
    await logAudit(req, "bulk_delete", tableParam, "bulk", oldRecords, null);
    
    res.json({ success: true });
    return;
  } catch (err: any) {
    res.status(500).json({ error: err.message });
    return;
  }
});

export default router;
