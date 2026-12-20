import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import net from "net";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { SESSION_COOKIE_NAME } from "./lib/config";

const app: Express = express();

// Trust proxies (e.g., Nginx, Docker internal networks, Cloudflare, NPM) so req.ip resolves to the true client IP
const trustProxyEnv = process.env.TRUST_PROXY;
if (trustProxyEnv !== undefined) {
  if (trustProxyEnv === "true") {
    app.set("trust proxy", true);
  } else if (trustProxyEnv === "false") {
    app.set("trust proxy", false);
  } else if (!isNaN(Number(trustProxyEnv))) {
    app.set("trust proxy", Number(trustProxyEnv));
  } else {
    app.set("trust proxy", trustProxyEnv);
  }
} else {
  // Trust internal loopback and private/local subnet reverse proxies
  app.set("trust proxy", ["loopback", "linklocal", "uniquelocal"]);
}

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// Rate Limiting & Proxy Configuration
interface RateLimitInfo {
  count: number;
  resetTime: number;
}

const isRateLimitDisabled =
  process.env.DISABLE_RATE_LIMIT === "true" || process.env.ENABLE_RATE_LIMIT === "false";

function getClientIp(req: Request): string {
  if (process.env.TRUST_CLOUDFLARE === "true") {
    const cfIp = req.headers["cf-connecting-ip"];
    if (typeof cfIp === "string" && cfIp.trim()) {
      return cfIp.trim();
    }
  }
  return req.ip || req.socket?.remoteAddress || "unknown";
}

function isPrivateIpv4(host: string): boolean {
  if (!net.isIPv4(host)) return false;
  const parts = host.split(".").map(Number);
  if (parts.length !== 4) return false;
  const [a, b] = parts;
  if (a === 127 || a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function isPrivateIp(ip: string): boolean {
  if (!ip || ip === "unknown") return false;
  const clean = ip.replace(/^::ffff:/i, "").trim();
  if (clean === "::1" || clean === "localhost") return true;
  return isPrivateIpv4(clean);
}

function createGlobalRateLimiter(options: { windowMs: number; max: number; message: string }) {
  if (isRateLimitDisabled) {
    return (_req: Request, _res: Response, next: NextFunction) => next();
  }

  const store = new Map<string, RateLimitInfo>();

  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, info] of store.entries()) {
      if (now > info.resetTime) {
        store.delete(key);
      }
    }
  }, 5 * 60 * 1000);
  cleanupInterval.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);

    // Private network / home LAN and loopback connections are exempt from general API request limits
    if (isPrivateIp(ip)) {
      next();
      return;
    }

    const now = Date.now();
    let info = store.get(ip);
    if (!info || now > info.resetTime) {
      info = { count: 0, resetTime: now + options.windowMs };
    }

    info.count++;
    store.set(ip, info);

    if (info.count > options.max) {
      res.status(429).json({ error: options.message });
      return;
    }

    res.setHeader("X-RateLimit-Limit", options.max);
    res.setHeader("X-RateLimit-Remaining", Math.max(0, options.max - info.count));
    res.setHeader("X-RateLimit-Reset", Math.round(info.resetTime / 1000));
    next();
  };
}

function createFailedAuthRateLimiter(options: { windowMs: number; max: number; message: string }) {
  if (isRateLimitDisabled) {
    return (_req: Request, _res: Response, next: NextFunction) => next();
  }

  // Track both IP-level and (IP + username) buckets; increment synchronously before next()
  // to prevent parallel burst race conditions.
  const ipStore = new Map<string, RateLimitInfo>();
  const acctStore = new Map<string, RateLimitInfo>();

  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const map of [ipStore, acctStore]) {
      for (const [key, info] of map.entries()) {
        if (now > info.resetTime) {
          map.delete(key);
        }
      }
    }
  }, 60 * 1000);
  cleanupInterval.unref();

  const checkAndIncrement = (map: Map<string, RateLimitInfo>, key: string, now: number): number | null => {
    let info = map.get(key);
    if (!info || now > info.resetTime) {
      info = { count: 0, resetTime: now + options.windowMs };
    }
    if (info.count >= options.max) {
      return Math.max(1, Math.ceil((info.resetTime - now) / 1000));
    }
    info.count++;
    map.set(key, info);
    return null;
  };

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const now = Date.now();
    const rawUsername = typeof req.body?.username === "string" ? req.body.username.trim().toLowerCase() : "";
    const acctKey = rawUsername ? `${ip}:${rawUsername}` : "";

    // Check IP bucket first
    const ipRetry = checkAndIncrement(ipStore, ip, now);
    if (ipRetry !== null) {
      res.setHeader("Retry-After", ipRetry);
      res.status(429).json({ error: options.message, retryAfter: ipRetry });
      return;
    }

    // Check IP+username bucket if username is present
    if (acctKey) {
      const acctRetry = checkAndIncrement(acctStore, acctKey, now);
      if (acctRetry !== null) {
        // Roll back the IP pre-increment so rejected requests don't double-count
        const ipInfo = ipStore.get(ip);
        if (ipInfo && ipInfo.count > 0) ipInfo.count--;
        res.setHeader("Retry-After", acctRetry);
        res.status(429).json({ error: options.message, retryAfter: acctRetry });
        return;
      }
    }

    res.on("finish", () => {
      const isFailure = res.statusCode === 400 || res.statusCode === 401 || res.statusCode === 403;
      if (!isFailure) {
        // Refund the synchronous pre-increment on successful/non-auth-failure responses.
        // Never wipe prior IP-level failures on a 2xx login, preventing attackers with a valid
        // low-privilege account from resetting brute-force counters against other accounts.
        const ipInfo = ipStore.get(ip);
        if (ipInfo && ipInfo.count > 0) {
          ipInfo.count--;
          if (ipInfo.count === 0) ipStore.delete(ip);
        }
        if (acctKey) {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            acctStore.delete(acctKey);
          } else {
            const acctInfo = acctStore.get(acctKey);
            if (acctInfo && acctInfo.count > 0) {
              acctInfo.count--;
              if (acctInfo.count === 0) acctStore.delete(acctKey);
            }
          }
        }
      }
    });

    next();
  };
}

const globalMax = Number(process.env.RATE_LIMIT_GLOBAL_MAX) || 20000;
const authMax = Number(process.env.RATE_LIMIT_AUTH_MAX) || 20;
const authWindowMs = Number(process.env.RATE_LIMIT_AUTH_WINDOW_MS) || 60 * 1000;

const globalRateLimiter = createGlobalRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: globalMax,
  message: "Too many unauthenticated requests, please try again in a few minutes.",
});

const authRateLimiter = createFailedAuthRateLimiter({
  windowMs: authWindowMs,
  max: authMax,
  message: "Too many failed login attempts, please try again in a minute.",
});

// Configure CORS (forbid wildcard '*' when credentials: true; validate private IPs with net.isIPv4)
const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(",")
      .map((o) => o.trim())
      .filter((o) => {
        if (o === "*") {
          logger.warn("Ignoring wildcard '*' in ALLOWED_ORIGINS because credentials: true is enabled.");
          return false;
        }
        return Boolean(o);
      })
  : [];

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);

    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    try {
      const url = new URL(origin);
      const hostname = url.hostname.replace(/^\[|\]$/g, "");

      if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") {
        return callback(null, true);
      }

      if (isPrivateIpv4(hostname)) {
        return callback(null, true);
      }
    } catch {
      // Invalid URL in origin
    }

    return callback(new Error("CORS policy restriction: Origin not allowed"), false);
  },
  credentials: true,
  allowedHeaders: ["Content-Type", "Authorization", "X-Finney-Client"],
};

app.use(cors(corsOptions));
app.use(cookieParser());

// Security headers
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  next();
});

// CSRF protection for cookie-authenticated state-changing requests.
// Cross-origin forms / simple requests cannot attach custom headers without CORS preflight.
const SAFE_HTTP_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
app.use("/api", (req, res, next) => {
  if (SAFE_HTTP_METHODS.has(req.method)) {
    next();
    return;
  }
  const hasSessionCookie = typeof req.cookies?.[SESSION_COOKIE_NAME] === "string" && req.cookies[SESSION_COOKIE_NAME].length > 0;
  const hasBearerAuth = typeof req.headers.authorization === "string" && req.headers.authorization.startsWith("Bearer ");
  if (hasSessionCookie && !hasBearerAuth) {
    if (req.headers["x-finney-client"] !== "web") {
      res.status(403).json({ error: "CSRF validation failed: missing X-Finney-Client header" });
      return;
    }
  }
  next();
});

// Global rate limit before body parsing
app.use("/api", globalRateLimiter);

// Parse up to 2MB JSON for auth and general endpoints.
// Larger 50MB parsers for /api/db and /api/finance are mounted AFTER requireAuth in routes/index.ts.
const defaultJsonParser = express.json({ limit: "2mb" });
app.use((req, res, next) => {
  if (req.path.startsWith("/api/db") || req.path.startsWith("/api/finance")) {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

// Auth brute-force rate limits (after 2mb JSON parsing so req.body.username is available for per-account bucketing)
app.use("/api/auth/login", authRateLimiter);
app.use("/api/auth/register", authRateLimiter);
app.use("/api/auth/change-password", authRateLimiter);

app.use("/api", router);

// Global JSON error handler — avoids leaking stack traces or HTML error pages
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err?.type === "entity.too.large") {
    res.status(413).json({ error: "Request payload too large" });
    return;
  }
  if (err instanceof SyntaxError && "body" in err) {
    res.status(400).json({ error: "Malformed JSON request body" });
    return;
  }
  if (typeof err?.message === "string" && err.message.startsWith("CORS policy restriction")) {
    res.status(403).json({ error: err.message });
    return;
  }
  logger.error({ err }, "Unhandled Express error");
  if (!res.headersSent) {
    res.status(err?.status || 500).json({ error: "Internal Server Error" });
  }
});

export default app;
