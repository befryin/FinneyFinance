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

// Map our period names to Yahoo Finance API ranges
const PERIOD_TO_YAHOO_RANGE: Record<string, string> = {
  "5d": "5d",
  "1mo": "1mo",
  "3mo": "3mo",
  "6mo": "6mo",
  "ytd": "ytd",
  "1y": "1y",
  "2y": "2y",
  "3y": "5y",   // fetch 5y, then find close nearest to 3y ago
  "5y": "5y",
  "10y": "10y",
  "20y": "max",  // fetch all available data
};

// How many calendar days ago to look for the starting price
const PERIOD_DAYS: Record<string, number> = {
  "5d": 5,
  "1mo": 30,
  "3mo": 91,
  "6mo": 182,
  "ytd": 0, // Not used directly for date math if yahooRange === period
  "1y": 365,
  "2y": 730,
  "3y": 1095,
  "5y": 1825,
  "10y": 3650,
  "20y": 7300,
};

async function fetchStartPrice(symbol: string, period: string): Promise<number | null> {
  const yahooRange = PERIOD_TO_YAHOO_RANGE[period] ?? period;
  const targetDays = PERIOD_DAYS[period] ?? 365;
  const targetTs = Date.now() - targetDays * 24 * 60 * 60 * 1000;

  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${yahooRange}`;
    const r = await fetch(url, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; FinneyBot/1.0)" },
    });
    if (!r.ok) return null;
    const j = (await r.json()) as ChartResp;
    const result = j.chart?.result?.[0];
    const timestamps = result?.timestamp ?? [];
    const closes = result?.indicators?.quote?.[0]?.close ?? [];

    // For periods that exactly match Yahoo ranges, just return the first valid close
    if (yahooRange === period) {
      for (const c of closes) {
        if (c !== null && c !== undefined && isFinite(c) && c > 0) return c;
      }
      return null;
    }

    // For mapped periods (3y, 20y), find the close nearest to our target date
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < timestamps.length; i++) {
      const ts = timestamps[i];
      const c = closes[i];
      if (!ts || c === null || c === undefined || !isFinite(c) || c <= 0) continue;
      const dist = Math.abs(ts * 1000 - targetTs);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      return closes[bestIdx]!;
    }
    return null;
  } catch {
    return null;
  }
}

const ALLOWED_PERIODS = new Set(Object.keys(PERIOD_TO_YAHOO_RANGE));

router.get("/history", async (req, res) => {
  const rawSymbols = (req.query["symbols"] as string | undefined) ?? "";
  const period = (req.query["period"] as string | undefined) ?? "3mo";

  if (!ALLOWED_PERIODS.has(period)) {
    res.status(400).json({ error: "Invalid period" });
    return;
  }

  const symbols = rawSymbols
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (symbols.length === 0) {
    res.json({ prices: {} });
    return;
  }

  const results = await Promise.all(
    symbols.map(async (symbol) => ({
      symbol,
      startPrice: await fetchStartPrice(symbol, period),
    })),
  );

  const prices: Record<string, number | null> = {};
  for (const { symbol, startPrice } of results) {
    prices[symbol] = startPrice;
  }

  res.json({ prices });
});

export default router;

