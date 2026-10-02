import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useTransactionTypes, useAssetCategories, useAppSettings } from '../hooks/useFinanceData';
import { useState, useMemo, useEffect, Fragment, useRef } from 'react';
import { db } from '@/lib/db';
import { formatCurrency, formatPercent } from '@/lib/csvUtils';
import { fetchQuotes } from '@/lib/marketData';
import { calculateModifiedDietz, calculateDollarGainLoss, calculateRealizedGainsPerSell, buildXirrFlows, xirr, computeAllLots, formatHoldingPeriod } from '@workspace/finance-logic';
import {
  PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, LineChart, Line,
} from 'recharts';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from '@/components/ui/command';
import { Button } from '@/components/ui/button';
import { Check, ChevronsUpDown, X } from 'lucide-react';

const COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4', '#ec4899', '#84cc16'];
const INCOME_TYPES = ['Dividend', 'Interest', 'Capital Gain Distribution', 'Return of Capital', 'Distribution'];

export default function Reports() {
  const [activeTab, setActiveTab] = useState('allocation');
  const [portfolioFilter, setPortfolioFilter] = useState('all');
  const [accountFilter, setAccountFilter] = useState<string[]>([]);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [securityFilter, setSecurityFilter] = useState('all');
  const [securitiesOpen, setSecuritiesOpen] = useState(false);
  const [incomeType, setIncomeType] = useState('all');
  const [incomeYear, setIncomeYear] = useState('all');
  const [gainsYear, setGainsYear] = useState('all');
  const [lotYear, setLotYear] = useState('all');
  const [lotView, setLotView] = useState<'open' | 'disposals'>('open');
  const [startDate, setStartDate] = useState('2023-01-01');
  const [endDate, setEndDate] = useState(new Date().toISOString().split('T')[0]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    if (tab && ['allocation', 'performance', 'income', 'capgains', 'taxlots'].includes(tab)) {
      setActiveTab(tab);
    }
    const secId = params.get('security');
    if (secId) setSecurityFilter(secId);
    const accId = params.get('account');
    if (accId) setAccountFilter(accId.split(',').filter(Boolean));
    const portId = params.get('portfolio');
    if (portId) setPortfolioFilter(portId);
  }, []);

  const portfolios = usePortfolios().data || [];
  const accounts = useAccounts().data || [];
  const holdings = useHoldings().data || [];
  const securities = useSecurities().data || [];
  const prices = usePrices().data || [];
  const transactions = useTransactions('all').data || [];
  const assetCategories = useAssetCategories().data || [];
  const homeCurrency = useAppSettings().data?.homeCurrency || 'CAD';

  const [usdCadRate, setUsdCadRate] = useState<number | null>(null);

  // Fetch USD/CAD rate once on mount
  useEffect(() => {
    fetchQuotes(['USDCAD=X']).then(qs => {
      const q = qs.find(x => x.symbol === 'USDCAD=X');
      if (q) setUsdCadRate(q.price);
    }).catch(() => {});
  }, []);

  const normalizedTransactions = useMemo(() => {
    const acctMap = new Map((accounts || []).map(a => [a.id, a]));
    return (transactions || []).map(t => {
      const typeLower = t.type.toLowerCase();
      let normalizedType = t.type;
      if (typeLower === 'buy') normalizedType = 'Buy';
      else if (typeLower === 'sell') normalizedType = 'Sell';
      else if (typeLower === 'contribution' || typeLower === 'deposit' || typeLower === 'cash') normalizedType = 'Contribution';
      else if (typeLower === 'withdrawal') normalizedType = 'Withdrawal';
      else if (typeLower === 'dividend') normalizedType = 'Dividend';
      else if (typeLower === 'interest') normalizedType = 'Interest';
      else if (typeLower === 'reinvested dividend') normalizedType = 'Reinvested Dividend';
      else if (typeLower === 'transfer in') normalizedType = 'Transfer In';
      else if (typeLower === 'transfer out') normalizedType = 'Transfer Out';
      else if (typeLower === 'distribution') normalizedType = 'Distribution';
      else if (typeLower === 'capital gain distribution') normalizedType = 'Capital Gain Distribution';
      else if (typeLower === 'return of capital') normalizedType = 'Return of Capital';
      
      let baseAmount = t.amount;
      let basePrice = t.price;
      let basePricePerShare = t.pricePerShare;
      let baseCommission = t.commission;
      const txCurrency = t.currency || acctMap.get(t.accountId)?.currency || 'CAD';
      if (txCurrency !== homeCurrency) {
        const rate = usdCadRate || 1;
        if (homeCurrency === 'CAD' && txCurrency === 'USD') {
          baseAmount *= rate;
          if (basePrice != null) basePrice *= rate;
          if (basePricePerShare != null) basePricePerShare *= rate;
          if (baseCommission != null) baseCommission *= rate;
        } else if (homeCurrency === 'USD' && txCurrency === 'CAD') {
          baseAmount /= rate;
          if (basePrice != null) basePrice /= rate;
          if (basePricePerShare != null) basePricePerShare /= rate;
          if (baseCommission != null) baseCommission /= rate;
        }
      }

      return { ...t, type: normalizedType, baseAmount, basePrice, basePricePerShare, baseCommission };
    });
  }, [transactions, accounts, homeCurrency, usdCadRate]);

  const allTxTypes = useTransactionTypes().data || [];
  const typeMap = new Map(allTxTypes.map(t => [t.name.toLowerCase(), t]));

  const priceMap = new Map((prices || []).map(p => [p.symbol, p]));
  const securityMap = new Map((securities || []).map(s => [s.id, s]));
  const accountMap = new Map((accounts || []).map(a => [a.id, a]));
  const secMap = securityMap;
  const acctMap = accountMap;

  const filteredAccounts = (accounts || []).filter(a => {
    if (portfolioFilter !== 'all' && a.portfolioId !== portfolioFilter) return false;
    const isBanking = ["Checking", "Savings", "Credit Card", "Cash", "Line of Credit", "Expenses"].includes(a.type);
    return !isBanking;
  });

  // Validate active account filter under selected portfolio
  const validAccountFilter = useMemo(() => {
    if (accountFilter.length === 0) return [];
    return accountFilter.filter(id => filteredAccounts.some(a => a.id === id));
  }, [accountFilter, filteredAccounts]);

  // Automatically reset state if it becomes invalid on portfolio change
  useEffect(() => {
    if (accountFilter.length > 0 && validAccountFilter.length === 0) {
      setAccountFilter([]);
    } else if (accountFilter.length !== validAccountFilter.length) {
      setAccountFilter(validAccountFilter);
    }
  }, [accountFilter, validAccountFilter]);

  const filteredAccountIds = useMemo(() => {
    if (validAccountFilter.length === 0) {
      return new Set(filteredAccounts.map(a => a.id));
    }
    return new Set(validAccountFilter);
  }, [filteredAccounts, validAccountFilter]);

  const filteredHoldings = (holdings || []).filter(h => filteredAccountIds.has(h.accountId));

  // Compute clean holdingDetails with safe bookValue fallback and currency conversions
  const holdingDetails = filteredHoldings
    .filter(h => securityFilter === 'all' || h.securityId === securityFilter)
    .map(h => {
      const sec = securityMap.get(h.securityId);
      const acct = accountMap.get(h.accountId);
      const price = sec ? priceMap.get(sec.symbol) : null;
      const rate = usdCadRate || 1;
      
      const shares = Number(h.shares) || 0;
      const avgCost = Number(h.averageCost) || 0;
      const rawBookVal = (h.bookValue !== null && h.bookValue !== undefined && !isNaN(Number(h.bookValue))) ? Number(h.bookValue) : (shares * avgCost);
      const bookCcy = sec?.currency || acct?.currency || 'CAD';

      // Convert book value to homeCurrency
      let baseBook = rawBookVal;
      if (homeCurrency === 'CAD' && bookCcy === 'USD') baseBook *= rate;
      else if (homeCurrency === 'USD' && bookCcy === 'CAD') baseBook /= rate;

      // Market value
      const priceCcy = price?.currency || sec?.currency || acct?.currency || 'CAD';
      let rawMarketValue = shares * (price?.price || 0);
      let baseMarket = rawMarketValue;
      if (homeCurrency === 'CAD' && priceCcy === 'USD') baseMarket *= rate;
      else if (homeCurrency === 'USD' && priceCcy === 'CAD') baseMarket /= rate;

      if (!price || price.price <= 0) {
        baseMarket = baseBook;
      }
      
      let marketValue = rawMarketValue > 0 ? rawMarketValue : rawBookVal;
      
      return { ...h, sec, price, bookVal: rawBookVal, marketValue, baseBook, baseMarket };
    });

  const lastSecurityFilterRef = useRef(securityFilter);

  // Automatically adjust dates based on security holding period when filtering by security
  useEffect(() => {
    if (lastSecurityFilterRef.current !== securityFilter) {
      lastSecurityFilterRef.current = securityFilter;
      
      if (securityFilter === 'all') {
        setStartDate('2023-01-01');
        setEndDate(new Date().toISOString().split('T')[0]);
        return;
      }

      const securityTxs = (normalizedTransactions || [])
        .filter(t => filteredAccountIds.has(t.accountId) && t.securityId === securityFilter)
        .sort((a, b) => a.date.localeCompare(b.date));

      if (securityTxs.length > 0) {
        const firstDate = securityTxs[0].date.split('T')[0];
        setStartDate(firstDate);

        const hs = holdingDetails.filter(h => h.securityId === securityFilter);
        const totalSharesHeld = hs.reduce((sum, h) => sum + (Number(h.shares) || 0), 0);

        if (totalSharesHeld > 0) {
          setEndDate(new Date().toISOString().split('T')[0]);
        } else {
          const lastDate = securityTxs[securityTxs.length - 1].date.split('T')[0];
          setEndDate(lastDate);
        }
      }
    }
  }, [securityFilter, normalizedTransactions, filteredAccountIds, holdingDetails]);

  // ── Asset allocation ──────────────────────────────────────────────────────
  const allocationByAsset = new Map<string, number>();
  const categoriesMap = new Map((assetCategories || []).map(c => [c.id, c.name]));
  
  for (const h of holdingDetails) {
    if (h.sec?.assetAllocations) {
       try {
         const parsed = JSON.parse(h.sec.assetAllocations);
         for (const alloc of parsed) {
           const catName = categoriesMap.get(alloc.categoryId) || alloc.categoryId;
           allocationByAsset.set(catName, (allocationByAsset.get(catName) || 0) + (h.baseMarket * alloc.weight));
         }
       } catch {
         const cls = h.sec?.assetClass || 'Other';
         allocationByAsset.set(cls, (allocationByAsset.get(cls) || 0) + h.baseMarket);
       }
    } else {
       const cls = h.sec?.assetClass || 'Other';
       allocationByAsset.set(cls, (allocationByAsset.get(cls) || 0) + h.baseMarket);
    }
  }
  const assetData = Array.from(allocationByAsset.entries()).map(([name, value]) => ({ name, value }));

  const acctTypeData = (['RRSP', 'TFSA', 'RESP', 'Non-Registered', 'LIRA', 'FHSA'] as const).map(type => {
    const accts = filteredAccounts.filter(a => a.type === type && filteredAccountIds.has(a.id));
    const value = accts.reduce((sum, a) => {
      const hs = holdingDetails.filter(h => h.accountId === a.id);
      const holdingsSum = hs.reduce((s, h) => s + h.baseMarket, 0);
      let baseCash = 0;
      if (securityFilter === 'all') {
        baseCash = (a.balances?.['CAD'] || 0);
        if (a.balances?.['USD']) {
          baseCash += a.balances['USD'] * (usdCadRate || 1);
        }
        if (homeCurrency === 'USD') {
          baseCash /= (usdCadRate || 1);
        }
      }
      return sum + holdingsSum + baseCash;
    }, 0);
    return { name: type, value };
  }).filter(d => d.value > 0);

  const totalAssetValue = assetData.reduce((sum, item) => sum + item.value, 0);
  const totalAcctTypeValue = acctTypeData.reduce((sum, item) => sum + item.value, 0);

  // ── Performance ───────────────────────────────────────────────────────────
  const monthlyMap = new Map<string, number>();
  let runningValue = 0;
  const filteredTx = (normalizedTransactions || [])
    .filter(t => filteredAccountIds.has(t.accountId) && (securityFilter === 'all' || t.securityId === securityFilter))
    .sort((a, b) => a.date.localeCompare(b.date));

  const txByMonth = new Map<string, number>();
  for (const t of filteredTx) {
    const month = t.date.substring(0, 7);
    if (t.type === 'Buy') runningValue += t.baseAmount;
    else if (t.type === 'Sell') runningValue -= t.baseAmount;
    else if (t.type === 'Contribution') runningValue += t.baseAmount;
    else if (t.type === 'Withdrawal') runningValue -= t.baseAmount;
    else if (t.type === 'Reinvested Dividend') runningValue += t.baseAmount;
    txByMonth.set(month, runningValue);
  }

  // Populate monthly history continuously from first transaction to endDate
  if (filteredTx.length > 0) {
    const startMonth = filteredTx[0].date.substring(0, 7);
    const endMonth = endDate.substring(0, 7);
    
    if (startMonth && endMonth && startMonth <= endMonth) {
      let currYear = parseInt(startMonth.substring(0, 4));
      let currMonth = parseInt(startMonth.substring(5, 7));
      const endYear = parseInt(endMonth.substring(0, 4));
      const endMonthNum = parseInt(endMonth.substring(5, 7));
      
      let lastValue = 0;
      while (currYear < endYear || (currYear === endYear && currMonth <= endMonthNum)) {
        const monthStr = `${currYear}-${String(currMonth).padStart(2, '0')}`;
        if (txByMonth.has(monthStr)) {
          lastValue = txByMonth.get(monthStr)!;
        }
        monthlyMap.set(monthStr, lastValue);
        
        currMonth++;
        if (currMonth > 12) {
          currMonth = 1;
          currYear++;
        }
      }
    }
  }

  const perfData = Array.from(monthlyMap.entries()).map(([month, value]) => ({ month, value }));

  const portTx = filteredTx.filter(t => t.date >= startDate && t.date <= endDate);
  const totalBook = holdingDetails.reduce((s, h) => s + h.baseBook, 0);
  const totalMkt = holdingDetails.reduce((s, h) => s + h.baseMarket, 0);
  const nativeBook = holdingDetails.reduce((s, h) => s + h.bookVal, 0);
  const nativeMarket = holdingDetails.reduce((s, h) => s + h.marketValue, 0);
  const selectedSec = securityFilter !== 'all' ? (securities || []).find(s => s.id === securityFilter) : null;
  
  let cashTotal = 0;
  if (securityFilter === 'all') {
    filteredAccounts
      .filter(a => filteredAccountIds.has(a.id))
      .forEach(a => {
        if (a.balances) {
          let baseCash = (a.balances['CAD'] || 0) + (a.balances['USD'] || 0) * (usdCadRate || 1);
          if (homeCurrency === 'USD') {
            baseCash = (a.balances['USD'] || 0) + (a.balances['CAD'] || 0) / (usdCadRate || 1);
          }
          cashTotal += baseCash;
        }
      });
  }

  const totalPortfolioValue = totalMkt + cashTotal;

  // Calculate starting shares and value for individual security return calculations
  const sharesAtStart = useMemo(() => {
    if (securityFilter === 'all') return 0;
    const txsBefore = filteredTx.filter(t => t.date < startDate);
    let shares = 0;
    for (const t of txsBefore) {
      if (t.type === 'Buy' || t.type === 'Reinvested Dividend') {
        shares += (t.shares || 0);
      } else if (t.type === 'Sell') {
        shares -= (t.shares || 0);
      }
    }
    return Math.max(0, shares);
  }, [filteredTx, startDate, securityFilter]);

  const startValue = useMemo(() => {
    const txsBefore = filteredTx.filter(t => t.date < startDate);
    const targetTime = new Date(startDate).getTime();

    if (securityFilter !== 'all') {
      let shares = 0;
      for (const t of txsBefore) {
        if (t.type === 'Buy' || t.type === 'Reinvested Dividend') shares += (t.shares || 0);
        else if (t.type === 'Sell') shares -= (t.shares || 0);
      }
      shares = Math.max(0, shares);
      if (shares === 0) return 0;
      
      const sec = securityMap.get(securityFilter);
      let bestPrice = priceMap.get(sec?.symbol || '')?.price || 0;
      let minDiff = Infinity;
      for (const tx of txsBefore) {
        if (tx.securityId === securityFilter) {
          let p = (tx.pricePerShare ?? tx.price) || 0;
          if (p === 0 && tx.baseAmount && tx.shares) p = Math.abs(tx.baseAmount) / Math.abs(tx.shares);
          if (p > 0) {
             const diff = Math.abs(new Date(tx.date).getTime() - targetTime);
             if (diff < minDiff) { minDiff = diff; bestPrice = p; }
          }
        }
      }
      if (sec && sec.currency !== homeCurrency) {
         if (homeCurrency === 'CAD' && sec.currency === 'USD') bestPrice *= (usdCadRate || 1);
         if (homeCurrency === 'USD' && sec.currency === 'CAD') bestPrice /= (usdCadRate || 1);
      }
      return shares * bestPrice;
    }
    
    // For overall portfolio: reconstruct starting cash and starting shares
    let cashCAD = 0;
    let cashUSD = 0;
    const startShares = new Map<string, number>();
    
    for (const t of txsBefore) {
      if (t.securityId) {
        const cur = startShares.get(t.securityId) || 0;
        if (t.type === 'Buy' || t.type === 'Reinvested Dividend') startShares.set(t.securityId, cur + (t.shares || 0));
        else if (t.type === 'Sell') startShares.set(t.securityId, cur - Math.abs(t.shares || 0));
        else if (t.type === 'Stock Split' && t.splitRatio) startShares.set(t.securityId, cur / t.splitRatio);
      }
      
      const ccy = (t.currency || acctMap.get(t.accountId)?.currency || 'USD').toUpperCase();
      let amt = t.amount || 0;
      if (t.shares && t.pricePerShare != null && (t.type === 'Buy' || t.type === 'Sell')) {
         amt = Math.abs(t.shares * t.pricePerShare);
      } else {
         amt = Math.abs(amt);
      }
      const c = Math.abs(t.commission || 0);
      const impact = typeMap.get(t.type.toLowerCase())?.cashImpact || 'none';
      
      if (t.type.toLowerCase() === 'currency conversion' || t.type.toLowerCase() === 'currency_conversion') {
         if (ccy === 'CAD') cashCAD -= (amt + c);
         if (ccy === 'USD') cashUSD -= (amt + c);
         const targetCcy = t.targetCurrency ? t.targetCurrency.toUpperCase() : null;
         if (targetCcy === 'CAD') cashCAD += Math.abs(t.targetAmount || 0);
         if (targetCcy === 'USD') cashUSD += Math.abs(t.targetAmount || 0);
      } else if (impact === 'increase') {
         if (ccy === 'CAD') cashCAD += (amt - c);
         if (ccy === 'USD') cashUSD += (amt - c);
      } else if (impact === 'decrease') {
         if (ccy === 'CAD') cashCAD -= (amt + c);
         if (ccy === 'USD') cashUSD -= (amt + c);
      } else {
         if (ccy === 'CAD') cashCAD -= c;
         if (ccy === 'USD') cashUSD -= c;
      }
    }
    
    let totalBegin = 0;
    for (const [secId, shares] of Array.from(startShares.entries())) {
      if (shares <= 0.0001) continue;
      const sec = securityMap.get(secId);
      if (!sec) continue;
      
      let bestPrice = priceMap.get(sec.symbol)?.price || 0;
      let minDiff = Infinity;
      for (const tx of txsBefore) {
        if (tx.securityId === secId) {
          let p = (tx.pricePerShare ?? tx.price) || 0;
          if (p === 0 && tx.baseAmount && tx.shares) p = Math.abs(tx.baseAmount) / Math.abs(tx.shares);
          if (p > 0) {
             const diff = Math.abs(new Date(tx.date).getTime() - targetTime);
             if (diff < minDiff) { minDiff = diff; bestPrice = p; }
          }
        }
      }
      let val = shares * bestPrice;
      const priceCcy = priceMap.get(sec.symbol)?.currency || sec.currency;
      if (priceCcy !== homeCurrency) {
         if (homeCurrency === 'CAD' && priceCcy === 'USD') val *= (usdCadRate || 1);
         if (homeCurrency === 'USD' && priceCcy === 'CAD') val /= (usdCadRate || 1);
      }
      totalBegin += val;
    }
    
    let beginCash = 0;
    if (homeCurrency === 'CAD') beginCash = cashCAD + cashUSD * (usdCadRate || 1);
    else beginCash = cashUSD + cashCAD / (usdCadRate || 1);
    
    return totalBegin + beginCash;
  }, [filteredTx, startDate, securityFilter, securityMap, priceMap, usdCadRate, homeCurrency, typeMap, acctMap]);

  const endValue = useMemo(() => {
    if (securityFilter === 'all') return totalMkt;
    
    // Find current price in homeCurrency
    const h = holdingDetails.find(x => x.securityId === securityFilter);
    const sec = securityMap.get(securityFilter);
    const priceObj = sec ? priceMap.get(sec.symbol) : null;
    let currentPrice = priceObj?.price || (h ? Number(h.averageCost) : 0);
    
    if (priceObj && sec) {
      const priceCcy = priceObj.currency || sec.currency;
      if (priceCcy !== homeCurrency) {
        const rate = usdCadRate || 1;
        if (homeCurrency === 'CAD' && priceCcy === 'USD') {
          currentPrice *= rate;
        } else if (homeCurrency === 'USD' && priceCcy === 'CAD') {
          currentPrice /= rate;
        }
      }
    } else if (h) {
      const acct = accountMap.get(h.accountId);
      if (acct && acct.currency !== homeCurrency) {
        const rate = usdCadRate || 1;
        if (homeCurrency === 'CAD' && acct.currency === 'USD') {
          currentPrice *= rate;
        } else if (homeCurrency === 'USD' && acct.currency === 'CAD') {
          currentPrice /= rate;
        }
      }
    }
    
    // Calculate shares held at endDate from transactions
    const txsBeforeOrAt = filteredTx.filter(t => t.date <= endDate);
    let shares = 0;
    for (const t of txsBeforeOrAt) {
      if (t.type === 'Buy' || t.type === 'Reinvested Dividend') {
        shares += (t.shares || 0);
      } else if (t.type === 'Sell') {
        shares -= (t.shares || 0);
      }
    }
    shares = Math.max(0, shares);
    
    return shares * currentPrice;
  }, [securityFilter, endDate, filteredTx, holdingDetails, securityMap, priceMap, homeCurrency, usdCadRate, accountMap, totalMkt]);

  const mdietzTx = useMemo(() => {
    const txs = securityFilter === 'all' ? portTx : portTx.map(t => {
      if (t.type === 'Buy') return { ...t, type: 'Contribution' };
      if (t.type === 'Sell') return { ...t, type: 'Withdrawal' };
      return t;
    });
    return txs.map(t => ({ ...t, amount: t.baseAmount }));
  }, [portTx, securityFilter]);

  const mdietz = calculateModifiedDietz(mdietzTx, startValue, endValue, startDate, endDate);
  
  const mwrTx = useMemo(() => {
    return filteredTx.map(t => ({ ...t, amount: t.baseAmount }));
  }, [filteredTx]);
  const mwrFlows = buildXirrFlows(mwrTx, totalPortfolioValue, securityFilter !== 'all');
  const mwr = xirr(mwrFlows);

  // ── Income ────────────────────────────────────────────────────────────────
  const incomeTxs = (normalizedTransactions || []).filter(t => {
    if (!filteredAccountIds.has(t.accountId)) return false;
    if (!INCOME_TYPES.includes(t.type) && t.type !== 'Dividend' && t.type !== 'Interest') return false;
    if (incomeType !== 'all' && t.type !== incomeType) return false;
    if (incomeYear !== 'all' && !t.date.startsWith(incomeYear)) return false;
    if (securityFilter !== 'all' && t.securityId !== securityFilter) return false;
    return true;
  });
  const incomeByYear = new Map<string, number>();
  const incomeByType = new Map<string, number>();
  for (const t of incomeTxs) {
    const yr = t.date.substring(0, 4);
    incomeByYear.set(yr, (incomeByYear.get(yr) || 0) + t.baseAmount);
    incomeByType.set(t.type, (incomeByType.get(t.type) || 0) + t.baseAmount);
  }
  const incomeByYearData = Array.from(incomeByYear.entries()).sort().map(([year, amount]) => ({ year, amount }));
  const incomeByTypeData = Array.from(incomeByType.entries()).map(([name, value]) => ({ name, value }));
  const totalIncome = incomeTxs.reduce((s, t) => s + t.baseAmount, 0);

  // ── ACB Capital Gains (average cost, per-sell) ────────────────────────────
  const realizedRows = useMemo(() => {
    const allTx = (normalizedTransactions || [])
      .filter(t => filteredAccountIds.has(t.accountId))
      .map(t => ({
        ...t,
        amount: t.baseAmount,
        price: t.basePrice,
        pricePerShare: t.basePricePerShare,
        commission: t.baseCommission,
      }));
    const secs = securityFilter === 'all'
      ? (securities || [])
      : (securities || []).filter(s => s.id === securityFilter);
    const rows = [];
    for (const sec of secs) {
      const secRows = calculateRealizedGainsPerSell(allTx as any, sec.id, sec.symbol, typeMap as any);
      rows.push(...secRows);
    }
    return rows.sort((a, b) => b.date.localeCompare(a.date));
  }, [normalizedTransactions, securities, typeMap, filteredAccountIds, securityFilter]);

  const years = useMemo(() => {
    const filteredTxs = (normalizedTransactions || []).filter(t => 
      filteredAccountIds.has(t.accountId) &&
      (securityFilter === 'all' || t.securityId === securityFilter)
    );
    return Array.from(new Set([
      ...filteredTxs.map(t => t.date.substring(0, 4)),
      ...realizedRows.map(r => String(r.year)),
    ])).sort().reverse();
  }, [normalizedTransactions, realizedRows, filteredAccountIds, securityFilter]);

  const filteredGains = gainsYear === 'all' ? realizedRows : realizedRows.filter(r => r.year === Number(gainsYear));
  const totalRealizedGain = filteredGains.reduce((s, r) => s + r.gain, 0);
  const totalRealizedProceeds = filteredGains.reduce((s, r) => s + r.proceeds, 0);

  const totalGain = useMemo(() => {
    if (securityFilter === 'all') {
      return totalMkt - totalBook;
    }
    
    // For a specific security, calculate total return (capital gain + realized gain + dividend income)
    let buys = 0;
    let sells = 0;
    let income = 0;
    for (const t of filteredTx) {
      if (t.type === 'Buy' || t.type === 'Reinvested Dividend') {
        buys += t.baseAmount;
      }
      if (t.type === 'Sell') {
        sells += t.baseAmount;
      }
      if (INCOME_TYPES.includes(t.type) || t.type === 'Dividend' || t.type === 'Interest' || t.type === 'Reinvested Dividend') {
        income += t.baseAmount;
      }
    }
    return totalMkt + sells + income - buys;
  }, [securityFilter, totalMkt, totalBook, filteredTx]);

  const totalGainPct = useMemo(() => {
    if (securityFilter === 'all') {
      return totalBook > 0 ? (totalGain / totalBook) * 100 : 0;
    }
    let buys = 0;
    for (const t of filteredTx) {
      if (t.type === 'Buy' || t.type === 'Reinvested Dividend') {
        buys += t.baseAmount;
      }
    }
    const denom = buys > 0 ? buys : (totalBook > 0 ? totalBook : 1);
    return (totalGain / denom) * 100;
  }, [securityFilter, totalGain, totalBook, filteredTx]);

  // Group realized gains by security
  const gainsBySecurity = useMemo(() => {
    const map = new Map<string, typeof filteredGains>();
    const sorted = [...filteredGains].sort((a, b) => a.symbol.localeCompare(b.symbol) || b.date.localeCompare(a.date));
    for (const row of sorted) {
      const arr = map.get(row.symbol) ?? [];
      arr.push(row);
      map.set(row.symbol, arr);
    }
    return map;
  }, [filteredGains]);

  // ── FIFO Tax Lots ─────────────────────────────────────────────────────────
  const { openLots, disposals } = useMemo(() => {
    const allTx = (normalizedTransactions || [])
      .filter(t => filteredAccountIds.has(t.accountId))
      .map(t => ({
        ...t,
        amount: t.baseAmount,
        price: t.basePrice,
        pricePerShare: t.basePricePerShare,
        commission: t.baseCommission,
      }));
    const secs = securityFilter === 'all'
      ? (securities || [])
      : (securities || []).filter(s => s.id === securityFilter);
    return computeAllLots(allTx as any, secs, typeMap as any);
  }, [normalizedTransactions, securities, typeMap, filteredAccountIds, securityFilter]);

  // Filter to selected portfolio's accounts
  const filteredOpenLots = openLots.filter(l => filteredAccountIds.has(l.accountId));
  const filteredDisposals = disposals.filter(d =>
    filteredAccountIds.has(d.accountId) &&
    (lotYear === 'all' || d.year === Number(lotYear))
  );

  // Group disposals by security
  const disposalsBySymbol = useMemo(() => {
    const map = new Map<string, typeof filteredDisposals>();
    const sorted = [...filteredDisposals].sort((a, b) => a.symbol.localeCompare(b.symbol) || b.saleDate.localeCompare(a.saleDate));
    for (const d of sorted) {
      const arr = map.get(d.symbol) ?? [];
      arr.push(d);
      map.set(d.symbol, arr);
    }
    return map;
  }, [filteredDisposals]);

  // Enrich open lots with current price
  const enrichedLots = filteredOpenLots.map(lot => {
    const sec = securities.find(s => s.symbol === lot.symbol);
    const price = priceMap.get(lot.symbol);
    let currentPrice = price?.price ?? lot.costPerShare;

    // Convert currentPrice from the security's price currency to homeCurrency
    // lot.totalCost is already in homeCurrency (transactions were pre-converted)
    if (price && sec) {
      const priceCcy = price.currency || sec.currency;
      if (priceCcy !== homeCurrency) {
        const rate = usdCadRate || 1;
        if (homeCurrency === 'CAD' && priceCcy === 'USD') {
          currentPrice *= rate;
        } else if (homeCurrency === 'USD' && priceCcy === 'CAD') {
          currentPrice /= rate;
        }
      }
    } else if (sec && sec.currency !== homeCurrency) {
      const rate = usdCadRate || 1;
      if (homeCurrency === 'CAD' && sec.currency === 'USD') {
        currentPrice *= rate;
      } else if (homeCurrency === 'USD' && sec.currency === 'CAD') {
        currentPrice /= rate;
      }
    }

    const marketValue = lot.sharesRemaining * currentPrice;
    const unrealizedGain = marketValue - lot.totalCost;
    const unrealizedPct = lot.totalCost > 0 ? (unrealizedGain / lot.totalCost) * 100 : 0;
    return { ...lot, currentPrice, marketValue, unrealizedGain, unrealizedPct };
  }).sort((a, b) => a.symbol.localeCompare(b.symbol) || a.purchaseDate.localeCompare(b.purchaseDate));

  // Group open lots by ticker for summary row
  const lotsBySymbol = useMemo(() => {
    const map = new Map<string, typeof enrichedLots>();
    for (const l of enrichedLots) {
      const arr = map.get(l.symbol) ?? [];
      arr.push(l);
      map.set(l.symbol, arr);
    }
    return map;
  }, [enrichedLots]);

  // FIFO disposal totals
  const totalFifoGain = filteredDisposals.reduce((s, d) => s + d.gainLoss, 0);
  const totalFifoProceeds = filteredDisposals.reduce((s, d) => s + d.proceeds, 0);
  const longTermGain = filteredDisposals.filter(d => d.isLongTerm).reduce((s, d) => s + d.gainLoss, 0);
  const shortTermGain = filteredDisposals.filter(d => !d.isLongTerm).reduce((s, d) => s + d.gainLoss, 0);

  // Tax-loss harvesting candidates (unrealized loss lots)
  const harvestCandidates = enrichedLots
    .filter(l => l.unrealizedGain < 0)
    .sort((a, b) => a.unrealizedGain - b.unrealizedGain);

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Reports</h1>
          <p className="text-muted-foreground text-sm">Asset allocation, performance, income and tax-lot analysis</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Portfolio</span>
            <Select value={portfolioFilter} onValueChange={setPortfolioFilter}>
              <SelectTrigger className="w-44 h-9">
                <SelectValue placeholder="All Portfolios" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Portfolios</SelectItem>
                {(portfolios || []).map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Account</span>
            <Popover open={accountsOpen} onOpenChange={setAccountsOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={accountsOpen}
                  className="w-48 h-9 justify-between text-left font-normal text-sm"
                >
                  <span className="truncate">
                    {accountFilter.length === 0
                      ? 'All Accounts'
                      : accountFilter.length === 1
                        ? (filteredAccounts.find(a => a.id === accountFilter[0])?.name || 'Account')
                        : `${accountFilter.length} accounts`}
                  </span>
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 p-0 resize overflow-hidden min-h-[200px] h-[350px] max-h-[80vh] flex flex-col" align="start">
                <Command className="flex-1 flex flex-col h-full overflow-hidden">
                  <CommandInput placeholder="Search accounts..." />
                  <CommandList className="max-h-none flex-1">
                    <CommandEmpty>No account found.</CommandEmpty>
                    <CommandGroup>
                      <CommandItem
                        value="__all__"
                        onSelect={() => {
                          setAccountFilter([]);
                          setAccountsOpen(false);
                        }}
                      >
                        <Check
                          className={cn(
                            "mr-2 h-4 w-4",
                            accountFilter.length === 0 ? "opacity-100" : "opacity-0"
                          )}
                        />
                        All Accounts
                      </CommandItem>
                      {filteredAccounts.map(a => (
                        <CommandItem
                          key={a.id}
                          value={`${a.name} ${a.type}`}
                          onSelect={() => {
                            setAccountFilter(prev => {
                              if (prev.includes(a.id)) {
                                return prev.filter(id => id !== a.id);
                              }
                              return [...prev, a.id];
                            });
                          }}
                        >
                          <Check
                            className={cn(
                              "mr-2 h-4 w-4",
                              accountFilter.includes(a.id) ? "opacity-100" : "opacity-0"
                            )}
                          />
                          <span className="truncate">
                            <span className="font-medium">{a.name}</span>
                            <span className="text-muted-foreground ml-1 text-xs">({a.type})</span>
                          </span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Security</span>
            <Popover open={securitiesOpen} onOpenChange={setSecuritiesOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={securitiesOpen}
                  className="w-48 h-9 justify-between text-left font-normal text-sm"
                >
                  <span className="truncate">
                    {securityFilter === 'all'
                      ? 'All Securities'
                      : securities.find(s => s.id === securityFilter)
                        ? `${securities.find(s => s.id === securityFilter)?.symbol}${securities.find(s => s.id === securityFilter)?.name ? ` - ${securities.find(s => s.id === securityFilter)?.name}` : ''}`
                        : 'All Securities'}
                  </span>
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 p-0 resize overflow-hidden min-h-[200px] h-[350px] max-h-[80vh] flex flex-col" align="start">
                <Command className="flex-1 flex flex-col h-full overflow-hidden">
                  <CommandInput placeholder="Search securities..." />
                  <CommandList className="max-h-none flex-1">
                    <CommandEmpty>No security found.</CommandEmpty>
                    <CommandGroup>
                      <CommandItem
                        value="all"
                        onSelect={() => {
                          setSecurityFilter('all');
                          setSecuritiesOpen(false);
                        }}
                      >
                        <Check
                          className={cn(
                            "mr-2 h-4 w-4",
                            securityFilter === 'all' ? "opacity-100" : "opacity-0"
                          )}
                        />
                        All Securities
                      </CommandItem>
                      {(securities || []).map((s) => (
                        <CommandItem
                          key={s.id}
                          value={`${s.symbol} ${s.name || ''}`}
                          onSelect={() => {
                            setSecurityFilter(s.id);
                            setSecuritiesOpen(false);
                          }}
                        >
                          <Check
                            className={cn(
                              "mr-2 h-4 w-4",
                              securityFilter === s.id ? "opacity-100" : "opacity-0"
                            )}
                          />
                          <span className="truncate">
                            <span className="font-semibold">{s.symbol}</span>
                            {s.name ? ` - ${s.name}` : ''}
                          </span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="allocation">Asset Allocation</TabsTrigger>
          <TabsTrigger value="performance">Performance</TabsTrigger>
          <TabsTrigger value="income">Income</TabsTrigger>
          <TabsTrigger value="capgains">Capital Gains (ACB)</TabsTrigger>
          <TabsTrigger value="taxlots">Tax Lots (FIFO)</TabsTrigger>
        </TabsList>

        {selectedSec && (
          <div className="mt-4 p-4 rounded-xl border border-border/80 bg-muted/20 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-base font-bold px-2.5 py-1 rounded-md bg-primary text-primary-foreground tracking-wide">
                {selectedSec.symbol}
              </span>
              <div>
                <h2 className="text-lg font-bold tracking-tight text-foreground">
                  {selectedSec.name || selectedSec.symbol}
                </h2>
                <div className="flex items-center gap-2 mt-0.5 text-xs text-muted-foreground">
                  {selectedSec.type && <span>{selectedSec.type}</span>}
                  {selectedSec.currency && (
                    <>
                      <span>•</span>
                      <span className="font-medium text-foreground/80">{selectedSec.currency}</span>
                    </>
                  )}
                  {selectedSec.exchange && (
                    <>
                      <span>•</span>
                      <span>{selectedSec.exchange}</span>
                    </>
                  )}
                </div>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSecurityFilter('all')}
              className="text-xs h-8 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5 mr-1" /> Clear filter
            </Button>
          </div>
        )}

        {/* ── Asset Allocation ── */}
        <TabsContent value="allocation" className="mt-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h3 className="font-semibold text-sm mb-3">By Asset Class</h3>
              <ResponsiveContainer width="100%" height={280}>
                <PieChart>
                  <Pie 
                    data={assetData} 
                    cx="50%" cy="50%" 
                    outerRadius={80} 
                    dataKey="value" 
                    stroke="none"
                    label={({ percent }) => percent > 0.03 ? `${(percent * 100).toFixed(0)}%` : ''}
                  >
                    {assetData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip 
                    formatter={(value: number, name: string) => {
                      const pct = totalAssetValue > 0 ? (value / totalAssetValue) * 100 : 0;
                      return [`${formatCurrency(value)} (${pct.toFixed(1)}%)`, name];
                    }} 
                    contentStyle={{ fontSize: 12, borderRadius: 6 }} 
                  />
                  <Legend iconType="circle" iconSize={8} formatter={v => <span style={{ fontSize: 12 }}>{v}</span>} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div>
              <h3 className="font-semibold text-sm mb-3">By Account Type</h3>
              <ResponsiveContainer width="100%" height={280}>
                <PieChart>
                  <Pie 
                    data={acctTypeData} 
                    cx="50%" cy="50%" 
                    outerRadius={80} 
                    dataKey="value" 
                    stroke="none"
                    label={({ percent }) => percent > 0.03 ? `${(percent * 100).toFixed(0)}%` : ''}
                  >
                    {acctTypeData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip 
                    formatter={(value: number, name: string) => {
                      const pct = totalAcctTypeValue > 0 ? (value / totalAcctTypeValue) * 100 : 0;
                      return [`${formatCurrency(value)} (${pct.toFixed(1)}%)`, name];
                    }} 
                    contentStyle={{ fontSize: 12, borderRadius: 6 }} 
                  />
                  <Legend iconType="circle" iconSize={8} formatter={v => <span style={{ fontSize: 12 }}>{v}</span>} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </TabsContent>

        {/* ── Performance ── */}
        <TabsContent value="performance" className="mt-4 space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { 
                label: 'Market Value', 
                value: formatCurrency(totalMkt, homeCurrency), 
                sub: (selectedSec && selectedSec.currency !== homeCurrency && totalMkt > 0)
                  ? `${formatCurrency(nativeMarket, selectedSec.currency)} native` 
                  : null, 
                color: undefined 
              },
              { 
                label: 'Book Value', 
                value: formatCurrency(totalBook, homeCurrency), 
                sub: (selectedSec && totalBook === 0 && filteredTx.some(t => t.type === 'Buy' || t.type === 'Reinvested Dividend'))
                  ? 'Position closed'
                  : (selectedSec && selectedSec.currency !== homeCurrency && totalBook > 0
                    ? `${formatCurrency(nativeBook, selectedSec.currency)} native`
                    : null), 
                color: undefined 
              },
              { 
                label: 'Total Gain/Loss', 
                value: `${totalGain >= 0 ? '+' : ''}${formatCurrency(totalGain, homeCurrency)}`, 
                sub: formatPercent(totalGainPct), 
                color: totalGain >= 0 ? 'text-emerald-600' : 'text-rose-600' 
              },
              { 
                label: 'MWR (annualized)', 
                value: mwr !== null ? formatPercent(mwr * 100) : '—', 
                sub: 'Money-weighted return', 
                color: mwr !== null && mwr >= 0 ? 'text-emerald-600' : 'text-rose-600' 
              },
            ].map(card => (
              <div key={card.label} className="rounded-lg border border-border p-4">
                <p className="text-xs text-muted-foreground">{card.label}</p>
                <p className={cn('text-xl font-bold mt-1 num', card.color)}>{card.value}</p>
                {card.sub && <p className="text-xs text-muted-foreground mt-0.5">{card.sub}</p>}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-lg border border-border p-4">
              <p className="text-xs text-muted-foreground">Modified Dietz Return</p>
              <p className={cn('text-xl font-bold mt-1 num', mdietz >= 0 ? 'text-emerald-600' : 'text-rose-600')}>{formatPercent(mdietz)}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{startDate} — {endDate}</p>
            </div>
            <div className="rounded-lg border border-border p-4">
              <p className="text-xs text-muted-foreground">Total Portfolio Value</p>
              <p className="text-xl font-bold mt-1 num">{formatCurrency(totalPortfolioValue, homeCurrency)}</p>
              <p className="text-xs text-muted-foreground mt-0.5">incl. {formatCurrency(cashTotal, homeCurrency)} cash</p>
            </div>
          </div>
          <div className="flex gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Start Date</Label>
              <Input type="date" className="h-8 text-sm w-36" value={startDate} onChange={e => setStartDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">End Date</Label>
              <Input type="date" className="h-8 text-sm w-36" value={endDate} onChange={e => setEndDate(e.target.value)} />
            </div>
          </div>
          <div>
            <h3 className="font-semibold text-sm mb-3">Portfolio Value Over Time (Invested)</h3>
            {perfData.length > 0 ? (
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={perfData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={{ fontSize: 12, borderRadius: 6 }} />
                  <Line type="monotone" dataKey="value" stroke="#10b981" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-64 flex items-center justify-center text-muted-foreground text-sm">Not enough data</div>
            )}
          </div>
        </TabsContent>

        {/* ── Income ── */}
        <TabsContent value="income" className="mt-4 space-y-5">
          <div className="flex gap-3 flex-wrap">
            <Select value={incomeType} onValueChange={setIncomeType}>
              <SelectTrigger className="w-44"><SelectValue placeholder="All Types" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Income Types</SelectItem>
                {INCOME_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                <SelectItem value="Interest">Interest</SelectItem>
              </SelectContent>
            </Select>
            <Select value={incomeYear} onValueChange={setIncomeYear}>
              <SelectTrigger className="w-28"><SelectValue placeholder="All Years" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Years</SelectItem>
                {years.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-lg border border-border p-4">
              <p className="text-xs text-muted-foreground">Total Income</p>
              <p className="text-xl font-bold text-emerald-600 mt-1 num">+{formatCurrency(totalIncome)}</p>
            </div>
            <div className="rounded-lg border border-border p-4">
              <p className="text-xs text-muted-foreground">Transactions</p>
              <p className="text-xl font-bold mt-1">{incomeTxs.length}</p>
            </div>
          </div>
          <div>
            <h3 className="font-semibold text-sm mb-3">Income by Year</h3>
            {incomeByYearData.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={incomeByYearData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={v => `$${v.toFixed(0)}`} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={{ fontSize: 12, borderRadius: 6 }} />
                  <Bar dataKey="amount" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[220px] flex items-center justify-center text-muted-foreground text-sm">No income data for selected filters</div>
            )}
          </div>
          <div>
            <h3 className="font-semibold text-sm mb-2">Income by Type</h3>
            <div className="rounded-lg border border-border overflow-hidden">
              <table className="w-full text-sm">
                <thead><tr className="bg-muted/50 border-b border-border">
                  <th className="text-left px-3 py-2 text-xs font-medium text-muted-foreground">Type</th>
                  <th className="text-right px-3 py-2 text-xs font-medium text-muted-foreground">Amount</th>
                  <th className="text-right px-3 py-2 text-xs font-medium text-muted-foreground">% of Total</th>
                </tr></thead>
                <tbody>
                  {incomeByTypeData.map(row => (
                    <tr key={row.name} className="border-b border-border last:border-0">
                      <td className="px-3 py-2 text-xs">{row.name}</td>
                      <td className="px-3 py-2 text-right text-xs num font-semibold">{formatCurrency(row.value)}</td>
                      <td className="px-3 py-2 text-right text-xs text-muted-foreground">{totalIncome > 0 ? ((row.value / totalIncome) * 100).toFixed(1) : 0}%</td>
                    </tr>
                  ))}
                  {incomeByTypeData.length === 0 && (
                    <tr><td colSpan={3} className="text-center py-8 text-muted-foreground text-xs">No income data</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>

        {/* ── Capital Gains (ACB) ── */}
        <TabsContent value="capgains" className="mt-4 space-y-5">
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
            <p className="text-xs text-blue-800 font-medium">Canadian ACB Method</p>
            <p className="text-xs text-blue-700 mt-0.5">Canada requires the <strong>adjusted cost base (average cost)</strong> method for calculating capital gains on identical properties. Each sell uses the weighted average cost of all shares at that date. See the Tax Lots (FIFO) tab for lot-level analysis.</p>
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex gap-4">
              <div className="rounded-lg border border-border p-4">
                <p className="text-xs text-muted-foreground">Unrealized Gain/Loss</p>
                <p className={cn('text-xl font-bold mt-1 num', totalGain >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                  {totalGain >= 0 ? '+' : ''}{formatCurrency(totalGain)}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">{formatPercent(totalGainPct)} return</p>
              </div>
              <div className="rounded-lg border border-border p-4">
                <p className="text-xs text-muted-foreground">Realized Gain/Loss {gainsYear !== 'all' ? gainsYear : '(all years)'}</p>
                <p className={cn('text-xl font-bold mt-1 num', totalRealizedGain >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                  {totalRealizedGain >= 0 ? '+' : ''}{formatCurrency(totalRealizedGain)}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">on {formatCurrency(totalRealizedProceeds)} proceeds</p>
              </div>
            </div>
            <Select value={gainsYear} onValueChange={setGainsYear}>
              <SelectTrigger className="w-28"><SelectValue placeholder="All Years" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Years</SelectItem>
                {years.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <h3 className="font-semibold text-sm mb-2">Realized Capital Gains — ACB method, per sell</h3>
            <div className="rounded-lg border border-border overflow-hidden">
              <table className="w-full text-sm">
                <thead><tr className="bg-muted/50 border-b border-border">
                  <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground">Date</th>
                  <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground">Symbol</th>
                  <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Proceeds</th>
                  <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">ACB</th>
                  <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Gain/Loss</th>
                </tr></thead>
                <tbody>
                  {filteredGains.length === 0 && (
                    <tr><td colSpan={5} className="text-center py-8 text-muted-foreground text-xs">No realized gains for this period</td></tr>
                  )}
                  {Array.from(gainsBySecurity.entries()).map(([symbol, rows]) => {
                    const subProceeds = rows.reduce((s, r) => s + r.proceeds, 0);
                    const subAcb = rows.reduce((s, r) => s + r.acbRemoved, 0);
                    const subGain = rows.reduce((s, r) => s + r.gain, 0);
                    return (
                      <Fragment key={symbol}>
                        <tr className="bg-blue-50/50 dark:bg-blue-950/20 font-bold border-y border-blue-100 dark:border-blue-900/50">
                          <td className="px-3 py-2.5 text-sm pl-3 text-foreground" colSpan={2}>
                            <span className="font-extrabold text-blue-600 dark:text-blue-400">{symbol}</span>
                            <span className="text-[9px] uppercase font-bold text-blue-700 bg-blue-100 dark:text-blue-300 dark:bg-blue-900/50 px-1.5 py-0.5 rounded ml-2 tracking-widest">Sub-total</span>
                          </td>
                          <td className="px-3 py-2.5 text-right text-sm font-extrabold num text-foreground">{formatCurrency(subProceeds)}</td>
                          <td className="px-3 py-2.5 text-right text-sm font-extrabold num text-muted-foreground">{formatCurrency(subAcb)}</td>
                          <td className={cn('px-3 py-2.5 text-right text-sm font-extrabold num', subGain >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
                            {subGain >= 0 ? '+' : ''}{formatCurrency(subGain)}
                          </td>
                        </tr>
                        {rows.map((row, i) => (
                          <tr key={i} className="border-b border-border last:border-0 hover:bg-muted/5">
                            <td className="px-3 py-2 text-xs num pl-6">{row.date}</td>
                            <td className="px-3 py-2 text-xs font-semibold num">{row.symbol}</td>
                            <td className="px-3 py-2 text-right text-xs num">{formatCurrency(row.proceeds)}</td>
                            <td className="px-3 py-2 text-right text-xs num text-muted-foreground">{formatCurrency(row.acbRemoved)}</td>
                            <td className={cn('px-3 py-2 text-right text-xs num font-semibold', row.gain >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                              {row.gain >= 0 ? '+' : ''}{formatCurrency(row.gain)}
                            </td>
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                  {filteredGains.length > 0 && (
                    <tr className="bg-muted/30 font-semibold border-t border-border">
                      <td className="px-3 py-2 text-xs" colSpan={2}>Total</td>
                      <td className="px-3 py-2 text-right text-xs num">{formatCurrency(totalRealizedProceeds)}</td>
                      <td className="px-3 py-2 text-right text-xs num text-muted-foreground">{formatCurrency(filteredGains.reduce((s, r) => s + r.acbRemoved, 0))}</td>
                      <td className={cn('px-3 py-2 text-right text-xs num', totalRealizedGain >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                        {totalRealizedGain >= 0 ? '+' : ''}{formatCurrency(totalRealizedGain)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <h3 className="font-semibold text-sm mb-2">Capital Gain Distributions</h3>
            <div className="rounded-lg border border-border overflow-hidden">
              <table className="w-full text-sm">
                <thead><tr className="bg-muted/50 border-b border-border">
                  <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground">Date</th>
                  <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground">Security</th>
                  <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Amount</th>
                </tr></thead>
                <tbody>
                  {(normalizedTransactions || []).filter(t => filteredAccountIds.has(t.accountId) && t.type === 'Capital Gain Distribution' && (securityFilter === 'all' || t.securityId === securityFilter)).length === 0 && (
                    <tr><td colSpan={3} className="text-center py-8 text-muted-foreground text-xs">No capital gain distributions</td></tr>
                  )}
                  {(normalizedTransactions || []).filter(t => filteredAccountIds.has(t.accountId) && t.type === 'Capital Gain Distribution' && (securityFilter === 'all' || t.securityId === securityFilter)).map(t => {
                    const sec = t.securityId ? secMap.get(t.securityId) : null;
                    return (
                      <tr key={t.id} className="border-b border-border last:border-0">
                        <td className="px-3 py-2 text-xs num">{t.date.split('T')[0]}</td>
                        <td className="px-3 py-2 text-xs num font-semibold">{sec?.symbol || '—'}</td>
                        <td className="px-3 py-2 text-right text-xs num">{formatCurrency(t.amount, t.currency as "CAD" | "USD")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>

        {/* ── Tax Lots (FIFO) ── */}
        <TabsContent value="taxlots" className="mt-4 space-y-5">
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <p className="text-xs text-amber-800 font-medium">FIFO Lot Tracking — informational</p>
            <p className="text-xs text-amber-700 mt-0.5">
              This tab tracks each buy as a separate lot using First-In-First-Out matching. Useful for identifying tax-loss harvesting opportunities, viewing holding periods, and analyzing US securities. <strong>For your T1 General, use the ACB (average cost) figures in the Capital Gains tab.</strong>
            </p>
          </div>

          {/* View toggle */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex gap-1 bg-muted rounded-lg p-0.5">
              {(['open', 'disposals'] as const).map(v => (
                <button
                  key={v}
                  onClick={() => setLotView(v)}
                  className={cn(
                    'px-3 py-1.5 rounded-md text-xs font-medium transition-colors',
                    lotView === v ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {v === 'open' ? `Open Lots (${filteredOpenLots.length})` : `Disposals (${filteredDisposals.length})`}
                </button>
              ))}
            </div>
            {lotView === 'disposals' && (
              <Select value={lotYear} onValueChange={setLotYear}>
                <SelectTrigger className="w-28 h-8"><SelectValue placeholder="All Years" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Years</SelectItem>
                  {years.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* ── Open Lots view ── */}
          {lotView === 'open' && (
            <>
              {/* Tax-loss harvesting alert */}
              {harvestCandidates.length > 0 && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3">
                  <p className="text-xs text-rose-800 font-semibold mb-1">Tax-Loss Harvesting Candidates</p>
                  <p className="text-xs text-rose-700 mb-2">
                    {harvestCandidates.length} lot{harvestCandidates.length > 1 ? 's' : ''} with unrealized losses that could offset capital gains if sold:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {harvestCandidates.slice(0, 6).map(l => (
                      <div key={l.lotId} className="bg-rose-100 rounded px-2 py-1 text-xs">
                        <span className="font-semibold">{l.symbol}</span>
                        <span className="text-rose-600 ml-1">{formatCurrency(l.unrealizedGain)}</span>
                        <span className="text-rose-500 ml-1">({formatHoldingPeriod(l.holdingDays)})</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {enrichedLots.length === 0 ? (
                <div className="text-center py-16 text-muted-foreground text-sm">No open lots — add Buy transactions to see tax lots</div>
              ) : (
                <>
                  {/* Per-ticker lot groups */}
                  {Array.from(lotsBySymbol.entries()).map(([symbol, lots]) => {
                    const totalShares = lots.reduce((s, l) => s + l.sharesRemaining, 0);
                    const totalCost = lots.reduce((s, l) => s + l.totalCost, 0);
                    const totalMarket = lots.reduce((s, l) => s + l.marketValue, 0);
                    const totalUnrealized = totalMarket - totalCost;
                    const avgCostPerShare = totalShares > 0 ? totalCost / totalShares : 0;
                    return (
                      <div key={symbol} className="space-y-1">
                        {/* Ticker header */}
                        <div className="flex items-center justify-between px-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm num">{symbol}</span>
                            <span className="text-xs text-muted-foreground">{lots.length} lot{lots.length > 1 ? 's' : ''} · {totalShares.toFixed(4)} shares</span>
                          </div>
                          <div className="flex items-center gap-4 text-xs">
                            <span className="text-muted-foreground">Avg cost: <span className="num font-medium">{formatCurrency(avgCostPerShare)}/sh</span></span>
                            <span className={cn('font-semibold num', totalUnrealized >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                              {totalUnrealized >= 0 ? '+' : ''}{formatCurrency(totalUnrealized)}
                            </span>
                          </div>
                        </div>
                        {/* Lot rows */}
                        <div className="rounded-lg border border-border overflow-hidden">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-muted/50 border-b border-border">
                                <th className="text-left px-3 py-2 font-medium text-muted-foreground">Purchase Date</th>
                                <th className="text-left px-3 py-2 font-medium text-muted-foreground">Account</th>
                                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Shares</th>
                                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Cost/Share</th>
                                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total Cost</th>
                                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Market Value</th>
                                <th className="text-right px-3 py-2 font-medium text-muted-foreground">Unrealized G/L</th>
                                <th className="text-left px-3 py-2 font-medium text-muted-foreground">Held</th>
                              </tr>
                            </thead>
                            <tbody>
                              {lots.map(lot => (
                                <tr key={lot.lotId} className={cn(
                                  'border-b border-border last:border-0',
                                  lot.unrealizedGain < 0 ? 'bg-rose-50/40' : lot.unrealizedGain > 0 ? 'bg-emerald-50/20' : '',
                                )}>
                                  <td className="px-3 py-1.5 num">{lot.purchaseDate}</td>
                                  <td className="px-3 py-1.5 text-muted-foreground truncate max-w-[100px]">
                                    {acctMap.get(lot.accountId)?.name || '—'}
                                  </td>
                                  <td className="px-3 py-1.5 text-right num">
                                    {lot.sharesRemaining.toFixed(4)}
                                    {lot.sharesRemaining < lot.sharesOriginal && (
                                      <span className="text-muted-foreground ml-1">/{lot.sharesOriginal.toFixed(2)}</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5 text-right num">{formatCurrency(lot.costPerShare)}</td>
                                  <td className="px-3 py-1.5 text-right num">{formatCurrency(lot.totalCost)}</td>
                                  <td className="px-3 py-1.5 text-right num">{formatCurrency(lot.marketValue)}</td>
                                  <td className={cn('px-3 py-1.5 text-right num font-semibold', lot.unrealizedGain >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                                    {lot.unrealizedGain >= 0 ? '+' : ''}{formatCurrency(lot.unrealizedGain)}
                                    <span className="font-normal ml-1 text-[10px]">({lot.unrealizedPct >= 0 ? '+' : ''}{lot.unrealizedPct.toFixed(1)}%)</span>
                                  </td>
                                  <td className="px-3 py-1.5">
                                    <Badge className={cn(
                                      'text-[10px] px-1.5 py-0 border-0 font-medium',
                                      lot.holdingDays > 365 ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700',
                                    )}>
                                      {formatHoldingPeriod(lot.holdingDays)}
                                    </Badge>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </>
          )}

          {/* ── Disposals view ── */}
          {lotView === 'disposals' && (
            <>
              {/* Summary cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  { label: 'Total Proceeds', value: formatCurrency(totalFifoProceeds), color: '' },
                  { label: 'FIFO Gain/Loss', value: `${totalFifoGain >= 0 ? '+' : ''}${formatCurrency(totalFifoGain)}`, color: totalFifoGain >= 0 ? 'text-emerald-600' : 'text-rose-600' },
                  { label: 'Long-Term (>1yr)', value: `${longTermGain >= 0 ? '+' : ''}${formatCurrency(longTermGain)}`, color: longTermGain >= 0 ? 'text-emerald-600' : 'text-rose-600' },
                  { label: 'Short-Term (<1yr)', value: `${shortTermGain >= 0 ? '+' : ''}${formatCurrency(shortTermGain)}`, color: shortTermGain >= 0 ? 'text-emerald-600' : 'text-rose-600' },
                ].map(c => (
                  <div key={c.label} className="rounded-lg border border-border p-3">
                    <p className="text-xs text-muted-foreground">{c.label}</p>
                    <p className={cn('text-base font-bold mt-0.5 num', c.color)}>{c.value}</p>
                  </div>
                ))}
              </div>

              {filteredDisposals.length === 0 ? (
                <div className="text-center py-16 text-muted-foreground text-sm">No disposals for this period — add Sell transactions to see lot matches</div>
              ) : (
                <div className="rounded-lg border border-border overflow-x-auto">
                  <table className="w-full text-xs min-w-[820px]">
                    <thead>
                      <tr className="bg-muted/50 border-b border-border">
                        <th className="text-left px-3 py-2.5 font-medium text-muted-foreground">Symbol</th>
                        <th className="text-left px-3 py-2.5 font-medium text-muted-foreground">Purchase Date</th>
                        <th className="text-left px-3 py-2.5 font-medium text-muted-foreground">Sale Date</th>
                        <th className="text-left px-3 py-2.5 font-medium text-muted-foreground">Held</th>
                        <th className="text-right px-3 py-2.5 font-medium text-muted-foreground">Shares Sold</th>
                        <th className="text-right px-3 py-2.5 font-medium text-muted-foreground">Cost/Share</th>
                        <th className="text-right px-3 py-2.5 font-medium text-muted-foreground">Sale Price</th>
                        <th className="text-right px-3 py-2.5 font-medium text-muted-foreground">Proceeds</th>
                        <th className="text-right px-3 py-2.5 font-medium text-muted-foreground">ACB (FIFO)</th>
                        <th className="text-right px-3 py-2.5 font-medium text-muted-foreground">Gain/Loss</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from(disposalsBySymbol.entries()).map(([symbol, list]) => {
                        const subProceeds = list.reduce((s, d) => s + d.proceeds, 0);
                        const subAcb = list.reduce((s, d) => s + d.acbRemoved, 0);
                        const subGain = list.reduce((s, d) => s + d.gainLoss, 0);
                        const subShares = list.reduce((s, d) => s + d.sharesSold, 0);
                        return (
                          <Fragment key={symbol}>
                            <tr className="bg-blue-50/50 dark:bg-blue-950/20 font-bold border-y border-blue-100 dark:border-blue-900/50">
                              <td className="px-3 py-2.5 text-sm pl-3 text-foreground" colSpan={4}>
                                <span className="font-extrabold text-blue-600 dark:text-blue-400">{symbol}</span>
                                <span className="text-[9px] uppercase font-bold text-blue-700 bg-blue-100 dark:text-blue-300 dark:bg-blue-900/50 px-1.5 py-0.5 rounded ml-2 tracking-widest">Sub-total</span>
                              </td>
                              <td className="px-3 py-2.5 text-right text-sm font-extrabold num text-foreground">{subShares.toFixed(4)}</td>
                              <td className="px-3 py-2.5" colSpan={2}></td>
                              <td className="px-3 py-2.5 text-right text-sm font-extrabold num text-foreground">{formatCurrency(subProceeds)}</td>
                              <td className="px-3 py-2.5 text-right text-sm font-extrabold num text-muted-foreground">{formatCurrency(subAcb)}</td>
                              <td className={cn('px-3 py-2.5 text-right text-sm font-extrabold num', subGain >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
                                {subGain >= 0 ? '+' : ''}{formatCurrency(subGain)}
                              </td>
                            </tr>
                            {list.map((d, i) => (
                              <tr key={i} className="border-b border-border last:border-0 hover:bg-muted/10">
                                <td className="px-3 py-1.5 font-semibold num pl-6">{d.symbol}</td>
                                <td className="px-3 py-1.5 num">{d.purchaseDate}</td>
                                <td className="px-3 py-1.5 num">{d.saleDate}</td>
                                <td className="px-3 py-1.5">
                                  <Badge className={cn(
                                    'text-[10px] px-1.5 py-0 border-0',
                                    d.isLongTerm ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700',
                                  )}>
                                    {formatHoldingPeriod(d.holdingDays)}
                                  </Badge>
                                </td>
                                <td className="px-3 py-1.5 text-right num">{d.sharesSold.toFixed(4)}</td>
                                <td className="px-3 py-1.5 text-right num text-muted-foreground">{formatCurrency(d.costPerShare)}</td>
                                <td className="px-3 py-1.5 text-right num text-muted-foreground">{formatCurrency(d.salePricePerShare)}</td>
                                <td className="px-3 py-1.5 text-right num">{formatCurrency(d.proceeds)}</td>
                                <td className="px-3 py-1.5 text-right num text-muted-foreground">{formatCurrency(d.acbRemoved)}</td>
                                <td className={cn('px-3 py-1.5 text-right num font-semibold', d.gainLoss >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                                  {d.gainLoss >= 0 ? '+' : ''}{formatCurrency(d.gainLoss)}
                                </td>
                              </tr>
                            ))}
                          </Fragment>
                        );
                      })}
                      <tr className="bg-muted/30 font-semibold border-t-2 border-border">
                        <td className="px-3 py-2" colSpan={7}>Total</td>
                        <td className="px-3 py-2 text-right num">{formatCurrency(totalFifoProceeds)}</td>
                        <td className="px-3 py-2 text-right num text-muted-foreground">{formatCurrency(filteredDisposals.reduce((s, d) => s + d.acbRemoved, 0))}</td>
                        <td className={cn('px-3 py-2 text-right num', totalFifoGain >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                          {totalFifoGain >= 0 ? '+' : ''}{formatCurrency(totalFifoGain)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

