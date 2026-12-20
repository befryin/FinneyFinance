import { Router, type IRouter } from "express";
import { requireAuth } from "../middlewares/auth";
import { db, appSettings } from "@workspace/db";
import { computeAllowedDomains, safeFetch } from "../lib/domains";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const MAX_PROXY_BYTES = 15 * 1024 * 1024; // 15 MB cap
const PROXY_TIMEOUT_MS = 15000;

router.get("/proxy-file", requireAuth, async (req, res) => {
  const target = req.query["url"] as string | undefined;
  if (!target) {
    res.status(400).json({ error: "url parameter required" });
    return;
  }
  try {
    const targetUrl = new URL(target);

    const [settings] = await db.select().from(appSettings).limit(1);
    const allowedSet = new Set<string>();

    if (settings) {
      const computedString = computeAllowedDomains(settings);
      const domains = computedString.split(/[,;\s\n]+/);
      for (const dom of domains) {
        const trimmed = dom.trim().toLowerCase();
        if (trimmed) {
          allowedSet.add(trimmed);
        }
      }
    }

    if (allowedSet.size === 0) {
      res.status(403).json({
        error: "No proxy allowed domains are configured. Configure them in Settings -> App Settings.",
      });
      return;
    }

    let r: Response;
    try {
      r = await safeFetch(targetUrl.toString(), {
        headers: { "user-agent": "Mozilla/5.0 (compatible; FinneyBot/1.0)" },
        maxRedirects: 3,
        timeoutMs: PROXY_TIMEOUT_MS,
        allowedDomains: allowedSet,
      });
    } catch (safeErr: any) {
      const msg = safeErr?.message || "Blocked host";
      if (
        msg.includes("Blocked") ||
        msg.includes("allowed domains") ||
        msg.includes("private IP") ||
        msg.includes("Unsupported URL protocol")
      ) {
        res.status(403).json({
          error:
            `Access to '${targetUrl.hostname}' is restricted for security (${msg}). ` +
            `Authorize external domains in Settings -> App Settings.`,
        });
        return;
      }
      res.status(502).json({ error: msg });
      return;
    }

    if (!r.ok) {
      res.status(502).json({ error: `Upstream ${r.status}` });
      return;
    }

    const contentLengthHeader = r.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = parseInt(contentLengthHeader, 10);
      if (!isNaN(contentLength) && contentLength > MAX_PROXY_BYTES) {
        res.status(413).json({ error: "Upstream file exceeds maximum allowed size (15 MB)" });
        return;
      }
    }

    const contentType = r.headers.get("content-type");
    if (contentType) {
      res.setHeader("Content-Type", contentType);
    }
    res.setHeader("Content-Disposition", "attachment");

    if (!r.body) {
      const arrayBuffer = await r.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_PROXY_BYTES) {
        res.status(413).json({ error: "Upstream file exceeds maximum allowed size (15 MB)" });
        return;
      }
      res.send(Buffer.from(arrayBuffer));
      return;
    }

    const reader = r.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > MAX_PROXY_BYTES) {
          await reader.cancel();
          res.status(413).json({ error: "Upstream file exceeds maximum allowed size (15 MB)" });
          return;
        }
        chunks.push(value);
      }
    }

    res.send(Buffer.concat(chunks));
  } catch (err: any) {
    logger.error({ err, target }, "Error in proxy-file endpoint");
    res.status(500).json({ error: "Internal Server Error" });
  }
});

export default router;
