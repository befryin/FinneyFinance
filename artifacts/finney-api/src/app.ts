import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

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

function getClientIp(req: any): string {
  if (process.env.TRUST_CLOUDFLARE === "true") {
    const cfIp = req.headers["cf-connecting-ip"];
    if (typeof cfIp === "string" && cfIp.trim()) {
      return cfIp.trim();
    }
  }
  return req.ip || req.socket?.remoteAddress || "unknown";
}

function isPrivateIp(ip: string): boolean {
  if (!ip || ip === "unknown") return false;
  const clean = ip.replace(/^::ffff:/, "");
  if (clean === "127.0.0.1" || clean === "::1" || clean === "localhost") return true;
  if (clean.startsWith("192.168.") || clean.startsWith("10.")) return true;
  const match172 = clean.match(/^172\.(\d+)\./);
  if (match172) {
    const octet = parseInt(match172[1], 10);
    if (octet >= 16 && octet <= 31) return true;
  }
  return false;
}

function createGlobalRateLimiter(options: { windowMs: number; max: number; message: string }) {
  if (isRateLimitDisabled) {
    return (_req: any, _res: any, next: any) => next();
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

  return (req: any, res: any, next: any) => {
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
    return (_req: any, _res: any, next: any) => next();
  }

  const store = new Map<string, RateLimitInfo>();

  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, info] of store.entries()) {
      if (now > info.resetTime) {
        store.delete(key);
      }
    }
  }, 60 * 1000);
  cleanupInterval.unref();

  return (req: any, res: any, next: any) => {
    const ip = getClientIp(req);
    const now = Date.now();
    const info = store.get(ip);

    // If currently locked out due to too many failed attempts in the window
    if (info && now <= info.resetTime && info.count >= options.max) {
      const remainingSeconds = Math.max(1, Math.ceil((info.resetTime - now) / 1000));
      res.setHeader("Retry-After", remainingSeconds);
      res.status(429).json({
        error: options.message,
        retryAfter: remainingSeconds,
      });
      return;
    }

    // Only count FAILED authentication attempts (HTTP 400, 401, or 403)
    res.on("finish", () => {
      if (res.statusCode === 400 || res.statusCode === 401 || res.statusCode === 403) {
        const cur = store.get(ip);
        if (!cur || now > cur.resetTime) {
          store.set(ip, { count: 1, resetTime: now + options.windowMs });
        } else {
          cur.count++;
          store.set(ip, cur);
        }
      } else if (res.statusCode >= 200 && res.statusCode < 300) {
        // Successful authentication immediately resets the failed attempts
        store.delete(ip);
      }
    });

    next();
  };
}

const globalMax = Number(process.env.RATE_LIMIT_GLOBAL_MAX) || 20000;
const authMax = Number(process.env.RATE_LIMIT_AUTH_MAX) || 20;
const authWindowMs = Number(process.env.RATE_LIMIT_AUTH_WINDOW_MS) || 60 * 1000; // 1 minute window

const globalRateLimiter = createGlobalRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: globalMax,
  message: "Too many unauthenticated requests, please try again in a few minutes."
});

const authRateLimiter = createFailedAuthRateLimiter({
  windowMs: authWindowMs,
  max: authMax,
  message: "Too many failed login attempts, please try again in a minute."
});

// Configure CORS
const allowedOrigins = process.env.ALLOWED_ORIGINS 
  ? process.env.ALLOWED_ORIGINS.split(",").map(o => o.trim()) 
  : [];

const corsOptions = {
  origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
    if (!origin) return callback(null, true);
    
    if (allowedOrigins.includes(origin) || allowedOrigins.includes("*")) {
      return callback(null, true);
    }
    
    try {
      const url = new URL(origin);
      const hostname = url.hostname;
      
      // Allow localhost on any port
      if (hostname === 'localhost' || hostname === '127.0.0.1') {
        return callback(null, true);
      }
      
      // Allow private IP ranges for local home network connections
      if (
        hostname.startsWith('192.168.') || 
        hostname.startsWith('10.') || 
        hostname.startsWith('172.16.') || 
        hostname.startsWith('172.17.') ||
        hostname.startsWith('172.18.') ||
        hostname.startsWith('172.19.') ||
        hostname.startsWith('172.20.') ||
        hostname.startsWith('172.21.') ||
        hostname.startsWith('172.22.') ||
        hostname.startsWith('172.23.') ||
        hostname.startsWith('172.24.') ||
        hostname.startsWith('172.25.') ||
        hostname.startsWith('172.26.') ||
        hostname.startsWith('172.27.') ||
        hostname.startsWith('172.28.') ||
        hostname.startsWith('172.29.') ||
        hostname.startsWith('172.30.') ||
        hostname.startsWith('172.31.')
      ) {
        return callback(null, true);
      }
    } catch (e) {
      // Invalid URL in origin
    }
    
    return callback(new Error('CORS policy restriction: Origin not allowed'), false);
  },
  credentials: true
};

app.use(cors(corsOptions));

// Security headers
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  next();
});

// Apply rate limits before body parsing to prevent unauthenticated large-payload DoS
app.use("/api", globalRateLimiter);
app.use("/api/auth/login", authRateLimiter);
app.use("/api/auth/register", authRateLimiter);
app.use("/api/auth/change-password", authRateLimiter);

// Scoped 50mb limit for bulk import / database endpoints; 2mb default elsewhere
app.use("/api/db", express.json({ limit: "50mb" }));
app.use("/api/finance", express.json({ limit: "50mb" }));
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

app.use("/api", router);

export default app;
