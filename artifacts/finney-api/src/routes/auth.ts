import { Router } from "express";
import { db, users } from "@workspace/db";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { requireAuth, AuthRequest } from "../middlewares/auth";
import { JWT_SECRET, setSessionCookie, clearSessionCookie } from "../lib/config";

const router = Router();

// Precomputed valid bcrypt hash (cost 10) for constant-time comparison when user does not exist
const DUMMY_BCRYPT_HASH =
  "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

function signSessionToken(user: {
  id: string;
  username: string;
  role: string;
  tokenVersion: number;
}): string {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      role: user.role,
      tv: user.tokenVersion,
    },
    JWT_SECRET,
    { algorithm: "HS256", expiresIn: "7d" },
  );
}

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
            tokenVersion: 0,
            createdAt,
          })
          .run();

        return { id, username: cleanUsername, role, tokenVersion: 0 };
      },
      { behavior: "immediate" },
    );

    const token = signSessionToken(newUser);
    setSessionCookie(res, req, token);

    res.json({
      user: {
        id: newUser.id,
        username: newUser.username,
        role: newUser.role,
      },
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
    // Perform dummy bcrypt comparison to mitigate username enumeration via timing
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  const isValid = await bcrypt.compare(password, user.passwordHash);
  if (!isValid) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  const token = signSessionToken({
    id: user.id,
    username: user.username,
    role: user.role,
    tokenVersion: user.tokenVersion ?? 0,
  });
  setSessionCookie(res, req, token);

  res.json({
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
    },
  });
});

router.post("/logout", (req, res) => {
  clearSessionCookie(res, req);
  res.json({ success: true });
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
  const nextVersion = (user.tokenVersion ?? 0) + 1;
  db.update(users)
    .set({ passwordHash: hash, tokenVersion: nextVersion })
    .where(eq(users.id, req.user!.id))
    .run();

  // Issue a fresh HttpOnly cookie for the current caller while revoking all other sessions
  const freshToken = signSessionToken({
    id: user.id,
    username: user.username,
    role: user.role,
    tokenVersion: nextVersion,
  });
  setSessionCookie(res, req, freshToken);

  res.json({ success: true });
});

export default router;
