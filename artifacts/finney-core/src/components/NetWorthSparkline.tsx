import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ResponsiveContainer, AreaChart, Area, YAxis, Tooltip } from 'recharts';
import { formatCurrency } from '@/lib/csvUtils';
import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';

export type SparklinePeriod = '5d' | '15d' | '30d';

interface HoldingItem {
  accountId: string;
  securityId: string;
  shares: string | number;
}

interface SecurityItem {
  id: string;
  symbol: string;
  currency: string;
}

interface AccountItem {
  id: string;
  currency: string;
  portfolioId?: string | null;
}

export type ScrubPoint = {
  value: number;
  displayTime: string;
  time: string;
};

interface Props {
  holdings: HoldingItem[];
  securities: SecurityItem[];
  accounts: AccountItem[];
  excludedAccountIds?: string[];
  cashTotal: number;
  homeCurrency: string;
  currentNetWorth: number;
  usdCadRate: number | null;
  isBlurred?: boolean;
  onScrub?: (point: ScrubPoint | null) => void;
}

type SeriesPoint = { date: string; close: number };
type ChartApiResponse = { series: Record<string, SeriesPoint[]> };

function getInterval(period: SparklinePeriod): string {
  switch (period) {
    case '5d': return '15m';
    case '15d': return '1d';
    case '30d': return '1d';
  }
}

function closestPrice(series: SeriesPoint[] | undefined, targetTime: number): number | null {
  if (!series || series.length === 0) return null;
  let best = series[0]!;
  let bestDist = Math.abs(new Date(best.date).getTime() - targetTime);

  for (let i = 1; i < series.length; i++) {
    const pt = series[i]!;
    const dist = Math.abs(new Date(pt.date).getTime() - targetTime);
    if (dist < bestDist) {
      bestDist = dist;
      best = pt;
    }
  }
  return best.close;
}

export function NetWorthSparkline({
  holdings,
  securities,
  accounts,
  excludedAccountIds = [],
  cashTotal,
  homeCurrency,
  currentNetWorth,
  usdCadRate,
  isBlurred = false,
  onScrub
}: Props) {
  const [period, setPeriod] = useState<SparklinePeriod>('5d');
  const [chartData, setChartData] = useState<Array<{ time: string; value: number; displayTime: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const cacheRef = useRef<Record<string, Array<{ time: string; value: number; displayTime: string }>>>({});
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setIsScrubbing(false);
    onScrub?.(null);
  }, [period, onScrub]);

  // Active positions consolidated by symbol
  const positions = useMemo(() => {
    const excludedSet = new Set(excludedAccountIds);
    const accMap = new Map(accounts.map(a => [a.id, a]));
    const secMap = new Map(securities.map(s => [s.id, s]));

    const symMap = new Map<string, { symbol: string; shares: number; currency: string }>();

    for (const h of holdings) {
      if (excludedSet.has(h.accountId)) continue;
      const shares = Number(h.shares) || 0;
      if (shares <= 0) continue;

      const sec = secMap.get(h.securityId);
      const acc = accMap.get(h.accountId);
      if (!sec?.symbol) continue;

      const symbol = sec.symbol.toUpperCase();
      const currency = sec.currency || acc?.currency || 'USD';

      const existing = symMap.get(symbol);
      if (existing) {
        existing.shares += shares;
      } else {
        symMap.set(symbol, { symbol, shares, currency });
      }
    }

    return Array.from(symMap.values());
  }, [holdings, securities, accounts, excludedAccountIds]);

  useEffect(() => {
    if (positions.length === 0) {
      setChartData([{ time: 'Now', value: currentNetWorth, displayTime: 'Now' }]);
      return;
    }

    // Check cache
    const cacheKey = `${period}_${positions.map(p => `${p.symbol}:${p.shares}`).join('_')}_${cashTotal.toFixed(0)}`;
    if (cacheRef.current[cacheKey]) {
      setChartData(cacheRef.current[cacheKey]!);
      return;
    }

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const symbolsToFetch = Array.from(new Set([...positions.map(p => p.symbol), 'USDCAD=X']));
    const interval = getInterval(period);

    setLoading(true);

    fetch(
      `/api/chart?symbols=${encodeURIComponent(symbolsToFetch.join(','))}&period=${period}&interval=${interval}`,
      {
        signal: ctrl.signal,
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
        }
      }
    )
      .then(async (res) => {
        if (!res.ok) throw new Error('Chart fetch failed');
        const data = (await res.json()) as ChartApiResponse;
        const series = data.series || {};

        // Collect all timestamps
        const allTimestampsSet = new Set<number>();
        for (const s of Object.values(series)) {
          for (const pt of s) {
            const t = new Date(pt.date).getTime();
            if (!isNaN(t)) allTimestampsSet.add(t);
          }
        }

        const sortedTimestamps = Array.from(allTimestampsSet).sort((a, b) => a - b);
        if (sortedTimestamps.length === 0) {
          setChartData([{ time: 'Now', value: currentNetWorth, displayTime: 'Now' }]);
          setLoading(false);
          return;
        }

        const fallbackRate = usdCadRate || 1.35;
        const resultPoints: Array<{ time: string; value: number; displayTime: string }> = [];

        for (const ts of sortedTimestamps) {
          let total = cashTotal;
          const fxRate = closestPrice(series['USDCAD=X'], ts) || fallbackRate;

          for (const pos of positions) {
            const price = closestPrice(series[pos.symbol], ts);
            if (price !== null && price > 0) {
              let val = pos.shares * price;
              if (pos.currency === 'USD' && homeCurrency === 'CAD') {
                val *= fxRate;
              } else if (pos.currency === 'CAD' && homeCurrency === 'USD') {
                val /= fxRate;
              }
              total += val;
            }
          }

          const dateObj = new Date(ts);
          let displayTime = '';
          if (period === '5d') {
            displayTime = `${dateObj.toLocaleDateString([], { weekday: 'short' })} ${dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
          } else {
            displayTime = dateObj.toLocaleDateString([], { month: 'short', day: 'numeric' });
          }

          resultPoints.push({
            time: new Date(ts).toISOString(),
            value: Number(total.toFixed(2)),
            displayTime
          });
        }

        // Ensure current net worth is the latest point if plausible
        if (currentNetWorth > 0 && resultPoints.length > 0) {
          resultPoints[resultPoints.length - 1]!.value = Number(currentNetWorth.toFixed(2));
        }

        cacheRef.current[cacheKey] = resultPoints;
        setChartData(resultPoints);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          console.warn('Sparkline fetch error:', err);
          setLoading(false);
        }
      });

    return () => {
      ctrl.abort();
    };
  }, [period, positions, cashTotal, homeCurrency, currentNetWorth, usdCadRate]);

  // Compute trend metrics
  const { isPositive, pctChange } = useMemo(() => {
    if (chartData.length < 2) return { isPositive: true, pctChange: 0 };
    const first = chartData[0]!.value;
    const last = chartData[chartData.length - 1]!.value;
    const diff = last - first;
    const pct = first > 0 ? (diff / first) * 100 : 0;
    return {
      isPositive: diff >= 0,
      pctChange: pct
    };
  }, [chartData]);

  const strokeColor = isPositive ? '#34d399' : '#f87171';
  const gradientId = `sparklineGrad_${period}`;

  return (
    <div className="flex flex-col items-end gap-1.5 shrink-0 min-w-0">
      {/* Sparkline Graphic with Overlaid Percentage Badge (Aligned with Net Worth number) */}
      <div
        className={cn(
          "w-24 sm:w-28 h-8 sm:h-9 relative rounded overflow-hidden transition-all duration-300",
          isBlurred && "filter blur-md select-none pointer-events-none"
        )}
      >
        {loading && chartData.length === 0 ? (
          <div className="w-full h-full flex items-center justify-center bg-white/5 rounded">
            <Loader2 className="h-3.5 w-3.5 text-white/50 animate-spin" />
          </div>
        ) : chartData.length > 1 ? (
          <>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartData}
                margin={{ top: 2, right: 2, left: 2, bottom: 2 }}
                onMouseMove={(e: any) => {
                  if (e && e.activePayload && e.activePayload.length > 0 && e.activePayload[0].payload) {
                    setIsScrubbing(true);
                    onScrub?.(e.activePayload[0].payload);
                  }
                }}
                onMouseLeave={() => {
                  setIsScrubbing(false);
                  onScrub?.(null);
                }}
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={strokeColor} stopOpacity={0.45} />
                    <stop offset="100%" stopColor={strokeColor} stopOpacity={0.05} />
                  </linearGradient>
                </defs>
                <YAxis domain={['dataMin', 'dataMax']} hide />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length && payload[0]) {
                      const data = payload[0].payload;
                      return (
                        <div className="bg-slate-900/90 text-white border border-slate-700/60 rounded px-2 py-1 text-[10px] shadow-lg backdrop-blur-md z-50 pointer-events-none font-mono">
                          <div className="text-slate-400 text-[9px]">{data.displayTime}</div>
                          <div className="font-bold text-white">
                            {formatCurrency(data.value, homeCurrency)}
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke={strokeColor}
                  strokeWidth={1.75}
                  fill={`url(#${gradientId})`}
                  isAnimationActive={false}
                  dot={false}
                />
              </AreaChart>
            </ResponsiveContainer>

            {/* Overlaid percentage change on top of sparkline with opacity (hidden when cursor scrubbing) */}
            <div
              className={cn(
                "absolute inset-0 flex items-center justify-center pointer-events-none transition-opacity duration-150",
                isScrubbing ? "opacity-0 invisible" : "opacity-100 visible"
              )}
            >
              <span
                className={cn(
                  "px-1.5 py-0.5 rounded text-[10px] font-mono font-bold leading-none select-none tracking-tight shadow-xs backdrop-blur-[2px]",
                  isPositive
                    ? "bg-emerald-950/70 text-emerald-300 border border-emerald-500/30"
                    : "bg-rose-950/70 text-rose-300 border border-rose-500/30"
                )}
              >
                {isPositive ? '+' : ''}{pctChange.toFixed(2)}%
              </span>
            </div>
          </>
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[10px] text-white/40 bg-white/5 rounded">
            —
          </div>
        )}
      </div>

      {/* Timeframe Selector Tabs (Placed Below Sparkline) */}
      <div className="flex items-center bg-black/20 backdrop-blur-md p-0.5 rounded-md text-[10px] font-semibold border border-white/10 shadow-2xs">
        {(['5d', '15d', '30d'] as const).map(tab => (
          <button
            key={tab}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPeriod(tab);
            }}
            className={cn(
              "px-1.5 py-0.5 rounded transition-all cursor-pointer uppercase font-mono leading-none select-none",
              period === tab
                ? "bg-white text-blue-900 shadow-xs font-bold"
                : "text-white/70 hover:text-white hover:bg-white/10"
            )}
          >
            {tab}
          </button>
        ))}
      </div>
    </div>
  );
}
