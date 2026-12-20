import { Router, type IRouter } from "express";
import { db, priceCache } from "@workspace/db";
import { eq, desc } from "drizzle-orm";

const router: IRouter = Router();

type ChartResult = {
  timestamp?: number[];
  indicators?: {
    quote?: Array<{ close?: (number | null)[] }>;
  };
};

type ChartResp = {
  chart?: { result?: ChartResult[] };
};

type DailyPoint = { tsMs: number; close: number };

const ALLOWED_PERIODS = new Set([
  "5d",
  "1mo",
  "3mo",
  "6mo",
  "ytd",
  "1y",
  "2y",
  "3y",
  "5y",
  "10y",
  "20y",
]);

const SERIES_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const MAX_CONCURRENT_YAHOO = 6;

const seriesCache = new Map<string, { points: DailyPoint[]; range: "5y" | "max"; fetchedAt: number }>();
const inFlightFetches = new Map<string, Promise<DailyPoint[]>>();

let cachedCookie = "";
let cookieExpiry = 0;

async function getYahooCookie(): Promise<string> {
  const now = Date.now();
  if (cachedCookie && now < cookieExpiry) return cachedCookie;

  try {
    const fcRes = await fetch("https://fc.yahoo.com", {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept: "*/*",
      },
    });
    const setCookie = fcRes.headers.get("set-cookie");
    if (setCookie) {
      cachedCookie = setCookie;
      cookieExpiry = now + 12 * 60 * 60 * 1000;
      return cachedCookie;
    }
  } catch {
    // ignore
  }
  return cachedCookie;
}

function getSymbolCandidates(symbol: string): string[] {
  const candidates = [symbol];
  const upper = symbol.toUpperCase();
  if (upper.endsWith(".TO")) {
    candidates.push(symbol.replace(/\.TO$/i, ".NE"));
    candidates.push(symbol.replace(/\.TO$/i, ".V"));
    candidates.push(symbol.replace(/\.TO$/i, ""));
  } else if (upper.endsWith(".NE")) {
    candidates.push(symbol.replace(/\.NE$/i, ".TO"));
  } else if (!symbol.includes(".") && !symbol.includes("=") && !symbol.startsWith("^")) {
    candidates.push(`${symbol}.TO`);
    candidates.push(`${symbol}.NE`);
    candidates.push(`${symbol}.V`);
  }
  return candidates;
}

async function fetchYahooSeriesSingle(sym: string, range: "5y" | "max"): Promise<DailyPoint[]> {
  const cookie = await getYahooCookie();
  const interval = range === "max" ? "1wk" : "1d";
  const urls = [
    `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${interval}&range=${range}`,
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${interval}&range=${range}`,
  ];

  for (const url of urls) {
    try {
      const headers: Record<string, string> = {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept: "*/*",
      };
      if (cookie) headers["Cookie"] = cookie;

      const r = await fetch(url, { headers });
      if (!r.ok) continue;
      const j = (await r.json()) as ChartResp;
      const result = j.chart?.result?.[0];
      const timestamps = result?.timestamp ?? [];
      const closes = result?.indicators?.quote?.[0]?.close ?? [];
      const points: DailyPoint[] = [];

      for (let i = 0; i < timestamps.length; i++) {
        const ts = timestamps[i];
        const c = closes[i];
        if (!ts || c === null || c === undefined || !isFinite(c) || c <= 0) continue;
        points.push({ tsMs: ts * 1000, close: c });
      }
      if (points.length > 0) return points;
    } catch {
      continue;
    }
  }
  return [];
}

async function getCachedSeries(symbol: string, needMax: boolean): Promise<DailyPoint[]> {
  const now = Date.now();
  const desiredRange: "5y" | "max" = needMax ? "max" : "5y";
  const cached = seriesCache.get(symbol);
  if (
    cached &&
    now - cached.fetchedAt < SERIES_CACHE_TTL_MS &&
    (!needMax || cached.range === "max")
  ) {
    return cached.points;
  }

  const inflightKey = `${symbol}:${desiredRange}`;
  const existing = inFlightFetches.get(inflightKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      for (const cand of getSymbolCandidates(symbol)) {
        const pts = await fetchYahooSeriesSingle(cand, desiredRange);
        if (pts.length > 0) {
          seriesCache.set(symbol, { points: pts, range: desiredRange, fetchedAt: Date.now() });
          return pts;
        }
      }
      // Cache empty result briefly (5 min) to avoid hammering Yahoo on delisted symbols
      seriesCache.set(symbol, {
        points: [],
        range: desiredRange,
        fetchedAt: Date.now() - SERIES_CACHE_TTL_MS + 5 * 60 * 1000,
      });
      return [];
    } finally {
      inFlightFetches.delete(inflightKey);
    }
  })();

  inFlightFetches.set(inflightKey, task);
  return task;
}

function getTargetTimestampMs(period: string | undefined, explicitDate: string | undefined): {
  targetMs: number;
  maxWindowDays: number;
  needMax: boolean;
} | null {
  const now = new Date();
  if (explicitDate) {
    const m = explicitDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    const targetMs = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const yearsAgo = (Date.now() - targetMs) / (1000 * 60 * 60 * 24 * 365);
    return {
      targetMs,
      maxWindowDays: yearsAgo > 4.5 ? 28 : 14,
      needMax: yearsAgo > 4.5,
    };
  }

  const p = period ?? "3mo";
  let targetDate: Date;
  let maxWindowDays = 14;
  let needMax = false;

  switch (p) {
    case "5d":
      targetDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 5);
      maxWindowDays = 10;
      break;
    case "1mo":
      targetDate = new Date(now.getFullYear(), now.getMonth() - 1, now.getDate());
      maxWindowDays = 14;
      break;
    case "3mo":
      targetDate = new Date(now.getFullYear(), now.getMonth() - 3, now.getDate());
      maxWindowDays = 14;
      break;
    case "6mo":
      targetDate = new Date(now.getFullYear(), now.getMonth() - 6, now.getDate());
      maxWindowDays = 14;
      break;
    case "ytd":
      // GIPS YTD starts from prior year-end close (Dec 31) / Jan 1
      targetDate = new Date(now.getFullYear(), 0, 1);
      maxWindowDays = 14;
      break;
    case "1y":
      targetDate = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate());
      maxWindowDays = 18;
      break;
    case "2y":
      targetDate = new Date(now.getFullYear() - 2, now.getMonth(), now.getDate());
      maxWindowDays = 21;
      break;
    case "3y":
      targetDate = new Date(now.getFullYear() - 3, now.getMonth(), now.getDate());
      maxWindowDays = 21;
      break;
    case "5y":
      targetDate = new Date(now.getFullYear() - 5, now.getMonth(), now.getDate());
      maxWindowDays = 25;
      needMax = true; // 5y range may start slightly after exact 5y-ago date; max ensures coverage
      break;
    case "10y":
      targetDate = new Date(now.getFullYear() - 10, now.getMonth(), now.getDate());
      maxWindowDays = 30;
      needMax = true;
      break;
    case "20y":
      targetDate = new Date(now.getFullYear() - 20, now.getMonth(), now.getDate());
      maxWindowDays = 35;
      needMax = true;
      break;
    default:
      return null;
  }

  const targetMs = Date.UTC(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate(),
  );
  return { targetMs, maxWindowDays, needMax };
}

/**
 * Picks the trading close nearest to targetMs (preferring closes on or just before targetMs)
 * strictly within maxWindowDays so newly listed securities do not fabricate ancient prices.
 */
function pickClosestPoint(
  points: DailyPoint[],
  targetMs: number,
  maxWindowDays: number,
): number | null {
  const maxDistMs = maxWindowDays * 24 * 60 * 60 * 1000;
  let bestClose: number | null = null;
  let bestScore = Infinity;

  for (const pt of points) {
    const diff = pt.tsMs - targetMs;
    const absDiff = Math.abs(diff);
    if (absDiff > maxDistMs) continue;
    // Slight preference for closes on or before targetMs (standard EOD valuation convention)
    const score = diff <= 0 ? absDiff : absDiff + 12 * 60 * 60 * 1000;
    if (score < bestScore) {
      bestScore = score;
      bestClose = pt.close;
    }
  }
  return bestClose;
}

/**
 * Fallback to SQLite price_cache table when Yahoo Finance is unavailable or rate-limited.
 */
async function lookupPriceCacheNearDate(
  symbol: string,
  targetMs: number,
  maxWindowDays: number,
): Promise<number | null> {
  try {
    const rows = await db
      .select({ date: priceCache.date, price: priceCache.price })
      .from(priceCache)
      .where(eq(priceCache.symbol, symbol))
      .orderBy(desc(priceCache.date));

    if (rows.length === 0) return null;

    const pts: DailyPoint[] = [];
    for (const r of rows) {
      if (r.price == null || !isFinite(r.price) || r.price <= 0) continue;
      const m = String(r.date).match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (!m) continue;
      pts.push({
        tsMs: Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])),
        close: Number(r.price),
      });
    }
    return pickClosestPoint(pts, targetMs, maxWindowDays);
  } catch {
    return null;
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await fn(items[idx]!);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

router.get("/history", async (req, res) => {
  const rawSymbols = (req.query["symbols"] as string | undefined) ?? "";
  const period = req.query["period"] as string | undefined;
  const explicitDate = req.query["date"] as string | undefined;

  if (!explicitDate && period && !ALLOWED_PERIODS.has(period)) {
    res.status(400).json({ error: "Invalid period" });
    return;
  }

  const target = getTargetTimestampMs(period, explicitDate);
  if (!target) {
    res.status(400).json({ error: "Invalid period or date" });
    return;
  }

  const symbols = Array.from(
    new Set(
      rawSymbols
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );

  if (symbols.length === 0) {
    res.json({ prices: {} });
    return;
  }

  const resolved = await runWithConcurrency(symbols, MAX_CONCURRENT_YAHOO, async (symbol) => {
    const points = await getCachedSeries(symbol, target.needMax);
    let startPrice = pickClosestPoint(points, target.targetMs, target.maxWindowDays);

    // Fallback to local SQLite price_cache if Yahoo failed or had no point near target date
    if (startPrice === null) {
      startPrice = await lookupPriceCacheNearDate(symbol, target.targetMs, target.maxWindowDays);
    }
    return { symbol, startPrice };
  });

  const prices: Record<string, number | null> = {};
  for (const { symbol, startPrice } of resolved) {
    prices[symbol] = startPrice;
  }

  res.json({ prices });
});

export default router;
