import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useAssetCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useAppSettings } from '../hooks/useFinanceData';
import { SearchableSelect } from '@/components/SearchableSelect';
import { useState, useMemo, useEffect } from 'react';
import { useLocation } from 'wouter';
import { useRefreshTimer } from '../hooks/useRefreshTimer';
import { db } from '@/lib/db';
import { formatCurrency, formatPercent } from '@/lib/csvUtils';
import { startOfYear, endOfYear, startOfMonth, endOfMonth, subMonths, subYears, isWithinInterval, parseISO } from 'date-fns';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PieChart, Pie, Cell, Tooltip as RechartsTooltip, ResponsiveContainer, Legend, LineChart, Line, XAxis, YAxis, CartesianGrid, Area, AreaChart, ComposedChart, Bar } from 'recharts';
import { TrendingUp, TrendingDown, ArrowRightLeft, DollarSign, Briefcase, Activity, RefreshCw, Eye, EyeOff, ArrowLeft, Tags, Hash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { fetchQuotes, fetchHistoricalPrices } from '@/lib/marketData';
import { APP_NAME } from '@/config';
import { MarketOverview } from '@/components/MarketOverview';
import { MarketNews } from '@/components/MarketNews';
import { Switch } from '@/components/ui/switch';
import { useShowFullNumbers } from '@/hooks/useShowFullNumbers';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import Categories from '@/pages/Categories';

const CHART_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4', '#ec4899', '#84cc16'];

export default function OverviewDashboard() {
  const { timeAgo, updateRefreshTime } = useRefreshTimer();
  const [showFullNumbers, setShowFullNumbers] = useShowFullNumbers();
const [period, setPeriod] = useState<string>('ytd');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  
  const [usdCadRate, setUsdCadRate] = useState<number | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [groupingMode, setGroupingMode] = useState<'category' | 'subcategory'>('category');
  const [selectedBankingAccountId, setSelectedBankingAccountId] = useState<string>('all');

  useEffect(() => {
    setSelectedCategory(null);
  }, [groupingMode]);

  const [isNetWorthBlurred, setIsNetWorthBlurred] = useState(() => {
    const remember = localStorage.getItem('finney_remember_blur_state') === 'true';
    if (remember) {
      const saved = localStorage.getItem('finney_hide_net_worth');
      return saved !== 'false';
    }
    return true;
  });

  const toggleNetWorthBlur = () => {
    setIsNetWorthBlurred(prev => {
      const nextVal = !prev;
      const remember = localStorage.getItem('finney_remember_blur_state') === 'true';
      if (remember) {
        localStorage.setItem('finney_hide_net_worth', String(nextVal));
      } else {
        localStorage.removeItem('finney_hide_net_worth');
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

  const defaultExpenseAccountId = appSettingsQuery.data?.defaultExpenseAccountId;
  useEffect(() => {
    if (defaultExpenseAccountId) {
      setSelectedBankingAccountId(defaultExpenseAccountId);
    }
  }, [defaultExpenseAccountId]);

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
  const [netWorthExcludedAccounts, setNetWorthExcludedAccounts] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem('finney_net_worth_excluded_accounts');
      if (stored) return JSON.parse(stored);
    } catch {}
    return [];
  });

  useEffect(() => {
    if (!accounts || accounts.length === 0) return;

    const hasExcludedKey = localStorage.getItem('finney_net_worth_excluded_accounts') !== null;
    const hasIncludedKey = localStorage.getItem('finney_net_worth_accounts') !== null;

    if (!hasExcludedKey && hasIncludedKey) {
      try {
        const storedIncluded = localStorage.getItem('finney_net_worth_accounts');
        if (storedIncluded) {
          const includedList: string[] = JSON.parse(storedIncluded);
          const excludedList = accounts
            .map(a => a.id)
            .filter(id => !includedList.includes(id));

          setNetWorthExcludedAccounts(excludedList);
          localStorage.setItem('finney_net_worth_excluded_accounts', JSON.stringify(excludedList));
          localStorage.removeItem('finney_net_worth_accounts');
        }
      } catch (e) {
        console.error("Failed to migrate net worth settings in OverviewDashboard:", e);
      }
    } else {
      try {
        const stored = localStorage.getItem('finney_net_worth_excluded_accounts');
        setNetWorthExcludedAccounts(stored ? JSON.parse(stored) : []);
      } catch {}
    }
  }, [location, accounts]);

  const isLoading = portfoliosQuery.isLoading || accountsQuery.isLoading || holdingsQuery.isLoading || securitiesQuery.isLoading || pricesQuery.isLoading || contributionsQuery.isLoading || categoriesQuery.isLoading || assetCategoriesQuery.isLoading || ledgerTxQuery.isLoading || ledgerSplitsQuery.isLoading || allTransactionsQuery.isLoading || appSettingsQuery.isLoading;

  const [isOverviewBlurred, setIsOverviewBlurred] = useState(() => {
    const remember = localStorage.getItem('finney_remember_blur_state') === 'true';
    if (remember) {
      const saved = localStorage.getItem('finney_hide_investment_overview');
      return saved !== 'false';
    }
    return true;
  });

  const toggleOverviewBlur = () => {
    setIsOverviewBlurred(prev => {
      const nextVal = !prev;
      const remember = localStorage.getItem('finney_remember_blur_state') === 'true';
      if (remember) {
        localStorage.setItem('finney_hide_investment_overview', String(nextVal));
      } else {
        localStorage.removeItem('finney_hide_investment_overview');
      }
      return nextVal;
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
    const accMap = new Map((accounts || []).filter(a => !!a.portfolioId).map(a => [a.id, a]));
    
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
      let marketValue = bookVal;

      if (price && sec && acct) {
        const priceCcy = price.currency || sec.currency;
        let rawMV = shares * price.price;
        // Step 1: price currency → account currency
        if (priceCcy === 'USD' && acct.currency === 'CAD') rawMV *= rate;
        else if (priceCcy === 'CAD' && acct.currency === 'USD') rawMV /= rate;
        // Step 2: account currency → home currency
        if (homeCurrency === 'CAD' && acct.currency === 'USD') rawMV *= rate;
        else if (homeCurrency === 'USD' && acct.currency === 'CAD') rawMV /= rate;
        marketValue = rawMV;
      } else if (acct) {
        // Fallback: convert book value from account currency to home currency
        if (homeCurrency === 'CAD' && acct.currency === 'USD') marketValue *= rate;
        else if (homeCurrency === 'USD' && acct.currency === 'CAD') marketValue /= rate;
      }
      
      totalMarketValue += isNaN(marketValue) ? 0 : marketValue;
    }

    return {
      totalMarketValue: totalMarketValue + cashTotal,
      cashTotal
    };
  }, [accounts, holdings, securities, prices, usdCadRate, homeCurrency, netWorthExcludedAccounts]);

  const investmentOverviewData = useMemo(() => {
    const rate = usdCadRate || 1;
    const priceMap = new Map((prices || []).map(p => [p.symbol, p]));
    const securityMap = new Map((securities || []).map(s => [s.id, s]));

    const accountRows = investmentAccounts.map(acc => {
      // 1. Current Cash
      let cashHome = 0;
      if (acc.balances) {
        if (homeCurrency === 'CAD') {
          cashHome = (acc.balances['CAD'] || 0) + (acc.balances['USD'] || 0) * rate;
        } else {
          cashHome = (acc.balances['USD'] || 0) + (acc.balances['CAD'] || 0) / rate;
        }
      }

      // 2. Holdings current book & market values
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

        // Convert book value to home currency
        const bookCcy = sec?.currency || acc.currency || 'CAD';
        let baseBook = bookVal;
        if (bookCcy !== homeCurrency) {
          if (homeCurrency === 'CAD' && bookCcy === 'USD') {
            baseBook *= rate;
          } else if (homeCurrency === 'USD' && bookCcy === 'CAD') {
            baseBook /= rate;
          }
        }
        holdingsBookHome += baseBook;

        // Convert current market value to home currency
        let marketVal = bookVal;
        if (price && sec) {
          const priceCcy = price.currency || sec.currency;
          let rawMV = shares * price.price;
          // price ccy -> account ccy
          if (priceCcy === 'USD' && acc.currency === 'CAD') rawMV *= rate;
          else if (priceCcy === 'CAD' && acc.currency === 'USD') rawMV /= rate;
          // account ccy -> home ccy
          if (homeCurrency === 'CAD' && acc.currency === 'USD') rawMV *= rate;
          else if (homeCurrency === 'USD' && acc.currency === 'CAD') rawMV /= rate;
          marketVal = rawMV;

          // Today change calculation
          let rawDayChange = shares * (price.change || 0);
          if (priceCcy === 'USD' && acc.currency === 'CAD') rawDayChange *= rate;
          else if (priceCcy === 'CAD' && acc.currency === 'USD') rawDayChange /= rate;
          if (homeCurrency === 'CAD' && acc.currency === 'USD') rawDayChange *= rate;
          else if (homeCurrency === 'USD' && acc.currency === 'CAD') rawDayChange /= rate;
          todayChangeHome += rawDayChange;
        } else {
          if (homeCurrency === 'CAD' && acc.currency === 'USD') marketVal *= rate;
          else if (homeCurrency === 'USD' && acc.currency === 'CAD') marketVal /= rate;
        }
        holdingsMarketHome += marketVal;
      }

      const currentMarketValue = holdingsMarketHome + cashHome;
      const currentBookValue = holdingsBookHome + cashHome;

      // 3. Historical change calculations
      const computeHistChange = (period: string) => {
        const hPrices = histPrices[period] || {};
        const histRate = hPrices['USDCAD=X'] ?? rate;

        let histHoldingsMVHome = 0;
        for (const h of accHoldings) {
          const sec = securityMap.get(h.securityId);
          if (!sec) continue;
          const price = priceMap.get(sec.symbol);
          const histPriceVal = hPrices[sec.symbol] ?? price?.price ?? 0;
          const priceCcy = price?.currency || sec.currency;
          const shares = Number(h.shares) || 0;

          let rawHistMV = shares * histPriceVal;
          if (priceCcy === 'USD' && acc.currency === 'CAD') rawHistMV *= histRate;
          else if (priceCcy === 'CAD' && acc.currency === 'USD') rawHistMV /= histRate;
          if (homeCurrency === 'CAD' && acc.currency === 'USD') rawHistMV *= histRate;
          else if (homeCurrency === 'USD' && acc.currency === 'CAD') rawHistMV /= histRate;

          histHoldingsMVHome += rawHistMV;
        }

        const histTotalValue = histHoldingsMVHome + cashHome;
        const dollarChange = currentMarketValue - histTotalValue;
        const pctChange = histTotalValue > 0 ? (dollarChange / histTotalValue) * 100 : 0;
        return { dollarChange, pctChange };
      };

      const changeToday = todayChangeHome;
      const changeTodayPct = (currentMarketValue - todayChangeHome) > 0 
        ? (todayChangeHome / (currentMarketValue - todayChangeHome)) * 100 
        : 0;

      const change5d = computeHistChange('5d');
      const change30d = computeHistChange('1mo');
      const change1y = computeHistChange('1y');
      const changeYtd = computeHistChange('ytd');

      return {
        account: acc,
        bookValue: currentBookValue,
        marketValue: currentMarketValue,
        today: { dollar: changeToday, percent: changeTodayPct },
        '5d': change5d,
        '30d': change30d,
        '1y': change1y,
        ytd: changeYtd,
      };
    });

    // Compute Totals
    let totalBookValue = 0;
    let totalMarketValue = 0;
    let totalTodayDollar = 0;
    let total5dDollar = 0;
    let total30dDollar = 0;
    let total1yDollar = 0;
    let totalYtdDollar = 0;

    for (const r of accountRows) {
      totalBookValue += r.bookValue;
      totalMarketValue += r.marketValue;
      totalTodayDollar += r.today.dollar;
      total5dDollar += r['5d'].dollarChange;
      total30dDollar += r['30d'].dollarChange;
      total1yDollar += r['1y'].dollarChange;
      totalYtdDollar += r.ytd.dollarChange;
    }

    const totalTodayPercent = (totalMarketValue - totalTodayDollar) > 0 
      ? (totalTodayDollar / (totalMarketValue - totalTodayDollar)) * 100 
      : 0;
    const total5dPercent = (totalMarketValue - total5dDollar) > 0 
      ? (total5dDollar / (totalMarketValue - total5dDollar)) * 100 
      : 0;
    const total30dPercent = (totalMarketValue - total30dDollar) > 0 
      ? (total30dDollar / (totalMarketValue - total30dDollar)) * 100 
      : 0;
    const total1yPercent = (totalMarketValue - total1yDollar) > 0 
      ? (total1yDollar / (totalMarketValue - total1yDollar)) * 100 
      : 0;
    const totalYtdPercent = (totalMarketValue - totalYtdDollar) > 0 
      ? (totalYtdDollar / (totalMarketValue - totalYtdDollar)) * 100 
      : 0;

    return {
      rows: accountRows,
      totals: {
        bookValue: totalBookValue,
        marketValue: totalMarketValue,
        today: { dollar: totalTodayDollar, percent: totalTodayPercent },
        '5d': { dollarChange: total5dDollar, pctChange: total5dPercent },
        '30d': { dollarChange: total30dDollar, pctChange: total30dPercent },
        '1y': { dollarChange: total1yDollar, pctChange: total1yPercent },
        ytd: { dollarChange: totalYtdDollar, pctChange: totalYtdPercent },
      }
    };
  }, [accounts, holdings, securities, prices, usdCadRate, homeCurrency, histPrices, investmentAccounts]);

  // Banking / Expense Calculations
  const bankingData = useMemo(() => {
    const isAccIncluded = (id: string) => {
      return !netWorthExcludedAccounts.includes(id);
    };    const BANKING_TYPES = ['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'];
    const bankingAccounts = (accounts || []).filter(a => (BANKING_TYPES.includes(a.type) || !a.portfolioId || a.portfolioId === 'default') && isAccIncluded(a.id));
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
      const stored = localStorage.getItem('finney_income_accounts');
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

    const validTxs = (ledgerTx || []).filter(t => {
      if (selectedBankingAccountId !== 'all' && t.accountId !== selectedBankingAccountId) return false;
      try {
        const d = parseISO(t.date);
        return isWithinInterval(d, { start: dateRange.start, end: dateRange.end });
      } catch { return false; }
    });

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
            
            const arr = catDetails.get(key) || [];
            arr.push({ ...t, amount: s.amount, accountId: t.accountId });
            catDetails.set(key, arr);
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
          
          const arr = catDetails.get(key) || [];
          arr.push(t);
          catDetails.set(key, arr);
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
      catDetails
    };
  }, [accounts, ledgerTx, ledgerSplits, categories, investmentTransactions, dateRange, usdCadRate, homeCurrency, groupingMode, netWorthExcludedAccounts, selectedBankingAccountId]);

  const totalExpensesValue = useMemo(() => bankingData.expensesByCategory.reduce((sum, item) => sum + item.value, 0), [bankingData.expensesByCategory]);

  const totalNetWorth = investmentData.totalMarketValue + bankingData.totalCash;

  const accMap = new Map((accounts || []).map(a => [a.id, a]));
  
  const drillDownDetails = useMemo(() => {
    if (!selectedCategory || !bankingData.catDetails.has(selectedCategory)) return null;
    
    const txs = bankingData.catDetails.get(selectedCategory) || [];
    
    const byAcc = new Map<string, number>();
    for (const t of txs) {
      const accName = accMap.get(t.accountId)?.name || 'Unknown';
      byAcc.set(accName, (byAcc.get(accName) || 0) + Math.abs(t.amount));
    }
    
    return {
      category: selectedCategory,
      total: bankingData.expensesByCategory.find(e => e.name === selectedCategory)?.value || 0,
      byAccount: Array.from(byAcc.entries()).map(([name, value]) => ({ name, value })).sort((a,b) => b.value - a.value),
      transactions: [...txs].sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 15)
    };
  }, [selectedCategory, bankingData, accMap]);

  if (isLoading) {
    let loadingMsg = "Loading finance data...";
    if (portfoliosQuery.isLoading) loadingMsg = "Loading portfolios...";
    else if (accountsQuery.isLoading) loadingMsg = "Loading accounts...";
    else if (holdingsQuery.isLoading) loadingMsg = "Loading holdings...";
    else if (securitiesQuery.isLoading) loadingMsg = "Loading securities...";
    else if (pricesQuery.isLoading) loadingMsg = "Loading current prices...";
    else if (contributionsQuery.isLoading) loadingMsg = "Loading contributions...";
    else if (categoriesQuery.isLoading) loadingMsg = "Loading expense categories...";
    else if (ledgerTxQuery.isLoading || ledgerSplitsQuery.isLoading) loadingMsg = "Loading ledger transactions...";
    else if (allTransactionsQuery.isLoading) loadingMsg = "Loading investment transactions...";
    
    return (
      <div className="p-8 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground min-h-[200px]">
        <RefreshCw className="h-6 w-6 animate-spin text-primary" />
        <span>{loadingMsg}</span>
      </div>
    );
  }

  const renderChange = (dollar: number, percent: number) => {
    if (Math.abs(dollar) < 0.01) {
      return (
        <span className={cn("text-muted-foreground font-medium", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
          {formatCurrency(0, homeCurrency)} (0.00%)
        </span>
      );
    }
    const isPositive = dollar >= 0;
    const colorClass = isPositive ? "text-emerald-600 dark:text-emerald-400 font-semibold" : "text-rose-600 dark:text-rose-400 font-semibold";
    const sign = isPositive ? "+" : "";
    return (
      <span className={cn(colorClass, isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
        {sign}{formatCurrency(dollar, homeCurrency)} ({sign}{percent.toFixed(2)}%)
      </span>
    );
  };

  return (
    <div className="p-4 sm:p-6 pt-2 space-y-4">
      <MarketOverview refreshTrigger={refreshTrigger} />

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
        
        <div className="xl:col-span-3 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        <Card className="glass-card bg-gradient-to-br from-indigo-500 to-blue-700 text-white border-none shadow-lg shadow-blue-500/20 hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300">
          <CardContent className="p-6">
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
              </div>
            </div>
            <p className={cn(
              "text-2xl sm:text-3xl font-extrabold tracking-tight num transition-all duration-300",
              isNetWorthBlurred && "filter blur-md select-none pointer-events-none"
            )}>
              {formatCurrency(totalNetWorth, homeCurrency)}
            </p>
            <p className="text-xs text-white/70 mt-2 font-medium">Investments + Bank Balances · {homeCurrency}{usdCadRate ? ` · 1 USD = ${usdCadRate.toFixed(4)} CAD` : ''}</p>
          </CardContent>
        </Card>
        <Card className="glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300 bg-gradient-to-br from-emerald-500/10 to-emerald-600/5 dark:from-emerald-500/20 dark:to-emerald-900/10 border-emerald-200/50 dark:border-emerald-800/50">
          <CardContent className="p-6">
            <p className="text-xs text-emerald-600 dark:text-emerald-400 uppercase tracking-widest font-bold flex items-center gap-2 mb-2">
              <div className="p-1.5 bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-md"><TrendingUp className="h-4 w-4" /></div> Total Income
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 num tracking-tight drop-shadow-sm">{formatCurrency(bankingData.totalIncome, homeCurrency)}</p>
            <p className="text-xs text-emerald-600/70 dark:text-emerald-400/70 mt-2 font-medium">For selected period</p>
          </CardContent>
        </Card>
        <Card className="glass-card hover:scale-[1.02] hover:-translate-y-1 transition-all duration-300 bg-gradient-to-br from-rose-500/10 to-rose-600/5 dark:from-rose-500/20 dark:to-rose-900/10 border-rose-200/50 dark:border-rose-800/50">
          <CardContent className="p-6">
            <p className="text-xs text-rose-600 dark:text-rose-400 uppercase tracking-widest font-bold flex items-center gap-2 mb-2">
              <div className="p-1.5 bg-rose-500/20 text-rose-600 dark:text-rose-400 rounded-md"><TrendingDown className="h-4 w-4" /></div> Total Expenses
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold text-rose-700 dark:text-rose-400 num tracking-tight drop-shadow-sm">{formatCurrency(bankingData.totalExpenses, homeCurrency)}</p>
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
            <p className={cn("text-2xl sm:text-3xl font-extrabold num tracking-tight drop-shadow-sm", bankingData.netCashFlow >= 0 ? "text-sky-700 dark:text-sky-400" : "text-amber-700 dark:text-amber-400")}>
              {formatCurrency(bankingData.netCashFlow, homeCurrency)}
            </p>
            <p className={cn("text-xs mt-2 font-medium", bankingData.netCashFlow >= 0 ? "text-sky-600/70 dark:text-sky-400/70" : "text-amber-600/70 dark:text-amber-400/70")}>
              Income minus Expenses
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="glass-card shadow-md">
        <CardHeader className="pb-3 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Briefcase className="h-5 w-5 text-indigo-500" />
              Investment Accounts Overview
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              Consolidated view of your portfolios in {homeCurrency}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {histLoading && (
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground animate-pulse mr-2">
                <RefreshCw className="h-3 w-3 animate-spin text-indigo-500" />
                <span>Loading history...</span>
              </div>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted"
              onClick={toggleOverviewBlur}
              title={isOverviewBlurred ? "Show Values" : "Hide Values"}
            >
              {isOverviewBlurred ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border/80 text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                  <th className="py-2.5 text-left font-medium">Account</th>
                  <th className="py-2.5 text-right font-medium">Book Value</th>
                  <th className="py-2.5 text-right font-medium">Market Value</th>
                  <th className="py-2.5 text-right font-medium">Today</th>
                  <th className="py-2.5 text-right font-medium">5 Days</th>
                  <th className="py-2.5 text-right font-medium">30 Days</th>
                  <th className="py-2.5 text-right font-medium">1 Year</th>
                  <th className="py-2.5 text-right font-medium">YTD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {investmentOverviewData.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-muted/20 transition-colors">
                    <td className="py-3 pr-2">
                      <div className="font-medium text-foreground">{row.account.name}</div>
                      <div className="text-[10px] text-muted-foreground font-medium flex items-center gap-1.5 mt-0.5">
                        <span>{row.account.institution}</span>
                        <span>·</span>
                        <span className="bg-muted px-1.5 py-0.2 rounded-sm text-[9px] uppercase tracking-wider">{row.account.type}</span>
                      </div>
                    </td>
                    <td className={cn("py-3 text-right font-medium num", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                      {formatCurrency(row.bookValue, homeCurrency)}
                    </td>
                    <td className={cn("py-3 text-right font-semibold num", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                      {formatCurrency(row.marketValue, homeCurrency)}
                    </td>
                    <td className="py-3 text-right">
                      {renderChange(row.today.dollar, row.today.percent)}
                    </td>
                    <td className="py-3 text-right">
                      {renderChange(row['5d'].dollarChange, row['5d'].pctChange)}
                    </td>
                    <td className="py-3 text-right">
                      {renderChange(row['30d'].dollarChange, row['30d'].pctChange)}
                    </td>
                    <td className="py-3 text-right">
                      {renderChange(row['1y'].dollarChange, row['1y'].pctChange)}
                    </td>
                    <td className="py-3 text-right">
                      {renderChange(row.ytd.dollarChange, row.ytd.pctChange)}
                    </td>
                  </tr>
                ))}
                {investmentOverviewData.rows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-muted-foreground">
                      No investment accounts found
                    </td>
                  </tr>
                )}
              </tbody>
              {investmentOverviewData.rows.length > 0 && (
                <tfoot>
                  <tr className="border-t border-border/80 font-bold bg-muted/10">
                    <td className="py-3 text-left">Total</td>
                    <td className={cn("py-3 text-right num", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                      {formatCurrency(investmentOverviewData.totals.bookValue, homeCurrency)}
                    </td>
                    <td className={cn("py-3 text-right num", isOverviewBlurred && "filter blur-sm select-none pointer-events-none")}>
                      {formatCurrency(investmentOverviewData.totals.marketValue, homeCurrency)}
                    </td>
                    <td className="py-3 text-right">
                      {renderChange(investmentOverviewData.totals.today.dollar, investmentOverviewData.totals.today.percent)}
                    </td>
                    <td className="py-3 text-right">
                      {renderChange(investmentOverviewData.totals['5d'].dollarChange, investmentOverviewData.totals['5d'].pctChange)}
                    </td>
                    <td className="py-3 text-right">
                      {renderChange(investmentOverviewData.totals['30d'].dollarChange, investmentOverviewData.totals['30d'].pctChange)}
                    </td>
                    <td className="py-3 text-right">
                      {renderChange(investmentOverviewData.totals['1y'].dollarChange, investmentOverviewData.totals['1y'].pctChange)}
                    </td>
                    <td className="py-3 text-right">
                      {renderChange(investmentOverviewData.totals.ytd.dollarChange, investmentOverviewData.totals.ytd.pctChange)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        <Card className="lg:col-span-5">
          <CardHeader className="pb-2 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="text-base">Expenses</CardTitle>
              <p className="text-xs text-muted-foreground">Click a slice to drill down</p>
            </div>
            <div className="flex flex-col items-end gap-1.5 w-full sm:w-auto">
              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <Select value={period} onValueChange={setPeriod}>
                  <SelectTrigger className="w-[110px] h-8 text-xs">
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
                  <SelectTrigger className="w-[110px] h-8 text-xs">
                    <SelectValue placeholder="Group by" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="category">Parent Category</SelectItem>
                    <SelectItem value="subcategory">Sub-category</SelectItem>
                  </SelectContent>
                </Select>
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
            {bankingData.expensesByCategory.length > 0 ? (
              <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie 
                      data={bankingData.expensesByCategory} 
                      cx="50%" cy="50%" 
                      innerRadius={60} outerRadius={80} 
                      dataKey="value" stroke="none"
                      onClick={(data) => {
                        setSelectedCategory(selectedCategory === data.name ? null : data.name);
                      }}
                      className="cursor-pointer"
                      label={({ percent }) => percent > 0.03 ? `${(percent * 100).toFixed(0)}%` : ''}
                    >
                      {bankingData.expensesByCategory.map((entry, i) => (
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
                        const pct = totalExpensesValue > 0 ? (value / totalExpensesValue) * 100 : 0;
                        return [`${formatCurrency(value, homeCurrency)} (${pct.toFixed(1)}%)`, name];
                      }} 
                      contentStyle={{ fontSize: 12, borderRadius: 6 }} 
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-[300px] flex items-center justify-center text-muted-foreground text-sm">
                No expenses found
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
                  <p className="text-2xl font-black text-rose-600 dark:text-rose-400 num tracking-tight drop-shadow-xs">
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
                        <span className="font-medium num">{formatCurrency(acc.value)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <h4 className="text-sm font-semibold mb-3 border-b pb-1 text-muted-foreground">Recent Transactions</h4>
                  <div className="space-y-2">
                    {drillDownDetails.transactions.map((t, i) => (
                      <div key={i} className="flex justify-between items-start py-1.5 border-b border-border/50 last:border-0">
                        <div>
                          <p className="text-sm font-medium">{t.payee}</p>
                          <p className="text-xs text-muted-foreground">{t.date}</p>
                        </div>
                        <p className="text-sm font-medium num text-rose-600">{formatCurrency(Math.abs(t.amount))}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground mb-4">Select a category from the chart to view details, or review the top 5 expenses below.</p>
                <div className="space-y-3">
                  {bankingData.expensesByCategory.slice(0, 5).map((e, i) => (
                    <div key={i} className="flex items-center justify-between group cursor-pointer hover:bg-muted/30 p-2 rounded-md transition-colors" onClick={() => setSelectedCategory(e.name)}>
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] + '20', color: CHART_COLORS[i % CHART_COLORS.length] }}>
                          {i + 1}
                        </div>
                        <span className="font-medium text-sm">{e.name}</span>
                      </div>
                      <span className="font-extrabold text-base text-rose-600 dark:text-rose-400 num">
                        {formatCurrency(e.value, homeCurrency)}
                      </span>
                    </div>
                  ))}
                  {bankingData.expensesByCategory.length === 0 && (
                    <p className="text-sm text-muted-foreground">No data available.</p>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
    <div className="xl:col-span-1">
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

