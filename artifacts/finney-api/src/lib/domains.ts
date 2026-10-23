import { db, appSettings } from "@workspace/db";
import { eq } from "drizzle-orm";

export function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "::" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return true;
  }
  // Check IPv4 and IPv4-mapped IPv6 private and link-local ranges
  const normalizedIpv4 = host.startsWith("::ffff:") ? host.slice(7) : host;
  if (
    normalizedIpv4.startsWith("10.") ||
    normalizedIpv4.startsWith("127.") ||
    normalizedIpv4.startsWith("169.254.") ||
    normalizedIpv4.startsWith("192.168.") ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(normalizedIpv4)
  ) {
    return true;
  }
  // Check IPv6 unique-local (fc00::/7) and link-local (fe80::/10)
  if (
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("fe80:")
  ) {
    return true;
  }
  return false;
}

export function getRootDomain(hostname: string): string {
  const trimmed = hostname.trim().toLowerCase();
  const parts = trimmed.split(".");
  if (parts.length > 2) {
    const last2 = parts.slice(-2).join(".");
    const tlds = [
      "co.uk", "org.uk", "gov.uk",
      "com.br", "net.au", "com.au", "gov.au",
      "com.cn", "net.cn", "org.cn",
      "co.jp", "com.tw", "com.hk", "co.nz", "co.za",
      "gc.ca", "on.ca", "bc.ca", "qc.ca", "ab.ca",
      "mb.ca", "sk.ca", "ns.ca", "nb.ca", "nl.ca", "pe.ca"
    ];
    if (tlds.some(tld => last2 === tld || last2.endsWith("." + tld))) {
      return parts.slice(-3).join(".");
    }
    return last2;
  }
  return trimmed;
}

export function computeAllowedDomains(settings: any): string {
  const allowedSet = new Set<string>();

  const addHostAndRoot = (hostname: string) => {
    const trimmed = hostname.trim().toLowerCase();
    if (!trimmed) return;
    allowedSet.add(trimmed);
    const root = getRootDomain(trimmed);
    if (root) allowedSet.add(root);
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

    // 3. Add hosts from menuConfig custom iframe/URLs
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

    // 4. Add hosts from custom allowedDomains string
    if (settings.allowedDomains) {
      // Split by comma, whitespace, semi-colon or newline
      const domains = settings.allowedDomains.split(/[,;\s\n]+/);
      for (const dom of domains) {
        const trimmed = dom.trim().toLowerCase();
        if (trimmed) {
          addHostAndRoot(trimmed);
        }
      }
    }
  }

  return Array.from(allowedSet).sort().join(", ");
}

export async function syncAllowedDomainsInDb() {
  try {
    const [settings] = await db.select().from(appSettings).limit(1);
    if (settings) {
      const computed = computeAllowedDomains(settings);
      // Only update if they differ (to prevent redundant writes/logs)
      if (settings.allowedDomains !== computed) {
        await db.update(appSettings)
          .set({ allowedDomains: computed })
          .where(eq(appSettings.id, settings.id));
        console.log("Successfully auto-populated/synchronized allowed domains in DB settings.");
      }
    }
  } catch (err: any) {
    console.error("Failed to sync allowed domains in DB:", err.message);
  }
}
