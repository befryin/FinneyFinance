import { Router } from "express";
import { db, users, accountPermissions, portfolioPermissions } from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { requireAuth, requireAdmin, AuthRequest } from "../middlewares/auth";
import crypto from "crypto";

const router = Router();
router.use(requireAuth, requireAdmin);

const VALID_ROLES = new Set(["admin", "standard"]);
const VALID_PERM_LEVELS = new Set(["view", "edit"]);

router.get("/users", async (_req, res) => {
  const allUsers = db
    .select({
      id: users.id,
      username: users.username,
      role: users.role,
      createdAt: users.createdAt,
    })
    .from(users)
    .all();
  res.json(allUsers);
});

router.post("/users", async (req, res) => {
  const { username, password, role } = req.body || {};
  if (typeof username !== "string" || typeof password !== "string" || typeof role !== "string") {
    res.status(400).json({ error: "Missing or invalid fields" });
    return;
  }

  const cleanUsername = username.trim();
  if (cleanUsername.length < 2 || cleanUsername.length > 64) {
    res.status(400).json({ error: "Username must be between 2 and 64 characters" });
    return;
  }

  if (password.length < 8 || password.length > 72) {
    res.status(400).json({ error: "Password must be between 8 and 72 characters" });
    return;
  }

  if (!VALID_ROLES.has(role)) {
    res.status(400).json({ error: "Invalid role; must be 'admin' or 'standard'" });
    return;
  }

  const hash = await bcrypt.hash(password, 10);
  const id = crypto.randomUUID();

  try {
    db.transaction(
      (tx) => {
        const existing = tx.select({ id: users.id }).from(users).where(eq(users.username, cleanUsername)).get();
        if (existing) {
          throw new Error("USERNAME_EXISTS");
        }
        tx.insert(users)
          .values({
            id,
            username: cleanUsername,
            passwordHash: hash,
            role,
            createdAt: new Date().toISOString(),
          })
          .run();
      },
      { behavior: "immediate" },
    );

    res.json({ success: true, user: { id, username: cleanUsername, role } });
  } catch (err: any) {
    if (err.message === "USERNAME_EXISTS") {
      res.status(400).json({ error: "Username already exists" });
      return;
    }
    res.status(500).json({ error: "Failed to create user" });
  }
});

router.put("/users/:id", async (req: AuthRequest, res) => {
  const targetId = req.params.id as string;
  const { username, role } = req.body || {};
  const updates: Record<string, any> = {};

  if (username !== undefined) {
    if (typeof username !== "string" || username.trim().length < 2 || username.trim().length > 64) {
      res.status(400).json({ error: "Username must be between 2 and 64 characters" });
      return;
    }
    updates.username = username.trim();
  }

  if (role !== undefined) {
    if (typeof role !== "string" || !VALID_ROLES.has(role)) {
      res.status(400).json({ error: "Invalid role; must be 'admin' or 'standard'" });
      return;
    }
    updates.role = role;
  }

  if (Object.keys(updates).length === 0) {
    res.json({ success: true });
    return;
  }

  try {
    db.transaction(
      (tx) => {
        const targetUser = tx.select().from(users).where(eq(users.id, targetId)).get();
        if (!targetUser) {
          throw new Error("USER_NOT_FOUND");
        }

        if (updates.username && updates.username !== targetUser.username) {
          const dup = tx.select({ id: users.id }).from(users).where(eq(users.username, updates.username)).get();
          if (dup && dup.id !== targetId) {
            throw new Error("USERNAME_EXISTS");
          }
        }

        if (updates.role === "standard" && targetUser.role === "admin") {
          const admins = tx.select({ id: users.id }).from(users).where(eq(users.role, "admin")).all();
          if (admins.length <= 1) {
            throw new Error("LAST_ADMIN");
          }
        }

        tx.update(users).set(updates).where(eq(users.id, targetId)).run();
      },
      { behavior: "immediate" },
    );

    res.json({ success: true });
  } catch (err: any) {
    if (err.message === "USER_NOT_FOUND") {
      res.status(404).json({ error: "User not found" });
      return;
    }
    if (err.message === "USERNAME_EXISTS") {
      res.status(400).json({ error: "Username already exists" });
      return;
    }
    if (err.message === "LAST_ADMIN") {
      res.status(400).json({ error: "Cannot demote the last remaining administrator" });
      return;
    }
    res.status(500).json({ error: "Failed to update user" });
  }
});

router.put("/users/:id/password", async (req, res) => {
  const { password } = req.body || {};
  if (typeof password !== "string" || password.length < 8 || password.length > 72) {
    res.status(400).json({ error: "Password must be between 8 and 72 characters" });
    return;
  }
  const hash = await bcrypt.hash(password, 10);
  db.update(users)
    .set({
      passwordHash: hash,
      tokenVersion: sql`${users.tokenVersion} + 1`,
    })
    .where(eq(users.id, req.params.id as string))
    .run();
  res.json({ success: true });
});

router.delete("/users/:id", async (req: AuthRequest, res) => {
  const id = req.params.id as string;
  if (id === req.user?.id) {
    res.status(400).json({ error: "You cannot delete your own account" });
    return;
  }

  try {
    db.transaction(
      (tx) => {
        const target = tx.select().from(users).where(eq(users.id, id)).get();
        if (!target) return;

        if (target.role === "admin") {
          const admins = tx.select({ id: users.id }).from(users).where(eq(users.role, "admin")).all();
          if (admins.length <= 1) {
            throw new Error("LAST_ADMIN");
          }
        }

        tx.delete(accountPermissions).where(eq(accountPermissions.userId, id)).run();
        tx.delete(portfolioPermissions).where(eq(portfolioPermissions.userId, id)).run();
        tx.delete(users).where(eq(users.id, id)).run();
      },
      { behavior: "immediate" },
    );

    res.json({ success: true });
  } catch (err: any) {
    if (err.message === "LAST_ADMIN") {
      res.status(400).json({ error: "Cannot delete the last remaining administrator" });
      return;
    }
    res.status(500).json({ error: "Failed to delete user" });
  }
});

router.get("/permissions", async (_req, res) => {
  const perms = db.select().from(accountPermissions).all();
  res.json(perms);
});

router.post("/permissions", async (req, res) => {
  const { userId, accountId, permissionLevel } = req.body || {};
  if (
    typeof userId !== "string" ||
    typeof accountId !== "string" ||
    typeof permissionLevel !== "string" ||
    !VALID_PERM_LEVELS.has(permissionLevel)
  ) {
    res.status(400).json({ error: "Invalid userId, accountId, or permissionLevel" });
    return;
  }

  db.transaction(
    (tx) => {
      const existing = tx
        .select()
        .from(accountPermissions)
        .where(and(eq(accountPermissions.userId, userId), eq(accountPermissions.accountId, accountId)))
        .get();

      if (existing) {
        tx.update(accountPermissions)
          .set({ permissionLevel })
          .where(eq(accountPermissions.id, existing.id))
          .run();
      } else {
        tx.insert(accountPermissions)
          .values({
            id: crypto.randomUUID(),
            userId,
            accountId,
            permissionLevel,
          })
          .run();
      }
    },
    { behavior: "immediate" },
  );

  res.json({ success: true });
});

router.delete("/permissions", async (req, res) => {
  const { userId, accountId } = req.body || {};
  if (typeof userId !== "string" || typeof accountId !== "string") {
    res.status(400).json({ error: "userId and accountId required" });
    return;
  }
  db.delete(accountPermissions)
    .where(and(eq(accountPermissions.userId, userId), eq(accountPermissions.accountId, accountId)))
    .run();
  res.json({ success: true });
});

router.get("/permissions/portfolios", async (_req, res) => {
  const perms = db.select().from(portfolioPermissions).all();
  res.json(perms);
});

router.post("/permissions/portfolios", async (req, res) => {
  const { userId, portfolioId, permissionLevel } = req.body || {};
  if (
    typeof userId !== "string" ||
    typeof portfolioId !== "string" ||
    typeof permissionLevel !== "string" ||
    !VALID_PERM_LEVELS.has(permissionLevel)
  ) {
    res.status(400).json({ error: "Invalid userId, portfolioId, or permissionLevel" });
    return;
  }

  db.transaction(
    (tx) => {
      const existing = tx
        .select()
        .from(portfolioPermissions)
        .where(and(eq(portfolioPermissions.userId, userId), eq(portfolioPermissions.portfolioId, portfolioId)))
        .get();

      if (existing) {
        tx.update(portfolioPermissions)
          .set({ permissionLevel })
          .where(eq(portfolioPermissions.id, existing.id))
          .run();
      } else {
        tx.insert(portfolioPermissions)
          .values({
            id: crypto.randomUUID(),
            userId,
            portfolioId,
            permissionLevel,
          })
          .run();
      }
    },
    { behavior: "immediate" },
  );

  res.json({ success: true });
});

router.delete("/permissions/portfolios", async (req, res) => {
  const { userId, portfolioId } = req.body || {};
  if (typeof userId !== "string" || typeof portfolioId !== "string") {
    res.status(400).json({ error: "userId and portfolioId required" });
    return;
  }
  db.delete(portfolioPermissions)
    .where(and(eq(portfolioPermissions.userId, userId), eq(portfolioPermissions.portfolioId, portfolioId)))
    .run();
  res.json({ success: true });
});

export default router;
