import { Router } from "express";
import * as schema from "@workspace/db";
import { db } from "@workspace/db";
import { eq, inArray, and } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";

const router = Router();
router.use(requireAuth);

function getTable(tableName: string) {
  const table = (schema as any)[tableName];
  if (!table) throw new Error(`Table ${tableName} not found`);
  return table;
}

// Helper to get allowed accounts for current user
async function getAllowedAccountIds(userId: string): Promise<string[]> {
  const perms = await db.select().from(schema.accountPermissions).where(eq(schema.accountPermissions.userId, userId));
  return perms.map(p => p.accountId);
}

// GET /api/db/:table
router.get("/:table", async (req, res) => {
  try {
    const table = getTable(req.params.table);
    let query = db.select().from(table);
    
    const filters: any[] = [];
    
    // Auto-apply RLS for tables with accountId
    if (req.user?.role !== 'admin' && table.accountId) {
      const allowedIds = await getAllowedAccountIds(req.user!.id);
      if (allowedIds.length === 0) {
        return res.json([]); // No access
      }
      filters.push(inArray(table.accountId, allowedIds));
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
          // SQLite drizzle might use 1/0 for booleans, let Drizzle handle it or cast
          filters.push(eq(table[key], val));
        }
      }
    }

    if (filters.length > 0) {
      // @ts-ignore
      query = query.where(filters.length === 1 ? filters[0] : and(...filters));
    }
    
    let results = await query;

    // Naive sorting / limiting in memory for simplicity (can be pushed to db later)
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

    res.json(results);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Helper to check edit access
async function checkEditAccess(req: any, table: any, bodyOrId: any) {
  if (req.user?.role === 'admin') return true;
  if (!table.accountId) return true; // Global tables allow edit by anyone for now, or maybe restrict to admin? Let's allow for now.
  
  // If it's a mutation and the table has accountId, ensure the user has edit access to that account.
  let accountIdToCheck = bodyOrId.accountId;
  if (!accountIdToCheck && bodyOrId.id) {
    // We are deleting or patching, need to find the record first to know its accountId
    const record = await db.select().from(table).where(eq(table.id, bodyOrId.id)).get();
    if (record) accountIdToCheck = record.accountId;
  }
  
  if (accountIdToCheck) {
    const perms = await db.select().from(schema.accountPermissions).where(
      and(
        eq(schema.accountPermissions.userId, req.user!.id),
        eq(schema.accountPermissions.accountId, accountIdToCheck)
      )
    );
    return perms.length > 0 && perms[0].permissionLevel === 'edit';
  }
  return false;
}

// POST /api/db/:table (Single Add)
router.post("/:table", async (req, res) => {
  try {
    const table = getTable(req.params.table);
    if (!(await checkEditAccess(req, table, req.body))) return res.status(403).json({ error: "Forbidden" });
    await db.insert(table).values(req.body);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/db/:table/bulk (Bulk Add)
router.post("/:table/bulk", async (req, res) => {
  try {
    const table = getTable(req.params.table);
    if (Array.isArray(req.body) && req.body.length > 0) {
      if (!(await checkEditAccess(req, table, req.body[0]))) return res.status(403).json({ error: "Forbidden" });
      await db.insert(table).values(req.body);
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/db/:table/bulk (Bulk Put / Upsert)
router.put("/:table/bulk", async (req, res) => {
  try {
    const table = getTable(req.params.table);
    if (Array.isArray(req.body) && req.body.length > 0) {
      if (!(await checkEditAccess(req, table, req.body[0]))) return res.status(403).json({ error: "Forbidden" });
      const ids = req.body.map(item => item.id).filter(Boolean);
      if (ids.length > 0 && table.id) {
        await db.delete(table).where(inArray(table.id, ids));
      }
      await db.insert(table).values(req.body);
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/db/:table/:id
router.patch("/:table/:id", async (req, res) => {
  try {
    const table = getTable(req.params.table);
    if (!(await checkEditAccess(req, table, { id: req.params.id }))) return res.status(403).json({ error: "Forbidden" });
    await db.update(table).set(req.body).where(eq(table.id, req.params.id));
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/db/:table/:id
router.delete("/:table/:id", async (req, res) => {
  try {
    const table = getTable(req.params.table);
    if (!(await checkEditAccess(req, table, { id: req.params.id }))) return res.status(403).json({ error: "Forbidden" });
    await db.delete(table).where(eq(table.id, req.params.id));
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/db/:table (Delete with filters or clear all)
router.delete("/:table", async (req, res) => {
  try {
    const table = getTable(req.params.table);
    // Rough check: if they try to clear the table, require admin unless they filter by accountId
    if (req.user?.role !== 'admin' && !req.query.accountId) return res.status(403).json({ error: "Forbidden" });

    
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

    if (filters.length > 0) {
      // @ts-ignore
      await db.delete(table).where(filters.length === 1 ? filters[0] : and(...filters));
    } else {
      await db.delete(table);
    }
    
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
