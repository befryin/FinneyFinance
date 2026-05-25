import { Router, type IRouter } from "express";
import Parser from "rss-parser";

const router: IRouter = Router();

const SYMBOLS = ["^GSPC", "^IXIC", "NQ=F", "ES=F", "^GSPTSE", "^HSI", "HSI=F", "^N225", "NIY=F", "^FTSE", "GC=F", "CL=F"];

router.get("/overview", async (req, res) => {
  try {
    const results = await Promise.all(SYMBOLS.map(async (symbol) => {
      try {
        const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`;
        const r = await fetch(url);
        if (!r.ok) return null;
        const j = await r.json();
        return j.chart?.result?.[0] || null;
      } catch {
        return null;
      }
    }));
    
    const parsedResults = results.filter(Boolean).map((result: any) => {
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

    res.json({ markets: parsedResults });
  } catch (error) {
    res.status(502).json({ error: (error as Error).message, markets: [] });
  }
});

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
  return p;
}

function getPublisherScore(publisher: string) {
  if (!publisher) return 0;
  const p = publisher.toLowerCase();
  for (const top of TOP_PUBLISHERS) {
    if (p.includes(top) || top.includes(p)) {
      return 2;
    }
  }
  for (const preferred of PREFERRED_PUBLISHERS) {
    if (p.includes(preferred) || preferred.includes(p)) {
      return 1;
    }
  }
  return 0;
}

router.get("/news", async (req, res) => {
  try {
    const rssParser = new Parser({ timeout: 5000 });
    const allNews: any[] = [];
    
    // Fetch Yahoo Finance News
    try {
      const url = `https://query2.finance.yahoo.com/v1/finance/search?q=markets&newsCount=15`;
      const r = await fetch(url);
      if (r.ok) {
        const j = await r.json();
        const yNews = (j.news || []).map((n: any) => ({
          uuid: n.uuid,
          title: n.title,
          publisher: normalizePublisher(n.publisher),
          link: n.link,
          providerPublishTime: n.providerPublishTime, // unix seconds
        }));
        allNews.push(...yNews);
      }
    } catch (e) {
      console.error("Yahoo News fetch error:", e);
    }
    
    // Fetch RSS Feeds
    await Promise.allSettled(RSS_FEEDS.map(async (feed) => {
      try {
        const parsed = await rssParser.parseURL(feed.url);
        // Take top 10 from each feed to prevent bloating
        const items = parsed.items.slice(0, 10).map((item) => ({
          uuid: item.guid || item.id || item.link,
          title: item.title,
          publisher: normalizePublisher(feed.publisher),
          link: item.link,
          providerPublishTime: item.isoDate ? Math.floor(new Date(item.isoDate).getTime() / 1000) : Math.floor(Date.now() / 1000)
        }));
        allNews.push(...items);
      } catch (e) {
        console.error(`RSS fetch error for ${feed.publisher}:`, e);
      }
    }));
    
    // Remove duplicates based on UUID or Title
    const uniqueNewsMap = new Map();
    for (const item of allNews) {
      if (!uniqueNewsMap.has(item.title)) {
        uniqueNewsMap.set(item.title, item);
      }
    }
    const uniqueNews = Array.from(uniqueNewsMap.values());
    
    // Sort
    uniqueNews.sort((a, b) => {
      const scoreA = getPublisherScore(a.publisher);
      const scoreB = getPublisherScore(b.publisher);
      
      if (scoreA !== scoreB) {
        return scoreB - scoreA; // Highest score first
      }
      
      // If same score, sort by date descending
      return b.providerPublishTime - a.providerPublishTime;
    });

    res.json({ news: uniqueNews.slice(0, 30) }); // Return top 30
  } catch (error) {
    res.status(502).json({ error: (error as Error).message, news: [] });
  }
});

router.get("/news/:symbol", async (req, res) => {
  try {
    const symbol = req.params.symbol;
    const rssParser = new Parser({ timeout: 5000 });
    const query = encodeURIComponent(`${symbol} stock`);
    const url = `https://news.google.com/rss/search?q=${query}&hl=en-US&gl=US&ceid=US:en`;
    
    const parsed = await rssParser.parseURL(url);
    const items = parsed.items.slice(0, 10).map((item) => ({
      uuid: item.guid || item.id || item.link,
      title: item.title,
      publisher: item.source || 'Google News',
      link: item.link,
      providerPublishTime: item.isoDate ? Math.floor(new Date(item.isoDate).getTime() / 1000) : Math.floor(Date.now() / 1000)
    }));

    res.json({ news: items });
  } catch (error) {
    res.status(502).json({ error: (error as Error).message, news: [] });
  }
});

export default router;
