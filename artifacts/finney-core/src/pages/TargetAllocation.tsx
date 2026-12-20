import { useState, useEffect, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QueryErrorState from '@/components/QueryErrorState';
import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useAssetCategories, useAppSettings, useFxRate } from '../hooks/useFinanceData';
import { valueHolding } from '@workspace/finance-logic';
import { db, type Security } from '@/lib/db';
import { formatCurrency } from '@/lib/csvUtils';
import { apiFetch } from '../lib/api';
import { fetchQuotes, inferAssetAllocations } from '../lib/marketData';
import { useToast } from '@/hooks/use-toast';

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Slider } from '@/components/ui/slider';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import {
  Sliders,
  RefreshCw,
  AlertTriangle,
  Plus,
  Pencil,
  Check,
  Sparkles,
  Trash2,
  ArrowRight,
  DollarSign,
  PieChart,
  ArrowUpRight,
  ArrowDownRight,
  Equal,
  TrendingUp,
  Wallet,
  Scale,
  Table2
} from 'lucide-react';
import { cn } from '@/lib/utils';
import AllocationMatrixTab from '@/components/AllocationMatrixTab';

export interface ModeledInvestment {
  id: string;
  securityId: string;
  symbol: string;
  name: string;
  currency: string;
  price: number;
  shares: number;
  amount: number; // in security currency
  included: boolean;
}

export default function TargetAllocation() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Tab State
  const [activeTab, setActiveTab] = useState<'rebalance' | 'model' | 'matrix'>('rebalance');

  // Finance Queries
  const portfoliosQuery = usePortfolios();
  const accountsQuery = useAccounts();
  const holdingsQuery = useHoldings();
  const securitiesQuery = useSecurities();
  const pricesQuery = usePrices();
  const assetCategoriesQuery = useAssetCategories();
  const appSettingsQuery = useAppSettings();

  const homeCurrency = appSettingsQuery.data?.homeCurrency || 'CAD';

  const portfolios = portfoliosQuery.data || [];
  const accounts = accountsQuery.data || [];
  const holdings = holdingsQuery.data || [];
  const securities = securitiesQuery.data || [];
  const prices = pricesQuery.data || [];
  const assetCategories = assetCategoriesQuery.data || [];

  // Mappings
  const securityMap = useMemo(() => new Map(securities.map(s => [s.id, s])), [securities]);
  const priceMap = useMemo(() => new Map(prices.map(p => [p.symbol, p])), [prices]);
  const accountMap = useMemo(() => new Map(accounts.map(a => [a.id, a])), [accounts]);

  // USD/CAD Exchange Rate
  const { usdCadRate } = useFxRate();

  // Filter accounts (only investment accounts by default)
  const investmentAccounts = useMemo(() => {
    return accounts.filter(a => !['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'].includes(a.type as string));
  }, [accounts]);

  // Selected accounts state
  const [selectedAccountIds, setSelectedAccountIds] = useState<Set<string>>(new Set());
  
  // Initialize selected accounts
  useEffect(() => {
    if (investmentAccounts.length > 0 && selectedAccountIds.size === 0) {
      setSelectedAccountIds(new Set(investmentAccounts.map(a => a.id)));
    }
  }, [investmentAccounts]);

  const selectedAccounts = useMemo(() => {
    return investmentAccounts.filter(a => selectedAccountIds.has(a.id));
  }, [investmentAccounts, selectedAccountIds]);

  // Target Allocations State (Record of categoryId -> percentage 0-100)
  const [targets, setTargets] = useState<Record<string, number>>({});

  // Initialize targets once assetCategories are loaded
  useEffect(() => {
    if (assetCategories.length > 0 && Object.keys(targets).length === 0) {
      const defaultTargets: Record<string, number> = {};
      const usEq = assetCategories.find(c => c.name.toLowerCase() === 'us equity');
      const canEq = assetCategories.find(c => c.name.toLowerCase() === 'canadian equity');
      const intEq = assetCategories.find(c => c.name.toLowerCase() === 'international equity');
      const fi = assetCategories.find(c => c.name.toLowerCase() === 'fixed income');
      
      assetCategories.forEach(c => {
        defaultTargets[c.id] = 0;
      });

      if (usEq && canEq && intEq && fi) {
        defaultTargets[usEq.id] = 30;
        defaultTargets[canEq.id] = 20;
        defaultTargets[intEq.id] = 10;
        defaultTargets[fi.id] = 40;
      } else {
        const eq = Math.round(100 / assetCategories.length);
        assetCategories.forEach(c => {
          defaultTargets[c.id] = eq;
        });
      }
      setTargets(defaultTargets);
    }
  }, [assetCategories]);

  // New cash to invest in Rebalancing Tab
  const [newCashInvested, setNewCashInvested] = useState<string>('0');

  // Adjustments state for Rebalancing Tab: securityId -> { shares, bidPrice, action, included }
  const [adjustments, setAdjustments] = useState<Record<string, {
    shares: number;
    bidPrice: number;
    action: 'Buy' | 'Sell';
    included: boolean;
  }>>({});

  // Search symbol state in Rebalancing Tab
  const [newSymbol, setNewSymbol] = useState('');
  const [fetchingSymbol, setFetchingSymbol] = useState(false);

  // Edit Allocations Dialog state (shared across tabs)
  const [editSecAlloc, setEditSecAlloc] = useState<Security | null>(null);
  const [tempAllocations, setTempAllocations] = useState<Record<string, string>>({});

  // ==========================================
  // MODELED INVESTMENTS STATE (New Tab)
  // ==========================================
  const [modeledInvestments, setModeledInvestments] = useState<ModeledInvestment[]>([]);
  const [modelFundingSource, setModelFundingSource] = useState<'new_cash' | 'existing_cash'>('new_cash');
  const [modelNewSymbol, setModelNewSymbol] = useState('');
  const [modelFetchingSymbol, setModelFetchingSymbol] = useState(false);
  const [refreshingSecId, setRefreshingSecId] = useState<string | null>(null);

  // Total targets validation
  const totalTargetPct = useMemo(() => {
    return Object.values(targets).reduce((sum, val) => sum + (val || 0), 0);
  }, [targets]);

  const isTargetValid = totalTargetPct === 100;

  const otherCatId = useMemo(() => {
    return assetCategories.find(c => c.name.toLowerCase() === 'other')?.id || 'other';
  }, [assetCategories]);

  const cashCatId = useMemo(() => {
    return assetCategories.find(c => c.name.toLowerCase() === 'cash')?.id;
  }, [assetCategories]);

  // 1. Calculate Current Category Values (Baseline)
  const { totalValue, cashTotal, holdingsValue, currentAllocations } = useMemo(() => {
    let totalCashVal = 0;
    let totalHoldingsVal = 0;
    const catVals: Record<string, number> = {};

    assetCategories.forEach(c => {
      catVals[c.id] = 0;
    });

    const fallbackOther = otherCatId;
    const currentCashCatId = cashCatId;

    // Sum cash
    selectedAccounts.forEach(a => {
      if (a.balances) {
        Object.entries(a.balances).forEach(([ccy, amt]) => {
          let val = Number(amt) || 0;
          if (ccy !== homeCurrency) {
            val = homeCurrency === 'CAD'
              ? val * (usdCadRate || 1)
              : val / (usdCadRate || 1);
          }
          totalCashVal += val;
          if (currentCashCatId) {
            catVals[currentCashCatId] = (catVals[currentCashCatId] || 0) + val;
          } else {
            catVals[fallbackOther] = (catVals[fallbackOther] || 0) + val;
          }
        });
      }
    });

    // Sum holdings
    const selectedAccountIdsSet = new Set(selectedAccounts.map(a => a.id));
    const activeHoldings = holdings.filter(h => selectedAccountIdsSet.has(h.accountId));

    activeHoldings.forEach(h => {
      const sec = securityMap.get(h.securityId);
      const priceEntry = sec ? priceMap.get(sec.symbol) : null;
      const acct = accountMap.get(h.accountId);

      const shares = Number(h.shares) || 0;
      if (shares <= 0) return;

      const val = valueHolding(h, sec, acct, priceEntry, homeCurrency, usdCadRate || 1);
      const holdingVal = val.homeMarketValue;

      totalHoldingsVal += holdingVal;

      if (sec?.assetAllocations) {
        try {
          const allocs = JSON.parse(sec.assetAllocations);
          let sumWeight = 0;
          allocs.forEach((a: any) => {
            const weight = Number(a.weight) || 0;
            sumWeight += weight;
            catVals[a.categoryId] = (catVals[a.categoryId] || 0) + (holdingVal * weight);
          });
          if (sumWeight < 0.99) {
            const rem = 1.0 - sumWeight;
            catVals[fallbackOther] = (catVals[fallbackOther] || 0) + (holdingVal * rem);
          }
        } catch {
          const cls = sec.assetClass || 'Other';
          const catId = assetCategories.find(c => c.name.toLowerCase() === cls.toLowerCase())?.id || fallbackOther;
          catVals[catId] = (catVals[catId] || 0) + holdingVal;
        }
      } else {
        const cls = sec?.assetClass || 'Other';
        const catId = assetCategories.find(c => c.name.toLowerCase() === cls.toLowerCase())?.id || fallbackOther;
        catVals[catId] = (catVals[catId] || 0) + holdingVal;
      }
    });

    const tot = totalCashVal + totalHoldingsVal;

    return {
      totalValue: tot,
      cashTotal: totalCashVal,
      holdingsValue: totalHoldingsVal,
      currentAllocations: catVals
    };
  }, [selectedAccounts, holdings, securities, prices, assetCategories, usdCadRate, homeCurrency, securityMap, priceMap, accountMap, otherCatId, cashCatId]);

  // Adjusted total value for Rebalance tab (includes new cash to invest)
  const adjustedTotalValue = useMemo(() => {
    return totalValue + (Number(newCashInvested) || 0);
  }, [totalValue, newCashInvested]);

  // 2. Calculate Projected Category Values for Rebalance Tab
  const projectedAllocations = useMemo(() => {
    const projected = { ...currentAllocations };

    // Add new cash input to cash category
    if (cashCatId) {
      projected[cashCatId] = (projected[cashCatId] || 0) + (Number(newCashInvested) || 0);
    }

    // Apply active adjustments
    Object.entries(adjustments).forEach(([secId, adj]) => {
      if (!adj.included) return;
      const sec = securityMap.get(secId);
      if (!sec) return;

      const shares = Number(adj.shares) || 0;
      const price = Number(adj.bidPrice) || 0;
      let adjValueInSecCurrency = shares * price;

      const secCcy = sec.currency || 'CAD';
      let adjValueInHomeCurrency = adjValueInSecCurrency;
      if (secCcy !== homeCurrency) {
        adjValueInHomeCurrency = homeCurrency === 'CAD'
          ? adjValueInSecCurrency * (usdCadRate || 1)
          : adjValueInSecCurrency / (usdCadRate || 1);
      }

      const sign = adj.action === 'Buy' ? 1 : -1;

      // Adjust Cash category balance
      if (cashCatId) {
        projected[cashCatId] = (projected[cashCatId] || 0) - (adjValueInHomeCurrency * sign);
      }

      // Distribute to allocations
      if (sec.assetAllocations) {
        try {
          const allocs = JSON.parse(sec.assetAllocations);
          let sumWeight = 0;
          allocs.forEach((a: any) => {
            const weight = Number(a.weight) || 0;
            sumWeight += weight;
            projected[a.categoryId] = (projected[a.categoryId] || 0) + (adjValueInHomeCurrency * weight * sign);
          });
          if (sumWeight < 0.99) {
            const rem = 1.0 - sumWeight;
            projected[otherCatId] = (projected[otherCatId] || 0) + (adjValueInHomeCurrency * rem * sign);
          }
        } catch {
          const cls = sec.assetClass || 'Other';
          const catId = assetCategories.find(c => c.name.toLowerCase() === cls.toLowerCase())?.id || otherCatId;
          projected[catId] = (projected[catId] || 0) + (adjValueInHomeCurrency * sign);
        }
      } else {
        const cls = sec.assetClass || 'Other';
        const catId = assetCategories.find(c => c.name.toLowerCase() === cls.toLowerCase())?.id || otherCatId;
        projected[catId] = (projected[catId] || 0) + (adjValueInHomeCurrency * sign);
      }
    });

    return projected;
  }, [currentAllocations, adjustments, newCashInvested, assetCategories, securityMap, usdCadRate, homeCurrency, cashCatId, otherCatId]);

  // =========================================================================
  // 3. CALCULATE MODELED NEW INVESTMENTS IMPACT (New Tab Calculations)
  // =========================================================================
  const {
    totalModeledInflowHome,
    modeledInflowsByCat,
    modeledTotalValue,
    modeledAllocations,
    modeledChartData,
    modeledAssetShifts
  } = useMemo(() => {
    let totalInflowHome = 0;
    const inflowByCat: Record<string, number> = {};
    const contributorsByCat: Record<string, Array<{ symbol: string; amount: number; pct: number }>> = {};

    assetCategories.forEach(c => {
      inflowByCat[c.id] = 0;
      contributorsByCat[c.id] = [];
    });

    modeledInvestments.forEach(m => {
      if (!m.included || m.amount <= 0) return;

      const sec = securityMap.get(m.securityId);
      const secCcy = m.currency || sec?.currency || 'CAD';
      
      let amountInHome = m.amount;
      if (secCcy !== homeCurrency) {
        amountInHome = homeCurrency === 'CAD'
          ? amountInHome * (usdCadRate || 1)
          : amountInHome / (usdCadRate || 1);
      }

      totalInflowHome += amountInHome;

      // Extract asset allocations for this security
      let allocWeights: Array<{ categoryId: string; weight: number }> = [];
      if (sec?.assetAllocations) {
        try {
          allocWeights = JSON.parse(sec.assetAllocations);
        } catch {
          allocWeights = [];
        }
      }

      if (allocWeights.length === 0) {
        const cls = sec?.assetClass || 'Other';
        const catId = assetCategories.find(c => c.name.toLowerCase() === cls.toLowerCase())?.id || otherCatId;
        allocWeights = [{ categoryId: catId, weight: 1.0 }];
      }

      let sumWeight = 0;
      allocWeights.forEach(a => {
        const w = Number(a.weight) || 0;
        sumWeight += w;
        const catAmount = amountInHome * w;
        inflowByCat[a.categoryId] = (inflowByCat[a.categoryId] || 0) + catAmount;
        if (!contributorsByCat[a.categoryId]) contributorsByCat[a.categoryId] = [];
        contributorsByCat[a.categoryId].push({
          symbol: m.symbol,
          amount: catAmount,
          pct: w * 100
        });
      });

      if (sumWeight < 0.99) {
        const rem = 1.0 - sumWeight;
        const catAmount = amountInHome * rem;
        inflowByCat[otherCatId] = (inflowByCat[otherCatId] || 0) + catAmount;
        if (!contributorsByCat[otherCatId]) contributorsByCat[otherCatId] = [];
        contributorsByCat[otherCatId].push({
          symbol: m.symbol,
          amount: catAmount,
          pct: rem * 100
        });
      }
    });

    // Total modeled portfolio value
    const modTotalVal = modelFundingSource === 'new_cash'
      ? totalValue + totalInflowHome
      : totalValue;

    // Resulting Category Allocations
    const modCatVals: Record<string, number> = {};
    assetCategories.forEach(c => {
      const curVal = currentAllocations[c.id] || 0;
      const inflow = inflowByCat[c.id] || 0;
      const cashDeduction = (modelFundingSource === 'existing_cash' && c.id === cashCatId) ? -totalInflowHome : 0;
      modCatVals[c.id] = Math.max(0, curVal + inflow + cashDeduction);
    });

    // Build Chart Data
    const chartData = assetCategories.map(c => {
      const curVal = currentAllocations[c.id] || 0;
      const curPct = totalValue > 0 ? (curVal / totalValue) * 100 : 0;
      const modVal = modCatVals[c.id] || 0;
      const modPct = modTotalVal > 0 ? (modVal / modTotalVal) * 100 : 0;
      const targetPct = targets[c.id] || 0;

      return {
        name: c.name,
        Current: Number(curPct.toFixed(1)),
        'Modeled New': Number(modPct.toFixed(1)),
        Target: isTargetValid ? Number(targetPct.toFixed(1)) : undefined
      };
    });

    // Detailed shifts
    const shifts = assetCategories.map(c => {
      const curVal = currentAllocations[c.id] || 0;
      const curPct = totalValue > 0 ? (curVal / totalValue) * 100 : 0;
      const inflow = inflowByCat[c.id] || 0;
      const modVal = modCatVals[c.id] || 0;
      const modPct = modTotalVal > 0 ? (modVal / modTotalVal) * 100 : 0;
      const deltaPct = modPct - curPct;
      const deltaVal = modVal - curVal;
      const targetPct = targets[c.id] || 0;
      const targetVal = isTargetValid ? (targetPct / 100) * modTotalVal : 0;
      const gapToTarget = isTargetValid ? targetVal - modVal : 0;

      return {
        category: c,
        currentVal: curVal,
        currentPct: curPct,
        inflowVal: inflow,
        modeledVal: modVal,
        modeledPct: modPct,
        deltaPct,
        deltaVal,
        targetPct,
        gapToTarget,
        contributors: contributorsByCat[c.id] || []
      };
    });

    return {
      totalModeledInflowHome: totalInflowHome,
      modeledInflowsByCat: inflowByCat,
      modeledTotalValue: modTotalVal,
      modeledAllocations: modCatVals,
      modeledChartData: chartData,
      modeledAssetShifts: shifts
    };
  }, [
    modeledInvestments,
    modelFundingSource,
    totalValue,
    currentAllocations,
    assetCategories,
    securityMap,
    homeCurrency,
    usdCadRate,
    otherCatId,
    cashCatId,
    targets,
    isTargetValid
  ]);

  // Presets Handlers for Rebalance Tab
  const applyPreset = (preset: 'allEquity' | 'growth' | 'balanced' | 'conservative' | 'equal') => {
    if (assetCategories.length === 0) return;

    const usEq = assetCategories.find(c => c.name.toLowerCase() === 'us equity');
    const canEq = assetCategories.find(c => c.name.toLowerCase() === 'canadian equity');
    const intEq = assetCategories.find(c => c.name.toLowerCase() === 'international equity');
    const fi = assetCategories.find(c => c.name.toLowerCase() === 'fixed income');

    const nextTargets: Record<string, number> = {};
    assetCategories.forEach(c => {
      nextTargets[c.id] = 0;
    });

    if (preset === 'equal') {
      const share = Math.round(100 / assetCategories.length);
      let runningSum = 0;
      assetCategories.forEach((c, idx) => {
        if (idx === assetCategories.length - 1) {
          nextTargets[c.id] = 100 - runningSum;
        } else {
          nextTargets[c.id] = share;
          runningSum += share;
        }
      });
    } else if (preset === 'allEquity') {
      if (usEq && canEq && intEq) {
        nextTargets[usEq.id] = 50;
        nextTargets[canEq.id] = 30;
        nextTargets[intEq.id] = 20;
      } else {
        assetCategories.forEach((c, idx) => { nextTargets[c.id] = idx === 0 ? 100 : 0; });
      }
    } else if (preset === 'growth') {
      if (usEq && canEq && intEq && fi) {
        nextTargets[usEq.id] = 40;
        nextTargets[canEq.id] = 25;
        nextTargets[intEq.id] = 15;
        nextTargets[fi.id] = 20;
      } else {
        assetCategories.forEach((c, idx) => { nextTargets[c.id] = idx === 0 ? 80 : idx === 1 ? 20 : 0; });
      }
    } else if (preset === 'balanced') {
      if (usEq && canEq && intEq && fi) {
        nextTargets[usEq.id] = 30;
        nextTargets[canEq.id] = 20;
        nextTargets[intEq.id] = 10;
        nextTargets[fi.id] = 40;
      } else {
        assetCategories.forEach((c, idx) => { nextTargets[c.id] = idx === 0 ? 60 : idx === 1 ? 40 : 0; });
      }
    } else if (preset === 'conservative') {
      if (usEq && canEq && intEq && fi) {
        nextTargets[usEq.id] = 20;
        nextTargets[canEq.id] = 15;
        nextTargets[intEq.id] = 5;
        nextTargets[fi.id] = 60;
      } else {
        assetCategories.forEach((c, idx) => { nextTargets[c.id] = idx === 0 ? 40 : idx === 1 ? 60 : 0; });
      }
    }

    setTargets(nextTargets);
    toast({ title: 'Preset applied' });
  };

  // Compile Rebalance Comparison Chart Data
  const rebalanceChartData = useMemo(() => {
    return assetCategories.map(c => {
      const curVal = currentAllocations[c.id] || 0;
      const curPct = totalValue > 0 ? (curVal / totalValue) * 100 : 0;
      const targetPct = targets[c.id] || 0;
      const projVal = projectedAllocations[c.id] || 0;
      const projPct = adjustedTotalValue > 0 ? (projVal / adjustedTotalValue) * 100 : 0;

      return {
        name: c.name,
        Current: Number(curPct.toFixed(1)),
        Target: Number(targetPct.toFixed(1)),
        Projected: Number(projPct.toFixed(1)),
      };
    });
  }, [assetCategories, currentAllocations, targets, projectedAllocations, totalValue, adjustedTotalValue]);

  // Retrieve Candidate Securities for Rebalance tab
  const candidatesForCategory = useMemo(() => {
    const map: Record<string, Array<{ security: Security; currentShares: number; holdingAccountNames: string[] }>> = {};

    assetCategories.forEach(cat => {
      map[cat.id] = [];
    });

    const selectedAccountIdsSet = new Set(selectedAccounts.map(a => a.id));
    const activeHoldings = holdings.filter(h => selectedAccountIdsSet.has(h.accountId));

    const secHoldingsMap = new Map<string, { shares: number; accounts: string[] }>();
    activeHoldings.forEach(h => {
      const current = secHoldingsMap.get(h.securityId) || { shares: 0, accounts: [] };
      const accName = accountMap.get(h.accountId)?.name || 'Unknown';
      secHoldingsMap.set(h.securityId, {
        shares: current.shares + (Number(h.shares) || 0),
        accounts: [...current.accounts, accName]
      });
    });

    const candidateSecurityIds = new Set([
      ...Array.from(secHoldingsMap.keys()),
      ...Object.keys(adjustments)
    ]);

    candidateSecurityIds.forEach(secId => {
      const sec = securityMap.get(secId);
      if (!sec) return;

      const hInfo = secHoldingsMap.get(secId) || { shares: 0, accounts: [] };

      let weights: Array<{ categoryId: string; weight: number }> = [];
      if (sec.assetAllocations) {
        try {
          weights = JSON.parse(sec.assetAllocations);
        } catch {}
      } else {
        const cls = sec.assetClass || 'Other';
        const catId = assetCategories.find(c => c.name.toLowerCase() === cls.toLowerCase())?.id || otherCatId;
        weights = [{ categoryId: catId, weight: 1.0 }];
      }

      weights.forEach(w => {
        if (w.weight > 0 && map[w.categoryId]) {
          map[w.categoryId].push({
            security: sec,
            currentShares: hInfo.shares,
            holdingAccountNames: Array.from(new Set(hInfo.accounts))
          });
        }
      });
    });

    return map;
  }, [selectedAccounts, holdings, adjustments, assetCategories, securityMap, accountMap, otherCatId]);

  // Adjustments handling helpers (Rebalance tab)
  const handleAdjustmentChange = (secId: string, field: 'shares' | 'amount', valueStr: string) => {
    const sec = securityMap.get(secId);
    if (!sec) return;

    const priceEntry = priceMap.get(sec.symbol);
    const currentPrice = priceEntry?.price || 1;
    
    setAdjustments(prev => {
      const cur = prev[secId] || {
        shares: 0,
        bidPrice: currentPrice,
        action: 'Buy',
        included: true
      };

      const val = parseFloat(valueStr) || 0;
      let nextShares = cur.shares;
      const bid = cur.bidPrice || currentPrice;

      if (field === 'shares') {
        nextShares = val;
      } else {
        nextShares = bid > 0 ? val / bid : 0;
      }

      return {
        ...prev,
        [secId]: {
          ...cur,
          shares: Number(nextShares.toFixed(4)),
        }
      };
    });
  };

  const handleBidPriceChange = (secId: string, bidPriceStr: string) => {
    const val = parseFloat(bidPriceStr) || 0;
    setAdjustments(prev => {
      const cur = prev[secId];
      if (!cur) return prev;
      return {
        ...prev,
        [secId]: {
          ...cur,
          bidPrice: val
        }
      };
    });
  };

  const toggleAdjustmentAction = (secId: string) => {
    setAdjustments(prev => {
      const cur = prev[secId];
      if (!cur) return prev;
      return {
        ...prev,
        [secId]: {
          ...cur,
          action: cur.action === 'Buy' ? 'Sell' : 'Buy'
        }
      };
    });
  };

  const toggleAdjustmentIncluded = (secId: string, checked: boolean) => {
    setAdjustments(prev => {
      const sec = securityMap.get(secId);
      const priceEntry = sec ? priceMap.get(sec.symbol) : null;
      const currentPrice = priceEntry?.price || 1;

      const cur = prev[secId] || {
        shares: 0,
        bidPrice: currentPrice,
        action: 'Buy',
        included: true
      };

      return {
        ...prev,
        [secId]: {
          ...cur,
          included: checked
        }
      };
    });
  };

  // Auto Allocate a category's remaining rebalance gap
  const autoAllocateCategory = (catId: string, gapVal: number) => {
    if (gapVal === 0) return;
    const candidates = candidatesForCategory[catId] || [];
    if (candidates.length === 0) {
      toast({
        title: "No candidate securities",
        description: "Add a security to this category to allocate funds.",
        variant: "destructive"
      });
      return;
    }

    const action = gapVal > 0 ? 'Buy' : 'Sell';
    const totalAbsGap = Math.abs(gapVal);
    const splitAmt = totalAbsGap / candidates.length;

    setAdjustments(prev => {
      const next = { ...prev };
      candidates.forEach(c => {
        const secId = c.security.id;
        const priceEntry = priceMap.get(c.security.symbol);
        const price = priceEntry?.price || 1;
        
        const bid = next[secId]?.bidPrice || price;
        const shares = splitAmt / bid;

        next[secId] = {
          shares: Number(shares.toFixed(4)),
          bidPrice: bid,
          action,
          included: true
        };
      });
      return next;
    });

    toast({ title: `Auto-allocated rebalancing adjustments for ${assetCategories.find(c => c.id === catId)?.name}` });
  };

  // Add Ticker in Rebalancing Tab
  const handleAddTicker = async () => {
    if (!newSymbol.trim()) return;
    const cleanSymbol = newSymbol.trim().toUpperCase();

    const existing = securities.find(s => s.symbol.toUpperCase() === cleanSymbol);
    if (existing) {
      toast({
        title: "Security already exists",
        description: `${cleanSymbol} is already in your database.`,
      });
      setNewSymbol('');
      return;
    }

    setFetchingSymbol(true);
    try {
      let quotes = await fetchQuotes([cleanSymbol]);
      let quote = quotes.find(q => q.symbol.toUpperCase() === cleanSymbol);
      let effectiveSymbol = cleanSymbol;

      if (!quote) {
        const candidates: string[] = [];
        if (cleanSymbol.endsWith('.TO')) {
          candidates.push(cleanSymbol.replace(/\.TO$/, '.NE'));
          candidates.push(cleanSymbol.replace(/\.TO$/, '.V'));
          candidates.push(cleanSymbol.replace(/\.TO$/, ''));
        } else if (cleanSymbol.endsWith('.NE')) {
          candidates.push(cleanSymbol.replace(/\.NE$/, '.TO'));
        } else if (!cleanSymbol.includes('.')) {
          candidates.push(cleanSymbol + '.TO');
          candidates.push(cleanSymbol + '.NE');
          candidates.push(cleanSymbol + '.V');
        }

        for (const c of candidates) {
          const candQuotes = await fetchQuotes([c]);
          const cq = candQuotes.find(x => x.symbol.toUpperCase() === c.toUpperCase());
          if (cq) {
            quote = cq;
            effectiveSymbol = c;
            break;
          }
        }
      }

      const initialAllocations = inferAssetAllocations(effectiveSymbol, 'ETF', assetCategories);
      const newSecId = crypto.randomUUID();
      const newSec = {
        id: newSecId,
        symbol: effectiveSymbol,
        name: quote?.exchange ? `${quote.exchange} ${effectiveSymbol}` : effectiveSymbol,
        type: 'ETF',
        currency: quote?.currency || (effectiveSymbol.endsWith('.TO') || effectiveSymbol.endsWith('.NE') ? 'CAD' : 'USD'),
        assetAllocations: initialAllocations
      };

      await db.securities.add(newSec);

      try {
        await apiFetch(`/finance/securities/${newSecId}/refresh-yahoo-data`, { method: 'POST' });
      } catch (err) {
        console.warn("Auto Yahoo allocation load failed:", err);
      }

      await queryClient.invalidateQueries({ queryKey: ['securities'] });
      await queryClient.invalidateQueries({ queryKey: ['prices'] });

      toast({
        title: "Security added",
        description: `Successfully added ${effectiveSymbol} and loaded allocations.`,
      });
      setNewSymbol('');
    } catch (err: any) {
      toast({
        title: "Failed to add security",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setFetchingSymbol(false);
    }
  };

  // =========================================================================
  // MODELED INVESTMENTS HANDLERS (New Tab)
  // =========================================================================
  const handleAddModeledInvestment = async (symbolOrId: string) => {
    const cleanInput = symbolOrId.trim();
    if (!cleanInput) return;

    // Check if existing in securities by ID or symbol
    const existing = securities.find(s => s.id === cleanInput || s.symbol.toUpperCase() === cleanInput.toUpperCase());
    
    if (existing) {
      const priceEntry = priceMap.get(existing.symbol);
      let livePrice = priceEntry?.price || 0;

      if (!livePrice) {
        try {
          const qs = await fetchQuotes([existing.symbol]);
          const q = qs.find(x => x.symbol.toUpperCase() === existing.symbol.toUpperCase());
          if (q && q.price) livePrice = q.price;
        } catch {}
      }

      if (livePrice <= 0) livePrice = 100; // Fallback unit price

      // Ensure asset allocations are present if previously default/empty
      if (!existing.assetAllocations || existing.assetAllocations === '[]') {
        const inferred = inferAssetAllocations(existing.symbol, existing.type || 'ETF', assetCategories);
        try {
          await db.securities.update(existing.id, { assetAllocations: inferred });
          await queryClient.invalidateQueries({ queryKey: ['securities'] });
          apiFetch(`/finance/securities/${existing.id}/refresh-yahoo-data`, { method: 'POST' }).then(() => {
            queryClient.invalidateQueries({ queryKey: ['securities'] });
          }).catch(() => {});
        } catch {}
      }

      const defaultAmount = 5000;
      const defaultShares = Number((defaultAmount / livePrice).toFixed(4));

      setModeledInvestments(prev => [
        ...prev,
        {
          id: crypto.randomUUID(),
          securityId: existing.id,
          symbol: existing.symbol,
          name: existing.name || existing.symbol,
          currency: existing.currency || (existing.symbol.endsWith('.TO') || existing.symbol.endsWith('.NE') ? 'CAD' : 'USD'),
          price: livePrice,
          shares: defaultShares,
          amount: defaultAmount,
          included: true
        }
      ]);

      setModelNewSymbol('');
      toast({ title: `Added ${existing.symbol} to investment model` });
      return;
    }

    // New ticker not yet in securities database
    setModelFetchingSymbol(true);
    try {
      const cleanSymbol = cleanInput.toUpperCase();
      let quotes = await fetchQuotes([cleanSymbol]);
      let quote = quotes.find(q => q.symbol.toUpperCase() === cleanSymbol);
      let effectiveSymbol = cleanSymbol;

      if (!quote) {
        const candidates: string[] = [];
        if (cleanSymbol.endsWith('.TO')) {
          candidates.push(cleanSymbol.replace(/\.TO$/, '.NE'));
          candidates.push(cleanSymbol.replace(/\.TO$/, '.V'));
          candidates.push(cleanSymbol.replace(/\.TO$/, ''));
        } else if (cleanSymbol.endsWith('.NE')) {
          candidates.push(cleanSymbol.replace(/\.NE$/, '.TO'));
        } else if (!cleanSymbol.includes('.')) {
          candidates.push(cleanSymbol + '.TO');
          candidates.push(cleanSymbol + '.NE');
          candidates.push(cleanSymbol + '.V');
        }

        for (const c of candidates) {
          const candQuotes = await fetchQuotes([c]);
          const cq = candQuotes.find(x => x.symbol.toUpperCase() === c.toUpperCase());
          if (cq) {
            quote = cq;
            effectiveSymbol = c;
            break;
          }
        }
      }

      const initialAllocations = inferAssetAllocations(effectiveSymbol, 'ETF', assetCategories);
      const newSecId = crypto.randomUUID();
      const newSec = {
        id: newSecId,
        symbol: effectiveSymbol,
        name: quote?.exchange ? `${quote.exchange} ${effectiveSymbol}` : effectiveSymbol,
        type: 'ETF',
        currency: quote?.currency || (effectiveSymbol.endsWith('.TO') || effectiveSymbol.endsWith('.NE') ? 'CAD' : 'USD'),
        assetAllocations: initialAllocations
      };

      await db.securities.add(newSec);

      try {
        await apiFetch(`/finance/securities/${newSecId}/refresh-yahoo-data`, { method: 'POST' });
      } catch (err) {
        console.warn("Yahoo allocation load failed:", err);
      }

      await queryClient.invalidateQueries({ queryKey: ['securities'] });
      await queryClient.invalidateQueries({ queryKey: ['prices'] });

      const price = (quote && quote.price > 0) ? quote.price : 100;
      const defaultAmount = 5000;
      const defaultShares = Number((defaultAmount / price).toFixed(4));

      setModeledInvestments(prev => [
        ...prev,
        {
          id: crypto.randomUUID(),
          securityId: newSecId,
          symbol: effectiveSymbol,
          name: '', // Leave empty to force fallback to sec?.name
          currency: quote?.currency || (effectiveSymbol.endsWith('.TO') || effectiveSymbol.endsWith('.NE') ? 'CAD' : 'USD'),
          price,
          shares: defaultShares,
          amount: defaultAmount,
          included: true
        }
      ]);

      setModelNewSymbol('');
      toast({
        title: "ETF Added & Allocations Loaded",
        description: `Successfully retrieved ${effectiveSymbol} and its asset allocation.`,
      });
    } catch (err: any) {
      toast({
        title: "Failed to add security",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setModelFetchingSymbol(false);
    }
  };

  const handleModelInvestmentChange = (modelId: string, field: 'shares' | 'amount' | 'price', valueStr: string) => {
    const val = parseFloat(valueStr) || 0;
    setModeledInvestments(prev => prev.map(item => {
      if (item.id !== modelId) return item;
      
      let nextShares = item.shares;
      let nextAmount = item.amount;
      let nextPrice = item.price;

      if (field === 'price') {
        nextPrice = Math.max(0.0001, val);
        nextAmount = Number((nextShares * nextPrice).toFixed(2));
      } else if (field === 'shares') {
        nextShares = Math.max(0, val);
        nextAmount = Number((nextShares * nextPrice).toFixed(2));
      } else if (field === 'amount') {
        nextAmount = Math.max(0, val);
        nextShares = nextPrice > 0 ? Number((nextAmount / nextPrice).toFixed(4)) : 0;
      }

      return {
        ...item,
        price: nextPrice,
        shares: nextShares,
        amount: nextAmount
      };
    }));
  };

  const toggleModelInvestmentIncluded = (modelId: string, included: boolean) => {
    setModeledInvestments(prev => prev.map(item => item.id === modelId ? { ...item, included } : item));
  };

  const removeModelInvestment = (modelId: string) => {
    setModeledInvestments(prev => prev.filter(item => item.id !== modelId));
  };

  const handleRefreshYahooAllocation = async (secId: string, symbol: string) => {
    setRefreshingSecId(secId);
    try {
      await apiFetch(`/finance/securities/${secId}/refresh-yahoo-data`, { method: 'POST' });
      await queryClient.invalidateQueries({ queryKey: ['securities'] });
      toast({
        title: "Allocations Refreshed",
        description: `Refreshed asset allocations for ${symbol} from Yahoo Finance.`
      });
    } catch (err: any) {
      toast({
        title: "Refresh failed",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setRefreshingSecId(null);
    }
  };

  const handleApplyModeledToRebalancing = () => {
    if (modeledInvestments.length === 0) return;
    const nextAdjustments = { ...adjustments };
    let totalInflowHome = 0;

    modeledInvestments.forEach(m => {
      if (!m.included || m.shares <= 0) return;
      nextAdjustments[m.securityId] = {
        shares: m.shares,
        bidPrice: m.price,
        action: 'Buy',
        included: true
      };
      
      let valHome = m.amount;
      if (m.currency !== homeCurrency) {
        valHome = homeCurrency === 'CAD'
          ? valHome * (usdCadRate || 1)
          : valHome / (usdCadRate || 1);
      }
      totalInflowHome += valHome;
    });

    setAdjustments(nextAdjustments);
    if (modelFundingSource === 'new_cash') {
      setNewCashInvested(String(Math.round(totalInflowHome)));
    }
    setActiveTab('rebalance');
    toast({
      title: "Applied to Rebalancing Plan",
      description: "Modeled investments transferred as buy trades in the Rebalance tab."
    });
  };

  // Open Edit Allocations Modal
  const openEditAllocations = (sec: Security) => {
    const weightMap: Record<string, string> = {};
    assetCategories.forEach(c => {
      weightMap[c.id] = '0';
    });

    if (sec.assetAllocations) {
      try {
        const parsed = JSON.parse(sec.assetAllocations);
        parsed.forEach((a: any) => {
          weightMap[a.categoryId] = String(Math.round(a.weight * 100));
        });
      } catch {}
    }

    setTempAllocations(weightMap);
    setEditSecAlloc(sec);
  };

  // Save allocations editing
  const saveEditedAllocations = async () => {
    if (!editSecAlloc) return;

    let sum = 0;
    const computed = Object.entries(tempAllocations).map(([catId, valStr]) => {
      const w = parseInt(valStr) || 0;
      sum += w;
      return { categoryId: catId, weight: w / 100 };
    }).filter(x => x.weight > 0);

    if (sum !== 100) {
      toast({
        title: "Validation error",
        description: `Allocations must sum to 100% (currently ${sum}%)`,
        variant: "destructive"
      });
      return;
    }

    try {
      const response = await apiFetch(`/finance/securities/${editSecAlloc.id}/update-security-info`, {
        method: 'POST',
        body: JSON.stringify({
          symbol: editSecAlloc.symbol,
          name: editSecAlloc.name,
          assetAllocations: JSON.stringify(computed)
        })
      });

      if (response.success) {
        await queryClient.invalidateQueries({ queryKey: ['securities'] });
        setEditSecAlloc(null);
        toast({ title: "Allocations updated successfully" });
      }
    } catch (err: any) {
      toast({
        title: "Failed to save allocations",
        description: err.message,
        variant: "destructive"
      });
    }
  };

  // Quick Select Portfolio Toggle
  const togglePortfolio = (portId: string) => {
    const portAccounts = accounts.filter(a => a.portfolioId === portId);
    const portAccountIds = portAccounts.map(a => a.id);
    const allSelected = portAccountIds.every(id => selectedAccountIds.has(id));

    setSelectedAccountIds(prev => {
      const next = new Set(prev);
      if (allSelected) {
        portAccountIds.forEach(id => next.delete(id));
      } else {
        portAccountIds.forEach(id => next.add(id));
      }
      return next;
    });
  };

  const isLoading = portfoliosQuery.isLoading || accountsQuery.isLoading || holdingsQuery.isLoading || securitiesQuery.isLoading || pricesQuery.isLoading || assetCategoriesQuery.isLoading;

  if (isLoading) {
    let loadingMsg = "Loading portfolio allocation data...";
    if (portfoliosQuery.isLoading) loadingMsg = "Loading portfolios...";
    else if (accountsQuery.isLoading) loadingMsg = "Loading accounts...";
    else if (holdingsQuery.isLoading) loadingMsg = "Loading holdings...";
    else if (securitiesQuery.isLoading) loadingMsg = "Loading securities...";
    else if (pricesQuery.isLoading) loadingMsg = "Loading prices...";
    
    return (
      <div className="p-8 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground min-h-[200px]">
        <RefreshCw className="h-6 w-6 animate-spin text-primary" />
        <span>{loadingMsg}</span>
      </div>
    );
  }

  const isError = portfoliosQuery.isError ||
                  accountsQuery.isError ||
                  holdingsQuery.isError ||
                  securitiesQuery.isError ||
                  pricesQuery.isError ||
                  assetCategoriesQuery.isError;

  const handleRetry = () => {
    portfoliosQuery.refetch();
    accountsQuery.refetch();
    holdingsQuery.refetch();
    securitiesQuery.refetch();
    pricesQuery.refetch();
    assetCategoriesQuery.refetch();
  };

  if (isError) {
    return (
      <QueryErrorState
        title="Failed to Load Portfolio Allocation Data"
        onRetry={handleRetry}
      />
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header with Navigation Tabs */}
      <div className="flex items-center justify-between flex-wrap gap-4 border-b border-border/40 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2.5">
            <Sliders className="h-6 w-6 text-primary" />
            Portfolio Allocation & Balancing Tool
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Set target asset allocations, calculate rebalancing trades, or simulate how adding new ETFs changes portfolio composition
          </p>
        </div>

        {/* Top Tabs Navigation */}
        <Tabs value={activeTab} onValueChange={(val) => setActiveTab(val as 'rebalance' | 'model' | 'matrix')} className="w-full lg:w-auto">
          <TabsList className="inline-flex w-full lg:w-auto overflow-x-auto max-w-full">
            <TabsTrigger value="rebalance" className="flex items-center gap-2 text-xs whitespace-nowrap flex-none">
              <Scale className="h-3.5 w-3.5" />
              Target &amp; Rebalance
            </TabsTrigger>
            <TabsTrigger value="model" className="flex items-center gap-2 text-xs whitespace-nowrap flex-none">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Model New Investments
            </TabsTrigger>
            <TabsTrigger value="matrix" className="flex items-center gap-2 text-xs whitespace-nowrap flex-none">
              <Table2 className="h-3.5 w-3.5 text-primary" />
              Allocation Matrix
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: TARGET ALLOCATION & REBALANCING (Existing Tool) */}
      {/* ==================================================================== */}
      {activeTab === 'rebalance' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          
          {/* Left Column: Accounts & Sliders */}
          <div className="xl:col-span-1 space-y-6">
            
            {/* Portfolios & Accounts Selector */}
            <Card className="glass-card">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Accounts to Include</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {portfolios.map(port => {
                  const portAccs = investmentAccounts.filter(a => a.portfolioId === port.id);
                  if (portAccs.length === 0) return null;
                  const allSelected = portAccs.every(a => selectedAccountIds.has(a.id));
                  const someSelected = portAccs.some(a => selectedAccountIds.has(a.id)) && !allSelected;

                  return (
                    <div key={port.id} className="space-y-1.5 border-b border-border/40 pb-3 last:border-0 last:pb-0">
                      <div className="flex items-center gap-2 font-semibold text-sm">
                        <Checkbox 
                          checked={allSelected} 
                          onCheckedChange={() => togglePortfolio(port.id)}
                          className={someSelected ? "opacity-50" : ""}
                        />
                        <span>{port.name}</span>
                      </div>
                      <div className="pl-6 space-y-1">
                        {portAccs.map(acc => (
                          <div key={acc.id} className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Checkbox 
                              checked={selectedAccountIds.has(acc.id)} 
                              onCheckedChange={(checked) => {
                                setSelectedAccountIds(prev => {
                                  const next = new Set(prev);
                                  if (checked) next.add(acc.id);
                                  else next.delete(acc.id);
                                  return next;
                                });
                              }}
                            />
                            <span>{acc.name} ({acc.currency})</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}

                <div className="pt-2 flex justify-between items-center text-xs text-muted-foreground border-t border-border/50">
                  <span>Total Selected Value:</span>
                  <span className="font-bold text-foreground num">{formatCurrency(totalValue, homeCurrency as any)}</span>
                </div>
              </CardContent>
            </Card>

            {/* Target Allocation Settings */}
            <Card className="glass-card">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Target Asset Allocation</CardTitle>
                <CardDescription>Adjust the sliders to build your target portfolio</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                
                {/* Presets */}
                <div className="flex flex-wrap gap-1.5 pb-2 border-b border-border/40">
                  <Button variant="outline" size="sm" className="text-[10px] h-7 px-2" onClick={() => applyPreset('allEquity')}>100% Equity</Button>
                  <Button variant="outline" size="sm" className="text-[10px] h-7 px-2" onClick={() => applyPreset('growth')}>Growth (80/20)</Button>
                  <Button variant="outline" size="sm" className="text-[10px] h-7 px-2" onClick={() => applyPreset('balanced')}>Balanced (60/40)</Button>
                  <Button variant="outline" size="sm" className="text-[10px] h-7 px-2" onClick={() => applyPreset('conservative')}>Conserv (40/60)</Button>
                  <Button variant="outline" size="sm" className="text-[10px] h-7 px-2" onClick={() => applyPreset('equal')}>Equal Weight</Button>
                </div>

                {/* Sliders list */}
                <div className="space-y-4">
                  {assetCategories.map(cat => {
                    const targetPct = targets[cat.id] || 0;
                    const currentVal = currentAllocations[cat.id] || 0;
                    const currentPct = totalValue > 0 ? (currentVal / totalValue) * 100 : 0;

                    return (
                      <div key={cat.id} className="space-y-1.5">
                        <div className="flex justify-between items-center text-xs">
                          <span className="font-medium flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: cat.color }} />
                            {cat.name}
                          </span>
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-muted-foreground mr-1">Current: {currentPct.toFixed(0)}%</span>
                            <Input 
                              type="number" 
                              min="0" 
                              max="100" 
                              value={targetPct || ''}
                              onChange={(e) => {
                                const val = Math.min(100, Math.max(0, parseInt(e.target.value) || 0));
                                setTargets(prev => ({ ...prev, [cat.id]: val }));
                              }}
                              className="w-12 h-6 text-center text-xs p-0 px-1 font-semibold num"
                            />
                            <span className="font-bold text-muted-foreground text-[10px]">%</span>
                          </div>
                        </div>
                        <Slider 
                          value={[targetPct]} 
                          onValueChange={(val) => {
                            setTargets(prev => ({ ...prev, [cat.id]: val[0] || 0 }));
                          }}
                          min={0}
                          max={100}
                          step={1}
                        />
                      </div>
                    );
                  })}
                </div>

                {/* Validation Status */}
                <div className={cn(
                  "p-3 rounded-lg border flex items-center justify-between text-xs font-semibold mt-2",
                  isTargetValid 
                    ? "bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/40 text-emerald-700 dark:text-emerald-400"
                    : "bg-rose-50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/40 text-rose-700 dark:text-rose-400"
                )}>
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4" />
                    Target Allocation Sum:
                  </span>
                  <span className="num">{totalTargetPct}%</span>
                </div>
              </CardContent>
            </Card>

            {/* New Capital to Invest */}
            <Card className="glass-card">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Cash to Invest</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">Add new cash deposits/contributions to invest during rebalancing</Label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-xs font-bold">{homeCurrency}</span>
                    <Input 
                      type="number"
                      min="0"
                      placeholder="0.00"
                      value={newCashInvested}
                      onChange={(e) => setNewCashInvested(e.target.value)}
                      className="pl-12 num font-semibold"
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

          </div>

          {/* Right Column: Charts & Trades */}
          <div className="xl:col-span-2 space-y-6">
            
            {/* Comparison Chart */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Allocation Comparison</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={rebalanceChartData} margin={{ left: -20, right: 0, top: 10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 9 }} tickFormatter={(v) => `${v}%`} />
                      <Tooltip formatter={(value) => [`${value}%`]} contentStyle={{ fontSize: 11, borderRadius: 6 }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Current" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Target" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Projected" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            {/* Allocation Details Table */}
            <Card>
              <CardContent className="p-0">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="bg-muted/40 border-b text-xs font-bold text-muted-foreground uppercase">
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3 text-right">Current ($)</th>
                      <th className="px-4 py-3 text-center">Current</th>
                      <th className="px-4 py-3 text-center">Target</th>
                      <th className="px-4 py-3 text-right">Gap ($)</th>
                      <th className="px-4 py-3 text-center">Projected</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assetCategories.map(cat => {
                      const currentVal = currentAllocations[cat.id] || 0;
                      const currentPct = totalValue > 0 ? (currentVal / totalValue) * 100 : 0;
                      
                      const targetPct = targets[cat.id] || 0;
                      const targetVal = (targetPct / 100) * adjustedTotalValue;

                      const gapVal = targetVal - currentVal;

                      const projVal = projectedAllocations[cat.id] || 0;
                      const projPct = adjustedTotalValue > 0 ? (projVal / adjustedTotalValue) * 100 : 0;

                      return (
                        <tr key={cat.id} className="border-b hover:bg-muted/10">
                          <td className="px-4 py-3 font-semibold flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: cat.color }} />
                            {cat.name}
                          </td>
                          <td className="px-4 py-3 text-right num font-medium">{formatCurrency(currentVal, homeCurrency as any)}</td>
                          <td className="px-4 py-3 text-center num text-muted-foreground">{currentPct.toFixed(1)}%</td>
                          <td className="px-4 py-3 text-center num font-semibold text-emerald-600 dark:text-emerald-400">{targetPct}%</td>
                          <td className={cn(
                            "px-4 py-3 text-right num font-bold",
                            gapVal > 5 ? "text-emerald-600 dark:text-emerald-400" : gapVal < -5 ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground"
                          )}>
                            {gapVal > 0 ? '+' : ''}{formatCurrency(gapVal, homeCurrency as any)}
                          </td>
                          <td className="px-4 py-3 text-center num font-semibold text-violet-600 dark:text-violet-400">{projPct.toFixed(1)}%</td>
                          <td className="px-4 py-3 text-right">
                            {Math.abs(gapVal) > 5 ? (
                              <Button 
                                size="sm" 
                                variant="ghost"
                                disabled={!isTargetValid}
                                onClick={() => autoAllocateCategory(cat.id, gapVal)}
                                className="text-[10px] h-6 border border-border px-2 hover:bg-primary/5"
                              >
                                Auto
                              </Button>
                            ) : (
                              <span className="text-[10px] text-muted-foreground font-mono">Balanced</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            {/* Rebalancing Trades & Recommendations */}
            <Card className="glass-card">
              <CardHeader className="pb-3 border-b flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base">Recommended Trades</CardTitle>
                  <p className="text-xs text-muted-foreground">Buys/Sells required to reach target allocations</p>
                </div>
                
                {/* Add Symbol Input */}
                <div className="flex items-center gap-1">
                  <Input 
                    placeholder="Add ticker (e.g. VGRO.TO)" 
                    value={newSymbol}
                    onChange={(e) => setNewSymbol(e.target.value)}
                    className="w-48 h-8 text-xs font-semibold"
                    disabled={fetchingSymbol}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddTicker()}
                  />
                  <Button size="sm" className="h-8" onClick={handleAddTicker} disabled={fetchingSymbol}>
                    {fetchingSymbol ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                
                {/* Category-by-Category Trades */}
                {assetCategories.map(cat => {
                  const targetPct = targets[cat.id] || 0;
                  const targetVal = (targetPct / 100) * adjustedTotalValue;
                  const currentVal = currentAllocations[cat.id] || 0;
                  const gapVal = targetVal - currentVal;
                  
                  if (Math.abs(gapVal) < 10) return null;

                  const candidates = candidatesForCategory[cat.id] || [];

                  return (
                    <div key={cat.id} className="p-4 border-b border-border/50 last:border-0">
                      <div className="flex justify-between items-center mb-3">
                        <div className="flex items-center gap-2">
                          <span className="w-3 h-3 rounded-full" style={{ backgroundColor: cat.color }} />
                          <h4 className="font-bold text-sm text-foreground">{cat.name}</h4>
                          <Badge variant={gapVal > 0 ? "secondary" : "destructive"} className="text-[9px] uppercase tracking-wider font-bold">
                            {gapVal > 0 ? "Underweight" : "Overweight"}
                          </Badge>
                        </div>
                        <span className={cn("text-sm font-extrabold num", gapVal > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                          {gapVal > 0 ? 'Buy' : 'Sell'} ~{formatCurrency(Math.abs(gapVal), homeCurrency as any)}
                        </span>
                      </div>

                      {candidates.length === 0 ? (
                        <p className="text-xs text-muted-foreground py-2 italic">No candidate securities found. Add a ticker above to rebalance this category.</p>
                      ) : (
                        <div className="space-y-3">
                          {candidates.map(cand => {
                            const sec = cand.security;
                            const adj = adjustments[sec.id] || {
                              shares: 0,
                              bidPrice: priceMap.get(sec.symbol)?.price || 1.0,
                              action: gapVal > 0 ? 'Buy' : 'Sell',
                              included: false
                            };
                            
                            const priceEntry = priceMap.get(sec.symbol);
                            const curPrice = priceEntry?.price || 1.0;
                            const secCcy = sec.currency || 'CAD';
                            const rate = usdCadRate || 1;

                            const adjShares = adj.shares;
                            const adjValue = adjShares * adj.bidPrice;
                            let adjValueInHome = adjValue;
                            if (secCcy !== homeCurrency) {
                              adjValueInHome = homeCurrency === 'CAD' ? adjValue * rate : adjValue / rate;
                            }

                            return (
                              <div key={sec.id} className="bg-muted/20 border border-border/40 p-3 rounded-lg flex items-center justify-between gap-4 flex-wrap sm:flex-nowrap">
                                
                                {/* Left: Security Info */}
                                <div className="min-w-[140px] space-y-1 flex-1">
                                  <div className="flex items-center gap-2">
                                    <Checkbox 
                                      checked={adj.included} 
                                      onCheckedChange={(checked) => toggleAdjustmentIncluded(sec.id, !!checked)}
                                    />
                                    <span className="font-extrabold text-sm">{sec.symbol}</span>
                                    <span className="text-[10px] text-muted-foreground font-mono uppercase bg-muted px-1.5 py-0.5 rounded">{sec.currency}</span>
                                    <Button 
                                      variant="ghost" 
                                      size="icon" 
                                      className="h-5 w-5 text-muted-foreground hover:text-foreground"
                                      onClick={() => openEditAllocations(sec)}
                                      title="Edit allocations for this security"
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </Button>
                                  </div>
                                  <p className="text-[10px] text-muted-foreground truncate max-w-[200px]">{sec.name}</p>
                                  {cand.currentShares > 0 && (
                                    <p className="text-[9px] text-muted-foreground">
                                      Current: {cand.currentShares} shares across {cand.holdingAccountNames.join(', ')}
                                    </p>
                                  )}
                                </div>

                                {/* Middle: Bid Price Adjustment */}
                                <div className="flex flex-col gap-1 w-24">
                                  <Label className="text-[10px] text-muted-foreground font-medium">Bid Price ({sec.currency})</Label>
                                  <Input 
                                    type="number"
                                    step="0.01"
                                    value={adj.bidPrice}
                                    onChange={(e) => handleBidPriceChange(sec.id, e.target.value)}
                                    className="h-7 text-xs px-2 num font-semibold"
                                  />
                                  <span className="text-[9px] text-muted-foreground/60 text-right num">Live: {formatCurrency(curPrice, secCcy as any)}</span>
                                </div>

                                {/* Right: Adjust Buy/Sell Shares or Value */}
                                <div className="flex items-center gap-3 flex-wrap sm:flex-nowrap">
                                  
                                  {/* Action toggle (Buy/Sell) */}
                                  <Button 
                                    variant={adj.action === 'Buy' ? 'outline' : 'secondary'}
                                    size="sm"
                                    className={cn(
                                      "h-7 text-[10px] uppercase font-bold tracking-wider px-2.5",
                                      adj.action === 'Buy' ? "border-emerald-500/30 text-emerald-700 bg-emerald-500/5 hover:bg-emerald-500/10 dark:text-emerald-400" : "border-rose-500/30 text-rose-700 bg-rose-500/5 hover:bg-rose-500/10 dark:text-rose-400"
                                    )}
                                    onClick={() => toggleAdjustmentAction(sec.id)}
                                  >
                                    {adj.action}
                                  </Button>

                                  <div className="flex flex-col gap-1 w-20">
                                    <Label className="text-[10px] text-muted-foreground font-medium">Shares</Label>
                                    <Input 
                                      type="number"
                                      min="0"
                                      step="1"
                                      value={adjShares || ''}
                                      onChange={(e) => handleAdjustmentChange(sec.id, 'shares', e.target.value)}
                                      className="h-7 text-xs px-2 num font-semibold"
                                    />
                                  </div>

                                  <div className="flex flex-col gap-1 w-24">
                                    <Label className="text-[10px] text-muted-foreground font-medium">Amount ({sec.currency})</Label>
                                    <Input 
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={adjValue ? Number(adjValue.toFixed(2)) : ''}
                                      onChange={(e) => handleAdjustmentChange(sec.id, 'amount', e.target.value)}
                                      className="h-7 text-xs px-2 num font-semibold"
                                    />
                                  </div>

                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* All categories balanced state */}
                {assetCategories.every(c => {
                  const targetPct = targets[c.id] || 0;
                  const targetVal = (targetPct / 100) * adjustedTotalValue;
                  const currentVal = currentAllocations[c.id] || 0;
                  return Math.abs(targetVal - currentVal) < 10;
                }) && (
                  <div className="p-12 text-center text-muted-foreground text-sm space-y-2">
                    <Check className="h-8 w-8 text-emerald-500 mx-auto" />
                    <p className="font-semibold text-foreground">Your portfolio is perfectly balanced!</p>
                    <p className="text-xs">Adjust your sliders, add new funds, or switch to the Investment Modeling tab to simulate new additions.</p>
                  </div>
                )}

              </CardContent>
            </Card>

          </div>

        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: MODEL NEW INVESTMENTS & ETF IMPACT (New Tab) */}
      {/* ==================================================================== */}
      {activeTab === 'model' && (
        <div className="space-y-6">
          
          {/* Top Info Banner & Key Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            
            <Card className="glass-card">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Current Portfolio</p>
                  <p className="text-xl font-bold text-foreground num mt-1">{formatCurrency(totalValue, homeCurrency as any)}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">{selectedAccounts.length} selected accounts</p>
                </div>
                <div className="p-2.5 bg-blue-500/10 rounded-xl text-blue-600 dark:text-blue-400">
                  <Wallet className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="glass-card">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Modeled Inflow</p>
                  <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400 num mt-1">
                    +{formatCurrency(totalModeledInflowHome, homeCurrency as any)}
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {modeledInvestments.filter(m => m.included).length} active modeled ETF(s)
                  </p>
                </div>
                <div className="p-2.5 bg-emerald-500/10 rounded-xl text-emerald-600 dark:text-emerald-400">
                  <TrendingUp className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="glass-card">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">New Modeled Total</p>
                  <p className="text-xl font-bold text-violet-600 dark:text-violet-400 num mt-1">
                    {formatCurrency(modeledTotalValue, homeCurrency as any)}
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {modelFundingSource === 'new_cash' ? 'Fresh capital added' : 'Funded from existing cash'}
                  </p>
                </div>
                <div className="p-2.5 bg-violet-500/10 rounded-xl text-violet-600 dark:text-violet-400">
                  <PieChart className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="glass-card">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Funding Mode</p>
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <button
                      onClick={() => setModelFundingSource('new_cash')}
                      className={cn(
                        "text-[10px] font-bold px-2 py-1 rounded transition-all",
                        modelFundingSource === 'new_cash'
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      )}
                    >
                      New Cash
                    </button>
                    <button
                      onClick={() => setModelFundingSource('existing_cash')}
                      className={cn(
                        "text-[10px] font-bold px-2 py-1 rounded transition-all",
                        modelFundingSource === 'existing_cash'
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      )}
                    >
                      From Cash Bal
                    </button>
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-1">
                    Available cash: {formatCurrency(cashTotal, homeCurrency as any)}
                  </p>
                </div>
                <div className="p-2.5 bg-primary/10 rounded-xl text-primary">
                  <DollarSign className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            
            {/* Left Column (5 cols): Add & Configure Modeled Investments */}
            <div className="lg:col-span-5 space-y-6">
              
              <Card className="glass-card">
                <CardHeader className="pb-3 border-b">
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-base flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-primary" />
                        Modeled Investments
                      </CardTitle>
                      <CardDescription className="text-xs mt-0.5">
                        Add ETFs or securities to simulate purchasing
                      </CardDescription>
                    </div>

                    {modeledInvestments.length > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setModeledInvestments([])}
                        className="text-xs text-muted-foreground hover:text-destructive h-7 px-2"
                      >
                        Clear All
                      </Button>
                    )}
                  </div>

                  {/* Add ETF Search / Selector */}
                  <div className="pt-3 flex items-center gap-2">
                    <div className="relative flex-1">
                      <Input
                        placeholder="Enter ticker (e.g. CAGE.TO, FEQT.TO, XEQT.TO, VGRO.TO)"
                        value={modelNewSymbol}
                        onChange={(e) => setModelNewSymbol(e.target.value)}
                        className="h-9 text-xs font-semibold uppercase"
                        disabled={modelFetchingSymbol}
                        onKeyDown={(e) => e.key === 'Enter' && handleAddModeledInvestment(modelNewSymbol)}
                      />
                    </div>
                    <Button
                      size="sm"
                      onClick={() => handleAddModeledInvestment(modelNewSymbol)}
                      disabled={modelFetchingSymbol || !modelNewSymbol.trim()}
                      className="h-9 px-3 text-xs gap-1.5"
                    >
                      {modelFetchingSymbol ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" />
                          Add ETF
                        </>
                      )}
                    </Button>
                  </div>

                  {/* Quick Select from Popular ETFs or Database */}
                  <div className="pt-1.5 flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-semibold text-muted-foreground">Quick add:</span>
                    {['CAGE.TO', 'FEQT.TO', 'XEQT.TO', 'VEQT.TO', 'ZEQT.TO', 'VGRO.TO'].map(sym => (
                      <button
                        key={sym}
                        onClick={() => handleAddModeledInvestment(sym)}
                        className="text-[10px] font-mono px-2 py-0.5 rounded bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors border border-border/40"
                      >
                        +{sym}
                      </button>
                    ))}
                  </div>
                </CardHeader>

                <CardContent className="p-4 space-y-4 max-h-[620px] overflow-y-auto pr-2">
                  {modeledInvestments.length === 0 ? (
                    <div className="py-12 text-center text-muted-foreground space-y-3">
                      <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto text-primary">
                        <Sparkles className="h-6 w-6" />
                      </div>
                      <div className="space-y-1">
                        <p className="font-semibold text-sm text-foreground">No modeled investments added yet</p>
                        <p className="text-xs max-w-xs mx-auto text-muted-foreground">
                          Type an ETF symbol above (like <strong className="text-foreground">XEQT.TO</strong> or <strong className="text-foreground">VTI</strong>) to retrieve its asset allocation and model its portfolio impact.
                        </p>
                      </div>
                    </div>
                  ) : (
                    modeledInvestments.map(m => {
                      const sec = securityMap.get(m.securityId);
                      const secCcy = m.currency || sec?.currency || 'CAD';
                      const rate = usdCadRate || 1;
                      
                      let homeEquivalent = m.amount;
                      if (secCcy !== homeCurrency) {
                        homeEquivalent = homeCurrency === 'CAD' ? m.amount * rate : m.amount / rate;
                      }

                      // Parse allocations
                      let secAllocs: Array<{ categoryId: string; weight: number }> = [];
                      if (sec?.assetAllocations) {
                        try {
                          secAllocs = JSON.parse(sec.assetAllocations);
                        } catch {}
                      }

                      const isRefreshing = refreshingSecId === m.securityId;

                      return (
                        <div
                          key={m.id}
                          className={cn(
                            "border rounded-xl p-3.5 space-y-3 transition-all",
                            m.included
                              ? "bg-card/70 border-border/60 shadow-sm"
                              : "bg-muted/30 border-dashed border-border/40 opacity-60"
                          )}
                        >
                          {/* Top Row: Symbol, Name, Actions */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <Checkbox
                                checked={m.included}
                                onCheckedChange={(c) => toggleModelInvestmentIncluded(m.id, !!c)}
                                id={`inc-${m.id}`}
                              />
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <label htmlFor={`inc-${m.id}`} className="font-extrabold text-sm cursor-pointer hover:underline">
                                    {m.symbol}
                                  </label>
                                  <Badge variant="outline" className="text-[9px] font-mono uppercase px-1.5 py-0">
                                    {secCcy}
                                  </Badge>
                                </div>
                                <p className="text-[11px] text-muted-foreground truncate max-w-[180px]">
                                  {m.name || sec?.name || m.symbol}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1">
                              {/* Edit Allocation Button */}
                              {sec && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                  onClick={() => openEditAllocations(sec)}
                                  title="Edit ETF category allocation weights"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                              )}

                              {/* Refresh Yahoo Data Button */}
                              {sec && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                  onClick={() => handleRefreshYahooAllocation(sec.id, m.symbol)}
                                  disabled={isRefreshing}
                                  title="Refresh ETF asset allocation from Yahoo"
                                >
                                  <RefreshCw className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin text-primary")} />
                                </Button>
                              )}

                              {/* Delete Button */}
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                onClick={() => removeModelInvestment(m.id)}
                                title="Remove from model"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>

                          {/* Allocation Breakdown Mini Pills */}
                          <div className="space-y-1.5 bg-muted/30 p-2 rounded-lg border border-border/30">
                            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                              <span className="font-semibold uppercase tracking-wider">Asset Allocation Breakdown:</span>
                              {sec && (
                                <button
                                  onClick={() => openEditAllocations(sec)}
                                  className="text-[10px] text-primary hover:underline font-semibold"
                                >
                                  Edit weights
                                </button>
                              )}
                            </div>
                            
                            {secAllocs.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {secAllocs.map((a, idx) => {
                                  const cat = assetCategories.find(c => c.id === a.categoryId);
                                  const pct = Math.round(a.weight * 100);
                                  if (pct <= 0) return null;

                                  return (
                                    <span
                                      key={idx}
                                      className="inline-flex items-center gap-1 text-[10px] font-medium bg-background px-2 py-0.5 rounded border border-border/40 shadow-2xs"
                                    >
                                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: cat?.color || '#94a3b8' }} />
                                      <span>{cat?.name || 'Other'}:</span>
                                      <strong className="num text-foreground">{pct}%</strong>
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="text-[10px] text-muted-foreground italic flex items-center justify-between">
                                <span>No category weights assigned</span>
                                {sec && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-5 text-[9px] px-1.5"
                                    onClick={() => openEditAllocations(sec)}
                                  >
                                    Assign Allocation
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Purchase Amount & Shares Inputs */}
                          <div className="grid grid-cols-3 gap-2 items-end pt-1">
                            <div className="space-y-1">
                              <Label className="text-[10px] text-muted-foreground font-medium">
                                Unit Price ({secCcy})
                              </Label>
                              <Input
                                type="number"
                                step="0.01"
                                value={m.price}
                                onChange={(e) => handleModelInvestmentChange(m.id, 'price', e.target.value)}
                                className="h-7 text-xs px-2 num font-semibold"
                              />
                            </div>

                            <div className="space-y-1">
                              <Label className="text-[10px] text-muted-foreground font-medium">Shares</Label>
                              <Input
                                type="number"
                                min="0"
                                step="1"
                                value={m.shares || ''}
                                onChange={(e) => handleModelInvestmentChange(m.id, 'shares', e.target.value)}
                                className="h-7 text-xs px-2 num font-semibold"
                              />
                            </div>

                            <div className="space-y-1">
                              <Label className="text-[10px] text-muted-foreground font-medium">
                                Total ({secCcy})
                              </Label>
                              <Input
                                type="number"
                                min="0"
                                step="100"
                                value={m.amount || ''}
                                onChange={(e) => handleModelInvestmentChange(m.id, 'amount', e.target.value)}
                                className="h-7 text-xs px-2 num font-semibold"
                              />
                            </div>
                          </div>

                          {/* Converted Equivalent Indicator */}
                          {secCcy !== homeCurrency && (
                            <div className="text-[10px] text-muted-foreground text-right num">
                              ≈ {formatCurrency(homeEquivalent, homeCurrency as any)}
                            </div>
                          )}

                        </div>
                      );
                    })
                  )}

                  {/* Bridge Action Button */}
                  {modeledInvestments.length > 0 && (
                    <div className="pt-2">
                      <Button
                        onClick={handleApplyModeledToRebalancing}
                        variant="default"
                        className="w-full text-xs font-semibold gap-1.5 h-9"
                      >
                        <Scale className="h-3.5 w-3.5" />
                        Apply Modeled Buys to Rebalancing Plan
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}

                </CardContent>
              </Card>

            </div>

            {/* Right Column (7 cols): Portfolio Impact Visualization & Table */}
            <div className="lg:col-span-7 space-y-6">
              
              {/* Visual Comparison Chart */}
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-base">Portfolio Composition Shift</CardTitle>
                      <CardDescription className="text-xs">
                        Current vs. New Modeled Asset Allocation
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="h-[240px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={modeledChartData} margin={{ left: -20, right: 0, top: 10, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 9 }} tickFormatter={(v) => `${v}%`} />
                        <Tooltip formatter={(value) => [`${value}%`]} contentStyle={{ fontSize: 11, borderRadius: 6 }} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="Current" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="Modeled New" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                        {isTargetValid && <Bar dataKey="Target" fill="#10b981" radius={[4, 4, 0, 0]} />}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              {/* Asset Allocation Impact Table */}
              <Card>
                <CardHeader className="pb-3 border-b">
                  <CardTitle className="text-base">Asset Allocation Impact Details</CardTitle>
                  <CardDescription className="text-xs">
                    See exactly how dollar amounts and category weights shift with your modeled investments
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-0 overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="bg-muted/40 border-b text-[11px] font-bold text-muted-foreground uppercase">
                        <th className="px-3.5 py-3">Category</th>
                        <th className="px-3.5 py-3 text-right">Current ($)</th>
                        <th className="px-3.5 py-3 text-center">Current %</th>
                        <th className="px-3.5 py-3 text-right">Added Inflow ($)</th>
                        <th className="px-3.5 py-3 text-right">New Value ($)</th>
                        <th className="px-3.5 py-3 text-center">New %</th>
                        <th className="px-3.5 py-3 text-right">Net Shift (Δ)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {modeledAssetShifts.map(shift => {
                        const isPositive = shift.deltaPct > 0.05;
                        const isNegative = shift.deltaPct < -0.05;

                        return (
                          <tr key={shift.category.id} className="border-b hover:bg-muted/10">
                            <td className="px-3.5 py-3 font-semibold">
                              <div className="flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: shift.category.color }} />
                                <span>{shift.category.name}</span>
                              </div>
                            </td>

                            <td className="px-3.5 py-3 text-right num font-medium">
                              {formatCurrency(shift.currentVal, homeCurrency as any)}
                            </td>

                            <td className="px-3.5 py-3 text-center num text-muted-foreground">
                              {shift.currentPct.toFixed(1)}%
                            </td>

                            <td className="px-3.5 py-3 text-right num font-medium text-emerald-600 dark:text-emerald-400">
                              {shift.inflowVal > 0 ? `+${formatCurrency(shift.inflowVal, homeCurrency as any)}` : '—'}
                            </td>

                            <td className="px-3.5 py-3 text-right num font-bold text-foreground">
                              {formatCurrency(shift.modeledVal, homeCurrency as any)}
                            </td>

                            <td className="px-3.5 py-3 text-center num font-bold text-violet-600 dark:text-violet-400">
                              {shift.modeledPct.toFixed(1)}%
                            </td>

                            <td className="px-3.5 py-3 text-right">
                              <div className="flex items-center justify-end gap-1">
                                {isPositive ? (
                                  <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 border-emerald-500/30 text-[10px] num font-bold px-1.5 py-0.5">
                                    <ArrowUpRight className="h-3 w-3 mr-0.5" />
                                    +{shift.deltaPct.toFixed(1)}%
                                  </Badge>
                                ) : isNegative ? (
                                  <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 border-rose-500/30 text-[10px] num font-bold px-1.5 py-0.5">
                                    <ArrowDownRight className="h-3 w-3 mr-0.5" />
                                    {shift.deltaPct.toFixed(1)}%
                                  </Badge>
                                ) : (
                                  <Badge variant="outline" className="text-[10px] text-muted-foreground num font-normal px-1.5 py-0.5">
                                    <Equal className="h-3 w-3 mr-0.5" />
                                    0.0%
                                  </Badge>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </CardContent>
              </Card>

            </div>

          </div>

        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: ASSET ALLOCATION MATRIX & TRADE MODELING                      */}
      {/* ==================================================================== */}
      <div hidden={activeTab !== 'matrix'}>
        <AllocationMatrixTab
          portfolios={portfolios}
          accounts={accounts}
          holdings={holdings}
          securities={securities}
          prices={prices}
          assetCategories={assetCategories}
          homeCurrency={homeCurrency}
          usdCadRate={usdCadRate}
          targets={targets}
          isTargetValid={isTargetValid}
          isVisible={activeTab === 'matrix'}
        />
      </div>

      {/* ==================================================================== */}
      {/* EDIT ALLOCATIONS DIALOG (Shared between both tabs) */}
      {/* ==================================================================== */}
      <Dialog open={!!editSecAlloc} onOpenChange={(o) => !o && setEditSecAlloc(null)}>
        {editSecAlloc && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Pencil className="h-4 w-4 text-primary" />
                Refine Asset Allocations
              </DialogTitle>
              <DialogDescription>
                Edit the category weights for <strong className="text-foreground">{editSecAlloc.symbol}</strong> ({editSecAlloc.name}). Allocations must sum to exactly 100%.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2 max-h-[360px] overflow-y-auto pr-1">
              {assetCategories.map(cat => {
                const val = tempAllocations[cat.id] || '0';
                return (
                  <div key={cat.id} className="flex items-center justify-between gap-4">
                    <span className="text-xs font-semibold flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: cat.color }} />
                      {cat.name}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Input 
                        type="number" 
                        min="0" 
                        max="100" 
                        value={val}
                        onChange={(e) => {
                          const v = Math.min(100, Math.max(0, parseInt(e.target.value) || 0));
                          setTempAllocations(prev => ({ ...prev, [cat.id]: String(v) }));
                        }}
                        className="w-16 h-8 text-center text-xs num"
                      />
                      <span className="text-xs text-muted-foreground font-bold">%</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className={cn(
              "p-2.5 rounded-lg border text-xs font-bold flex justify-between items-center",
              Object.values(tempAllocations).reduce((sum, v) => sum + (parseInt(v) || 0), 0) === 100
                ? "bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/40 text-emerald-700 dark:text-emerald-400"
                : "bg-rose-50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/40 text-rose-700 dark:text-rose-400"
            )}>
              <span>Sum Total:</span>
              <span className="num">{Object.values(tempAllocations).reduce((sum, v) => sum + (parseInt(v) || 0), 0)}%</span>
            </div>

            <DialogFooter className="flex flex-col sm:flex-row sm:justify-between items-stretch sm:items-center gap-2 border-t pt-3 mt-1">
              <Button variant="outline" size="sm" onClick={() => setEditSecAlloc(null)} className="w-full sm:w-auto">Cancel</Button>
              <Button size="sm" onClick={saveEditedAllocations} className="w-full sm:w-auto">Save Changes</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
