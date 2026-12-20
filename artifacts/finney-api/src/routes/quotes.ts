import { Router, type IRouter } from "express";
import { db, appSettings, priceCache } from "@workspace/db";
import { desc, inArray } from "drizzle-orm";
import { safeFetch } from "../lib/domains";

const router: IRouter = Router();
const QUOTE_TIMEOUT_MS = 10000;

type YahooResult = {
  symbol: string;
  regularMarketPrice?: number;
  regularMarketChange?: number;
  regularMarketChangePercent?: number;
  currency?: string;
};

type YahooResp = {
  quoteResponse?: { result?: YahooResult[] };
};

async function fetchChartSingle(sym: string, baseUrl: string) {
  try {
    const url = `${baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'}chart/${encodeURIComponent(sym)}?interval=1d&range=1d`;
    const finalUrl = baseUrl.includes('query2.finance.yahoo.com/v8/finance') ? 
      `${baseUrl.replace('/chart/', '/chart')}/${encodeURIComponent(sym)}?interval=1d&range=1d` : url;
    
    const r = await safeFetch(finalUrl, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; FinneyBot/1.0)" },
      timeoutMs: QUOTE_TIMEOUT_MS,
      maxRedirects: 2,
    });
    if (!r.ok) return null;
    const data: any = await r.json();
    const meta = data?.chart?.result?.[0]?.meta;
    if (!meta || meta.regularMarketPrice == null) return null;
    const price = meta.regularMarketPrice ?? 0;
    const prev = meta.chartPreviousClose ?? price;
    return { 
      price, 
      change: price - prev, 
      changePct: prev ? ((price - prev) / prev) * 100 : 0,
      currency: meta.currency,
      exchange: meta.fullExchangeName || meta.exchangeName
    };
  } catch {
    return null;
  }
}

async function fetchYahoo(symbols: string[], baseUrl: string) {
  const results: any[] = [];
  await Promise.allSettled(symbols.map(async (symbol) => {
    let quote = await fetchChartSingle(symbol, baseUrl);
    
    // If not found, try alternative exchange suffix candidates (e.g. FEQT.TO -> FEQT.NE)
    if (!quote) {
      const candidates: string[] = [];
      const upper = symbol.toUpperCase();
      if (upper.endsWith('.TO')) {
        candidates.push(symbol.replace(/\.TO$/i, '.NE'));
        candidates.push(symbol.replace(/\.TO$/i, '.V'));
        candidates.push(symbol.replace(/\.TO$/i, ''));
      } else if (upper.endsWith('.NE')) {
        candidates.push(symbol.replace(/\.NE$/i, '.TO'));
      } else if (!symbol.includes('.')) {
        candidates.push(symbol + '.TO');
        candidates.push(symbol + '.NE');
        candidates.push(symbol + '.V');
      }

      for (const cand of candidates) {
        quote = await fetchChartSingle(cand, baseUrl);
        if (quote) break;
      }
    }

    if (quote) {
      results.push({
        symbol,
        ...quote
      });
    }
  }));
  return results;
}

async function fetchStooq(symbols: string[], baseUrl: string) {
  const results: Array<{ symbol: string; price: number; change: number; changePct: number }> = [];
  await Promise.all(
    symbols.map(async (s) => {
      const stooqSym = s.includes(".") ? s.toLowerCase() : `${s.toLowerCase()}.us`;
      try {
        const url = `${baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'}?s=${encodeURIComponent(stooqSym)}&f=sd2t2ohlcv&h&e=csv`;
        const finalUrl = baseUrl.includes('stooq.com/q/l') ? 
          `${baseUrl.replace('stooq.com/q/l/', 'stooq.com/q/l')}?s=${encodeURIComponent(stooqSym)}&f=sd2t2ohlcv&h&e=csv` : url;

        const r = await safeFetch(finalUrl, {
          timeoutMs: QUOTE_TIMEOUT_MS,
          maxRedirects: 2,
        });
        if (!r.ok) return;
        const t = await r.text();
        const lines = t.trim().split("\n");
        if (lines.length < 2) return;
        const cols = lines[1]!.split(",");
        const price = Number(cols[6]);
        if (!isFinite(price) || price === 0) return;
        results.push({ symbol: s, price, change: 0, changePct: 0 });
      } catch {
        // ignore individual failures
      }
    }),
  );
  return results;
}

// GET /api/prices/latest — returns only the most recent cached price row per symbol
router.get("/prices/latest", async (_req, res) => {
  try {
    const rows = await db
      .select()
      .from(priceCache)
      .orderBy(desc(priceCache.date), desc(priceCache.fetchedAt));

    const seen = new Set<string>();
    const latest: typeof rows = [];
    for (const row of rows) {
      if (!seen.has(row.symbol)) {
        seen.add(row.symbol);
        latest.push(row);
      }
    }

    res.json(latest);
  } catch (err) {
    console.error("Failed to fetch latest prices:", err);
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/quotes", async (req, res) => {
  const raw = (req.query["symbols"] as string | undefined) ?? "";
  const symbols = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (symbols.length === 0) {
    res.json({ quotes: [] });
    return;
  }
  try {
    let settings = await db.select().from(appSettings).limit(1);
    const set = settings.length > 0 ? settings[0] : null;
    const yUrl = set?.yahooFinanceUrl || "https://query2.finance.yahoo.com/v8/finance/chart/";
    const sUrl = set?.stooqUrl || "https://stooq.com/q/l/";

    const forceRefresh = req.query["refresh"] === "true";
    const now = new Date();
    const cacheValidTime = new Date(now.getTime() - 60 * 60 * 1000).toISOString(); // 1 hour

    // 1. Check cache (deduplicated to latest row per symbol)
    const cachedPrices = await db
      .select()
      .from(priceCache)
      .where(inArray(priceCache.symbol, symbols))
      .orderBy(desc(priceCache.date), desc(priceCache.fetchedAt));
    const latestBySymbol = new Map<string, (typeof cachedPrices)[number]>();
    for (const c of cachedPrices) {
      if (!latestBySymbol.has(c.symbol)) {
        latestBySymbol.set(c.symbol, c);
      }
    }
    const freshCache = forceRefresh
      ? []
      : Array.from(latestBySymbol.values()).filter(c => c.fetchedAt >= cacheValidTime);
    const freshSymbols = freshCache.map(c => c.symbol);

    const symbolsToFetch = symbols.filter(s => !freshSymbols.includes(s));
    let newQuotes: any[] = [];

    // 2. Fetch missing symbols
    if (symbolsToFetch.length > 0) {
      newQuotes = await fetchYahoo(symbolsToFetch, yUrl);
      if (newQuotes.length === 0) newQuotes = await fetchStooq(symbolsToFetch, sUrl);

      // Save new quotes to cache
      if (newQuotes.length > 0) {
        const todayStr = now.toISOString().split("T")[0];
        const cacheEntries = newQuotes.map(q => ({
          id: `${q.symbol}_${todayStr}`,
          symbol: q.symbol,
          date: todayStr,
          price: q.price,
          change: q.change,
          changePct: q.changePct,
          currency: q.currency || "USD",
          fetchedAt: now.toISOString(),
        }));
        // SQLite upsert
        for (const entry of cacheEntries) {
          await db.insert(priceCache).values(entry).onConflictDoUpdate({
            target: priceCache.id,
            set: entry
          });
        }
      }
    }

    // 3. Combine and return
    const allQuotes = [
      ...freshCache.map(c => ({
        symbol: c.symbol,
        price: c.price,
        change: c.change,
        changePct: c.changePct,
        currency: c.currency,
      })),
      ...newQuotes
    ];

    res.json({ quotes: allQuotes });
  } catch (err) {
    console.error("Quote fetch error:", err);
    try {
      const sUrl = "https://stooq.com/q/l/"; // Fallback
      const quotes = await fetchStooq(symbols, sUrl);
      res.json({ quotes });
    } catch (e2) {
      res.status(502).json({ quotes: [], error: (e2 as Error).message });
    }
  }
});

router.get("/search", async (req, res) => {
  const q = (req.query["q"] as string | undefined) ?? "";
  if (!q.trim()) {
    res.json({ results: [] });
    return;
  }
  try {
    let settings = await db.select().from(appSettings).limit(1);
    const set = settings.length > 0 ? settings[0] : null;
    const yUrl = set?.yahooFinanceUrl || "https://query2.finance.yahoo.com/v8/finance/chart/";
    
    // Convert chart URL to search URL
    const searchUrlBase = yUrl.replace('/v8/finance/chart', '/v1/finance/search').replace(/\/$/, '');
    const url = `${searchUrlBase}?q=${encodeURIComponent(q.trim())}`;
    
    const r = await safeFetch(url, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; FinneyBot/1.0)" },
      timeoutMs: QUOTE_TIMEOUT_MS,
      maxRedirects: 2,
    });
    if (!r.ok) throw new Error(`Yahoo ${r.status}`);
    const data: any = await r.json();
    const results = (data.quotes || [])
      .slice(0, 7)
      .map((q: any) => ({
        symbol: q.symbol,
        shortname: q.longname || q.shortname || "",
        exchange: q.exchDisp || q.exchange,
        type: q.quoteType,
      }));
    res.json({ results });
  } catch (e) {
    res.status(502).json({ results: [], error: (e as Error).message });
  }
});

export default router;
