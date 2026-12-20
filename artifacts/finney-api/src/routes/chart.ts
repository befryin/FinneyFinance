import { Router, type IRouter } from "express";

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

// Map custom periods to Yahoo Finance API ranges
const YAHOO_RANGE_MAP: Record<string, string> = {
  "15d": "1mo",
  "30d": "1mo",
  "12mo": "1y",
  "3y": "5y",
  "20y": "max",
};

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
      signal: AbortSignal.timeout(8000),
    });
    const setCookie = fcRes.headers.get("set-cookie");
    if (setCookie) {
      cachedCookie = setCookie;
      cookieExpiry = now + 12 * 60 * 60 * 1000; // 12 hours
      return cachedCookie;
    }
  } catch {
    // ignore
  }
  return cachedCookie;
}

async function fetchSeries(
  symbol: string,
  period: string,
  interval: string,
): Promise<Array<{ date: string; close: number }>> {
  const yahooRange = YAHOO_RANGE_MAP[period] ?? period;
  const cookie = await getYahooCookie();

  const urls = [
    `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${yahooRange}`,
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${yahooRange}`,
  ];

  for (const url of urls) {
    try {
      const headers: Record<string, string> = {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept: "*/*",
      };
      if (cookie) {
        headers["Cookie"] = cookie;
      }
      const r = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
      if (!r.ok) continue;
      const j = (await r.json()) as ChartResp;
      const result = j.chart?.result?.[0];
      if (!result) continue;

      const timestamps = result.timestamp ?? [];
      const closes = result.indicators?.quote?.[0]?.close ?? [];

      const isIntraday = interval.endsWith("m") || interval.endsWith("h");
      const series: Array<{ date: string; close: number }> = [];
      for (let i = 0; i < timestamps.length; i++) {
        const ts = timestamps[i];
        const close = closes[i];
        if (
          ts &&
          close !== null &&
          close !== undefined &&
          isFinite(close) &&
          close > 0
        ) {
          const date = isIntraday
            ? new Date(ts * 1000).toISOString()
            : new Date(ts * 1000).toISOString().split("T")[0]!;
          series.push({ date, close });
        }
      }
      if (series.length > 0) return series;
    } catch {
      continue;
    }
  }
  return [];
}

const ALLOWED_PERIODS = new Set([
  "1d",
  "5d",
  "15d",
  "30d",
  "1mo",
  "3mo",
  "6mo",
  "1y",
  "12mo",
  "2y",
  "3y",
  "5y",
  "10y",
  "20y",
  "ytd",
]);
const ALLOWED_INTERVALS = new Set([
  "2m",
  "5m",
  "15m",
  "30m",
  "60m",
  "1h",
  "1d",
  "1wk",
  "1mo",
]);

router.get("/chart", async (req, res) => {
  const rawSymbols = (req.query["symbols"] as string | undefined) ?? "";
  const period = (req.query["period"] as string | undefined) ?? "1y";
  const interval = (req.query["interval"] as string | undefined) ?? "1mo";

  if (!ALLOWED_PERIODS.has(period) || !ALLOWED_INTERVALS.has(interval)) {
    res.status(400).json({ error: "Invalid period or interval" });
    return;
  }

  const symbols = rawSymbols
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 100);

  if (symbols.length === 0) {
    res.json({ series: {} });
    return;
  }

  const results = await Promise.all(
    symbols.map(async (symbol) => ({
      symbol,
      data: await fetchSeries(symbol, period, interval),
    })),
  );

  // For mapped periods (15d, 30d, 3y, 20y, ytd), trim series to the target time window
  const PERIOD_DAYS: Record<string, number> = {
    "15d": 15,
    "30d": 30,
    "3y": 1095,
    "20y": 7300,
  };
  const trimDays = PERIOD_DAYS[period];
  const ytdStart = new Date(new Date().getFullYear(), 0, 1)
    .toISOString()
    .split("T")[0]!;
  const cutoffDate = trimDays
    ? new Date(Date.now() - trimDays * 24 * 60 * 60 * 1000)
        .toISOString()
        .split("T")[0]!
    : period === "ytd"
      ? ytdStart
      : null;

  const series: Record<string, Array<{ date: string; close: number }>> = {};
  for (const { symbol, data } of results) {
    const trimmed = cutoffDate
      ? data.filter((d) => d.date >= cutoffDate)
      : data;
    if (trimmed.length > 0) series[symbol] = trimmed;
  }

  res.json({ series });
});

export default router;
