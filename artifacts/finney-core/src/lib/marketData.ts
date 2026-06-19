import { db, type Holding, type Security, type PriceCache } from './db';

function apiUrl(path: string) {
  return `/api/${path}`;
}

export type Quote = { symbol: string; price: number; change: number; changePct: number; currency?: string; exchange?: string };

export type SearchResult = { symbol: string; shortname: string; exchange: string; type: string };

export async function searchSymbols(query: string): Promise<SearchResult[]> {
  if (!query.trim()) return [];
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
      headers: {
        'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
      }
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.results || [];
  } catch {
    return [];
  }
}

export async function fetchQuotes(symbols: string[], forceRefresh?: boolean): Promise<Quote[]> {
  if (symbols.length === 0) return [];
  try {
    const url = apiUrl(`quotes?symbols=${encodeURIComponent(symbols.join(','))}${forceRefresh ? '&refresh=true' : ''}`);
    const res = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
      }
    });
    if (!res.ok) throw new Error(`Quote fetch failed: ${res.status}`);
    const data = await res.json() as { quotes: Quote[] };
    return data.quotes;
  } catch (err) {
    console.warn('[marketData] API proxy unavailable, falling back to direct Yahoo Finance', err);
    return fetchQuotesDirect(symbols);
  }
}

async function fetchQuotesDirect(symbols: string[]): Promise<Quote[]> {
  const results: Quote[] = [];
  await Promise.allSettled(symbols.map(async (symbol) => {
    try {
      const r = await fetch(
        `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`,
      );
      if (!r.ok) return;
      const data = await r.json();
      const meta = data?.chart?.result?.[0]?.meta;
      if (!meta) return;
      const price = meta.regularMarketPrice ?? 0;
      const prev = meta.chartPreviousClose ?? price;
      results.push({ symbol, price, change: price - prev, changePct: prev ? (price - prev) / prev : 0, currency: meta.currency, exchange: meta.fullExchangeName || meta.exchangeName });
    } catch {
      // ignore
    }
  }));
  return results;
}

export async function fetchPrice(symbol: string): Promise<PriceCache | null> {
  try {
    const quotes = await fetchQuotes([symbol]);
    const q = quotes.find(x => x.symbol === symbol);
    if (!q) return null;

    const cacheEntry: PriceCache = {
      symbol,
      price: q.price,
      currency: (q.currency as 'CAD' | 'USD') || (symbol.endsWith('.TO') ? 'CAD' : 'USD'),
      change: q.change,
      changePct: q.changePct * 100,
      fetchedAt: new Date().toISOString(),
    };

    return cacheEntry;
  } catch (error) {
    console.error(`Failed to fetch price for ${symbol}`, error);
    return null;
  }
}

export async function refreshAllPrices(holdings: Holding[], securities: Security[], forceRefresh?: boolean) {
  const securityMap = new Map(securities.map(s => [s.id, s]));
  const tickersToFetch = new Set<string>();

  for (const holding of holdings) {
    const security = securityMap.get(holding.securityId);
    if (security && security.symbol && security.type !== 'Cash') {
      tickersToFetch.add(security.symbol);
    }
  }

  // Always fetch USD/CAD exchange rate for live conversions
  tickersToFetch.add('USDCAD=X');

  const symbols = Array.from(tickersToFetch);
  if (symbols.length === 0) return [];

  const quotes = await fetchQuotes(symbols, forceRefresh);
  const qMap = new Map(quotes.map(q => [q.symbol, q]));

  await Promise.allSettled(
    symbols.map(async (symbol) => {
      const q = qMap.get(symbol);
      if (!q) return;
      
      const sec = securities.find(s => s.symbol === symbol);
      if (sec && q.exchange && (!sec.exchange || sec.exchange === 'Unknown')) {
        await db.securities.update(sec.id, { exchange: q.exchange });
      }
    }),
  );
  return quotes;
}

export type HistoricalPrices = Record<string, number | null>;

export async function fetchHistoricalPrices(
  symbols: string[],
  period: '5d' | '1mo' | '3mo' | '6mo' | 'ytd' | '1y' | '3y' | '5y' | '10y' | '20y',
): Promise<HistoricalPrices> {
  if (symbols.length === 0) return {};
  try {
    const res = await fetch(
      apiUrl(`history?symbols=${encodeURIComponent(symbols.join(','))}&period=${period}`),
      {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
        }
      }
    );
    if (!res.ok) throw new Error(`History fetch failed: ${res.status}`);
    const data = await res.json() as { prices: HistoricalPrices };
    return data.prices;
  } catch {
    return {};
  }
}

export function inferAssetAllocations(symbol: string, type: string, categories: {id: string, name: string}[]) {
  const getCatId = (name: string) => categories.find(c => c.name === name)?.id || name;
  
  // Known All-in-One ETFs (Canadian)
  const allInOnes: Record<string, {name: string, weight: number}[]> = {
    'VEQT.TO': [{name: 'Canadian Equity', weight: 0.30}, {name: 'US Equity', weight: 0.45}, {name: 'International Equity', weight: 0.25}],
    'XEQT.TO': [{name: 'Canadian Equity', weight: 0.25}, {name: 'US Equity', weight: 0.45}, {name: 'International Equity', weight: 0.30}],
    'VGRO.TO': [{name: 'Canadian Equity', weight: 0.24}, {name: 'US Equity', weight: 0.36}, {name: 'International Equity', weight: 0.20}, {name: 'Fixed Income', weight: 0.20}],
    'XGRO.TO': [{name: 'Canadian Equity', weight: 0.20}, {name: 'US Equity', weight: 0.36}, {name: 'International Equity', weight: 0.24}, {name: 'Fixed Income', weight: 0.20}],
    'VBAL.TO': [{name: 'Canadian Equity', weight: 0.18}, {name: 'US Equity', weight: 0.27}, {name: 'International Equity', weight: 0.15}, {name: 'Fixed Income', weight: 0.40}],
    'XBAL.TO': [{name: 'Canadian Equity', weight: 0.15}, {name: 'US Equity', weight: 0.27}, {name: 'International Equity', weight: 0.18}, {name: 'Fixed Income', weight: 0.40}],
    'VCNS.TO': [{name: 'Canadian Equity', weight: 0.12}, {name: 'US Equity', weight: 0.18}, {name: 'International Equity', weight: 0.10}, {name: 'Fixed Income', weight: 0.60}],
    'XCNS.TO': [{name: 'Canadian Equity', weight: 0.10}, {name: 'US Equity', weight: 0.18}, {name: 'International Equity', weight: 0.12}, {name: 'Fixed Income', weight: 0.60}],
    'VCIP.TO': [{name: 'Canadian Equity', weight: 0.06}, {name: 'US Equity', weight: 0.09}, {name: 'International Equity', weight: 0.05}, {name: 'Fixed Income', weight: 0.80}],
  };
  
  if (allInOnes[symbol]) {
    return JSON.stringify(allInOnes[symbol].map(a => ({ categoryId: getCatId(a.name), weight: a.weight })));
  }
  
  // Basic heuristics for typical types
  if (type === 'Bond' || symbol.includes('BOND')) {
    return JSON.stringify([{ categoryId: getCatId('Fixed Income'), weight: 1.0 }]);
  }
  if (type === 'Crypto' || symbol.includes('BTC') || symbol.includes('ETH')) {
    return JSON.stringify([{ categoryId: getCatId('Crypto'), weight: 1.0 }]);
  }
  if (type === 'Real Estate' || symbol.includes('REIT')) {
    return JSON.stringify([{ categoryId: getCatId('Real Estate'), weight: 1.0 }]);
  }
  if (symbol.endsWith('.TO') || symbol.endsWith('.V')) {
    return JSON.stringify([{ categoryId: getCatId('Canadian Equity'), weight: 1.0 }]);
  }
  if (type === 'Stock' || type === 'ETF') {
    return JSON.stringify([{ categoryId: getCatId('US Equity'), weight: 1.0 }]);
  }
  
  // Fallback
  return JSON.stringify([{ categoryId: getCatId('Other'), weight: 1.0 }]);
}
