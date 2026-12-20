import { useState, useEffect, useRef } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer, ReferenceLine,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TrendingUp, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { apiFetch } from '@/lib/api';
import { convertCurrency } from '@workspace/finance-logic';

type SeriesPoint = { date: string; close: number };
type ChartApiResponse = { series: Record<string, SeriesPoint[]> };

export interface Position {
  symbol: string;
  shares: number;
  currency?: string;
}

export interface AllocationItem {
  name: string;
  value: number;
}

interface Props {
  positions: Position[];
  cashTotal: number;
  allocationData?: AllocationItem[];
  homeCurrency?: string;
  fallbackFxRate?: number;
}

type PeriodKey = '1mo' | '3mo' | '6mo' | '1y' | '3y' | '5y' | '10y' | '20y';

const BENCH_SYMBOLS = ['^GSPTSE', '^GSPC', 'VXUS', 'BND', 'VNQ', 'BTC-USD', 'VWO'];
const BENCH_LABELS: Record<string, string> = {
  '^GSPTSE': 'TSX Composite',
  '^GSPC': 'S&P 500',
};

type IndexedPoint = { ms: number; close: number };

function indexSeries(series: SeriesPoint[] | undefined): IndexedPoint[] {
  if (!series || series.length === 0) return [];
  const indexed: IndexedPoint[] = [];
  for (const p of series) {
    const ms = new Date(p.date).getTime();
    if (Number.isFinite(ms)) {
      indexed.push({ ms, close: p.close });
    }
  }
  indexed.sort((a, b) => a.ms - b.ms);
  return indexed;
}

/** O(log n) binary search for closest close price to targetMs */
function closestCloseIndexed(indexed: IndexedPoint[], targetMs: number): number | null {
  const n = indexed.length;
  if (n === 0 || !Number.isFinite(targetMs)) return null;
  if (targetMs <= indexed[0]!.ms) return indexed[0]!.close;
  if (targetMs >= indexed[n - 1]!.ms) return indexed[n - 1]!.close;

  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (indexed[mid]!.ms < targetMs) lo = mid + 1;
    else hi = mid;
  }
  const curr = indexed[lo]!;
  const prev = lo > 0 ? indexed[lo - 1]! : null;
  if (prev && Math.abs(prev.ms - targetMs) <= Math.abs(curr.ms - targetMs)) {
    return prev.close;
  }
  return curr.close;
}

function getIntervalForPeriod(p: PeriodKey): '1d' | '1wk' | '1mo' {
  if (p === '1mo' || p === '3mo') return '1d';
  if (p === '6mo' || p === '1y') return '1wk';
  return '1mo';
}

export function BenchmarkChart({ positions, cashTotal, allocationData, homeCurrency = 'CAD', fallbackFxRate = 1 }: Props) {
  const [period, setPeriod] = useState<PeriodKey>('1y');
  const [chartRows, setChartRows] = useState<Array<Record<string, number | string>>>([]);
  const [loading, setLoading] = useState(false);
  const [returns, setReturns] = useState<Record<string, number>>({});
  const [refreshKey, setRefreshKey] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    async function load() {
      const symbols = [...new Set(positions.map(p => p.symbol).filter(Boolean))];
      const allSymbols = [...new Set([...BENCH_SYMBOLS, ...symbols, 'USDCAD=X'])];

      setLoading(true);
      try {
        const interval = getIntervalForPeriod(period);
        const data = await apiFetch<ChartApiResponse>(
          `/chart?symbols=${encodeURIComponent(allSymbols.join(','))}&period=${period}&interval=${interval}`,
          { signal: ctrl.signal },
        );
        const series = data?.series || {};

        // Use TSX or S&P dates as baseline; fall back to any available benchmark series
        const baseSeries = series['^GSPTSE'] ?? series['^GSPC'] ?? series['SPY'] ?? Object.values(series)[0] ?? [];
        if (baseSeries.length === 0) {
          setLoading(false);
          return;
        }
        const dates = baseSeries.map(d => d.date);
        const dateMsList = dates.map(d => new Date(d).getTime());

        // Pre-index all series once for O(D * log N) binary search instead of O(D^2) scans
        const indexedSeries: Record<string, IndexedPoint[]> = {};
        for (const [sym, pts] of Object.entries(series)) {
          indexedSeries[sym] = indexSeries(pts);
        }

        // Portfolio value at each date (FX-converted to homeCurrency)
        const fxIndexed = indexedSeries['USDCAD=X'] ?? [];
        const portValues = dateMsList.map(targetMs => {
          const fxRate = closestCloseIndexed(fxIndexed, targetMs) ?? fallbackFxRate;
          let v = cashTotal;
          for (const pos of positions) {
            const c = closestCloseIndexed(indexedSeries[pos.symbol] ?? [], targetMs);
            if (c !== null) {
              const posCcy = pos.currency || (pos.symbol.endsWith('.TO') || pos.symbol.endsWith('.V') || pos.symbol.endsWith('.NE') ? 'CAD' : 'USD');
              v += convertCurrency(pos.shares * c, posCcy, homeCurrency, fxRate);
            }
          }
          return v;
        });

        // Calculate category weights from allocationData and cashTotal
        let totalVal = cashTotal;
        const categoryValues: Record<string, number> = {};
        if (allocationData) {
          for (const item of allocationData) {
            const lowerName = item.name.toLowerCase();
            categoryValues[lowerName] = (categoryValues[lowerName] || 0) + item.value;
            totalVal += item.value;
          }
        }

        const W_can = totalVal > 0 ? (categoryValues['canadian equity'] || 0) / totalVal : 0;
        const W_us = totalVal > 0 ? (categoryValues['us equity'] || 0) / totalVal : 0;
        const W_int = totalVal > 0 ? (categoryValues['international equity'] || 0) / totalVal : 0;
        const W_em = totalVal > 0 ? ((categoryValues['emerging markets'] || 0) + (categoryValues['emerging markets equity'] || 0)) / totalVal : 0;
        const W_fi = totalVal > 0 ? (categoryValues['fixed income'] || 0) / totalVal : 0;
        const W_re = totalVal > 0 ? (categoryValues['real estate'] || 0) / totalVal : 0;
        const W_crypto = totalVal > 0 ? (categoryValues['crypto'] || 0) / totalVal : 0;
        const W_flat = Math.max(0, 1.0 - (W_can + W_us + W_int + W_em + W_fi + W_re + W_crypto));

        const firstMs = dateMsList[0]!;
        const rawFirstPort = portValues.find(v => v > 0) ?? 0;
        const firstPort = rawFirstPort > 0 ? rawFirstPort : 1;
        const firstTsx = closestCloseIndexed(indexedSeries['^GSPTSE'] ?? [], firstMs) || 1;
        const firstSp = closestCloseIndexed(indexedSeries['^GSPC'] ?? [], firstMs) || 1;
        const firstVxus = closestCloseIndexed(indexedSeries['VXUS'] ?? [], firstMs) || 1;
        const firstBnd = closestCloseIndexed(indexedSeries['BND'] ?? [], firstMs) || 1;
        const firstVnq = closestCloseIndexed(indexedSeries['VNQ'] ?? [], firstMs) || 1;
        const firstBtc = closestCloseIndexed(indexedSeries['BTC-USD'] ?? [], firstMs) || 1;
        const firstVwo = closestCloseIndexed(indexedSeries['VWO'] ?? [], firstMs) || 1;

        const isShortDailyPeriod = period === '1mo' || period === '3mo';

        const rows = dates.map((date, i) => {
          const targetMs = dateMsList[i]!;
          const labelDate = isShortDailyPeriod ? date.slice(5, 10) : date.slice(0, 7);
          const row: Record<string, number | string> = { date: labelDate };
          const tsx = closestCloseIndexed(indexedSeries['^GSPTSE'] ?? [], targetMs);
          const sp = closestCloseIndexed(indexedSeries['^GSPC'] ?? [], targetMs);
          const port = portValues[i]!;

          if (tsx !== null) row['TSX Composite'] = parseFloat(((tsx / firstTsx) * 100).toFixed(2));
          if (sp !== null) row['S&P 500'] = parseFloat(((sp / firstSp) * 100).toFixed(2));
          if (rawFirstPort > 0) {
            row['Portfolio'] = parseFloat(((port / firstPort) * 100).toFixed(2));
          }

          // Calculate Custom Benchmark normalized value
          if (allocationData) {
            const vxusVal = closestCloseIndexed(indexedSeries['VXUS'] ?? [], targetMs);
            const bndVal = closestCloseIndexed(indexedSeries['BND'] ?? [], targetMs);
            const vnqVal = closestCloseIndexed(indexedSeries['VNQ'] ?? [], targetMs);
            const btcVal = closestCloseIndexed(indexedSeries['BTC-USD'] ?? [], targetMs);
            const vwoVal = closestCloseIndexed(indexedSeries['VWO'] ?? [], targetMs);

            const tsxNorm = tsx !== null ? (tsx / firstTsx) * 100 : 100;
            const spNorm = sp !== null ? (sp / firstSp) * 100 : 100;
            const vxusNorm = vxusVal !== null ? (vxusVal / firstVxus) * 100 : 100;
            const bndNorm = bndVal !== null ? (bndVal / firstBnd) * 100 : 100;
            const vnqNorm = vnqVal !== null ? (vnqVal / firstVnq) * 100 : 100;
            const btcNorm = btcVal !== null ? (btcVal / firstBtc) * 100 : 100;
            const vwoNorm = vwoVal !== null ? (vwoVal / firstVwo) * 100 : 100;

            const customBench = (
              W_can * tsxNorm +
              W_us * spNorm +
              W_int * vxusNorm +
              W_em * vwoNorm +
              W_fi * bndNorm +
              W_re * vnqNorm +
              W_crypto * btcNorm +
              W_flat * 100
            );
            row['Asset Mix Benchmark'] = parseFloat(customBench.toFixed(2));
          }

          return row;
        });

        // Trailing returns
        const lastRow = rows[rows.length - 1];
        const newReturns: Record<string, number> = {};
        if (lastRow) {
          if (lastRow['TSX Composite'] !== undefined) newReturns['TSX Composite'] = (lastRow['TSX Composite'] as number) - 100;
          if (lastRow['S&P 500'] !== undefined) newReturns['S&P 500'] = (lastRow['S&P 500'] as number) - 100;
          if (lastRow['Portfolio'] !== undefined) newReturns['Portfolio'] = (lastRow['Portfolio'] as number) - 100;
          if (allocationData && lastRow['Asset Mix Benchmark'] !== undefined) {
            newReturns['Asset Mix Benchmark'] = (lastRow['Asset Mix Benchmark'] as number) - 100;
          }
        }

        setChartRows(rows);
        setReturns(newReturns);
      } catch (e: unknown) {
        if ((e as Error)?.name === 'AbortError') return;
      } finally {
        setLoading(false);
      }
    }

    void load();
    return () => ctrl.abort();
  }, [period, positions, cashTotal, allocationData, homeCurrency, fallbackFxRate, refreshKey]);

  const periodLabels: Record<PeriodKey, string> = {
    '1mo': '1M',
    '3mo': '3M',
    '6mo': '6M',
    '1y': '1Y',
    '3y': '3Y',
    '5y': '5Y',
    '10y': '10Y',
    '20y': '20Y',
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-amber-500" />
            Benchmark Comparison (Price Return)
          </CardTitle>
          <div className="flex items-center gap-2">
            {/* Period selector */}
            <div className="flex gap-1 flex-wrap">
              {(['1mo', '3mo', '6mo', '1y', '3y', '5y', '10y', '20y'] as const).map(p => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  className={cn(
                    'px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer',
                    period === p
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:bg-muted/80',
                  )}
                >
                  {periodLabels[p]}
                </button>
              ))}
            </div>
            <Button
              variant="outline"
              size="icon"
              className="h-7 w-7 shrink-0"
              onClick={() => setRefreshKey(k => k + 1)}
              disabled={loading}
              title="Refresh Benchmark Data"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Normalized to 100 at period start · monthly closes · Index returns represent price return (excluding dividends)</p>
      </CardHeader>
      <CardContent>
        {/* Return badges */}
        {Object.keys(returns).length > 0 && (
          <div className="flex flex-wrap gap-2 mb-3">
            {[
              { key: 'Portfolio', color: 'text-amber-600 bg-amber-50 border-amber-200 dark:bg-amber-950/40 dark:border-amber-800/50 dark:text-amber-300' },
              { key: 'Asset Mix Benchmark', color: 'text-violet-700 bg-violet-50 border-violet-200 dark:bg-violet-950/40 dark:border-violet-800/50 dark:text-violet-300' },
              { key: 'TSX Composite', color: 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800/50 dark:text-emerald-300' },
              { key: 'S&P 500', color: 'text-blue-700 bg-blue-50 border-blue-200 dark:bg-blue-950/40 dark:border-blue-800/50 dark:text-blue-300' },
            ].map(({ key, color }) => {
              const r = returns[key];
              if (r === undefined) return null;
              return (
                <div key={key} className={cn('px-2 py-0.5 rounded text-xs font-semibold border', color)}>
                  {key}: {r >= 0 ? '+' : ''}{r.toFixed(1)}%
                </div>
              );
            })}
          </div>
        )}

        {loading ? (
          <div className="h-[220px] flex items-center justify-center">
            <div className="h-5 w-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        ) : chartRows.length === 0 ? (
          <div className="h-[220px] flex flex-col items-center justify-center gap-2 text-muted-foreground text-sm">
            <p>{positions.length === 0 ? 'Add holdings to compare portfolio performance' : 'Benchmark data unavailable'}</p>
            {positions.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRefreshKey(k => k + 1)}
                className="text-xs h-8"
              >
                <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                Retry Loading Benchmark
              </Button>
            )}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={chartRows} margin={{ left: -10, right: 8, top: 4, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="date" tick={{ fontSize: 9 }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
              <YAxis tick={{ fontSize: 9 }} tickLine={false} axisLine={false} domain={['auto', 'auto']} tickFormatter={v => `${v}`} />
              <ReferenceLine y={100} stroke="hsl(var(--border))" strokeDasharray="4 4" />
              <Tooltip
                contentStyle={{ fontSize: 11, borderRadius: 6 }}
                formatter={(v: number, name: string) => [`${v.toFixed(1)} (${v >= 100 ? '+' : ''}${(v - 100).toFixed(1)}%)`, name]}
              />
              <Legend iconType="circle" iconSize={7} wrapperStyle={{ fontSize: 10 }} />
              <Line type="monotone" dataKey="Portfolio" stroke="#f59e0b" strokeWidth={2.5} dot={false} activeDot={{ r: 3 }} />
              {allocationData && (
                <Line type="monotone" dataKey="Asset Mix Benchmark" stroke="#8b5cf6" strokeWidth={2} dot={false} activeDot={{ r: 3 }} strokeDasharray="4 2" />
              )}
              <Line type="monotone" dataKey="TSX Composite" stroke="#10b981" strokeWidth={1.5} dot={false} activeDot={{ r: 3 }} strokeDasharray="4 2" />
              <Line type="monotone" dataKey="S&P 500" stroke="#3b82f6" strokeWidth={1.5} dot={false} activeDot={{ r: 3 }} strokeDasharray="4 2" />
            </LineChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

