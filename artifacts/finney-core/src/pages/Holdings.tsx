import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useAppSettings, useAssetCategories } from '../hooks/useFinanceData';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import QueryErrorState from '@/components/QueryErrorState';
import { useAuth } from '../contexts/AuthContext';
import { useRefreshTimer } from '../hooks/useRefreshTimer';
import { usePortfolioBlur } from '../hooks/usePortfolioBlur';
import { usePrivacy } from '@/contexts/PrivacyContext';
import { MetricCardSkeleton, TableSkeleton } from '@/components/skeletons/FintechSkeletons';
import { useQueryClient } from '@tanstack/react-query';
import { db } from '@/lib/db';
import { formatCurrency, formatPercent, formatNumber } from '@/lib/csvUtils';
import { refreshAllPrices, fetchHistoricalPrices } from '@/lib/marketData';
import { RefreshCw, TrendingUp, TrendingDown, Link2, Info, Globe, ChevronUp, ChevronDown, ChevronRight, ArrowUpDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { ExternalLink, Newspaper, LineChart, Edit, Eye, EyeOff, Hash, History, Coins, DollarSign, AlertTriangle, Calculator } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Link } from 'wouter';
import { format, formatDistanceToNow } from 'date-fns';
import { EditSecurityDialog } from '@/components/EditSecurityDialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts';
import { useToast } from '@/hooks/use-toast';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useShowFullNumbers } from '@/hooks/useShowFullNumbers';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu';

type PeriodKey = '1mo' | '3mo' | '6mo' | 'ytd' | '1y' | '3y' | '5y';
type HistMap = Record<string, number | null>;
type AssetGroup = 'sector' | 'country' | 'type';

const ALL_PERIODS: PeriodKey[] = ['1mo', '3mo', '6mo', 'ytd', '1y', '3y', '5y'];

function mapExchangeToGoogle(yahooExch: string | undefined): string {
  if (!yahooExch || yahooExch === 'Unknown' || yahooExch === 'None') return '';
  const exch = yahooExch.toUpperCase();
  if (exch === 'NYSEARCA' || exch === 'ARCA' || exch === 'PCX') return 'NYSEARCA';
  if (exch === 'NASDAQ' || exch === 'NMS' || exch === 'NASDAQGS' || exch === 'NCM' || exch === 'NGM') return 'NASDAQ';
  if (exch === 'NYSE' || exch === 'NYQ') return 'NYSE';
  if (exch === 'TORONTO' || exch === 'TOR' || exch === 'TSX' || exch === 'TSE') return 'TSE';
  if (exch === 'TORONTO VENTURE' || exch === 'VAN' || exch === 'TSXV' || exch === 'CVE') return 'CVE';
  if (exch === 'NEO') return 'NEO';
  if (exch === 'CNSX' || exch === 'CSE') return 'CNSX';
  return exch;
}

function renderFormattedJson(json: any) {
  if (json == null) return null;
  const jsonString = JSON.stringify(json, null, 2);
  
  const formatted = jsonString
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g, (match) => {
      let cls = 'text-amber-600 dark:text-amber-400 font-mono'; // number
      if (/^"/.test(match)) {
        if (/:$/.test(match)) {
          cls = 'text-blue-600 dark:text-blue-400 font-semibold font-mono'; // key
        } else {
          cls = 'text-emerald-600 dark:text-emerald-400 font-mono'; // string
        }
      } else if (/true|false/.test(match)) {
        cls = 'text-purple-600 dark:text-purple-400 font-semibold font-mono'; // boolean
      } else if (/null/.test(match)) {
        cls = 'text-muted-foreground/60 font-mono'; // null
      }
      return `<span class="${cls}">${match}</span>`;
    });
    
  return (
    <pre 
      className="text-[11px] font-mono p-4 bg-muted/60 border rounded-lg max-h-[350px] overflow-auto select-all custom-scrollbar leading-relaxed"
      dangerouslySetInnerHTML={{ __html: formatted }}
    />
  );
}

function renderFmpTable(endpoint: string, data: any) {
  if (data == null) return <p className="p-3 text-xs text-muted-foreground">No data returned</p>;
  
  if (data.error) {
    const is402 = typeof data.error === 'string' && (
      data.error.includes("402") || 
      data.error.toLowerCase().includes("payment required") || 
      data.error.toLowerCase().includes("restricted") ||
      data.error.toLowerCase().includes("subscription")
    );
    return (
      <div className="p-4 space-y-2">
        <div className="text-xs text-destructive font-semibold">
          Error: {data.error}
        </div>
        {is402 && (
          <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-md text-xs text-amber-600 dark:text-amber-400">
            <strong>FMP Subscription Limit:</strong> This endpoint or security is not available on the current Financial Modeling Prep plan. You can switch to the <strong>Yahoo Finance</strong> tab above to view live allocation and ETF data without a paid FMP key.
          </div>
        )}
      </div>
    );
  }
  if (data["Error Message"]) {
    return (
      <div className="p-4 space-y-2">
        <div className="text-xs text-destructive font-semibold">
          Error: {data["Error Message"]}
        </div>
        <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-md text-xs text-amber-600 dark:text-amber-400">
          <strong>FMP Subscription Limit:</strong> This endpoint is restricted on your current Financial Modeling Prep plan. Use the <strong>Yahoo Finance</strong> tab above for free live data.
        </div>
      </div>
    );
  }

  const isArray = Array.isArray(data);
  
  // If array is empty
  if (isArray && data.length === 0) {
    return <p className="p-3 text-xs text-muted-foreground">Empty list returned</p>;
  }

  // Determine view based on endpoint
  if (endpoint === 'sector-weightings') {
    const list = isArray ? data : [];
    return (
      <table className="min-w-full divide-y divide-border text-xs">
        <thead>
          <tr className="bg-muted/40">
            <th className="px-3 py-2 text-left font-semibold text-muted-foreground">Sector</th>
            <th className="px-3 py-2 text-right font-semibold text-muted-foreground">Weight</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {list.map((row: any, i: number) => (
            <tr key={i} className="hover:bg-muted/30">
              <td className="px-3 py-2 font-medium">{row.sector || 'Unknown'}</td>
              <td className="px-3 py-2 text-right font-mono">{row.weightPercentage || '0%'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  if (endpoint === 'country-weightings') {
    const list = isArray ? data : [];
    return (
      <table className="min-w-full divide-y divide-border text-xs">
        <thead>
          <tr className="bg-muted/40">
            <th className="px-3 py-2 text-left font-semibold text-muted-foreground">Country</th>
            <th className="px-3 py-2 text-right font-semibold text-muted-foreground">Weight</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {list.map((row: any, i: number) => (
            <tr key={i} className="hover:bg-muted/30">
              <td className="px-3 py-2 font-medium">{row.country || 'Unknown'}</td>
              <td className="px-3 py-2 text-right font-mono">{row.weightPercentage || '0%'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  if (endpoint === 'holdings') {
    const list = isArray ? data : [];
    return (
      <table className="min-w-full divide-y divide-border text-xs">
        <thead>
          <tr className="bg-muted/40">
            <th className="px-3 py-2 text-left font-semibold text-muted-foreground">Asset</th>
            <th className="px-3 py-2 text-left font-semibold text-muted-foreground">Name</th>
            <th className="px-3 py-2 text-right font-semibold text-muted-foreground">Weight</th>
            <th className="px-3 py-2 text-right font-semibold text-muted-foreground">Shares</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {list.map((row: any, i: number) => (
            <tr key={i} className="hover:bg-muted/30">
              <td className="px-3 py-2 font-mono font-medium">{row.asset || 'N/A'}</td>
              <td className="px-3 py-2 text-muted-foreground truncate max-w-[200px]" title={row.name}>{row.name || 'N/A'}</td>
              <td className="px-3 py-2 text-right font-mono">
                {typeof row.weightPercentage === 'number' 
                  ? `${row.weightPercentage.toFixed(2)}%` 
                  : row.weightPercentage || '0%'}
              </td>
              <td className="px-3 py-2 text-right font-mono">
                {row.sharesNumber ? Number(row.sharesNumber).toLocaleString() : '-'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  // Default key-value renderer for object/profile/info/etc.
  const item = isArray ? data[0] : data;
  if (!item || typeof item !== 'object') {
    return <p className="p-3 text-xs text-muted-foreground">Invalid data format: {typeof item}</p>;
  }

  return (
    <table className="min-w-full divide-y divide-border text-xs">
      <thead>
        <tr className="bg-muted/40">
          <th className="px-3 py-2 text-left font-semibold text-muted-foreground w-1/3">Field</th>
          <th className="px-3 py-2 text-left font-semibold text-muted-foreground w-2/3">Value</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {Object.entries(item).map(([key, val]: [string, any], i: number) => {
          if (val === null || val === undefined) return null;
          if (typeof val === 'object') return null; // Skip arrays or nested objects
          
          const formattedKey = key
            .replace(/([A-Z])/g, ' $1')
            .replace(/^./, (str) => str.toUpperCase());
            
          let displayVal = String(val);
          if (typeof val === 'number') {
            if (key.toLowerCase().includes('mktcap') || key.toLowerCase().includes('marketcap')) {
              displayVal = val.toLocaleString();
            } else if (key.toLowerCase().includes('price') || key.toLowerCase().includes('dividend')) {
              displayVal = `$${val.toFixed(2)}`;
            } else if (key.toLowerCase().includes('volume') || key.toLowerCase().includes('avgvol')) {
              displayVal = val.toLocaleString();
            }
          }

          return (
            <tr key={i} className="hover:bg-muted/30">
              <td className="px-3 py-1.5 font-medium text-muted-foreground">{formattedKey}</td>
              <td className="px-3 py-1.5 font-mono break-all">{displayVal}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default function Holdings() {
  const { timeAgo, updateRefreshTime } = useRefreshTimer();
  const [showFullNumbers, setShowFullNumbers] = useShowFullNumbers();
  const [refreshing, setRefreshing] = useState(false);
  const { toast } = useToast();
  const [portfolioFilter, setPortfolioFilter] = useState<string[]>([]);
  const [accountFilter, setAccountFilter] = useState<string[]>([]);
  const [ownershipFilter, setOwnershipFilter] = useState<string[]>([]);
  const [institutionFilter, setInstitutionFilter] = useState<string>('all');
  const [consolidated, setConsolidated] = useState(false);
  const [collapsedAccounts, setCollapsedAccounts] = useState<Record<string, boolean>>({});
  const { user } = useAuth();
  const { isMasked, toggleMasking } = usePrivacy();
  const isBlurred = isMasked;
  const toggleBlur = toggleMasking;
  
  const [selectedSecurity, setSelectedSecurity] = useState<{ symbol: string, name: string } | null>(null);
  const [editSecurityOpen, setEditSecurityOpen] = useState(false);
  const [panelWidth, setPanelWidth] = useState(600);
  const [googleExchange, setGoogleExchange] = useState('');
  const [symbolNews, setSymbolNews] = useState<any[]>([]);
  const [loadingNews, setLoadingNews] = useState(false);
  const [cacheVersion, setCacheVersion] = useState(0);
  const [refreshingProfile, setRefreshingProfile] = useState(false);
  const [selectedEndpoint, setSelectedEndpoint] = useState<string>('');
  const [rawFmpData, setRawFmpData] = useState<any>(null);
  const [loadingRawData, setLoadingRawData] = useState<boolean>(false);
  const [activeSource, setActiveSource] = useState<'yahoo' | 'fmp'>('yahoo');
  const [rawYahooData, setRawYahooData] = useState<any>(null);
  const [loadingYahooData, setLoadingYahooData] = useState<boolean>(false);
  const [applyingYahooAlloc, setApplyingYahooAlloc] = useState(false);
  const queryClient = useQueryClient();
  const [sortCol, setSortCol] = useState<string>('symbol');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [showMissingSymbolsModal, setShowMissingSymbolsModal] = useState(false);
  const [missingSymbolValues, setMissingSymbolValues] = useState<Record<string, string>>({});

  // Historical prices state
  const [histPrices, setHistPrices] = useState<Record<PeriodKey, HistMap>>(
    () => Object.fromEntries(ALL_PERIODS.map(p => [p, {}])) as Record<PeriodKey, HistMap>
  );
  const [histLoading, setHistLoading] = useState(false);

  function toggleSort(col: string) {
    if (sortCol === col) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
  }

  const portfoliosQuery = usePortfolios();
  const accountsQuery = useAccounts();
  const holdingsQuery = useHoldings();
  const securitiesQuery = useSecurities();
  const pricesQuery = usePrices();
  const appSettingsQuery = useAppSettings();
  const assetCategoriesQuery = useAssetCategories();
  const allTransactionsQuery = useTransactions('all');

  const portfolios = portfoliosQuery.data || [];
  const accounts = accountsQuery.data || [];
  const holdings = holdingsQuery.data || [];
  const securities = securitiesQuery.data || [];
  const prices = pricesQuery.data || [];
  const appSettings = appSettingsQuery.data || {} as any;
  const assetCategories = assetCategoriesQuery.data || [];
  const allTransactions = allTransactionsQuery.data || [];
  const homeCurrency = appSettings.homeCurrency || 'CAD';

  const isLoading = portfoliosQuery.isLoading || accountsQuery.isLoading || holdingsQuery.isLoading || securitiesQuery.isLoading || pricesQuery.isLoading || appSettingsQuery.isLoading || assetCategoriesQuery.isLoading || allTransactionsQuery.isLoading;

  const priceMap = useMemo(() => new Map((prices || []).map(p => [p.symbol, p])), [prices]);
  const securityMap = useMemo(() => new Map((securities || []).map(s => [s.id, s])), [securities]);
  const accountMap = useMemo(() => new Map((accounts || []).map(a => [a.id, a])), [accounts]);
  const portfolioMap = useMemo(() => new Map((portfolios || []).map(p => [p.id, p])), [portfolios]);

  const investmentAccounts = useMemo(() => {
    return (accounts || []).filter(a => {
      const isBanking = ["Checking", "Savings", "Credit Card", "Cash", "Line of Credit", "Expenses"].includes(a.type);
      return !isBanking;
    });
  }, [accounts]);

  // Accounts matching portfolio, ownership, and institution filters (used for account dropdown options)
  const availableAccounts = useMemo(() => {
    return investmentAccounts.filter(a => {
      if (portfolioFilter.length > 0 && !portfolioFilter.includes(a.portfolioId)) return false;
      if (ownershipFilter.length > 0 && (!a.ownership || !ownershipFilter.includes(a.ownership.trim()))) return false;
      if (institutionFilter !== 'all' && a.institution !== institutionFilter) return false;
      return true;
    });
  }, [investmentAccounts, portfolioFilter, ownershipFilter, institutionFilter]);

  // Active accounts matching ALL filters, including accountFilter
  const activeAccounts = useMemo(() => {
    return availableAccounts.filter(a => {
      if (accountFilter.length > 0 && !accountFilter.includes(a.id)) return false;
      return true;
    });
  }, [availableAccounts, accountFilter]);

  const filteredAccounts = activeAccounts;
  const activeAccountIds = useMemo(() => new Set(activeAccounts.map(a => a.id)), [activeAccounts]);

  const baseHoldings = useMemo(() => {
    return (holdings || []).filter(h => activeAccountIds.has(h.accountId));
  }, [holdings, activeAccountIds]);

  const usdCadRate = priceMap.get('USDCAD=X')?.price || 1;

  const txStats = useMemo(() => {
    const byAccountSec = new Map<string, { buys: number; sells: number; income: number }>();

    for (const t of allTransactions) {
      if (!t.securityId) continue;
      const typeLower = (t.type || '').toLowerCase();
      const acct = accountMap.get(t.accountId);
      const isCAD = acct?.currency === 'CAD';
      const ccy = (t.currency || (isCAD ? 'CAD' : 'USD')).toUpperCase();
      let val = Math.abs(t.amount || 0);
      if (t.shares && (t.pricePerShare != null || t.price != null) && (typeLower === 'buy' || typeLower === 'sell')) {
        val = Math.abs(t.shares * (t.pricePerShare ?? t.price!));
      }
      if (ccy !== homeCurrency) {
        val = homeCurrency === 'CAD' ? val * (usdCadRate || 1) : val / (usdCadRate || 1);
      }

      const isBuy = typeLower === 'buy' || typeLower === 'reinvested dividend';
      const isSell = typeLower === 'sell';
      const isIncome = typeLower === 'dividend' || typeLower === 'reinvested dividend' || typeLower === 'interest' || 
                       typeLower === 'distribution' || typeLower === 'capital gain distribution' || typeLower === 'return of capital';

      if (!isBuy && !isSell && !isIncome) continue;

      const key = `${t.accountId}:${t.securityId}`;
      if (!byAccountSec.has(key)) byAccountSec.set(key, { buys: 0, sells: 0, income: 0 });
      const accEntry = byAccountSec.get(key)!;
      if (isBuy) accEntry.buys += val;
      if (isSell) accEntry.sells += val;
      if (isIncome) accEntry.income += val;
    }

    return { byAccountSec };
  }, [allTransactions, accountMap, homeCurrency, usdCadRate]);

  const enriched = baseHoldings.map(h => {
    const sec = securityMap.get(h.securityId);
    const acct = accountMap.get(h.accountId);
    const portfolio = acct ? portfolioMap.get(acct.portfolioId) : null;
    const price = sec ? priceMap.get(sec.symbol) : null;
    const rate = usdCadRate || 1;
    
    const shares = Number(h.shares) || 0;
    const avgCost = Number(h.averageCost) || 0;
    let bookValue = (h.bookValue != null && !isNaN(Number(h.bookValue))) ? Number(h.bookValue) : shares * avgCost;

    // bookValue is in security's currency — convert to home currency
    let homeBookValue = bookValue;
    const bookCcy = sec?.currency || acct?.currency || 'CAD';
    if (homeCurrency === 'CAD' && bookCcy === 'USD') homeBookValue *= rate;
    else if (homeCurrency === 'USD' && bookCcy === 'CAD') homeBookValue /= rate;

    let marketValue = bookValue;
    let homeMarketValue = homeBookValue;
    
    if (price && sec && acct) {
      const priceCcy = price.currency || sec.currency;
      let rawMV = shares * price.price;
      marketValue = rawMV; // Native currency

      homeMarketValue = rawMV;
      if (homeCurrency === 'CAD' && priceCcy === 'USD') homeMarketValue *= rate;
      else if (homeCurrency === 'USD' && priceCcy === 'CAD') homeMarketValue /= rate;
    }
    
    let dayChange = 0;
    let dayChangePct = 0;
    if (price && price.price > 0) {
      if (price.change != null && !isNaN(price.change)) {
        dayChange = shares * price.change;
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

    const stats = txStats.byAccountSec.get(`${h.accountId}:${h.securityId}`) || { buys: 0, sells: 0, income: 0 };
    const totalBuys = stats.buys;
    const totalSells = stats.sells;
    const totalIncome = stats.income;
    const totalReturn = homeMarketValue + totalSells + totalIncome - totalBuys;
    const denom = totalBuys > 0 ? totalBuys : (homeBookValue > 0 ? homeBookValue : 1);
    const totalReturnPct = (totalReturn / denom) * 100;

    return { ...h, bookValue, homeBookValue, sec, acct, portfolio, price, marketValue, homeMarketValue, gain, gainPct, dayChange, dayChangePct, totalBuys, totalSells, totalIncome, totalReturn, totalReturnPct };
  });

  let rows = enriched;
  if (consolidated) {
    const map = new Map<string, typeof enriched[0]>();
    for (const h of enriched) {
      const key = h.securityId;
      const existing = map.get(key);
      if (existing) {
        existing.shares += h.shares;
        existing.bookValue += h.bookValue;
        existing.homeBookValue += h.homeBookValue;
        existing.marketValue += h.marketValue;
        existing.homeMarketValue += h.homeMarketValue;
        existing.gain += h.gain;
        existing.gainPct = existing.homeBookValue > 0 ? (existing.gain / existing.homeBookValue) * 100 : 0;
        existing.dayChange = (existing.dayChange || 0) + (h.dayChange || 0);
        existing.totalBuys = (existing.totalBuys || 0) + h.totalBuys;
        existing.totalSells = (existing.totalSells || 0) + h.totalSells;
        existing.totalIncome = (existing.totalIncome || 0) + h.totalIncome;
        existing.totalReturn = existing.homeMarketValue + existing.totalSells + existing.totalIncome - existing.totalBuys;
        const denom = existing.totalBuys > 0 ? existing.totalBuys : (existing.homeBookValue > 0 ? existing.homeBookValue : 1);
        existing.totalReturnPct = (existing.totalReturn / denom) * 100;
      } else {
        map.set(key, { ...h });
      }
    }
    rows = Array.from(map.values());
  }

  const sortedRows = useMemo(() => {
    return [...rows].sort((a, b) => {
      let valA: any;
      let valB: any;
      
      switch (sortCol) {
        case 'account':
          valA = a.acct?.name || '';
          valB = b.acct?.name || '';
          break;
        case 'security':
          valA = a.sec?.name || '';
          valB = b.sec?.name || '';
          break;
        case 'symbol':
          valA = a.sec?.symbol || '';
          valB = b.sec?.symbol || '';
          break;
        case 'assetClass':
          valA = a.sec?.assetClass || '';
          valB = b.sec?.assetClass || '';
          break;
        case 'shares':
          valA = a.shares;
          valB = b.shares;
          break;
        case 'avgCost':
          valA = a.averageCost;
          valB = b.averageCost;
          break;
        case 'bookValue':
          valA = a.homeBookValue;
          valB = b.homeBookValue;
          break;
        case 'mktPrice':
          valA = a.price?.price ?? 0;
          valB = b.price?.price ?? 0;
          break;
        case 'mktValue':
          valA = a.homeMarketValue;
          valB = b.homeMarketValue;
          break;
        case 'gain':
          valA = a.gain;
          valB = b.gain;
          break;
        case 'gainPct':
          valA = a.gainPct;
          valB = b.gainPct;
          break;
        case 'totalReturn':
          valA = a.totalReturn;
          valB = b.totalReturn;
          break;
        case 'dayChg':
          valA = a.dayChangePct ?? 0;
          valB = b.dayChangePct ?? 0;
          break;
        default:
          valA = a.sec?.symbol || '';
          valB = b.sec?.symbol || '';
      }
      
      if (typeof valA === 'string' && typeof valB === 'string') {
        return sortDir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      
      if (valA < valB) return sortDir === 'asc' ? -1 : 1;
      if (valA > valB) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
  }, [rows, sortCol, sortDir, accountMap, securityMap, priceMap]);

  const uniqueOwnerships = useMemo(() => {
    const set = new Set<string>();
    for (const a of investmentAccounts) {
      if (portfolioFilter.length > 0 && !portfolioFilter.includes(a.portfolioId)) continue;
      if (institutionFilter !== 'all' && a.institution !== institutionFilter) continue;
      if (a.ownership && a.ownership.trim()) set.add(a.ownership.trim());
    }
    return Array.from(set).sort();
  }, [investmentAccounts, portfolioFilter, institutionFilter]);

  const uniqueInstitutions = useMemo(() => {
    const set = new Set<string>();
    for (const a of investmentAccounts) {
      if (portfolioFilter.length > 0 && !portfolioFilter.includes(a.portfolioId)) continue;
      if (ownershipFilter.length > 0 && (!a.ownership || !ownershipFilter.includes(a.ownership.trim()))) continue;
      if (a.institution && a.institution.trim()) set.add(a.institution.trim());
    }
    return Array.from(set).sort();
  }, [investmentAccounts, portfolioFilter, ownershipFilter]);

  const getPortfoliosLabel = () => {
    if (portfolioFilter.length === 0) return 'All Portfolios';
    if (portfolioFilter.length === (portfolios || []).length) return 'All Portfolios';
    if (portfolioFilter.length > 2) return `Portfolios (${portfolioFilter.length})`;
    return portfolioFilter.map(id => portfolioMap.get(id)?.name || '').filter(Boolean).join(', ');
  };

  const getAccountsLabel = () => {
    if (accountFilter.length === 0) return 'All Accounts';
    if (accountFilter.length === availableAccounts.length) return 'All Accounts';
    if (accountFilter.length > 2) return `Accounts (${accountFilter.length})`;
    return accountFilter.map(id => accountMap.get(id)?.name || '').filter(Boolean).join(', ');
  };

  const getOwnershipLabel = () => {
    if (ownershipFilter.length === 0) return 'All Ownership';
    if (ownershipFilter.length === uniqueOwnerships.length) return 'All Ownership';
    if (ownershipFilter.length > 2) return `Ownership (${ownershipFilter.length})`;
    return ownershipFilter.join(', ');
  };

  useEffect(() => {
    if (accountFilter.length > 0) {
      const availableIds = new Set(availableAccounts.map(a => a.id));
      const next = accountFilter.filter(id => availableIds.has(id));
      if (next.length !== accountFilter.length) {
        setAccountFilter(next);
      }
    }
  }, [availableAccounts, accountFilter]);

  useEffect(() => {
    if (ownershipFilter.length > 0) {
      const validSet = new Set(uniqueOwnerships);
      const next = ownershipFilter.filter(o => validSet.has(o));
      if (next.length !== ownershipFilter.length) {
        setOwnershipFilter(next);
      }
    }
  }, [uniqueOwnerships, ownershipFilter]);

  const holdingsCash = useMemo(() => {
    let totalCAD = 0;
    let totalUSD = 0;
    
    // Sum only accounts that match the active filters
    activeAccounts.forEach(a => {
      if (a.balances) {
        totalCAD += (a.balances['CAD'] || 0);
        totalUSD += (a.balances['USD'] || 0);
      }
    });
    
    let totalHome = 0;
    const rate = usdCadRate || 1;
    if (homeCurrency === 'CAD') {
      totalHome = totalCAD + totalUSD * rate;
    } else {
      totalHome = totalUSD + totalCAD / rate;
    }
    
    return {
      totalHome,
      totalCAD,
      totalUSD
    };
  }, [activeAccounts, homeCurrency, usdCadRate]);

  const grouped = useMemo(() => {
    if (consolidated) return null;
    const groups: Record<string, { account: any; rows: typeof sortedRows; totalBook: number; totalMarket: number; totalGain: number; totalReturn: number; totalBuys: number }> = {};
    
    // Initialize groups for ALL filtered accounts (so accounts with only cash are visible too)
    for (const acct of filteredAccounts) {
      groups[acct.id] = {
        account: acct,
        rows: [],
        totalBook: 0,
        totalMarket: 0,
        totalGain: 0,
        totalReturn: 0,
        totalBuys: 0,
      };
    }

    for (const row of sortedRows) {
      const acctId = row.accountId;
      if (!groups[acctId]) {
        groups[acctId] = {
          account: row.acct,
          rows: [],
          totalBook: 0,
          totalMarket: 0,
          totalGain: 0,
          totalReturn: 0,
          totalBuys: 0,
        };
      }
      groups[acctId].rows.push(row);
      groups[acctId].totalBook += row.homeBookValue;
      groups[acctId].totalMarket += row.homeMarketValue;
      groups[acctId].totalGain += row.gain;
      groups[acctId].totalReturn += row.totalReturn;
      groups[acctId].totalBuys += row.totalBuys;
    }

    // Add cash to totals
    for (const acctId of Object.keys(groups)) {
      const acct = groups[acctId].account;
      if (acct && acct.balances) {
        let cashHome = 0;
        const rate = usdCadRate || 1;
        Object.entries(acct.balances).forEach(([ccy, bal]) => {
          let amt = Number(bal) || 0;
          if (ccy === homeCurrency) {
            cashHome += amt;
          } else {
            if (homeCurrency === 'CAD' && ccy === 'USD') cashHome += amt * rate;
            else if (homeCurrency === 'USD' && ccy === 'CAD') cashHome += amt / rate;
            else cashHome += amt;
          }
        });
        groups[acctId].totalBook += cashHome;
        groups[acctId].totalMarket += cashHome;
      }
    }

    // Filter out groups with 0 holdings AND 0 cash
    const activeGroups: typeof groups = {};
    for (const [acctId, g] of Object.entries(groups)) {
      const hasHoldings = g.rows.length > 0;
      let hasCash = false;
      if (g.account?.balances) {
        hasCash = Object.values(g.account.balances).some(bal => Math.abs(Number(bal)) > 0.001);
      }
      if (hasHoldings || hasCash) {
        activeGroups[acctId] = g;
      }
    }

    return activeGroups;
  }, [sortedRows, filteredAccounts, consolidated, homeCurrency, usdCadRate]);

  const toggleAccountCollapse = (acctId: string) => {
    setCollapsedAccounts(prev => ({ ...prev, [acctId]: !prev[acctId] }));
  };

  const totalMarket = rows.reduce((s, r) => s + r.homeMarketValue, 0);
  const totalBook = rows.reduce((s, r) => s + r.homeBookValue, 0);
  const totalGain = totalMarket - totalBook;

  const missingSymbolsToFix = useMemo(() => {
    const missing = new Map<string, any>();
    for (const r of rows) {
      if (r.shares > 0.00001 && r.sec && !r.sec.symbol) {
        missing.set(r.sec.id, r.sec);
      }
    }
    return Array.from(missing.values());
  }, [rows]);

  // Calculate Total Capital Invested
  let totalCapitalInvested = 0;
  const filteredTx = allTransactions.filter(t => activeAccountIds.has(t.accountId));
  for (const tx of filteredTx) {
    const typeLower = (tx.type || '').toLowerCase();
    const isCAD = accountMap.get(tx.accountId)?.currency === 'CAD';
    const ccy = (tx.currency || (isCAD ? 'CAD' : 'USD')).toUpperCase();
    let val = tx.amount || 0;
    if (ccy !== homeCurrency) val = homeCurrency === 'CAD' ? val * (usdCadRate || 1) : val / (usdCadRate || 1);

    if (['contribution', 'transfer in', 'deposit'].includes(typeLower)) {
      totalCapitalInvested += Math.abs(val);
    } else if (['withdrawal', 'transfer out'].includes(typeLower)) {
      totalCapitalInvested -= Math.abs(val);
    } else if (typeLower === 'cash') {
      totalCapitalInvested += val;
    }
  }

  // Return on Invested Capital (ROIC)
  const roicDenom = totalBook > 0 ? totalBook : totalCapitalInvested;
  const roic = roicDenom > 0 ? (totalGain / roicDenom) * 100 : 0;

  // Load Historical Prices — include symbols from past holdings (sold-off positions)
  // so Modified Dietz can value the starting portfolio correctly
  const symbolList = useMemo(() => {
    const syms = new Set(rows.map(r => r.sec?.symbol).filter(Boolean) as string[]);
    // Add symbols from recent transactions (securities that may have been held at period start)
    for (const tx of filteredTx) {
      if (tx.securityId) {
        const sec = securityMap.get(tx.securityId);
        if (sec?.symbol) syms.add(sec.symbol);
      }
    }
    return Array.from(syms).join(',');
  }, [rows, filteredTx, securityMap]);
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
    if (symbols.length > 0 && !symbols.includes('USDCAD=X')) symbols.push('USDCAD=X');
    void loadHistoricalPrices(symbols);
  }, [symbolList, loadHistoricalPrices]);

  function getEstimatedPriceFromTransactions(symbol: string, targetDateIso: string): number | null {
    const sec = Array.from(securityMap.values()).find(s => s.symbol === symbol);
    if (!sec) return null;
    
    const txs = allTransactions.filter(t => t.securityId === sec.id);
    if (txs.length === 0) return null;
    
    let bestPrice = null;
    let minDiff = Infinity;
    const targetTime = new Date(targetDateIso).getTime();
    
    for (const tx of txs) {
      let p = tx.pricePerShare ?? tx.price;
      if (p == null || p <= 0) {
        if (tx.amount && tx.shares && tx.shares !== 0) {
          p = Math.abs(tx.amount) / Math.abs(tx.shares);
        }
      }
      if (p == null || p <= 0) continue;
      
      const txTime = new Date(tx.date).getTime();
      const diff = Math.abs(txTime - targetTime);
      if (diff < minDiff) {
        minDiff = diff;
        bestPrice = Number(p);
      }
    }
    
    return bestPrice;
  }

  // Modified Dietz return for current account holdings
  // Reconstructs starting holdings from transaction history to properly
  // account for buys/sells/contributions that occurred during the period.
  // Uses historical FX rate for beginning value and current FX for ending value
  // Modified Dietz return for current account holdings
  // Reconstructs starting holdings and cash balance from transaction history to properly
  // account for buys/sells/contributions and cash movements during the period.
  function periodChangeModifiedDietz(histMap: HistMap, p: PeriodKey) {
    try {
      const histMapSafe = histMap || {};

      // Historical FX rate for the period start (fetched alongside other symbols)
      const histFxRate = histMapSafe['USDCAD=X'] ?? usdCadRate ?? 1;

      // Determine the start date for each period
      const now = new Date();
      let startDate: Date;
      switch (p) {
        case '1mo': startDate = new Date(now.getFullYear(), now.getMonth() - 1, now.getDate()); break;
        case '3mo': startDate = new Date(now.getFullYear(), now.getMonth() - 3, now.getDate()); break;
        case '6mo': startDate = new Date(now.getFullYear(), now.getMonth() - 6, now.getDate()); break;
        case 'ytd': startDate = new Date(now.getFullYear(), 0, 1); break;
        case '1y': startDate = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()); break;
        case '3y': startDate = new Date(now.getFullYear() - 3, now.getMonth(), now.getDate()); break;
        case '5y': startDate = new Date(now.getFullYear() - 5, now.getMonth(), now.getDate()); break;
        default: startDate = new Date(now.getFullYear(), now.getMonth() - 3, now.getDate());
      }
      const startIso = startDate.toISOString().split('T')[0];
      const totalDays = Math.max(1, Math.round((now.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)));

      // Reconstruct starting cash balance from current cash balance by unwinding cash flows in the period
      const currentCash: Record<string, number> = { CAD: 0, USD: 0 };
      for (const aId of Array.from(activeAccountIds)) {
        const acct = accountMap.get(aId);
        if (acct?.balances) {
          currentCash.CAD += acct.balances['CAD'] || 0;
          currentCash.USD += acct.balances['USD'] || 0;
        }
      }
      const startCash = { ...currentCash };

      // Build a map of security shares held at the START of the period
      const startShares: Record<string, number> = {};
      for (const r of rows) {
        if (!r.sec?.symbol) continue;
        startShares[r.sec.symbol] = r.shares;
      }

      const txsInPeriod = filteredTx.filter(t => t.date >= startIso).sort((a, b) => b.date.localeCompare(a.date));

      // Track net external cash flows for Modified Dietz
      let weightedCashFlows = 0;
      let netCashFlows = 0;

      const TX_CASH_IMPACT: Record<string, 'increase' | 'decrease' | 'none'> = {
        buy: 'decrease',
        withdrawal: 'decrease',
        'transfer out': 'decrease',
        fee: 'decrease',
        tax: 'decrease',
        sell: 'increase',
        dividend: 'increase',
        interest: 'increase',
        deposit: 'increase',
        contribution: 'increase',
        'transfer in': 'increase',
        'capital gain distribution': 'increase',
        'stock lending': 'increase',
        cash: 'increase',
        'currency conversion': 'decrease',
        'currency_conversion': 'decrease',
        'return of capital': 'none',
        distribution: 'none',
        'reinvested dividend': 'none',
        'stock split': 'none',
        'reinvested capital gain': 'none',
      };

      for (const tx of txsInPeriod) {
        const sec = tx.securityId ? securityMap.get(tx.securityId) : null;
        const symbol = sec?.symbol;
        const typeLower = (tx.type || '').toLowerCase();
        const txDate = new Date(tx.date);
        const daysRemaining = Math.max(0, Math.round((now.getTime() - txDate.getTime()) / (1000 * 60 * 60 * 24)));
        const weight = daysRemaining / totalDays;

        // Unwind share changes to reconstruct starting shares
        if (symbol) {
          if (typeLower === 'buy' || typeLower === 'reinvested dividend') {
            startShares[symbol] = (startShares[symbol] || 0) - (tx.shares || 0);
          } else if (typeLower === 'sell') {
            startShares[symbol] = (startShares[symbol] || 0) + Math.abs(tx.shares || 0);
          } else if (typeLower === 'stock split' && tx.splitRatio) {
            const currentShares = startShares[symbol] || 0;
            startShares[symbol] = currentShares / tx.splitRatio;
          }
        }

        // Unwind cash changes to reconstruct starting cash
        const amt = Number(tx.amount) || 0;
        const c = Number(tx.commission) || 0;
        const ccy = (tx.currency || 'USD').toUpperCase();
        const targetCcy = tx.targetCurrency ? tx.targetCurrency.toUpperCase() : undefined;
        
        const impact = TX_CASH_IMPACT[typeLower] || 'none';
        if (typeLower === 'currency_conversion' || typeLower === 'currency conversion') {
          if (startCash[ccy] !== undefined) startCash[ccy] += (amt + c);
          if (targetCcy && startCash[targetCcy] !== undefined) {
            startCash[targetCcy] -= Math.abs(tx.targetAmount || 0);
          }
        } else {
          if (impact === 'increase') {
            if (startCash[ccy] !== undefined) startCash[ccy] -= (amt - c);
          } else if (impact === 'decrease') {
            if (startCash[ccy] !== undefined) startCash[ccy] += (amt + c);
          } else {
            if (startCash[ccy] !== undefined) startCash[ccy] += c;
          }
        }

        // Track external cash flows (contributions/withdrawals)
        if (['contribution', 'transfer in', 'deposit', 'cash'].includes(typeLower)) {
          const val = Math.abs(tx.amount || 0);
          let homeVal = val;
          if (ccy !== homeCurrency) {
            // Interpolate fx rate between historical and current based on weight
            const approxFx = (usdCadRate || 1) + (histFxRate - (usdCadRate || 1)) * weight;
            if (homeCurrency === 'CAD' && ccy === 'USD') homeVal *= approxFx;
            else if (homeCurrency === 'USD' && ccy === 'CAD') homeVal /= approxFx;
          }
          netCashFlows += homeVal;
          weightedCashFlows += homeVal * weight;
        } else if (['withdrawal', 'transfer out'].includes(typeLower)) {
          const val = Math.abs(tx.amount || 0);
          let homeVal = val;
          if (ccy !== homeCurrency) {
            const approxFx = (usdCadRate || 1) + (histFxRate - (usdCadRate || 1)) * weight;
            if (homeCurrency === 'CAD' && ccy === 'USD') homeVal *= approxFx;
            else if (homeCurrency === 'USD' && ccy === 'CAD') homeVal /= approxFx;
          }
          netCashFlows -= homeVal;
          weightedCashFlows -= homeVal * weight;
        }
      }

      // Compute starting portfolio value using historical prices, historical cash, and historical FX
      let beginValue = 0;
      let hasAnyPrice = false;
      for (const [symbol, shares] of Object.entries(startShares)) {
        if (shares <= 0.00001) continue;
        if (symbol === 'USDCAD=X') continue; // skip FX pair itself
        let hp = histMapSafe[symbol];
        
        // Fallback hierarchy for starting price:
        if (hp === null || hp === undefined) {
          // 1. Try to get price from the transaction closest to startIso
          const txPrice = getEstimatedPriceFromTransactions(symbol, startIso);
          if (txPrice !== null && txPrice > 0) {
            hp = txPrice;
          }
        }
        
        if (hp === null || hp === undefined) {
          // 2. Try current live price cache
          const cached = priceMap.get(symbol);
          if (cached && cached.price > 0) {
            hp = Number(cached.price);
          }
        }

        if (hp === null || hp === undefined) {
          // 3. Fallback to average cost in current holdings (if present)
          const currentHolding = rows.find(r => r.sec?.symbol === symbol);
          if (currentHolding && currentHolding.averageCost > 0) {
            hp = Number(currentHolding.averageCost);
          }
        }

        if (hp !== null && hp !== undefined) {
          let val = shares * hp;
          const cached = priceMap.get(symbol);
          const sec = Array.from(securityMap.values()).find(s => s.symbol === symbol);
          // Prefer cached live price currency, then security currency, fallback to USD
          const priceCcy = cached?.currency || sec?.currency || 'USD';
          
          // Use HISTORICAL FX rate for the beginning value
          if (priceCcy !== homeCurrency) {
            if (homeCurrency === 'CAD' && priceCcy === 'USD') val *= histFxRate;
            else if (homeCurrency === 'USD' && priceCcy === 'CAD') val /= histFxRate;
          }
          beginValue += val;
          hasAnyPrice = true;
        }
      }

      const hasStartSecurities = Object.keys(startShares).some(s => s !== 'USDCAD=X' && startShares[s] > 0.00001);
      if (hasStartSecurities && !hasAnyPrice) {
        console.log(`DIETZ_DEBUG [${p}]: returning null because hasStartSecurities=true and hasAnyPrice=false`);
        return null;
      }

      // Add starting cash to beginning value
      let beginCash = 0;
      if (homeCurrency === 'CAD') {
        beginCash = startCash.CAD + startCash.USD * histFxRate;
      } else {
        beginCash = startCash.USD + startCash.CAD / histFxRate;
      }
      beginValue += beginCash;

      // Ending value = current total market value + current cash (already uses current FX)
      const endSecuritiesValue = rows.reduce((s, r) => s + r.homeMarketValue, 0);
      let endCash = 0;
      if (homeCurrency === 'CAD') {
        endCash = currentCash.CAD + currentCash.USD * usdCadRate;
      } else {
        endCash = currentCash.USD + currentCash.CAD / usdCadRate;
      }
      const endValue = endSecuritiesValue + endCash;

      // Modified Dietz Return
      let denominator = beginValue + weightedCashFlows;
      
      if (denominator === 0 && netCashFlows !== 0) {
         denominator = netCashFlows;
      }

      if (denominator <= 0) {
        console.log(`DIETZ_DEBUG [${p}]: returning 0% because denominator (${denominator}) <= 0`);
        return { dollar: endValue - beginValue - netCashFlows, pct: 0 };
      }
      const pct = ((endValue - beginValue - netCashFlows) / denominator) * 100;
      const dollar = endValue - beginValue - netCashFlows;

      console.log(`DIETZ_DEBUG [${p}]:`, {
        denominator, hasStartSecurities, hasAnyPrice, 
        histMapKeys: Object.keys(histMapSafe), pct, beginValue, 
        weightedCashFlows, netCashFlows, endValue, beginCash, endCash
      });

      return { dollar, pct };
    } catch (err) {
      console.error(`Error in periodChangeModifiedDietz for period ${p}:`, err);
      return null;
    }
  }

  const changes: Record<string, { dollar?: number | null; pct?: number | null; loading: boolean }> = {};
  for (const p of ALL_PERIODS) {
    const pc = periodChangeModifiedDietz(histPrices[p], p);
    changes[p] = { dollar: pc?.dollar, pct: pc?.pct, loading: histLoading };
  }

  const categoryBreakdown = (() => {
    const breakdown: Record<string, number> = {};
    const catMap = new Map((assetCategories || []).map(c => [c.id, c]));
    const otherCatId = assetCategories.find(c => c.name.toLowerCase() === 'other')?.id || 'other';

    for (const r of rows) {
      const mv = r.homeMarketValue || 0;
      if (r.sec?.assetAllocations) {
        try {
          const allocs = JSON.parse(r.sec.assetAllocations) as { categoryId: string, weight: number }[];
          if (allocs.length > 0) {
            for (const a of allocs) {
              breakdown[a.categoryId] = (breakdown[a.categoryId] || 0) + mv * a.weight;
            }
          } else {
            breakdown[otherCatId] = (breakdown[otherCatId] || 0) + mv;
          }
        } catch {
          breakdown[otherCatId] = (breakdown[otherCatId] || 0) + mv;
        }
      } else {
        breakdown[otherCatId] = (breakdown[otherCatId] || 0) + mv;
      }
    }

    return Object.entries(breakdown)
      .map(([categoryId, value]) => {
        const cat = catMap.get(categoryId);
        return {
          id: categoryId,
          name: cat?.name || 'Other',
          color: cat?.color || '#64748b',
          value: value,
          percentage: totalMarket > 0 ? (value / totalMarket) * 100 : 0
        };
      })
      .filter(item => item.value > 0)
      .sort((a, b) => b.value - a.value);
  })();

  const renderAssetClassBadges = (sec: any) => {
    if (!sec || !sec.assetAllocations) return <span className="text-muted-foreground text-[10px]">—</span>;
    try {
      const parsed = JSON.parse(sec.assetAllocations) as { categoryId: string, weight: number }[];
      if (parsed.length === 0) return <span className="text-muted-foreground text-[10px]">—</span>;
      const catColorMap = new Map(assetCategories.map(c => [c.id, c.color]));
      const catNameMap = new Map(assetCategories.map(c => [c.id, c.name]));
      return (
        <div className="flex flex-wrap gap-1 max-w-[150px]">
          {parsed.map((p, idx) => {
            const name = catNameMap.get(p.categoryId) || 'Other';
            const color = catColorMap.get(p.categoryId) || '#6b7280';
            return (
              <Badge
                key={idx}
                variant="outline"
                className="text-[9px] px-1 py-0 h-4 border-none text-white font-semibold"
                style={{ backgroundColor: color }}
              >
                {name.split(' ')[0]} {(p.weight * 100).toFixed(0)}%
              </Badge>
            );
          })}
        </div>
      );
    } catch {
      return <span className="text-destructive text-[10px]">Error</span>;
    }
  };

  async function handleRefresh() {
    updateRefreshTime();
    setRefreshing(true);
    try {
      await refreshAllPrices(holdings, Array.from(securityMap.values()), true);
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

  // Auto-refresh prices if there are holdings but no prices loaded yet
  useEffect(() => {
    if (holdings.length > 0 && prices.length === 0 && !refreshing) {
      handleRefresh();
    }
  }, [holdings.length, prices.length]);

  async function openSecurityPanel(symbol: string, name: string, defaultExchange?: string) {
    setSelectedSecurity({ symbol, name });
    setSelectedEndpoint('');
    setRawFmpData(null);
    setRawYahooData(null);
    if (defaultExchange) {
      setGoogleExchange(defaultExchange);
    } else {
      setGoogleExchange('');
    }
    setLoadingNews(true);
    try {
      const cleanSymbol = symbol.split('.')[0]; // remove .TO or .V for Google News
      const res = await fetch(`/api/markets/news/${encodeURIComponent(cleanSymbol)}`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
        }
      });
      const data = await res.json();
      setSymbolNews(data.news || []);
    } catch (err) {
      console.error('Failed to fetch symbol news', err);
    } finally {
      setLoadingNews(false);
    }
  }

  const fetchRawFmpData = async (secId: string, endpoint: string) => {
    if (!endpoint) {
      setRawFmpData(null);
      return;
    }
    setLoadingRawData(true);
    try {
      const res = await fetch(`/api/finance/securities/${secId}/fmp-raw-data?endpoint=${endpoint}`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
        }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `API returned HTTP ${res.status}`);
      }
      setRawFmpData(data);
    } catch (e: any) {
      toast({
        title: 'FMP Data Fetch Error',
        description: e.message,
        variant: 'destructive'
      });
      setRawFmpData({ error: e.message });
    } finally {
      setLoadingRawData(false);
    }
  };

  const fetchRawYahooData = async (secId: string) => {
    setLoadingYahooData(true);
    try {
      const res = await fetch(`/api/finance/securities/${secId}/yahoo-raw-data`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
        }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `API returned HTTP ${res.status}`);
      }
      setRawYahooData(data);
    } catch (e: any) {
      toast({
        title: 'Failed to fetch Yahoo Finance data',
        description: e.message,
        variant: 'destructive'
      });
      setRawYahooData({ error: e.message });
    } finally {
      setLoadingYahooData(false);
    }
  };

  useEffect(() => {
    const selectedSec = securities.find(s => s.symbol === selectedSecurity?.symbol);
    if (!selectedSec) return;

    if (activeSource === 'yahoo') {
      fetchRawYahooData(selectedSec.id);
    } else if (activeSource === 'fmp') {
      if (selectedEndpoint) {
        fetchRawFmpData(selectedSec.id, selectedEndpoint);
      } else {
        setRawFmpData(null);
      }
    }
  }, [activeSource, selectedSecurity?.symbol, selectedEndpoint]);

  const handleRefreshProfileCache = async (secId: string) => {
    setRefreshingProfile(true);
    const endpoint = activeSource === 'yahoo' ? 'refresh-yahoo-data' : 'refresh-fmp-data';
    const sourceLabel = activeSource === 'yahoo' ? 'Yahoo Finance' : 'FMP';
    try {
      const response = await fetch(`/api/finance/securities/${secId}/${endpoint}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
        }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Server returned an error');
      }
      toast({ title: `Successfully refreshed ${sourceLabel} data!` });
      
      // Invalidate queries to reload metadata
      queryClient.invalidateQueries({ queryKey: ['securities'] });
      
      // Re-fetch raw data
      if (activeSource === 'yahoo') {
        fetchRawYahooData(secId);
      } else {
        setSelectedEndpoint('');
        setRawFmpData(null);
      }
    } catch (e: any) {
      toast({
        title: 'Refresh failed',
        description: `Error: ${e.message}`,
        variant: 'destructive'
      });
    } finally {
      setRefreshingProfile(false);
    }
  };

  const handleApplyYahooAllocation = async (secId: string, symbol: string) => {
    if (!rawYahooData || !rawYahooData.topHoldings) return;
    setApplyingYahooAlloc(true);
    try {
      const topHoldings = rawYahooData.topHoldings;
      
      const findCatId = (possibleNames: string[]) => {
        for (const name of possibleNames) {
          const cat = assetCategories.find(c => c.name.toLowerCase() === name.toLowerCase());
          if (cat) return cat.id;
        }
        const other = assetCategories.find(c => c.name.toLowerCase().includes('other') || c.name.toLowerCase().includes('その他'));
        return other ? other.id : (assetCategories[0]?.id || 'Other');
      };

      const canadCatId = findCatId(['Canadian Equity', 'カナダ株式']);
      const usCatId = findCatId(['US Equity', '米国株式']);
      const fiCatId = findCatId(['Fixed Income', '債券']);
      const cashCatId = findCatId(['Cash', 'キャッシュ', '現金']);
      const otherCatId = findCatId(['Other', 'その他']);

      const isCanadian = symbol.endsWith('.TO') || symbol.endsWith('.V');
      const equityCatId = isCanadian ? canadCatId : usCatId;

      const rawAllocs = [
        { categoryId: equityCatId, weight: topHoldings.stockPosition ?? 0 },
        { categoryId: fiCatId, weight: topHoldings.bondPosition ?? 0 },
        { categoryId: cashCatId, weight: topHoldings.cashPosition ?? 0 },
        { categoryId: fiCatId, weight: topHoldings.preferredPosition ?? 0 },
        { categoryId: otherCatId, weight: topHoldings.convertiblePosition ?? 0 },
      ];

      const grouped: Record<string, number> = {};
      let totalWeight = 0;
      for (const item of rawAllocs) {
        if (item.weight > 0) {
          grouped[item.categoryId] = (grouped[item.categoryId] || 0) + item.weight;
          totalWeight += item.weight;
        }
      }

      const mappedAllocs = [];
      if (totalWeight > 0) {
        for (const [catId, weight] of Object.entries(grouped)) {
          mappedAllocs.push({
            categoryId: catId,
            weight: weight / totalWeight
          });
        }
      } else {
        mappedAllocs.push({
          categoryId: equityCatId,
          weight: 1.0
        });
      }

      const sec = securities.find(s => s.id === secId);
      if (!sec) throw new Error('Security not found');

      const updatedSec = {
        ...sec,
        assetAllocations: JSON.stringify(mappedAllocs),
      };

      const res = await fetch(`/api/finance/securities/${secId}/update-security-info`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
        },
        body: JSON.stringify(updatedSec)
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to update security');
      }

      toast({ title: 'Security allocation updated from Yahoo!' });

      queryClient.invalidateQueries({ queryKey: ['securities'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['holdings'] });
    } catch (e: any) {
      toast({
        title: 'Failed to apply allocation',
        description: e.message,
        variant: 'destructive'
      });
    } finally {
      setApplyingYahooAlloc(false);
    }
  };

  const [manualPriceDialog, setManualPriceDialog] = useState<{
    open: boolean;
    symbol: string;
    price: string;
    currency: string;
  }>({ open: false, symbol: '', price: '', currency: 'USD' });

  const handlePromptManualPrice = (symbol: string, currentVal: number, currency: string) => {
    setManualPriceDialog({
      open: true,
      symbol,
      price: currentVal > 0 ? String(currentVal) : '',
      currency: currency || 'USD',
    });
  };

  const handleSaveManualPrice = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const { symbol, price: response, currency } = manualPriceDialog;
    const priceNum = parseFloat(response);
    if (isNaN(priceNum) || priceNum < 0) {
      toast({
        title: 'Invalid price',
        description: 'Please enter a valid positive number.',
        variant: 'destructive'
      });
      return;
    }

    try {
      const todayStr = new Date().toISOString().substring(0, 10);
      const cacheEntry = {
        id: symbol,
        symbol,
        date: todayStr,
        price: priceNum,
        currency: currency || 'USD',
        fetchedAt: new Date().toISOString()
      };

      const res = await fetch('/api/db/priceCache/bulk', {
        method: 'PUT',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
        },
        body: JSON.stringify([cacheEntry])
      });

      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}`);
      }

      toast({ title: `Price for ${symbol} updated to ${formatCurrency(priceNum, (currency || 'USD') as any)}` });
      setManualPriceDialog(prev => ({ ...prev, open: false }));
      
      const currentPrices = queryClient.getQueryData<any[]>(["prices"]) || [];
      const updatedPrices = [...currentPrices];
      const idx = updatedPrices.findIndex(p => p.symbol === symbol);
      const newCache = {
        symbol,
        price: priceNum,
        currency: currency || 'USD',
        change: 0,
        changePct: 0,
        fetchedAt: cacheEntry.fetchedAt
      };
      if (idx >= 0) {
        updatedPrices[idx] = newCache;
      } else {
        updatedPrices.push(newCache);
      }
      queryClient.setQueryData(["prices"], updatedPrices);
    } catch (e: any) {
      toast({
        title: 'Failed to save manual price',
        description: e.message,
        variant: 'destructive'
      });
    }
  };

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <div className="h-7 w-40 bg-muted animate-pulse rounded" />
            <div className="h-4 w-32 bg-muted/60 animate-pulse rounded" />
          </div>
          <div className="h-9 w-32 bg-muted animate-pulse rounded-md" />
        </div>
        <MetricCardSkeleton count={5} />
        <TableSkeleton rows={8} columns={7} />
      </div>
    );
  }

  const isError = portfoliosQuery.isError ||
                  accountsQuery.isError ||
                  holdingsQuery.isError ||
                  securitiesQuery.isError ||
                  pricesQuery.isError ||
                  appSettingsQuery.isError ||
                  assetCategoriesQuery.isError ||
                  allTransactionsQuery.isError;

  const handleRetry = () => {
    portfoliosQuery.refetch();
    accountsQuery.refetch();
    holdingsQuery.refetch();
    securitiesQuery.refetch();
    pricesQuery.refetch();
    appSettingsQuery.refetch();
    assetCategoriesQuery.refetch();
    allTransactionsQuery.refetch();
  };

  if (isError) {
    return (
      <QueryErrorState
        title="Failed to Load Holdings Data"
        onRetry={handleRetry}
      />
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold">Holdings</h1>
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
          <p className="text-muted-foreground text-xs sm:text-sm">Book value vs. market value across all accounts</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {timeAgo && <span className="hidden sm:inline text-xs text-muted-foreground whitespace-nowrap">Refreshed {timeAgo}</span>}
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing} data-testid="button-refresh-holdings" className="h-8 px-2.5 text-xs font-semibold shrink-0">
            <RefreshCw className={cn('h-3.5 w-3.5 sm:mr-1.5', refreshing && 'animate-spin')} />
            <span className="hidden sm:inline">Refresh Prices</span>
            <span className="sm:hidden">Refresh</span>
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center flex-wrap gap-3">
        {/* Portfolios Dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              data-testid="select-portfolio-filter"
              className="h-9 justify-between text-left font-normal text-xs bg-background border-border text-foreground w-44"
            >
              <span className="truncate">{getPortfoliosLabel()}</span>
              <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56" align="start">
            <DropdownMenuLabel>Select Portfolios</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={portfolioFilter.length === 0}
              onCheckedChange={() => setPortfolioFilter([])}
              onSelect={(e) => e.preventDefault()}
            >
              All Portfolios
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            {(portfolios || []).map(p => {
              const isChecked = portfolioFilter.includes(p.id);
              return (
                <DropdownMenuCheckboxItem
                  key={p.id}
                  checked={isChecked}
                  onCheckedChange={(checked) => {
                    if (checked) {
                      setPortfolioFilter(prev => [...prev, p.id]);
                    } else {
                      setPortfolioFilter(prev => prev.filter(id => id !== p.id));
                    }
                  }}
                  onSelect={(e) => e.preventDefault()}
                >
                  {p.name}
                </DropdownMenuCheckboxItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Accounts Dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              data-testid="select-account-filter"
              className="h-9 justify-between text-left font-normal text-xs bg-background border-border text-foreground w-48"
            >
              <span className="truncate">{getAccountsLabel()}</span>
              <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56 max-h-72 overflow-y-auto" align="start">
            <DropdownMenuLabel>Select Accounts</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={accountFilter.length === 0}
              onCheckedChange={() => setAccountFilter([])}
              onSelect={(e) => e.preventDefault()}
            >
              All Accounts
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            {availableAccounts.map(a => {
              const isChecked = accountFilter.includes(a.id);
              return (
                <DropdownMenuCheckboxItem
                  key={a.id}
                  checked={isChecked}
                  onCheckedChange={(checked) => {
                    if (checked) {
                      setAccountFilter(prev => [...prev, a.id]);
                    } else {
                      setAccountFilter(prev => prev.filter(id => id !== a.id));
                    }
                  }}
                  onSelect={(e) => e.preventDefault()}
                >
                  {a.name}
                </DropdownMenuCheckboxItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Ownership Dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              data-testid="select-ownership-filter"
              className="h-9 justify-between text-left font-normal text-xs bg-background border-border text-foreground w-44"
            >
              <span className="truncate">{getOwnershipLabel()}</span>
              <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56" align="start">
            <DropdownMenuLabel>Select Ownership</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={ownershipFilter.length === 0}
              onCheckedChange={() => setOwnershipFilter([])}
              onSelect={(e) => e.preventDefault()}
            >
              All Ownership
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            {uniqueOwnerships.map(o => {
              const isChecked = ownershipFilter.includes(o);
              return (
                <DropdownMenuCheckboxItem
                  key={o}
                  checked={isChecked}
                  onCheckedChange={(checked) => {
                    if (checked) {
                      setOwnershipFilter(prev => [...prev, o]);
                    } else {
                      setOwnershipFilter(prev => prev.filter(x => x !== o));
                    }
                  }}
                  onSelect={(e) => e.preventDefault()}
                >
                  {o}
                </DropdownMenuCheckboxItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
        <Select value={institutionFilter} onValueChange={setInstitutionFilter}>
          <SelectTrigger className="w-40 h-9 text-xs">
            <SelectValue placeholder="All Institutions" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Institutions</SelectItem>
            {uniqueInstitutions.map(i => (
              <SelectItem key={i} value={i} className="text-xs">{i}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <button
          onClick={() => setConsolidated(!consolidated)}
          data-testid="toggle-consolidated"
          className={cn(
            'px-3 py-1.5 rounded-md text-sm font-medium border transition-colors',
            consolidated ? 'bg-primary text-primary-foreground border-primary' : 'bg-background border-border text-foreground hover:bg-muted'
          )}
        >
          {consolidated ? 'Consolidated' : 'By Account'}
        </button>
        {accountFilter.length === 1 && (
          <Link href={`/transactions?account=${accountFilter[0]}`} className="text-xs text-blue-500 hover:text-blue-600 font-semibold flex items-center gap-1 hover:underline ml-1">
            Go to Transactions
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        )}
        {(portfolioFilter.length > 0 || accountFilter.length > 0 || ownershipFilter.length > 0 || institutionFilter !== 'all') && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setPortfolioFilter([]);
              setAccountFilter([]);
              setOwnershipFilter([]);
              setInstitutionFilter('all');
            }}
            className="h-9 px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            Clear Filters
          </Button>
        )}
      </div>

      {/* Summary row with Mini Pie Chart */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 px-5 py-4 mb-4 glass-card rounded-lg items-center">
        {/* Left side: Metrics */}
        <div className="md:col-span-2 flex flex-wrap gap-8 items-start">
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Market Value</p>
            <p className={cn(
              "text-2xl font-extrabold tracking-tight num transition-all duration-300",
              isBlurred && "filter blur-md select-none pointer-events-none"
            )}>{formatCurrency(totalMarket, homeCurrency)}</p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Cash Balance</p>
            <p className={cn(
              "text-2xl font-extrabold tracking-tight num transition-all duration-300",
              isBlurred && "filter blur-md select-none pointer-events-none"
            )}>{formatCurrency(holdingsCash.totalHome, homeCurrency)}</p>
            {!isBlurred && (holdingsCash.totalCAD !== 0 || holdingsCash.totalUSD !== 0) && (
              <div className="flex gap-2 text-[9px] text-muted-foreground font-normal mt-0.5">
                {holdingsCash.totalCAD !== 0 && <span>CAD: {formatCurrency(holdingsCash.totalCAD)}</span>}
                {holdingsCash.totalUSD !== 0 && <span>USD: {formatCurrency(holdingsCash.totalUSD, 'USD')}</span>}
              </div>
            )}
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Total Value</p>
            <p className={cn(
              "text-2xl font-extrabold tracking-tight num transition-all duration-300",
              isBlurred && "filter blur-md select-none pointer-events-none"
            )}>{formatCurrency(totalMarket + holdingsCash.totalHome, homeCurrency)}</p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1 flex items-center gap-1">Capital Invested <span className="text-[9px] lowercase opacity-70">(net deposits)</span></p>
            <div className="flex items-baseline gap-2">
              <p className={cn(
                "text-2xl font-extrabold tracking-tight num transition-all duration-300",
                isBlurred && "filter blur-md select-none pointer-events-none"
              )}>{formatCurrency(totalCapitalInvested, homeCurrency)}</p>
              {!isBlurred && (
                <span className={cn(
                  "text-xs font-bold px-1.5 py-0.5 rounded-sm font-mono",
                  (totalCapitalInvested > 0 ? (((totalMarket + holdingsCash.totalHome) - totalCapitalInvested) / totalCapitalInvested) * 100 : 0) >= 0 ? "bg-emerald-500/10 text-emerald-500" : "bg-rose-500/10 text-rose-500"
                )}>
                  {(totalCapitalInvested > 0 ? (((totalMarket + holdingsCash.totalHome) - totalCapitalInvested) / totalCapitalInvested) * 100 : 0) >= 0 ? '+' : ''}{(totalCapitalInvested > 0 ? (((totalMarket + holdingsCash.totalHome) - totalCapitalInvested) / totalCapitalInvested) * 100 : 0).toFixed(2)}%
                </span>
              )}
            </div>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1 flex items-center gap-1">Book Value <span className="text-[9px] lowercase opacity-70">(inc. reinvestments)</span></p>
            <p className={cn(
              "text-2xl font-extrabold tracking-tight num transition-all duration-300",
              isBlurred && "filter blur-md select-none pointer-events-none"
            )}>{formatCurrency(totalBook, homeCurrency)}</p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Unrealized Gain</p>
            <p className={cn(
              'text-2xl font-extrabold tracking-tight num transition-all duration-300',
              isBlurred && 'filter blur-md select-none pointer-events-none',
              totalGain >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            )}>
              {totalGain >= 0 ? '+' : ''}{formatCurrency(totalGain, homeCurrency)}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1 flex items-center gap-1">ROIC <span className="text-[9px] lowercase opacity-70">(return on capital)</span></p>
            <p className={cn(
              'text-2xl font-extrabold tracking-tight num transition-all duration-300',
              isBlurred && 'filter blur-md select-none pointer-events-none',
              roic >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            )}>
              {roic >= 0 ? '+' : ''}{roic.toFixed(2)}%
            </p>
          </div>
          <div className="text-left md:ml-auto">
            <p className="text-[10px] text-muted-foreground">All values in <span className="font-semibold text-foreground">{homeCurrency}</span></p>
            {usdCadRate && <p className="text-[10px] text-muted-foreground">1 USD = {usdCadRate.toFixed(4)} CAD</p>}
          </div>
        </div>

        {/* Right side: Mini Pie Chart & Legend */}
        <div className="flex items-center gap-4 border-t md:border-t-0 md:border-l border-border/50 pt-4 md:pt-0 md:pl-6 justify-center md:justify-start">
          {categoryBreakdown.length > 0 ? (
            <>
              <div className="w-[80px] h-[80px] flex-shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryBreakdown}
                      cx="50%"
                      cy="50%"
                      innerRadius={22}
                      outerRadius={38}
                      dataKey="value"
                      stroke="none"
                    >
                      {categoryBreakdown.map((item, index) => (
                        <Cell key={`cell-${index}`} fill={item.color} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 max-h-[85px] overflow-y-auto pr-1 text-[10px]">
                {categoryBreakdown.map((item, idx) => (
                  <div key={idx} className="flex items-center gap-1.5 whitespace-nowrap text-muted-foreground font-medium">
                    <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }} />
                    <span className="truncate max-w-[120px] text-foreground" title={item.name}>{item.name}</span>
                    <span className="font-mono text-foreground font-bold">{item.percentage.toFixed(0)}%</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="text-xs text-muted-foreground/50 py-4 italic text-center w-full">
              No asset allocation data
            </div>
          )}
        </div>
      </div>

      {/* Period Change Cards for Current Holdings */}
      <div className="mb-4">
        <div className="flex flex-wrap items-center justify-between mb-3 gap-2">
          <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Current Holdings Performance</h2>
          {missingSymbolsToFix.length > 0 && (
            <Button variant="ghost" size="sm" className="text-amber-500 hover:text-amber-600 h-7" onClick={() => setShowMissingSymbolsModal(true)}>
              <AlertTriangle className="h-3.5 w-3.5 mr-1.5" />
              {missingSymbolsToFix.length} Missing Symbol{missingSymbolsToFix.length !== 1 ? 's' : ''}
            </Button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4">
          {([
            { label: '1 Month', key: '1mo' },
            { label: '3 Months', key: '3mo' },
            { label: '6 Months', key: '6mo' },
            { label: 'YTD', key: 'ytd' },
            { label: '1 Year', key: '1y' },
            { label: '3 Years', key: '3y' },
            { label: '5 Years', key: '5y' }
          ] as const).map(({ label, key }) => {
            const val = changes[key];
            if (!val || val.loading) {
              return (
                <div key={key} className="p-3 rounded-lg border bg-card/30 flex flex-col items-center justify-center min-h-[72px]">
                  <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mb-1">{label}</div>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-muted-foreground/50" />
                </div>
              );
            }
            if (val.pct === null || val.pct === undefined) {
              return (
                <div key={key} className="p-3 rounded-lg border bg-card/30 flex flex-col items-center justify-center min-h-[72px] text-center">
                  <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mb-1">{label}</div>
                  <span className="text-xs text-muted-foreground/60 font-medium">N/A <br/><span className="text-[9px]">(Check console)</span></span>
                </div>
              );
            }
            const isPos = val.pct >= 0;
            return (
              <div key={key} className="p-3 rounded-lg border bg-card/60 flex flex-col items-center justify-center shadow-sm min-h-[72px]">
                <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mb-1">{label}</div>
                <div className={cn("text-base font-bold flex items-center gap-1", isPos ? "text-emerald-500" : "text-rose-500")}>
                  {isPos ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                  {formatPercent(val.pct)}
                </div>
                <div className={cn("text-[10px] font-medium opacity-80", isPos ? "text-emerald-500" : "text-rose-500")}>
                  {isPos ? '+' : ''}{formatCurrency(val.dollar || 0, homeCurrency as any)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Mobile Responsive Card View */}
      <div className="md:hidden space-y-2.5">
        {sortedRows.length === 0 ? (
          <div className="glass-card rounded-lg p-8 text-center text-sm text-muted-foreground">
            No holdings found
          </div>
        ) : (
          sortedRows.map((h) => (
            <div
              key={`mobile-${h.id}`}
              className="glass-card rounded-xl p-3.5 space-y-2.5 border border-border/70"
            >
              <div className="flex items-start justify-between gap-2">
                <div
                  className="min-w-0 cursor-pointer"
                  onClick={() => {
                    const sec = securityMap.get(h.securityId);
                    openSecurityPanel(
                      h.sec?.symbol || '',
                      h.sec?.name || '',
                      sec ? mapExchangeToGoogle(sec.exchange) : undefined
                    );
                  }}
                >
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono text-xs font-bold bg-muted px-1.5 py-0.5 rounded">
                      {h.sec?.symbol || '—'}
                    </span>
                    {!consolidated && h.acct?.name && (
                      <Badge variant="outline" className="text-[10px] py-0 px-1.5 font-normal">
                        {h.acct.name}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs font-medium text-foreground truncate mt-1">
                    {h.sec?.name || 'Unknown'}
                  </p>
                </div>
                <div
                  className={cn(
                    "text-right font-mono transition-all duration-300 shrink-0",
                    isBlurred && "filter blur-md select-none pointer-events-none"
                  )}
                >
                  <p className="text-sm font-bold text-foreground">
                    {formatCurrency(h.marketValue, (h.price?.currency || h.sec?.currency || homeCurrency) as 'CAD' | 'USD')}
                  </p>
                  <p
                    className={cn(
                      "text-[11px] font-semibold",
                      h.gain >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                    )}
                  >
                    {h.gain >= 0 ? '+' : ''}
                    {formatCurrency(h.gain, homeCurrency)} ({formatPercent(h.gainPct)})
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border/50 text-[11px]">
                <div>
                  <span className="text-muted-foreground block">Shares</span>
                  <span className="font-mono font-medium">{formatNumber(h.shares, 4)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Avg Cost</span>
                  <span className="font-mono font-medium">
                    {formatCurrency(h.averageCost, (h.sec?.currency || h.acct?.currency || homeCurrency) as 'CAD' | 'USD')}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-muted-foreground block">Mkt Price</span>
                  <button
                    type="button"
                    onClick={() =>
                      handlePromptManualPrice(
                        h.sec?.symbol || '',
                        h.price?.price ?? 0,
                        h.price?.currency ?? h.sec?.currency ?? 'USD'
                      )
                    }
                    className="font-mono font-medium inline-flex items-center gap-1 hover:text-primary"
                  >
                    <span>
                      {h.price ? formatCurrency(h.price.price, h.price.currency) : 'Set'}
                    </span>
                    <Edit className="h-2.5 w-2.5 text-muted-foreground" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block glass-card rounded-lg overflow-hidden">
        <div className="overflow-x-auto max-h-[75vh] lg:max-h-[calc(100vh-220px)] min-h-[450px] custom-scrollbar">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-background/95 backdrop-blur-sm z-10 shadow-sm border-b border-border/50">
              <tr className="group/headers">
                {!consolidated && (
                  <th 
                    className="text-left px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none"
                    onClick={() => toggleSort('account')}
                  >
                    <div className="flex items-center gap-1">
                      Account 
                      {sortCol === 'account' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover/headers:opacity-50" />}
                    </div>
                  </th>
                )}
                <th 
                  className="text-left px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort('security')}
                >
                  <div className="flex items-center gap-1">
                    Security 
                    {sortCol === 'security' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover/headers:opacity-50" />}
                  </div>
                </th>
                <th 
                  className="text-left px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort('symbol')}
                >
                  <div className="flex items-center gap-1">
                    Ticker 
                    {sortCol === 'symbol' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover/headers:opacity-50" />}
                  </div>
                </th>
                <th 
                  className="text-left px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort('assetClass')}
                >
                  <div className="flex items-center gap-1">
                    Asset Class 
                    {sortCol === 'assetClass' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover/headers:opacity-50" />}
                  </div>
                </th>
                <th 
                  className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort('shares')}
                >
                  <div className="flex items-center justify-end gap-1">
                    Shares 
                    {sortCol === 'shares' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover/headers:opacity-50" />}
                  </div>
                </th>
                <th 
                  className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort('avgCost')}
                >
                  <div className="flex items-center justify-end gap-1">
                    Avg Cost 
                    {sortCol === 'avgCost' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover/headers:opacity-50" />}
                  </div>
                </th>
                <th 
                  className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort('bookValue')}
                >
                  <div className="flex items-center justify-end gap-1">
                    Book Value 
                    {sortCol === 'bookValue' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover/headers:opacity-50" />}
                  </div>
                </th>
                <th 
                  className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort('mktPrice')}
                >
                  <div className="flex items-center justify-end gap-1">
                    Mkt Price 
                    {sortCol === 'mktPrice' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover/headers:opacity-50" />}
                  </div>
                </th>
                <th 
                  className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort('mktValue')}
                >
                  <div className="flex items-center justify-end gap-1">
                    Mkt Value 
                    {sortCol === 'mktValue' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover/headers:opacity-50" />}
                  </div>
                </th>
                <th 
                  className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort('gain')}
                >
                  <div className="flex items-center justify-end gap-1">
                    Gain/Loss 
                    {sortCol === 'gain' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover/headers:opacity-50" />}
                  </div>
                </th>
                <th 
                  className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort('totalReturn')}
                >
                  <div className="flex items-center justify-end gap-1">
                    Total Gain/Loss 
                    {sortCol === 'totalReturn' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover/headers:opacity-50" />}
                  </div>
                </th>
                <th 
                  className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort('dayChg')}
                >
                  <div className="flex items-center justify-end gap-1">
                    Day Chg 
                    {sortCol === 'dayChg' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover/headers:opacity-50" />}
                  </div>
                </th>
                <th className="text-center px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground w-36">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {sortedRows.length === 0 && (
                <tr>
                  <td colSpan={consolidated ? 12 : 13} className="text-center py-12 text-muted-foreground">No holdings found</td>
                </tr>
              )}
              {consolidated ? (
                sortedRows.map(h => (
                  <tr key={h.id} data-testid={`row-holding-${h.id}`}
                    className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                    {!consolidated && (
                      <td className="px-3 py-2">
                        <div>
                          <p className="text-xs font-medium">{h.acct?.name}</p>
                          <p className="text-xs text-muted-foreground">{h.acct?.type}</p>
                        </div>
                      </td>
                    )}
                    <td 
                      className="px-3 py-2 cursor-pointer hover:bg-muted/50 group transition-colors"
                      onClick={() => {
                        const sec = securityMap.get(h.securityId);
                        openSecurityPanel(h.sec?.symbol || '', h.sec?.name || '', sec ? mapExchangeToGoogle(sec.exchange) : undefined);
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-xs max-w-[160px] truncate group-hover:text-primary font-medium transition-colors">{h.sec?.name || 'Unknown'}</p>
                          <p className="text-xs text-muted-foreground">{h.sec?.type}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2 cursor-pointer" onClick={() => {
                      const sec = securityMap.get(h.securityId);
                      openSecurityPanel(h.sec?.symbol || '', h.sec?.name || '', sec ? mapExchangeToGoogle(sec.exchange) : undefined);
                    }}>
                      {h.sec?.homepageUrl ? (
                        <a 
                          href={h.sec.homepageUrl} 
                          target="_blank" 
                          rel="noopener noreferrer" 
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 font-mono text-xs font-semibold bg-muted px-1.5 py-0.5 rounded hover:bg-primary hover:text-primary-foreground transition-colors"
                        >
                          {h.sec?.symbol}
                          <Link2 className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="font-mono text-xs font-semibold bg-muted px-1.5 py-0.5 rounded hover:bg-primary hover:text-primary-foreground transition-colors">{h.sec?.symbol}</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {renderAssetClassBadges(h.sec)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs">{formatNumber(h.shares, 4)}</td>
                    <td className="px-3 py-2 text-right font-mono text-xs">{formatCurrency(h.averageCost, (h.sec?.currency || h.acct?.currency) as 'CAD' | 'USD')}</td>
                    <td className="px-3 py-2 text-right font-mono text-xs">
                      <div className={cn("transition-all duration-300", isBlurred && "filter blur-md select-none pointer-events-none")}>
                        <div>{formatCurrency(h.bookValue, (h.sec?.currency || h.acct?.currency) as 'CAD' | 'USD')}</div>
                        {((h.sec?.currency || h.acct?.currency) !== homeCurrency) && (
                          <div className="text-[9px] text-muted-foreground font-normal">{formatCurrency(h.homeBookValue, homeCurrency)}</div>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs">
                      {h.price ? (
                        <div className="flex items-center justify-end gap-1 group/price">
                          <span>{formatCurrency(h.price.price, h.price.currency)}</span>
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-4 w-4 opacity-0 group-hover/price:opacity-100 focus-visible:opacity-100 p-0 text-muted-foreground hover:text-primary transition-opacity cursor-pointer"
                            title="Manually edit price"
                            onClick={() => handlePromptManualPrice(h.sec?.symbol || '', h.price?.price ?? 0, h.price?.currency ?? 'USD')}
                          >
                            <Edit className="h-3 w-3" />
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-1 group/price">
                          <span className="text-muted-foreground">—</span>
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-4 w-4 opacity-0 group-hover/price:opacity-100 focus-visible:opacity-100 p-0 text-muted-foreground hover:text-primary transition-opacity cursor-pointer"
                            title="Manually enter price"
                            onClick={() => handlePromptManualPrice(h.sec?.symbol || '', 0, h.sec?.currency || 'USD')}
                          >
                            <Edit className="h-3 w-3" />
                          </Button>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs font-medium">
                      <div className={cn("transition-all duration-300", isBlurred && "filter blur-md select-none pointer-events-none")}>
                        <div>{formatCurrency(h.marketValue, h.price?.currency || h.sec?.currency)}</div>
                        {((h.price?.currency || h.sec?.currency) !== homeCurrency) && (
                          <div className="text-[9px] text-muted-foreground font-normal">{formatCurrency(h.homeMarketValue, homeCurrency)}</div>
                        )}
                      </div>
                    </td>
                    <td className={cn('px-3 py-2 text-right font-mono text-xs font-semibold', h.gain >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
                      <div className={cn("transition-all duration-300 flex items-center justify-end gap-1", isBlurred && "filter blur-md select-none pointer-events-none")}>
                        {h.gain >= 0 ? <TrendingUp className="h-3 w-3 inline shrink-0" /> : <TrendingDown className="h-3 w-3 inline shrink-0" />}
                        <span>
                          {h.gain >= 0 ? '+' : ''}{formatCurrency(h.gain, homeCurrency)}{' '}
                          <span className="font-normal text-[11px] opacity-90">({formatPercent(h.gainPct)})</span>
                        </span>
                      </div>
                    </td>
                    <td className={cn('px-3 py-2 text-right font-mono text-xs font-semibold', h.totalReturn >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
                      <div className={cn("transition-all duration-300 flex items-center justify-end gap-1", isBlurred && "filter blur-md select-none pointer-events-none")}>
                        {h.totalReturn >= 0 ? <TrendingUp className="h-3 w-3 inline shrink-0" /> : <TrendingDown className="h-3 w-3 inline shrink-0" />}
                        <span>
                          {h.totalReturn >= 0 ? '+' : ''}{formatCurrency(h.totalReturn, homeCurrency)}{' '}
                          <span className="font-normal text-[11px] opacity-90">({formatPercent(h.totalReturnPct)})</span>
                        </span>
                      </div>
                    </td>
                    <td className={cn('px-3 py-2 text-right font-mono text-xs', (h.dayChangePct || h.price?.change || 0) >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                      {h.price ? formatPercent(h.dayChangePct) : '—'}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7" asChild title="View Transactions">
                          <Link href={`/transactions?security=${h.securityId}${accountFilter.length === 1 ? `&account=${accountFilter[0]}` : ''}`}>
                            <History className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" asChild title="Capital Gains Report">
                          <Link href={`/reports?tab=capgains&security=${h.securityId}`}>
                            <Coins className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" asChild title="Sell Calculator">
                          <Link href={`/sell-calculator?holding=${h.id}`}>
                            <Calculator className="h-3.5 w-3.5 text-emerald-600" />
                          </Link>
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" asChild title="Performance Report">
                          <Link href={`/reports?tab=performance&security=${h.securityId}`}>
                            <LineChart className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" asChild title="Income Report">
                          <Link href={`/reports?tab=income&security=${h.securityId}`}>
                            <DollarSign className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                grouped && Object.entries(grouped).map(([acctId, group]) => {
                  const isCollapsed = !!collapsedAccounts[acctId];
                  return (
                    <React.Fragment key={acctId}>
                      {/* Collapsible Account Header Row */}
                      <tr 
                        className="bg-muted/40 hover:bg-muted/65 transition-colors border-t border-b border-border/80 font-medium cursor-pointer select-none" 
                        onClick={() => toggleAccountCollapse(acctId)}
                      >
                        <td colSpan={6} className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            {isCollapsed ? <ChevronRight className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                            <span className="font-bold text-sm text-foreground">{group.account?.name || 'Unknown Account'}</span>
                            <span className="text-[10px] bg-muted px-1.5 py-0.5 rounded font-mono uppercase text-muted-foreground">{group.account?.type}</span>
                            {group.account?.institution && (
                              <span className="text-[10px] bg-muted px-1.5 py-0.5 rounded font-mono uppercase text-muted-foreground">{group.account?.institution}</span>
                            )}
                            {group.account?.ownership && (
                              <span className="text-[10px] bg-blue-500/10 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 rounded font-mono uppercase font-bold">{group.account?.ownership}</span>
                            )}
                            <span className="text-xs text-muted-foreground font-normal">({group.rows.length} assets)</span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs font-bold text-foreground">
                          <div className={cn("transition-all duration-300", isBlurred && "filter blur-md select-none pointer-events-none")}>
                            {formatCurrency(group.totalBook, homeCurrency)}
                          </div>
                        </td>
                        <td></td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs font-bold text-foreground">
                          <div className={cn("transition-all duration-300", isBlurred && "filter blur-md select-none pointer-events-none")}>
                            {formatCurrency(group.totalMarket, homeCurrency)}
                          </div>
                        </td>
                        <td className={cn("px-3 py-2.5 text-right font-mono text-xs font-bold", group.totalGain >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                          <div className={cn("transition-all duration-300 flex items-center justify-end gap-1", isBlurred && "filter blur-md select-none pointer-events-none")}>
                            {group.totalGain >= 0 ? <TrendingUp className="h-3 w-3 inline shrink-0" /> : <TrendingDown className="h-3 w-3 inline shrink-0" />}
                            <span>
                              {group.totalGain >= 0 ? '+' : ''}{formatCurrency(group.totalGain, homeCurrency)}{' '}
                              <span className="font-normal text-[11px] opacity-90">({formatPercent(group.totalBook > 0 ? (group.totalGain / group.totalBook) * 100 : 0)})</span>
                            </span>
                          </div>
                        </td>
                        <td className={cn("px-3 py-2.5 text-right font-mono text-xs font-bold", group.totalReturn >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                          <div className={cn("transition-all duration-300 flex items-center justify-end gap-1", isBlurred && "filter blur-md select-none pointer-events-none")}>
                            {group.totalReturn >= 0 ? <TrendingUp className="h-3 w-3 inline shrink-0" /> : <TrendingDown className="h-3 w-3 inline shrink-0" />}
                            <span>
                              {group.totalReturn >= 0 ? '+' : ''}{formatCurrency(group.totalReturn, homeCurrency)}{' '}
                              <span className="font-normal text-[11px] opacity-90">({formatPercent(group.totalBuys > 0 ? (group.totalReturn / group.totalBuys) * 100 : 0)})</span>
                            </span>
                          </div>
                        </td>
                        <td></td>
                        <td></td>
                      </tr>

                      {/* Group Child Rows */}
                      {!isCollapsed && group.rows.map(h => (
                        <tr key={h.id} data-testid={`row-holding-${h.id}`}
                          className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors">
                          <td className="px-3 py-2">
                            <div className="flex items-center pl-4 text-xs text-muted-foreground/30 font-mono">└─</div>
                          </td>
                          <td 
                            className="px-3 py-2 cursor-pointer hover:bg-muted/50 group transition-colors"
                            onClick={() => {
                              const sec = securityMap.get(h.securityId);
                              openSecurityPanel(h.sec?.symbol || '', h.sec?.name || '', sec ? mapExchangeToGoogle(sec.exchange) : undefined);
                            }}
                          >
                            <div className="flex items-center justify-between">
                              <div>
                                <p className="text-xs max-w-[160px] truncate group-hover:text-primary font-medium transition-colors">{h.sec?.name || 'Unknown'}</p>
                                <p className="text-xs text-muted-foreground">{h.sec?.type}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2 cursor-pointer" onClick={() => {
                            const sec = securityMap.get(h.securityId);
                            openSecurityPanel(h.sec?.symbol || '', h.sec?.name || '', sec ? mapExchangeToGoogle(sec.exchange) : undefined);
                          }}>
                            {h.sec?.homepageUrl ? (
                              <a 
                                href={h.sec.homepageUrl} 
                                target="_blank" 
                                rel="noopener noreferrer" 
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 font-mono text-xs font-semibold bg-muted px-1.5 py-0.5 rounded hover:bg-primary hover:text-primary-foreground transition-colors"
                              >
                                {h.sec?.symbol}
                                <Link2 className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="font-mono text-xs font-semibold bg-muted px-1.5 py-0.5 rounded hover:bg-primary hover:text-primary-foreground transition-colors">{h.sec?.symbol}</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {renderAssetClassBadges(h.sec)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-xs">{formatNumber(h.shares, 4)}</td>
                          <td className="px-3 py-2 text-right font-mono text-xs">{formatCurrency(h.averageCost, (h.sec?.currency || h.acct?.currency) as 'CAD' | 'USD')}</td>
                          <td className="px-3 py-2 text-right font-mono text-xs">
                            <div className={cn("transition-all duration-300", isBlurred && "filter blur-md select-none pointer-events-none")}>
                              <div>{formatCurrency(h.bookValue, (h.sec?.currency || h.acct?.currency) as 'CAD' | 'USD')}</div>
                              {((h.sec?.currency || h.acct?.currency) !== homeCurrency) && (
                                <div className="text-[9px] text-muted-foreground font-normal">{formatCurrency(h.homeBookValue, homeCurrency)}</div>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-xs">
                            {h.price ? (
                              <div className="flex items-center justify-end gap-1 group/price">
                                <span>{formatCurrency(h.price.price, h.price.currency)}</span>
                                <Button 
                                  variant="ghost" 
                                  size="icon" 
                                  className="h-4 w-4 opacity-0 group-hover/price:opacity-100 p-0 text-muted-foreground hover:text-primary transition-opacity cursor-pointer"
                                  title="Manually edit price"
                                  onClick={() => handlePromptManualPrice(h.sec?.symbol || '', h.price?.price ?? 0, h.price?.currency ?? 'USD')}
                                >
                                  <Edit className="h-3 w-3" />
                                </Button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-end gap-1 group/price">
                                <span className="text-muted-foreground">—</span>
                                <Button 
                                  variant="ghost" 
                                  size="icon" 
                                  className="h-4 w-4 opacity-0 group-hover/price:opacity-100 p-0 text-muted-foreground hover:text-primary transition-opacity cursor-pointer"
                                  title="Manually enter price"
                                  onClick={() => handlePromptManualPrice(h.sec?.symbol || '', 0, h.sec?.currency || 'USD')}
                                >
                                  <Edit className="h-3 w-3" />
                                </Button>
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-xs font-medium">
                            <div className={cn("transition-all duration-300", isBlurred && "filter blur-md select-none pointer-events-none")}>
                              <div>{formatCurrency(h.marketValue, h.price?.currency || h.sec?.currency)}</div>
                              {((h.price?.currency || h.sec?.currency) !== homeCurrency) && (
                                <div className="text-[9px] text-muted-foreground font-normal">{formatCurrency(h.homeMarketValue, homeCurrency)}</div>
                              )}
                            </div>
                          </td>
                          <td className={cn('px-3 py-2 text-right font-mono text-xs font-semibold', h.gain >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
                            <div className={cn("transition-all duration-300 flex items-center justify-end gap-1", isBlurred && "filter blur-md select-none pointer-events-none")}>
                              {h.gain >= 0 ? <TrendingUp className="h-3 w-3 inline shrink-0" /> : <TrendingDown className="h-3 w-3 inline shrink-0" />}
                              <span>
                                {h.gain >= 0 ? '+' : ''}{formatCurrency(h.gain, homeCurrency)}{' '}
                                <span className="font-normal text-[11px] opacity-90">({formatPercent(h.gainPct)})</span>
                              </span>
                            </div>
                          </td>
                          <td className={cn('px-3 py-2 text-right font-mono text-xs font-semibold', h.totalReturn >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
                            <div className={cn("transition-all duration-300 flex items-center justify-end gap-1", isBlurred && "filter blur-md select-none pointer-events-none")}>
                              {h.totalReturn >= 0 ? <TrendingUp className="h-3 w-3 inline shrink-0" /> : <TrendingDown className="h-3 w-3 inline shrink-0" />}
                              <span>
                                {h.totalReturn >= 0 ? '+' : ''}{formatCurrency(h.totalReturn, homeCurrency)}{' '}
                                <span className="font-normal text-[11px] opacity-90">({formatPercent(h.totalReturnPct)})</span>
                              </span>
                            </div>
                          </td>
                          <td className={cn('px-3 py-2 text-right font-mono text-xs', (h.dayChangePct || h.price?.change || 0) >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                            {h.price ? formatPercent(h.dayChangePct) : '—'}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <Button variant="ghost" size="icon" className="h-7 w-7" asChild title="View Transactions">
                                <Link href={`/transactions?security=${h.securityId}&account=${h.accountId}`}>
                                  <History className="h-3.5 w-3.5" />
                                </Link>
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7" asChild title="Capital Gains Report">
                                <Link href={`/reports?tab=capgains&security=${h.securityId}`}>
                                  <Coins className="h-3.5 w-3.5" />
                                </Link>
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7" asChild title="Sell Calculator">
                                <Link href={`/sell-calculator?holding=${h.id}`}>
                                  <Calculator className="h-3.5 w-3.5 text-emerald-600" />
                                </Link>
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7" asChild title="Performance Report">
                                <Link href={`/reports?tab=performance&security=${h.securityId}`}>
                                  <LineChart className="h-3.5 w-3.5" />
                                </Link>
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7" asChild title="Income Report">
                                <Link href={`/reports?tab=income&security=${h.securityId}`}>
                                  <DollarSign className="h-3.5 w-3.5" />
                                </Link>
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      
                      {/* Cash Row for the Account */}
                      {!isCollapsed && (() => {
                        const acct = group.account;
                        if (!acct || !acct.balances) return null;
                        
                        const ccyBalances = Object.entries(acct.balances).filter(([_, bal]) => Math.abs(Number(bal)) > 0.001);
                        if (ccyBalances.length === 0) return null;
                        
                        return ccyBalances.map(([ccy, bal]) => {
                          const cashAmt = Number(bal);
                          let homeCashAmt = cashAmt;
                          const rate = usdCadRate || 1;
                          if (homeCurrency === 'CAD' && ccy === 'USD') homeCashAmt *= rate;
                          else if (homeCurrency === 'USD' && ccy === 'CAD') homeCashAmt /= rate;
                          
                          return (
                            <tr key={`cash-${acct.id}-${ccy}`} className="border-b border-border last:border-0 hover:bg-muted/10 transition-colors">
                              <td className="px-3 py-2">
                                <div className="flex items-center pl-4 text-xs text-muted-foreground/30 font-mono">└─</div>
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-1.5">
                                  <Coins className="h-3.5 w-3.5 text-muted-foreground" />
                                  <span className="text-xs font-semibold text-foreground">Cash Balance ({ccy})</span>
                                </div>
                              </td>
                              <td className="px-3 py-2">
                                <span className="font-mono text-[10px] bg-muted px-1.5 py-0.5 rounded text-muted-foreground font-semibold">CASH</span>
                              </td>
                              <td className="px-3 py-2">
                                <Badge variant="outline" className="text-[9px] uppercase font-mono py-0">{ccy}</Badge>
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-xs">—</td>
                              <td className="px-3 py-2 text-right font-mono text-xs">—</td>
                              <td className="px-3 py-2 text-right font-mono text-xs">
                                <div className={cn("transition-all duration-300", isBlurred && "filter blur-md select-none pointer-events-none")}>
                                  <div>{formatCurrency(cashAmt, ccy as any)}</div>
                                </div>
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-xs">—</td>
                              <td className="px-3 py-2 text-right font-mono text-xs font-medium">
                                <div className={cn("transition-all duration-300", isBlurred && "filter blur-md select-none pointer-events-none")}>
                                  <div>{formatCurrency(cashAmt, ccy as any)}</div>
                                  {ccy !== homeCurrency && (
                                    <div className="text-[9px] text-muted-foreground font-normal">{formatCurrency(homeCashAmt, homeCurrency)}</div>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-xs font-semibold">—</td>
                              <td className="px-3 py-2 text-right font-mono text-xs font-semibold">—</td>
                              <td className="px-3 py-2 text-right font-mono text-xs">—</td>
                              <td className="px-3 py-2 text-center">
                                <div className="flex items-center justify-center gap-1">
                                  <Button variant="ghost" size="icon" className="h-7 w-7" asChild title="View Transactions">
                                    <Link href={`/transactions?account=${acct.id}`}>
                                      <History className="h-3.5 w-3.5" />
                                    </Link>
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          );
                        });
                      })()}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Sheet open={!!selectedSecurity} onOpenChange={(open) => !open && setSelectedSecurity(null)}>
        <SheetContent style={{ maxWidth: "100vw", width: `${panelWidth}px` }} className="w-full sm:max-w-none sm: overflow-y-auto border-l border-border p-0 flex flex-col transition-all duration-300">
          <div className="p-6 pb-2 border-b">
            <SheetHeader>
              <SheetTitle className="text-2xl font-bold tracking-tight flex items-center justify-between">
                <div>
                  {selectedSecurity?.name}
                  <Badge variant="outline" className="ml-3 font-mono align-middle bg-primary/5 text-primary">
                    {selectedSecurity?.symbol}
                  </Badge>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setPanelWidth(600)}>Normal</Button>
                  <Button variant="outline" size="sm" onClick={() => setPanelWidth(900)}>Wide</Button>
                  <Button variant="outline" size="sm" onClick={() => setEditSecurityOpen(true)}>
                    <Edit className="h-4 w-4 mr-1" /> Edit
                  </Button>
                </div>
              </SheetTitle>
              <SheetDescription>
                Company research, latest news, and charting
              </SheetDescription>
            </SheetHeader>
          </div>
          
          <div className="flex-1 overflow-y-auto p-6 space-y-8 bg-muted/20">
            <Tabs defaultValue="chart" className="w-full space-y-6">
              <TabsList className="grid grid-cols-2 w-full max-w-[280px] mx-auto">
                <TabsTrigger value="chart" className="text-xs">Chart View</TabsTrigger>
                <TabsTrigger value="info" className="text-xs">Security Info</TabsTrigger>
              </TabsList>

              <TabsContent value="chart" className="space-y-4 mt-0">
                {/* Iframe section */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold flex items-center gap-2">
                      <LineChart className="h-4 w-4 text-primary" /> Charting
                    </h3>
                    <div className="flex items-center gap-2">
                        <a 
                          href={`${appSettings.tradingViewChartUrl || 'https://www.tradingview.com/chart/'}?symbol=${selectedSecurity?.symbol?.split('.')[0]}`} 
                          target="_blank" 
                          rel="noreferrer"
                          title="Right-click and select 'Open in split screen' if your browser supports it"
                          className="text-[11px] bg-muted hover:bg-muted/80 text-muted-foreground px-2 py-1 rounded-md transition-colors"
                        >
                          TradingView <ExternalLink className="inline h-2.5 w-2.5 ml-0.5" />
                        </a>
                        <a 
                          href={`${appSettings.yahooFinanceUrl?.replace('/chart/', '/quote/') || 'https://finance.yahoo.com/quote/'}${selectedSecurity?.symbol}`} 
                          target="_blank" 
                          rel="noreferrer"
                          title="Right-click and select 'Open in split screen' if your browser supports it"
                          className="text-[11px] bg-muted hover:bg-muted/80 text-muted-foreground px-2 py-1 rounded-md transition-colors"
                        >
                          Yahoo <ExternalLink className="inline h-2.5 w-2.5 ml-0.5" />
                        </a>
                        <a 
                          href={`${appSettings.googleFinanceUrl || 'https://www.google.com/finance/quote/'}${selectedSecurity?.symbol?.split('.')[0]}:NASDAQ`} 
                          target="_blank" 
                          rel="noreferrer"
                          title="Right-click and select 'Open in split screen' if your browser supports it"
                          className="text-[11px] bg-muted hover:bg-muted/80 text-muted-foreground px-2 py-1 rounded-md transition-colors"
                        >
                          Google <ExternalLink className="inline h-2.5 w-2.5 ml-0.5" />
                        </a>
                    </div>
                  </div>
                  <div className="h-[450px] w-full rounded-xl border shadow-sm bg-card overflow-hidden">
                    {selectedSecurity?.symbol && (
                      <iframe 
                        src={`${appSettings.tradingViewWidgetUrl || 'https://s.tradingview.com/widgetembed/'}?symbol=${selectedSecurity.symbol.split('.')[0]}&interval=D&hidesidetoolbar=1&symboledit=1&saveimage=1&toolbarbg=f1f3f6&studies=%5B%5D&theme=light&style=1&timezone=Etc%2FUTC`}
                        className="w-full h-full border-0"
                        title={`${selectedSecurity.symbol} Chart`}
                      />
                    )}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="info" className="space-y-5 mt-0">
                {(() => {
                  const selectedSec = securities.find(s => s.symbol === selectedSecurity?.symbol);
                  if (!selectedSec) return <div className="text-xs text-muted-foreground">Security not found.</div>;
                  
                  const profileUrl = selectedSec.portfolioInfoUrl || selectedSec.homepageUrl;
                  const isEtf = selectedSec.type === 'ETF';

                  let displayMer = selectedSec.mer;
                  let displayYield = selectedSec.yield;
                  let displaySummary = selectedSec.summary;
                  
                  if (activeSource === 'yahoo' && rawYahooData) {
                    const rawMer = rawYahooData.defaultKeyStatistics?.expenseRatio ?? rawYahooData.fundProfile?.feesExpensesInvestment?.annualReportExpenseRatio;
                    if (rawMer != null) {
                      displayMer = rawMer * 100;
                    }
                    const rawYield = rawYahooData.summaryDetail?.yield ?? rawYahooData.summaryDetail?.dividendYield ?? rawYahooData.defaultKeyStatistics?.yield;
                    if (rawYield != null) {
                      displayYield = rawYield * 100;
                    }
                    const rawDesc = rawYahooData.assetProfile?.longBusinessSummary || rawYahooData.assetProfile?.description;
                    if (rawDesc != null) {
                      displaySummary = rawDesc;
                    }
                  }
                  
                  return (
                    <div className="space-y-5">
                      {/* Source Toggle Header */}
                      <div className="flex items-center justify-between p-3 bg-muted/40 rounded-lg border border-border/40">
                        <div className="flex items-center gap-2">
                          <Globe className="h-4 w-4 text-primary" />
                          <span className="text-xs font-semibold">Source:</span>
                          <div className="flex bg-muted p-0.5 rounded-md border border-border">
                            <button
                              type="button"
                              className={cn(
                                "text-[10px] px-2.5 py-1 rounded font-semibold transition-all duration-150 cursor-pointer",
                                activeSource === 'yahoo'
                                  ? "bg-background text-foreground shadow-sm font-bold"
                                  : "text-muted-foreground hover:text-foreground"
                              )}
                              onClick={() => setActiveSource('yahoo')}
                            >
                              Yahoo Finance
                            </button>
                            <button
                              type="button"
                              className={cn(
                                "text-[10px] px-2.5 py-1 rounded font-semibold transition-all duration-150 cursor-pointer",
                                activeSource === 'fmp'
                                  ? "bg-background text-foreground shadow-sm font-bold"
                                  : "text-muted-foreground hover:text-foreground"
                              )}
                              onClick={() => setActiveSource('fmp')}
                            >
                              FMP API
                            </button>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[10px] px-2.5 font-semibold bg-background"
                            onClick={() => handleRefreshProfileCache(selectedSec.id)}
                            disabled={refreshingProfile}
                          >
                            <RefreshCw className={cn("h-3 w-3 mr-1.5", refreshingProfile && "animate-spin")} />
                            Refresh {activeSource === 'yahoo' ? 'Yahoo' : 'FMP'}
                          </Button>
                          {profileUrl && (
                            <a 
                              href={profileUrl} 
                              target="_blank" 
                              rel="noreferrer"
                              className="text-[10px] h-7 bg-primary text-primary-foreground hover:bg-primary/95 px-2.5 rounded-md transition-colors flex items-center gap-1 font-semibold"
                            >
                              Open Live Page <ExternalLink className="h-3 w-3 ml-0.5" />
                            </a>
                          )}
                        </div>
                      </div>

                      {/* Fundamentals Card */}
                      <div className="grid grid-cols-2 gap-4">
                        <div className="p-4 rounded-xl border bg-card/60 shadow-sm flex flex-col justify-center">
                          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-bold mb-1">Expense Ratio (MER)</p>
                          <p className="text-xl font-black tracking-tight font-mono text-primary">
                            {displayMer != null ? `${displayMer.toFixed(2)}%` : '—'}
                          </p>
                        </div>
                        <div className="p-4 rounded-xl border bg-card/60 shadow-sm flex flex-col justify-center">
                          <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-bold mb-1">Dividend Yield</p>
                          <p className="text-xl font-black tracking-tight font-mono text-primary">
                            {displayYield != null ? `${displayYield.toFixed(2)}%` : '—'}
                          </p>
                        </div>
                      </div>

                      {/* Summary Description */}
                      {displaySummary && (
                        <div className="p-4 rounded-xl border bg-card/60 shadow-sm space-y-2">
                          <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Description</h4>
                          <p className="text-xs leading-relaxed text-foreground/80 text-justify">{displaySummary}</p>
                        </div>
                      )}

                      {/* Asset Class breakdown */}
                      <div className="p-4 rounded-xl border bg-card/60 shadow-sm space-y-4">
                        <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Asset Class Allocation</h4>
                        <div className="space-y-3">
                          {(() => {
                            try {
                              if (activeSource === 'yahoo' && rawYahooData && rawYahooData.topHoldings) {
                                const topHoldings = rawYahooData.topHoldings;
                                const rawAllocs = [
                                  { name: 'Equity', weight: topHoldings.stockPosition ?? 0, color: '#3b82f6' },
                                  { name: 'Fixed Income', weight: topHoldings.bondPosition ?? 0, color: '#10b981' },
                                  { name: 'Cash', weight: topHoldings.cashPosition ?? 0, color: '#f59e0b' },
                                  { name: 'Preferred', weight: topHoldings.preferredPosition ?? 0, color: '#8b5cf6' },
                                  { name: 'Convertible', weight: topHoldings.convertiblePosition ?? 0, color: '#ec4899' },
                                ].filter(a => a.weight > 0);
                                
                                if (rawAllocs.length > 0) {
                                  return (
                                    <div className="space-y-3">
                                      {rawAllocs.map((a: any, idx: number) => {
                                        const pct = a.weight * 100;
                                        return (
                                          <div key={idx} className="space-y-1">
                                            <div className="flex justify-between text-xs font-semibold">
                                              <span className="flex items-center gap-1.5">
                                                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: a.color }} />
                                                {a.name}
                                              </span>
                                              <span className="font-mono">{pct.toFixed(1)}%</span>
                                            </div>
                                            <div className="w-full h-2.5 bg-muted/80 rounded-full overflow-hidden">
                                              <div className="h-full rounded-full transition-all" style={{ backgroundColor: a.color, width: `${pct}%` }} />
                                            </div>
                                          </div>
                                        );
                                      })}
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="w-full text-[11px] font-semibold mt-2"
                                        onClick={() => handleApplyYahooAllocation(selectedSec.id, selectedSec.symbol)}
                                        disabled={applyingYahooAlloc}
                                      >
                                        <RefreshCw className={cn("h-3 w-3 mr-1.5", applyingYahooAlloc && "animate-spin")} />
                                        Apply Yahoo Allocation to Security
                                      </Button>
                                    </div>
                                  );
                                }
                              }

                              const allocs = selectedSec.assetAllocations ? JSON.parse(selectedSec.assetAllocations) : [];
                              if (!allocs || allocs.length === 0) return <p className="text-xs italic text-muted-foreground">No allocations defined.</p>;
                              const catColorMap = new Map(assetCategories.map(c => [c.id, c.color]));
                              const catNameMap = new Map(assetCategories.map(c => [c.id, c.name]));
                              
                              return allocs.map((a: any, idx: number) => {
                                const name = catNameMap.get(a.categoryId) || 'Other';
                                const color = catColorMap.get(a.categoryId) || '#6b7280';
                                const pct = a.weight * 100;
                                return (
                                  <div key={idx} className="space-y-1">
                                    <div className="flex justify-between text-xs font-semibold">
                                      <span className="flex items-center gap-1.5">
                                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color }} />
                                        {name}
                                      </span>
                                      <span className="font-mono">{pct.toFixed(1)}%</span>
                                    </div>
                                    <div className="w-full h-2.5 bg-muted/80 rounded-full overflow-hidden">
                                      <div className="h-full rounded-full transition-all" style={{ backgroundColor: color, width: `${pct}%` }} />
                                    </div>
                                  </div>
                                );
                              });
                            } catch {
                              return <p className="text-xs text-destructive">Error parsing allocations.</p>;
                            }
                          })()}
                        </div>
                      </div>

                      {/* Sector Weights */}
                      {(() => {
                        try {
                          let sectors = [];
                          if (activeSource === 'yahoo' && rawYahooData && rawYahooData.topHoldings?.sectorWeightings) {
                            const rawSectors = rawYahooData.topHoldings.sectorWeightings;
                            for (const item of rawSectors) {
                              const entry = Object.entries(item)[0];
                              if (entry) {
                                const [key, val] = entry;
                                const readableName = key
                                  .replace(/_/g, ' ')
                                  .replace(/\b\w/g, c => c.toUpperCase());
                                sectors.push({
                                  sector: readableName,
                                  weight: Number(val)
                                });
                              }
                            }
                          } else if (selectedSec.sectorWeightings) {
                            sectors = JSON.parse(selectedSec.sectorWeightings);
                          }
                          
                          if (sectors.length === 0) return null;
                          
                          return (
                            <div className="p-4 rounded-xl border bg-card/60 shadow-sm space-y-4">
                              <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Sector Exposure</h4>
                              <div className="space-y-3 max-h-[250px] overflow-y-auto pr-1">
                                {sectors
                                  .sort((a: any, b: any) => b.weight - a.weight)
                                  .map((s: any, idx: number) => {
                                    const pct = s.weight > 1 ? s.weight : s.weight * 100;
                                    return (
                                      <div key={idx} className="space-y-1">
                                        <div className="flex justify-between text-xs font-semibold">
                                          <span>{s.sector}</span>
                                          <span className="font-mono">{pct.toFixed(1)}%</span>
                                        </div>
                                        <div className="w-full h-1.5 bg-muted/80 rounded-full overflow-hidden">
                                          <div className="h-full bg-blue-500 rounded-full" style={{ width: `${pct}%` }} />
                                        </div>
                                      </div>
                                    );
                                  })}
                              </div>
                            </div>
                          );
                        } catch {
                          return null;
                        }
                      })()}

                      {/* Country Weights (FMP Only) */}
                      {activeSource === 'fmp' && selectedSec.geographicWeightings && (
                        <div className="p-4 rounded-xl border bg-card/60 shadow-sm space-y-4">
                          <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Geographic Exposure</h4>
                          <div className="space-y-3 max-h-[250px] overflow-y-auto pr-1">
                            {(() => {
                              try {
                                const countries = JSON.parse(selectedSec.geographicWeightings);
                                if (!countries || countries.length === 0) return <p className="text-xs italic text-muted-foreground">No geographic exposure data.</p>;
                                return countries
                                  .sort((a: any, b: any) => b.weight - a.weight)
                                  .map((c: any, idx: number) => {
                                    const pct = c.weight > 1 ? c.weight : c.weight * 100;
                                    return (
                                      <div key={idx} className="space-y-1">
                                        <div className="flex justify-between text-xs font-semibold">
                                          <span>{c.country}</span>
                                          <span className="font-mono">{pct.toFixed(1)}%</span>
                                        </div>
                                        <div className="w-full h-1.5 bg-muted/80 rounded-full overflow-hidden">
                                          <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                                        </div>
                                      </div>
                                    );
                                  });
                              } catch {
                                return <p className="text-xs text-destructive">Error parsing country weightings.</p>;
                              }
                            })()}
                          </div>
                        </div>
                      )}

                      {/* Explorer Section */}
                      {activeSource === 'yahoo' ? (
                        <div className="p-4 rounded-xl border bg-card/60 shadow-sm space-y-4">
                          <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Top Holdings (Yahoo Finance)</h4>
                          {loadingYahooData ? (
                            <div className="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
                              <RefreshCw className="h-4 w-4 animate-spin text-primary" /> Fetching Yahoo holdings...
                            </div>
                          ) : rawYahooData ? (
                            <div className="space-y-3">
                              {(() => {
                                const holdings = rawYahooData.topHoldings?.holdings || [];
                                if (holdings.length === 0) {
                                  return <p className="text-xs italic text-muted-foreground/80 py-2">No underlying holdings data returned from Yahoo Finance.</p>;
                                }
                                return (
                                  <div className="border rounded-lg overflow-hidden bg-background max-h-[300px] overflow-y-auto custom-scrollbar shadow-inner">
                                    <table className="w-full text-xs text-left border-collapse">
                                      <thead>
                                        <tr className="bg-muted/45 border-b border-border">
                                          <th className="px-3 py-2 text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Symbol</th>
                                          <th className="px-3 py-2 text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Holding Name</th>
                                          <th className="px-3 py-2 text-[10px] font-bold text-muted-foreground uppercase tracking-wider text-right">Weight</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {holdings.map((h: any, i: number) => {
                                          const pct = (h.holdingPercent || 0) * 100;
                                          return (
                                            <tr key={i} className="hover:bg-muted/30 border-b border-border/40 last:border-0">
                                              <td className="px-3 py-1.5 font-semibold text-primary font-mono">{h.symbol || '—'}</td>
                                              <td className="px-3 py-1.5 text-foreground/90 font-medium truncate max-w-[200px]" title={h.holdingName}>{h.holdingName || '—'}</td>
                                              <td className="px-3 py-1.5 text-right font-mono font-semibold">{pct.toFixed(2)}%</td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                );
                              })()}

                              {/* Collapsible raw JSON */}
                              <details className="group border rounded-lg bg-muted/20">
                                <summary className="cursor-pointer text-xs font-semibold px-4 py-2 select-none hover:bg-muted/40 transition-colors flex items-center justify-between">
                                  <span>Show Raw JSON Response</span>
                                  <span className="text-[10px] text-muted-foreground font-normal transition-transform group-open:rotate-180">▼</span>
                                </summary>
                                <div className="border-t p-2">
                                  {renderFormattedJson(rawYahooData)}
                                </div>
                              </details>
                            </div>
                          ) : (
                            <p className="text-xs italic text-muted-foreground/85 py-2">No Yahoo Finance raw data fetched.</p>
                          )}
                        </div>
                      ) : (
                        <div className="p-4 rounded-xl border bg-card/60 shadow-sm space-y-4">
                          <div className="flex items-center justify-between">
                            <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">FMP Raw Data Explorer</h4>
                            <Select value={selectedEndpoint} onValueChange={setSelectedEndpoint}>
                              <SelectTrigger className="w-48 h-8 text-xs bg-background">
                                <SelectValue placeholder="Choose FMP Endpoint..." />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="profile">Company Profile</SelectItem>
                                {isEtf && <SelectItem value="sector-weightings">ETF Sectors</SelectItem>}
                                {isEtf && <SelectItem value="country-weightings">ETF Countries</SelectItem>}
                                {isEtf && <SelectItem value="holdings">ETF Holdings</SelectItem>}
                                {isEtf && <SelectItem value="info">ETF Info Details</SelectItem>}
                              </SelectContent>
                            </Select>
                          </div>
                          
                          {loadingRawData ? (
                            <div className="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
                              <RefreshCw className="h-4 w-4 animate-spin text-primary" /> Fetching raw FMP response...
                            </div>
                          ) : rawFmpData ? (
                            <div className="space-y-3">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] text-muted-foreground font-mono">GET /api/finance/securities/.../fmp-raw-data?endpoint={selectedEndpoint}</span>
                                <Button variant="ghost" size="sm" className="h-6 text-[10px] px-2" onClick={() => setRawFmpData(null)}>Clear</Button>
                              </div>
                              
                              {/* Structured table view */}
                              <div className="border rounded-lg overflow-hidden bg-background max-h-[300px] overflow-y-auto custom-scrollbar shadow-inner">
                                {renderFmpTable(selectedEndpoint, rawFmpData)}
                              </div>

                              {/* Collapsible raw JSON */}
                              <details className="group border rounded-lg bg-muted/20">
                                <summary className="cursor-pointer text-xs font-semibold px-4 py-2 select-none hover:bg-muted/40 transition-colors flex items-center justify-between">
                                  <span>Show Raw JSON Response</span>
                                  <span className="text-[10px] text-muted-foreground font-normal transition-transform group-open:rotate-180">▼</span>
                                </summary>
                                <div className="border-t p-2">
                                  {renderFormattedJson(rawFmpData)}
                                </div>
                              </details>
                            </div>
                          ) : (
                            <p className="text-xs italic text-muted-foreground/85 py-2">Select an endpoint above to view the raw JSON response from FMP API.</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </TabsContent>
            </Tabs>

            {/* News section */}
            <div className="space-y-4">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Newspaper className="h-4 w-4 text-primary" /> Latest Company News
              </h3>
              
              {loadingNews ? (
                <div className="space-y-3">
                  {[1, 2, 3].map(i => (
                    <div key={i} className="animate-pulse bg-card border rounded-xl p-4">
                      <div className="h-4 bg-muted w-3/4 rounded mb-2"></div>
                      <div className="h-3 bg-muted w-1/4 rounded"></div>
                    </div>
                  ))}
                </div>
              ) : symbolNews.length > 0 ? (
                <div className="space-y-3">
                  {symbolNews.map((news, i) => (
                    <a 
                      key={i} 
                      href={news.link} 
                      target="_blank" 
                      rel="noreferrer"
                      className="block p-4 rounded-xl border bg-card hover:bg-muted/50 transition-colors group"
                    >
                      <h4 className="font-medium text-sm group-hover:text-primary transition-colors leading-tight mb-2">
                        {news.title}
                      </h4>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span className="font-semibold text-foreground/70">{news.publisher}</span>
                        <span>{formatDistanceToNow(news.providerPublishTime * 1000, { addSuffix: true })}</span>
                      </div>
                    </a>
                  ))}
                </div>
              ) : (
                <div className="p-8 text-center text-muted-foreground border rounded-xl bg-card">
                  No recent news found for {selectedSecurity?.symbol}
                </div>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>
      <EditSecurityDialog 
        open={editSecurityOpen} 
        onOpenChange={setEditSecurityOpen} 
        security={selectedSecurity ? securities.find(s => s.symbol === selectedSecurity.symbol) : null}
        onSave={async (updatedSec) => {
          const res = await fetch(`/api/finance/securities/${updatedSec.id}/update-security-info`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
            },
            body: JSON.stringify(updatedSec)
          });
          if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || 'Failed to save changes');
          }
          const data = await res.json();
          toast({ title: 'Security updated successfully!' });
          
          // Invalidate queries to reload metadata
          queryClient.invalidateQueries({ queryKey: ['securities'] });
          queryClient.invalidateQueries({ queryKey: ['transactions'] });
          queryClient.invalidateQueries({ queryKey: ['holdings'] });
          
          if (data.merged) {
            // A merge occurred, update selectedSecurity to target security
            const newSec = data.security;
            if (newSec) {
              setSelectedSecurity({ symbol: newSec.symbol, name: newSec.name });
            } else {
              setSelectedSecurity(null);
            }
          } else {
            // Standard update, update selectedSecurity in case symbol/name changed
            setSelectedSecurity({ symbol: updatedSec.symbol, name: updatedSec.name });
          }
        }}
      />

      <Dialog
        open={manualPriceDialog.open}
        onOpenChange={(open) => setManualPriceDialog((prev) => ({ ...prev, open }))}
      >
        <DialogContent className="max-w-sm">
          <form onSubmit={handleSaveManualPrice}>
            <DialogHeader>
              <DialogTitle>Update Market Price ({manualPriceDialog.symbol})</DialogTitle>
              <DialogDescription>
                Enter the manual market price in {manualPriceDialog.currency || 'USD'}.
              </DialogDescription>
            </DialogHeader>
            <div className="py-4 space-y-2">
              <Label htmlFor="manual-price-input">
                Price ({manualPriceDialog.currency || 'USD'})
              </Label>
              <Input
                id="manual-price-input"
                type="number"
                step="any"
                min="0"
                autoFocus
                placeholder="0.00"
                value={manualPriceDialog.price}
                onChange={(e) =>
                  setManualPriceDialog((prev) => ({ ...prev, price: e.target.value }))
                }
                className="font-mono"
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setManualPriceDialog((prev) => ({ ...prev, open: false }))}
              >
                Cancel
              </Button>
              <Button type="submit">Save Price</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showMissingSymbolsModal} onOpenChange={setShowMissingSymbolsModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Missing Ticker Symbols</DialogTitle>
            <DialogDescription>
              Some of your current holdings don't have ticker symbols. To accurately calculate historical returns, please provide the Yahoo Finance symbols for these assets.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto space-y-3 py-2 pr-2">
            {missingSymbolsToFix.map(sec => (
              <div key={sec.id} className="flex flex-col gap-1.5 p-3 rounded-lg border bg-muted/30">
                <p className="text-sm font-medium">{sec.name}</p>
                <div className="flex gap-2">
                  <Input 
                    placeholder="e.g. AAPL, XEQT.TO" 
                    value={missingSymbolValues[sec.id] || ''}
                    onChange={e => setMissingSymbolValues({...missingSymbolValues, [sec.id]: e.target.value.toUpperCase()})}
                    className="h-8"
                  />
                  <Button 
                    size="sm" 
                    disabled={!missingSymbolValues[sec.id]?.trim()}
                    onClick={async () => {
                      const symbol = missingSymbolValues[sec.id]?.trim();
                      if (symbol) {
                        await db.securities.update(sec.id, { symbol });
                        setMissingSymbolValues(prev => {
                          const next = { ...prev };
                          delete next[sec.id];
                          return next;
                        });
                        queryClient.invalidateQueries({ queryKey: ['securities'] });
                      }
                    }}
                  >
                    Save
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
