import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useAssetCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useAppSettings } from '../hooks/useFinanceData';
import { useState, useEffect, useCallback, useMemo } from 'react';
import QueryErrorState from '@/components/QueryErrorState';
import { useAuth } from '../contexts/AuthContext';
import { useRefreshTimer } from '../hooks/useRefreshTimer';
import { db } from '@/lib/db';
import { formatCurrency, formatPercent } from '@/lib/csvUtils';
import { calculateDollarGainLoss, buildXirrFlows, buildXirrFlowsForPeriod, xirr } from '@workspace/finance-logic';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { TrendingUp, TrendingDown, RefreshCw, Calendar, ArrowRightLeft, Eye, EyeOff, Hash, AlertTriangle, ChevronDown, Clock } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useQueryClient } from '@tanstack/react-query';
import { refreshAllPrices, fetchQuotes, fetchHistoricalPrices } from '@/lib/marketData';
import { cn, isFutureDate } from '@/lib/utils';
import { usePortfolioBlur } from '../hooks/usePortfolioBlur';
import { usePrivacy } from '@/contexts/PrivacyContext';
import { MetricCardSkeleton, ChartSkeleton, TableSkeleton } from '@/components/skeletons/FintechSkeletons';
import { useToast } from '@/hooks/use-toast';
import { BenchmarkChart } from '@/components/BenchmarkChart';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useShowFullNumbers } from '@/hooks/useShowFullNumbers';

const CHART_COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4', '#ec4899'];

export default function Dashboard() {
  const { timeAgo, updateRefreshTime } = useRefreshTimer();
  const { toast } = useToast();
  const [showFullNumbers, setShowFullNumbers] = useShowFullNumbers();
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPortfolioIds, setSelectedPortfolioIds] = useState<string[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [selectedOwnerships, setSelectedOwnerships] = useState<string[]>([]);
  const { user } = useAuth();
  const { isMasked, toggleMasking } = usePrivacy();
  const isBlurred = isMasked;
  const toggleBlur = toggleMasking;

  // FX state
  const [usdCadRate, setUsdCadRate] = useState<number | null>(null);
  const [fxAmount, setFxAmount] = useState('');
  const [fxDirection, setFxDirection] = useState<'CAD_TO_USD' | 'USD_TO_CAD'>('CAD_TO_USD');

  // Donut chart hover telemetry
  const [hoveredAllocationSlice, setHoveredAllocationSlice] = useState<{ name: string; value: number; percent?: number } | null>(null);

  const queryClient = useQueryClient();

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

  const isLoading = portfoliosQuery.isLoading || accountsQuery.isLoading || holdingsQuery.isLoading || securitiesQuery.isLoading || assetCategoriesQuery.isLoading || pricesQuery.isLoading || allTransactionsQuery.isLoading;

  // Pre-compute basic totals and balances

  // Fetch USD/CAD rate once on mount
  useEffect(() => {
    fetchQuotes(['USDCAD=X']).then(qs => {
      const q = qs.find(x => x.symbol === 'USDCAD=X');
      if (q) setUsdCadRate(q.price);
    }).catch(() => {});
  }, []);

  const priceMap = useMemo(() => new Map((prices || []).map(p => [p.symbol, p])), [prices]);
  const securityMap = useMemo(() => new Map((securities || []).map(s => [s.id, s])), [securities]);
  const accountMap = useMemo(() => new Map((accounts || []).map(a => [a.id, a])), [accounts]);

  // Base investment accounts (excluding checking, savings, etc.)
  const investmentAccounts = useMemo(() => {
    return accounts.filter(a => !['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'].includes(a.type as string));
  }, [accounts]);

  // Accounts belonging to selected portfolios
  const accountsForSelectedPortfolios = useMemo(() => {
    if (selectedPortfolioIds.length === 0) return investmentAccounts;
    return investmentAccounts.filter(a => selectedPortfolioIds.includes(a.portfolioId || ''));
  }, [investmentAccounts, selectedPortfolioIds]);

  // Unique ownership values from base investment accounts
  const uniqueOwnerships = useMemo(() => {
    const set = new Set<string>();
    investmentAccounts.forEach(a => {
      if (a.ownership) set.add(a.ownership);
    });
    return Array.from(set).sort();
  }, [investmentAccounts]);

  // Accounts belonging to selected portfolios + selected ownerships
  const accountsForSelectedOwnerships = useMemo(() => {
    if (selectedOwnerships.length === 0) return accountsForSelectedPortfolios;
    return accountsForSelectedPortfolios.filter(a => selectedOwnerships.includes(a.ownership || 'Individual'));
  }, [accountsForSelectedPortfolios, selectedOwnerships]);

  // Final list of filtered accounts
  const filteredAccounts = useMemo(() => {
    if (selectedAccountIds.length === 0) return accountsForSelectedOwnerships;
    return accountsForSelectedOwnerships.filter(a => selectedAccountIds.includes(a.id));
  }, [accountsForSelectedOwnerships, selectedAccountIds]);

  const filteredAccountIds = useMemo(() => new Set(filteredAccounts.map(a => a.id)), [filteredAccounts]);
  const filteredHoldings = useMemo(() => (holdings || []).filter(h => filteredAccountIds.has(h.accountId)), [holdings, filteredAccountIds]);

  // Calculate totals and holding details
  const { holdingDetails, totalBookValue, totalMarketValue, todayChange } = useMemo(() => {
    let bookValSum = 0;
    let marketValSum = 0;
    let dayChangeSum = 0;
    const rate = usdCadRate || 1;

    const details = filteredHoldings.map(h => {
      const sec = securityMap.get(h.securityId);
      const acct = accountMap.get(h.accountId);
      const price = sec ? priceMap.get(sec.symbol) : null;
      
      const shares = Number(h.shares) || 0;
      const avgCost = Number(h.averageCost) || 0;
      const bookVal = (h.bookValue !== null && h.bookValue !== undefined && !isNaN(Number(h.bookValue))) ? Number(h.bookValue) : (shares * avgCost);
      const bookCcy = sec?.currency || acct?.currency || 'CAD';

      let homeBookValue = bookVal;
      if (homeCurrency === 'CAD' && bookCcy === 'USD') homeBookValue *= rate;
      else if (homeCurrency === 'USD' && bookCcy === 'CAD') homeBookValue /= rate;

      let homeMarketValue = homeBookValue;
      let dayChange = 0;
      let dayChangePct = 0;
      
      if (price && sec && acct && price.price > 0) {
        const priceCcy = price.currency || sec.currency || acct.currency || 'CAD';
        let rawMarketValue = shares * price.price;
        let rawDayChange = shares * (price.change || 0);
        
        homeMarketValue = rawMarketValue;
        dayChange = rawDayChange;
        if (homeCurrency === 'CAD' && priceCcy === 'USD') {
          homeMarketValue *= rate;
          dayChange *= rate;
        } else if (homeCurrency === 'USD' && priceCcy === 'CAD') {
          homeMarketValue /= rate;
          dayChange /= rate;
        }

        if (price.change != null && !isNaN(price.change)) {
          const prevPrice = price.price - price.change;
          if (prevPrice > 0) {
            dayChangePct = (price.change / prevPrice) * 100;
          }
        } else if (price.changePct != null && !isNaN(price.changePct)) {
          dayChangePct = Math.abs(price.changePct) <= 1 && price.changePct !== 0
            ? price.changePct * 100
            : price.changePct;
        }
      }
      
      const gain = homeMarketValue - homeBookValue;
      const gainPct = homeBookValue > 0 ? (gain / homeBookValue) * 100 : 0;
      
      bookValSum += homeBookValue;
      marketValSum += homeMarketValue;
      dayChangeSum += dayChange;
      
      return { ...h, sec, price, marketValue: homeMarketValue, gain, gainPct, dayChange, dayChangePct };
    });

    return {
      holdingDetails: details,
      totalBookValue: bookValSum,
      totalMarketValue: marketValSum,
      todayChange: dayChangeSum
    };
  }, [filteredHoldings, securityMap, accountMap, priceMap, usdCadRate, homeCurrency]);

  const { cashTotal, cashTotalCAD, cashTotalUSD } = useMemo(() => {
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

    return { cashTotal, cashTotalCAD, cashTotalUSD };
  }, [filteredAccounts, homeCurrency, usdCadRate]);

  const totalPortfolioValue = useMemo(() => totalMarketValue + cashTotal, [totalMarketValue, cashTotal]);

  const { totalGain, totalGainPct } = useMemo(() => {
    const { dollar, percent } = calculateDollarGainLoss(totalBookValue, totalMarketValue);
    return { totalGain: dollar, totalGainPct: percent };
  }, [totalBookValue, totalMarketValue]);

  // Money-Weighted Return (XIRR)
  const filteredTx = useMemo(() => {
    return (allTransactions || []).filter(t => filteredAccountIds.has(t.accountId));
  }, [allTransactions, filteredAccountIds]);

  const xirrFlows = useMemo(() => buildXirrFlows(filteredTx, totalPortfolioValue), [filteredTx, totalPortfolioValue]);
  const mwr = useMemo(() => xirr(xirrFlows), [xirrFlows]);

  // Stable positions array for BenchmarkChart (avoids re-render loops)
  const positions = useMemo(() =>
    holdingDetails
      .filter(h => h.sec?.symbol && h.shares > 0)
      .map(h => ({ symbol: h.sec!.symbol, shares: h.shares })),
    [holdingDetails]
  );

  const todayChangePct = useMemo(() => {
    return (totalPortfolioValue - todayChange) > 0
      ? (todayChange / (totalPortfolioValue - todayChange)) * 100
      : 0;
  }, [totalPortfolioValue, todayChange]);

  // Calculate Total Capital Invested
  const totalCapitalInvested = useMemo(() => {
    let total = 0;
    for (const tx of filteredTx) {
      const typeLower = tx.type.toLowerCase();
      const isCAD = accountMap.get(tx.accountId)?.currency === 'CAD';
      const ccy = tx.currency || (isCAD ? 'CAD' : 'USD');
      let val = tx.amount || 0;
      if (ccy !== homeCurrency) val = homeCurrency === 'CAD' ? val * (usdCadRate || 1) : val / (usdCadRate || 1);

      if (['contribution', 'transfer in', 'deposit'].includes(typeLower)) {
        total += Math.abs(val);
      } else if (['withdrawal', 'transfer out'].includes(typeLower)) {
        total -= Math.abs(val);
      } else if (typeLower === 'cash') {
        total += val;
      }
    }
    return total;
  }, [filteredTx, accountMap, homeCurrency, usdCadRate]);

  // Asset allocation by assetClass / assetAllocations
  const { allocationData, totalAllocationValue } = useMemo(() => {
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
    const data = Array.from(allocationMap.entries()).map(([name, value]) => ({ name, value }));
    const totalVal = data.reduce((sum, item) => sum + item.value, 0);
    return { allocationData: data, totalAllocationValue: totalVal };
  }, [holdingDetails, assetCategories]);

  // Today's gainers / losers (sorted by today's % change)
  const withDayChange = useMemo(() => {
    return holdingDetails.filter(h => h.price && h.shares > 0);
  }, [holdingDetails]);

  const todayGainers = useMemo(() => {
    return [...withDayChange].sort((a, b) => b.dayChangePct - a.dayChangePct).filter(h => h.dayChangePct > 0);
  }, [withDayChange]);

  const todayLosers = useMemo(() => {
    return [...withDayChange].sort((a, b) => a.dayChangePct - b.dayChangePct).filter(h => h.dayChangePct < 0);
  }, [withDayChange]);

  // Current year contributions
  const currentYear = new Date().getFullYear();
  const { rrspContrib, tfsaContrib } = useMemo(() => {
    const rrspAccountIds = new Set(accounts.filter(a => a.type === 'RRSP').map(a => a.id));
    const tfsaAccountIds = new Set(accounts.filter(a => a.type === 'TFSA').map(a => a.id));

    // RRSP contributions (manual + tx-backed)
    const rrspManual = (contributions || []).filter(c => c.type === 'RRSP' && c.year === currentYear).reduce((s, c) => s + c.amount, 0);
    const rrspTx = (allTransactions || [])
      .filter(t => t.type === 'Contribution' && rrspAccountIds.has(t.accountId) && (parseInt(t.date.substring(0, 4)) || new Date(t.date).getFullYear()) === currentYear)
      .reduce((s, t) => s + t.amount, 0);
      
    // TFSA contributions (manual + tx-backed)
    const tfsaManual = (contributions || []).filter(c => c.type === 'TFSA' && c.year === currentYear).reduce((s, c) => s + c.amount, 0);
    const tfsaTx = (allTransactions || [])
      .filter(t => t.type === 'Contribution' && tfsaAccountIds.has(t.accountId) && (parseInt(t.date.substring(0, 4)) || new Date(t.date).getFullYear()) === currentYear)
      .reduce((s, t) => s + t.amount, 0);

    return {
      rrspContrib: rrspManual + rrspTx,
      tfsaContrib: tfsaManual + tfsaTx
    };
  }, [accounts, contributions, allTransactions, currentYear]);

  async function handleRefreshPrices() {
    updateRefreshTime();
    setRefreshing(true);
    try {
      const allHoldings = await db.holdings.toArray();
      const allSecs = await db.securities.toArray();
      await refreshAllPrices(allHoldings, allSecs, true);
      // Also refresh FX rate
      const qs = await fetchQuotes(['USDCAD=X'], true);
      const q = qs.find(x => x.symbol === 'USDCAD=X');
      if (q) setUsdCadRate(q.price);
      
      await queryClient.invalidateQueries({ queryKey: ["prices"] });
      toast({ title: "Prices refreshed successfully!" });
    } catch (e: any) {
      console.error("Failed to refresh prices:", e);
      toast({
        title: "Refresh failed",
        description: e.message || "An error occurred while refreshing prices.",
        variant: "destructive"
      });
    } finally {
      setRefreshing(false);
    }
  }

  const typeColors: Record<string, string> = {
    Buy: 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
    Sell: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
    Dividend: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
    Interest: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
    Contribution: 'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
    Withdrawal: 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300',
    Distribution: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    'Return of Capital': 'bg-gray-100 text-gray-700 dark:bg-slate-800 dark:text-slate-300',
    Fee: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300',
    default: 'bg-gray-100 text-gray-600 dark:bg-slate-800 dark:text-slate-400',
  };

  // FX calculation
  const fxNum = parseFloat(fxAmount);
  const fxConverted = usdCadRate && isFinite(fxNum) && fxNum > 0
    ? fxDirection === 'USD_TO_CAD' ? fxNum * usdCadRate : fxNum / usdCadRate
    : null;

  const getPortfoliosLabel = () => {
    if (selectedPortfolioIds.length === 0) return 'All Portfolios';
    if (selectedPortfolioIds.length === portfolios.length) return 'All Portfolios';
    if (selectedPortfolioIds.length > 2) return `Portfolios (${selectedPortfolioIds.length})`;
    return selectedPortfolioIds.map(id => portfolios.find(p => p.id === id)?.name || '').filter(Boolean).join(', ');
  };

  const getAccountsLabel = () => {
    if (selectedAccountIds.length === 0) return 'All Accounts';
    if (selectedAccountIds.length === accountsForSelectedOwnerships.length) return 'All Accounts';
    if (selectedAccountIds.length > 2) return `Accounts (${selectedAccountIds.length})`;
    return selectedAccountIds.map(id => accounts.find(a => a.id === id)?.name || '').filter(Boolean).join(', ');
  };

  const getOwnershipLabel = () => {
    if (selectedOwnerships.length === 0) return 'All Ownership';
    if (selectedOwnerships.length === uniqueOwnerships.length) return 'All Ownership';
    if (selectedOwnerships.length > 2) return `Ownership (${selectedOwnerships.length})`;
    return selectedOwnerships.join(', ');
  };

  const hasActiveFilters = selectedPortfolioIds.length > 0 || selectedAccountIds.length > 0 || selectedOwnerships.length > 0;

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <div className="h-7 w-36 bg-muted animate-pulse rounded" />
            <div className="h-4 w-28 bg-muted/60 animate-pulse rounded" />
          </div>
          <div className="h-9 w-32 bg-muted animate-pulse rounded-md" />
        </div>
        <MetricCardSkeleton count={6} />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ChartSkeleton height="h-72" />
          <ChartSkeleton height="h-72" />
        </div>
        <TableSkeleton rows={5} columns={6} />
      </div>
    );
  }

  const isError = portfoliosQuery.isError ||
                  accountsQuery.isError ||
                  holdingsQuery.isError ||
                  securitiesQuery.isError ||
                  assetCategoriesQuery.isError ||
                  pricesQuery.isError ||
                  allTransactionsQuery.isError;

  const handleRetry = () => {
    portfoliosQuery.refetch();
    accountsQuery.refetch();
    holdingsQuery.refetch();
    securitiesQuery.refetch();
    assetCategoriesQuery.refetch();
    pricesQuery.refetch();
    allTransactionsQuery.refetch();
  };

  if (isError) {
    return (
      <QueryErrorState
        title="Failed to Load Dashboard Data"
        onRetry={handleRetry}
      />
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-foreground">Dashboard</h1>
            <button
              onClick={toggleBlur}
              className="p-1 hover:bg-muted rounded transition-colors text-muted-foreground hover:text-foreground focus:outline-none cursor-pointer flex items-center justify-center border border-border bg-background shadow-xs shrink-0"
              title={isBlurred ? "Show Info" : "Hide Info"}
            >
              {isBlurred ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>

            <button
              onClick={() => setShowFullNumbers(!showFullNumbers)}
              className={cn(
                "p-1 hover:bg-muted rounded transition-colors focus:outline-none cursor-pointer flex items-center justify-center border shadow-xs shrink-0",
                showFullNumbers 
                  ? "bg-accent text-accent-foreground border-accent" 
                  : "text-muted-foreground hover:text-foreground border-border bg-background"
              )}
              title={showFullNumbers ? "Abbreviate number format" : "Unabbreviate number format"}
            >
              <Hash className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="text-muted-foreground text-sm">Portfolio Overview</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex gap-2 flex-wrap items-center">
            {/* Portfolios Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-9 justify-between text-left font-normal text-sm bg-background border-border text-foreground w-44">
                  <span className="truncate">{getPortfoliosLabel()}</span>
                  <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56" align="start">
                <DropdownMenuLabel>Select Portfolios</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={selectedPortfolioIds.length === 0}
                  onCheckedChange={() => setSelectedPortfolioIds([])}
                >
                  All Portfolios
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                {portfolios.map(p => {
                  const isChecked = selectedPortfolioIds.includes(p.id);
                  return (
                    <DropdownMenuCheckboxItem
                      key={p.id}
                      checked={isChecked}
                      onCheckedChange={(checked) => {
                        if (checked) {
                          setSelectedPortfolioIds(prev => [...prev, p.id]);
                        } else {
                          setSelectedPortfolioIds(prev => prev.filter(id => id !== p.id));
                        }
                      }}
                    >
                      {p.name}
                    </DropdownMenuCheckboxItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Ownership Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-9 justify-between text-left font-normal text-sm bg-background border-border text-foreground w-44">
                  <span className="truncate">{getOwnershipLabel()}</span>
                  <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56" align="start">
                <DropdownMenuLabel>Select Ownership</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={selectedOwnerships.length === 0}
                  onCheckedChange={() => setSelectedOwnerships([])}
                >
                  All Ownership
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                {uniqueOwnerships.map(o => {
                  const isChecked = selectedOwnerships.includes(o);
                  return (
                    <DropdownMenuCheckboxItem
                      key={o}
                      checked={isChecked}
                      onCheckedChange={(checked) => {
                        if (checked) {
                          setSelectedOwnerships(prev => [...prev, o]);
                        } else {
                          setSelectedOwnerships(prev => prev.filter(x => x !== o));
                        }
                      }}
                    >
                      {o}
                    </DropdownMenuCheckboxItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Accounts Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-9 justify-between text-left font-normal text-sm bg-background border-border text-foreground w-44">
                  <span className="truncate">{getAccountsLabel()}</span>
                  <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56 max-h-72 overflow-y-auto" align="start">
                <DropdownMenuLabel>Select Accounts</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={selectedAccountIds.length === 0}
                  onCheckedChange={() => setSelectedAccountIds([])}
                >
                  All Accounts
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                {accountsForSelectedOwnerships.map(a => {
                  const isChecked = selectedAccountIds.includes(a.id);
                  return (
                    <DropdownMenuCheckboxItem
                      key={a.id}
                      checked={isChecked}
                      onCheckedChange={(checked) => {
                        if (checked) {
                          setSelectedAccountIds(prev => [...prev, a.id]);
                        } else {
                          setSelectedAccountIds(prev => prev.filter(id => id !== a.id));
                        }
                      }}
                    >
                      {a.name}
                    </DropdownMenuCheckboxItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>

            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSelectedPortfolioIds([]);
                  setSelectedAccountIds([]);
                  setSelectedOwnerships([]);
                }}
                className="text-xs text-blue-500 hover:text-blue-600 h-9 px-2 hover:bg-transparent"
              >
                Clear Filters
              </Button>
            )}
          </div>
          <Button variant="outline" size="sm" onClick={handleRefreshPrices} disabled={refreshing}>
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
            {refreshing ? 'Refreshing...' : 'Refresh Prices'}
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <Card className="glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300">
          <CardContent className="p-4">
            <p className="text-[9px] sm:text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Market Value <span className="normal-case font-normal opacity-60">({homeCurrency})</span></p>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={cn(
                "text-lg sm:text-xl xl:text-2xl font-extrabold tracking-tight num transition-all duration-300",
                isBlurred && "filter blur-md select-none pointer-events-none"
              )}>
                {formatCurrency(totalPortfolioValue, homeCurrency as "CAD" | "USD")}
              </span>
              {Math.abs(todayChange) >= 0.01 && (
                <span className={cn(
                  "text-[10px] font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5",
                  isBlurred && "filter blur-md select-none pointer-events-none",
                  todayChange >= 0
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                )}>
                  {todayChange >= 0 ? (
                    <TrendingUp className="h-3 w-3 shrink-0" />
                  ) : (
                    <TrendingDown className="h-3 w-3 shrink-0" />
                  )}
                  <span>
                    {todayChange >= 0 ? '+' : ''}
                    {formatCurrency(todayChange, homeCurrency as "CAD" | "USD")}
                    {' '}
                    ({formatPercent(todayChangePct)})
                  </span>
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1.5 font-medium leading-none">incl. {formatCurrency(cashTotal, homeCurrency as "CAD" | "USD")} cash</p>
            {(cashTotalCAD !== 0 || cashTotalUSD !== 0) && (
              <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-1 text-[9px] text-muted-foreground leading-none">
                {cashTotalCAD !== 0 && <span>CAD: {formatCurrency(cashTotalCAD)}</span>}
                {cashTotalUSD !== 0 && <span>USD: {formatCurrency(cashTotalUSD, 'USD')}</span>}
                {usdCadRate && <span className="opacity-70">1 USD={usdCadRate.toFixed(4)}</span>}
              </div>
            )}
          </CardContent>
        </Card>
        <Card className="glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300">
          <CardContent className="p-4">
            <p className="text-[9px] sm:text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Book Value</p>
            <p className={cn(
              "text-lg sm:text-xl xl:text-2xl font-extrabold tracking-tight num transition-all duration-300",
              isBlurred && "filter blur-md select-none pointer-events-none"
            )}>{formatCurrency(totalBookValue, homeCurrency as "CAD" | "USD")}</p>
            <p className="text-xs text-muted-foreground mt-1.5 font-medium leading-none">Adjusted cost base</p>
          </CardContent>
        </Card>
        <Card className="glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300">
          <CardContent className="p-4">
            <p className="text-[9px] sm:text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Capital Invested</p>
            <p className={cn(
              "text-lg sm:text-xl xl:text-2xl font-extrabold tracking-tight num transition-all duration-300",
              isBlurred && "filter blur-md select-none pointer-events-none"
            )}>{formatCurrency(totalCapitalInvested, homeCurrency as "CAD" | "USD")}</p>
            <p className="text-xs text-muted-foreground mt-1.5 font-medium leading-none">Net contributions</p>
          </CardContent>
        </Card>
        <Card className={cn("glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300", totalGain >= 0 ? "bg-gradient-to-br from-emerald-500/5 to-emerald-600/5 border-emerald-500/20" : "bg-gradient-to-br from-rose-500/5 to-rose-600/5 border-rose-500/20")}>
          <CardContent className="p-4">
            <p className="text-[9px] sm:text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Unrealized Gain</p>
            <p className={cn(
              "text-lg sm:text-xl xl:text-2xl font-extrabold tracking-tight num transition-all duration-300",
              isBlurred && 'filter blur-md select-none pointer-events-none',
              totalGain >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            )}>
              {totalGain >= 0 ? '+' : ''}{formatCurrency(totalGain, homeCurrency as "CAD" | "USD")}
            </p>
            <div className="flex items-center gap-1 mt-1.5">
              <div className={cn(
                "px-1.5 py-0.5 rounded text-[9px] font-bold num transition-all duration-300",
                isBlurred && "filter blur-md select-none pointer-events-none",
                totalGain >= 0 ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-400" : "bg-rose-500/20 text-rose-700 dark:text-rose-400"
              )}>
                {formatPercent(totalGainPct)}
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className={cn("glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300", todayChange >= 0 ? "bg-gradient-to-br from-emerald-500/5 to-emerald-600/5 border-emerald-500/20" : "bg-gradient-to-br from-rose-500/5 to-rose-600/5 border-rose-500/20")}>
          <CardContent className="p-4">
            <p className="text-[9px] sm:text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Today's Change</p>
            <p className={cn(
              "text-lg sm:text-xl xl:text-2xl font-extrabold tracking-tight num transition-all duration-300",
              todayChange >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            )}>
              {todayChange >= 0 ? '+' : ''}{formatCurrency(todayChange, homeCurrency as "CAD" | "USD")}
            </p>
            <div className="flex items-center gap-1 mt-1.5">
              <div className={cn("px-1.5 py-0.5 rounded text-[9px] font-bold num", todayChange >= 0 ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-400" : "bg-rose-500/20 text-rose-700 dark:text-rose-400")}>
                {todayChange >= 0 ? '+' : ''}{formatPercent(todayChangePct)}
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300">
          <CardContent className="p-4">
            <p className="text-[9px] sm:text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">MWR (annualized)</p>
            <p className={cn(
              "text-lg sm:text-xl xl:text-2xl font-extrabold tracking-tight num transition-all duration-300",
              mwr === null ? '' : mwr >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            )}>
              {mwr !== null ? formatPercent(mwr * 100) : '—'}
            </p>
            <p className="text-xs text-muted-foreground mt-1.5 font-medium leading-none">Money-weighted return</p>
          </CardContent>
        </Card>
      </div>


      {/* Benchmark Comparison Chart */}
      <BenchmarkChart positions={positions} cashTotal={cashTotal} allocationData={allocationData} />

      {/* Middle row: allocation + contributions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2 flex flex-col">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Asset Allocation</CardTitle>
          </CardHeader>
          <CardContent className="flex-1 flex items-center justify-center p-2 sm:p-6">
            {allocationData.length > 0 ? (
              <div className="h-[320px] sm:h-[360px] w-full relative flex items-center justify-center">
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0">
                  <div className="text-center px-4 max-w-[150px]">
                    {hoveredAllocationSlice ? (
                      <div className="transition-all animate-in fade-in zoom-in-95 duration-150">
                        <p className="text-[11px] font-semibold text-primary truncate">{hoveredAllocationSlice.name}</p>
                        <p className="text-sm sm:text-base font-extrabold num text-foreground">{formatCurrency(hoveredAllocationSlice.value, homeCurrency as "CAD" | "USD")}</p>
                        <p className="text-[10px] font-mono font-bold text-muted-foreground">{hoveredAllocationSlice.percent?.toFixed(1)}%</p>
                      </div>
                    ) : (
                      <>
                        <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Total Value</p>
                        <p className="text-sm sm:text-base font-bold num">{formatCurrency(totalAllocationValue, homeCurrency as "CAD" | "USD")}</p>
                      </>
                    )}
                  </div>
                </div>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie 
                      data={allocationData} 
                      cx="50%" 
                      cy="50%" 
                      innerRadius="48%"
                      outerRadius="80%" 
                      dataKey="value" 
                      stroke="none"
                      onMouseEnter={(entry: any) => {
                        const val = Number(entry.value) || 0;
                        const pct = totalAllocationValue > 0 ? (val / totalAllocationValue) * 100 : 0;
                        setHoveredAllocationSlice({ name: entry.name, value: val, percent: pct });
                      }}
                      onMouseLeave={() => setHoveredAllocationSlice(null)}
                      label={({ percent }) => percent > 0.03 ? `${(percent * 100).toFixed(0)}%` : ''}
                    >
                      {allocationData.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 11, paddingTop: 10 }} />
                    <Tooltip 
                      formatter={(value: number, name: string) => {
                        const pct = totalAllocationValue > 0 ? (value / totalAllocationValue) * 100 : 0;
                        return [`${formatCurrency(value, homeCurrency as "CAD" | "USD")} (${pct.toFixed(1)}%)`, name];
                      }} 
                      contentStyle={{ fontSize: 12, borderRadius: 6 }} 
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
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
                        <div className="w-7 h-7 rounded-full bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center flex-shrink-0">
                          <TrendingUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{h.sec?.symbol || 'Unknown'}</p>
                          <p className="text-xs text-muted-foreground truncate max-w-[160px]">{h.sec?.name}</p>
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0 ml-2">
                        <p className="text-sm num font-semibold text-emerald-600 dark:text-emerald-400">
                          +{formatCurrency(h.dayChange, homeCurrency as "CAD" | "USD")}
                        </p>
                        <p className="text-xs num text-emerald-500">
                          {formatPercent(h.dayChangePct)} today
                        </p>
                      </div>
                    </div>
                  ))}
              </div>
              {/* Losers */}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-rose-600 dark:text-rose-400 mb-2 flex items-center gap-1">
                  <TrendingDown className="h-3 w-3" /> Losers
                </p>
                {todayLosers.length === 0
                  ? <p className="text-xs text-muted-foreground py-2">No losers today</p>
                  : todayLosers.map(h => (
                    <div key={h.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-rose-100 dark:bg-rose-950/60 flex items-center justify-center flex-shrink-0">
                          <TrendingDown className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{h.sec?.symbol || 'Unknown'}</p>
                          <p className="text-xs text-muted-foreground truncate max-w-[160px]">{h.sec?.name}</p>
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0 ml-2">
                        <p className="text-sm num font-semibold text-rose-600 dark:text-rose-400">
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
                fxConverted !== null ? 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800/50' : 'bg-muted/30 border-border'
              )}>
                <span className="text-xs text-muted-foreground font-medium block mb-0.5">
                  {fxDirection === 'CAD_TO_USD' ? 'USD' : 'CAD'}
                </span>
                <p className={cn('text-lg font-bold num', fxConverted !== null ? 'text-emerald-700 dark:text-emerald-300' : 'text-muted-foreground')}>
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
                const isFuture = isFutureDate(t.date);
                return (
                  <div key={t.id} className={cn(
                    "flex items-center justify-between py-2 border-b border-border last:border-0 transition-colors",
                    isFuture && "bg-amber-500/5 border-l-2 border-l-amber-500 pl-2"
                  )}>
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge className={cn('text-xs px-1.5 py-0 font-medium border-0 flex-shrink-0', colorClass)}>
                        {t.type}
                      </Badge>
                      <div className="min-w-0">
                        <p className="text-xs font-medium truncate">{sec?.symbol || acct?.name || 'Cash'}</p>
                        <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                          {isFuture && <Clock className="h-3 w-3 text-amber-500" />}
                          <span className={cn(isFuture && "text-amber-600 dark:text-amber-400 font-semibold")}>{t.date.split('T')[0]}</span>
                        </p>
                      </div>
                    </div>
                    <p className={cn("text-xs num font-medium flex-shrink-0 ml-2", isFuture && "text-amber-600 dark:text-amber-400")}>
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

