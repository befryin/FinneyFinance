import { Router, type IRouter } from "express";
import { requireAuth } from "../middlewares/auth";
import { db, appSettings } from "@workspace/db";
import { computeAllowedDomains } from "../lib/domains";
import { logger } from "../lib/logger";

const router: IRouter = Router();

router.get("/proxy-file", requireAuth, async (req, res) => {
  const target = req.query["url"] as string | undefined;
  if (!target) {
    res.status(400).json({ error: "url parameter required" });
    return;
  }
  try {
    const targetUrl = new URL(target);
    const targetHost = targetUrl.hostname.toLowerCase();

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

    // Check if the target host is allowed (exact match or subdomain match)
    let isAllowed = false;
    for (const allowedDomain of allowedSet) {
      if (targetHost === allowedDomain || targetHost.endsWith("." + allowedDomain)) {
        isAllowed = true;
        break;
      }
    }

    if (!isAllowed) {
      res.status(403).json({
        error: `Access to domain '${targetHost}' is restricted for security. ` +
               `If you are configuring a custom ETF data source, news publisher, or RSS feed, ` +
               `you must authorize its domain by adding it to the 'Proxy Allowed Domains' list ` +
               `in Settings -> App Settings.`
      });
      return;
    }

    const r = await fetch(target, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; FinneyBot/1.0)" },
    });
    if (!r.ok) {
      res.status(502).json({ error: `Upstream ${r.status}` });
      return;
    }
    
    // Copy content-type header
    const contentType = r.headers.get("content-type");
    if (contentType) {
      res.setHeader("Content-Type", contentType);
    }
    
    const arrayBuffer = await r.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    res.send(buffer);
  } catch (err: any) {
    logger.error({ err, target }, "Error in proxy-file endpoint");
    res.status(500).json({ error: "Internal Server Error" });
  }
});

export default router;