import { Router, type IRouter } from "express";
import { requireAuth } from "../middlewares/auth";
import { db, appSettings } from "@workspace/db";
import { computeAllowedDomains, isPrivateOrLocalHost } from "../lib/domains";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const MAX_PROXY_BYTES = 15 * 1024 * 1024; // 15 MB cap
const PROXY_TIMEOUT_MS = 15000;

function isDomainAllowed(targetUrl: URL, allowedSet: Set<string>): boolean {
  if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
    return false;
  }
  const host = targetUrl.hostname.toLowerCase();
  if (!host || isPrivateOrLocalHost(host)) {
    return false;
  }
  for (const allowedDomain of allowedSet) {
    if (host === allowedDomain || host.endsWith("." + allowedDomain)) {
      return true;
    }
  }
  return false;
}

router.get("/proxy-file", requireAuth, async (req, res) => {
  const target = req.query["url"] as string | undefined;
  if (!target) {
    res.status(400).json({ error: "url parameter required" });
    return;
  }
  try {
    const targetUrl = new URL(target);

    // Fetch appSettings to build dynamically allowed domains list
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

    if (!isDomainAllowed(targetUrl, allowedSet)) {
      res.status(403).json({
        error: `Access to '${targetUrl.hostname}' is restricted for security. ` +
               `If you are configuring a custom ETF data source, news publisher, or RSS feed, ` +
               `you must authorize its domain by adding it to the 'Proxy Allowed Domains' list ` +
               `in Settings -> App Settings.`
      });
      return;
    }

    // Follow redirects manually with re-validation on each hop to prevent SSRF redirect bypass
    let currentUrl = targetUrl;
    let r: Response | null = null;
    const maxRedirects = 3;

    for (let i = 0; i <= maxRedirects; i++) {
      if (!isDomainAllowed(currentUrl, allowedSet)) {
        res.status(403).json({
          error: `Redirect to unauthorized or private host '${currentUrl.hostname}' was blocked for security.`
        });
        return;
      }

      const hopResp = await fetch(currentUrl.toString(), {
        headers: { "user-agent": "Mozilla/5.0 (compatible; FinneyBot/1.0)" },
        redirect: "manual",
        signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
      });

      if ([301, 302, 303, 307, 308].includes(hopResp.status)) {
        const location = hopResp.headers.get("location");
        if (!location) {
          res.status(502).json({ error: "Redirect without Location header" });
          return;
        }
        currentUrl = new URL(location, currentUrl);
        continue;
      }

      r = hopResp;
      break;
    }

    if (!r) {
      res.status(502).json({ error: "Too many redirects" });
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

    // Copy content-type header
    const contentType = r.headers.get("content-type");
    if (contentType) {
      res.setHeader("Content-Type", contentType);
    }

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