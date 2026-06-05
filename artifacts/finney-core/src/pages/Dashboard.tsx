import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useAssetCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useAppSettings } from '../hooks/useFinanceData';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRefreshTimer } from '../hooks/useRefreshTimer';
import { db } from '@/lib/db';
import { formatCurrency, formatPercent } from '@/lib/csvUtils';
import { calculateDollarGainLoss, buildXirrFlows, buildXirrFlowsForPeriod, xirr } from '@workspace/finance-logic';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { TrendingUp, TrendingDown, RefreshCw, Calendar, ArrowRightLeft, Eye, EyeOff } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { refreshAllPrices, fetchQuotes, fetchHistoricalPrices } from '@/lib/marketData';
import { cn } from '@/lib/utils';
import { BenchmarkChart } from '@/components/BenchmarkChart';

const CHART_COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4', '#ec4899'];

type PeriodKey = '1mo' | '3mo' | '6mo' | '1y' | '3y' | '5y' | '10y' | '20y';
type HistMap = Record<string, number | null>;

const ALL_PERIODS: PeriodKey[] = ['1mo', '3mo', '6mo', '1y', '3y', '5y', '10y', '20y'];
const PERIOD_DAYS: Record<PeriodKey, number> = {
  '1mo': 30,
  '3mo': 91,
  '6mo': 182,
  '1y': 365,
  '3y': 1095,
  '5y': 1825,
  '10y': 3650,
  '20y': 7300,
};

export default function Dashboard() {
  const { timeAgo, updateRefreshTime } = useRefreshTimer();
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState<string | null>('all');
  const [isBlurred, setIsBlurred] = useState(() => {
    const remember = localStorage.getItem('finhub_remember_blur_state') === 'true';
    if (remember) {
      const saved = localStorage.getItem('finhub_hide_portfolio_values');
      return saved !== 'false';
    }
    return true;
  });

  const toggleBlur = () => {
    setIsBlurred(prev => {
      const nextVal = !prev;
      const remember = localStorage.getItem('finhub_remember_blur_state') === 'true';
      if (remember) {
        localStorage.setItem('finhub_hide_portfolio_values', String(nextVal));
      } else {
        localStorage.removeItem('finhub_hide_portfolio_values');
      }
      return nextVal;
    });
  };

  // FX state
  const [usdCadRate, setUsdCadRate] = useState<number | null>(null);
  const [fxAmount, setFxAmount] = useState('');
  const [fxDirection, setFxDirection] = useState<'CAD_TO_USD' | 'USD_TO_CAD'>('CAD_TO_USD');

  // Historical prices state
  const [histPrices, setHistPrices] = useState<Record<PeriodKey, HistMap>>(
    () => Object.fromEntries(ALL_PERIODS.map(p => [p, {}])) as Record<PeriodKey, HistMap>
  );
  const [histLoading, setHistLoading] = useState(false);

  const portfoliosQuery = usePortfolios();
  const accountsQuery = useAccounts();
  const holdingsQuery = useHoldings();
  const securitiesQuery = useSecurities();
  const assetCategoriesQuery = useAssetCategories();
  const pricesQuery = usePrices();
  const allTransactionsQuery = useTransactions('all');
  const appSettingsQuery = useAppSettings();

  const homeCurrency = appSettingsQuery.data?.homeCurrency || 'CAD';
  const contributionsQuery = useContributions();

  const portfolios = portfoliosQuery.data || [];
  const accounts = accountsQuery.data || [];
  const holdings = holdingsQuery.data || [];
  const securities = securitiesQuery.data || [];
  const assetCategories = assetCategoriesQuery.data || [];
  const prices = pricesQuery.data || [];
  const allTransactions = allTransactionsQuery.data || [];
  const contributions = contributionsQuery.data || [];

  const transactions = [...allTransactions].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 10);

  const activePort = portfolios.find(p => p.id === selectedPortfolioId);
  const isAll = selectedPortfolioId === 'all';
  
  const isLoading = portfoliosQuery.isLoading || accountsQuery.isLoading || holdingsQuery.isLoading || securitiesQuery.isLoading || assetCategoriesQuery.isLoading || pricesQuery.isLoading || allTransactionsQuery.isLoading;

  // Pre-compute basic totals and balances

  // Fetch USD/CAD rate once on mount
  useEffect(() => {
    fetchQuotes(['USDCAD=X']).then(qs => {
      const q = qs.find(x => x.symbol === 'USDCAD=X');
      if (q) setUsdCadRate(q.price);
    }).catch(() => {});
  }, []);

  const priceMap = new Map((prices || []).map(p => [p.symbol, p]));
  const securityMap = new Map((securities || []).map(s => [s.id, s]));
  const accountMap = new Map((accounts || []).map(a => [a.id, a]));

  const filteredAccounts = (accounts || []).filter(a =>
    selectedPortfolioId === 'all' || a.portfolioId === selectedPortfolioId
  );
  const filteredAccountIds = new Set(filteredAccounts.map(a => a.id));
  const filteredHoldings = (holdings || []).filter(h => filteredAccountIds.has(h.accountId));

  let totalBookValue = 0;
  let totalMarketValue = 0;
  let todayChange = 0;

  const holdingDetails = filteredHoldings.map(h => {
    const sec = securityMap.get(h.securityId);
    const acct = accountMap.get(h.accountId);
    const price = sec ? priceMap.get(sec.symbol) : null;
    
    const shares = Number(h.shares) || 0;
    const avgCost = Number(h.averageCost) || 0;
    const bookVal = (h.bookValue !== null && h.bookValue !== undefined && !isNaN(Number(h.bookValue))) ? Number(h.bookValue) : (shares * avgCost);
    let marketValue = bookVal;
    let dayChange = 0;
    const dayChangePct = price?.changePct ?? 0;
    
    if (price && sec && acct) {
      let rawMarketValue = shares * price.price;
      let rawDayChange = shares * price.change;
      const priceCcy = price.currency || sec.currency;
      
      // Convert to account currency first for gain calculation
      if (priceCcy === 'USD' && acct.currency === 'CAD') {
        rawMarketValue *= (usdCadRate || 1);
        rawDayChange *= (usdCadRate || 1);
      } else if (priceCcy === 'CAD' && acct.currency === 'USD') {
        rawMarketValue /= (usdCadRate || 1);
        rawDayChange /= (usdCadRate || 1);
      }
      marketValue = rawMarketValue;
      dayChange = rawDayChange;
    }
    
    const gain = marketValue - bookVal;
    const gainPct = bookVal > 0 ? (gain / bookVal) * 100 : 0;
    
    // Add to totals, converting everything to homeCurrency
      let baseBook = bookVal;
      let baseMarket = marketValue;
      let baseDayChange = dayChange;
      
      if (acct?.currency !== homeCurrency) {
        const rate = usdCadRate || 1;
        if (homeCurrency === 'CAD' && acct?.currency === 'USD') {
          baseBook *= rate; baseMarket *= rate; baseDayChange *= rate;
        } else if (homeCurrency === 'USD' && acct?.currency === 'CAD') {
          baseBook /= rate; baseMarket /= rate; baseDayChange /= rate;
        }
      }
      
      totalBookValue += baseBook;
      totalMarketValue += baseMarket;
      todayChange += baseDayChange;
    
    return { ...h, sec, price, marketValue, gain, gainPct, dayChange, dayChangePct };
  });

  let cashTotalCAD = 0;
  let cashTotalUSD = 0;
  filteredAccounts.forEach(a => {
    if (a.balances) {
      cashTotalCAD += (a.balances['CAD'] || 0);
      cashTotalUSD += (a.balances['USD'] || 0);
    }
  });
  
  let cashTotal = 0;
  if (homeCurrency === 'CAD') {
    cashTotal = cashTotalCAD + cashTotalUSD * (usdCadRate || 1);
  } else {
    cashTotal = cashTotalUSD + cashTotalCAD / (usdCadRate || 1);
  }
  
  const totalPortfolioValue = totalMarketValue + cashTotal;
  const { dollar: totalGain, percent: totalGainPct } = calculateDollarGainLoss(totalBookValue, totalMarketValue);

  // Money-Weighted Return (XIRR)
  const filteredTx = (allTransactions || []).filter(t => filteredAccountIds.has(t.accountId));
  const xirrFlows = buildXirrFlows(filteredTx, totalPortfolioValue);
  const mwr = xirr(xirrFlows);

  // Fetch historical prices whenever the tickers in view change
  const symbolList = holdingDetails.map(h => h.sec?.symbol).filter(Boolean).join(',');

  // Stable positions array for BenchmarkChart (avoids re-render loops)
  const sharesKey = filteredHoldings.map(h => h.shares).join(',');
  const positions = useMemo(() =>
    holdingDetails
      .filter(h => h.sec?.symbol && h.shares > 0)
      .map(h => ({ symbol: h.sec!.symbol, shares: h.shares })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [symbolList, sharesKey]
  );
  const loadHistoricalPrices = useCallback(async (symbols: string[]) => {
    if (symbols.length === 0) return;
    setHistLoading(true);
    const results = await Promise.all(
      ALL_PERIODS.map(async (p) => [p, await fetchHistoricalPrices(symbols, p)] as const)
    );
    setHistPrices(Object.fromEntries(results) as Record<PeriodKey, HistMap>);
    setHistLoading(false);
  }, []);

  useEffect(() => {
    const symbols = symbolList ? symbolList.split(',') : [];
    void loadHistoricalPrices(symbols);
  }, [symbolList, loadHistoricalPrices]);

  // Compute dollar change for a historical period
  function periodChange(histMap: HistMap): { dollar: number; pct: number; histValue: number } | null {
    if (Object.keys(histMap).length === 0) return null;
    let histValue = cashTotal; // cash unchanged
    let hasPrices = false;
    for (const h of filteredHoldings) {
      const sec = securityMap.get(h.securityId);
      const shares = Number(h.shares) || 0;
      const avgCost = Number(h.averageCost) || 0;
      const bv = (h.bookValue !== null && h.bookValue !== undefined && !isNaN(Number(h.bookValue))) ? Number(h.bookValue) : (shares * avgCost);
      if (!sec) { histValue += bv; continue; }
      const hp = histMap[sec.symbol];
      const acct = accountMap.get(h.accountId);
      if (hp !== null && hp !== undefined) {
        let val = shares * hp;
        // Convert to account currency
        const priceCcy = sec.currency; // Approximate past currency
        if (priceCcy === 'USD' && acct?.currency === 'CAD') val *= (usdCadRate || 1);
        const rate = usdCadRate || 1;
        if (acct?.currency !== homeCurrency) {
          if (homeCurrency === 'CAD' && acct?.currency === 'USD') val *= rate;
          else if (homeCurrency === 'USD' && acct?.currency === 'CAD') val /= rate;
        }
        histValue += val;
        hasPrices = true;
      } else {
        let fallback = bv;
        const rate = usdCadRate || 1;
        if (acct?.currency !== homeCurrency) {
          if (homeCurrency === 'CAD' && acct?.currency === 'USD') fallback *= rate;
          else if (homeCurrency === 'USD' && acct?.currency === 'CAD') fallback /= rate;
        }
        histValue += fallback;
      }
    }
    if (!hasPrices) return null;
    const dollar = totalPortfolioValue - histValue;
    const pct = histValue > 0 ? (dollar / histValue) * 100 : 0;
    return { dollar, pct, histValue };
  }

  const todayChangePct = (totalPortfolioValue - todayChange) > 0
    ? (todayChange / (totalPortfolioValue - todayChange)) * 100
    : 0;

  // Build changes with per-period XIRR
  const changes: Record<string, { dollar?: number | null; pct?: number | null; xirrPct?: number | null; loading: boolean }> = {
    '1d': { dollar: todayChange, pct: todayChangePct, loading: false },
  };
  for (const p of ALL_PERIODS) {
    const pc = periodChange(histPrices[p]);
    let xirrPct: number | null = null;
    if (pc && pc.histValue > 0) {
      const startDate = new Date(Date.now() - PERIOD_DAYS[p] * 24 * 60 * 60 * 1000);
      const flows = buildXirrFlowsForPeriod(filteredTx as any, startDate, pc.histValue, totalPortfolioValue);
      xirrPct = xirr(flows);
      if (xirrPct !== null) xirrPct = xirrPct * 100;
    }
    changes[p] = { dollar: pc?.dollar, pct: pc?.pct, xirrPct, loading: histLoading };
  }

  // Asset allocation by assetClass / assetAllocations
  const allocationMap = new Map<string, number>();
  const categoriesMap = new Map((assetCategories || []).map(c => [c.id, c.name]));
  
  for (const h of holdingDetails) {
    if (h.sec?.assetAllocations) {
       try {
         const parsed = JSON.parse(h.sec.assetAllocations);
         for (const alloc of parsed) {
           const catName = categoriesMap.get(alloc.categoryId) || alloc.categoryId;
           allocationMap.set(catName, (allocationMap.get(catName) || 0) + (h.marketValue * alloc.weight));
         }
       } catch {
         const cls = h.sec?.assetClass || 'Other';
         allocationMap.set(cls, (allocationMap.get(cls) || 0) + h.marketValue);
       }
    } else {
       const cls = h.sec?.assetClass || 'Other';
       allocationMap.set(cls, (allocationMap.get(cls) || 0) + h.marketValue);
    }
  }
  const allocationData = Array.from(allocationMap.entries()).map(([name, value]) => ({ name, value }));

  // Today's gainers / losers (sorted by today's % change)
  const withDayChange = holdingDetails.filter(h => h.price && h.shares > 0);
  const todayGainers = [...withDayChange].sort((a, b) => b.dayChangePct - a.dayChangePct).filter(h => h.dayChangePct > 0);
  const todayLosers = [...withDayChange].sort((a, b) => a.dayChangePct - b.dayChangePct).filter(h => h.dayChangePct < 0);

  // Current year contributions
  const currentYear = new Date().getFullYear();
  const rrspContrib = (contributions || []).filter(c => c.type === 'RRSP' && c.year === currentYear).reduce((s, c) => s + c.amount, 0);
  const tfsaContrib = (contributions || []).filter(c => c.type === 'TFSA' && c.year === currentYear).reduce((s, c) => s + c.amount, 0);

  async function handleRefreshPrices() {
    setRefreshing(true);
    try {
      const allHoldings = await db.holdings.toArray();
      const allSecs = await db.securities.toArray();
      await refreshAllPrices(allHoldings, allSecs);
      // Also refresh FX rate
      const qs = await fetchQuotes(['USDCAD=X']);
      const q = qs.find(x => x.symbol === 'USDCAD=X');
      if (q) setUsdCadRate(q.price);
      // Reload historical
      const symbols = symbolList ? symbolList.split(',') : [];
      await loadHistoricalPrices(symbols);
    } finally {
      setRefreshing(false);
    }
  }

  const typeColors: Record<string, string> = {
    Buy: 'bg-blue-100 text-blue-700',
    Sell: 'bg-rose-100 text-rose-700',
    Dividend: 'bg-emerald-100 text-emerald-700',
    Interest: 'bg-emerald-100 text-emerald-700',
    Contribution: 'bg-violet-100 text-violet-700',
    Withdrawal: 'bg-orange-100 text-orange-700',
    Distribution: 'bg-amber-100 text-amber-700',
    'Return of Capital': 'bg-gray-100 text-gray-700',
    Fee: 'bg-red-100 text-red-700',
    default: 'bg-gray-100 text-gray-600',
  };

  // FX calculation
  const fxNum = parseFloat(fxAmount);
  const fxConverted = usdCadRate && isFinite(fxNum) && fxNum > 0
    ? fxDirection === 'USD_TO_CAD' ? fxNum * usdCadRate : fxNum / usdCadRate
    : null;

  if (isLoading) {
    return <div className="p-8 flex justify-center"><RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Dashboard</h1>
            <p className="text-muted-foreground text-sm mt-0.5">Portfolio overview as of today</p>
          </div>
          <button
            onClick={toggleBlur}
            className="p-1.5 hover:bg-muted rounded transition-colors text-muted-foreground hover:text-foreground focus:outline-none cursor-pointer flex items-center justify-center border border-border bg-background shadow-sm mt-1"
            title={isBlurred ? "Show Info" : "Hide Info"}
          >
            {isBlurred ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex gap-1 flex-wrap">
            {(portfolios || []).map(p => (
              <button
                key={p.id}
                onClick={() => setSelectedPortfolioId(p.id)}
                className={cn(
                  'px-3 py-1.5 rounded-md text-sm font-medium transition-colors',
                  selectedPortfolioId === p.id
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:bg-muted/80'
                )}
              >
                {p.name}
              </button>
            ))}
            <button
              onClick={() => setSelectedPortfolioId('all')}
              className={cn(
                'px-3 py-1.5 rounded-md text-sm font-medium transition-colors',
                selectedPortfolioId === 'all'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground hover:bg-muted/80'
              )}
            >
              All
            </button>
          </div>
          <Button variant="outline" size="sm" onClick={handleRefreshPrices} disabled={refreshing}>
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
            {refreshing ? 'Refreshing...' : 'Refresh Prices'}
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-5">
        <Card className="glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300">
          <CardContent className="p-5">
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Market Value <span className="normal-case font-normal opacity-60">({homeCurrency})</span></p>
            <p className={cn(
              "text-2xl font-extrabold tracking-tight num transition-all duration-300",
              isBlurred && "filter blur-md select-none pointer-events-none"
            )}>{formatCurrency(totalPortfolioValue, homeCurrency as "CAD" | "USD")}</p>
            <p className="text-xs text-muted-foreground mt-2 font-medium">incl. {formatCurrency(cashTotal, homeCurrency as "CAD" | "USD")} cash</p>
            {(cashTotalCAD !== 0 || cashTotalUSD !== 0) && (
              <div className="flex gap-2 mt-1 text-[10px] text-muted-foreground">
                {cashTotalCAD !== 0 && <span>CAD: {formatCurrency(cashTotalCAD)}</span>}
                {cashTotalUSD !== 0 && <span>USD: {formatCurrency(cashTotalUSD, 'USD')}</span>}
                {usdCadRate && <span className="ml-auto opacity-70">1 USD={usdCadRate.toFixed(4)}</span>}
              </div>
            )}
          </CardContent>
        </Card>
        <Card className="glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300">
          <CardContent className="p-5">
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Book Value</p>
            <p className={cn(
              "text-2xl font-extrabold tracking-tight num transition-all duration-300",
              isBlurred && "filter blur-md select-none pointer-events-none"
            )}>{formatCurrency(totalBookValue, homeCurrency as "CAD" | "USD")}</p>
            <p className="text-xs text-muted-foreground mt-2 font-medium">Adjusted cost base</p>
          </CardContent>
        </Card>
        <Card className={cn("glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300", totalGain >= 0 ? "bg-gradient-to-br from-emerald-500/5 to-emerald-600/5 border-emerald-500/20" : "bg-gradient-to-br from-rose-500/5 to-rose-600/5 border-rose-500/20")}>
          <CardContent className="p-5">
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Unrealized Gain</p>
            <p className={cn(
              'text-2xl font-extrabold tracking-tight num transition-all duration-300',
              isBlurred && 'filter blur-md select-none pointer-events-none',
              totalGain >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            )}>
              {totalGain >= 0 ? '+' : ''}{formatCurrency(totalGain, homeCurrency as "CAD" | "USD")}
            </p>
            <div className="flex items-center gap-1 mt-2">
              <div className={cn(
                "px-1.5 py-0.5 rounded text-[10px] font-bold num transition-all duration-300",
                isBlurred && "filter blur-md select-none pointer-events-none",
                totalGain >= 0 ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-400" : "bg-rose-500/20 text-rose-700 dark:text-rose-400"
              )}>
                {formatPercent(totalGainPct)}
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className={cn("glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300", todayChange >= 0 ? "bg-gradient-to-br from-emerald-500/5 to-emerald-600/5 border-emerald-500/20" : "bg-gradient-to-br from-rose-500/5 to-rose-600/5 border-rose-500/20")}>
          <CardContent className="p-5">
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Today's Change</p>
            <p className={cn('text-2xl font-extrabold tracking-tight num', todayChange >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
              {todayChange >= 0 ? '+' : ''}{formatCurrency(todayChange, homeCurrency as "CAD" | "USD")}
            </p>
            <div className="flex items-center gap-1 mt-2">
              <div className={cn("px-1.5 py-0.5 rounded text-[10px] font-bold num", todayChange >= 0 ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-400" : "bg-rose-500/20 text-rose-700 dark:text-rose-400")}>
                {todayChange >= 0 ? '+' : ''}{formatPercent(todayChangePct)}
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300">
          <CardContent className="p-5">
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">MWR (annualized)</p>
            <p className={cn('text-2xl font-extrabold tracking-tight num', mwr === null ? '' : mwr >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
              {mwr !== null ? formatPercent(mwr * 100) : '—'}
            </p>
            <p className="text-xs text-muted-foreground mt-2 font-medium">Money-weighted return</p>
          </CardContent>
        </Card>
      </div>

      {/* Period Change Cards */}
      <div>
        <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-4">Portfolio Performance</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-4">
          {([
            { label: '1 Day', key: '1d' },
            { label: '1 Month', key: '1mo' },
            { label: '3 Months', key: '3mo' },
            { label: '6 Months', key: '6mo' },
            { label: '1 Year', key: '1y' },
            { label: '3 Years', key: '3y' },
            { label: '5 Years', key: '5y' },
            { label: '10 Years', key: '10y' },
            { label: '20 Years', key: '20y' },
          ] as const).map(({ label, key }) => {
            const c = changes[key];
            const loading = key !== '1d' && histLoading;
            const hasData = c && c.dollar !== undefined && c.dollar !== null;
            const dollar = hasData ? (c.dollar as number) : 0;
            const pct = hasData ? (c.pct as number) : 0;
            const isPositive = dollar >= 0;
            return (
              <Card key={key} className={cn("glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300", hasData && isPositive ? "bg-gradient-to-br from-emerald-500/5 to-emerald-600/5 border-emerald-500/20" : hasData && !isPositive ? "bg-gradient-to-br from-rose-500/5 to-rose-600/5 border-rose-500/20" : "")}>
                <CardContent className="p-4 flex flex-col justify-between h-full min-h-[110px]">
                  <div>
                    <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">{label}</p>
                    {loading ? (
                      <div className="mt-2 space-y-2">
                        <div className="h-7 w-24 bg-muted animate-pulse rounded" />
                        <div className="h-4 w-16 bg-muted animate-pulse rounded" />
                      </div>
                    ) : hasData ? (
                      <>
                        <p className={cn('text-xl font-extrabold tracking-tight num', isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
                          {isPositive ? '+' : ''}{formatCurrency(dollar, homeCurrency as "CAD" | "USD")}
                        </p>
                        <div className="flex flex-col gap-1.5 mt-2">
                          <div className={cn("inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold num w-fit", isPositive ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-400" : "bg-rose-500/20 text-rose-700 dark:text-rose-400")}>
                            {isPositive ? <TrendingUp className="h-2.5 w-2.5 flex-shrink-0" /> : <TrendingDown className="h-2.5 w-2.5 flex-shrink-0" />}
                            {isPositive ? '+' : ''}{formatPercent(pct)}
                          </div>
                          {key !== '1d' && c.xirrPct !== null && c.xirrPct !== undefined && !isNaN(c.xirrPct) && (
                            <span className="text-[9px] text-muted-foreground font-semibold uppercase tracking-wider">
                              XIRR: {c.xirrPct >= 0 ? '+' : ''}{formatPercent(c.xirrPct)}
                            </span>
                          )}
                        </div>
                      </>
                    ) : (
                      <p className="text-xl font-extrabold mt-1 text-muted-foreground/50 tracking-tight">—</p>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Benchmark Comparison Chart */}
      <BenchmarkChart positions={positions} cashTotal={cashTotal} />

      {/* Middle row: allocation + contributions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Asset Allocation</CardTitle>
          </CardHeader>
          <CardContent>
            {allocationData.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie data={allocationData} cx="45%" cy="50%" outerRadius={90} dataKey="value" stroke="none">
                    {allocationData.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: number) => formatCurrency(v, homeCurrency as "CAD" | "USD")} contentStyle={{ fontSize: 12, borderRadius: 6 }} />
                  <Legend iconType="circle" iconSize={8} formatter={(v) => <span style={{ fontSize: 12 }}>{v}</span>} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[220px] flex items-center justify-center text-muted-foreground text-sm">
                No holdings data
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Calendar className="h-4 w-4" />
              {currentYear} Contributions
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between py-2 border-b border-border">
              <div>
                <p className="text-sm font-medium">RRSP</p>
                <p className="text-xs text-muted-foreground">Registered Retirement</p>
              </div>
              <p className="num text-sm font-semibold">{formatCurrency(rrspContrib, homeCurrency as "CAD" | "USD")}</p>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-border">
              <div>
                <p className="text-sm font-medium">TFSA</p>
                <p className="text-xs text-muted-foreground">Tax-Free Savings</p>
              </div>
              <p className="num text-sm font-semibold">{formatCurrency(tfsaContrib, homeCurrency as "CAD" | "USD")}</p>
            </div>
            <div className="pt-1">
              <p className="text-xs text-muted-foreground mb-2">Cash by Account</p>
              <div className="space-y-1">
                {filteredAccounts.map(a => (
                    <div key={a.id} className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground truncate max-w-[110px]">{a.name}</span>
                      <div className="flex flex-col items-end">
                        <span className="text-xs num">
                          {formatCurrency(
                            homeCurrency === 'CAD' 
                              ? (a.balances?.['CAD'] || 0) + (a.balances?.['USD'] || 0) * (usdCadRate || 1)
                              : (a.balances?.['USD'] || 0) + (a.balances?.['CAD'] || 0) / (usdCadRate || 1)
                            , homeCurrency
                          )}
                        </span>
                        {a.balances && Object.entries(a.balances).map(([curr, amt]) => (
                          amt !== 0 && <span key={curr} className="text-[9px] text-muted-foreground num">{formatCurrency(amt, curr as "CAD" | "USD")}</span>
                        ))}
                      </div>
                    </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Today's Gainers & Losers — full width */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-500" />
            Today's Market
          </CardTitle>
        </CardHeader>
        <CardContent>
          {withDayChange.length === 0 ? (
            <p className="text-muted-foreground text-sm py-4 text-center">Refresh prices to see today's movers</p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Gainers */}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-600 mb-2 flex items-center gap-1">
                  <TrendingUp className="h-3 w-3" /> Gainers
                </p>
                {todayGainers.length === 0
                  ? <p className="text-xs text-muted-foreground py-2">No gainers today</p>
                  : todayGainers.map(h => (
                    <div key={h.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-emerald-100 flex items-center justify-center flex-shrink-0">
                          <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{h.sec?.symbol || 'Unknown'}</p>
                          <p className="text-xs text-muted-foreground truncate max-w-[160px]">{h.sec?.name}</p>
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0 ml-2">
                        <p className="text-sm num font-semibold text-emerald-600">
                          +{formatCurrency(h.dayChange, homeCurrency as "CAD" | "USD")}
                        </p>
                        <p className="text-xs num text-emerald-500">
                          +{formatPercent(h.dayChangePct)} today
                        </p>
                      </div>
                    </div>
                  ))}
              </div>
              {/* Losers */}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-rose-600 mb-2 flex items-center gap-1">
                  <TrendingDown className="h-3 w-3" /> Losers
                </p>
                {todayLosers.length === 0
                  ? <p className="text-xs text-muted-foreground py-2">No losers today</p>
                  : todayLosers.map(h => (
                    <div key={h.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-rose-100 flex items-center justify-center flex-shrink-0">
                          <TrendingDown className="h-3.5 w-3.5 text-rose-600" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{h.sec?.symbol || 'Unknown'}</p>
                          <p className="text-xs text-muted-foreground truncate max-w-[160px]">{h.sec?.name}</p>
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0 ml-2">
                        <p className="text-sm num font-semibold text-rose-600">
                          {formatCurrency(h.dayChange, homeCurrency as "CAD" | "USD")}
                        </p>
                        <p className="text-xs num text-rose-500">
                          {formatPercent(h.dayChangePct)} today
                        </p>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Bottom row: Currency Converter + Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Currency Converter */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <ArrowRightLeft className="h-4 w-4" />
              Currency Converter
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Live rate */}
            <div className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2">
              <span className="text-xs text-muted-foreground font-medium">Live Rate</span>
              {usdCadRate ? (
                <div className="text-right">
                  <p className="text-sm font-semibold num">1 USD = {usdCadRate.toFixed(4)} CAD</p>
                  <p className="text-xs text-muted-foreground num">1 CAD = {(1 / usdCadRate).toFixed(4)} USD</p>
                </div>
              ) : (
                <div className="h-4 w-36 bg-muted animate-pulse rounded" />
              )}
            </div>
            {/* Direction toggle */}
            <div className="flex gap-2">
              <button
                onClick={() => setFxDirection('CAD_TO_USD')}
                className={cn(
                  'flex-1 py-1.5 rounded-md text-xs font-medium transition-colors border',
                  fxDirection === 'CAD_TO_USD'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-muted text-muted-foreground border-border hover:bg-muted/80'
                )}
              >
                CAD → USD
              </button>
              <button
                onClick={() => setFxDirection('USD_TO_CAD')}
                className={cn(
                  'flex-1 py-1.5 rounded-md text-xs font-medium transition-colors border',
                  fxDirection === 'USD_TO_CAD'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-muted text-muted-foreground border-border hover:bg-muted/80'
                )}
              >
                USD → CAD
              </button>
            </div>
            {/* Input */}
            <div className="space-y-2">
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-medium">
                  {fxDirection === 'CAD_TO_USD' ? 'CAD' : 'USD'}
                </span>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={fxAmount}
                  onChange={e => setFxAmount(e.target.value)}
                  className="pl-12 num"
                />
              </div>
              {/* Result */}
              <div className={cn(
                'rounded-lg border px-3 py-2.5 transition-colors',
                fxConverted !== null ? 'bg-emerald-50 border-emerald-200' : 'bg-muted/30 border-border'
              )}>
                <span className="text-xs text-muted-foreground font-medium block mb-0.5">
                  {fxDirection === 'CAD_TO_USD' ? 'USD' : 'CAD'}
                </span>
                <p className={cn('text-lg font-bold num', fxConverted !== null ? 'text-emerald-700' : 'text-muted-foreground')}>
                  {fxConverted !== null ? fxConverted.toFixed(2) : '—'}
                </p>
              </div>
            </div>
            {!usdCadRate && (
              <p className="text-xs text-muted-foreground text-center">
                Click Refresh Prices to load the live rate
              </p>
            )}
          </CardContent>
        </Card>

        {/* Recent Transactions */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Recent Transactions</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-0">
              {(transactions || []).length === 0 && (
                <p className="text-muted-foreground text-sm py-4 text-center">No transactions</p>
              )}
              {(transactions || []).map(t => {
                const sec = t.securityId ? securityMap.get(t.securityId) : null;
                const acct = accountMap.get(t.accountId);
                const colorClass = typeColors[t.type] || typeColors.default;
                return (
                  <div key={t.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge className={cn('text-xs px-1.5 py-0 font-medium border-0 flex-shrink-0', colorClass)}>
                        {t.type}
                      </Badge>
                      <div className="min-w-0">
                        <p className="text-xs font-medium truncate">{sec?.symbol || acct?.name || 'Cash'}</p>
                        <p className="text-xs text-muted-foreground">{t.date.split('T')[0]}</p>
                      </div>
                    </div>
                    <p className="text-xs num font-medium flex-shrink-0 ml-2">
                      {formatCurrency(t.amount, t.currency as "CAD" | "USD")}
                    </p>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

