import React, { useState, useMemo, useEffect, useId, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  computeAllocationMatrix,
  convertCurrency,
  parseSecurityAllocations,
  type BuyModelInput,
  type HoldingMatrixRow,
  type SellModelInput,
} from '@workspace/finance-logic';
import { db, type Account, type Holding, type Portfolio, type PriceCache, type Security } from '@/lib/db';
import { apiFetch } from '@/lib/api';
import { exportToCSV, formatCurrency, formatNumber } from '@/lib/csvUtils';
import { fetchQuotes, inferAssetAllocations, searchSymbols, type SearchResult } from '@/lib/marketData';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { MultiSelect } from '@/components/MultiSelect';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Building2,
  Check,
  DollarSign,
  Download,
  Equal,
  Filter,
  Layers,
  Pencil,
  PieChart,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Table2,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';

export interface AllocationMatrixTabProps {
  portfolios: Portfolio[];
  accounts: Account[];
  holdings: Holding[];
  securities: Security[];
  prices: PriceCache[];
  assetCategories: { id: string; name: string; color: string }[];
  homeCurrency: string;
  usdCadRate: number;
  targets: Record<string, number>;
  isTargetValid: boolean;
  isVisible?: boolean;
}

type GroupMode = 'flat' | 'account' | 'holding';
type CellDisplayMode = 'both' | 'pct' | 'dollar';
type SortKey = 'account' | 'holding' | 'value' | `cat:${string}`;
type SortDir = 'ascending' | 'descending';

interface AllocationEditorTarget {
  kind: 'holding' | 'buy';
  buyRowId?: string;
  securityId: string | null;
  symbol: string;
  name: string;
}

const textCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function createBlankBuyRow(defaultAccountId: string, defaultCurrency: string): BuyModelInput {
  return {
    id: crypto.randomUUID(),
    accountId: defaultAccountId,
    securityId: null,
    symbol: '',
    name: '',
    currency: defaultCurrency || 'CAD',
    price: 0,
    shares: 0,
    amount: 0,
    included: true,
    customWeights: null,
  };
}

function formatShares(shares: number): string {
  if (!isFinite(shares)) return '0';
  if (Math.abs(shares - Math.round(shares)) < 1e-4) {
    return Math.round(shares).toLocaleString('en-CA');
  }
  return Number(shares.toFixed(4)).toLocaleString('en-CA', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  });
}

/**
 * Inline security lookup combobox for blank & modeled buy rows.
 * Searches existing Finney securities immediately and queries Yahoo Finance (/api/search) with debounce.
 */
function SecurityLookupPopover({
  symbol,
  name,
  currency,
  securities,
  loading,
  onSelectExisting,
  onSelectYahooResult,
  onLookupRawSymbol,
  onCreateCustom,
  onClear,
}: {
  symbol: string;
  name: string;
  currency: string;
  securities: Security[];
  loading: boolean;
  onSelectExisting: (sec: Security) => void;
  onSelectYahooResult: (res: SearchResult) => void;
  onLookupRawSymbol: (raw: string) => void;
  onCreateCustom: (raw: string) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [yahooResults, setYahooResults] = useState<SearchResult[]>([]);
  const [searchingYahoo, setSearchingYahoo] = useState(false);

  const localMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return securities.slice(0, 12);
    return securities
      .filter(
        (s) =>
          s.symbol.toLowerCase().includes(q) ||
          (s.name || '').toLowerCase().includes(q),
      )
      .slice(0, 12);
  }, [securities, query]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setYahooResults([]);
      setSearchingYahoo(false);
      return;
    }

    let cancelled = false;
    setSearchingYahoo(true);
    const timer = setTimeout(async () => {
      try {
        const results = await searchSymbols(trimmed);
        if (!cancelled) {
          const existingSymbols = new Set(securities.map((s) => s.symbol.toUpperCase()));
          setYahooResults(
            results.filter((r) => !existingSymbols.has((r.symbol || '').toUpperCase())),
          );
        }
      } catch {
        if (!cancelled) setYahooResults([]);
      } finally {
        if (!cancelled) setSearchingYahoo(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, securities]);

  const cleanQuery = query.trim().toUpperCase();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {symbol ? (
          <button
            type="button"
            className="w-full text-left group rounded-md px-1.5 py-1 -mx-1.5 hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-xs text-foreground">{symbol}</span>
              <Badge variant="outline" className="text-[9px] font-mono px-1 py-0 h-4">
                {currency}
              </Badge>
              <Badge className="text-[9px] px-1 py-0 h-4 gap-0.5 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30">
                <TrendingUp className="h-2.5 w-2.5" aria-hidden="true" />
                BUY
              </Badge>
            </div>
            <p className="text-[10px] text-muted-foreground truncate max-w-[170px]">
              {name || symbol}
            </p>
          </button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            className="h-8 w-full justify-start text-xs font-normal text-muted-foreground border-dashed hover:border-primary/60 hover:text-foreground px-2.5 gap-1.5"
          >
            {loading ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
            ) : (
              <Search className="h-3.5 w-3.5 shrink-0 opacity-70" />
            )}
            <span className="truncate">
              {loading ? 'Looking up ticker...' : 'Lookup / add security...'}
            </span>
          </Button>
        )}
      </PopoverTrigger>

      <PopoverContent className="w-[330px] p-2 space-y-2" align="start">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              placeholder="Ticker or name (e.g. XEQT.TO, VOO, ZAG.TO)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && cleanQuery) {
                  e.preventDefault();
                  const exactLocal = securities.find(
                    (s) => s.symbol.toUpperCase() === cleanQuery,
                  );
                  if (exactLocal) {
                    onSelectExisting(exactLocal);
                  } else {
                    onLookupRawSymbol(cleanQuery);
                  }
                  setOpen(false);
                  setQuery('');
                }
              }}
              className="h-8 pl-8 text-xs"
            />
          </div>
          {symbol && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
              onClick={() => {
                onClear();
                setOpen(false);
                setQuery('');
              }}
              title="Clear security"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>

        <div className="max-h-[260px] overflow-y-auto space-y-2 pr-0.5">
          {/* Quick direct lookup action when user typed a symbol */}
          {cleanQuery.length > 0 && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  onLookupRawSymbol(cleanQuery);
                  setOpen(false);
                  setQuery('');
                }}
                className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-xs bg-primary/5 hover:bg-primary/10 text-primary font-semibold transition-colors"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  Lookup &ldquo;{cleanQuery}&rdquo; quote &amp; allocations
                </span>
                <span className="text-[10px] font-mono shrink-0">Enter</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onCreateCustom(cleanQuery);
                  setOpen(false);
                  setQuery('');
                }}
                className="w-full flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              >
                <Plus className="h-3 w-3 shrink-0" />
                Add &ldquo;{cleanQuery}&rdquo; as custom modeled security (manual weights)
              </button>
            </div>
          )}

          {/* Existing Finney Securities */}
          {localMatches.length > 0 && (
            <div className="space-y-0.5">
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Your Securities
              </div>
              {localMatches.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => {
                    onSelectExisting(sec);
                    setOpen(false);
                    setQuery('');
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left hover:bg-accent transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-xs text-foreground">{sec.symbol}</span>
                      <span className="text-[9px] font-mono px-1 rounded bg-muted text-muted-foreground">
                        {sec.currency}
                      </span>
                    </div>
                    <p className="text-[10px] text-muted-foreground truncate">{sec.name}</p>
                  </div>
                  {sec.symbol === symbol && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                </button>
              ))}
            </div>
          )}

          {/* Live Yahoo Finance Matches */}
          {(searchingYahoo || yahooResults.length > 0) && (
            <div className="space-y-0.5 border-t border-border/50 pt-1.5">
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <span>Yahoo Finance Search</span>
                {searchingYahoo && <RefreshCw className="h-2.5 w-2.5 animate-spin" />}
              </div>
              {yahooResults.map((res) => (
                <button
                  key={`${res.symbol}-${res.exchange}`}
                  type="button"
                  onClick={() => {
                    onSelectYahooResult(res);
                    setOpen(false);
                    setQuery('');
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left hover:bg-accent transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-xs text-foreground">{res.symbol}</span>
                      {res.exchange && (
                        <span className="text-[9px] font-mono px-1 rounded bg-muted text-muted-foreground">
                          {res.exchange}
                        </span>
                      )}
                      {res.type && (
                        <span className="text-[9px] text-muted-foreground">{res.type}</span>
                      )}
                    </div>
                    <p className="text-[10px] text-muted-foreground truncate">
                      {res.shortname || res.symbol}
                    </p>
                  </div>
                  <Plus className="h-3.5 w-3.5 text-primary shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default function AllocationMatrixTab({
  portfolios,
  accounts,
  holdings,
  securities,
  prices,
  assetCategories,
  homeCurrency,
  usdCadRate,
  targets,
  isTargetValid,
  isVisible = true,
}: AllocationMatrixTabProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const tableHeadingId = useId();

  // Filter state: empty array = "All"
  const [selectedPortfolioIds, setSelectedPortfolioIds] = useState<string[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);

  // Display & Modeling options
  const [includeCash, setIncludeCash] = useState<boolean>(false);
  const [groupMode, setGroupMode] = useState<GroupMode>('flat');
  const [cellDisplay, setCellDisplay] = useState<CellDisplayMode>('both');
  const [showAllCategories, setShowAllCategories] = useState<boolean>(false);

  // Sorting state (accessible sortable-table pattern)
  const [sortKey, setSortKey] = useState<SortKey>('account');
  const [sortDir, setSortDir] = useState<SortDir>('ascending');
  const [sortAnnouncement, setSortAnnouncement] = useState<string>('');

  // Modeling state: sells keyed by holding.id, buys array with pre-populated blank entries
  const [sellModels, setSellModels] = useState<Record<string, SellModelInput>>({});
  const [buyModels, setBuyModels] = useState<BuyModelInput[]>(() => [
    createBlankBuyRow('', homeCurrency),
    createBlankBuyRow('', homeCurrency),
  ]);
  // Model-only weight overrides per existing securityId (categoryId -> percent 0..100)
  const [securityWeightOverrides, setSecurityWeightOverrides] = useState<
    Record<string, Record<string, number>>
  >({});

  // Loading indicators
  const [loadingBuyRowId, setLoadingBuyRowId] = useState<string | null>(null);
  const [refreshingSecId, setRefreshingSecId] = useState<string | null>(null);

  // Allocation Editor Dialog state
  const [editorTarget, setEditorTarget] = useState<AllocationEditorTarget | null>(null);
  const [editorWeights, setEditorWeights] = useState<Record<string, string>>({});
  const [savingDbAlloc, setSavingDbAlloc] = useState(false);

  // Fast lookups
  const securityMap = useMemo(() => new Map(securities.map((s) => [s.id, s])), [securities]);
  const priceMap = useMemo(() => new Map(prices.map((p) => [p.symbol, p])), [prices]);
  const portfolioMap = useMemo(() => new Map(portfolios.map((p) => [p.id, p])), [portfolios]);

  // Compute the full allocation matrix via our tested pure engine
  const matrix = useMemo(
    () =>
      computeAllocationMatrix({
        portfolios,
        accounts,
        holdings,
        securities,
        prices,
        assetCategories,
        homeCurrency,
        usdCadRate,
        filterPortfolioIds: selectedPortfolioIds,
        filterAccountIds: selectedAccountIds,
        sellModels,
        buyModels,
        securityWeightOverrides,
        includeCash,
        targets: isTargetValid ? targets : {},
      }),
    [
      portfolios,
      accounts,
      holdings,
      securities,
      prices,
      assetCategories,
      homeCurrency,
      usdCadRate,
      selectedPortfolioIds,
      selectedAccountIds,
      sellModels,
      buyModels,
      securityWeightOverrides,
      includeCash,
      targets,
      isTargetValid,
    ],
  );

  // Filter options for Portfolio & Account MultiSelects
  const portfolioOptions = useMemo(() => {
    const portIdsWithAccounts = new Set(matrix.investmentAccounts.map((a) => a.portfolioId));
    return portfolios
      .filter((p) => portIdsWithAccounts.has(p.id))
      .map((p) => ({ value: p.id, label: p.name }));
  }, [portfolios, matrix.investmentAccounts]);

  const accountsInSelectedPortfolios = useMemo(() => {
    if (selectedPortfolioIds.length === 0) return matrix.investmentAccounts;
    const pSet = new Set(selectedPortfolioIds);
    return matrix.investmentAccounts.filter((a) => pSet.has(a.portfolioId));
  }, [matrix.investmentAccounts, selectedPortfolioIds]);

  const accountOptions = useMemo(() => {
    const showPortPrefix = portfolios.length > 1 && selectedPortfolioIds.length !== 1;
    return accountsInSelectedPortfolios.map((a) => {
      const pName = portfolioMap.get(a.portfolioId)?.name;
      const prefix = showPortPrefix && pName ? `${pName} · ` : '';
      return {
        value: a.id,
        label: `${prefix}${a.name} (${a.type} · ${a.currency})`,
      };
    });
  }, [accountsInSelectedPortfolios, portfolios.length, selectedPortfolioIds.length, portfolioMap]);

  // Prune selected accounts if their parent portfolio was deselected
  const handlePortfolioFilterChange = (nextPortfolios: string[]) => {
    setSelectedPortfolioIds(nextPortfolios);
    if (nextPortfolios.length > 0 && selectedAccountIds.length > 0) {
      const pSet = new Set(nextPortfolios);
      const validIds = new Set(
        matrix.investmentAccounts.filter((a) => pSet.has(a.portfolioId)).map((a) => a.id),
      );
      setSelectedAccountIds((prev) => prev.filter((id) => validIds.has(id)));
    }
  };

  // Keep blank buy rows' default accountId synced with the first filtered account
  const defaultBuyAccountId = matrix.filteredAccounts[0]?.id || '';
  useEffect(() => {
    if (!defaultBuyAccountId) return;
    const filteredSet = new Set(matrix.filteredAccounts.map((a) => a.id));
    setBuyModels((prev) => {
      let changed = false;
      const next = prev.map((b) => {
        if (!b.symbol.trim() && (!b.accountId || !filteredSet.has(b.accountId))) {
          changed = true;
          return { ...b, accountId: defaultBuyAccountId };
        }
        return b;
      });
      return changed ? next : prev;
    });
  }, [defaultBuyAccountId, matrix.filteredAccounts]);

  // Visible category columns: applicable only by default, or all categories when toggled
  const visibleCategories = useMemo(() => {
    if (showAllCategories) return matrix.allCategories;
    return matrix.applicableCategories;
  }, [showAllCategories, matrix.allCategories, matrix.applicableCategories]);

  // Sorting handler
  const handleSort = useCallback(
    (key: SortKey, label: string) => {
      setSortDir((prevDir) => {
        const nextDir: SortDir =
          sortKey === key ? (prevDir === 'ascending' ? 'descending' : 'ascending') : 'ascending';
        setSortKey(key);
        setSortAnnouncement(
          `Sorted by ${label}, ${nextDir}, ${matrix.holdingRows.length} holdings`,
        );
        return nextDir;
      });
    },
    [sortKey, matrix.holdingRows.length],
  );

  // Sorted holding rows
  const sortedHoldingRows = useMemo(() => {
    const factor = sortDir === 'ascending' ? 1 : -1;
    return [...matrix.holdingRows].sort((a, b) => {
      if (sortKey === 'account') {
        const cmp = textCollator.compare(a.accountName, b.accountName);
        if (cmp !== 0) return factor * cmp;
        return textCollator.compare(a.symbol, b.symbol);
      }
      if (sortKey === 'holding') {
        const cmp = textCollator.compare(a.symbol, b.symbol);
        if (cmp !== 0) return factor * cmp;
        return textCollator.compare(a.accountName, b.accountName);
      }
      if (sortKey === 'value') {
        return factor * (a.currentMarketValueHome - b.currentMarketValueHome);
      }
      if (sortKey.startsWith('cat:')) {
        const catId = sortKey.slice(4);
        const av =
          cellDisplay === 'dollar'
            ? a.currentCategoryValuesHome[catId] || 0
            : a.categoryWeights[catId] || 0;
        const bv =
          cellDisplay === 'dollar'
            ? b.currentCategoryValuesHome[catId] || 0
            : b.categoryWeights[catId] || 0;
        if (av !== bv) return factor * (av - bv);
        return b.currentMarketValueHome - a.currentMarketValueHome;
      }
      return 0;
    });
  }, [matrix.holdingRows, sortKey, sortDir, cellDisplay]);

  // Grouped rows for 'account' or 'holding' subtotal modes
  const groupedHoldingBlocks = useMemo(() => {
    if (groupMode === 'flat') return null;

    if (groupMode === 'account') {
      const acctTotalMap = new Map(matrix.accountTotals.map((a) => [a.accountId, a]));
      const groups: Array<{
        key: string;
        title: string;
        subtitle: string;
        rows: HoldingMatrixRow[];
        currentTotalHome: number;
        modeledTotalHome: number;
        currentPortfolioPct: number;
        modeledPortfolioPct: number;
        currentCatVals: Record<string, number>;
        modeledCatVals: Record<string, number>;
        currentCatPcts: Record<string, number>;
        modeledCatPcts: Record<string, number>;
      }> = [];

      for (const acct of matrix.filteredAccounts) {
        const rows = sortedHoldingRows.filter((r) => r.accountId === acct.id);
        if (rows.length === 0) continue;
        const tot = acctTotalMap.get(acct.id);
        const buyNote = tot && tot.buyCount > 0 ? ` · +${tot.buyCount} modeled buy${tot.buyCount > 1 ? 's' : ''}` : '';
        groups.push({
          key: acct.id,
          title: acct.name,
          subtitle: `${portfolioMap.get(acct.portfolioId)?.name || 'Default'} · ${acct.type}${buyNote}`,
          rows,
          currentTotalHome: tot?.currentValueHome ?? 0,
          modeledTotalHome: tot?.modeledValueHome ?? 0,
          currentPortfolioPct: tot?.currentPortfolioPct ?? 0,
          modeledPortfolioPct: tot?.modeledPortfolioPct ?? 0,
          currentCatVals: tot?.currentCategoryValuesHome ?? {},
          modeledCatVals: tot?.modeledCategoryValuesHome ?? {},
          currentCatPcts: tot?.currentCategoryPctOfAccount ?? {},
          modeledCatPcts: tot?.modeledCategoryPctOfAccount ?? {},
        });
      }
      return groups;
    }

    // groupMode === 'holding'
    const holdTotalMap = new Map(matrix.holdingTotals.map((h) => [h.key, h]));
    const byKey = new Map<string, HoldingMatrixRow[]>();
    for (const r of sortedHoldingRows) {
      const k = r.securityId || `sym:${r.symbol.toUpperCase()}`;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k)!.push(r);
    }

    return Array.from(byKey.entries()).map(([key, rows]) => {
      const tot = holdTotalMap.get(key);
      const buyNote =
        tot && tot.sharesBought > 0 ? ` · +${formatShares(tot.sharesBought)} sh buy` : '';
      return {
        key,
        title: rows[0].symbol,
        subtitle: `${rows[0].name} · ${rows.length} ${rows.length === 1 ? 'account' : 'accounts'}${buyNote}`,
        rows,
        currentTotalHome: tot?.currentValueHome ?? 0,
        modeledTotalHome: tot?.modeledValueHome ?? 0,
        currentPortfolioPct: tot?.currentPortfolioPct ?? 0,
        modeledPortfolioPct: tot?.modeledPortfolioPct ?? 0,
        currentCatVals: tot?.currentCategoryValuesHome ?? {},
        modeledCatVals: tot?.modeledCategoryValuesHome ?? {},
        currentCatPcts: tot?.categoryWeights ?? {},
        modeledCatPcts: tot?.categoryWeights ?? {},
      };
    });
  }, [
    groupMode,
    sortedHoldingRows,
    matrix.filteredAccounts,
    matrix.accountTotals,
    matrix.holdingTotals,
    portfolioMap,
  ]);

  // =========================================================================
  // SELL MODELING HANDLERS (Prefills total shares!)
  // =========================================================================
  const activateSellForHolding = (row: HoldingMatrixRow) => {
    setSellModels((prev) => ({
      ...prev,
      [row.holdingId]: {
        enabled: true,
        // Prefill total shares for full sale; user can easily reduce for partial sale
        sharesToSell: row.currentShares,
        salePrice: Number(row.unitPrice.toFixed(4)),
      },
    }));
  };

  const cancelSellForHolding = (holdingId: string) => {
    setSellModels((prev) => {
      const next = { ...prev };
      delete next[holdingId];
      return next;
    });
  };

  const updateSellShares = (row: HoldingMatrixRow, rawVal: string) => {
    const parsed = parseFloat(rawVal);
    const clamped = isNaN(parsed) ? 0 : Math.min(row.currentShares, Math.max(0, parsed));
    setSellModels((prev) => ({
      ...prev,
      [row.holdingId]: {
        enabled: true,
        sharesToSell: clamped,
        salePrice: prev[row.holdingId]?.salePrice ?? Number(row.unitPrice.toFixed(4)),
      },
    }));
  };

  const setSellFraction = (row: HoldingMatrixRow, fraction: number) => {
    const nextShares =
      fraction >= 1 ? row.currentShares : Number((row.currentShares * fraction).toFixed(4));
    setSellModels((prev) => ({
      ...prev,
      [row.holdingId]: {
        enabled: true,
        sharesToSell: nextShares,
        salePrice: prev[row.holdingId]?.salePrice ?? Number(row.unitPrice.toFixed(4)),
      },
    }));
  };

  const updateSellPrice = (row: HoldingMatrixRow, rawVal: string) => {
    const parsed = parseFloat(rawVal);
    setSellModels((prev) => ({
      ...prev,
      [row.holdingId]: {
        enabled: true,
        sharesToSell: prev[row.holdingId]?.sharesToSell ?? row.currentShares,
        salePrice: isNaN(parsed) ? 0 : Math.max(0, parsed),
      },
    }));
  };

  // =========================================================================
  // BUY MODELING FROM EXISTING HOLDING ROW
  // =========================================================================
  const activateBuyForHolding = (row: HoldingMatrixRow) => {
    const existingBuy = buyModels.find(
      (b) =>
        b.symbol.trim().length > 0 &&
        b.accountId === row.accountId &&
        ((row.securityId && b.securityId === row.securityId) ||
          b.symbol.toUpperCase() === row.symbol.toUpperCase()),
    );

    let focusRowId = existingBuy?.id;

    if (existingBuy) {
      if (!existingBuy.included) {
        updateBuyRowField(existingBuy.id, 'included', true);
      }
    } else {
      const initialWeights: Record<string, number> = {};
      for (const [catId, pct] of Object.entries(row.categoryWeights)) {
        if (pct > 0) initialWeights[catId] = Number(pct.toFixed(1));
      }

      const firstBlank = buyModels.find((b) => !b.symbol.trim());
      const targetId = firstBlank ? firstBlank.id : crypto.randomUUID();
      focusRowId = targetId;

      const populated: BuyModelInput = {
        id: targetId,
        accountId: row.accountId,
        securityId: row.securityId,
        symbol: row.symbol,
        name: row.name,
        currency: row.securityCurrency || homeCurrency,
        price: Number(row.unitPrice.toFixed(4)),
        shares: 0,
        amount: 0,
        included: true,
        customWeights: initialWeights,
      };

      setBuyModels((prev) => {
        const hasTarget = prev.some((r) => r.id === targetId);
        const updated = hasTarget
          ? prev.map((r) => (r.id === targetId ? populated : r))
          : [...prev, populated];
        return ensureTrailingBlankRow(updated);
      });
    }

    if (focusRowId) {
      const idToFocus = focusRowId;
      requestAnimationFrame(() => {
        const el = document.getElementById(`buy-row-${idToFocus}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const input = el?.querySelector<HTMLInputElement>('input[data-buy-shares="true"]');
        input?.focus();
      });
    }
  };

  // =========================================================================
  // BUY / BLANK ENTRY HANDLERS (Lookup, add, edit allocations, deploy proceeds)
  // =========================================================================
  const ensureTrailingBlankRow = (rows: BuyModelInput[]): BuyModelInput[] => {
    const hasBlank = rows.some((r) => !r.symbol.trim());
    if (hasBlank) return rows;
    return [...rows, createBlankBuyRow(defaultBuyAccountId, homeCurrency)];
  };

  const populateBuyRowFromSecurity = async (rowId: string, sec: Security) => {
    setLoadingBuyRowId(rowId);
    try {
      let livePrice = priceMap.get(sec.symbol)?.price || 0;
      if (livePrice <= 0) {
        try {
          const qs = await fetchQuotes([sec.symbol]);
          const q = qs.find((x) => x.symbol.toUpperCase() === sec.symbol.toUpperCase());
          if (q && q.price > 0) livePrice = q.price;
        } catch {
          // keep fallback
        }
      }
      if (livePrice <= 0) livePrice = 100;

      const parsed = parseSecurityAllocations(
        sec,
        matrix.allCategories,
        matrix.otherCategoryId,
        securityWeightOverrides[sec.id],
      );

      // Copy current weights into customWeights (rounded cleanly to 1 decimal) so inline editing works smoothly
      const initialWeights: Record<string, number> = {};
      for (const [catId, pct] of Object.entries(parsed.percentWeights)) {
        if (pct > 0) initialWeights[catId] = Number(pct.toFixed(1));
      }

      setBuyModels((prev) =>
        ensureTrailingBlankRow(
          prev.map((row) => {
            if (row.id !== rowId) return row;
            const nextAmount = row.amount > 0 ? row.amount : 0;
            const nextShares = livePrice > 0 ? Number((nextAmount / livePrice).toFixed(4)) : 0;
            return {
              ...row,
              securityId: sec.id,
              symbol: sec.symbol,
              name: sec.name || sec.symbol,
              currency:
                sec.currency ||
                (sec.symbol.endsWith('.TO') || sec.symbol.endsWith('.NE') ? 'CAD' : 'USD'),
              price: Number(livePrice.toFixed(4)),
              shares: nextShares,
              amount: nextAmount,
              included: true,
              customWeights: initialWeights,
            };
          }),
        ),
      );
    } finally {
      setLoadingBuyRowId(null);
    }
  };

  const lookupAndPopulateBuyRow = async (
    rowId: string,
    rawSymbol: string,
    preferredName?: string,
    preferredType?: string,
  ) => {
    const cleanSymbol = rawSymbol.trim().toUpperCase();
    if (!cleanSymbol) return;

    const existing = securities.find((s) => s.symbol.toUpperCase() === cleanSymbol);
    if (existing) {
      await populateBuyRowFromSecurity(rowId, existing);
      return;
    }

    setLoadingBuyRowId(rowId);
    try {
      const quotes = await fetchQuotes([cleanSymbol]);
      let quote = quotes.find((q) => q.symbol.toUpperCase() === cleanSymbol);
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
          candidates.push(`${cleanSymbol}.TO`);
          candidates.push(`${cleanSymbol}.NE`);
          candidates.push(`${cleanSymbol}.V`);
        }

        for (const c of candidates) {
          const candQuotes = await fetchQuotes([c]);
          const cq = candQuotes.find((x) => x.symbol.toUpperCase() === c.toUpperCase());
          if (cq) {
            quote = cq;
            effectiveSymbol = c;
            break;
          }
        }
      }

      const secType =
        preferredType && preferredType.toUpperCase() === 'EQUITY'
          ? 'Stock'
          : preferredType && preferredType.toUpperCase() === 'MUTUALFUND'
            ? 'Mutual Fund'
            : 'ETF';
      const inferredJson = inferAssetAllocations(effectiveSymbol, secType, assetCategories);
      const secCurrency =
        quote?.currency ||
        (effectiveSymbol.endsWith('.TO') ||
        effectiveSymbol.endsWith('.NE') ||
        effectiveSymbol.endsWith('.V')
          ? 'CAD'
          : 'USD');
      const livePrice = quote && quote.price > 0 ? quote.price : 100;
      const resolvedName =
        preferredName ||
        (quote?.exchange ? `${quote.exchange} ${effectiveSymbol}` : effectiveSymbol);

      // Persist new security to Finney DB and attempt Yahoo allocation refresh (with graceful fallback)
      let savedSecId: string | null = null;
      let finalAllocJson = inferredJson;
      let finalName = resolvedName;

      try {
        const newSecId = crypto.randomUUID();
        await db.securities.add({
          id: newSecId,
          symbol: effectiveSymbol,
          name: resolvedName,
          type: secType,
          currency: secCurrency,
          assetAllocations: inferredJson,
        });
        savedSecId = newSecId;

        try {
          const refreshRes: any = await apiFetch(
            `/finance/securities/${newSecId}/refresh-yahoo-data`,
            { method: 'POST' },
          );
          if (refreshRes?.security?.assetAllocations) {
            finalAllocJson = refreshRes.security.assetAllocations;
          }
          if (refreshRes?.security?.name) {
            finalName = refreshRes.security.name;
          }
        } catch {
          // Yahoo detail endpoint optional — inferred allocations remain intact
        }

        await queryClient.invalidateQueries({ queryKey: ['securities'] });
        await queryClient.invalidateQueries({ queryKey: ['prices'] });
      } catch {
        // Offline or DB write unavailable — still allow full in-memory modeling
      }

      const parsed = parseSecurityAllocations(
        {
          id: savedSecId || 'temp',
          symbol: effectiveSymbol,
          name: finalName,
          currency: secCurrency,
          assetAllocations: finalAllocJson,
        },
        matrix.allCategories,
        matrix.otherCategoryId,
      );

      const initialWeights: Record<string, number> = {};
      for (const [catId, pct] of Object.entries(parsed.percentWeights)) {
        if (pct > 0) initialWeights[catId] = Number(pct.toFixed(1));
      }

      setBuyModels((prev) =>
        ensureTrailingBlankRow(
          prev.map((row) => {
            if (row.id !== rowId) return row;
            const nextAmount = row.amount > 0 ? row.amount : 0;
            const nextShares = livePrice > 0 ? Number((nextAmount / livePrice).toFixed(4)) : 0;
            return {
              ...row,
              securityId: savedSecId,
              symbol: effectiveSymbol,
              name: finalName,
              currency: secCurrency,
              price: Number(livePrice.toFixed(4)),
              shares: nextShares,
              amount: nextAmount,
              included: true,
              customWeights: initialWeights,
            };
          }),
        ),
      );

      toast({
        title: `Loaded ${effectiveSymbol}`,
        description: quote
          ? `Quote (${formatCurrency(livePrice, secCurrency)}) and asset allocations populated. Enter shares or amount to model impact.`
          : `Added with inferred allocations (no live quote found — edit price & weights directly).`,
      });
    } catch (err: any) {
      toast({
        title: 'Security lookup failed',
        description: err?.message || 'Could not look up symbol.',
        variant: 'destructive',
      });
    } finally {
      setLoadingBuyRowId(null);
    }
  };

  const createCustomBuySecurity = (rowId: string, rawSymbol: string) => {
    const cleanSymbol = rawSymbol.trim().toUpperCase();
    if (!cleanSymbol) return;
    const inferredJson = inferAssetAllocations(cleanSymbol, 'ETF', assetCategories);
    const parsed = parseSecurityAllocations(
      { id: 'custom', symbol: cleanSymbol, name: cleanSymbol, assetAllocations: inferredJson },
      matrix.allCategories,
      matrix.otherCategoryId,
    );
    const initialWeights: Record<string, number> = {};
    for (const [catId, pct] of Object.entries(parsed.percentWeights)) {
      if (pct > 0) initialWeights[catId] = Number(pct.toFixed(1));
    }

    setBuyModels((prev) =>
      ensureTrailingBlankRow(
        prev.map((row) =>
          row.id === rowId
            ? {
                ...row,
                securityId: null,
                symbol: cleanSymbol,
                name: `${cleanSymbol} (Custom)`,
                currency:
                  cleanSymbol.endsWith('.TO') || cleanSymbol.endsWith('.NE')
                    ? 'CAD'
                    : homeCurrency,
                price: row.price > 0 ? row.price : 100,
                included: true,
                customWeights: initialWeights,
              }
            : row,
        ),
      ),
    );
  };

  const updateBuyRowField = (
    rowId: string,
    field: 'accountId' | 'currency' | 'price' | 'shares' | 'amount' | 'included',
    value: string | boolean,
  ) => {
    setBuyModels((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        if (field === 'accountId') return { ...row, accountId: String(value) };
        if (field === 'currency') return { ...row, currency: String(value).toUpperCase() };
        if (field === 'included') return { ...row, included: Boolean(value) };

        const num = Math.max(0, parseFloat(String(value)) || 0);
        if (field === 'price') {
          const nextPrice = num;
          const nextAmount = Number((row.shares * nextPrice).toFixed(2));
          return { ...row, price: nextPrice, amount: nextAmount };
        }
        if (field === 'shares') {
          const nextShares = num;
          const nextAmount = Number((nextShares * row.price).toFixed(2));
          return { ...row, shares: nextShares, amount: nextAmount };
        }
        // field === 'amount'
        const nextAmount = num;
        const nextShares = row.price > 0 ? Number((nextAmount / row.price).toFixed(4)) : 0;
        return { ...row, amount: nextAmount, shares: nextShares };
      }),
    );
  };

  const updateBuyRowInlineWeight = (rowId: string, catId: string, rawVal: string) => {
    const val = Math.min(100, Math.max(0, parseFloat(rawVal) || 0));
    setBuyModels((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const nextWeights = { ...(row.customWeights || {}) };
        if (val <= 0) {
          delete nextWeights[catId];
        } else {
          nextWeights[catId] = val;
        }
        return { ...row, customWeights: nextWeights };
      }),
    );
  };

  const normalizeBuyRowWeights = (rowId: string) => {
    setBuyModels((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const weights = row.customWeights || {};
        const entries = Object.entries(weights).filter(([, v]) => v > 0);
        const sum = entries.reduce((s, [, v]) => s + v, 0);
        if (sum <= 0) return row;
        const normalized: Record<string, number> = {};
        let running = 0;
        entries.forEach(([k, v], idx) => {
          if (idx === entries.length - 1) {
            normalized[k] = Number(Math.max(0, 100 - running).toFixed(1));
          } else {
            const pct = Number(((v / sum) * 100).toFixed(1));
            normalized[k] = pct;
            running += pct;
          }
        });
        return { ...row, customWeights: normalized };
      }),
    );
  };

  const deployProceedsToBuyRow = (rowId: string, proceedsHome: number) => {
    if (proceedsHome <= 0) return;
    setBuyModels((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        // Convert home-currency proceeds into this buy security's currency
        const amountNative = convertCurrency(
          proceedsHome,
          homeCurrency,
          row.currency,
          usdCadRate,
        );
        const roundedAmt = Number(amountNative.toFixed(2));
        const nextShares = row.price > 0 ? Number((roundedAmt / row.price).toFixed(4)) : 0;
        return {
          ...row,
          amount: roundedAmt,
          shares: nextShares,
          included: true,
        };
      }),
    );
  };

  const clearOrRemoveBuyRow = (rowId: string) => {
    setBuyModels((prev) => {
      const remaining = prev.filter((r) => r.id !== rowId);
      if (remaining.length === 0) {
        return [
          createBlankBuyRow(defaultBuyAccountId, homeCurrency),
          createBlankBuyRow(defaultBuyAccountId, homeCurrency),
        ];
      }
      return ensureTrailingBlankRow(remaining);
    });
  };

  const addBlankBuyRow = () => {
    setBuyModels((prev) => [...prev, createBlankBuyRow(defaultBuyAccountId, homeCurrency)]);
  };

  // =========================================================================
  // ALLOCATION EDITOR DIALOG HANDLERS (Model-only OR Save to Security DB)
  // =========================================================================
  const openAllocationEditorForHolding = (row: HoldingMatrixRow) => {
    const weights: Record<string, string> = {};
    for (const cat of matrix.allCategories) {
      const pct = row.categoryWeights[cat.id] || 0;
      weights[cat.id] = pct > 0 ? String(Number(pct.toFixed(1))) : '0';
    }
    setEditorWeights(weights);
    setEditorTarget({
      kind: 'holding',
      securityId: row.securityId,
      symbol: row.symbol,
      name: row.name,
    });
  };

  const openAllocationEditorForBuy = (buyRow: BuyModelInput, currentWeights: Record<string, number>) => {
    const weights: Record<string, string> = {};
    for (const cat of matrix.allCategories) {
      const srcVal =
        buyRow.customWeights && Object.keys(buyRow.customWeights).length > 0
          ? buyRow.customWeights[cat.id] || 0
          : currentWeights[cat.id] || 0;
      weights[cat.id] = srcVal > 0 ? String(Number(srcVal.toFixed(1))) : '0';
    }
    setEditorWeights(weights);
    setEditorTarget({
      kind: 'buy',
      buyRowId: buyRow.id,
      securityId: buyRow.securityId || null,
      symbol: buyRow.symbol,
      name: buyRow.name,
    });
  };

  const editorSum = useMemo(
    () => Object.values(editorWeights).reduce((s, v) => s + (parseFloat(v) || 0), 0),
    [editorWeights],
  );

  const normalizeEditorWeights = () => {
    const entries = Object.entries(editorWeights)
      .map(([k, v]) => [k, Math.max(0, parseFloat(v) || 0)] as const)
      .filter(([, v]) => v > 0);
    const sum = entries.reduce((s, [, v]) => s + v, 0);
    if (sum <= 0) return;

    const next: Record<string, string> = {};
    for (const cat of matrix.allCategories) next[cat.id] = '0';

    let running = 0;
    entries.forEach(([k, v], idx) => {
      if (idx === entries.length - 1) {
        next[k] = String(Number(Math.max(0, 100 - running).toFixed(1)));
      } else {
        const pct = Number(((v / sum) * 100).toFixed(1));
        next[k] = String(pct);
        running += pct;
      }
    });
    setEditorWeights(next);
  };

  const applyEditorWeightsToModelOnly = () => {
    if (!editorTarget) return;
    if (Math.abs(editorSum - 100) > 0.05) {
      toast({
        title: 'Weights must total 100%',
        description: `Currently ${editorSum.toFixed(1)}%. Click "Normalize to 100%" or adjust weights.`,
        variant: 'destructive',
      });
      return;
    }

    const numericMap: Record<string, number> = {};
    for (const [catId, valStr] of Object.entries(editorWeights)) {
      const pct = parseFloat(valStr) || 0;
      if (pct > 0) numericMap[catId] = pct;
    }

    if (editorTarget.kind === 'buy' && editorTarget.buyRowId) {
      setBuyModels((prev) =>
        prev.map((r) => (r.id === editorTarget.buyRowId ? { ...r, customWeights: numericMap } : r)),
      );
    } else if (editorTarget.securityId) {
      setSecurityWeightOverrides((prev) => ({
        ...prev,
        [editorTarget.securityId!]: numericMap,
      }));
    }

    setEditorTarget(null);
    toast({
      title: `Applied model weights for ${editorTarget.symbol}`,
      description: 'Updated for this what-if model without changing your saved database.',
    });
  };

  const saveEditorWeightsToDb = async () => {
    if (!editorTarget || !editorTarget.securityId) return;
    if (Math.abs(editorSum - 100) > 0.05) {
      toast({
        title: 'Weights must total 100%',
        description: `Currently ${editorSum.toFixed(1)}%.`,
        variant: 'destructive',
      });
      return;
    }

    const computed = Object.entries(editorWeights)
      .map(([catId, valStr]) => ({
        categoryId: catId,
        weight: (parseFloat(valStr) || 0) / 100,
      }))
      .filter((x) => x.weight > 0);

    const numericPctMap: Record<string, number> = {};
    for (const item of computed) {
      numericPctMap[item.categoryId] = Number((item.weight * 100).toFixed(1));
    }

    setSavingDbAlloc(true);
    try {
      const res = await apiFetch(`/finance/securities/${editorTarget.securityId}/update-security-info`, {
        method: 'POST',
        body: JSON.stringify({
          symbol: editorTarget.symbol,
          name: editorTarget.name,
          assetAllocations: JSON.stringify(computed),
        }),
      });

      if (res?.success !== false) {
        // Clear any stale model-only override for this security so DB is source of truth
        setSecurityWeightOverrides((prev) => {
          const next = { ...prev };
          delete next[editorTarget.securityId!];
          return next;
        });
        // Sync any buy rows referencing this security
        setBuyModels((prev) =>
          prev.map((r) =>
            r.securityId === editorTarget.securityId ? { ...r, customWeights: numericPctMap } : r,
          ),
        );
        await queryClient.invalidateQueries({ queryKey: ['securities'] });
        setEditorTarget(null);
        toast({
          title: `Saved allocations for ${editorTarget.symbol}`,
          description: 'Asset allocation weights saved to Finney database.',
        });
      }
    } catch (err: any) {
      toast({
        title: 'Failed to save allocations',
        description: err?.message || 'Error saving weights.',
        variant: 'destructive',
      });
    } finally {
      setSavingDbAlloc(false);
    }
  };

  const handleRefreshYahoo = async (secId: string, symbol: string) => {
    setRefreshingSecId(secId);
    try {
      await apiFetch(`/finance/securities/${secId}/refresh-yahoo-data`, { method: 'POST' });
      await queryClient.invalidateQueries({ queryKey: ['securities'] });
      toast({
        title: 'Allocations refreshed',
        description: `Refreshed Yahoo Finance asset allocations for ${symbol}.`,
      });
    } catch (err: any) {
      toast({
        title: 'Refresh failed',
        description: err?.message || 'Could not refresh Yahoo data.',
        variant: 'destructive',
      });
    } finally {
      setRefreshingSecId(null);
    }
  };

  // Reset entire modeling scenario
  const hasAnyModelEdits =
    Object.keys(sellModels).length > 0 ||
    buyModels.some((b) => b.symbol.trim().length > 0) ||
    Object.keys(securityWeightOverrides).length > 0;

  const handleResetScenario = () => {
    setSellModels({});
    setBuyModels([
      createBlankBuyRow(defaultBuyAccountId, homeCurrency),
      createBlankBuyRow(defaultBuyAccountId, homeCurrency),
    ]);
    setSecurityWeightOverrides({});
    toast({ title: 'Scenario reset', description: 'Cleared all modeled sells, buys, and weight overrides.' });
  };

  // Export Matrix CSV
  const handleExportCsv = () => {
    const catCols = visibleCategories.flatMap((c) => [`${c.name} (%)`, `${c.name} (${homeCurrency})`]);
    const columns = [
      'Row Type',
      'Portfolio',
      'Account',
      'Account Type',
      'Symbol',
      'Name',
      'Current Shares',
      'Trade Action',
      'Trade Shares',
      'Modeled Shares',
      `Current Value (${homeCurrency})`,
      `Modeled Value (${homeCurrency})`,
      'Modeled Portfolio %',
      ...catCols,
    ];

    const data: Record<string, unknown>[] = [];

    for (const r of sortedHoldingRows) {
      const rowObj: Record<string, unknown> = {
        'Row Type': 'Holding',
        Portfolio: r.portfolioName,
        Account: r.accountName,
        'Account Type': r.accountType,
        Symbol: r.symbol,
        Name: r.name,
        'Current Shares': r.currentShares,
        'Trade Action':
          r.sellStatus === 'full' ? 'Sell Full' : r.sellStatus === 'partial' ? 'Sell Partial' : 'Hold',
        'Trade Shares': r.sharesToSell > 0 ? -r.sharesToSell : 0,
        'Modeled Shares': r.remainingShares,
        [`Current Value (${homeCurrency})`]: Number(r.currentMarketValueHome.toFixed(2)),
        [`Modeled Value (${homeCurrency})`]: Number(r.modeledMarketValueHome.toFixed(2)),
        'Modeled Portfolio %': Number(r.modeledWeightOfPortfolioPct.toFixed(2)),
      };
      for (const c of visibleCategories) {
        rowObj[`${c.name} (%)`] = Number((r.categoryWeights[c.id] || 0).toFixed(2));
        rowObj[`${c.name} (${homeCurrency})`] = Number(
          (r.modeledCategoryValuesHome[c.id] || 0).toFixed(2),
        );
      }
      data.push(rowObj);
    }

    for (const b of matrix.buyRows.filter((x) => x.isActive)) {
      const rowObj: Record<string, unknown> = {
        'Row Type': 'Modeled Buy',
        Portfolio: b.portfolioName,
        Account: b.accountName,
        'Account Type': b.accountType,
        Symbol: b.symbol,
        Name: b.name,
        'Current Shares': 0,
        'Trade Action': 'Buy',
        'Trade Shares': b.shares,
        'Modeled Shares': b.shares,
        [`Current Value (${homeCurrency})`]: 0,
        [`Modeled Value (${homeCurrency})`]: Number(b.amountHome.toFixed(2)),
        'Modeled Portfolio %': Number(b.modeledWeightOfPortfolioPct.toFixed(2)),
      };
      for (const c of visibleCategories) {
        rowObj[`${c.name} (%)`] = Number((b.categoryWeights[c.id] || 0).toFixed(2));
        rowObj[`${c.name} (${homeCurrency})`] = Number(
          (b.modeledCategoryValuesHome[c.id] || 0).toFixed(2),
        );
      }
      data.push(rowObj);
    }

    const totalRow: Record<string, unknown> = {
      'Row Type': 'TOTAL',
      Portfolio: 'Filtered Scope',
      Account: `${matrix.filteredAccounts.length} Accounts`,
      'Account Type': '',
      Symbol: '',
      Name: '',
      'Current Shares': '',
      'Trade Action': '',
      'Trade Shares': '',
      'Modeled Shares': '',
      [`Current Value (${homeCurrency})`]: Number(matrix.summary.currentTotalHome.toFixed(2)),
      [`Modeled Value (${homeCurrency})`]: Number(matrix.summary.modeledTotalHome.toFixed(2)),
      'Modeled Portfolio %': matrix.summary.modeledTotalHome > 0 ? 100 : 0,
    };
    for (const c of visibleCategories) {
      const ct = matrix.categoryTotals.find((x) => x.categoryId === c.id);
      totalRow[`${c.name} (%)`] = Number((ct?.modeledPct || 0).toFixed(2));
      totalRow[`${c.name} (${homeCurrency})`] = Number((ct?.modeledValueHome || 0).toFixed(2));
    }
    data.push(totalRow);

    exportToCSV(data, columns, `asset-allocation-matrix-${new Date().toISOString().slice(0, 10)}.csv`);
    toast({ title: 'Exported CSV', description: 'Downloaded asset allocation modeling table.' });
  };

  // Chart Data for Current vs Modeled Impact
  const impactChartData = useMemo(() => {
    return matrix.categoryTotals.map((ct) => ({
      name: ct.name,
      Current: Number(ct.currentPct.toFixed(1)),
      Modeled: Number(ct.modeledPct.toFixed(1)),
      Target: ct.targetPct !== null ? Number(ct.targetPct.toFixed(1)) : undefined,
    }));
  }, [matrix.categoryTotals]);

  const { summary } = matrix;

  // Show the inline Model Sale / Buy input column once any sale is toggled on or any buy row has a security
  const hasActiveTradeColumn = useMemo(
    () =>
      Object.values(sellModels).some((s) => s.enabled) ||
      buyModels.some((b) => b.symbol.trim().length > 0),
    [sellModels, buyModels],
  );
  const totalTableColumns = (hasActiveTradeColumn ? 5 : 4) + visibleCategories.length;

  // Render helper for a holding row (reused across Flat, By Account, and By Holding grouping modes)
  const renderHoldingRow = (row: HoldingMatrixRow) => {
    const sec = securityMap.get(row.securityId);
    const isSold = row.sellStatus !== 'none';
    const isFullSell = row.sellStatus === 'full';
    const isRefreshing = refreshingSecId === row.securityId;
    const hasActiveBuy = buyModels.some(
      (b) =>
        b.symbol.trim().length > 0 &&
        b.included &&
        b.accountId === row.accountId &&
        ((row.securityId && b.securityId === row.securityId) ||
          b.symbol.toUpperCase() === row.symbol.toUpperCase()),
    );

    return (
      <tr
        key={row.holdingId}
        className={cn(
          'border-b border-border/50 transition-colors',
          isFullSell
            ? 'bg-rose-500/[0.06] dark:bg-rose-500/[0.09]'
            : isSold
              ? 'bg-amber-500/[0.05] dark:bg-amber-500/[0.08]'
              : hasActiveBuy
                ? 'bg-emerald-500/[0.04] dark:bg-emerald-500/[0.07]'
                : 'hover:bg-muted/30',
        )}
      >
        {/* Sticky Account Column */}
        <th
          scope="row"
          className={cn(
            'sticky left-0 z-10 px-3 py-2.5 text-left font-normal align-top border-r border-border/40 min-w-[155px] max-w-[190px]',
            isFullSell
              ? 'bg-rose-50/95 dark:bg-rose-950/80'
              : isSold
                ? 'bg-amber-50/95 dark:bg-amber-950/80'
                : hasActiveBuy
                  ? 'bg-emerald-50/95 dark:bg-emerald-950/80'
                  : 'bg-card/95 backdrop-blur-xs',
          )}
        >
          <div className="font-semibold text-xs text-foreground truncate" title={row.accountName}>
            {row.accountName}
          </div>
          <div className="flex items-center gap-1 mt-0.5 flex-wrap">
            <Badge variant="secondary" className="text-[9px] px-1 py-0 h-4 font-medium">
              {row.accountType}
            </Badge>
            <span className="text-[10px] text-muted-foreground truncate max-w-[95px]">
              {row.portfolioName}
            </span>
          </div>
        </th>

        {/* Holding Column */}
        <td className="px-3 py-2.5 align-top border-r border-border/30 min-w-[215px] max-w-[260px]">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={cn(
                  'font-extrabold text-xs text-foreground',
                  isFullSell && 'line-through opacity-70',
                )}
              >
                {row.symbol}
              </span>
              <span className="text-[9px] font-mono uppercase bg-muted px-1 py-0.5 rounded text-muted-foreground">
                {row.securityCurrency}
              </span>
              {row.hasModelOverride && (
                <Badge
                  variant="outline"
                  className="text-[9px] px-1 py-0 h-4 border-violet-500/40 text-violet-600 dark:text-violet-400"
                >
                  Model %
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 text-muted-foreground hover:text-foreground"
                    onClick={() => openAllocationEditorForHolding(row)}
                    aria-label={`Edit asset allocations for ${row.symbol}`}
                  >
                    <Pencil className="h-3 w-3" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">
                  Edit asset allocations for {row.symbol}
                </TooltipContent>
              </Tooltip>

              {sec && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-muted-foreground hover:text-foreground"
                      onClick={() => handleRefreshYahoo(sec.id, sec.symbol)}
                      disabled={isRefreshing}
                      aria-label={`Refresh Yahoo Finance allocations for ${row.symbol}`}
                    >
                      <RefreshCw
                        className={cn('h-3 w-3', isRefreshing && 'animate-spin text-primary')}
                      />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-xs">
                    Refresh Yahoo Finance allocations
                  </TooltipContent>
                </Tooltip>
              )}

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-pressed={row.sellEnabled}
                    className={cn(
                      'h-6 w-6 transition-colors',
                      row.sellEnabled
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 ring-1 ring-rose-500/40 hover:bg-rose-500/25 hover:text-rose-800 dark:hover:text-rose-200'
                        : 'text-rose-600/80 dark:text-rose-400/80 hover:bg-rose-500/15 hover:text-rose-700 dark:hover:text-rose-300',
                    )}
                    onClick={() =>
                      row.sellEnabled
                        ? cancelSellForHolding(row.holdingId)
                        : activateSellForHolding(row)
                    }
                    aria-label={
                      row.sellEnabled
                        ? `Cancel modeled sale for ${row.symbol}`
                        : `Model sale for ${row.symbol}`
                    }
                  >
                    <TrendingDown className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">
                  {row.sellEnabled ? `Cancel modeled sale (${row.symbol})` : `Model Sale (${row.symbol})`}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-pressed={hasActiveBuy}
                    className={cn(
                      'h-6 w-6 transition-colors',
                      hasActiveBuy
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/25 hover:text-emerald-800 dark:hover:text-emerald-200'
                        : 'text-emerald-600/80 dark:text-emerald-400/80 hover:bg-emerald-500/15 hover:text-emerald-700 dark:hover:text-emerald-300',
                    )}
                    onClick={() => activateBuyForHolding(row)}
                    aria-label={
                      hasActiveBuy
                        ? `View modeled buy for ${row.symbol}`
                        : `Model buy for ${row.symbol}`
                    }
                  >
                    <TrendingUp className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">
                  {hasActiveBuy ? `Jump to modeled buy (${row.symbol})` : `Model Buy (${row.symbol})`}
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
          <p className="text-[10px] text-muted-foreground truncate" title={row.name}>
            {row.name}
          </p>
          <p className="text-[10px] text-muted-foreground/80 num mt-0.5">
            {formatShares(row.currentShares)} sh @ {formatCurrency(row.unitPrice, row.priceCurrency)}
          </p>
        </td>

        {/* Value & Portfolio Weight Column */}
        <td className="px-3 py-2.5 text-right align-top border-r border-border/30 min-w-[130px] whitespace-nowrap">
          <div
            className={cn(
              'font-bold num text-xs',
              isSold ? 'text-muted-foreground line-through text-[11px] font-normal' : 'text-foreground',
            )}
          >
            {formatCurrency(row.currentMarketValueHome, homeCurrency)}
          </div>
          {isSold ? (
            <>
              <div className="font-bold num text-xs text-rose-600 dark:text-rose-400 mt-0.5">
                {formatCurrency(row.modeledMarketValueHome, homeCurrency)}
              </div>
              <div className="text-[10px] text-muted-foreground num">
                {row.currentWeightOfPortfolioPct.toFixed(1)}% →{' '}
                <strong className="text-foreground">
                  {row.modeledWeightOfPortfolioPct.toFixed(1)}%
                </strong>
              </div>
            </>
          ) : (
            <div className="text-[10px] text-muted-foreground num mt-0.5">
              {row.currentWeightOfPortfolioPct.toFixed(1)}%
              {summary.hasActiveTrades &&
                Math.abs(row.modeledWeightOfPortfolioPct - row.currentWeightOfPortfolioPct) > 0.05 && (
                  <span className="text-violet-600 dark:text-violet-400 font-semibold">
                    {' '}
                    → {row.modeledWeightOfPortfolioPct.toFixed(1)}%
                  </span>
                )}
            </div>
          )}
        </td>

        {/* Model Sale Column (shown when any trade is active) */}
        {hasActiveTradeColumn && (
          <td className="px-2.5 py-2 align-top border-r border-border/40 min-w-[215px]">
            {!row.sellEnabled ? (
              <div className="flex items-center justify-center pt-1.5 text-muted-foreground/35 text-xs select-none">
                —
              </div>
            ) : (
              <div className="space-y-1.5 bg-background/80 p-2 rounded-lg border border-rose-500/35">
                <div className="flex items-center justify-between gap-1">
                  <Badge
                    variant="destructive"
                    className={cn(
                      'text-[9px] px-1.5 py-0 h-4 gap-0.5 uppercase tracking-wider font-bold',
                      row.sellStatus === 'partial' &&
                        'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/25',
                    )}
                  >
                    <TrendingDown className="h-2.5 w-2.5" aria-hidden="true" />
                    {row.sellStatus === 'full'
                      ? 'Full Sale (100%)'
                      : row.sellStatus === 'partial'
                        ? `Partial Sale (${((row.sharesToSell / row.currentShares) * 100).toFixed(0)}%)`
                        : 'Sale (0 sh)'}
                  </Badge>
                  <button
                    type="button"
                    onClick={() => cancelSellForHolding(row.holdingId)}
                    className="text-muted-foreground hover:text-foreground p-0.5 rounded"
                    title="Cancel modeled sale"
                    aria-label={`Cancel modeled sale for ${row.symbol}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Shares & Price inputs */}
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="text-[9px] text-muted-foreground block mb-0.5">
                      Sell Shares (max {formatShares(row.currentShares)})
                    </label>
                    <Input
                      type="number"
                      min="0"
                      max={row.currentShares}
                      step="any"
                      placeholder="0"
                      value={row.sharesToSell === 0 ? '' : row.sharesToSell}
                      onChange={(e) => updateSellShares(row, e.target.value)}
                      className="h-6 text-[11px] px-1.5 num font-semibold"
                      aria-label={`Shares to sell for ${row.symbol} in ${row.accountName}`}
                    />
                  </div>
                  <div>
                    <label className="text-[9px] text-muted-foreground block mb-0.5">
                      Price ({row.priceCurrency})
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0"
                      value={row.effectiveSalePrice === 0 ? '' : row.effectiveSalePrice}
                      onChange={(e) => updateSellPrice(row, e.target.value)}
                      className="h-6 text-[11px] px-1.5 num"
                      aria-label={`Sale price for ${row.symbol}`}
                    />
                  </div>
                </div>

                {/* Quick partial / full chips */}
                <div className="flex items-center gap-1 flex-wrap">
                  {[
                    { label: '25%', frac: 0.25 },
                    { label: '50%', frac: 0.5 },
                    { label: '75%', frac: 0.75 },
                    { label: 'Full', frac: 1 },
                  ].map((btn) => (
                    <button
                      key={btn.label}
                      type="button"
                      onClick={() => setSellFraction(row, btn.frac)}
                      className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {btn.label}
                    </button>
                  ))}
                  <span className="ml-auto text-[10px] font-bold num text-rose-600 dark:text-rose-400">
                    +{formatCurrency(row.sellProceedsHome, homeCurrency)}
                  </span>
                </div>

                {/* Taxable Capital Gain / Loss Alert for Non-Registered accounts */}
                {row.isTaxable && row.sellStatus !== 'none' && Math.abs(row.estimatedGainLossHome) > 0.5 && (
                  <div
                    className={cn(
                      'flex items-center gap-1 text-[9px] font-semibold px-1.5 py-0.5 rounded border',
                      row.estimatedGainLossHome > 0
                        ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                        : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300',
                    )}
                  >
                    <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                    <span className="truncate">
                      Taxable est. {row.estimatedGainLossHome > 0 ? 'gain' : 'loss'}:{' '}
                      <span className="num">
                        {row.estimatedGainLossHome > 0 ? '+' : ''}
                        {formatCurrency(row.estimatedGainLossHome, homeCurrency)}
                      </span>
                    </span>
                  </div>
                )}
              </div>
            )}
          </td>
        )}

        {/* Dynamic Asset Category Columns */}
        {visibleCategories.map((cat) => {
          const pct = row.categoryWeights[cat.id] || 0;
          const curVal = row.currentCategoryValuesHome[cat.id] || 0;
          const modVal = row.modeledCategoryValuesHome[cat.id] || 0;

          if (pct <= 0.001) {
            return (
              <td
                key={cat.id}
                className="px-2.5 py-2.5 text-right text-muted-foreground/35 num align-middle min-w-[100px]"
              >
                —
              </td>
            );
          }

          return (
            <td
              key={cat.id}
              className="px-2.5 py-2.5 text-right align-top min-w-[100px] whitespace-nowrap"
            >
              {(cellDisplay === 'both' || cellDisplay === 'pct') && (
                <div
                  className={cn(
                    'font-bold num text-xs',
                    isFullSell ? 'text-muted-foreground line-through' : 'text-foreground',
                  )}
                >
                  {pct.toFixed(1)}%
                </div>
              )}
              {(cellDisplay === 'both' || cellDisplay === 'dollar') && (
                <div className="num text-[10px] text-muted-foreground mt-0.5">
                  {isSold ? (
                    <span className="text-rose-600 dark:text-rose-400 font-semibold">
                      {formatCurrency(modVal, homeCurrency)}
                    </span>
                  ) : (
                    formatCurrency(curVal, homeCurrency)
                  )}
                </div>
              )}
              {/* Micro proportion bar */}
              <div className="mt-1 h-1 w-full bg-muted/60 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, pct)}%`,
                    backgroundColor: cat.color,
                    opacity: isFullSell ? 0.25 : 0.85,
                  }}
                />
              </div>
            </td>
          );
        })}

        {/* Row Total Column */}
        <td className="px-3 py-2.5 text-right align-top border-l border-border/40 min-w-[96px] whitespace-nowrap">
          <div className="flex items-center justify-end gap-1">
            {row.hasWeightWarning ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="h-3 w-3" />
                    100%
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  Original security weights did not total 100%; unallocated share normalized into Other.
                </TooltipContent>
              </Tooltip>
            ) : (
              <span className="text-[11px] font-semibold num text-emerald-600 dark:text-emerald-400">
                100%
              </span>
            )}
          </div>
          <div className="text-[10px] text-muted-foreground num mt-0.5">
            {formatCurrency(row.modeledMarketValueHome, homeCurrency)}
          </div>
        </td>
      </tr>
    );
  };

  return (
    <TooltipProvider delayDuration={200}>
      <div className="space-y-6">
        {/* ================================================================ */}
        {/* FILTER & MODELING CONTROLS BAR                                   */}
        {/* ================================================================ */}
        <Card className="glass-card">
          <CardContent className="p-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-3 items-end">
              {/* Portfolio Filter */}
              <div className="xl:col-span-3 space-y-1">
                <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Filter className="h-3 w-3" />
                  Filter by Portfolio
                </Label>
                <MultiSelect
                  options={portfolioOptions}
                  value={selectedPortfolioIds}
                  onValueChange={handlePortfolioFilterChange}
                  placeholder="All Portfolios"
                  searchPlaceholder="Search portfolios..."
                  className="min-h-9 py-1 text-xs"
                />
              </div>

              {/* Account Filter */}
              <div className="xl:col-span-4 space-y-1">
                <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Building2 className="h-3 w-3" />
                  Filter by Account ({matrix.filteredAccounts.length} active)
                </Label>
                <MultiSelect
                  options={accountOptions}
                  value={selectedAccountIds}
                  onValueChange={setSelectedAccountIds}
                  placeholder="All Accounts in Scope"
                  searchPlaceholder="Search accounts..."
                  className="min-h-9 py-1 text-xs"
                />
              </div>

              {/* Cash & Proceeds Mode */}
              <div className="xl:col-span-3 space-y-1">
                <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Cash &amp; Proceeds Mode
                </Label>
                <div className="grid grid-cols-2 p-0.5 rounded-lg bg-muted border border-border/50">
                  <button
                    type="button"
                    onClick={() => setIncludeCash(false)}
                    className={cn(
                      'text-[11px] font-semibold py-1.5 px-2 rounded-md transition-all',
                      !includeCash
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Holdings Only
                  </button>
                  <button
                    type="button"
                    onClick={() => setIncludeCash(true)}
                    className={cn(
                      'text-[11px] font-semibold py-1.5 px-2 rounded-md transition-all',
                      includeCash
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    + Cash &amp; Proceeds
                  </button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="xl:col-span-2 flex items-center justify-end gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleExportCsv}
                  className="h-9 text-xs gap-1.5"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </Button>
                {hasAnyModelEdits && (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={handleResetScenario}
                    className="h-9 text-xs gap-1"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </Button>
                )}
              </div>
            </div>

            {/* Secondary view options strip */}
            <div className="flex items-center justify-between flex-wrap gap-3 pt-2.5 border-t border-border/40 text-xs">
              <div className="flex items-center gap-3 flex-wrap">
                {/* Grouping Toggle */}
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground font-medium">Subtotals:</span>
                  <div className="inline-flex p-0.5 rounded-md bg-muted border border-border/40">
                    {(
                      [
                        { id: 'flat', label: 'Flat' },
                        { id: 'account', label: 'By Account' },
                        { id: 'holding', label: 'By Holding' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setGroupMode(opt.id)}
                        className={cn(
                          'text-[11px] font-medium px-2 py-0.5 rounded transition-colors',
                          groupMode === opt.id
                            ? 'bg-background text-foreground shadow-2xs font-semibold'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Cell Display Mode */}
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground font-medium">Cells:</span>
                  <div className="inline-flex p-0.5 rounded-md bg-muted border border-border/40">
                    {(
                      [
                        { id: 'both', label: '% & $' },
                        { id: 'pct', label: '% Only' },
                        { id: 'dollar', label: '$ Only' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCellDisplay(opt.id)}
                        className={cn(
                          'text-[11px] font-medium px-2 py-0.5 rounded transition-colors',
                          cellDisplay === opt.id
                            ? 'bg-background text-foreground shadow-2xs font-semibold'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Applicable vs All Categories */}
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[11px] text-muted-foreground hover:text-foreground">
                  <Checkbox
                    checked={showAllCategories}
                    onCheckedChange={(c) => setShowAllCategories(Boolean(c))}
                  />
                  <span>
                    Show all categories ({matrix.applicableCategories.length} of{' '}
                    {matrix.allCategories.length} applicable)
                  </span>
                </label>
              </div>

              {(selectedPortfolioIds.length > 0 || selectedAccountIds.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPortfolioIds([]);
                    setSelectedAccountIds([]);
                  }}
                  className="text-[11px] text-primary hover:underline font-semibold"
                >
                  Clear filters
                </button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* ================================================================ */}
        {/* KPI SUMMARY STRIP                                                */}
        {/* ================================================================ */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <Card className="glass-card">
            <CardContent className="p-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {includeCash ? 'Filtered Total (Incl. Cash)' : 'Filtered Holdings Total'}
                </p>
                <div className="flex items-baseline gap-2 mt-1 flex-wrap">
                  <span className="text-lg font-bold text-foreground num">
                    {formatCurrency(
                      summary.hasActiveTrades ? summary.modeledTotalHome : summary.currentTotalHome,
                      homeCurrency,
                    )}
                  </span>
                  {summary.hasActiveTrades && Math.abs(summary.deltaTotalHome) > 0.01 && (
                    <Badge
                      variant="outline"
                      className={cn(
                        'text-[10px] num px-1.5 py-0',
                        summary.deltaTotalHome > 0
                          ? 'text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                          : 'text-rose-600 dark:text-rose-400 border-rose-500/30',
                      )}
                    >
                      {summary.deltaTotalHome > 0 ? '+' : ''}
                      {formatCurrency(summary.deltaTotalHome, homeCurrency)}
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5 num">
                  {summary.hasActiveTrades
                    ? `Baseline: ${formatCurrency(summary.currentTotalHome, homeCurrency)}`
                    : `${matrix.holdingRows.length} positions across ${matrix.filteredAccounts.length} accounts`}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 shrink-0">
                <Wallet className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="glass-card">
            <CardContent className="p-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Modeled Sells
                </p>
                <p className="text-lg font-bold text-rose-600 dark:text-rose-400 num mt-1">
                  {summary.totalSellProceedsHome > 0
                    ? `-${formatCurrency(summary.totalSellProceedsHome, homeCurrency)}`
                    : formatCurrency(0, homeCurrency)}
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {summary.fullSellCount + summary.partialSellCount > 0 ? (
                    <>
                      {summary.fullSellCount > 0 && `${summary.fullSellCount} full`}
                      {summary.fullSellCount > 0 && summary.partialSellCount > 0 && ' · '}
                      {summary.partialSellCount > 0 && `${summary.partialSellCount} partial`}
                      {Math.abs(summary.totalEstimatedTaxableGainHome) > 0.5 && (
                        <span className="ml-1.5 text-amber-600 dark:text-amber-400 font-semibold num">
                          (Taxable {summary.totalEstimatedTaxableGainHome > 0 ? '+' : ''}
                          {formatCurrency(summary.totalEstimatedTaxableGainHome, homeCurrency)})
                        </span>
                      )}
                    </>
                  ) : (
                    'Click red sell icon on any holding'
                  )}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 shrink-0">
                <TrendingDown className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="glass-card">
            <CardContent className="p-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Modeled Buys
                </p>
                <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400 num mt-1">
                  {summary.totalBuyCostHome > 0
                    ? `+${formatCurrency(summary.totalBuyCostHome, homeCurrency)}`
                    : formatCurrency(0, homeCurrency)}
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {summary.activeBuyCount > 0
                    ? `${summary.activeBuyCount} active modeled ${summary.activeBuyCount === 1 ? 'buy' : 'buys'}`
                    : 'Click green buy icon or use blank rows'}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
                <TrendingUp className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="glass-card">
            <CardContent className="p-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {summary.uninvestedProceedsHome > 0.01
                    ? 'Uninvested Sale Proceeds'
                    : summary.newCashRequiredHome > 0.01
                      ? 'New Cash Required'
                      : 'Net Cash Balance'}
                </p>
                <p
                  className={cn(
                    'text-lg font-bold num mt-1',
                    summary.uninvestedProceedsHome > 0.01
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : summary.newCashRequiredHome > 0.01
                        ? 'text-violet-600 dark:text-violet-400'
                        : 'text-foreground',
                  )}
                >
                  {summary.uninvestedProceedsHome > 0.01
                    ? `+${formatCurrency(summary.uninvestedProceedsHome, homeCurrency)}`
                    : summary.newCashRequiredHome > 0.01
                      ? formatCurrency(summary.newCashRequiredHome, homeCurrency)
                      : formatCurrency(includeCash ? summary.endingCashHome : 0, homeCurrency)}
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {summary.uninvestedProceedsHome > 0.01
                    ? includeCash
                      ? 'Retained in Cash category'
                      : 'Ready to deploy into buy rows'
                    : summary.newCashRequiredHome > 0.01
                      ? 'Buys exceed sale proceeds'
                      : summary.hasActiveTrades
                        ? 'Cash-neutral rebalance'
                        : includeCash
                          ? `Starting cash: ${formatCurrency(summary.currentCashTotalHome, homeCurrency)}`
                          : 'No pending cash flow'}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400 shrink-0">
                <DollarSign className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* ================================================================ */}
        {/* MAIN ASSET ALLOCATION & TRADE MODELING MATRIX TABLE              */}
        {/* ================================================================ */}
        <Card className="glass-card overflow-hidden">
          <CardHeader className="pb-3 border-b border-border/50 flex flex-row items-center justify-between flex-wrap gap-3">
            <div>
              <CardTitle id={tableHeadingId} className="text-base flex items-center gap-2">
                <Table2 className="h-4 w-4 text-primary" />
                Holdings Asset Allocation Matrix &amp; Trade Simulator
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Each holding is listed per account with its % allocation across applicable asset
                categories. Model full or partial sales inline, or use the blank rows below to
                lookup securities, edit weights, and simulate buys.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addBlankBuyRow}
              className="h-8 text-xs gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Blank Row
            </Button>
          </CardHeader>

          <CardContent className="p-0">
            {/* Screen-reader live announcement for sorting (Modern Web Guidance sortable-table) */}
            <div
              role="status"
              aria-live="polite"
              className="sr-only"
            >
              {sortAnnouncement}
            </div>

            <div
              role="region"
              aria-labelledby={tableHeadingId}
              tabIndex={0}
              className="overflow-auto max-h-[68vh] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <table className="w-full text-xs text-left border-separate border-spacing-0 min-w-[920px]">
                <caption className="sr-only">
                  Holdings asset allocation matrix and trade simulator
                </caption>
                <thead className="sticky top-0 z-20 bg-muted/95 backdrop-blur-sm">
                  <tr className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                    {/* Account Header (Sticky Left + Top) */}
                    <th
                      scope="col"
                      aria-sort={sortKey === 'account' ? sortDir : undefined}
                      className="sticky left-0 z-30 bg-muted/95 border-b border-r border-border/60 p-0 min-w-[155px]"
                    >
                      <button
                        type="button"
                        aria-description="Sortable"
                        onClick={() => handleSort('account', 'Account')}
                        className="w-full px-3 py-3 flex items-center justify-between gap-1 text-left uppercase tracking-wider hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        <span>Account</span>
                        {sortKey === 'account' ? (
                          sortDir === 'ascending' ? (
                            <ArrowUp className="h-3 w-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-40 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    </th>

                    {/* Holding Header */}
                    <th
                      scope="col"
                      aria-sort={sortKey === 'holding' ? sortDir : undefined}
                      className="border-b border-r border-border/50 p-0 min-w-[215px]"
                    >
                      <button
                        type="button"
                        aria-description="Sortable"
                        onClick={() => handleSort('holding', 'Holding')}
                        className="w-full px-3 py-3 flex items-center justify-between gap-1 text-left uppercase tracking-wider hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        <span>Holding</span>
                        {sortKey === 'holding' ? (
                          sortDir === 'ascending' ? (
                            <ArrowUp className="h-3 w-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-40 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    </th>

                    {/* Value Header */}
                    <th
                      scope="col"
                      aria-sort={sortKey === 'value' ? sortDir : undefined}
                      className="border-b border-r border-border/50 p-0 min-w-[130px]"
                    >
                      <button
                        type="button"
                        aria-description="Sortable"
                        onClick={() => handleSort('value', 'Market Value')}
                        className="w-full px-3 py-3 flex items-center justify-end gap-1 text-right uppercase tracking-wider hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        <span>Value ({homeCurrency})</span>
                        {sortKey === 'value' ? (
                          sortDir === 'ascending' ? (
                            <ArrowUp className="h-3 w-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-40 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    </th>

                    {/* Model Trade Header (shown when any sale or buy is active) */}
                    {hasActiveTradeColumn && (
                      <th
                        scope="col"
                        className="px-3 py-3 text-center border-b border-r border-border/60 min-w-[215px]"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400">
                            <TrendingDown className="h-3 w-3" aria-hidden="true" />
                            Sale
                          </span>
                          <span className="text-muted-foreground/60">/</span>
                          <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                            <TrendingUp className="h-3 w-3" aria-hidden="true" />
                            Buy
                          </span>
                        </span>
                      </th>
                    )}

                    {/* Dynamic Applicable Asset Category Headers */}
                    {visibleCategories.map((cat) => {
                      const colKey: SortKey = `cat:${cat.id}`;
                      return (
                        <th
                          key={cat.id}
                          scope="col"
                          aria-sort={sortKey === colKey ? sortDir : undefined}
                          className="border-b border-border/50 p-0 min-w-[100px]"
                        >
                          <button
                            type="button"
                            aria-description="Sortable"
                            onClick={() => handleSort(colKey, cat.name)}
                            className="w-full px-2.5 py-3 flex items-center justify-end gap-1 text-right uppercase tracking-wider hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: cat.color }}
                              aria-hidden="true"
                            />
                            <span className="truncate max-w-[92px]" title={cat.name}>
                              {cat.name}
                            </span>
                            {sortKey === colKey ? (
                              sortDir === 'ascending' ? (
                                <ArrowUp className="h-3 w-3 shrink-0" aria-hidden="true" />
                              ) : (
                                <ArrowDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                              )
                            ) : (
                              <ArrowUpDown
                                className="h-3 w-3 opacity-35 shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        </th>
                      );
                    })}

                    {/* Row Total Header */}
                    <th
                      scope="col"
                      className="px-3 py-3 text-right border-b border-l border-border/60 min-w-[96px]"
                    >
                      Total
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {/* ======================================================== */}
                  {/* EXISTING HOLDINGS (Listed separately per Account)        */}
                  {/* ======================================================== */}
                  {sortedHoldingRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={totalTableColumns}
                        className="px-6 py-8 text-center text-muted-foreground text-xs"
                      >
                        No holdings match the current portfolio &amp; account filter. Adjust filters
                        above or use the blank rows below to model new securities.
                      </td>
                    </tr>
                  ) : groupMode === 'flat' ? (
                    sortedHoldingRows.map((row) => renderHoldingRow(row))
                  ) : (
                    groupedHoldingBlocks?.map((group) => (
                      <React.Fragment key={group.key}>
                        {group.rows.map((row) => renderHoldingRow(row))}
                        {/* Inline Group Subtotal Row */}
                        <tr className="bg-muted/45 border-b border-border/70 font-semibold text-xs">
                          <th
                            scope="row"
                            colSpan={2}
                            className="sticky left-0 z-10 bg-muted/95 px-3 py-2 text-left border-r border-border/50"
                          >
                            <span className="text-[11px] uppercase tracking-wider text-muted-foreground mr-1.5">
                              {groupMode === 'account' ? 'Account Subtotal:' : 'Holding Subtotal:'}
                            </span>
                            <span className="font-bold text-foreground">{group.title}</span>
                            <span className="text-[10px] font-normal text-muted-foreground ml-1.5">
                              ({group.subtitle})
                            </span>
                          </th>
                          <td className="px-3 py-2 text-right num border-r border-border/40 whitespace-nowrap">
                            <div className="font-bold text-foreground">
                              {formatCurrency(
                                summary.hasActiveTrades
                                  ? group.modeledTotalHome
                                  : group.currentTotalHome,
                                homeCurrency,
                              )}
                            </div>
                            <div className="text-[10px] text-muted-foreground font-normal">
                              {(summary.hasActiveTrades
                                ? group.modeledPortfolioPct
                                : group.currentPortfolioPct
                              ).toFixed(1)}
                              % of filtered
                            </div>
                          </td>
                          {hasActiveTradeColumn && (
                            <td className="px-3 py-2 text-center text-[10px] text-muted-foreground border-r border-border/40">
                              {group.rows.length}{' '}
                              {group.rows.length === 1 ? 'position' : 'positions'}
                            </td>
                          )}
                          {visibleCategories.map((cat) => {
                            const pct = summary.hasActiveTrades
                              ? group.modeledCatPcts[cat.id] || 0
                              : group.currentCatPcts[cat.id] || 0;
                            const val = summary.hasActiveTrades
                              ? group.modeledCatVals[cat.id] || 0
                              : group.currentCatVals[cat.id] || 0;
                            return (
                              <td
                                key={cat.id}
                                className="px-2.5 py-2 text-right num whitespace-nowrap"
                              >
                                {pct > 0.001 || val > 0.01 ? (
                                  <>
                                    <div className="text-[11px] font-bold text-foreground">
                                      {pct.toFixed(1)}%
                                    </div>
                                    <div className="text-[10px] text-muted-foreground font-normal">
                                      {formatCurrency(val, homeCurrency)}
                                    </div>
                                  </>
                                ) : (
                                  <span className="text-muted-foreground/35">—</span>
                                )}
                              </td>
                            );
                          })}
                          <td className="px-3 py-2 text-right num border-l border-border/40 whitespace-nowrap">
                            <div className="font-bold text-foreground">100%</div>
                            <div className="text-[10px] text-muted-foreground font-normal">
                              {formatCurrency(
                                summary.hasActiveTrades
                                  ? group.modeledTotalHome
                                  : group.currentTotalHome,
                                homeCurrency,
                              )}
                            </div>
                          </td>
                        </tr>
                      </React.Fragment>
                    ))
                  )}

                  {/* ======================================================== */}
                  {/* ACCOUNT CASH ROWS (Only when Include Cash & Proceeds ON) */}
                  {/* ======================================================== */}
                  {includeCash &&
                    matrix.cashRows.filter(
                      (cr) => cr.startingCashHome > 0.01 || cr.endingCashHome > 0.01,
                    ).length > 0 && (
                      <>
                        <tr className="bg-slate-500/10 border-y border-border/60">
                          <td
                            colSpan={totalTableColumns}
                            className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
                          >
                            Account Cash &amp; Retained Sale Proceeds
                          </td>
                        </tr>
                        {matrix.cashRows
                          .filter((cr) => cr.startingCashHome > 0.01 || cr.endingCashHome > 0.01)
                          .map((cr) => (
                            <tr
                              key={`cash-${cr.accountId}`}
                              className="border-b border-border/40 bg-slate-500/[0.03]"
                            >
                              <th
                                scope="row"
                                className="sticky left-0 z-10 bg-card/95 px-3 py-2 text-left font-semibold text-xs border-r border-border/40"
                              >
                                {cr.accountName}
                                <span className="block text-[10px] font-normal text-muted-foreground">
                                  {cr.portfolioName}
                                </span>
                              </th>
                              <td className="px-3 py-2 border-r border-border/30">
                                <span className="font-bold text-xs text-slate-600 dark:text-slate-300">
                                  CASH
                                </span>
                                <span className="block text-[10px] text-muted-foreground">
                                  Account Cash Balance
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right num border-r border-border/30 whitespace-nowrap">
                                <div className="font-semibold text-foreground">
                                  {formatCurrency(cr.endingCashHome, homeCurrency)}
                                </div>
                                {Math.abs(cr.cashDeltaHome) > 0.01 && (
                                  <div
                                    className={cn(
                                      'text-[10px] font-semibold',
                                      cr.cashDeltaHome > 0
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-rose-600 dark:text-rose-400',
                                    )}
                                  >
                                    {cr.cashDeltaHome > 0 ? '+' : ''}
                                    {formatCurrency(cr.cashDeltaHome, homeCurrency)}
                                  </div>
                                )}
                              </td>
                              {hasActiveTradeColumn && (
                                <td className="px-3 py-2 text-center text-[10px] text-muted-foreground border-r border-border/40">
                                  {cr.newCashRequiredHome > 0.01 ? (
                                    <Badge
                                      variant="outline"
                                      className="text-[9px] text-violet-600 dark:text-violet-400 border-violet-500/30"
                                    >
                                      +{formatCurrency(cr.newCashRequiredHome, homeCurrency)} new cash
                                    </Badge>
                                  ) : cr.sellProceedsHome > 0.01 ? (
                                    <span>
                                      Includes +{formatCurrency(cr.sellProceedsHome, homeCurrency)}{' '}
                                      proceeds
                                    </span>
                                  ) : (
                                    'Cash reserve'
                                  )}
                                </td>
                              )}
                              {visibleCategories.map((cat) => (
                                <td
                                  key={cat.id}
                                  className="px-2.5 py-2 text-right num whitespace-nowrap"
                                >
                                  {cat.id === matrix.cashCategoryId ? (
                                    <>
                                      <div className="font-bold text-xs">100.0%</div>
                                      <div className="text-[10px] text-muted-foreground">
                                        {formatCurrency(cr.endingCashHome, homeCurrency)}
                                      </div>
                                    </>
                                  ) : (
                                    <span className="text-muted-foreground/35">—</span>
                                  )}
                                </td>
                              ))}
                              <td className="px-3 py-2 text-right num border-l border-border/40 whitespace-nowrap">
                                <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                  100%
                                </div>
                                <div className="text-[10px] text-muted-foreground">
                                  {formatCurrency(cr.endingCashHome, homeCurrency)}
                                </div>
                              </td>
                            </tr>
                          ))}
                      </>
                    )}

                  {/* ======================================================== */}
                  {/* BLANK ENTRIES & MODELED BUYS SECTION                     */}
                  {/* ======================================================== */}
                  <tr className="bg-emerald-500/[0.08] dark:bg-emerald-500/[0.12] border-y border-emerald-500/30">
                    <td
                      colSpan={totalTableColumns}
                      className="px-3 py-2"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                            Modeled Buys &amp; Blank Security Entries
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            — Search/add any security, enter shares or amount, and edit its asset
                            allocation % inline
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={addBlankBuyRow}
                          className="h-6 text-[11px] text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 gap-1 px-2"
                        >
                          <Plus className="h-3 w-3" />
                          Add Blank Entry
                        </Button>
                      </div>
                    </td>
                  </tr>

                  {buyModels.map((bm, idx) => {
                    const computedBuy = matrix.buyRows.find((r) => r.id === bm.id);
                    const isBlank = !bm.symbol.trim();
                    const isLoadingRow = loadingBuyRowId === bm.id;
                    const weightSum = computedBuy?.rawWeightSumPct || 0;
                    const hasWeightWarn = !isBlank && Math.abs(weightSum - 100) > 0.05;

                    return (
                      <tr
                        key={bm.id}
                        id={`buy-row-${bm.id}`}
                        className={cn(
                          'border-b border-border/50 transition-colors',
                          isBlank
                            ? 'bg-muted/[0.15] hover:bg-muted/25'
                            : bm.included
                              ? 'bg-emerald-500/[0.04] dark:bg-emerald-500/[0.07]'
                              : 'bg-muted/20 opacity-60',
                        )}
                      >
                        {/* Account Selector Column */}
                        <th
                          scope="row"
                          className="sticky left-0 z-10 bg-card/95 px-2.5 py-2 align-top font-normal border-r border-border/40"
                        >
                          <Select
                            value={bm.accountId || defaultBuyAccountId || '__none__'}
                            onValueChange={(val) =>
                              updateBuyRowField(bm.id, 'accountId', val === '__none__' ? '' : val)
                            }
                          >
                            <SelectTrigger
                              className="h-8 text-[11px] px-2"
                              aria-label={`Target account for modeled buy row ${idx + 1}`}
                            >
                              <SelectValue placeholder="Select account" />
                            </SelectTrigger>
                            <SelectContent>
                              {matrix.filteredAccounts.length === 0 ? (
                                <SelectItem value="__none__">Unassigned</SelectItem>
                              ) : (
                                matrix.filteredAccounts.map((a) => (
                                  <SelectItem key={a.id} value={a.id} className="text-xs">
                                    {a.name} ({a.type})
                                  </SelectItem>
                                ))
                              )}
                            </SelectContent>
                          </Select>
                        </th>

                        {/* Security Lookup / Add Column */}
                        <td className="px-2.5 py-2 align-top border-r border-border/30 min-w-[215px]">
                          <div className="flex items-start gap-1">
                            <div className="flex-1 min-w-0">
                              <SecurityLookupPopover
                                symbol={bm.symbol}
                                name={bm.name}
                                currency={bm.currency}
                                securities={securities}
                                loading={isLoadingRow}
                                onSelectExisting={(sec) => populateBuyRowFromSecurity(bm.id, sec)}
                                onSelectYahooResult={(res) =>
                                  lookupAndPopulateBuyRow(
                                    bm.id,
                                    res.symbol,
                                    res.shortname,
                                    res.type,
                                  )
                                }
                                onLookupRawSymbol={(raw) => lookupAndPopulateBuyRow(bm.id, raw)}
                                onCreateCustom={(raw) => createCustomBuySecurity(bm.id, raw)}
                                onClear={() => clearOrRemoveBuyRow(bm.id)}
                              />
                            </div>
                            {!isBlank && (
                              <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6 text-muted-foreground hover:text-foreground"
                                  onClick={() =>
                                    openAllocationEditorForBuy(
                                      bm,
                                      computedBuy?.categoryWeights || {},
                                    )
                                  }
                                  title={`Edit all asset categories for ${bm.symbol}`}
                                  aria-label={`Edit all asset categories for ${bm.symbol}`}
                                >
                                  <Pencil className="h-3 w-3" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6 text-muted-foreground hover:text-destructive"
                                  onClick={() => clearOrRemoveBuyRow(bm.id)}
                                  title="Remove modeled buy row"
                                  aria-label={`Remove ${bm.symbol}`}
                                >
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Modeled Buy Value & Weight Column */}
                        <td className="px-3 py-2 text-right align-top border-r border-border/30 whitespace-nowrap">
                          {isBlank ? (
                            <span className="text-[11px] text-muted-foreground/50 italic">
                              Blank entry
                            </span>
                          ) : (
                            <div className="space-y-1">
                              <div className="flex items-center justify-end gap-1.5">
                                <Checkbox
                                  checked={bm.included}
                                  onCheckedChange={(c) =>
                                    updateBuyRowField(bm.id, 'included', Boolean(c))
                                  }
                                  aria-label={`Include ${bm.symbol} buy in model`}
                                />
                                <span className="font-bold num text-xs text-emerald-600 dark:text-emerald-400">
                                  +{formatCurrency(computedBuy?.amountHome || 0, homeCurrency)}
                                </span>
                              </div>
                              <div className="text-[10px] text-muted-foreground num">
                                {(computedBuy?.modeledWeightOfPortfolioPct || 0).toFixed(1)}% of
                                modeled
                              </div>
                            </div>
                          )}
                        </td>

                        {/* Buy Inputs: Price / Shares / Amount + Deploy Proceeds */}
                        {hasActiveTradeColumn && (
                          <td className="px-2.5 py-2 align-top border-r border-border/40 min-w-[215px]">
                            {isBlank ? (
                              <div className="text-[10px] text-muted-foreground/60 text-center py-1.5">
                                Select a security to model a buy
                              </div>
                            ) : (
                              <div className="space-y-1.5 bg-background/80 p-2 rounded-lg border border-emerald-500/35">
                                <div className="flex items-center justify-between gap-1">
                                  <Badge className="text-[9px] px-1.5 py-0 h-4 gap-0.5 uppercase tracking-wider font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20">
                                    <TrendingUp className="h-2.5 w-2.5" aria-hidden="true" />
                                    Buy
                                  </Badge>
                                  <button
                                    type="button"
                                    onClick={() => clearOrRemoveBuyRow(bm.id)}
                                    className="text-muted-foreground hover:text-destructive p-0.5 rounded"
                                    title="Remove modeled buy"
                                    aria-label={`Remove modeled buy for ${bm.symbol}`}
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                <div className="grid grid-cols-3 gap-1">
                                  <div>
                                    <label className="text-[9px] text-muted-foreground block mb-0.5">
                                      Price ({bm.currency})
                                    </label>
                                    <Input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={bm.price || ''}
                                      onChange={(e) =>
                                        updateBuyRowField(bm.id, 'price', e.target.value)
                                      }
                                      className="h-6 text-[11px] px-1.5 num"
                                      aria-label={`Unit price for ${bm.symbol}`}
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[9px] text-muted-foreground block mb-0.5">
                                      Shares
                                    </label>
                                    <Input
                                      type="number"
                                      min="0"
                                      step="any"
                                      data-buy-shares="true"
                                      value={bm.shares || ''}
                                      onChange={(e) =>
                                        updateBuyRowField(bm.id, 'shares', e.target.value)
                                      }
                                      className="h-6 text-[11px] px-1.5 num font-semibold"
                                      aria-label={`Shares to buy for ${bm.symbol}`}
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[9px] text-muted-foreground block mb-0.5">
                                      Amount ({bm.currency})
                                    </label>
                                    <Input
                                      type="number"
                                      min="0"
                                      step="100"
                                      value={bm.amount || ''}
                                      onChange={(e) =>
                                        updateBuyRowField(bm.id, 'amount', e.target.value)
                                      }
                                      className="h-6 text-[11px] px-1.5 num font-semibold"
                                      aria-label={`Dollar amount to buy for ${bm.symbol}`}
                                    />
                                  </div>
                                </div>

                                {/* Quick-fill helpers: Deploy Uninvested Proceeds + Quick amounts */}
                                <div className="flex items-center gap-1 flex-wrap">
                                  {summary.uninvestedProceedsHome > 0.01 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        deployProceedsToBuyRow(bm.id, summary.uninvestedProceedsHome)
                                      }
                                      className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 transition-colors"
                                    >
                                      Deploy Proceeds (
                                      {formatCurrency(summary.uninvestedProceedsHome, homeCurrency)})
                                    </button>
                                  )}
                                  {[1000, 5000, 10000].map((preset) => (
                                    <button
                                      key={preset}
                                      type="button"
                                      onClick={() =>
                                        updateBuyRowField(bm.id, 'amount', String(preset))
                                      }
                                      className="text-[9px] font-medium px-1.5 py-0.5 rounded bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground"
                                    >
                                      ${preset / 1000}k
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </td>
                        )}

                        {/* Inline Editable Asset Category % Cells for Buy Row */}
                        {visibleCategories.map((cat) => {
                          if (isBlank) {
                            return (
                              <td
                                key={cat.id}
                                className="px-2.5 py-2.5 text-right text-muted-foreground/30 num"
                              >
                                —
                              </td>
                            );
                          }

                          const rawCellPct =
                            bm.customWeights && Object.keys(bm.customWeights).length > 0
                              ? bm.customWeights[cat.id] ?? ''
                              : computedBuy?.categoryWeights[cat.id]
                                ? Number(computedBuy.categoryWeights[cat.id].toFixed(1))
                                : '';
                          const catDollar = computedBuy?.modeledCategoryValuesHome[cat.id] || 0;

                          return (
                            <td key={cat.id} className="px-2 py-2 align-top min-w-[100px]">
                              <div className="flex items-center justify-end gap-0.5">
                                <Input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.5"
                                  placeholder="0"
                                  value={rawCellPct}
                                  onChange={(e) =>
                                    updateBuyRowInlineWeight(bm.id, cat.id, e.target.value)
                                  }
                                  className="h-6 w-14 text-right text-[11px] px-1.5 num font-semibold"
                                  aria-label={`${bm.symbol} ${cat.name} allocation percentage`}
                                />
                                <span className="text-[10px] text-muted-foreground">%</span>
                              </div>
                              {catDollar > 0.01 && (
                                <div className="text-[10px] text-emerald-700 dark:text-emerald-400 text-right num mt-0.5">
                                  +{formatCurrency(catDollar, homeCurrency)}
                                </div>
                              )}
                            </td>
                          );
                        })}

                        {/* Buy Row Weight Sum & Validation Cell */}
                        <td className="px-3 py-2 text-right align-top border-l border-border/40 whitespace-nowrap">
                          {isBlank ? (
                            <span className="text-muted-foreground/30">—</span>
                          ) : (
                            <div className="space-y-1">
                              <div
                                className={cn(
                                  'text-[11px] font-bold num',
                                  hasWeightWarn
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-600 dark:text-emerald-400',
                                )}
                              >
                                {weightSum.toFixed(1)}%
                              </div>
                              {hasWeightWarn && (
                                <button
                                  type="button"
                                  onClick={() => normalizeBuyRowWeights(bm.id)}
                                  className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25 border border-amber-500/30"
                                  title="Proportionally scale weights to sum to 100%"
                                >
                                  Normalize
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>

                {/* ========================================================== */}
                {/* STICKY FOOTER: GRAND TOTALS BY ASSET CATEGORY              */}
                {/* ========================================================== */}
                <tfoot className="sticky bottom-0 z-20 bg-card/98 backdrop-blur-md shadow-[0_-2px_8px_rgba(0,0,0,0.06)]">
                  {/* Current Baseline Total Row */}
                  <tr className="border-t-2 border-border font-semibold text-xs bg-muted/60">
                    <th
                      scope="row"
                      colSpan={2}
                      className="sticky left-0 z-30 bg-muted/95 px-3 py-2.5 text-left border-r border-border/50 uppercase tracking-wider text-[11px]"
                    >
                      Current Total ({matrix.holdingRows.length} holdings)
                    </th>
                    <td className="px-3 py-2.5 text-right num font-bold border-r border-border/40 whitespace-nowrap">
                      {formatCurrency(summary.currentTotalHome, homeCurrency)}
                      <div className="text-[10px] font-normal text-muted-foreground">100.0%</div>
                    </td>
                    {hasActiveTradeColumn && (
                      <td className="px-3 py-2.5 text-center text-[10px] text-muted-foreground border-r border-border/50">
                        Baseline
                      </td>
                    )}
                    {visibleCategories.map((cat) => {
                      const ct = matrix.categoryTotals.find((c) => c.categoryId === cat.id);
                      const curPct = ct?.currentPct || 0;
                      const curVal = ct?.currentValueHome || 0;
                      return (
                        <td
                          key={cat.id}
                          className="px-2.5 py-2.5 text-right num whitespace-nowrap"
                        >
                          <div className="font-bold text-foreground">{curPct.toFixed(1)}%</div>
                          <div className="text-[10px] font-normal text-muted-foreground">
                            {formatCurrency(curVal, homeCurrency)}
                          </div>
                        </td>
                      );
                    })}
                    <td className="px-3 py-2.5 text-right num font-bold border-l border-border/50 whitespace-nowrap">
                      {summary.currentTotalHome > 0 ? '100.0%' : '0.0%'}
                    </td>
                  </tr>

                  {/* Modeled Impact Total Row (shown prominently whenever trades exist) */}
                  {summary.hasActiveTrades && (
                    <tr className="border-t border-violet-500/30 bg-violet-500/[0.08] dark:bg-violet-500/[0.14] font-bold text-xs">
                      <th
                        scope="row"
                        colSpan={2}
                        className="sticky left-0 z-30 bg-violet-50 dark:bg-violet-950 px-3 py-2.5 text-left border-r border-violet-500/30 uppercase tracking-wider text-[11px] text-violet-700 dark:text-violet-300"
                      >
                        Modeled Total (After Trades)
                      </th>
                      <td className="px-3 py-2.5 text-right num text-violet-700 dark:text-violet-300 border-r border-violet-500/20 whitespace-nowrap">
                        <div>{formatCurrency(summary.modeledTotalHome, homeCurrency)}</div>
                        <div className="text-[10px] font-semibold">
                          {summary.deltaTotalHome >= 0 ? '+' : ''}
                          {formatCurrency(summary.deltaTotalHome, homeCurrency)}
                        </div>
                      </td>
                      {hasActiveTradeColumn && (
                        <td className="px-3 py-2.5 text-center text-[10px] border-r border-violet-500/20 whitespace-nowrap">
                          <span className="text-rose-600 dark:text-rose-400 num font-semibold">
                            -{formatCurrency(summary.totalSellProceedsHome, homeCurrency)}
                          </span>
                          <span className="mx-1 text-muted-foreground">/</span>
                          <span className="text-emerald-600 dark:text-emerald-400 num font-semibold">
                            +{formatCurrency(summary.totalBuyCostHome, homeCurrency)}
                          </span>
                        </td>
                      )}
                      {visibleCategories.map((cat) => {
                        const ct = matrix.categoryTotals.find((c) => c.categoryId === cat.id);
                        const modPct = ct?.modeledPct || 0;
                        const modVal = ct?.modeledValueHome || 0;
                        const deltaPct = ct?.deltaPct || 0;
                        return (
                          <td
                            key={cat.id}
                            className="px-2.5 py-2.5 text-right num whitespace-nowrap"
                          >
                            <div className="text-violet-700 dark:text-violet-300 font-extrabold">
                              {modPct.toFixed(1)}%
                            </div>
                            <div className="text-[10px] text-muted-foreground font-medium">
                              {formatCurrency(modVal, homeCurrency)}
                            </div>
                            {Math.abs(deltaPct) >= 0.05 && (
                              <div
                                className={cn(
                                  'text-[10px] font-bold mt-0.5',
                                  deltaPct > 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400',
                                )}
                              >
                                {deltaPct > 0 ? '+' : ''}
                                {deltaPct.toFixed(1)} pp
                              </div>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-3 py-2.5 text-right num text-violet-700 dark:text-violet-300 border-l border-violet-500/30 whitespace-nowrap">
                        {summary.modeledTotalHome > 0 ? '100.0%' : '0.0%'}
                      </td>
                    </tr>
                  )}
                </tfoot>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* ================================================================ */}
        {/* ALLOCATION IMPACT CHART + TOTALS BY ASSET CATEGORY               */}
        {/* ================================================================ */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5 glass-card">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <PieChart className="h-4 w-4 text-primary" />
                Current vs. Modeled Allocation (%)
              </CardTitle>
              <CardDescription className="text-xs">
                Impact of modeled sells and buys across filtered holdings
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[240px] w-full">
                {isVisible && (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={impactChartData}
                      margin={{ left: -18, right: 8, top: 10, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 9 }} tickFormatter={(v) => `${v}%`} />
                      <RechartsTooltip
                        formatter={(val) => [`${val}%`]}
                        contentStyle={{ fontSize: 11, borderRadius: 6 }}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Current" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Modeled" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                      {isTargetValid && <Bar dataKey="Target" fill="#10b981" radius={[4, 4, 0, 0]} />}
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-7 glass-card">
            <CardHeader className="pb-2 border-b border-border/40">
              <CardTitle className="text-sm font-semibold">
                Totals by Asset Category (Current vs. Modeled Impact)
              </CardTitle>
              <CardDescription className="text-xs">
                Exact dollar and percentage-point shifts from your modeled sells and buys
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-muted/40 border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                    <th className="px-3 py-2.5">Asset Category</th>
                    <th className="px-3 py-2.5 text-right">Current</th>
                    <th className="px-3 py-2.5 text-right">Sells</th>
                    <th className="px-3 py-2.5 text-right">Buys</th>
                    <th className="px-3 py-2.5 text-right">Modeled</th>
                    <th className="px-3 py-2.5 text-right">Shift (Δ)</th>
                    {isTargetValid && <th className="px-3 py-2.5 text-right">vs Target</th>}
                  </tr>
                </thead>
                <tbody>
                  {matrix.categoryTotals.map((ct) => {
                    const isPos = ct.deltaPct > 0.05;
                    const isNeg = ct.deltaPct < -0.05;
                    const driftImproved =
                      ct.currentDriftPct !== null &&
                      ct.modeledDriftPct !== null &&
                      Math.abs(ct.modeledDriftPct) + 0.05 < Math.abs(ct.currentDriftPct);

                    return (
                      <tr key={ct.categoryId} className="border-b border-border/40 hover:bg-muted/15">
                        <td className="px-3 py-2.5 font-semibold whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: ct.color }}
                            />
                            <span>{ct.name}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right num whitespace-nowrap">
                          <div className="font-semibold text-foreground">
                            {ct.currentPct.toFixed(1)}%
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            {formatCurrency(ct.currentValueHome, homeCurrency)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right num whitespace-nowrap text-rose-600 dark:text-rose-400">
                          {ct.sellImpactHome < -0.01
                            ? formatCurrency(ct.sellImpactHome, homeCurrency)
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right num whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                          {ct.buyImpactHome > 0.01
                            ? `+${formatCurrency(ct.buyImpactHome, homeCurrency)}`
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right num whitespace-nowrap">
                          <div className="font-bold text-violet-600 dark:text-violet-400">
                            {ct.modeledPct.toFixed(1)}%
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            {formatCurrency(ct.modeledValueHome, homeCurrency)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          {isPos ? (
                            <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px] num font-bold px-1.5 py-0">
                              <ArrowUpRight className="h-3 w-3 mr-0.5" />+{ct.deltaPct.toFixed(1)} pp
                            </Badge>
                          ) : isNeg ? (
                            <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 text-[10px] num font-bold px-1.5 py-0">
                              <ArrowDownRight className="h-3 w-3 mr-0.5" />
                              {ct.deltaPct.toFixed(1)} pp
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-[10px] text-muted-foreground num font-normal px-1.5 py-0"
                            >
                              <Equal className="h-2.5 w-2.5 mr-0.5" />
                              0.0 pp
                            </Badge>
                          )}
                        </td>
                        {isTargetValid && (
                          <td className="px-3 py-2.5 text-right num whitespace-nowrap">
                            <div className="text-[11px] font-semibold">
                              {ct.targetPct?.toFixed(0)}%
                            </div>
                            {ct.modeledDriftPct !== null && (
                              <div
                                className={cn(
                                  'text-[10px]',
                                  driftImproved
                                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                    : 'text-muted-foreground',
                                )}
                              >
                                {ct.modeledDriftPct > 0 ? '+' : ''}
                                {ct.modeledDriftPct.toFixed(1)}% drift
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-muted/40 font-bold text-xs">
                    <td className="px-3 py-2.5 uppercase text-[11px]">Total</td>
                    <td className="px-3 py-2.5 text-right num">
                      {summary.currentTotalHome > 0 ? '100.0%' : '0.0%'}
                      <div className="text-[10px] font-normal text-muted-foreground">
                        {formatCurrency(summary.currentTotalHome, homeCurrency)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right num text-rose-600 dark:text-rose-400">
                      {summary.totalSoldMarketValueHome > 0.01
                        ? `-${formatCurrency(summary.totalSoldMarketValueHome, homeCurrency)}`
                        : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right num text-emerald-600 dark:text-emerald-400">
                      {summary.totalBuyCostHome > 0.01
                        ? `+${formatCurrency(summary.totalBuyCostHome, homeCurrency)}`
                        : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right num text-violet-600 dark:text-violet-400">
                      {summary.modeledTotalHome > 0 ? '100.0%' : '0.0%'}
                      <div className="text-[10px] font-normal text-muted-foreground">
                        {formatCurrency(summary.modeledTotalHome, homeCurrency)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right num text-[10px] text-muted-foreground">
                      {summary.deltaTotalHome >= 0 ? '+' : ''}
                      {formatCurrency(summary.deltaTotalHome, homeCurrency)}
                    </td>
                    {isTargetValid && <td className="px-3 py-2.5 text-right num">100%</td>}
                  </tr>
                </tfoot>
              </table>
            </CardContent>
          </Card>
        </div>

        {/* ================================================================ */}
        {/* BREAKDOWN SUMMARIES: TOTALS BY ACCOUNT & TOTALS BY HOLDING       */}
        {/* ================================================================ */}
        <Card className="glass-card">
          <Tabs defaultValue="by-account" className="w-full">
            <CardHeader className="pb-3 border-b border-border/40 flex flex-row items-center justify-between flex-wrap gap-3">
              <div>
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Layers className="h-4 w-4 text-primary" />
                  Totals by Account &amp; Totals by Holding
                </CardTitle>
                <CardDescription className="text-xs mt-0.5">
                  Cross-check aggregated allocations per account and consolidated per security
                  across all filtered accounts
                </CardDescription>
              </div>
              <TabsList className="grid grid-cols-2 w-full sm:w-[300px]">
                <TabsTrigger value="by-account" className="text-xs">
                  Totals by Account ({matrix.accountTotals.length})
                </TabsTrigger>
                <TabsTrigger value="by-holding" className="text-xs">
                  Totals by Holding ({matrix.holdingTotals.length})
                </TabsTrigger>
              </TabsList>
            </CardHeader>

            {/* Totals by Account */}
            <TabsContent value="by-account" className="m-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse min-w-[760px]">
                  <thead>
                    <tr className="bg-muted/40 border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                      <th className="px-3 py-2.5">Account</th>
                      <th className="px-3 py-2.5 text-right">Current ({homeCurrency})</th>
                      <th className="px-3 py-2.5 text-right">Modeled ({homeCurrency})</th>
                      <th className="px-3 py-2.5 text-right">% of Filtered</th>
                      {visibleCategories.map((cat) => (
                        <th key={cat.id} className="px-2.5 py-2.5 text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: cat.color }}
                            />
                            {cat.name}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.accountTotals.map((acct) => (
                      <tr key={acct.accountId} className="border-b border-border/40 hover:bg-muted/15">
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-foreground">{acct.accountName}</div>
                          <div className="text-[10px] text-muted-foreground">
                            {acct.portfolioName} · {acct.accountType} · {acct.holdingCount}{' '}
                            {acct.holdingCount === 1 ? 'holding' : 'holdings'}
                            {acct.buyCount > 0 && ` + ${acct.buyCount} buy`}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right num whitespace-nowrap">
                          {formatCurrency(acct.currentValueHome, homeCurrency)}
                        </td>
                        <td className="px-3 py-2.5 text-right num font-bold whitespace-nowrap">
                          <span
                            className={
                              Math.abs(acct.deltaValueHome) > 0.01
                                ? 'text-violet-600 dark:text-violet-400'
                                : 'text-foreground'
                            }
                          >
                            {formatCurrency(acct.modeledValueHome, homeCurrency)}
                          </span>
                          {Math.abs(acct.deltaValueHome) > 0.01 && (
                            <div
                              className={cn(
                                'text-[10px] font-semibold',
                                acct.deltaValueHome > 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400',
                              )}
                            >
                              {acct.deltaValueHome > 0 ? '+' : ''}
                              {formatCurrency(acct.deltaValueHome, homeCurrency)}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right num whitespace-nowrap">
                          {summary.hasActiveTrades ? (
                            <>
                              <span className="text-muted-foreground">
                                {acct.currentPortfolioPct.toFixed(1)}%
                              </span>{' '}
                              →{' '}
                              <strong className="text-foreground">
                                {acct.modeledPortfolioPct.toFixed(1)}%
                              </strong>
                            </>
                          ) : (
                            <span className="font-semibold">
                              {acct.currentPortfolioPct.toFixed(1)}%
                            </span>
                          )}
                        </td>
                        {visibleCategories.map((cat) => {
                          const pct = summary.hasActiveTrades
                            ? acct.modeledCategoryPctOfAccount[cat.id] || 0
                            : acct.currentCategoryPctOfAccount[cat.id] || 0;
                          const val = summary.hasActiveTrades
                            ? acct.modeledCategoryValuesHome[cat.id] || 0
                            : acct.currentCategoryValuesHome[cat.id] || 0;
                          return (
                            <td
                              key={cat.id}
                              className="px-2.5 py-2.5 text-right num whitespace-nowrap"
                            >
                              {pct > 0.001 || val > 0.01 ? (
                                <>
                                  <div className="font-semibold text-foreground">
                                    {pct.toFixed(1)}%
                                  </div>
                                  <div className="text-[10px] text-muted-foreground">
                                    {formatCurrency(val, homeCurrency)}
                                  </div>
                                </>
                              ) : (
                                <span className="text-muted-foreground/35">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-muted/40 font-bold text-xs">
                      <td className="px-3 py-2.5 uppercase text-[11px]">All Filtered Accounts</td>
                      <td className="px-3 py-2.5 text-right num">
                        {formatCurrency(summary.currentTotalHome, homeCurrency)}
                      </td>
                      <td className="px-3 py-2.5 text-right num text-violet-600 dark:text-violet-400">
                        {formatCurrency(summary.modeledTotalHome, homeCurrency)}
                      </td>
                      <td className="px-3 py-2.5 text-right num">
                        {summary.modeledTotalHome > 0 ? '100.0%' : '0.0%'}
                      </td>
                      {visibleCategories.map((cat) => {
                        const ct = matrix.categoryTotals.find((c) => c.categoryId === cat.id);
                        return (
                          <td key={cat.id} className="px-2.5 py-2.5 text-right num whitespace-nowrap">
                            <div>
                              {(summary.hasActiveTrades
                                ? ct?.modeledPct || 0
                                : ct?.currentPct || 0
                              ).toFixed(1)}
                              %
                            </div>
                            <div className="text-[10px] font-normal text-muted-foreground">
                              {formatCurrency(
                                summary.hasActiveTrades
                                  ? ct?.modeledValueHome || 0
                                  : ct?.currentValueHome || 0,
                                homeCurrency,
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </TabsContent>

            {/* Totals by Holding (Consolidated across multiple accounts) */}
            <TabsContent value="by-holding" className="m-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse min-w-[780px]">
                  <thead>
                    <tr className="bg-muted/40 border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                      <th className="px-3 py-2.5">Holding (Consolidated)</th>
                      <th className="px-3 py-2.5 text-right">Shares (Cur → Mod)</th>
                      <th className="px-3 py-2.5 text-right">Current ({homeCurrency})</th>
                      <th className="px-3 py-2.5 text-right">Modeled ({homeCurrency})</th>
                      <th className="px-3 py-2.5 text-right">% of Filtered</th>
                      {visibleCategories.map((cat) => (
                        <th key={cat.id} className="px-2.5 py-2.5 text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: cat.color }}
                            />
                            {cat.name}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.holdingTotals.map((ht) => (
                      <tr key={ht.key} className="border-b border-border/40 hover:bg-muted/15">
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-extrabold text-foreground">{ht.symbol}</span>
                            {ht.accountCount > 1 && (
                              <Badge variant="secondary" className="text-[9px] px-1.5 py-0 h-4">
                                {ht.accountCount} accounts
                              </Badge>
                            )}
                            {ht.isModeledOnly && (
                              <Badge className="text-[9px] px-1.5 py-0 h-4 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30">
                                New Buy
                              </Badge>
                            )}
                          </div>
                          <div className="text-[10px] text-muted-foreground truncate max-w-[230px]">
                            {ht.accountNames.join(', ')}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right num whitespace-nowrap">
                          {ht.sharesSold > 0 || ht.sharesBought > 0 ? (
                            <>
                              <span className="text-muted-foreground">
                                {formatShares(ht.currentShares)}
                              </span>{' '}
                              →{' '}
                              <strong className="text-foreground">
                                {formatShares(ht.modeledShares)}
                              </strong>
                            </>
                          ) : (
                            formatShares(ht.currentShares)
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right num whitespace-nowrap">
                          {formatCurrency(ht.currentValueHome, homeCurrency)}
                        </td>
                        <td className="px-3 py-2.5 text-right num font-bold whitespace-nowrap">
                          <span
                            className={
                              Math.abs(ht.deltaValueHome) > 0.01
                                ? 'text-violet-600 dark:text-violet-400'
                                : 'text-foreground'
                            }
                          >
                            {formatCurrency(ht.modeledValueHome, homeCurrency)}
                          </span>
                          {Math.abs(ht.deltaValueHome) > 0.01 && (
                            <div
                              className={cn(
                                'text-[10px] font-semibold',
                                ht.deltaValueHome > 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400',
                              )}
                            >
                              {ht.deltaValueHome > 0 ? '+' : ''}
                              {formatCurrency(ht.deltaValueHome, homeCurrency)}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right num whitespace-nowrap">
                          {summary.hasActiveTrades ? (
                            <>
                              <span className="text-muted-foreground">
                                {ht.currentPortfolioPct.toFixed(1)}%
                              </span>{' '}
                              →{' '}
                              <strong className="text-foreground">
                                {ht.modeledPortfolioPct.toFixed(1)}%
                              </strong>
                            </>
                          ) : (
                            <span className="font-semibold">
                              {ht.currentPortfolioPct.toFixed(1)}%
                            </span>
                          )}
                        </td>
                        {visibleCategories.map((cat) => {
                          const pct = ht.categoryWeights[cat.id] || 0;
                          const val = summary.hasActiveTrades
                            ? ht.modeledCategoryValuesHome[cat.id] || 0
                            : ht.currentCategoryValuesHome[cat.id] || 0;
                          return (
                            <td
                              key={cat.id}
                              className="px-2.5 py-2.5 text-right num whitespace-nowrap"
                            >
                              {pct > 0.001 || val > 0.01 ? (
                                <>
                                  <div className="font-semibold text-foreground">
                                    {pct.toFixed(1)}%
                                  </div>
                                  <div className="text-[10px] text-muted-foreground">
                                    {formatCurrency(val, homeCurrency)}
                                  </div>
                                </>
                              ) : (
                                <span className="text-muted-foreground/35">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-muted/40 font-bold text-xs">
                      <td className="px-3 py-2.5 uppercase text-[11px]" colSpan={2}>
                        Total Holdings ({matrix.holdingTotals.length} securities)
                      </td>
                      <td className="px-3 py-2.5 text-right num">
                        {formatCurrency(summary.currentHoldingsTotalHome, homeCurrency)}
                      </td>
                      <td className="px-3 py-2.5 text-right num text-violet-600 dark:text-violet-400">
                        {formatCurrency(summary.modeledHoldingsTotalHome, homeCurrency)}
                      </td>
                      <td className="px-3 py-2.5 text-right num">
                        {summary.modeledTotalHome > 0
                          ? `${((summary.modeledHoldingsTotalHome / summary.modeledTotalHome) * 100).toFixed(1)}%`
                          : '0.0%'}
                      </td>
                      {visibleCategories.map((cat) => {
                        const val = matrix.holdingTotals.reduce(
                          (s, h) =>
                            s +
                            (summary.hasActiveTrades
                              ? h.modeledCategoryValuesHome[cat.id] || 0
                              : h.currentCategoryValuesHome[cat.id] || 0),
                          0,
                        );
                        const denom = summary.hasActiveTrades
                          ? summary.modeledHoldingsTotalHome
                          : summary.currentHoldingsTotalHome;
                        const pct = denom > 0 ? (val / denom) * 100 : 0;
                        return (
                          <td key={cat.id} className="px-2.5 py-2.5 text-right num whitespace-nowrap">
                            <div>{pct.toFixed(1)}%</div>
                            <div className="text-[10px] font-normal text-muted-foreground">
                              {formatCurrency(val, homeCurrency)}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </TabsContent>
          </Tabs>
        </Card>

        {/* ================================================================ */}
        {/* EDIT ASSET ALLOCATIONS DIALOG (Model-only OR Save to DB)         */}
        {/* ================================================================ */}
        <Dialog open={!!editorTarget} onOpenChange={(o) => !o && setEditorTarget(null)}>
          {editorTarget && (
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Pencil className="h-4 w-4 text-primary" />
                  Edit Asset Allocations — {editorTarget.symbol}
                </DialogTitle>
                <DialogDescription>
                  Assign percentage weights across any asset category for{' '}
                  <strong className="text-foreground">{editorTarget.name}</strong>. Categories with
                  &gt;0% automatically appear as columns in the allocation matrix.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 py-2 max-h-[340px] overflow-y-auto pr-1">
                {matrix.allCategories.map((cat) => (
                  <div key={cat.id} className="flex items-center justify-between gap-4">
                    <span className="text-xs font-semibold flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      {cat.name}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        value={editorWeights[cat.id] ?? '0'}
                        onChange={(e) => {
                          const v = Math.min(100, Math.max(0, parseFloat(e.target.value) || 0));
                          setEditorWeights((prev) => ({ ...prev, [cat.id]: String(v) }));
                        }}
                        className="w-20 h-8 text-right text-xs num font-semibold"
                        aria-label={`${cat.name} allocation percentage`}
                      />
                      <span className="text-xs text-muted-foreground font-bold">%</span>
                    </div>
                  </div>
                ))}
              </div>

              <div
                className={cn(
                  'p-2.5 rounded-lg border text-xs font-bold flex justify-between items-center gap-2',
                  Math.abs(editorSum - 100) <= 0.05
                    ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/40 text-emerald-700 dark:text-emerald-400'
                    : 'bg-rose-50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/40 text-rose-700 dark:text-rose-400',
                )}
              >
                <span>Sum Total:</span>
                <div className="flex items-center gap-2">
                  {Math.abs(editorSum - 100) > 0.05 && editorSum > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={normalizeEditorWeights}
                      className="h-6 text-[10px] px-2"
                    >
                      Normalize to 100%
                    </Button>
                  )}
                  <span className="num">{formatNumber(editorSum, 1)}%</span>
                </div>
              </div>

              <DialogFooter className="flex flex-col sm:flex-row sm:justify-between items-stretch sm:items-center gap-2 border-t pt-3 mt-1">
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditorTarget(null)}
                  >
                    Cancel
                  </Button>
                  {editorTarget.kind === 'holding' &&
                    editorTarget.securityId &&
                    securityWeightOverrides[editorTarget.securityId] && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => {
                          setSecurityWeightOverrides((prev) => {
                            const next = { ...prev };
                            delete next[editorTarget.securityId!];
                            return next;
                          });
                          setEditorTarget(null);
                          toast({ title: `Restored saved weights for ${editorTarget.symbol}` });
                        }}
                      >
                        Reset Override
                      </Button>
                    )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={applyEditorWeightsToModelOnly}
                  >
                    Apply to Model Only
                  </Button>
                  {editorTarget.securityId && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingDbAlloc}
                      onClick={saveEditorWeightsToDb}
                    >
                      {savingDbAlloc ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin mr-1" />
                      ) : null}
                      Save to DB
                    </Button>
                  )}
                </div>
              </DialogFooter>
            </DialogContent>
          )}
        </Dialog>
      </div>
    </TooltipProvider>
  );
}
