import { Router } from "express";
import { db, users } from "@workspace/db";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { requireAuth, AuthRequest } from "../middlewares/auth";
import { JWT_SECRET } from "../lib/config";

const router = Router();

router.post("/register", async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== "string" || typeof password !== "string") {
    res.status(400).json({ error: "Username and password required" });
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

  // Fast pre-check before expensive bcrypt hashing
  const allowPublicRegistration = process.env.ALLOW_PUBLIC_REGISTRATION === "true";
  const initialCheck = db.select({ id: users.id }).from(users).limit(1).all();
  if (initialCheck.length > 0 && !allowPublicRegistration) {
    res.status(403).json({
      error: "Public registration is disabled. Please ask an administrator to create your account.",
    });
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);

  try {
    // Execute inside an IMMEDIATE transaction to prevent TOCTOU race conditions on first-admin creation
    const newUser = db.transaction(
      (tx) => {
        const anyUsers = tx.select({ id: users.id }).from(users).limit(1).all();
        if (anyUsers.length > 0 && !allowPublicRegistration) {
          throw new Error("REGISTRATION_CLOSED");
        }

        const existing = tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.username, cleanUsername))
          .get();
        if (existing) {
          throw new Error("USERNAME_EXISTS");
        }

        const role = anyUsers.length === 0 ? "admin" : "standard";
        const id = crypto.randomUUID();
        const createdAt = new Date().toISOString();

        tx.insert(users)
          .values({
            id,
            username: cleanUsername,
            passwordHash,
            role,
            createdAt,
          })
          .run();

        return { id, username: cleanUsername, role };
      },
      { behavior: "immediate" },
    );

    const token = jwt.sign(
      { id: newUser.id, username: newUser.username, role: newUser.role },
      JWT_SECRET,
      { expiresIn: "7d" },
    );

    res.json({
      token,
      user: newUser,
    });
  } catch (err: any) {
    if (err.message === "REGISTRATION_CLOSED") {
      res.status(403).json({
        error: "Public registration is disabled. Please ask an administrator to create your account.",
      });
      return;
    }
    if (err.message === "USERNAME_EXISTS") {
      res.status(400).json({ error: "Username already exists" });
      return;
    }
    res.status(500).json({ error: "Registration failed" });
  }
});

router.post("/login", async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== "string" || typeof password !== "string" || !username.trim() || !password) {
    res.status(400).json({ error: "Username and password required" });
    return;
  }

  if (password.length > 72) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  const user = db.select().from(users).where(eq(users.username, username.trim())).get();
  if (!user) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  const isValid = await bcrypt.compare(password, user.passwordHash);
  if (!isValid) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  const token = jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    JWT_SECRET,
    { expiresIn: "7d" }
  );

  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
    },
  });
});

router.get("/me", requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.user });
});

router.post("/change-password", requireAuth, async (req: AuthRequest, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== "string" || typeof newPassword !== "string" || !currentPassword || !newPassword) {
    res.status(400).json({ error: "Current and new password required" });
    return;
  }

  if (newPassword.length < 8 || newPassword.length > 72) {
    res.status(400).json({ error: "New password must be between 8 and 72 characters" });
    return;
  }

  const user = db.select().from(users).where(eq(users.id, req.user!.id)).get();
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isValid) {
    res.status(400).json({ error: "Invalid current password" });
    return;
  }

  const hash = await bcrypt.hash(newPassword, 10);
  db.update(users).set({ passwordHash: hash }).where(eq(users.id, req.user!.id)).run();
  res.json({ success: true });
});

export default router;
