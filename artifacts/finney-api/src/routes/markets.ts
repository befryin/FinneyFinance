import { Router, type IRouter } from "express";
import Parser from "rss-parser";
import { requireAuth } from "../middlewares/auth";
import { isPrivateOrLocalHost } from "../lib/domains";

const router: IRouter = Router();
router.use(requireAuth);

function isSafeExternalFeedUrl(urlStr: unknown): urlStr is string {
  if (!urlStr || typeof urlStr !== "string") return false;
  try {
    const u = new URL(urlStr);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    if (isPrivateOrLocalHost(u.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

// ─── Server-side cache ───────────────────────────────────────────────────────
interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
}

let overviewCache: CacheEntry<any[]> | null = null;
const OVERVIEW_TTL_MS = 2 * 60 * 1000; // 2 minutes

let newsCache: CacheEntry<any[]> | null = null;
const NEWS_TTL_MS = 30 * 60 * 1000; // 30 minutes

// ─── Market Overview ──────────────────────────────────────────────────────────
const SYMBOLS = ["^GSPC", "^IXIC", "NQ=F", "ES=F", "^GSPTSE", "^HSI", "HSI=F", "^N225", "NIY=F", "^FTSE", "GC=F", "CL=F"];

async function fetchOverviewData(): Promise<any[]> {
  const results = await Promise.all(SYMBOLS.map(async (symbol) => {
    try {
      const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`;
      const r = await fetch(url);
      if (!r.ok) return null;
      const j = await r.json() as any;
      return j.chart?.result?.[0] || null;
    } catch {
      return null;
    }
  }));

  return results.filter(Boolean).map((result: any) => {
    const meta = result.meta;
    if (!meta) return null;
    const price = meta.regularMarketPrice || 0;
    const prevClose = meta.chartPreviousClose || price;
    const change = price - prevClose;
    const changePct = prevClose ? (change / prevClose) * 100 : 0;
    return {
      symbol: meta.symbol,
      shortName: meta.shortName || meta.symbol,
      price,
      change,
      changePct,
      marketState: meta.marketState,
      regularMarketTime: meta.regularMarketTime,
      tradingPeriod: meta.currentTradingPeriod,
      timezone: meta.timezone,
      exchangeName: meta.exchangeName
    };
  }).filter(Boolean);
}

router.get("/overview", async (req, res) => {
  try {
    const now = Date.now();
    const forceRefresh = req.query.refresh === 'true';

    if (!forceRefresh && overviewCache && (now - overviewCache.fetchedAt) < OVERVIEW_TTL_MS) {
      res.json({ markets: overviewCache.data, cached: true });
      return;
    }

    const markets = await fetchOverviewData();
    overviewCache = { data: markets, fetchedAt: now };
    res.json({ markets, cached: false });
  } catch (error) {
    // Return stale cache on error rather than failing
    if (overviewCache) {
      res.json({ markets: overviewCache.data, cached: true, stale: true });
      return;
    }
    res.status(502).json({ error: (error as Error).message, markets: [] });
  }
});

// ─── Market News ──────────────────────────────────────────────────────────────
const RSS_FEEDS = [
  { url: 'https://feeds.a.dj.com/rss/RSSMarketsMain.xml', publisher: 'WSJ' },
  { url: 'https://www.ft.com/markets?format=rss', publisher: 'FT' },
  { url: 'https://rss.nytimes.com/services/xml/rss/nyt/Business.xml', publisher: 'NYT' },
  { url: 'https://www.theglobeandmail.com/arc/outboundfeeds/rss/category/business/', publisher: 'The Globe and Mail' },
  { url: 'https://www.economist.com/finance-and-economics/rss.xml', publisher: 'Economist' },
  { url: 'https://www.scmp.com/rss/91/feed', publisher: 'South China Morning Post' }
];

const PREFERRED_PUBLISHERS = [
  "bloomberg", "bnn bloomberg",
  "globe and mail", "the globe and mail",
  "nikkei asia",
  "south china morning post", "scmp",
];

const TOP_PUBLISHERS = [
  "wsj", "wall street journal",
  "ft", "ft.com", "financial times",
  "nyt", "new york times", "the new york times",
  "the economist", "economist"
];

function normalizePublisher(p: string) {
  if (!p) return "Unknown";
  const lower = p.toLowerCase();
  if (lower.includes("wsj") || lower.includes("wall street journal")) return "WSJ";
  if (lower === "ft" || lower === "ft.com" || lower.includes("financial times")) return "FT";
  if (lower.includes("nyt") || lower.includes("new york times")) return "NYT";
  if (lower.includes("economist")) return "Economist";
  if (lower.includes("globe and mail")) return "The Globe and Mail";
  if (lower.includes("scmp") || lower.includes("south china morning post")) return "South China Morning Post";
  return p;
}

function getPublisherScore(publisher: string) {
  if (!publisher) return 0;
  const p = publisher.toLowerCase();
  for (const top of TOP_PUBLISHERS) {
    if (p.includes(top) || top.includes(p)) return 2;
  }
  for (const preferred of PREFERRED_PUBLISHERS) {
    if (p.includes(preferred) || preferred.includes(p)) return 1;
  }
  return 0;
}

async function fetchNewsData(customFeeds?: { url: string, publisher: string }[]): Promise<any[]> {
  const rssParser = new Parser({
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' },
    timeout: 5000
  });
  const allNews: any[] = [];
  const rawFeeds = (customFeeds && Array.isArray(customFeeds) && customFeeds.length > 0) ? customFeeds : RSS_FEEDS;
  const feedsToUse = rawFeeds
    .filter((f) => f && typeof f === "object" && isSafeExternalFeedUrl(f.url))
    .slice(0, 25);

  const allowedNormalized = new Set(
    feedsToUse.map(feed => normalizePublisher(feed.publisher).toLowerCase())
  );

  // Fetch Yahoo Finance News
  try {
    const url = `https://query2.finance.yahoo.com/v1/finance/search?q=markets&newsCount=15`;
    const r = await fetch(url);
    if (r.ok) {
      const j = await r.json() as any;
      const yNews = (j.news || [])
        .map((n: any) => {
          const normPub = normalizePublisher(n.publisher);
          const matchedFeed = feedsToUse.find(feed => normalizePublisher(feed.publisher).toLowerCase() === normPub.toLowerCase());
          return {
            uuid: n.uuid,
            title: n.title,
            publisher: matchedFeed ? matchedFeed.publisher : normPub,
            link: n.link,
            providerPublishTime: n.providerPublishTime,
            snippet: n.summary || ''
          };
        })
        .filter((item: any) => allowedNormalized.has(normalizePublisher(item.publisher).toLowerCase()));
      allNews.push(...yNews);
    }
  } catch (e) {
    console.error("Yahoo News fetch error:", e);
  }

  // Fetch RSS Feeds in parallel
  await Promise.allSettled(feedsToUse.map(async (feed) => {
    try {
      const parsed = await rssParser.parseURL(feed.url);
      const items = parsed.items.slice(0, 10).map((item) => ({
        uuid: item.guid || item.id || item.link,
        title: item.title,
        publisher: feed.publisher, // Keep exact configured publisher name
        link: item.link,
        providerPublishTime: item.isoDate
          ? Math.floor(new Date(item.isoDate).getTime() / 1000)
          : Math.floor(Date.now() / 1000),
        snippet: item.contentSnippet || item.content || ''
      }));
      allNews.push(...items);
    } catch (e) {
      console.error(`RSS fetch error for ${feed.publisher}:`, e);
    }
  }));

  // Deduplicate by title
  const uniqueNewsMap = new Map();
  for (const item of allNews) {
    if (!uniqueNewsMap.has(item.title)) {
      uniqueNewsMap.set(item.title, item);
    }
  }
  const uniqueNews = Array.from(uniqueNewsMap.values());

  // Sort by publisher score then date
  uniqueNews.sort((a, b) => {
    const scoreA = getPublisherScore(a.publisher);
    const scoreB = getPublisherScore(b.publisher);
    if (scoreA !== scoreB) return scoreB - scoreA;
    return b.providerPublishTime - a.providerPublishTime;
  });

  return uniqueNews.slice(0, 100);
}

router.get("/news", async (req, res) => {
  try {
    const now = Date.now();
    const forceRefresh = req.query.refresh === 'true';
    let customFeeds;
    try {
      if (req.query.feeds) {
        customFeeds = JSON.parse(req.query.feeds as string);
      }
    } catch(e) {}

    const cacheKeyString = customFeeds ? JSON.stringify(customFeeds) : 'default';

    if (!forceRefresh && newsCache && (now - newsCache.fetchedAt) < NEWS_TTL_MS && (newsCache as any).feedHash === cacheKeyString) {
      res.json({ news: newsCache.data, cached: true });
      return;
    }

    const news = await fetchNewsData(customFeeds);
    newsCache = { data: news, fetchedAt: now, feedHash: cacheKeyString } as any;
    res.json({ news, cached: false });
  } catch (error) {
    if (newsCache) {
      res.json({ news: newsCache.data, cached: true, stale: true });
      return;
    }
    res.status(502).json({ error: (error as Error).message, news: [] });
  }
});

// ─── Symbol-specific news ─────────────────────────────────────────────────────
// Per-symbol cache: key = symbol, value = CacheEntry
const symbolNewsCache = new Map<string, CacheEntry<any[]>>();
const SYMBOL_NEWS_TTL_MS = 15 * 60 * 1000; // 15 minutes

router.get("/news/:symbol", async (req, res) => {
  try {
    const symbol = req.params.symbol;
    const now = Date.now();
    const cached = symbolNewsCache.get(symbol);

    if (cached && (now - cached.fetchedAt) < SYMBOL_NEWS_TTL_MS) {
      res.json({ news: cached.data, cached: true });
      return;
    }

    const rssParser = new Parser({ timeout: 5000 });
    const query = encodeURIComponent(`${symbol} stock`);
    const url = `https://news.google.com/rss/search?q=${query}&hl=en-US&gl=US&ceid=US:en`;
    
    const parsed = await rssParser.parseURL(url);
    const items = parsed.items.slice(0, 10).map((item) => ({
      uuid: item.guid || item.id || item.link,
      title: item.title,
      publisher: item.source || 'Google News',
      link: item.link,
      providerPublishTime: item.isoDate
        ? Math.floor(new Date(item.isoDate).getTime() / 1000)
        : Math.floor(Date.now() / 1000),
      snippet: item.contentSnippet || item.content || ''
    }));

    if (symbolNewsCache.size >= 200) {
      const oldestKey = symbolNewsCache.keys().next().value;
      if (oldestKey) symbolNewsCache.delete(oldestKey);
    }
    symbolNewsCache.set(symbol, { data: items, fetchedAt: now });
    res.json({ news: items, cached: false });
  } catch (error) {
    const cached = symbolNewsCache.get(req.params.symbol);
    if (cached) {
      res.json({ news: cached.data, cached: true, stale: true });
      return;
    }
    res.status(502).json({ error: (error as Error).message, news: [] });
  }
});

export default router;
