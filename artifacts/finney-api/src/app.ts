import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

// Trust immediate reverse proxy (Nginx container in Docker)
app.set("trust proxy", 1);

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
// Custom Rate Limiter
interface RateLimitInfo {
  count: number;
  resetTime: number;
}
const rateLimitStore = new Map<string, RateLimitInfo>();

function createRateLimiter(options: { windowMs: number; max: number; message: string }) {
  return (req: any, res: any, next: any) => {
    // When trust proxy is configured, req.ip resolves to the true client IP
    const ip = req.ip || req.socket.remoteAddress || "unknown";

    // Only exempt genuine internal loopback connections that did NOT originate from an external proxy header
    const isDirectLoopback =
      (ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1" || ip === "localhost") &&
      !req.headers["x-forwarded-for"];
    if (isDirectLoopback) {
      next();
      return;
    }

    const now = Date.now();
    let info = rateLimitStore.get(ip);
    if (!info || now > info.resetTime) {
      info = { count: 0, resetTime: now + options.windowMs };
    }
    
    info.count++;
    rateLimitStore.set(ip, info);
    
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

const globalRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  message: "Too many requests, please try again after 15 minutes."
});

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "Too many login/registration attempts, please try again after 15 minutes."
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
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Apply rate limits
app.use("/api", globalRateLimiter);
app.use("/api/auth/login", authRateLimiter);
app.use("/api/auth/register", authRateLimiter);
app.use("/api/auth/change-password", authRateLimiter);

app.use("/api", router);

export default app;
