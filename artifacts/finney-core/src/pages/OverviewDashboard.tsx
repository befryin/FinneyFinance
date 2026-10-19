import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useAssetCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useAppSettings } from '../hooks/useFinanceData';
import { SearchableSelect } from '@/components/SearchableSelect';
import QueryErrorState from '@/components/QueryErrorState';
import { useState, useMemo, useEffect, Fragment } from 'react';
import { useLocation } from 'wouter';
import { useRefreshTimer } from '../hooks/useRefreshTimer';
import { useToast } from '@/hooks/use-toast';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { db } from '@/lib/db';
import { formatCurrency, formatPercent } from '@/lib/csvUtils';
import { startOfYear, endOfYear, startOfMonth, endOfMonth, subMonths, subYears, isWithinInterval, parseISO } from 'date-fns';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PieChart, Pie, Cell, Tooltip as RechartsTooltip, ResponsiveContainer, Legend, LineChart, Line, XAxis, YAxis, CartesianGrid, Area, AreaChart, ComposedChart, Bar } from 'recharts';
import { TrendingUp, TrendingDown, ArrowRightLeft, DollarSign, Briefcase, Activity, RefreshCw, Eye, EyeOff, ArrowLeft, Tags, Hash, ChevronDown, ChevronRight, Filter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { usePrivacy } from '@/contexts/PrivacyContext';
import { MetricCardSkeleton, ChartSkeleton, TableSkeleton } from '@/components/skeletons/FintechSkeletons';
import { fetchQuotes, fetchHistoricalPrices, refreshAllPrices } from '@/lib/marketData';
import { APP_NAME } from '@/config';
import { MarketOverview } from '@/components/MarketOverview';
import { MarketNews } from '@/components/MarketNews';
import { Switch } from '@/components/ui/switch';
import { useShowFullNumbers } from '@/hooks/useShowFullNumbers';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import Categories from '@/pages/Categories';
import { NetWorthSparkline, type ScrubPoint } from '@/components/NetWorthSparkline';

const CHART_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4', '#ec4899', '#84cc16'];

export default function OverviewDashboard() {
  const { timeAgo, updateRefreshTime } = useRefreshTimer();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [showFullNumbers, setShowFullNumbers] = useShowFullNumbers();
  const [period, setPeriod] = useState<string>('ytd');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isRefreshingPrices, setIsRefreshingPrices] = useState(false);
  
  const [usdCadRate, setUsdCadRate] = useState<number | null>(null);

  // Phase 3: Interactive scrub and donut telemetry
  const [scrubbedNetWorth, setScrubbedNetWorth] = useState<ScrubPoint | null>(null);
  const [hoveredExpenseSlice, setHoveredExpenseSlice] = useState<{ name: string; value: number; percent?: number } | null>(null);

  const handleRefreshPrices = async () => {
    setIsRefreshingPrices(true);
    updateRefreshTime();
    try {
      const allHoldings = holdings || [];
      const allSecs = securities || [];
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
      setIsRefreshingPrices(false);
    }
  };

  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [expandedSubCats, setExpandedSubCats] = useState<Set<string>>(new Set());
  const [groupingMode, setGroupingMode] = useState<'category' | 'subcategory'>('category');
  const [selectedBankingAccountId, setSelectedBankingAccountId] = useState<string>('all');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string[] | null>(null);
  const [categorySearch, setCategorySearch] = useState('');

  useEffect(() => {
    setSelectedCategory(null);
    setExpandedSubCats(new Set());
    setSelectedCategoryFilter(null);
  }, [groupingMode]);

  useEffect(() => {
    setExpandedSubCats(new Set());
  }, [selectedCategory]);

  useEffect(() => {
    if (selectedCategory && selectedCategoryFilter !== null && !selectedCategoryFilter.includes(selectedCategory)) {
      setSelectedCategory(null);
    }
  }, [selectedCategory, selectedCategoryFilter]);

  const toggleSubCat = (subCategory: string) => {
    setExpandedSubCats(prev => {
      const next = new Set(prev);
      if (next.has(subCategory)) next.delete(subCategory);
      else next.add(subCategory);
      return next;
    });
  };

  const [isNetWorthBlurred, setIsNetWorthBlurred] = useState(true);

  useEffect(() => {
    if (!user) return;
    const remember = localStorage.getItem(`finney_${user.id}_remember_blur_state`) === 'true';
    if (remember) {
      const saved = localStorage.getItem(`finney_${user.id}_hide_net_worth`);
      setIsNetWorthBlurred(saved !== 'false');
    } else {
      setIsNetWorthBlurred(true);
    }
  }, [user]);

  const toggleNetWorthBlur = () => {
    setIsNetWorthBlurred(prev => {
      const nextVal = !prev;
      if (!user) return nextVal;
      const remember = localStorage.getItem(`finney_${user.id}_remember_blur_state`) === 'true';
      if (remember) {
        localStorage.setItem(`finney_${user.id}_hide_net_worth`, String(nextVal));
      } else {
        localStorage.removeItem(`finney_${user.id}_hide_net_worth`);
      }
      return nextVal;
    });
  };

  const portfoliosQuery = usePortfolios();
  const accountsQuery = useAccounts();
  const holdingsQuery = useHoldings();
  const securitiesQuery = useSecurities();
  const pricesQuery = usePrices();
  const contributionsQuery = useContributions();
  const categoriesQuery = useCategories();
  const assetCategoriesQuery = useAssetCategories();
  const ledgerTxQuery = useLedgerTransactions();
  const ledgerSplitsQuery = useLedgerSplits();
  const allTransactionsQuery = useTransactions('all');
  const appSettingsQuery = useAppSettings();

  useEffect(() => {
    if (!user) return;
    const localDefault = localStorage.getItem(`finney_${user.id}_default_expense_account_id`);
    if (localDefault) {
      setSelectedBankingAccountId(localDefault);
    } else if (appSettingsQuery.data?.defaultExpenseAccountId) {
      setSelectedBankingAccountId(appSettingsQuery.data.defaultExpenseAccountId);
    }
  }, [user, appSettingsQuery.data]);

  const homeCurrency = appSettingsQuery.data?.homeCurrency || 'CAD';

  const portfolios = portfoliosQuery.data || [];
  const accounts = accountsQuery.data || [];
  const bankingAccounts = useMemo(() => {
    const BANKING_TYPES = ['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'];
    return (accounts || []).filter(a => BANKING_TYPES.includes(a.type));
  }, [accounts]);
  const holdings = holdingsQuery.data || [];
  const securities = securitiesQuery.data || [];
  const prices = pricesQuery.data || [];
  
  const contributions = contributionsQuery.data || [];
  const categories = categoriesQuery.data || [];
  const assetCategories = assetCategoriesQuery.data || [];
  const ledgerTx = ledgerTxQuery.data || [];
  const ledgerSplits = ledgerSplitsQuery.data || [];
  const investmentTransactions = allTransactionsQuery.data || [];

  const [location] = useLocation();
  const [netWorthExcludedAccounts, setNetWorthExcludedAccounts] = useState<string[]>([]);

  useEffect(() => {
    if (!user || !accounts || accounts.length === 0) return;

    const hasExcludedKey = localStorage.getItem(`finney_${user.id}_net_worth_excluded_accounts`) !== null;
    const hasIncludedKey = localStorage.getItem(`finney_${user.id}_net_worth_accounts`) !== null;

    if (!hasExcludedKey && hasIncludedKey) {
      try {
        const storedIncluded = localStorage.getItem(`finney_${user.id}_net_worth_accounts`);
        if (storedIncluded) {
          const includedList: string[] = JSON.parse(storedIncluded);
          const excludedList = accounts
            .map(a => a.id)
            .filter(id => !includedList.includes(id));

          setNetWorthExcludedAccounts(excludedList);
          localStorage.setItem(`finney_${user.id}_net_worth_excluded_accounts`, JSON.stringify(excludedList));
          localStorage.removeItem(`finney_${user.id}_net_worth_accounts`);
        }
      } catch (e) {
        console.error("Failed to migrate net worth settings in OverviewDashboard:", e);
      }
    } else {
      try {
        const stored = localStorage.getItem(`finney_${user.id}_net_worth_excluded_accounts`);
        setNetWorthExcludedAccounts(stored ? JSON.parse(stored) : []);
      } catch {}
    }
  }, [user, location, accounts]);

  const isLoading = portfoliosQuery.isLoading || accountsQuery.isLoading || holdingsQuery.isLoading || securitiesQuery.isLoading || pricesQuery.isLoading || contributionsQuery.isLoading || categoriesQuery.isLoading || assetCategoriesQuery.isLoading || ledgerTxQuery.isLoading || ledgerSplitsQuery.isLoading || allTransactionsQuery.isLoading || appSettingsQuery.isLoading;

  const { isMasked, toggleMasking } = usePrivacy();
  const isOverviewBlurred = isMasked;
  const toggleOverviewBlur = toggleMasking;

  const [expandedPortfolios, setExpandedPortfolios] = useState<Set<string>>(new Set());
  const togglePortfolio = (portfolioId: string) => {
    setExpandedPortfolios(prev => {
      const next = new Set(prev);
      if (next.has(portfolioId)) next.delete(portfolioId);
      else next.add(portfolioId);
      return next;
    });
  };

  const investmentAccounts = useMemo(() => {
    return (accounts || []).filter(a => !['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'].includes(a.type as string));
  }, [accounts]);

  const investmentSymbols = useMemo(() => {
    const syms = new Set<string>();
    const activeAccIds = new Set(investmentAccounts.map(a => a.id));
    const activeHoldings = (holdings || []).filter(h => activeAccIds.has(h.accountId));
    for (const h of activeHoldings) {
      const sec = securities.find(s => s.id === h.securityId);
      if (sec?.symbol) {
        syms.add(sec.symbol);
      }
    }
    return Array.from(syms);
  }, [investmentAccounts, holdings, securities]);

  const [histPrices, setHistPrices] = useState<Record<string, Record<string, number | null>>>({
    '5d': {},
    '1mo': {},
    '1y': {},
    'ytd': {}
  });
  const [histLoading, setHistLoading] = useState(false);

  useEffect(() => {
    if (investmentSymbols.length === 0) return;
    const symbols = [...investmentSymbols];
    if (!symbols.includes('USDCAD=X')) {
      symbols.push('USDCAD=X');
    }
    
    setHistLoading(true);
    Promise.all(
      ['5d', '1mo', '1y', 'ytd'].map(async (p) => {
        try {
          const prices = await fetchHistoricalPrices(symbols, p as any);
          return [p, prices] as const;
        } catch (e) {
          console.error(`Failed to fetch history for ${p}:`, e);
          return [p, {}] as const;
        }
      })
    ).then(results => {
      const newHist = { ...histPrices };
      for (const [p, prices] of results) {
        newHist[p] = prices;
      }
      setHistPrices(newHist);
      setHistLoading(false);
    }).catch(() => {
      setHistLoading(false);
    });
  }, [investmentSymbols]);

  useEffect(() => {
    fetchQuotes(['USDCAD=X']).then(qs => {
      const q = qs.find(x => x.symbol === 'USDCAD=X');
      if (q) setUsdCadRate(q.price);
    }).catch(() => {});
  }, []);

  // Compute date ranges
  const dateRange = useMemo(() => {
    const now = new Date();
    let start: Date;
    let end: Date = now;

    switch (period) {
      case 'ytd':
        start = startOfYear(now);
        break;
      case 'lastYear':
        start = startOfYear(subYears(now, 1));
        end = endOfYear(subYears(now, 1));
        break;
      case 'lastMonth':
        start = startOfMonth(subMonths(now, 1));
        end = endOfMonth(subMonths(now, 1));
        break;
      case 'thisMonth':
        start = startOfMonth(now);
        break;
      case 'custom':
        start = customStart ? new Date(customStart) : startOfYear(now);
        end = customEnd ? new Date(customEnd) : now;
        break;
      default: // all
        start = new Date('2000-01-01');
        break;
    }
    return { start, end };
  }, [period, customStart, customEnd]);

  // Investment Calculations
  const investmentData = useMemo(() => {
    const priceMap = new Map((prices || []).map(p => [p.symbol, p]));
    const securityMap = new Map((securities || []).map(s => [s.id, s]));
    const accMap = new Map(investmentAccounts.map(a => [a.id, a]));
    
    const isAccIncluded = (id: string) => {
      return !netWorthExcludedAccounts.includes(id);
    };

    let totalMarketValue = 0;
    let cashTotal = 0;
    const rate = usdCadRate || 1;

    for (const acc of accMap.values()) {
      if (!isAccIncluded(acc.id)) continue;
      if (acc.balances) {
        if (homeCurrency === 'CAD') {
          cashTotal += (acc.balances['CAD'] || 0) + (acc.balances['USD'] || 0) * rate;
        } else {
          cashTotal += (acc.balances['USD'] || 0) + (acc.balances['CAD'] || 0) / rate;
        }
      }
    }

    const activeHoldings = (holdings || []).filter(h => accMap.has(h.accountId) && isAccIncluded(h.accountId));

    for (const h of activeHoldings) {
      const sec = securityMap.get(h.securityId);
      const price = sec ? priceMap.get(sec.symbol) : null;
      const acct = accMap.get(h.accountId);
      
      const shares = Number(h.shares) || 0;
      const avgCost = Number(h.averageCost) || 0;
      const bookVal = (h.bookValue != null && !isNaN(Number(h.bookValue))) ? Number(h.bookValue) : (shares * avgCost);

      const bookCcy = sec?.currency || acct?.currency || 'CAD';
      let homeBookValue = bookVal;
      if (homeCurrency === 'CAD' && bookCcy === 'USD') homeBookValue *= rate;
      else if (homeCurrency === 'USD' && bookCcy === 'CAD') homeBookValue /= rate;

      let homeMarketValue = homeBookValue;
      if (price && sec && acct && price.price > 0) {
        const priceCcy = price.currency || sec.currency || acct.currency || 'CAD';
        let rawMV = shares * price.price;
        homeMarketValue = rawMV;
        if (homeCurrency === 'CAD' && priceCcy === 'USD') homeMarketValue *= rate;
        else if (homeCurrency === 'USD' && priceCcy === 'CAD') homeMarketValue /= rate;
      }
      
      totalMarketValue += isNaN(homeMarketValue) ? 0 : homeMarketValue;
    }

    return {
      totalMarketValue: totalMarketValue + cashTotal,
      cashTotal
    };
  }, [investmentAccounts, holdings, securities, prices, usdCadRate, homeCurrency, netWorthExcludedAccounts]);

  const investmentOverviewData = useMemo(() => {
    const rate = usdCadRate || 1;
    const priceMap = new Map((prices || []).map(p => [p.symbol, p]));
    const securityMap = new Map((securities || []).map(s => [s.id, s]));
    const portfolioMap = new Map((portfolios || []).map(p => [p.id, p]));

    const computeAccountRow = (acc: typeof investmentAccounts[0]) => {
      let cashHome = 0;
      if (acc.balances) {
        if (homeCurrency === 'CAD') {
          cashHome = (acc.balances['CAD'] || 0) + (acc.balances['USD'] || 0) * rate;
        } else {
          cashHome = (acc.balances['USD'] || 0) + (acc.balances['CAD'] || 0) / rate;
        }
      }

      let holdingsBookHome = 0;
      let holdingsMarketHome = 0;
      let todayChangeHome = 0;

      const accHoldings = holdings.filter(h => h.accountId === acc.id);

      for (const h of accHoldings) {
        const sec = securityMap.get(h.securityId);
        const price = sec ? priceMap.get(sec.symbol) : null;
        const shares = Number(h.shares) || 0;
        const avgCost = Number(h.averageCost) || 0;
        const bookVal = (h.bookValue != null && !isNaN(Number(h.bookValue))) ? Number(h.bookValue) : (shares * avgCost);

        const bookCcy = sec?.currency || acc.currency || 'CAD';
        let homeBookValue = bookVal;
        if (homeCurrency === 'CAD' && bookCcy === 'USD') homeBookValue *= rate;
        else if (homeCurrency === 'USD' && bookCcy === 'CAD') homeBookValue /= rate;
        holdingsBookHome += homeBookValue;

        let homeMarketValue = homeBookValue;
        if (price && sec && price.price > 0) {
          const priceCcy = price.currency || sec.currency || acc.currency || 'CAD';
          let rawMV = shares * price.price;
          homeMarketValue = rawMV;
          if (homeCurrency === 'CAD' && priceCcy === 'USD') homeMarketValue *= rate;
          else if (homeCurrency === 'USD' && priceCcy === 'CAD') homeMarketValue /= rate;

          let rawDayChange = shares * (price.change || 0);
          let homeDayChange = rawDayChange;
          if (homeCurrency === 'CAD' && priceCcy === 'USD') homeDayChange *= rate;
          else if (homeCurrency === 'USD' && priceCcy === 'CAD') homeDayChange /= rate;
          todayChangeHome += homeDayChange;
        }
        holdingsMarketHome += homeMarketValue;
      }

      const currentMarketValue = holdingsMarketHome + cashHome;
      const currentBookValue = holdingsBookHome + cashHome;

      const computeHistChange = (period: string) => {
        const hPrices = histPrices[period] || {};
        const histRate = hPrices['USDCAD=X'] ?? rate;
        let histHoldingsMVHome = 0;
        for (const h of accHoldings) {
          const sec = securityMap.get(h.securityId);
          if (!sec) continue;
          const price = priceMap.get(sec.symbol);
          const histPriceVal = hPrices[sec.symbol] ?? price?.price ?? 0;
          const priceCcy = price?.currency || sec.currency || acc.currency || 'CAD';
          const shares = Number(h.shares) || 0;
          let rawHistMV = shares * histPriceVal;
          let homeHistMV = rawHistMV;
          if (homeCurrency === 'CAD' && priceCcy === 'USD') homeHistMV *= histRate;
          else if (homeCurrency === 'USD' && priceCcy === 'CAD') homeHistMV /= histRate;
          histHoldingsMVHome += homeHistMV;
        }
        const histTotalValue = histHoldingsMVHome + cashHome;
        const dollarChange = currentMarketValue - histTotalValue;
        const pctChange = histTotalValue > 0 ? (dollarChange / histTotalValue) * 100 : 0;
        return { dollarChange, pctChange };
      };

      const changeTodayPct = (currentMarketValue - todayChangeHome) > 0
        ? (todayChangeHome / (currentMarketValue - todayChangeHome)) * 100
        : 0;

      return {
        account: acc,
        bookValue: currentBookValue,
        marketValue: currentMarketValue,
        today: { dollar: todayChangeHome, percent: changeTodayPct },
        '5d': computeHistChange('5d'),
        '30d': computeHistChange('1mo'),
        '1y': computeHistChange('1y'),
        ytd: computeHistChange('ytd'),
      };
    };

    const portfolioGroups = new Map<string, typeof investmentAccounts>();
    for (const acc of investmentAccounts) {
      const pid = acc.portfolioId || 'default';
      const list = portfolioGroups.get(pid) || [];
      list.push(acc);
      portfolioGroups.set(pid, list);
    }

    type AccountRow = ReturnType<typeof computeAccountRow>;
    type ChangeData = { dollarChange: number; pctChange: number };

    const sumRows = (rows: AccountRow[]) => {
      let bv = 0, mv = 0, td = 0, d5 = 0, d30 = 0, d1y = 0, dytd = 0;
      for (const r of rows) {
        bv += r.bookValue; mv += r.marketValue;
        td += r.today.dollar; d5 += r['5d'].dollarChange;
        d30 += r['30d'].dollarChange; d1y += r['1y'].dollarChange;
        dytd += r.ytd.dollarChange;
      }
      const pct = (d: number) => (mv - d) > 0 ? (d / (mv - d)) * 100 : 0;
      return {
        bookValue: bv, marketValue: mv,
        today: { dollar: td, percent: pct(td) },
        '5d': { dollarChange: d5, pctChange: pct(d5) } as ChangeData,
        '30d': { dollarChange: d30, pctChange: pct(d30) } as ChangeData,
        '1y': { dollarChange: d1y, pctChange: pct(d1y) } as ChangeData,
        ytd: { dollarChange: dytd, pctChange: pct(dytd) } as ChangeData,
      };
    };

    const portfolioRows = Array.from(portfolioGroups.entries()).map(([pId, accs]) => {
      const accountRows = accs.map(computeAccountRow);
      const totals = sumRows(accountRows);
      const portfolio = portfolioMap.get(pId);
      return {
        portfolioId: pId,
        portfolioName: portfolio?.name || 'Other',
        accounts: accountRows,
        ...totals,
      };
    });

    const allAccountRows = portfolioRows.flatMap(p => p.accounts);
    const grandTotals = sumRows(allAccountRows);

    return { portfolioRows, totals: grandTotals };
  }, [accounts, holdings, securities, prices, usdCadRate, homeCurrency, histPrices, investmentAccounts, portfolios]);

  // Banking / Expense Calculations
  const bankingData = useMemo(() => {
    const isAccIncluded = (id: string) => {
      return !netWorthExcludedAccounts.includes(id);
    };
    const BANKING_TYPES = ['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'];
    const bankingAccounts = (accounts || []).filter(a => BANKING_TYPES.includes(a.type as string) && isAccIncluded(a.id));
    let totalCash = 0;
    for (const acc of bankingAccounts) {
      if (acc.balances) {
        if (homeCurrency === 'CAD') {
          totalCash += (acc.balances['CAD'] || 0) + (acc.balances['USD'] || 0) * (usdCadRate || 1);
        } else {
          totalCash += (acc.balances['USD'] || 0) + (acc.balances['CAD'] || 0) / (usdCadRate || 1);
        }
      }
    }

    const catMap = new Map((categories || []).map(c => [c.id, c]));
    
    let totalExpenses = 0;
    let totalIncome = 0;
    
    let storedIncomeAccounts: string[] = [];
    try {
      const stored = user 
        ? (localStorage.getItem(`finney_${user.id}_income_accounts`) || localStorage.getItem('finney_income_accounts'))
        : localStorage.getItem('finney_income_accounts');
      if (stored) {
        storedIncomeAccounts = JSON.parse(stored);
      } else {
        storedIncomeAccounts = (accounts || []).filter(a => a.type === 'Non-Registered').map(a => a.id);
      }
    } catch {}

    const validInvTxs = (investmentTransactions || []).filter(t => {
      if (!storedIncomeAccounts.includes(t.accountId)) return false;
      const validTypes = ['Dividend', 'Interest', 'Distribution', 'Other Income', 'Foreign Income', 'Capital Gain Distribution'];
      if (!validTypes.includes(t.type)) return false;
      try {
        const d = parseISO(t.date);
        return isWithinInterval(d, { start: dateRange.start, end: dateRange.end });
      } catch { return false; }
    });

    for (const t of validInvTxs) {
      totalIncome += t.amount;
    }
    
    const expMap = new Map<string, number>();
    const catDetails = new Map<string, any[]>();
    // Subcategory breakdown: parentGroup → Map<subCatName, amount>
    const subCatExpenses = new Map<string, Map<string, number>>();
    // Subcategory transaction details: parentGroup → Map<subCatName, transactions[]>
    const subCatDetails = new Map<string, Map<string, any[]>>();

    const validTxs = (ledgerTx || []).filter(t => {
      if (selectedBankingAccountId !== 'all' && t.accountId !== selectedBankingAccountId) return false;
      try {
        const d = parseISO(t.date);
        return isWithinInterval(d, { start: dateRange.start, end: dateRange.end });
      } catch { return false; }
    });

    const trackSubCat = (cat: any, amount: number, tx: any) => {
      if (!cat || groupingMode !== 'category') return;
      const parentKey = cat.group || cat.name || 'Uncategorized';
      const subKey = cat.name || 'Uncategorized';
      
      if (!subCatExpenses.has(parentKey)) subCatExpenses.set(parentKey, new Map());
      const subMap = subCatExpenses.get(parentKey)!;
      subMap.set(subKey, (subMap.get(subKey) || 0) + amount);
      
      if (!subCatDetails.has(parentKey)) subCatDetails.set(parentKey, new Map());
      const detMap = subCatDetails.get(parentKey)!;
      if (!detMap.has(subKey)) detMap.set(subKey, []);
      detMap.get(subKey)!.push(tx);
    };

    for (const t of validTxs) {
      if (t.transferAccountId) continue;

      if (t.isSplit && ledgerSplits) {
        const txSplits = ledgerSplits.filter(s => s.transactionId === t.id);
        for (const s of txSplits) {
          const cat = catMap.get(s.categoryId);
          if (cat?.type === 'Transfer') continue;
          if (cat?.excludeFromExpenses) continue;
          
          if (s.amount < 0) {
            totalExpenses += Math.abs(s.amount);
            let key = 'Uncategorized';
            if (cat) {
              if (groupingMode === 'category') {
                key = cat.group || cat.name || 'Uncategorized';
              } else {
                key = cat.group === cat.name ? cat.name : `${cat.group}:${cat.name}`;
              }
            }
            expMap.set(key, (expMap.get(key) || 0) + Math.abs(s.amount));
            
            const txWithSplitAmount = { ...t, amount: s.amount, accountId: t.accountId, _subCatName: cat?.name };
            const arr = catDetails.get(key) || [];
            arr.push(txWithSplitAmount);
            catDetails.set(key, arr);
            trackSubCat(cat, Math.abs(s.amount), txWithSplitAmount);
          }
        }
      } else {
        const cat = t.categoryId ? catMap.get(t.categoryId) : undefined;
        if (cat?.type === 'Transfer') continue;
        if (cat?.excludeFromExpenses) continue;
        
        if (t.amount < 0) {
          totalExpenses += Math.abs(t.amount);
          let key = 'Uncategorized';
          if (cat) {
            if (groupingMode === 'category') {
              key = cat.group || cat.name || 'Uncategorized';
            } else {
              key = cat.group === cat.name ? cat.name : `${cat.group}:${cat.name}`;
            }
          }
          expMap.set(key, (expMap.get(key) || 0) + Math.abs(t.amount));
          
          const txWithSubCat = { ...t, _subCatName: cat?.name };
          const arr = catDetails.get(key) || [];
          arr.push(txWithSubCat);
          catDetails.set(key, arr);
          trackSubCat(cat, Math.abs(t.amount), txWithSubCat);
        }
      }
    }

    const expensesByCategory = Array.from(expMap.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a,b) => b.value - a.value);

    return {
      totalCash,
      totalExpenses,
      totalIncome,
      netCashFlow: totalIncome - totalExpenses,
      expensesByCategory,
      catDetails,
      subCatExpenses,
      subCatDetails
    };
  }, [accounts, ledgerTx, ledgerSplits, categories, investmentTransactions, dateRange, usdCadRate, homeCurrency, groupingMode, netWorthExcludedAccounts, selectedBankingAccountId]);

  const totalExpensesValue = useMemo(() => bankingData.expensesByCategory.reduce((sum, item) => sum + item.value, 0), [bankingData.expensesByCategory]);

  const activeCategories = useMemo(() => {
    if (selectedCategoryFilter === null) {
      return bankingData.expensesByCategory;
    }
    return bankingData.expensesByCategory.filter(e => selectedCategoryFilter.includes(e.name));
  }, [bankingData.expensesByCategory, selectedCategoryFilter]);

  const activeTotalExpensesValue = useMemo(() => {
    return activeCategories.reduce((sum, item) => sum + item.value, 0);
  }, [activeCategories]);

  const displayedCategoriesInFilter = useMemo(() => {
    if (!categorySearch.trim()) return bankingData.expensesByCategory;
    const q = categorySearch.toLowerCase();
    return bankingData.expensesByCategory.filter(cat => cat.name.toLowerCase().includes(q));
  }, [bankingData.expensesByCategory, categorySearch]);

  const totalNetWorth = investmentData.totalMarketValue + bankingData.totalCash;

  const todayChangeNetWorth = investmentOverviewData.totals.today.dollar;
  const todayChangeNetWorthPct = (totalNetWorth - todayChangeNetWorth) > 0
    ? (todayChangeNetWorth / (totalNetWorth - todayChangeNetWorth)) * 100
    : 0;

  const cashFlowMetrics = useMemo(() => {
    const income = bankingData.totalIncome;
    const expenses = bankingData.totalExpenses;
    const net = bankingData.netCashFlow;
    const totalCash = bankingData.totalCash + (investmentData.cashTotal || 0);

    const savingsRate = income > 0 ? (net / income) * 100 : 0;
    const expenseRatio = income > 0 ? Math.min(100, Math.max(0, (expenses / income) * 100)) : 100;
    
    // Estimate monthly burn from expenses given current period
    let monthsInPeriod = 1;
    if (period === 'thisMonth' || period === 'lastMonth') {
      monthsInPeriod = 1;
    } else if (period === 'ytd') {
      monthsInPeriod = Math.max(1, new Date().getMonth() + 1);
    } else if (period === 'lastYear' || period === 'all') {
      monthsInPeriod = 12;
    } else {
      const diffMs = Math.abs(dateRange.end.getTime() - dateRange.start.getTime());
      monthsInPeriod = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24 * 30.4)));
    }
    const monthlyBurn = expenses / monthsInPeriod;
    const runwayMonths = monthlyBurn > 0 ? totalCash / monthlyBurn : null;

    return {
      income,
      expenses,
      net,
      totalCash,
      savingsRate,
      expenseRatio,
      monthlyBurn,
      runwayMonths,
    };
  }, [bankingData, investmentData.cashTotal, period, dateRange]);

  const accMap = new Map((accounts || []).map(a => [a.id, a]));
  
  const drillDownDetails = useMemo(() => {
    if (!selectedCategory || !bankingData.catDetails.has(selectedCategory)) return null;
    
    const txs = bankingData.catDetails.get(selectedCategory) || [];
    
    const byAcc = new Map<string, number>();
    for (const t of txs) {
      const accName = accMap.get(t.accountId)?.name || 'Unknown';
      byAcc.set(accName, (byAcc.get(accName) || 0) + Math.abs(t.amount));
    }

    // Group transactions by subcategory
    const subCatGroups: { subCategory: string; total: number; transactions: any[] }[] = [];
    const subDetMap = bankingData.subCatDetails.get(selectedCategory);
    if (subDetMap && subDetMap.size >= 1) {
      for (const [subName, subTxs] of subDetMap) {
        const subTotal = subTxs.reduce((sum: number, t: any) => sum + Math.abs(t.amount), 0);
        subCatGroups.push({
          subCategory: subName,
          total: subTotal,
          transactions: [...subTxs].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        });
      }
      subCatGroups.sort((a, b) => b.total - a.total);
    }
    
    return {
      category: selectedCategory,
      total: bankingData.expensesByCategory.find(e => e.name === selectedCategory)?.value || 0,
      byAccount: Array.from(byAcc.entries()).map(([name, value]) => ({ name, value })).sort((a,b) => b.value - a.value),
      transactions: [...txs].sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 50),
      subCatGroups
    };
  }, [selectedCategory, bankingData, accMap]);

  // Subcategory pie data for drill-down
  const subCategoryPieData = useMemo(() => {
    if (!selectedCategory || groupingMode !== 'category') return null;
    const subMap = bankingData.subCatExpenses.get(selectedCategory);
    if (!subMap || subMap.size === 0) return null;
    return Array.from(subMap.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [selectedCategory, bankingData.subCatExpenses, groupingMode]);

  const isError = portfoliosQuery.isError ||
                  accountsQuery.isError ||
                  holdingsQuery.isError ||
                  securitiesQuery.isError ||
                  pricesQuery.isError ||
                  contributionsQuery.isError ||
                  categoriesQuery.isError ||
                  ledgerTxQuery.isError ||
                  ledgerSplitsQuery.isError ||
                  allTransactionsQuery.isError ||
                  appSettingsQuery.isError ||
                  assetCategoriesQuery.isError;

  const handleRetry = () => {
    portfoliosQuery.refetch();
    accountsQuery.refetch();
    holdingsQuery.refetch();
    securitiesQuery.refetch();
    pricesQuery.refetch();
    contributionsQuery.refetch();
    categoriesQuery.refetch();
    ledgerTxQuery.refetch();
    ledgerSplitsQuery.refetch();
    allTransactionsQuery.refetch();
    appSettingsQuery.refetch();
    assetCategoriesQuery.refetch();
  };

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <div className="h-7 w-44 bg-muted animate-pulse rounded" />
            <div className="h-4 w-32 bg-muted/60 animate-pulse rounded" />
          </div>
          <div className="h-9 w-32 bg-muted animate-pulse rounded-md" />
        </div>
        <MetricCardSkeleton count={4} />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ChartSkeleton height="h-72" />
          <ChartSkeleton height="h-72" />
        </div>
        <TableSkeleton rows={6} columns={5} />
      </div>
    );
  }

  if (isError) {
    return (
      <QueryErrorState
        title="Failed to Load Dashboard Data"
        onRetry={handleRetry}
      />
    );
  }

  const formatCompactCurrency = (amount: number, currency: string) => {
    return new Intl.NumberFormat('en-CA', {
      style: 'currency',
      currency: currency || 'CAD',
      notation: 'compact',
      maximumFractionDigits: 0,
    }).format(amount);
  };

  const renderChange = (dollar: number, percent: number) => {
    if (Math.abs(dollar) < 0.01) {
      return (
        <span className={cn("text-muted-foreground font-medium", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
          {formatCompactCurrency(0, homeCurrency)} (0%)
        </span>
      );
    }
    const isPositive = dollar >= 0;
    const colorClass = isPositive ? "text-emerald-600 dark:text-emerald-400 font-semibold" : "text-rose-600 dark:text-rose-400 font-semibold";
    const sign = isPositive ? "+" : "";
    return (
      <span className={cn(colorClass, isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
        {sign}{formatCompactCurrency(dollar, homeCurrency)} ({sign}{percent.toFixed(0)}%)
      </span>
    );
  };

  return (
    <div className="p-4 sm:p-6 pt-2 space-y-4">
      <MarketOverview refreshTrigger={refreshTrigger} />

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
        
        <div className="xl:col-span-3 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        <Card className="glass-card bg-gradient-to-br from-indigo-500 to-blue-700 text-white border-none shadow-lg shadow-blue-500/20 hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300 overflow-hidden">
          <CardContent className="p-5 sm:p-6 overflow-hidden min-w-0">
            <div className="text-xs text-white/80 uppercase tracking-widest font-bold flex items-center justify-between mb-2">
              <span className="flex items-center gap-2">
                <span className="p-1.5 bg-white/20 rounded-md backdrop-blur-md flex items-center justify-center"><Briefcase className="h-4 w-4 text-white" /></span>
                Net Worth
              </span>
              <div className="flex items-center gap-1.5">
                <button 
                  onClick={toggleNetWorthBlur}
                  className="p-1 hover:bg-white/20 rounded transition-colors text-white/80 hover:text-white focus:outline-none cursor-pointer flex items-center justify-center"
                  title={isNetWorthBlurred ? "Show Net Worth" : "Hide Net Worth"}
                >
                  {isNetWorthBlurred ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
                <button
                  onClick={() => setShowFullNumbers(!showFullNumbers)}
                  className={cn(
                    "p-1 hover:bg-white/20 rounded transition-colors focus:outline-none cursor-pointer flex items-center justify-center",
                    showFullNumbers 
                      ? "bg-white/20 text-white" 
                      : "text-white/80 hover:text-white"
                  )}
                  title={showFullNumbers ? "Abbreviate number format" : "Unabbreviate number format"}
                >
                  <Hash className="h-4 w-4" />
                </button>
                <button
                  onClick={handleRefreshPrices}
                  disabled={isRefreshingPrices}
                  className="p-1 hover:bg-white/20 rounded transition-colors text-white/80 hover:text-white focus:outline-none cursor-pointer flex items-center justify-center disabled:opacity-50"
                  title={isRefreshingPrices ? "Refreshing..." : "Refresh Prices"}
                >
                  <RefreshCw className={cn("h-4 w-4", isRefreshingPrices && "animate-spin")} />
                </button>
              </div>
            </div>
            <div className="flex items-start justify-between gap-2.5 mt-1 min-w-0 overflow-hidden">
              <div className="min-w-0 flex-1">
                <span className={cn(
                  "text-2xl sm:text-3xl font-extrabold tracking-tight num transition-all duration-300 truncate block",
                  isNetWorthBlurred && "filter blur-md select-none pointer-events-none"
                )}>
                  {formatCurrency(scrubbedNetWorth ? scrubbedNetWorth.value : totalNetWorth, homeCurrency)}
                </span>
                {scrubbedNetWorth ? (
                  <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] uppercase tracking-wider font-mono px-2 py-0.5 rounded-full bg-white/20 text-white font-bold backdrop-blur-md">
                      {scrubbedNetWorth.displayTime}
                    </span>
                    <span className={cn(
                      "text-xs font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-0.5 backdrop-blur-md",
                      scrubbedNetWorth.value >= totalNetWorth
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                        : "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                    )}>
                      <span>
                        {scrubbedNetWorth.value - totalNetWorth >= 0 ? '+' : ''}
                        {formatCurrency(scrubbedNetWorth.value - totalNetWorth, homeCurrency)} vs now
                      </span>
                    </span>
                  </div>
                ) : (
                  Math.abs(todayChangeNetWorth) >= 0.01 && (
                    <div className="mt-1">
                      <span className={cn(
                        "text-xs font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-0.5 backdrop-blur-md",
                        isNetWorthBlurred && "filter blur-md select-none pointer-events-none",
                        todayChangeNetWorth >= 0
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                          : "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                      )}>
                        {todayChangeNetWorth >= 0 ? (
                          <TrendingUp className="h-3 w-3 shrink-0 text-emerald-300" />
                        ) : (
                          <TrendingDown className="h-3 w-3 shrink-0 text-rose-300" />
                        )}
                        <span>
                          {todayChangeNetWorth >= 0 ? '+' : ''}
                          {formatCurrency(todayChangeNetWorth, homeCurrency)}
                          {' '}
                          ({formatPercent(todayChangeNetWorthPct)})
                        </span>
                      </span>
                    </div>
                  )
                )}
              </div>

              <NetWorthSparkline
                holdings={holdings}
                securities={securities}
                accounts={accounts}
                excludedAccountIds={netWorthExcludedAccounts}
                cashTotal={bankingData.totalCash + (investmentData.cashTotal || 0)}
                homeCurrency={homeCurrency}
                currentNetWorth={totalNetWorth}
                usdCadRate={usdCadRate}
                isBlurred={isNetWorthBlurred}
                onScrub={setScrubbedNetWorth}
              />
            </div>
            <p className="text-xs text-white/70 mt-2 font-medium flex items-center justify-between">
              <span>Investments + Bank Balances · {homeCurrency}{usdCadRate ? ` · 1 USD = ${usdCadRate.toFixed(4)} CAD` : ''}</span>
              {timeAgo && <span className="opacity-80 text-[10px]">Refreshed {timeAgo}</span>}
            </p>
          </CardContent>
        </Card>
        <Card className="glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300 bg-gradient-to-br from-emerald-500/10 to-emerald-600/5 dark:from-emerald-500/20 dark:to-emerald-900/10 border-emerald-200/50 dark:border-emerald-800/50">
          <CardContent className="p-6">
            <p className="text-xs text-emerald-600 dark:text-emerald-400 uppercase tracking-widest font-bold flex items-center gap-2 mb-2">
              <div className="p-1.5 bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-md"><TrendingUp className="h-4 w-4" /></div> Total Income
            </p>
            <p className={cn("text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 num tracking-tight drop-shadow-sm transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
              {formatCurrency(bankingData.totalIncome, homeCurrency)}
            </p>
            <p className="text-xs text-emerald-600/70 dark:text-emerald-400/70 mt-2 font-medium">For selected period</p>
          </CardContent>
        </Card>
        <Card className="glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300 bg-gradient-to-br from-rose-500/10 to-rose-600/5 dark:from-rose-500/20 dark:to-rose-900/10 border-rose-200/50 dark:border-rose-800/50">
          <CardContent className="p-6">
            <p className="text-xs text-rose-600 dark:text-rose-400 uppercase tracking-widest font-bold flex items-center gap-2 mb-2">
              <div className="p-1.5 bg-rose-500/20 text-rose-600 dark:text-rose-400 rounded-md"><TrendingDown className="h-4 w-4" /></div> Total Expenses
            </p>
            <p className={cn("text-2xl sm:text-3xl font-extrabold text-rose-700 dark:text-rose-400 num tracking-tight drop-shadow-sm transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
              {formatCurrency(bankingData.totalExpenses, homeCurrency)}
            </p>
            <p className="text-xs text-rose-600/70 dark:text-rose-400/70 mt-2 font-medium">For selected period</p>
          </CardContent>
        </Card>
        <Card className={cn(
          "glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300",
          bankingData.netCashFlow >= 0 
            ? 'bg-gradient-to-br from-sky-500/10 to-sky-600/5 dark:from-sky-500/20 dark:to-sky-900/10 border-sky-200/50 dark:border-sky-800/50' 
            : 'bg-gradient-to-br from-amber-500/10 to-amber-600/5 dark:from-amber-500/20 dark:to-amber-900/10 border-amber-200/50 dark:border-amber-800/50'
        )}>
          <CardContent className="p-6">
            <p className={cn("text-xs uppercase tracking-widest font-bold flex items-center gap-2 mb-2", bankingData.netCashFlow >= 0 ? "text-sky-600 dark:text-sky-400" : "text-amber-600 dark:text-amber-400")}>
              <div className={cn("p-1.5 rounded-md", bankingData.netCashFlow >= 0 ? "bg-sky-500/20 text-sky-600 dark:text-sky-400" : "bg-amber-500/20 text-amber-600 dark:text-amber-400")}><Activity className="h-4 w-4" /></div> Net Cash Flow
            </p>
            <p className={cn("text-2xl sm:text-3xl font-extrabold num tracking-tight drop-shadow-sm transition-all duration-300", bankingData.netCashFlow >= 0 ? "text-sky-700 dark:text-sky-400" : "text-amber-700 dark:text-amber-400", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
              {formatCurrency(bankingData.netCashFlow, homeCurrency)}
            </p>
            <p className={cn("text-xs mt-2 font-medium", bankingData.netCashFlow >= 0 ? "text-sky-600/70 dark:text-sky-400/70" : "text-amber-600/70 dark:text-amber-400/70")}>
              Income minus Expenses
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Cash Flow Runway & Inflow-Outflow Visual Breakdown */}
      <Card className="glass-card border border-border/60 overflow-hidden bg-card/60 backdrop-blur-md">
        <CardContent className="p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-md bg-primary/10 text-primary">
                <ArrowRightLeft className="h-4 w-4" />
              </div>
              <div>
                <h4 className="text-sm font-bold tracking-tight">Cash Flow Runway & Allocation</h4>
                <p className="text-[11px] text-muted-foreground">Inflows, operational outflows, and liquid runway cushion</p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {cashFlowMetrics.runwayMonths !== null && (
                <Badge variant="outline" className={cn(
                  "font-mono text-xs font-semibold px-2.5 py-1 border",
                  cashFlowMetrics.runwayMonths >= 6 
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20" 
                    : cashFlowMetrics.runwayMonths >= 3
                    ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                    : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                )}>
                  Runway: {cashFlowMetrics.runwayMonths >= 60 ? '5+ yrs' : `${cashFlowMetrics.runwayMonths.toFixed(1)} mos`} cash buffer
                </Badge>
              )}
              <Badge variant="outline" className={cn(
                "font-mono text-xs font-semibold px-2.5 py-1 border",
                cashFlowMetrics.savingsRate >= 20
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                  : cashFlowMetrics.savingsRate > 0
                  ? "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20"
                  : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
              )}>
                Savings Rate: {cashFlowMetrics.savingsRate.toFixed(1)}%
              </Badge>
            </div>
          </div>

          {/* Proportional Inflow vs Outflow Visual Bar */}
          <div className="space-y-1.5">
            <div className="h-3 w-full bg-muted/60 rounded-full overflow-hidden flex p-0.5">
              <div 
                className="h-full bg-rose-500 rounded-l-full transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(3, cashFlowMetrics.expenseRatio))}%` }}
                title={`Expenses: ${isOverviewBlurred ? '••••••' : formatCurrency(cashFlowMetrics.expenses, homeCurrency)} (${cashFlowMetrics.expenseRatio.toFixed(1)}%)`}
              />
              {cashFlowMetrics.savingsRate > 0 && (
                <div 
                  className="h-full bg-emerald-500 rounded-r-full transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.max(3, 100 - cashFlowMetrics.expenseRatio))}%` }}
                  title={`Savings Surplus: ${isOverviewBlurred ? '••••••' : formatCurrency(cashFlowMetrics.net, homeCurrency)} (${cashFlowMetrics.savingsRate.toFixed(1)}%)`}
                />
              )}
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono pt-0.5 flex-wrap gap-2">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-rose-500 inline-block" />
                Expenses: <strong className={cn("text-foreground transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>{formatCurrency(cashFlowMetrics.expenses, homeCurrency)}</strong>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500 inline-block" />
                {cashFlowMetrics.net >= 0 ? 'Surplus:' : 'Deficit:'}{' '}
                <strong className={cn(cashFlowMetrics.net >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400", "transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                  {formatCurrency(cashFlowMetrics.net, homeCurrency)}
                </strong>
              </span>
              <span className="flex items-center gap-1.5">
                Total Cash: <strong className={cn("text-foreground transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>{formatCurrency(cashFlowMetrics.totalCash, homeCurrency)}</strong>
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        <Card className="lg:col-span-5">
          <CardHeader className="pb-2 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="text-base flex items-center gap-2">Expenses</CardTitle>
              <p className="text-xs text-muted-foreground">Click a slice to drill down</p>
            </div>
            <div className="flex flex-col items-end gap-1.5 w-full sm:w-auto">
              <div className="flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto justify-end flex-wrap">
                <Select value={period} onValueChange={setPeriod}>
                  <SelectTrigger className="w-[105px] h-8 text-xs">
                    <SelectValue placeholder="Period" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="thisMonth">This Month</SelectItem>
                    <SelectItem value="lastMonth">Last Month</SelectItem>
                    <SelectItem value="ytd">Year to Date</SelectItem>
                    <SelectItem value="lastYear">Last Year</SelectItem>
                    <SelectItem value="all">All Time</SelectItem>
                    <SelectItem value="custom">Custom Range</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={groupingMode} onValueChange={(v) => setGroupingMode(v as any)}>
                  <SelectTrigger className="w-[105px] h-8 text-xs">
                    <SelectValue placeholder="Group by" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="category">Parent Category</SelectItem>
                    <SelectItem value="subcategory">Sub-category</SelectItem>
                  </SelectContent>
                </Select>

                {/* Category Selection Filter Popover */}
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className={cn(
                        "h-8 text-xs gap-1.5 shrink-0 transition-all cursor-pointer",
                        selectedCategoryFilter !== null && selectedCategoryFilter.length < bankingData.expensesByCategory.length && "border-primary/50 bg-primary/10 text-primary font-semibold"
                      )}
                      title="Select categories to include in pie chart & expenses summary"
                    >
                      <Filter className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">
                        {selectedCategoryFilter === null || selectedCategoryFilter.length === bankingData.expensesByCategory.length
                          ? "Categories (All)"
                          : `Categories (${activeCategories.length}/${bankingData.expensesByCategory.length})`}
                      </span>
                      <span className="sm:hidden">
                        {selectedCategoryFilter === null || selectedCategoryFilter.length === bankingData.expensesByCategory.length
                          ? "Categories"
                          : `Cat (${activeCategories.length})`}
                      </span>
                      {selectedCategoryFilter !== null && selectedCategoryFilter.length < bankingData.expensesByCategory.length && (
                        <span className="h-2 w-2 rounded-full bg-primary inline-block" />
                      )}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-80 p-3 shadow-lg border-border/80">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">Filter Categories</h4>
                          <p className="text-[11px] text-muted-foreground">Select categories for chart & summary</p>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-1.5 text-[11px] text-primary hover:text-primary cursor-pointer"
                            onClick={() => setSelectedCategoryFilter(null)}
                          >
                            Select All
                          </Button>
                          <span className="text-muted-foreground/30">|</span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                            onClick={() => setSelectedCategoryFilter([])}
                          >
                            Clear
                          </Button>
                        </div>
                      </div>

                      {bankingData.expensesByCategory.length > 5 && (
                        <Input
                          placeholder="Search categories..."
                          value={categorySearch}
                          onChange={(e) => setCategorySearch(e.target.value)}
                          className="h-7 text-xs"
                        />
                      )}

                      <div className="max-h-60 overflow-y-auto space-y-1 pr-1">
                        {displayedCategoriesInFilter.map((cat) => {
                          const isChecked = selectedCategoryFilter === null || selectedCategoryFilter.includes(cat.name);
                          const originalIndex = bankingData.expensesByCategory.findIndex(e => e.name === cat.name);
                          const color = CHART_COLORS[originalIndex % CHART_COLORS.length];
                          return (
                            <label
                              key={cat.name}
                              className={cn(
                                "flex items-center justify-between p-1.5 rounded-md hover:bg-muted/50 cursor-pointer text-xs transition-colors",
                                isChecked ? "text-foreground" : "text-muted-foreground/60"
                              )}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Checkbox
                                  checked={isChecked}
                                  onCheckedChange={(checked) => {
                                    const currentSelected = selectedCategoryFilter === null
                                      ? bankingData.expensesByCategory.map(e => e.name)
                                      : [...selectedCategoryFilter];
                                    
                                    if (checked) {
                                      const updated = [...currentSelected, cat.name];
                                      if (updated.length === bankingData.expensesByCategory.length) {
                                        setSelectedCategoryFilter(null);
                                      } else {
                                        setSelectedCategoryFilter(updated);
                                      }
                                    } else {
                                      const updated = currentSelected.filter(n => n !== cat.name);
                                      setSelectedCategoryFilter(updated);
                                      if (selectedCategory === cat.name) {
                                        setSelectedCategory(null);
                                      }
                                    }
                                  }}
                                />
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: color }}
                                />
                                <span className="truncate font-medium">{cat.name}</span>
                              </div>
                              <span className={cn("font-mono text-[11px] shrink-0 ml-2 transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                                {formatCurrency(cat.value, homeCurrency)}
                              </span>
                            </label>
                          );
                        })}
                        {displayedCategoriesInFilter.length === 0 && (
                          <p className="text-xs text-muted-foreground text-center py-3">No matching categories</p>
                        )}
                      </div>

                      {selectedCategoryFilter !== null && selectedCategoryFilter.length < bankingData.expensesByCategory.length && (
                        <div className="pt-2 border-t border-border/40 flex items-center justify-between text-[11px] text-muted-foreground font-medium">
                          <span>{activeCategories.length} of {bankingData.expensesByCategory.length} selected</span>
                          <Button
                            variant="link"
                            size="sm"
                            className="h-auto p-0 text-[11px] text-primary"
                            onClick={() => setSelectedCategoryFilter(null)}
                          >
                            Reset to all
                          </Button>
                        </div>
                      )}
                    </div>
                  </PopoverContent>
                </Popover>

                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="outline" size="icon" className="h-8 w-8 shrink-0" title="Manage Categories">
                      <Tags className="h-4 w-4" />
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="right" className="w-[90vw] sm:max-w-3xl overflow-y-auto p-0">
                    <Categories />
                  </SheetContent>
                </Sheet>
              </div>
              {period === 'custom' && (
                <div className="flex items-center gap-1">
                  <Input type="date" value={customStart} onChange={e => setCustomStart(e.target.value)} className="w-24 h-7 text-[10px] px-1 py-0.5" />
                  <span className="text-[10px] text-muted-foreground">to</span>
                  <Input type="date" value={customEnd} onChange={e => setCustomEnd(e.target.value)} className="w-24 h-7 text-[10px] px-1 py-0.5" />
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {activeCategories.length > 0 ? (
              <div className="h-[320px] sm:h-[350px] w-full relative flex items-center justify-center">
                {subCategoryPieData ? (
                  <>
                    <button
                      onClick={() => setSelectedCategory(null)}
                      className="absolute top-2 left-2 z-10 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors bg-background/80 backdrop-blur-sm rounded-md px-2 py-1 border border-border/50"
                    >
                      <ArrowLeft className="h-3 w-3" />
                      Back
                    </button>
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0">
                      <div className="text-center px-4 max-w-[150px]">
                        {hoveredExpenseSlice ? (
                          <div className="transition-all animate-in fade-in zoom-in-95 duration-150">
                            <p className="text-[11px] font-semibold text-rose-500 truncate">{hoveredExpenseSlice.name}</p>
                            <p className={cn("text-sm sm:text-base font-extrabold num text-foreground transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                              {formatCurrency(hoveredExpenseSlice.value, homeCurrency)}
                            </p>
                            <p className="text-[10px] font-mono font-bold text-muted-foreground">{hoveredExpenseSlice.percent?.toFixed(1)}%</p>
                          </div>
                        ) : (
                          <>
                            <p className="text-xs text-muted-foreground uppercase tracking-wider font-semibold truncate max-w-[150px]">{selectedCategory}</p>
                            <p className={cn("text-base font-bold num transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                              {formatCurrency(drillDownDetails?.total || 0, homeCurrency)}
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie 
                          data={subCategoryPieData} 
                          cx="50%" cy="50%" 
                          innerRadius="48%" outerRadius="80%" 
                          dataKey="value" stroke="none"
                          onMouseEnter={(entry: any) => {
                            const subTotal = subCategoryPieData.reduce((s, e) => s + e.value, 0);
                            const val = Number(entry.value) || 0;
                            const pct = subTotal > 0 ? (val / subTotal) * 100 : 0;
                            setHoveredExpenseSlice({ name: entry.name, value: val, percent: pct });
                          }}
                          onMouseLeave={() => setHoveredExpenseSlice(null)}
                          className="cursor-pointer"
                          label={({ percent }) => percent > 0.03 ? `${(percent * 100).toFixed(0)}%` : ''}
                        >
                          {subCategoryPieData.map((_entry, i) => (
                            <Cell 
                              key={i} 
                              fill={CHART_COLORS[i % CHART_COLORS.length]} 
                              className="transition-opacity duration-300"
                            />
                          ))}
                        </Pie>
                        <RechartsTooltip 
                          formatter={(value: number, name: string) => {
                            const subTotal = subCategoryPieData.reduce((s, e) => s + e.value, 0);
                            const pct = subTotal > 0 ? (value / subTotal) * 100 : 0;
                            return [
                              isOverviewBlurred
                                ? `•••••• (${pct.toFixed(1)}%)`
                                : `${formatCurrency(value, homeCurrency)} (${pct.toFixed(1)}%)`,
                              name
                            ];
                          }} 
                          contentStyle={{ fontSize: 12, borderRadius: 6 }} 
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </>
                ) : (
                  <>
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0">
                      <div className="text-center px-4 max-w-[150px]">
                        {hoveredExpenseSlice ? (
                          <div className="transition-all animate-in fade-in zoom-in-95 duration-150">
                            <p className="text-[11px] font-semibold text-rose-500 truncate">{hoveredExpenseSlice.name}</p>
                            <p className={cn("text-sm sm:text-base font-extrabold num text-foreground transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                              {formatCurrency(hoveredExpenseSlice.value, homeCurrency)}
                            </p>
                            <p className="text-[10px] font-mono font-bold text-muted-foreground">{hoveredExpenseSlice.percent?.toFixed(1)}%</p>
                          </div>
                        ) : (
                          <>
                            <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Total Expenses</p>
                            <p className={cn("text-sm sm:text-base font-bold num transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                              {formatCurrency(activeTotalExpensesValue, homeCurrency)}
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie 
                          data={activeCategories} 
                          cx="50%" cy="50%" 
                          innerRadius="48%" outerRadius="80%" 
                          dataKey="value" stroke="none"
                          onClick={(data) => {
                            setSelectedCategory(selectedCategory === data.name ? null : data.name);
                            setHoveredExpenseSlice(null);
                          }}
                          onMouseEnter={(entry: any) => {
                            const val = Number(entry.value) || 0;
                            const pct = activeTotalExpensesValue > 0 ? (val / activeTotalExpensesValue) * 100 : 0;
                            setHoveredExpenseSlice({ name: entry.name, value: val, percent: pct });
                          }}
                          onMouseLeave={() => setHoveredExpenseSlice(null)}
                          className="cursor-pointer"
                          label={({ percent }) => percent > 0.03 ? `${(percent * 100).toFixed(0)}%` : ''}
                        >
                          {activeCategories.map((entry, i) => (
                            <Cell 
                              key={i} 
                              fill={CHART_COLORS[i % CHART_COLORS.length]} 
                              opacity={selectedCategory ? (selectedCategory === entry.name ? 1 : 0.3) : 1}
                              className="transition-opacity duration-300"
                            />
                          ))}
                        </Pie>
                        <RechartsTooltip 
                          formatter={(value: number, name: string) => {
                            const pct = activeTotalExpensesValue > 0 ? (value / activeTotalExpensesValue) * 100 : 0;
                            return [
                              isOverviewBlurred
                                ? `•••••• (${pct.toFixed(1)}%)`
                                : `${formatCurrency(value, homeCurrency)} (${pct.toFixed(1)}%)`,
                              name
                            ];
                          }} 
                          contentStyle={{ fontSize: 12, borderRadius: 6 }} 
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </>
                )}
              </div>
            ) : (
              <div className="h-[320px] sm:h-[350px] flex flex-col items-center justify-center text-muted-foreground text-sm gap-2">
                <p>No categories selected</p>
                <Button variant="outline" size="sm" onClick={() => setSelectedCategoryFilter(null)} className="text-xs">
                  Select All Categories
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Drill-down Details or Top Summary */}
        <Card className="lg:col-span-7 flex flex-col">
          <CardHeader className="pb-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 space-y-0">
            <div className="flex items-center gap-2">
              {drillDownDetails && (
                <Button 
                  variant="ghost" 
                  size="icon" 
                  className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted"
                  onClick={() => setSelectedCategory(null)}
                  title="Back to Top Expenses"
                >
                  <ArrowLeft className="h-4 w-4" />
                </Button>
              )}
              <div>
                <CardTitle className="text-base">
                  {drillDownDetails ? `Drill-down: ${drillDownDetails.category}` : 'Top Expenses Summary'}
                </CardTitle>
                {drillDownDetails && (
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Drill-down breakdown for the selected period
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {bankingAccounts.length + 1 > 5 ? (
                <SearchableSelect
                  options={[{ value: 'all', label: 'All Accounts' }, ...bankingAccounts.map(a => ({ value: a.id, label: a.name }))]}
                  value={selectedBankingAccountId}
                  onValueChange={setSelectedBankingAccountId}
                  placeholder="All Accounts"
                  className="w-[140px] h-8 text-xs"
                />
              ) : (
                <Select value={selectedBankingAccountId} onValueChange={setSelectedBankingAccountId}>
                  <SelectTrigger className="w-[140px] h-8 text-xs">
                    <SelectValue placeholder="All Accounts" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Accounts</SelectItem>
                    {bankingAccounts.map(acc => (
                      <SelectItem key={acc.id} value={acc.id}>{acc.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {drillDownDetails && (
                <div className="text-right">
                  <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Total Expense</p>
                  <p className={cn("text-2xl font-black text-rose-600 dark:text-rose-400 num tracking-tight drop-shadow-xs transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                    {formatCurrency(drillDownDetails.total, homeCurrency)}
                  </p>
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent className="flex-1 overflow-auto">
            {drillDownDetails ? (
              <div className="space-y-6">
                <div>
                  <h4 className="text-sm font-semibold mb-3 border-b pb-1 text-muted-foreground">By Account</h4>
                  <div className="space-y-2">
                    {drillDownDetails.byAccount.map((acc, i) => (
                      <div key={i} className="flex justify-between items-center text-sm">
                        <span>{acc.name}</span>
                        <span className={cn("font-medium num transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                          {formatCurrency(acc.value, homeCurrency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-3 border-b pb-1">
                    <h4 className="text-sm font-semibold text-muted-foreground">
                      {drillDownDetails.subCatGroups && drillDownDetails.subCatGroups.length > 0 ? 'Sub-categories Breakdown' : 'Recent Transactions'}
                    </h4>
                    {drillDownDetails.subCatGroups && drillDownDetails.subCatGroups.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (expandedSubCats.size === drillDownDetails.subCatGroups.length) {
                            setExpandedSubCats(new Set());
                          } else {
                            setExpandedSubCats(new Set(drillDownDetails.subCatGroups.map(g => g.subCategory)));
                          }
                        }}
                        className="text-[11px] text-primary hover:underline font-medium cursor-pointer"
                      >
                        {expandedSubCats.size === drillDownDetails.subCatGroups.length ? 'Collapse all' : 'Expand all'}
                      </button>
                    )}
                  </div>
                  {drillDownDetails.subCatGroups && drillDownDetails.subCatGroups.length > 0 ? (
                    <div className="space-y-2">
                      {drillDownDetails.subCatGroups.map((group, gIdx) => {
                        const isExpanded = expandedSubCats.has(group.subCategory);
                        return (
                          <div key={gIdx} className="rounded-lg border border-border/40 bg-muted/20 overflow-hidden transition-all">
                            <button
                              type="button"
                              onClick={() => toggleSubCat(group.subCategory)}
                              className="w-full flex justify-between items-center p-2.5 text-left hover:bg-muted/40 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {isExpanded ? (
                                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                                ) : (
                                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                                )}
                                <span className="text-xs font-bold uppercase tracking-wider text-foreground/90 truncate">
                                  {group.subCategory}
                                </span>
                                <span className="text-[11px] text-muted-foreground font-normal">
                                  ({group.transactions.length})
                                </span>
                              </div>
                              <span className={cn("text-xs font-bold num text-rose-600 dark:text-rose-400 shrink-0 ml-2 transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                                {formatCurrency(group.total, homeCurrency)}
                              </span>
                            </button>
                            {isExpanded && (
                              <div className="px-3 pb-2 pt-0.5 space-y-1 border-t border-border/20 bg-background/30">
                                {group.transactions.map((t, i) => (
                                  <div key={i} className="flex justify-between items-start py-1 text-xs border-b border-border/15 last:border-0">
                                    <div>
                                      <p className="font-medium">{t.payee || 'Unnamed'}</p>
                                      <p className="text-[11px] text-muted-foreground">{t.date}</p>
                                    </div>
                                    <p className={cn("font-medium num text-rose-600 dark:text-rose-400 transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                                      {formatCurrency(Math.abs(t.amount), homeCurrency)}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {drillDownDetails.transactions.map((t, i) => (
                        <div key={i} className="flex justify-between items-start py-1.5 border-b border-border/50 last:border-0">
                          <div>
                            <p className="text-sm font-medium">{t.payee || 'Unnamed'}</p>
                            <p className="text-xs text-muted-foreground">{t.date}</p>
                          </div>
                          <p className={cn("text-sm font-medium num text-rose-600 dark:text-rose-400 transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                            {formatCurrency(Math.abs(t.amount), homeCurrency)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-sm text-muted-foreground mb-4 flex-wrap gap-2">
                  <p>Select a category from the chart to view details, or review the included expenses below.</p>
                  {selectedCategoryFilter !== null && selectedCategoryFilter.length < bankingData.expensesByCategory.length && (
                    <Badge variant="outline" className="text-[11px] border-primary/30 text-primary font-medium shrink-0">
                      Filtered: {activeCategories.length} / {bankingData.expensesByCategory.length}
                    </Badge>
                  )}
                </div>
                <div className="space-y-3">
                  {activeCategories.slice(0, 8).map((e, i) => (
                    <div key={i} className="flex items-center justify-between group cursor-pointer hover:bg-muted/30 p-2 rounded-md transition-colors" onClick={() => setSelectedCategory(e.name)}>
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] + '20', color: CHART_COLORS[i % CHART_COLORS.length] }}>
                          {i + 1}
                        </div>
                        <span className="font-medium text-sm truncate">{e.name}</span>
                      </div>
                      <span className={cn("font-extrabold text-base text-rose-600 dark:text-rose-400 num shrink-0 ml-2 transition-all duration-300", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                        {formatCurrency(e.value, homeCurrency)}
                      </span>
                    </div>
                  ))}
                  {activeCategories.length === 0 && (
                    <div className="py-8 text-center space-y-2">
                      <p className="text-sm text-muted-foreground">No categories selected.</p>
                      <Button variant="outline" size="sm" onClick={() => setSelectedCategoryFilter(null)} className="text-xs">
                        Reset to All Categories
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Investment Accounts Overview */}
      <Card className="glass-card border border-border/60 shadow-lg overflow-hidden">
        <CardHeader className="pb-3 flex flex-row items-center justify-between bg-gradient-to-r from-indigo-500/5 via-transparent to-violet-500/5 dark:from-indigo-500/10 dark:to-violet-500/10">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <div className="p-1.5 bg-indigo-500/15 rounded-lg">
                <Briefcase className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              </div>
              Investment Accounts Overview
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              {investmentOverviewData.portfolioRows.length} portfolio{investmentOverviewData.portfolioRows.length !== 1 ? 's' : ''} · {homeCurrency}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {histLoading && (
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground animate-pulse mr-1">
                <RefreshCw className="h-3 w-3 animate-spin text-indigo-500" />
                <span>Loading...</span>
              </div>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted/50"
              onClick={toggleOverviewBlur}
              title={isOverviewBlurred ? "Show Values" : "Hide Values"}
            >
              {isOverviewBlurred ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-sm">
              <thead>
                <tr className="bg-muted/30 dark:bg-muted/10 border-b border-border/60">
                  <th className="py-2.5 pl-4 pr-2 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Portfolio / Account</th>
                  <th className="py-2.5 px-3 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Book Value</th>
                  <th className="py-2.5 px-3 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Market Value</th>
                  <th className="py-2.5 px-3 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Today</th>
                  <th className="py-2.5 px-3 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">5 Days</th>
                  <th className="py-2.5 px-3 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">30 Days</th>
                  <th className="py-2.5 px-3 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">1 Year</th>
                  <th className="py-2.5 px-3 pr-4 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">YTD</th>
                </tr>
              </thead>
              <tbody>
                {investmentOverviewData.portfolioRows.map((pg) => {
                  const isExpanded = expandedPortfolios.has(pg.portfolioId);
                  return (
                    <Fragment key={pg.portfolioId}>
                      {/* Portfolio summary row */}
                      <tr 
                        className="group cursor-pointer bg-gradient-to-r from-muted/20 to-transparent hover:from-muted/40 dark:from-muted/10 dark:hover:from-muted/20 border-b border-border/40 transition-colors"
                        onClick={() => togglePortfolio(pg.portfolioId)}
                      >
                        <td className="py-3 pl-4 pr-2">
                          <div className="flex items-center gap-2">
                            <div className="text-muted-foreground/70 group-hover:text-foreground transition-colors">
                              {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            </div>
                            <div>
                              <div className="font-semibold text-foreground">{pg.portfolioName}</div>
                              <div className="text-[10px] text-muted-foreground">
                                {pg.accounts.length} account{pg.accounts.length !== 1 ? 's' : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className={cn("py-3 px-3 text-right font-semibold num tabular-nums", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                          {formatCompactCurrency(pg.bookValue, homeCurrency)}
                        </td>
                        <td className={cn("py-3 px-3 text-right font-bold num tabular-nums", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                          {formatCompactCurrency(pg.marketValue, homeCurrency)}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-[13px]">
                          {renderChange(pg.today.dollar, pg.today.percent)}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-[13px]">
                          {renderChange(pg['5d'].dollarChange, pg['5d'].pctChange)}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-[13px]">
                          {renderChange(pg['30d'].dollarChange, pg['30d'].pctChange)}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-[13px]">
                          {renderChange(pg['1y'].dollarChange, pg['1y'].pctChange)}
                        </td>
                        <td className="py-3 px-3 pr-4 text-right tabular-nums text-[13px]">
                          {renderChange(pg.ytd.dollarChange, pg.ytd.pctChange)}
                        </td>
                      </tr>
                      {/* Expanded account rows */}
                      {isExpanded && pg.accounts.map((row, idx) => (
                        <tr
                          key={`account-${pg.portfolioId}-${idx}`}
                          className="hover:bg-muted/10 transition-colors border-b border-border/20 last:border-border/40"
                        >
                          <td className="py-2.5 pl-12 pr-2">
                            <div className="font-medium text-foreground/90 text-[13px]">{row.account.name}</div>
                            <div className="text-[10px] text-muted-foreground flex items-center gap-1.5 mt-0.5">
                              {row.account.institution && <span>{row.account.institution}</span>}
                              {row.account.institution && <span className="text-border">·</span>}
                              <span className="bg-muted/60 dark:bg-muted/30 px-1.5 py-px rounded text-[9px] font-medium uppercase tracking-wider">{row.account.type}</span>
                            </div>
                          </td>
                          <td className={cn("py-2.5 px-3 text-right text-[13px] num tabular-nums text-muted-foreground", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                            {formatCompactCurrency(row.bookValue, homeCurrency)}
                          </td>
                          <td className={cn("py-2.5 px-3 text-right text-[13px] font-medium num tabular-nums", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                            {formatCompactCurrency(row.marketValue, homeCurrency)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-[12px]">
                            {renderChange(row.today.dollar, row.today.percent)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-[12px]">
                            {renderChange(row['5d'].dollarChange, row['5d'].pctChange)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-[12px]">
                            {renderChange(row['30d'].dollarChange, row['30d'].pctChange)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-[12px]">
                            {renderChange(row['1y'].dollarChange, row['1y'].pctChange)}
                          </td>
                          <td className="py-2.5 px-3 pr-4 text-right tabular-nums text-[12px]">
                            {renderChange(row.ytd.dollarChange, row.ytd.pctChange)}
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
                {investmentOverviewData.portfolioRows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-muted-foreground">
                      No investment accounts found
                    </td>
                  </tr>
                )}
              </tbody>
              {investmentOverviewData.portfolioRows.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-border/80 bg-gradient-to-r from-indigo-500/5 to-violet-500/5 dark:from-indigo-500/10 dark:to-violet-500/10">
                    <td className="py-3 pl-4 pr-2 font-bold text-foreground">Grand Total</td>
                    <td className={cn("py-3 px-3 text-right font-bold num tabular-nums", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                      {formatCompactCurrency(investmentOverviewData.totals.bookValue, homeCurrency)}
                    </td>
                    <td className={cn("py-3 px-3 text-right font-extrabold num tabular-nums", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                      {formatCompactCurrency(investmentOverviewData.totals.marketValue, homeCurrency)}
                    </td>
                    <td className="py-3 px-3 text-right font-bold tabular-nums text-[13px]">
                      {renderChange(investmentOverviewData.totals.today.dollar, investmentOverviewData.totals.today.percent)}
                    </td>
                    <td className="py-3 px-3 text-right font-bold tabular-nums text-[13px]">
                      {renderChange(investmentOverviewData.totals['5d'].dollarChange, investmentOverviewData.totals['5d'].pctChange)}
                    </td>
                    <td className="py-3 px-3 text-right font-bold tabular-nums text-[13px]">
                      {renderChange(investmentOverviewData.totals['30d'].dollarChange, investmentOverviewData.totals['30d'].pctChange)}
                    </td>
                    <td className="py-3 px-3 text-right font-bold tabular-nums text-[13px]">
                      {renderChange(investmentOverviewData.totals['1y'].dollarChange, investmentOverviewData.totals['1y'].pctChange)}
                    </td>
                    <td className="py-3 px-3 pr-4 text-right font-bold tabular-nums text-[13px]">
                      {renderChange(investmentOverviewData.totals.ytd.dollarChange, investmentOverviewData.totals.ytd.pctChange)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
    <div className="xl:col-span-1 self-start xl:sticky xl:top-6">
      <MarketNews 
        refreshTrigger={refreshTrigger} 
        onRefresh={() => {
          setIsRefreshing(true);
          setRefreshTrigger(prev => prev + 1);
          setTimeout(() => setIsRefreshing(false), 1000);
        }}
        isRefreshing={isRefreshing}
      />
    </div>
  </div>
</div>
  );
}

