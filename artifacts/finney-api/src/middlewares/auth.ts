import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { db, users } from "@workspace/db";
import { eq } from "drizzle-orm";
import { JWT_SECRET, SESSION_COOKIE_NAME } from "../lib/config";

export interface AuthRequest extends Request {
  user?: {
    id: string;
    username: string;
    role: string;
  };
  authMethod?: "cookie" | "bearer";
}

interface JwtPayload {
  id: string;
  username: string;
  role: string;
  tv?: number;
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  let token: string | undefined;
  let authMethod: "cookie" | "bearer" | undefined;

  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === "string" && cookieToken.trim().length > 0) {
    token = cookieToken.trim();
    authMethod = "cookie";
  } else {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      const candidate = authHeader.slice(7).trim();
      if (candidate) {
        token = candidate;
        authMethod = "bearer";
      }
    }
  }

  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET, {
      algorithms: ["HS256"],
    }) as JwtPayload;

    if (!decoded?.id) {
      res.status(401).json({ error: "Invalid token" });
      return;
    }

    // Verify user still exists in SQLite, load live role, and enforce tokenVersion revocation
    const dbUser = db
      .select({
        id: users.id,
        username: users.username,
        role: users.role,
        tokenVersion: users.tokenVersion,
      })
      .from(users)
      .where(eq(users.id, decoded.id))
      .get();

    if (!dbUser) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const expectedTv = dbUser.tokenVersion ?? 0;
    const tokenTv = typeof decoded.tv === "number" ? decoded.tv : 0;
    if (tokenTv !== expectedTv) {
      res.status(401).json({ error: "Session revoked. Please sign in again." });
      return;
    }

    req.user = {
      id: dbUser.id,
      username: dbUser.username,
      role: dbUser.role,
    };
    req.authMethod = authMethod;
    next();
  } catch {
    res.status(401).json({ error: "Invalid token" });
  }
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.user?.role !== "admin") {
    res.status(403).json({ error: "Forbidden: Admin only" });
    return;
  }
  next();
}
