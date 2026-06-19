import { Router, type IRouter } from "express";
import { requireAuth } from "../middlewares/auth";
import { db, appSettings } from "@workspace/db";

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

    const addHostAndRoot = (hostname: string) => {
      const trimmed = hostname.trim().toLowerCase();
      if (!trimmed) return;
      allowedSet.add(trimmed);
      
      // Also extract and add root domain
      const parts = trimmed.split(".");
      if (parts.length > 2) {
        const last2 = parts.slice(-2).join(".");
        const tlds = ["co.uk", "com.br", "net.au", "org.uk", "gov.uk", "com.cn", "net.cn", "org.cn", "co.jp", "com.tw", "com.hk"];
        if (tlds.some(tld => last2.endsWith(tld))) {
          allowedSet.add(parts.slice(-3).join("."));
        } else {
          allowedSet.add(last2);
        }
      }
    };

    if (settings) {
      // 1. Add hosts from built-in config URLs
      const builtInUrls = [
        settings.yahooFinanceUrl,
        settings.stooqUrl,
        settings.googleFinanceUrl,
        settings.fmpBaseUrl,
        settings.tradingViewWidgetUrl,
        settings.tradingViewChartUrl
      ];

      for (const urlStr of builtInUrls) {
        if (urlStr) {
          try {
            const u = new URL(urlStr);
            addHostAndRoot(u.hostname);
          } catch (e) {}
        }
      }

      // 2. Add hosts from custom RSS feeds JSON array
      if (settings.rssFeeds) {
        try {
          const feeds = typeof settings.rssFeeds === "string" 
            ? JSON.parse(settings.rssFeeds) 
            : settings.rssFeeds;
          if (Array.isArray(feeds)) {
            for (const feed of feeds) {
              if (feed.url) {
                try {
                  const u = new URL(feed.url);
                  addHostAndRoot(u.hostname);
                } catch (e) {}
              }
            }
          }
        } catch (e) {}
      }

      // 3. Add hosts from custom allowedDomains string
      if (settings.allowedDomains) {
        // Split by comma, whitespace, semi-colon or newline
        const domains = settings.allowedDomains.split(/[,;\s\n]+/);
        for (const dom of domains) {
          addHostAndRoot(dom);
        }
      }

      // 4. Add hosts from menuConfig custom iframe/URLs
      if (settings.menuConfig) {
        try {
          const sections = typeof settings.menuConfig === "string"
            ? JSON.parse(settings.menuConfig)
            : settings.menuConfig;
          if (Array.isArray(sections)) {
            for (const section of sections) {
              if (section && Array.isArray(section.items)) {
                for (const item of section.items) {
                  if (item && item.url) {
                    try {
                      const u = new URL(item.url);
                      addHostAndRoot(u.hostname);
                    } catch (e) {}
                  }
                }
              }
            }
          }
        } catch (e) {}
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
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

export default router;