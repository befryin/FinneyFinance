import React, { useState, useEffect, useRef, useMemo } from "react";
import { ResponsiveContainer, AreaChart, Area, YAxis, Tooltip } from "recharts";
import { formatCurrency } from "@/lib/csvUtils";
import { cn } from "@/lib/utils";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import {
  Briefcase,
  Eye,
  EyeOff,
  Hash,
  RefreshCw,
  Loader2,
  TrendingUp,
  TrendingDown,
  LineChart,
} from "lucide-react";

export type SparklinePeriod =
  | "1d"
  | "5d"
  | "1mo"
  | "3mo"
  | "6mo"
  | "1y"
  | "ytd";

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
  todayChange?: number;
  todayChangePct?: number;
  usdCadRate: number | null;
  isBlurred?: boolean;
  onToggleBlur?: () => void;
  showFullNumbers?: boolean;
  onToggleShowFullNumbers?: () => void;
  onRefreshPrices?: () => void;
  isRefreshingPrices?: boolean;
  timeAgo?: string | null;
  onScrub?: (point: ScrubPoint | null) => void;
  className?: string;
}

type SeriesPoint = { date: string; close: number };
type ChartApiResponse = { series: Record<string, SeriesPoint[]> };

function getInterval(period: SparklinePeriod): string {
  switch (period) {
    case "1d":
      return "5m";
    case "5d":
      return "15m";
    case "1mo":
      return "1d";
    case "3mo":
      return "1d";
    case "6mo":
      return "1d";
    case "1y":
      return "1d";
    case "ytd":
      return "1d";
  }
}

function closestPrice(
  series: SeriesPoint[] | undefined,
  targetTime: number,
): number | null {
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
  todayChange = 0,
  todayChangePct = 0,
  usdCadRate,
  isBlurred = false,
  onToggleBlur,
  showFullNumbers = false,
  onToggleShowFullNumbers,
  onRefreshPrices,
  isRefreshingPrices = false,
  timeAgo,
  onScrub,
  className,
}: Props) {
  const [period, setPeriod] = useState<SparklinePeriod>("ytd");
  const [scrubPoint, setScrubPoint] = useState<ScrubPoint | null>(null);
  const [chartData, setChartData] = useState<
    Array<{ time: string; value: number; displayTime: string }>
  >([]);
  const [loading, setLoading] = useState(false);
  const cacheRef = useRef<
    Record<string, Array<{ time: string; value: number; displayTime: string }>>
  >({});
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setScrubPoint(null);
    onScrub?.(null);
  }, [period, onScrub]);

  const displayValue = scrubPoint ? scrubPoint.value : currentNetWorth;

  // Active positions consolidated by symbol
  const positions = useMemo(() => {
    const excludedSet = new Set(excludedAccountIds);
    const accMap = new Map(accounts.map((a) => [a.id, a]));
    const secMap = new Map(securities.map((s) => [s.id, s]));

    const symMap = new Map<
      string,
      { symbol: string; shares: number; currency: string }
    >();

    for (const h of holdings) {
      if (excludedSet.has(h.accountId)) continue;
      const shares = Number(h.shares) || 0;
      if (shares <= 0) continue;

      const sec = secMap.get(h.securityId);
      const acc = accMap.get(h.accountId);
      if (!sec?.symbol) continue;

      const symbol = sec.symbol.toUpperCase();
      const currency = sec.currency || acc?.currency || "USD";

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
      setChartData([
        { time: "Now", value: currentNetWorth, displayTime: "Now" },
      ]);
      return;
    }

    // Check cache
    const cacheKey = `${period}_${positions.map((p) => `${p.symbol}:${p.shares}`).join("_")}_${cashTotal.toFixed(0)}`;
    if (cacheRef.current[cacheKey]) {
      setChartData(cacheRef.current[cacheKey]!);
      return;
    }

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const symbolsToFetch = Array.from(
      new Set([...positions.map((p) => p.symbol), "USDCAD=X"]),
    );
    const interval = getInterval(period);

    setLoading(true);

    fetch(
      `/api/chart?symbols=${encodeURIComponent(symbolsToFetch.join(","))}&period=${period}&interval=${interval}`,
      {
        signal: ctrl.signal,
        headers: {
          Authorization: `Bearer ${localStorage.getItem("finney_token")}`,
        },
      },
    )
      .then(async (res) => {
        if (!res.ok) throw new Error("Chart fetch failed");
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

        const sortedTimestamps = Array.from(allTimestampsSet).sort(
          (a, b) => a - b,
        );
        if (sortedTimestamps.length === 0) {
          setChartData([
            { time: "Now", value: currentNetWorth, displayTime: "Now" },
          ]);
          setLoading(false);
          return;
        }

        const fallbackRate = usdCadRate || 1.35;
        const resultPoints: Array<{
          time: string;
          value: number;
          displayTime: string;
        }> = [];

        for (const ts of sortedTimestamps) {
          let total = cashTotal;
          const fxRate = closestPrice(series["USDCAD=X"], ts) || fallbackRate;

          for (const pos of positions) {
            const price = closestPrice(series[pos.symbol], ts);
            if (price !== null && price > 0) {
              let val = pos.shares * price;
              if (pos.currency === "USD" && homeCurrency === "CAD") {
                val *= fxRate;
              } else if (pos.currency === "CAD" && homeCurrency === "USD") {
                val /= fxRate;
              }
              total += val;
            }
          }

          const dateObj = new Date(ts);
          let displayTime = "";
          if (period === "1d") {
            displayTime = dateObj.toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });
          } else if (period === "5d") {
            displayTime = `${dateObj.toLocaleDateString([], { weekday: "short" })} ${dateObj.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
          } else {
            displayTime = dateObj.toLocaleDateString([], {
              month: "short",
              day: "numeric",
              year: "numeric",
            });
          }

          resultPoints.push({
            time: new Date(ts).toISOString(),
            value: Number(total.toFixed(2)),
            displayTime,
          });
        }

        // Ensure current net worth is the latest point if plausible
        if (currentNetWorth > 0 && resultPoints.length > 0) {
          resultPoints[resultPoints.length - 1]!.value = Number(
            currentNetWorth.toFixed(2),
          );
        }

        cacheRef.current[cacheKey] = resultPoints;
        setChartData(resultPoints);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          console.warn("Sparkline fetch error:", err);
          setLoading(false);
        }
      });

    return () => {
      ctrl.abort();
    };
  }, [period, positions, cashTotal, homeCurrency, currentNetWorth, usdCadRate]);

  // Compute trend metrics
  const { isPositive, diffAmount, pctChange } = useMemo(() => {
    if (chartData.length < 2)
      return { isPositive: true, diffAmount: 0, pctChange: 0 };
    const first = chartData[0]!.value;
    const last = chartData[chartData.length - 1]!.value;
    const diff = last - first;
    const pct = first > 0 ? (diff / first) * 100 : 0;
    return {
      isPositive: diff >= 0,
      diffAmount: diff,
      pctChange: pct,
    };
  }, [chartData]);

  const strokeColor = isPositive ? "#10b981" : "#f43f5e";
  const gradientId = `sparklineGrad_${period}`;

  return (
    <Card
      className={cn(
        "glass-card border border-border/60 overflow-hidden bg-card/60 backdrop-blur-md flex flex-col justify-between shadow-sm h-full",
        className,
      )}
    >
      <CardHeader className="p-4 sm:p-5 pb-2 space-y-3">
        {/* Top row: Title & Actions on left; Period Selector on right */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
              <Briefcase className="h-4 w-4" />
            </div>
            <CardTitle className="text-sm sm:text-base font-bold tracking-tight">
              Net Worth
            </CardTitle>

            <div className="flex items-center gap-1 ml-1">
              {onToggleBlur && (
                <button
                  type="button"
                  onClick={onToggleBlur}
                  className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors cursor-pointer"
                  title={isBlurred ? "Show Net Worth" : "Hide Net Worth"}
                >
                  {isBlurred ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
              {onToggleShowFullNumbers && (
                <button
                  type="button"
                  onClick={onToggleShowFullNumbers}
                  className={cn(
                    "p-1 rounded-md transition-colors cursor-pointer",
                    showFullNumbers
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
                  )}
                  title={
                    showFullNumbers
                      ? "Abbreviate number format"
                      : "Unabbreviate number format"
                  }
                >
                  <Hash className="h-3.5 w-3.5" />
                </button>
              )}
              {onRefreshPrices && (
                <button
                  type="button"
                  onClick={onRefreshPrices}
                  disabled={isRefreshingPrices}
                  className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors cursor-pointer disabled:opacity-50"
                  title={isRefreshingPrices ? "Refreshing..." : "Refresh Prices"}
                >
                  <RefreshCw
                    className={cn(
                      "h-3.5 w-3.5",
                      isRefreshingPrices && "animate-spin",
                    )}
                  />
                </button>
              )}
            </div>
          </div>

          {/* Period Selector Buttons: 1D, 5D, 1M, 3M, 6M, 12M, YTD */}
          <div className="flex items-center gap-0.5 bg-muted/60 p-0.5 rounded-lg border border-border/40 flex-wrap">
            {(["1d", "5d", "1mo", "3mo", "6mo", "1y", "ytd"] as const).map(
              (p) => {
                const label =
                  p === "1d"
                    ? "1 Day"
                    : p === "5d"
                      ? "5 Days"
                      : p === "1mo"
                        ? "1 Month"
                        : p === "3mo"
                          ? "3 Months"
                          : p === "6mo"
                            ? "6 Months"
                            : p === "1y"
                              ? "12 Months"
                              : "Year to Date";
                const shortLabel =
                  p === "1d"
                    ? "1D"
                    : p === "5d"
                      ? "5D"
                      : p === "1mo"
                        ? "1M"
                        : p === "3mo"
                          ? "3M"
                          : p === "6mo"
                            ? "6M"
                            : p === "1y"
                              ? "12M"
                              : "YTD";
                const isSelected = period === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPeriod(p)}
                    className={cn(
                      "px-2 py-0.5 text-[11px] font-semibold rounded-md transition-all cursor-pointer",
                      isSelected
                        ? "bg-primary text-primary-foreground shadow-xs font-bold"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
                    )}
                    title={label}
                  >
                    {shortLabel}
                  </button>
                );
              },
            )}
          </div>
        </div>

        {/* Hero Net Worth Balance & Return Badges */}
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 pt-0.5">
          <div className="min-w-0">
            <span
              className={cn(
                "text-2xl sm:text-3xl font-extrabold tracking-tight num transition-all duration-300 block truncate",
                isBlurred && "filter blur-md select-none pointer-events-none",
              )}
            >
              {formatCurrency(displayValue, homeCurrency)}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {scrubPoint ? (
              <>
                <span className="text-[10px] uppercase tracking-wider font-mono px-2 py-0.5 rounded-full bg-muted font-bold text-foreground">
                  {scrubPoint.displayTime}
                </span>
                <span
                  className={cn(
                    "text-xs font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1",
                    scrubPoint.value >= currentNetWorth
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                      : "bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/20",
                  )}
                >
                  <span>
                    {scrubPoint.value - currentNetWorth >= 0 ? "+" : ""}
                    {formatCurrency(
                      scrubPoint.value - currentNetWorth,
                      homeCurrency,
                    )}{" "}
                    vs now
                  </span>
                </span>
              </>
            ) : (
              <>
                {/* Period return badge */}
                <span
                  className={cn(
                    "text-xs font-bold px-2 py-0.5 rounded-md inline-flex items-center gap-1",
                    isPositive
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                      : "bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/20",
                    isBlurred && "filter blur-sm select-none",
                  )}
                >
                  {isPositive ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : (
                    <TrendingDown className="h-3 w-3" />
                  )}
                  <span>
                    {isPositive ? "+" : ""}
                    {formatCurrency(diffAmount, homeCurrency)} (
                    {isPositive ? "+" : ""}
                    {pctChange.toFixed(1)}%)
                  </span>
                </span>
                <span className="text-[11px] text-muted-foreground font-medium">
                  {period === "1d"
                    ? "Today"
                    : period === "5d"
                      ? "5D"
                      : period === "1mo"
                        ? "1M"
                        : period === "3mo"
                          ? "3M"
                          : period === "6mo"
                            ? "6M"
                            : period === "1y"
                              ? "12M"
                              : "YTD"}
                </span>

                {/* Additional Today's Change badge if viewing a longer period */}
                {period !== "1d" && Math.abs(todayChange) >= 0.01 && (
                  <span
                    className={cn(
                      "text-[11px] font-semibold px-2 py-0.5 rounded-md inline-flex items-center gap-1 border",
                      todayChange >= 0
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                        : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
                      isBlurred && "filter blur-sm select-none",
                    )}
                  >
                    <span>
                      {todayChange >= 0 ? "+" : ""}
                      {formatCurrency(todayChange, homeCurrency)} (
                      {todayChangePct >= 0 ? "+" : ""}
                      {todayChangePct.toFixed(1)}%) today
                    </span>
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-5 pt-1 pb-2 flex-1">
        <div
          className={cn(
            "h-[150px] sm:h-[165px] w-full relative",
            isBlurred && "filter blur-md select-none pointer-events-none",
          )}
        >
          {loading && chartData.length === 0 ? (
            <div className="w-full h-full flex items-center justify-center bg-muted/10 rounded-lg">
              <Loader2 className="h-5 w-5 text-muted-foreground animate-spin" />
            </div>
          ) : chartData.length > 1 ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartData}
                margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                onMouseMove={(e: any) => {
                  if (
                    e &&
                    e.activePayload &&
                    e.activePayload.length > 0 &&
                    e.activePayload[0].payload
                  ) {
                    const pt = e.activePayload[0].payload as ScrubPoint;
                    setScrubPoint(pt);
                    onScrub?.(pt);
                  }
                }}
                onMouseLeave={() => {
                  setScrubPoint(null);
                  onScrub?.(null);
                }}
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor={strokeColor}
                      stopOpacity={0.3}
                    />
                    <stop
                      offset="100%"
                      stopColor={strokeColor}
                      stopOpacity={0.02}
                    />
                  </linearGradient>
                </defs>
                <YAxis domain={["dataMin", "dataMax"]} hide />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length && payload[0]) {
                      const data = payload[0].payload;
                      return (
                        <div className="bg-background/95 border border-border p-2 rounded-md shadow-lg backdrop-blur-md text-xs font-mono">
                          <div className="text-muted-foreground text-[10px]">
                            {data.displayTime}
                          </div>
                          <div className="font-bold text-foreground">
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
                  strokeWidth={2}
                  fill={`url(#${gradientId})`}
                  isAnimationActive={false}
                  dot={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground">
              No historical data available
            </div>
          )}
        </div>
      </CardContent>

      <div className="border-t border-border/40 py-2.5 px-4 sm:px-5 text-[11px] text-muted-foreground flex items-center justify-between flex-wrap gap-2">
        <span>
          Investments + Bank Balances · {homeCurrency}
          {usdCadRate ? ` · 1 USD = ${usdCadRate.toFixed(4)} CAD` : ""}
        </span>
        {timeAgo && <span>Refreshed {timeAgo}</span>}
      </div>
    </Card>
  );
}
