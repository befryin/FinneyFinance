import "./env";
import type { Request, Response } from "express";

const rawPort = process.env.PORT;
if (!rawPort) {
  throw new Error("PORT environment variable is required but was not provided.");
}
export const PORT = Number(rawPort);
if (Number.isNaN(PORT) || PORT <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const secret = process.env.JWT_SECRET;
if (!secret) {
  throw new Error(
    "JWT_SECRET environment variable is required but was not provided. " +
    "Please configure JWT_SECRET in your environment variable settings or .env file."
  );
}
if (secret.length < 32) {
  console.warn(
    "[SECURITY WARNING] JWT_SECRET is shorter than 32 characters. " +
    "Please rotate to a cryptographically random secret of at least 32 characters."
  );
}
export const JWT_SECRET = secret;

export const SESSION_COOKIE_NAME = "finney_session";
export const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function isSecureRequest(req: Request): boolean {
  if (process.env.COOKIE_SECURE === "true") return true;
  if (process.env.COOKIE_SECURE === "false") return false;
  if (req.secure) return true;
  const forwardedProto = req.get("x-forwarded-proto");
  if (typeof forwardedProto === "string") {
    const firstProto = forwardedProto.split(",")[0]?.trim().toLowerCase();
    if (firstProto === "https") return true;
  }
  return false;
}

export function setSessionCookie(res: Response, req: Request, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(req),
    path: "/",
    maxAge: SESSION_MAX_AGE_MS,
  });
}

export function clearSessionCookie(res: Response, req: Request): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(req),
    path: "/",
  });
}
