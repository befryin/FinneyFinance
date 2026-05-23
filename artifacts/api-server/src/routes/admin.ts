import { Router } from "express";
import { db, users, accountPermissions } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { requireAuth, requireAdmin } from "../middlewares/auth";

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

router.get("/permissions", async (req, res) => {
  const perms = await db.select().from(accountPermissions);
  res.json(perms);
});

router.post("/permissions", async (req, res) => {
  const { userId, accountId, permissionLevel } = req.body;
  
  // check if exists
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

export default router;
