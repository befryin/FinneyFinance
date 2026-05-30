import { Router } from "express";
import { db, users, accountPermissions, portfolioPermissions } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { requireAuth, requireAdmin } from "../middlewares/auth";
import crypto from "crypto";

const router = Router();
router.use(requireAuth, requireAdmin);

router.get("/users", async (req, res) => {
  const allUsers = await db.select({
    id: users.id,
    username: users.username,
    role: users.role,
    createdAt: users.createdAt
  }).from(users);
  res.json(allUsers);
});

router.post("/users", async (req, res) => {
  const { username, password, role } = req.body;
  if (!username || !password || !role) {
    res.status(400).json({ error: "Missing fields" });
    return;
  }
  
  const existing = await db.select().from(users).where(eq(users.username, username));
  if (existing.length > 0) {
    res.status(400).json({ error: "Username already exists" });
    return;
  }

  const hash = await bcrypt.hash(password, 10);
  const id = crypto.randomUUID();
  await db.insert(users).values({
    id,
    username,
    passwordHash: hash,
    role,
    createdAt: new Date().toISOString()
  });

  res.json({ success: true, user: { id, username, role } });
});

router.put("/users/:id", async (req, res) => {
  const { username, role } = req.body;
  const updates: any = {};
  if (username) updates.username = username;
  if (role) updates.role = role;

  if (Object.keys(updates).length > 0) {
    await db.update(users).set(updates).where(eq(users.id, req.params.id));
  }
  res.json({ success: true });
});

router.put("/users/:id/password", async (req, res) => {
  const { password } = req.body;
  if (!password) {
    res.status(400).json({ error: "Missing password" });
    return;
  }
  const hash = await bcrypt.hash(password, 10);
  await db.update(users).set({ passwordHash: hash }).where(eq(users.id, req.params.id));
  res.json({ success: true });
});

router.delete("/users/:id", async (req, res) => {
  const id = req.params.id;
  // Prevent deleting oneself if desired? Let's just delete.
  await db.delete(accountPermissions).where(eq(accountPermissions.userId, id));
  await db.delete(portfolioPermissions).where(eq(portfolioPermissions.userId, id));
  await db.delete(users).where(eq(users.id, id));
  res.json({ success: true });
});

router.get("/permissions", async (req, res) => {
  const perms = await db.select().from(accountPermissions);
  res.json(perms);
});

router.post("/permissions", async (req, res) => {
  const { userId, accountId, permissionLevel } = req.body;
  
  const existing = await db.select().from(accountPermissions).where(
    and(
      eq(accountPermissions.userId, userId),
      eq(accountPermissions.accountId, accountId)
    )
  );

  if (existing.length > 0) {
    await db.update(accountPermissions)
      .set({ permissionLevel })
      .where(eq(accountPermissions.id, existing[0].id));
  } else {
    await db.insert(accountPermissions).values({
      id: crypto.randomUUID(),
      userId,
      accountId,
      permissionLevel
    });
  }
  res.json({ success: true });
});

router.delete("/permissions", async (req, res) => {
  const { userId, accountId } = req.body;
  await db.delete(accountPermissions).where(
    and(
      eq(accountPermissions.userId, userId),
      eq(accountPermissions.accountId, accountId)
    )
  );
  res.json({ success: true });
});

router.get("/permissions/portfolios", async (req, res) => {
  const perms = await db.select().from(portfolioPermissions);
  res.json(perms);
});

router.post("/permissions/portfolios", async (req, res) => {
  const { userId, portfolioId, permissionLevel } = req.body;
  
  const existing = await db.select().from(portfolioPermissions).where(
    and(
      eq(portfolioPermissions.userId, userId),
      eq(portfolioPermissions.portfolioId, portfolioId)
    )
  );

  if (existing.length > 0) {
    await db.update(portfolioPermissions)
      .set({ permissionLevel })
      .where(eq(portfolioPermissions.id, existing[0].id));
  } else {
    await db.insert(portfolioPermissions).values({
      id: crypto.randomUUID(),
      userId,
      portfolioId,
      permissionLevel
    });
  }
  res.json({ success: true });
});

router.delete("/permissions/portfolios", async (req, res) => {
  const { userId, portfolioId } = req.body;
  await db.delete(portfolioPermissions).where(
    and(
      eq(portfolioPermissions.userId, userId),
      eq(portfolioPermissions.portfolioId, portfolioId)
    )
  );
  res.json({ success: true });
});

export default router;
