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

async function fetchChartDirectSingle(sym: string) {
  try {
    const r = await fetch(
      `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=1d`,
    );
    if (!r.ok) return null;
    const data = await r.json();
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

async function fetchQuotesDirect(symbols: string[]): Promise<Quote[]> {
  const results: Quote[] = [];
  await Promise.allSettled(symbols.map(async (symbol) => {
    let quote = await fetchChartDirectSingle(symbol);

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
        quote = await fetchChartDirectSingle(cand);
        if (quote) break;
      }
    }

    if (quote) {
      results.push({ symbol, ...quote });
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
      changePct: q.changePct,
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

export async function fetchHistoricalPricesForDate(
  symbols: string[],
  dateIso: string,
): Promise<HistoricalPrices> {
  if (symbols.length === 0 || !dateIso) return {};
  try {
    const res = await fetch(
      apiUrl(`history?symbols=${encodeURIComponent(symbols.join(','))}&date=${encodeURIComponent(dateIso)}`),
      {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
        }
      }
    );
    if (!res.ok) throw new Error(`History date fetch failed: ${res.status}`);
    const data = await res.json() as { prices: HistoricalPrices };
    return data.prices;
  } catch {
    return {};
  }
}

export function inferAssetAllocations(symbol: string, type: string, categories: {id: string, name: string}[]) {
  const getCatId = (name: string) => categories.find(c => c.name.toLowerCase() === name.toLowerCase())?.id || name;
  const cleanSym = symbol.toUpperCase().trim();
  
  // Known All-in-One ETFs (Canadian & Global)
  const allInOnes: Record<string, {name: string, weight: number}[]> = {
    // Vanguard Canada
    'VEQT.TO': [{name: 'Canadian Equity', weight: 0.30}, {name: 'US Equity', weight: 0.45}, {name: 'International Equity', weight: 0.25}],
    'VEQT': [{name: 'Canadian Equity', weight: 0.30}, {name: 'US Equity', weight: 0.45}, {name: 'International Equity', weight: 0.25}],
    'VGRO.TO': [{name: 'Canadian Equity', weight: 0.24}, {name: 'US Equity', weight: 0.36}, {name: 'International Equity', weight: 0.20}, {name: 'Fixed Income', weight: 0.20}],
    'VGRO': [{name: 'Canadian Equity', weight: 0.24}, {name: 'US Equity', weight: 0.36}, {name: 'International Equity', weight: 0.20}, {name: 'Fixed Income', weight: 0.20}],
    'VBAL.TO': [{name: 'Canadian Equity', weight: 0.18}, {name: 'US Equity', weight: 0.27}, {name: 'International Equity', weight: 0.15}, {name: 'Fixed Income', weight: 0.40}],
    'VBAL': [{name: 'Canadian Equity', weight: 0.18}, {name: 'US Equity', weight: 0.27}, {name: 'International Equity', weight: 0.15}, {name: 'Fixed Income', weight: 0.40}],
    'VCNS.TO': [{name: 'Canadian Equity', weight: 0.12}, {name: 'US Equity', weight: 0.18}, {name: 'International Equity', weight: 0.10}, {name: 'Fixed Income', weight: 0.60}],
    'VCNS': [{name: 'Canadian Equity', weight: 0.12}, {name: 'US Equity', weight: 0.18}, {name: 'International Equity', weight: 0.10}, {name: 'Fixed Income', weight: 0.60}],
    'VCIP.TO': [{name: 'Canadian Equity', weight: 0.06}, {name: 'US Equity', weight: 0.09}, {name: 'International Equity', weight: 0.05}, {name: 'Fixed Income', weight: 0.80}],
    'VCIP': [{name: 'Canadian Equity', weight: 0.06}, {name: 'US Equity', weight: 0.09}, {name: 'International Equity', weight: 0.05}, {name: 'Fixed Income', weight: 0.80}],

    // iShares Canada
    'XEQT.TO': [{name: 'Canadian Equity', weight: 0.25}, {name: 'US Equity', weight: 0.45}, {name: 'International Equity', weight: 0.30}],
    'XEQT': [{name: 'Canadian Equity', weight: 0.25}, {name: 'US Equity', weight: 0.45}, {name: 'International Equity', weight: 0.30}],
    'XGRO.TO': [{name: 'Canadian Equity', weight: 0.20}, {name: 'US Equity', weight: 0.36}, {name: 'International Equity', weight: 0.24}, {name: 'Fixed Income', weight: 0.20}],
    'XGRO': [{name: 'Canadian Equity', weight: 0.20}, {name: 'US Equity', weight: 0.36}, {name: 'International Equity', weight: 0.24}, {name: 'Fixed Income', weight: 0.20}],
    'XBAL.TO': [{name: 'Canadian Equity', weight: 0.15}, {name: 'US Equity', weight: 0.27}, {name: 'International Equity', weight: 0.18}, {name: 'Fixed Income', weight: 0.40}],
    'XBAL': [{name: 'Canadian Equity', weight: 0.15}, {name: 'US Equity', weight: 0.27}, {name: 'International Equity', weight: 0.18}, {name: 'Fixed Income', weight: 0.40}],
    'XCNS.TO': [{name: 'Canadian Equity', weight: 0.10}, {name: 'US Equity', weight: 0.18}, {name: 'International Equity', weight: 0.12}, {name: 'Fixed Income', weight: 0.60}],
    'XCNS': [{name: 'Canadian Equity', weight: 0.10}, {name: 'US Equity', weight: 0.18}, {name: 'International Equity', weight: 0.12}, {name: 'Fixed Income', weight: 0.60}],

    // Fidelity All-in-One ETFs (NEO / TSX)
    'FEQT.TO': [{name: 'Canadian Equity', weight: 0.14}, {name: 'US Equity', weight: 0.58}, {name: 'International Equity', weight: 0.28}],
    'FEQT.NE': [{name: 'Canadian Equity', weight: 0.14}, {name: 'US Equity', weight: 0.58}, {name: 'International Equity', weight: 0.28}],
    'FEQT': [{name: 'Canadian Equity', weight: 0.14}, {name: 'US Equity', weight: 0.58}, {name: 'International Equity', weight: 0.28}],
    'FGRO.TO': [{name: 'Canadian Equity', weight: 0.22}, {name: 'US Equity', weight: 0.47}, {name: 'International Equity', weight: 0.18}, {name: 'Fixed Income', weight: 0.13}],
    'FGRO.NE': [{name: 'Canadian Equity', weight: 0.22}, {name: 'US Equity', weight: 0.47}, {name: 'International Equity', weight: 0.18}, {name: 'Fixed Income', weight: 0.13}],
    'FGRO': [{name: 'Canadian Equity', weight: 0.22}, {name: 'US Equity', weight: 0.47}, {name: 'International Equity', weight: 0.18}, {name: 'Fixed Income', weight: 0.13}],
    'FBAL.TO': [{name: 'Canadian Equity', weight: 0.09}, {name: 'US Equity', weight: 0.35}, {name: 'International Equity', weight: 0.16}, {name: 'Fixed Income', weight: 0.40}],
    'FBAL.NE': [{name: 'Canadian Equity', weight: 0.09}, {name: 'US Equity', weight: 0.35}, {name: 'International Equity', weight: 0.16}, {name: 'Fixed Income', weight: 0.40}],
    'FBAL': [{name: 'Canadian Equity', weight: 0.09}, {name: 'US Equity', weight: 0.35}, {name: 'International Equity', weight: 0.16}, {name: 'Fixed Income', weight: 0.40}],
    'FCNS.TO': [{name: 'Canadian Equity', weight: 0.06}, {name: 'US Equity', weight: 0.23}, {name: 'International Equity', weight: 0.11}, {name: 'Fixed Income', weight: 0.60}],
    'FCNS.NE': [{name: 'Canadian Equity', weight: 0.06}, {name: 'US Equity', weight: 0.23}, {name: 'International Equity', weight: 0.11}, {name: 'Fixed Income', weight: 0.60}],
    'FCNS': [{name: 'Canadian Equity', weight: 0.06}, {name: 'US Equity', weight: 0.23}, {name: 'International Equity', weight: 0.11}, {name: 'Fixed Income', weight: 0.60}],

    // Avantis CIBC All-in-One ETFs
    'CAGE.TO': [{name: 'Canadian Equity', weight: 0.29}, {name: 'US Equity', weight: 0.40}, {name: 'International Equity', weight: 0.31}],
    'CAGE.NE': [{name: 'Canadian Equity', weight: 0.29}, {name: 'US Equity', weight: 0.40}, {name: 'International Equity', weight: 0.31}],
    'CAGE': [{name: 'Canadian Equity', weight: 0.29}, {name: 'US Equity', weight: 0.40}, {name: 'International Equity', weight: 0.31}],
    'CAGR.TO': [{name: 'Canadian Equity', weight: 0.23}, {name: 'US Equity', weight: 0.32}, {name: 'International Equity', weight: 0.25}, {name: 'Fixed Income', weight: 0.20}],
    'CAGR.NE': [{name: 'Canadian Equity', weight: 0.23}, {name: 'US Equity', weight: 0.32}, {name: 'International Equity', weight: 0.25}, {name: 'Fixed Income', weight: 0.20}],
    'CAGR': [{name: 'Canadian Equity', weight: 0.23}, {name: 'US Equity', weight: 0.32}, {name: 'International Equity', weight: 0.25}, {name: 'Fixed Income', weight: 0.20}],
    'CABG.TO': [{name: 'Canadian Equity', weight: 0.17}, {name: 'US Equity', weight: 0.24}, {name: 'International Equity', weight: 0.19}, {name: 'Fixed Income', weight: 0.40}],
    'CABG.NE': [{name: 'Canadian Equity', weight: 0.17}, {name: 'US Equity', weight: 0.24}, {name: 'International Equity', weight: 0.19}, {name: 'Fixed Income', weight: 0.40}],
    'CABG': [{name: 'Canadian Equity', weight: 0.17}, {name: 'US Equity', weight: 0.24}, {name: 'International Equity', weight: 0.19}, {name: 'Fixed Income', weight: 0.40}],

    // BMO All-in-One ETFs
    'ZEQT.TO': [{name: 'Canadian Equity', weight: 0.25}, {name: 'US Equity', weight: 0.49}, {name: 'International Equity', weight: 0.26}],
    'ZEQT': [{name: 'Canadian Equity', weight: 0.25}, {name: 'US Equity', weight: 0.49}, {name: 'International Equity', weight: 0.26}],
    'ZGRO.TO': [{name: 'Canadian Equity', weight: 0.20}, {name: 'US Equity', weight: 0.40}, {name: 'International Equity', weight: 0.20}, {name: 'Fixed Income', weight: 0.20}],
    'ZGRO': [{name: 'Canadian Equity', weight: 0.20}, {name: 'US Equity', weight: 0.40}, {name: 'International Equity', weight: 0.20}, {name: 'Fixed Income', weight: 0.20}],
    'ZBAL.TO': [{name: 'Canadian Equity', weight: 0.15}, {name: 'US Equity', weight: 0.30}, {name: 'International Equity', weight: 0.15}, {name: 'Fixed Income', weight: 0.40}],
    'ZBAL': [{name: 'Canadian Equity', weight: 0.15}, {name: 'US Equity', weight: 0.30}, {name: 'International Equity', weight: 0.15}, {name: 'Fixed Income', weight: 0.40}],
    'ZCON.TO': [{name: 'Canadian Equity', weight: 0.10}, {name: 'US Equity', weight: 0.20}, {name: 'International Equity', weight: 0.10}, {name: 'Fixed Income', weight: 0.60}],
    'ZCON': [{name: 'Canadian Equity', weight: 0.10}, {name: 'US Equity', weight: 0.20}, {name: 'International Equity', weight: 0.10}, {name: 'Fixed Income', weight: 0.60}],

    // Global X / Horizons All-in-One ETFs
    'HEQT.TO': [{name: 'Canadian Equity', weight: 0.21}, {name: 'US Equity', weight: 0.45}, {name: 'International Equity', weight: 0.34}],
    'HEQT': [{name: 'Canadian Equity', weight: 0.21}, {name: 'US Equity', weight: 0.45}, {name: 'International Equity', weight: 0.34}],
    'HGRO.TO': [{name: 'Canadian Equity', weight: 0.20}, {name: 'US Equity', weight: 0.44}, {name: 'International Equity', weight: 0.20}, {name: 'Fixed Income', weight: 0.16}],
    'HGRO': [{name: 'Canadian Equity', weight: 0.20}, {name: 'US Equity', weight: 0.44}, {name: 'International Equity', weight: 0.20}, {name: 'Fixed Income', weight: 0.16}],
    'HBAL.TO': [{name: 'Canadian Equity', weight: 0.15}, {name: 'US Equity', weight: 0.33}, {name: 'International Equity', weight: 0.15}, {name: 'Fixed Income', weight: 0.37}],
    'HBAL': [{name: 'Canadian Equity', weight: 0.15}, {name: 'US Equity', weight: 0.33}, {name: 'International Equity', weight: 0.15}, {name: 'Fixed Income', weight: 0.37}],
  };
  
  if (allInOnes[cleanSym]) {
    return JSON.stringify(allInOnes[cleanSym].map(a => ({ categoryId: getCatId(a.name), weight: a.weight })));
  }
  
  // Basic heuristics for typical types
  if (type === 'Bond' || cleanSym.includes('BOND')) {
    return JSON.stringify([{ categoryId: getCatId('Fixed Income'), weight: 1.0 }]);
  }
  if (type === 'Crypto' || cleanSym.includes('BTC') || cleanSym.includes('ETH')) {
    return JSON.stringify([{ categoryId: getCatId('Crypto'), weight: 1.0 }]);
  }
  if (type === 'Real Estate' || cleanSym.includes('REIT')) {
    return JSON.stringify([{ categoryId: getCatId('Real Estate'), weight: 1.0 }]);
  }
  if (cleanSym.endsWith('.TO') || cleanSym.endsWith('.V') || cleanSym.endsWith('.NE')) {
    return JSON.stringify([{ categoryId: getCatId('Canadian Equity'), weight: 1.0 }]);
  }
  if (type === 'Stock' || type === 'ETF') {
    return JSON.stringify([{ categoryId: getCatId('US Equity'), weight: 1.0 }]);
  }
  
  // Fallback
  return JSON.stringify([{ categoryId: getCatId('Other'), weight: 1.0 }]);
}
