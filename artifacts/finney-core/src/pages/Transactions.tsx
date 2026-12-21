import {
  usePortfolios,
  useAccounts,
  useHoldings,
  useSecurities,
  usePrices,
  useTransactions,
  useContributions,
  useCategories,
  useLedgerTransactions,
  useLedgerSplits,
  useRules,
  useDistributionImports,
  useTransactionTypes,
  useAssetCategories,
  useAccountPermissions,
} from "../hooks/useFinanceData";
import { useFormDraft } from "../hooks/useFormDraft";
import { useQueryClient } from "@tanstack/react-query";
import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import QueryErrorState from "@/components/QueryErrorState";
import { db, type Transaction } from "@/lib/db";
import { formatCurrency } from "@/lib/csvUtils";
import { apiFetch } from "@/lib/api";
import {
  calculateRunningBalances,
  getChronologicalOrder,
  sortTransactionsChronologically,
  findDuplicateTransactions,
  isBankingAccountType,
  type TransactionDuplicateGroup,
} from "@workspace/finance-logic";

const EMPTY_ACCOUNTS: any[] = [];
const EMPTY_SECURITIES: any[] = [];
const EMPTY_TXS: any[] = [];
const EMPTY_TX_TYPES: any[] = [];
const EMPTY_ASSET_CATS: any[] = [];
import { Link, useLocation } from "wouter";
import { useAuth } from "../contexts/AuthContext";
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  Filter,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Copy,
  Undo2,
  Check,
  Clock,
  PieChart,
  Table,
  LayoutGrid,
  FileText,
  Upload,
  Rows3,
  ArrowRightLeft,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import {
  cn,
  isFutureDate,
  hasEditAccessForAccount as hasEditAccess,
} from "@/lib/utils";
import { SearchableSelect } from "@/components/SearchableSelect";
import { MultiSelect } from "@/components/MultiSelect";
import { TransactionFilters } from "@/components/transactions/TransactionFilters";
import { TransactionBulkDialogs } from "@/components/transactions/TransactionBulkDialogs";
import {
  TransactionDialog,
  type TxForm,
} from "@/components/transactions/TransactionDialog";
import { UndoBanner } from "@/components/UndoBanner";
import { usePrivacy } from "@/contexts/PrivacyContext";
import { useDensity } from "@/contexts/DensityContext";
import { useMobileNavPreferences } from "@/hooks/useMobileNavPreferences";
import { TableSkeleton } from "@/components/skeletons/FintechSkeletons";
import {
  TransactionInspectorDrawer,
  type InspectableTransaction,
} from "@/components/TransactionInspectorDrawer";
import { FloatingSelectionBar } from "@/components/FloatingSelectionBar";

const TYPE_COLORS: Record<string, string> = {
  Buy: "bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/40",
  Sell: "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/40",
  Dividend:
    "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/40",
  Interest:
    "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/40",
  currency_conversion:
    "bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800/40",
  "Currency Conversion":
    "bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800/40",
  Contribution:
    "bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800/40",
  Withdrawal:
    "bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800/40",
  Distribution:
    "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/40",
  "Return of Capital":
    "bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700",
  "Capital Gain Distribution":
    "bg-yellow-100 text-yellow-700 dark:bg-yellow-950/60 dark:text-yellow-300 dark:border-yellow-800/40",
  Fee: "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800/40",
  "Reinvested Dividend":
    "bg-teal-100 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800/40",
  "Transfer In":
    "bg-cyan-100 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800/40",
  "Transfer Out":
    "bg-pink-100 text-pink-700 dark:bg-pink-950/60 dark:text-pink-300 dark:border-pink-800/40",
  Cash: "bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-300 dark:border-green-800/40",
  "Stock Lending":
    "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/40",
};

const PAGE_SIZE = 50;

const blankForm = (): TxForm => ({
  accountId: "",
  securityId: "",
  date: new Date().toISOString().split("T")[0],
  type: "Buy",
  shares: undefined,
  price: undefined,
  amount: 0,
  commission: undefined,
  currency: "CAD",
  targetCurrency: "USD",
  targetAmount: 0,
  notes: "",
  distributionClassification: undefined,
  taxYear: undefined,
  approved: true,
  importBatch: undefined,
  transferAccountId: "",
  transferTransactionId: "",
});

export default function Transactions() {
  const { toast } = useToast();
  const { isMasked } = usePrivacy();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string[]>([]);
  const [accountFilter, setAccountFilter] = useState<string[]>([]);
  const [ownershipFilter, setOwnershipFilter] = useState<string>("all");
  const [securityFilter, setSecurityFilter] = useState<string[]>([]);
  const [yearFilter, setYearFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "imported" | "cleared"
  >("all");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm, clearDraft] = useFormDraft<TxForm>(
    "finney_tx_draft",
    blankForm(),
  );
  const [addAnother, setAddAnother] = useState(false);

  // Mobile UI collapsible/toggle states
  const [showMobileStats, setShowMobileStats] = useState(
    () => localStorage.getItem("finney_show_mobile_stats") !== "false",
  );
  const [showMobileFilters, setShowMobileFilters] = useState(
    () => localStorage.getItem("finney_show_mobile_filters") !== "false",
  );
  const [mobileViewMode, setMobileViewMode] = useState<"cards" | "table">(
    () =>
      (localStorage.getItem("finney_mobile_view_mode") as "cards" | "table") ||
      "cards",
  );

  // Grid density and inspector
  const { density, toggleDensity } = useDensity();
  const { hideLabels } = useMobileNavPreferences();
  const [inspectingTx, setInspectingTx] =
    useState<InspectableTransaction | null>(null);

  useEffect(() => {
    localStorage.setItem("finney_mobile_view_mode", mobileViewMode);
  }, [mobileViewMode]);

  const [lastMutation, setLastMutation] = useState<{
    type: "add" | "edit" | "delete";
    tx: any;
    oldTx?: any;
    linkedTx?: any;
    oldLinkedTx?: any;
  } | null>(null);

  // Advanced filters
  const [minAmount, setMinAmount] = useState("");
  const [maxAmount, setMaxAmount] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  // Sorting — default: date desc (newest first)
  const [sortCol, setSortCol] = useState<string>("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);

  // Deduplication state
  const [dedupOpen, setDedupOpen] = useState(false);
  const [dedupGroups, setDedupGroups] = useState<
    TransactionDuplicateGroup<Transaction>[]
  >([]);
  const [selectedDupIds, setSelectedDupIds] = useState<Set<string>>(new Set());
  const [dedupScope, setDedupScope] = useState<
    "within_account" | "cross_account"
  >("within_account");
  const [dedupDaysTolerance, setDedupDaysTolerance] = useState<number>(3);
  const [dedupMinConfidence, setDedupMinConfidence] = useState<"all" | "high">(
    "all",
  );

  const [bulkForm, setBulkForm] = useState<{
    accountId?: string;
    type?: string;
    date?: string;
    securityId?: string;
    currency?: string;
  }>({});

  const accountsQuery = useAccounts();
  const securitiesQuery = useSecurities();
  const allTxQuery = useTransactions("all");
  const txTypesQuery = useTransactionTypes();
  const assetCategoriesQuery = useAssetCategories();
  const accountPermissionsQuery = useAccountPermissions();

  const { user } = useAuth();
  const accountPermissions = accountPermissionsQuery.data || [];

  const hasEditAccessForAccount = (accountId: string) => {
    return hasEditAccess(accountId, user, accountPermissions);
  };

  const accounts = accountsQuery.data ?? EMPTY_ACCOUNTS;
  const investmentAccounts = useMemo(
    () => accounts.filter((a) => !isBankingAccountType(a.type as string)),
    [accounts],
  );
  const securities = securitiesQuery.data ?? EMPTY_SECURITIES;
  const allTx = allTxQuery.data ?? EMPTY_TXS;
  const txTypes = txTypesQuery.data ?? EMPTY_TX_TYPES;
  const assetCategories = assetCategoriesQuery.data ?? EMPTY_ASSET_CATS;
  const typeMap = useMemo(() => new Map(txTypes.map((t) => [t.name.toLowerCase(), t])), [txTypes]);
  const dynamicTxTypes = useMemo(() => txTypes.map((t) => t.name).sort(), [txTypes]);

  const investmentAccountOptions = useMemo(() => {
    return investmentAccounts
      .filter((a) => hasEditAccessForAccount(a.id))
      .map((a) => ({ value: a.id, label: a.name }));
  }, [investmentAccounts, accountPermissions, user]);

  const bulkInvestmentAccountOptions = useMemo(() => {
    return [
      { value: "unchanged", label: "— No Change —" },
      ...investmentAccountOptions,
    ];
  }, [investmentAccountOptions]);

  const dialogInvestmentAccountOptions = useMemo(() => {
    return investmentAccounts
      .filter((a) => hasEditAccessForAccount(a.id))
      .map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }));
  }, [investmentAccounts, accountPermissions, user]);

  const uniqueOwnerships = useMemo(() => {
    const set = new Set<string>();
    for (const a of investmentAccounts || []) {
      if (a.ownership) set.add(a.ownership);
    }
    return Array.from(set).sort();
  }, [investmentAccounts]);

  const isLoading =
    accountsQuery.isLoading ||
    securitiesQuery.isLoading ||
    allTxQuery.isLoading ||
    txTypesQuery.isLoading ||
    assetCategoriesQuery.isLoading;

  const secMap = useMemo(
    () => new Map((securities || []).map((s) => [s.id, s])),
    [securities],
  );
  const acctMap = useMemo(
    () => new Map((accounts || []).map((a) => [a.id, a])),
    [accounts],
  );

  const txTypeOptions = useMemo(() => {
    return dynamicTxTypes.map((t) => ({ value: t, label: t }));
  }, [dynamicTxTypes]);

  const securityOptions = useMemo(() => {
    return securities.map((s) => ({
      value: s.id,
      label: `${s.symbol} — ${s.name}`,
    }));
  }, [securities]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const accId = params.get("account");
    if (accId) setAccountFilter([accId]);
    const secId = params.get("security");
    if (secId) setSecurityFilter([secId]);
  }, []);

  const isFilteredBySingleAccount = accountFilter.length === 1;
  const selectedAccount = useMemo(
    () =>
      isFilteredBySingleAccount
        ? accounts.find((a) => a.id === accountFilter[0])
        : null,
    [accounts, accountFilter, isFilteredBySingleAccount],
  );

  const isFilteredBySingleSecurity = securityFilter.length === 1;
  const selectedSecurity = useMemo(
    () => (isFilteredBySingleSecurity ? secMap.get(securityFilter[0]) : null),
    [secMap, securityFilter, isFilteredBySingleSecurity],
  );

  const { securitySharesMap, latestSharesHeld } = useMemo(() => {
    const map = new Map<string, number>();
    let lastShares = 0;
    if (isFilteredBySingleSecurity && securityFilter[0] && allTx.length) {
      const secId = securityFilter[0];
      const txsForSec = allTx.filter(
        (t) =>
          t.securityId === secId &&
          (accountFilter.length === 0 || accountFilter.includes(t.accountId)),
      );
      const chronologicalTxs = sortTransactionsChronologically(
        txsForSec as any,
        typeMap as any,
      );

      let runningShares = 0;
      for (const t of chronologicalTxs) {
        const typeLower = (t.type || "").toLowerCase();
        const shares = Math.abs(t.shares || 0);

        const typeDef = typeMap.get(typeLower);
        let sharesImpact = typeDef?.sharesImpact;
        if (!sharesImpact) {
          if (
            ["buy", "reinvested dividend", "transfer in"].includes(typeLower)
          ) {
            sharesImpact = "increase";
          } else if (["sell", "transfer out"].includes(typeLower)) {
            sharesImpact = "decrease";
          } else {
            sharesImpact = "none";
          }
        }

        if (sharesImpact === "increase") {
          runningShares += shares;
        } else if (sharesImpact === "decrease") {
          runningShares -= shares;
        }

        if (runningShares < 1e-9) {
          runningShares = 0;
        }

        map.set(t.id, Number(runningShares.toFixed(4)));
        lastShares = runningShares;
      }
    }
    return { securitySharesMap: map, latestSharesHeld: lastShares };
  }, [
    allTx,
    securityFilter,
    accountFilter,
    isFilteredBySingleSecurity,
    typeMap,
  ]);

  const { txBalances, latestAccountBalances } = useMemo(() => {
    const map = new Map<string, Record<string, number>>();
    let currentBalances: Record<string, number> = {};
    if (isFilteredBySingleAccount && selectedAccount && allTx.length) {
      const txsForAccount = allTx.filter(
        (t) => t.accountId === accountFilter[0],
      );
      const chronologicalTxs = sortTransactionsChronologically(
        txsForAccount as any,
        typeMap as any,
      );

      for (const t of chronologicalTxs) {
        currentBalances = calculateRunningBalances(
          [t as any],
          typeMap as any,
          currentBalances,
        );
        map.set(t.id, { ...currentBalances });
      }
    }
    return { txBalances: map, latestAccountBalances: currentBalances };
  }, [
    allTx,
    accountFilter,
    isFilteredBySingleAccount,
    selectedAccount,
    typeMap,
  ]);

  const accountHeaderBalances = useMemo(() => {
    if (!selectedAccount) return [];
    const source =
      Object.keys(latestAccountBalances).length > 0
        ? latestAccountBalances
        : selectedAccount.balances || {};
    const orderedKeys: string[] = [];
    if (selectedAccount.currency && selectedAccount.currency in source) {
      orderedKeys.push(selectedAccount.currency);
    } else if (selectedAccount.isMultiCurrency && selectedAccount.currency) {
      orderedKeys.push(selectedAccount.currency);
    }
    if (
      selectedAccount.secondaryCurrency &&
      (selectedAccount.secondaryCurrency in source ||
        selectedAccount.isMultiCurrency) &&
      !orderedKeys.includes(selectedAccount.secondaryCurrency)
    ) {
      orderedKeys.push(selectedAccount.secondaryCurrency);
    }
    for (const k of Object.keys(source)) {
      if (!orderedKeys.includes(k)) {
        orderedKeys.push(k);
      }
    }
    return orderedKeys.map((ccy) => [ccy, source[ccy] ?? 0] as const);
  }, [selectedAccount, latestAccountBalances]);

  const filtered = useMemo(() => {
    return (allTx || [])
      .filter((t) => {
        if (accountFilter.length > 0 && !accountFilter.includes(t.accountId))
          return false;
        if (ownershipFilter !== "all") {
          const acct = acctMap.get(t.accountId);
          if (!acct || acct.ownership !== ownershipFilter) return false;
        }
        if (statusFilter !== "all") {
          const tStatus = t.status || "cleared";
          if (tStatus !== statusFilter) return false;
        }
        if (securityFilter.length > 0) {
          if (!t.securityId || !securityFilter.includes(t.securityId))
            return false;
        }
        if (typeFilter.length > 0) {
          const dbType = (t.type || "").toLowerCase();
          const matches = typeFilter.some((tf) => {
            const filter = tf.toLowerCase();
            return dbType === filter || dbType.replace("_", " ") === filter;
          });
          if (!matches) return false;
        }
        if (yearFilter !== "all" && !t.date.startsWith(yearFilter))
          return false;
        if (minAmount && Math.abs(t.amount) < Number(minAmount)) return false;
        if (maxAmount && Math.abs(t.amount) > Number(maxAmount)) return false;
        if (startDate && t.date < startDate) return false;
        if (endDate && t.date > endDate) return false;
        if (search) {
          const sec = t.securityId ? secMap.get(t.securityId) : null;
          const q = search.toLowerCase();
          const symMatch = sec?.symbol
            ? sec.symbol.toLowerCase().includes(q)
            : false;
          const nameMatch = sec?.name
            ? sec.name.toLowerCase().includes(q)
            : false;
          const descMatch = (t as any).description
            ? (t as any).description.toLowerCase().includes(q)
            : false;
          if (!symMatch && !nameMatch && !descMatch) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let valA: any = a.date;
        let valB: any = b.date;
        if (sortCol === "account") {
          valA = acctMap.get(a.accountId)?.name || "";
          valB = acctMap.get(b.accountId)?.name || "";
        } else if (sortCol === "security") {
          const sA = a.securityId ? secMap.get(a.securityId) : null;
          const sB = b.securityId ? secMap.get(b.securityId) : null;
          valA = (sA as any)?.symbol || sA?.symbol || "";
          valB = (sB as any)?.symbol || sB?.symbol || "";
        } else if (sortCol === "name") {
          const sA = a.securityId ? secMap.get(a.securityId) : null;
          const sB = b.securityId ? secMap.get(b.securityId) : null;
          valA = sA?.name || "";
          valB = sB?.name || "";
        } else if (sortCol === "type") {
          valA = a.type;
          valB = b.type;
        } else if (sortCol === "shares") {
          valA = a.shares || 0;
          valB = b.shares || 0;
        } else if (sortCol === "price") {
          valA = (a as any).pricePerShare ?? a.price ?? 0;
          valB = (b as any).pricePerShare ?? b.price ?? 0;
        } else if (sortCol === "amount") {
          valA = a.amount;
          valB = b.amount;
        }

        if (valA < valB) return sortDir === "asc" ? -1 : 1;
        if (valA > valB) return sortDir === "asc" ? 1 : -1;

        if (sortCol === "date") {
          const cmpType =
            getChronologicalOrder(a as any, typeMap as any) -
            getChronologicalOrder(b as any, typeMap as any);
          const tieBreaker = cmpType !== 0 ? cmpType : a.id.localeCompare(b.id);
          return sortDir === "asc" ? tieBreaker : -tieBreaker;
        }
        return 0;
      });
  }, [
    allTx,
    accountFilter,
    ownershipFilter,
    securityFilter,
    typeFilter,
    yearFilter,
    minAmount,
    maxAmount,
    startDate,
    endDate,
    search,
    sortCol,
    sortDir,
    secMap,
    acctMap,
    typeMap,
  ]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paged = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const subtotalData = useMemo(() => {
    const eligibleTypes = new Set([
      "cash",
      "deposit",
      "desposit",
      "transfer in",
      "transfer out",
      "dividend",
      "reinvested dividend",
      "tax",
      "fee",
      "contribution",
      "distribution",
      "stock lending",
      "withdrawal",
    ]);
    const hasEligible = typeFilter.some((tf) =>
      eligibleTypes.has(tf.toLowerCase()),
    );
    if (!hasEligible) return null;

    const totals: Record<string, { gross: number; net: number }> = {};
    filtered.forEach((t) => {
      const ccy = t.currency || "CAD";
      if (!totals[ccy]) {
        totals[ccy] = { gross: 0, net: 0 };
      }

      const c = Math.abs(t.commission || 0);
      const typeLower = t.type.toLowerCase();
      const hasSharesAndPrice =
        t.shares && ((t as any).pricePerShare != null || t.price != null);
      const amt =
        hasSharesAndPrice && (typeLower === "buy" || typeLower === "sell")
          ? Math.abs(
              t.shares! *
                ((t as any).pricePerShare != null
                  ? (t as any).pricePerShare
                  : t.price!)!,
            )
          : Math.abs(t.amount || 0);

      let net = amt;
      const tDef = typeMap.get(typeLower);
      if (tDef) {
        if (tDef.cashImpact === "decrease") net = amt + c;
        else if (tDef.cashImpact === "increase") net = amt - c;
        else net = c;
      }
      if (tDef?.cashImpact === "decrease" || tDef?.cashImpact === "none") {
        net = -net;
      }

      totals[ccy].gross += amt;
      totals[ccy].net += net;
    });

    return totals;
  }, [filtered, typeFilter, typeMap]);

  const selectedTxSum = useMemo(() => {
    if (selectedIds.size === 0) return 0;
    let sum = 0;
    for (const t of filtered) {
      if (selectedIds.has(t.id)) {
        sum += t.amount;
      }
    }
    return sum;
  }, [selectedIds, filtered]);

  const handleInspect = (t: Transaction) => {
    const acc = acctMap.get(t.accountId);
    const sec = t.securityId ? secMap.get(t.securityId) : undefined;
    setInspectingTx({
      id: t.id,
      kind: "investment",
      date: t.date,
      amount: t.amount,
      currency: t.currency || acc?.currency || "CAD",
      accountId: t.accountId,
      accountName: acc?.name,
      payee: sec ? sec.name : t.type,
      securitySymbol: sec?.symbol,
      securityName: sec?.name,
      shares: t.shares,
      price: (t as any).pricePerShare ?? t.price,
      commission: t.commission,
      type: t.type,
      targetCurrency: t.targetCurrency,
      targetAmount: t.targetAmount,
      status: t.approved ? "cleared" : "imported",
      memo: t.notes,
    });
  };

  const symbolClickTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleSymbolClick = (t: Transaction) => {
    if (symbolClickTimeoutRef.current) {
      clearTimeout(symbolClickTimeoutRef.current);
      symbolClickTimeoutRef.current = null;
    }
    symbolClickTimeoutRef.current = setTimeout(() => {
      handleInspect(t);
      symbolClickTimeoutRef.current = null;
    }, 280);
  };

  const handleSymbolOrNameDoubleClick = (e: React.MouseEvent, t: Transaction) => {
    e.stopPropagation();
    e.preventDefault();
    if (symbolClickTimeoutRef.current) {
      clearTimeout(symbolClickTimeoutRef.current);
      symbolClickTimeoutRef.current = null;
    }
    setInspectingTx(null);
    if (hasEditAccessForAccount(t.accountId)) {
      openEdit(t);
    }
  };

  function toggleSort(col: string) {
    if (sortCol === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortCol(col);
      setSortDir("asc");
    }
  }

  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setLastSelectedId(id);
  }

  const handleCheckboxClick = useCallback(
    (e: React.MouseEvent, currentId: string) => {
      if (e.shiftKey && lastSelectedId) {
        const visibleTx = paged;
        const lastIdx = visibleTx.findIndex((t) => t.id === lastSelectedId);
        const currentIdx = visibleTx.findIndex((t) => t.id === currentId);

        if (lastIdx !== -1 && currentIdx !== -1) {
          const start = Math.min(lastIdx, currentIdx);
          const end = Math.max(lastIdx, currentIdx);
          const targetState = !selectedIds.has(currentId);

          setSelectedIds((prev) => {
            const next = new Set(prev);
            for (let i = start; i <= end; i++) {
              const tx = visibleTx[i];
              if (hasEditAccessForAccount(tx.accountId)) {
                if (targetState) {
                  next.add(tx.id);
                } else {
                  next.delete(tx.id);
                }
              }
            }
            return next;
          });
          setLastSelectedId(currentId);
          return;
        }
      }

      toggleSelect(currentId);
    },
    [paged, selectedIds, lastSelectedId, accountPermissions, user],
  );

  function toggleSelectAll() {
    const editablePaged = paged.filter((t) =>
      hasEditAccessForAccount(t.accountId),
    );
    if (selectedIds.size === editablePaged.length && editablePaged.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(editablePaged.map((t) => t.id)));
    }
  }

  async function executeBulkDelete() {
    setBulkDeleteConfirmOpen(false);
    const ids = Array.from(selectedIds);
    try {
      await apiFetch("/finance/transactions/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      await queryClient.invalidateQueries({ queryKey: ["holdings"] });
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
      setSelectedIds(new Set());
      toast({ title: "Transactions deleted" });
    } catch (err: any) {
      toast({
        title: "Failed to delete transactions",
        description: err.message,
        variant: "destructive",
      });
    }
  }

  async function bulkSave() {
    const updates: Partial<Transaction> = {};
    if (bulkForm.accountId && bulkForm.accountId !== "unchanged")
      updates.accountId = bulkForm.accountId;
    if (bulkForm.type && bulkForm.type !== "unchanged")
      updates.type = bulkForm.type as any;
    if (bulkForm.date) updates.date = bulkForm.date;
    if (bulkForm.currency && bulkForm.currency !== "unchanged")
      updates.currency = bulkForm.currency as any;

    if (bulkForm.securityId && bulkForm.securityId !== "unchanged") {
      updates.securityId =
        bulkForm.securityId === "none" ? undefined : bulkForm.securityId;
    }

    if (Object.keys(updates).length === 0) {
      setBulkEditOpen(false);
      return;
    }

    const ids = Array.from(selectedIds);
    try {
      await apiFetch("/finance/transactions/bulk-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, updates }),
      });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      await queryClient.invalidateQueries({ queryKey: ["holdings"] });
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });

      setBulkEditOpen(false);
      setSelectedIds(new Set());
      setBulkForm({});
      toast({ title: "Transactions updated" });
    } catch (err: any) {
      toast({
        title: "Failed to update transactions",
        description: err.message,
        variant: "destructive",
      });
    }
  }

  const runFindDuplicates = useCallback(
    (
      scope = dedupScope,
      days = dedupDaysTolerance,
      conf = dedupMinConfidence,
    ) => {
      const targetTxs =
        scope === "within_account" &&
        isFilteredBySingleAccount &&
        selectedAccount
          ? allTx.filter((t) => t.accountId === selectedAccount.id)
          : allTx;

      const threshold = conf === "high" ? 0.85 : 0.7;
      const secMap = new Map((securities || []).map((s) => [s.id, s]));

      const candidates = targetTxs.map((t) => {
        const sec = t.securityId ? secMap.get(t.securityId) : undefined;
        const payeeOrDesc = sec
          ? `${sec.symbol} ${sec.name}`
          : t.type || "Transaction";
        return {
          ...t,
          payee: payeeOrDesc,
        };
      });

      const groups = findDuplicateTransactions(candidates, {
        crossAccount: scope === "cross_account",
        dateToleranceDays: days,
        amountTolerance: 0.05,
        similarityThreshold: threshold,
      });

      return groups;
    },
    [
      allTx,
      isFilteredBySingleAccount,
      selectedAccount,
      securities,
      dedupScope,
      dedupDaysTolerance,
      dedupMinConfidence,
    ],
  );

  const handleOpenDeduplicate = () => {
    const groups = runFindDuplicates(
      "within_account",
      dedupDaysTolerance,
      dedupMinConfidence,
    );
    setDedupScope("within_account");
    setDedupGroups(groups);
    const toDelete = new Set<string>();
    groups.forEach((group) => {
      group.recommendedDeleteIds.forEach((id) => toDelete.add(id));
    });
    setSelectedDupIds(toDelete);
    if (groups.length === 0) {
      toast({
        title: "No duplicates found",
        description:
          "All investment transactions appear to be unique within accounts.",
      });
    } else {
      setDedupOpen(true);
    }
  };

  const handleRecalculateDuplicates = (
    newScope: "within_account" | "cross_account",
    newDays: number,
    newConf: "all" | "high",
  ) => {
    setDedupScope(newScope);
    setDedupDaysTolerance(newDays);
    setDedupMinConfidence(newConf);
    const groups = runFindDuplicates(newScope, newDays, newConf);
    setDedupGroups(groups);
    const toDelete = new Set<string>();
    groups.forEach((group) => {
      group.recommendedDeleteIds.forEach((id) => toDelete.add(id));
    });
    setSelectedDupIds(toDelete);
  };

  const handleResolveDuplicates = async () => {
    const ids = Array.from(selectedDupIds);
    if (ids.length === 0) return;
    try {
      await apiFetch("/finance/transactions/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      toast({
        title: `Successfully deleted ${ids.length} duplicate transaction(s)`,
      });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      await queryClient.invalidateQueries({ queryKey: ["holdings"] });
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
      setDedupOpen(false);
      setSelectedDupIds(new Set());
    } catch (err: any) {
      toast({
        title: "Failed to delete duplicates",
        description: err.message,
        variant: "destructive",
      });
    }
  };

  const years = Array.from(
    new Set((allTx || []).map((t) => t.date.substring(0, 4))),
  )
    .sort()
    .reverse();

  function openNew() {
    const defaultAccountId =
      accountFilter.length === 1
        ? accountFilter[0]
        : (investmentAccounts || [])[0]?.id || "";
    const recentTx = allTx.find((x) => x.accountId === defaultAccountId);
    const defaultCurrency = recentTx ? recentTx.currency : "CAD";

    setForm({
      ...blankForm(),
      accountId: defaultAccountId,
      currency: defaultCurrency as any,
    });
    setDialogOpen(true);
  }

  const [location, setLocation] = useLocation();
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("action") === "new" || params.get("add") === "true") {
      openNew();
      setLocation("/transactions", { replace: true });
    }
  }, [location, setLocation]);

  function openEdit(t: Transaction) {
    setInspectingTx(null);
    setForm({
      ...t,
      notes: (t as any).description ?? t.notes,
      price: (t as any).pricePerShare ?? t.price,
    } as unknown as TxForm);
    setDialogOpen(true);
  }

  function duplicateTx(t: Transaction) {
    setForm({
      ...t,
      id: undefined,
      notes: (t as any).description ?? t.notes,
      price: (t as any).pricePerShare ?? t.price,
      transferTransactionId: undefined, // Clear link to make it independent duplicate unless user links it
    } as unknown as TxForm);
    setDialogOpen(true);
    toast({ title: "Pre-filled for duplication" });
  }

  const handleApproveInvestmentTxs = async (ids: string[]) => {
    try {
      await Promise.all(
        ids.map((id) => db.transactions.update(id, { status: "cleared" })),
      );
      toast({ title: `Successfully approved ${ids.length} transaction(s)` });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      setSelectedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    } catch (err: any) {
      console.error("Approve failed:", err);
      toast({
        title: "Failed to approve transactions",
        description: err.message,
        variant: "destructive",
      });
    }
  };

  async function handleUndo() {
    if (!lastMutation) return;
    const { type, tx, oldTx, linkedTx, oldLinkedTx } = lastMutation;
    try {
      if (type === "add") {
        await db.transactions.delete(tx.id);
        if (linkedTx) {
          await db.transactions.delete(linkedTx.id);
        }
        toast({ title: "Undo successful: Transaction(s) removed" });
      } else if (type === "edit" && oldTx) {
        await db.transactions.update(oldTx.id, oldTx);
        if (oldLinkedTx) {
          await db.transactions.update(oldLinkedTx.id, oldLinkedTx);
        } else if (linkedTx) {
          // If a linked tx was created during edit but didn't exist before
          await db.transactions.delete(linkedTx.id);
        }
        toast({ title: "Undo successful: Reverted transaction changes" });
      } else if (type === "delete") {
        await db.transactions.add(tx);
        if (linkedTx) {
          await db.transactions.add(linkedTx);
        }
        toast({ title: "Undo successful: Restored deleted transaction(s)" });
      }

      // Recalculate holdings for affected accounts
      const affectedAccs = new Set<string>();
      if (tx.accountId) affectedAccs.add(tx.accountId);
      if (oldTx?.accountId) affectedAccs.add(oldTx.accountId);
      if (linkedTx?.accountId) affectedAccs.add(linkedTx.accountId);
      if (oldLinkedTx?.accountId) affectedAccs.add(oldLinkedTx.accountId);

      for (const a of Array.from(affectedAccs)) {
        await apiFetch(`/finance/accounts/${a}/recalculate-holdings`, {
          method: "POST",
        });
      }

      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      await queryClient.invalidateQueries({ queryKey: ["holdings"] });
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
      setLastMutation(null);
    } catch (err: any) {
      toast({
        title: "Undo failed",
        description: err.message,
        variant: "destructive",
      });
    }
  }

  async function saveTx() {
    if (!form.accountId || !form.date || form.amount === undefined || isSaving)
      return;
    setIsSaving(true);
    try {
      const data: any = {
        accountId: form.accountId,
        securityId: form.securityId || null,
        date: form.date,
        type: form.type,
        shares: form.shares ? Number(form.shares) : null,
        pricePerShare: form.price ? Number(form.price) : null,
        amount: Number(form.amount),
        commission: form.commission ? Number(form.commission) : null,
        currency: form.currency,
        targetCurrency:
          form.type === "currency_conversion" ||
          form.type === "Currency Conversion"
            ? form.targetCurrency
            : null,
        targetAmount:
          form.type === "currency_conversion" ||
          form.type === "Currency Conversion"
            ? Number(form.targetAmount)
            : null,
        distributionClassification: form.distributionClassification || null,
        taxYear: form.taxYear ? Number(form.taxYear) : null,
        approved: form.approved,
        importBatch: form.importBatch || null,
      };

      const isTransfer =
        form.type === "Transfer In" || form.type === "Transfer Out";
      const originalTx = form.id
        ? allTx.find((x) => x.id === form.id)
        : undefined;
      let originalLinkedTx: any = null;
      let matchedLinkedTx: any = null;

      if (isTransfer && form.transferAccountId) {
        const linkId = form.transferTransactionId || crypto.randomUUID();
        const firstId = form.id || crypto.randomUUID();

        let secondId: string = crypto.randomUUID();
        if (form.id && originalTx?.transferTransactionId) {
          const existingSecond = allTx.find(
            (x) =>
              x.transferTransactionId === originalTx.transferTransactionId &&
              x.id !== form.id,
          );
          if (existingSecond) {
            secondId = existingSecond.id;
            originalLinkedTx = existingSecond;
          }
        }

        const transferAmount = Math.abs(Number(form.amount) || 0);
        const transferCommission = form.commission ? Math.abs(Number(form.commission)) : null;
        const firstIsOutgoing = form.type === "Transfer Out";

        const firstTx = {
          id: firstId,
          ...data,
          amount: transferAmount,
          commission: firstIsOutgoing ? transferCommission : null,
          transferAccountId: form.transferAccountId,
          transferTransactionId: linkId,
          createdAt: originalTx?.createdAt || new Date().toISOString(),
        };

        const secondTx = {
          id: secondId,
          accountId: form.transferAccountId,
          securityId: form.securityId || null,
          date: form.date,
          type: form.type === "Transfer In" ? "Transfer Out" : "Transfer In",
          shares: form.shares ? Math.abs(Number(form.shares)) : null,
          pricePerShare: form.price ? Math.abs(Number(form.price)) : null,
          amount: transferAmount,
          commission: firstIsOutgoing ? null : transferCommission,
          currency: form.currency,
          targetCurrency: null,
          targetAmount: null,
          distributionClassification: form.distributionClassification || null,
          taxYear: form.taxYear ? Number(form.taxYear) : null,
          approved: form.approved,
          importBatch: form.importBatch || null,
          transferAccountId: form.accountId,
          transferTransactionId: linkId,
          createdAt: originalLinkedTx?.createdAt || new Date().toISOString(),
        };

        matchedLinkedTx = secondTx;

        if (form.id) {
          await db.transactions.update(firstId, firstTx);
          if (originalLinkedTx) {
            await db.transactions.update(secondId, secondTx);
          } else {
            await db.transactions.add(secondTx);
          }
          setLastMutation({
            type: "edit",
            tx: firstTx,
            oldTx: originalTx,
            linkedTx: secondTx,
            oldLinkedTx: originalLinkedTx,
          });
          toast({ title: "Transfer updated" });
        } else {
          await db.transactions.add(firstTx);
          await db.transactions.add(secondTx);
          setLastMutation({
            type: "add",
            tx: firstTx,
            linkedTx: secondTx,
          });
          toast({ title: "Transfer added" });
        }

        await apiFetch(
          `/finance/accounts/${form.accountId}/recalculate-holdings`,
          { method: "POST" },
        );
        await apiFetch(
          `/finance/accounts/${form.transferAccountId}/recalculate-holdings`,
          { method: "POST" },
        );
      } else {
        // Normal transaction
        const finalData = {
          ...data,
          transferAccountId: null,
          transferTransactionId: null,
        };

        if (form.id) {
          await db.transactions.update(form.id, finalData);
          setLastMutation({
            type: "edit",
            tx: { id: form.id, ...finalData },
            oldTx: originalTx,
          });
          toast({ title: "Transaction updated" });
        } else {
          const newId = crypto.randomUUID();
          const newTx = {
            id: newId,
            ...finalData,
            createdAt: new Date().toISOString(),
          };
          await db.transactions.add(newTx);
          setLastMutation({
            type: "add",
            tx: newTx,
          });
          toast({ title: "Transaction added" });
        }

        await apiFetch(
          `/finance/accounts/${form.accountId}/recalculate-holdings`,
          { method: "POST" },
        );
      }

      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      await queryClient.invalidateQueries({ queryKey: ["holdings"] });
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });

      if (addAnother) {
        setForm((f) => ({
          ...blankForm(),
          accountId: f.accountId,
          date: f.date,
          currency: f.currency,
          type: f.type,
          targetCurrency: f.targetCurrency,
        }));
        toast({ title: "Saved. Ready for next transaction." });
      } else {
        clearDraft();
        setDialogOpen(false);
      }
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteTx(id: string) {
    const t = allTx.find((x) => x.id === id);
    if (!t) return;

    await db.transactions.delete(id);
    let deletedMatched = false;
    let matched: any = null;

    if (t.transferTransactionId) {
      matched = allTx.find(
        (x) =>
          x.transferTransactionId === t.transferTransactionId && x.id !== id,
      );
      if (matched) {
        await db.transactions.delete(matched.id);
        deletedMatched = true;
        if (matched.accountId) {
          await apiFetch(
            `/finance/accounts/${matched.accountId}/recalculate-holdings`,
            { method: "POST" },
          );
        }
      }
    }

    if (t.accountId) {
      await apiFetch(`/finance/accounts/${t.accountId}/recalculate-holdings`, {
        method: "POST",
      });
    }

    setLastMutation({
      type: "delete",
      tx: t,
      linkedTx: matched || undefined,
    });

    await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    await queryClient.invalidateQueries({ queryKey: ["holdings"] });
    await queryClient.invalidateQueries({ queryKey: ["accounts"] });

    toast({
      title: deletedMatched
        ? "Transfer transactions deleted"
        : "Transaction deleted",
    });
  }

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <div className="h-7 w-48 bg-muted animate-pulse rounded" />
            <div className="h-4 w-36 bg-muted/60 animate-pulse rounded" />
          </div>
          <div className="h-9 w-32 bg-muted animate-pulse rounded-md" />
        </div>
        <TableSkeleton rows={10} columns={7} />
      </div>
    );
  }

  const isError =
    accountsQuery.isError ||
    securitiesQuery.isError ||
    allTxQuery.isError ||
    txTypesQuery.isError ||
    assetCategoriesQuery.isError;

  const handleRetry = () => {
    accountsQuery.refetch();
    securitiesQuery.refetch();
    allTxQuery.refetch();
    txTypesQuery.refetch();
    assetCategoriesQuery.refetch();
    accountPermissionsQuery.refetch();
  };

  if (isError) {
    return (
      <QueryErrorState
        title="Failed to Load Transactions Data"
        onRetry={handleRetry}
      />
    );
  }

  const isAnyFilterActive =
    accountFilter.length > 0 ||
    ownershipFilter !== "all" ||
    securityFilter.length > 0 ||
    typeFilter.length > 0 ||
    yearFilter !== "all" ||
    minAmount ||
    maxAmount ||
    startDate ||
    endDate ||
    search ||
    statusFilter !== "all";

  return (
    <div
      className={cn(
        "flex-1 min-h-full flex flex-col transition-all",
        hideLabels
          ? "p-2 sm:p-6 space-y-2 sm:space-y-4"
          : "p-3 sm:p-6 space-y-3 sm:space-y-4",
      )}
    >
      <div
        className={cn(
          "flex gap-2",
          hideLabels
            ? "flex-row items-center justify-between flex-wrap sm:flex-nowrap"
            : "flex-col sm:flex-row sm:items-center sm:justify-between",
        )}
      >
        <div className="flex flex-wrap items-center gap-2 sm:gap-4 min-w-0">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold truncate">
              Transactions
            </h1>
            <p
              className={cn(
                "text-muted-foreground text-sm",
                hideLabels ? "hidden sm:block" : "block",
              )}
            >
              {filtered.length} transactions
            </p>
          </div>
          {isFilteredBySingleAccount && selectedAccount && (
            <div
              className={cn(
                "flex items-center gap-2 sm:gap-3 bg-muted/50 px-2.5 py-1 sm:px-4 sm:py-2 rounded-lg border text-xs sm:text-sm animate-in fade-in duration-200",
                !showMobileStats && "hidden md:flex",
              )}
            >
              <span className="font-semibold text-foreground truncate">
                {selectedAccount.name}
              </span>
              <span className="text-muted-foreground/40">|</span>
              <span className="text-muted-foreground">Cash:</span>
              <div
                className={cn(
                  "flex gap-2 sm:gap-3",
                  isMasked && "filter blur-sm select-none pointer-events-none",
                )}
              >
                {accountHeaderBalances.map(([ccy, val]) => (
                  <span key={ccy} className="font-mono font-medium">
                    {formatCurrency(val, ccy as "CAD" | "USD")}
                  </span>
                ))}
                {accountHeaderBalances.length === 0 && (
                  <span className="font-mono font-medium">
                    {formatCurrency(0, selectedAccount.currency)}
                  </span>
                )}
              </div>
            </div>
          )}
          {isFilteredBySingleSecurity && selectedSecurity && (
            <div
              className={cn(
                "flex items-center gap-2 sm:gap-3 bg-muted/50 px-2.5 py-1 sm:px-4 sm:py-2 rounded-lg border text-xs sm:text-sm animate-in fade-in duration-200",
                !showMobileStats && "hidden md:flex",
              )}
            >
              <span className="font-semibold text-foreground">
                {selectedSecurity.symbol}
              </span>
              <span className="text-muted-foreground/40">|</span>
              <span className="text-muted-foreground">Shares:</span>
              <span className="font-mono font-medium">
                {latestSharesHeld.toLocaleString(undefined, {
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 4,
                })}
              </span>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1 sm:gap-2 shrink-0">
          {lastMutation && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleUndo}
              className={cn(
                "h-8 text-xs border-amber-500 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/20 flex items-center justify-center gap-1",
                hideLabels ? "w-8 p-0" : "px-2 sm:px-2.5",
              )}
              title={`Undo Last (${lastMutation.type})`}
              aria-label="Undo Last Action"
            >
              <Undo2 className="h-3.5 w-3.5" />
              {!hideLabels && (
                <>
                  <span className="hidden sm:inline">
                    Undo Last ({lastMutation.type})
                  </span>
                  <span className="sm:hidden">Undo</span>
                </>
              )}
            </Button>
          )}
          {(!isFilteredBySingleAccount ||
            (selectedAccount &&
              hasEditAccessForAccount(selectedAccount.id))) && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleOpenDeduplicate}
              className={cn(
                "h-8 text-xs flex items-center justify-center gap-1.5 border-amber-300 dark:border-amber-700/60 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30",
                hideLabels ? "w-8 p-0" : "px-2 sm:px-2.5",
              )}
              title="De-duplicate Transactions"
              aria-label="De-duplicate Transactions"
            >
              <ArrowRightLeft className="h-3.5 w-3.5 text-amber-500" />
              {!hideLabels && (
                <>
                  <span className="hidden sm:inline">De-duplicate</span>
                  <span className="sm:hidden">Dedup</span>
                </>
              )}
            </Button>
          )}
          {(!isFilteredBySingleAccount ||
            (selectedAccount &&
              hasEditAccessForAccount(selectedAccount.id))) && (
            <Button
              size="sm"
              variant="outline"
              asChild
              className={cn(
                "h-8 text-xs flex items-center justify-center",
                hideLabels ? "w-8 p-0" : "px-2 sm:px-2.5",
              )}
              title="Import Transactions"
              aria-label="Import Transactions"
            >
              <Link
                href={`/import?type=investment${selectedAccount ? `&account=${encodeURIComponent(selectedAccount.id)}` : ""}`}
              >
                <Upload
                  className={cn("h-3.5 w-3.5", !hideLabels && "sm:mr-1")}
                />
                {!hideLabels && (
                  <>
                    <span className="hidden sm:inline">
                      Import Transactions
                    </span>
                    <span className="sm:hidden">Import</span>
                  </>
                )}
              </Link>
            </Button>
          )}
          {(!isFilteredBySingleAccount ||
            (selectedAccount &&
              hasEditAccessForAccount(selectedAccount.id))) && (
            <Button
              size="sm"
              onClick={openNew}
              data-testid="button-add-transaction"
              className={cn(
                "h-8 text-xs bg-primary hover:bg-primary/95 text-primary-foreground font-semibold flex items-center justify-center gap-1.5",
                hideLabels ? "w-8 p-0" : "px-2.5",
              )}
              title="Add Transaction"
              aria-label="Add Transaction"
            >
              <Plus className="h-4 w-4" />
              {!hideLabels && (
                <>
                  <span className="hidden sm:inline">Add Transaction</span>
                  <span className="sm:hidden">Add</span>
                </>
              )}
            </Button>
          )}

          {/* In mobile icon-only mode, render Stats, Filters, Table/Cards toggle, and Compact toggle right here next to heading */}
          {hideLabels && (
            <div className="flex md:hidden items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-8 w-8 p-0 flex items-center justify-center rounded-md transition-all active:scale-95 border",
                  showMobileStats
                    ? "bg-primary/10 text-primary hover:bg-primary/20 dark:bg-primary/20 dark:text-primary font-semibold border-primary/30"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground border-border/60",
                )}
                onClick={() => setShowMobileStats(!showMobileStats)}
                title="Toggle summary details"
                aria-label="Toggle Stats"
              >
                <PieChart className="h-3.5 w-3.5" />
              </Button>

              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-8 w-8 p-0 flex items-center justify-center rounded-md transition-all active:scale-95 border",
                  showMobileFilters
                    ? "bg-primary/10 text-primary hover:bg-primary/20 dark:bg-primary/20 dark:text-primary font-semibold border-primary/30"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground border-border/60",
                )}
                onClick={() => setShowMobileFilters(!showMobileFilters)}
                title="Toggle search and filters"
                aria-label="Toggle Filters"
              >
                <Filter className="h-3.5 w-3.5" />
              </Button>

              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-8 w-8 p-0 flex items-center justify-center rounded-md transition-all active:scale-95 border",
                  mobileViewMode === "cards"
                    ? "bg-primary/10 text-primary hover:bg-primary/20 dark:bg-primary/20 dark:text-primary font-semibold border-primary/30"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground border-border/60",
                )}
                onClick={() =>
                  setMobileViewMode(
                    mobileViewMode === "cards" ? "table" : "cards",
                  )
                }
                title={
                  mobileViewMode === "cards"
                    ? "Switch to Table view"
                    : "Switch to Cards view"
                }
                aria-label="Toggle Table or Cards view"
              >
                {mobileViewMode === "cards" ? (
                  <Table className="h-3.5 w-3.5" />
                ) : (
                  <LayoutGrid className="h-3.5 w-3.5" />
                )}
              </Button>

              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-8 w-8 p-0 flex items-center justify-center rounded-md transition-all active:scale-95 border",
                  density === "compact"
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/25 font-semibold"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground border-border/60",
                )}
                onClick={toggleDensity}
                title={
                  density === "compact"
                    ? "Switch to standard row height (44px)"
                    : "Switch to compact row height (28px)"
                }
                aria-label="Toggle Table Density"
              >
                <Rows3 className={cn("h-3.5 w-3.5", density === "compact" && "text-amber-500")} />
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile view controls (rendered only when not in icon-only mode) */}
      {!hideLabels && (
        <div className="flex md:hidden items-center justify-between bg-muted/40 p-1.5 sm:p-2 rounded-lg border border-border/80 text-xs mb-3 shadow-xs gap-1">
          <span className="font-semibold text-muted-foreground text-[11px] ml-1 shrink-0">
            View Options
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "h-7.5 rounded-md transition-all active:scale-95 px-2 gap-1 text-xs",
                showMobileStats
                  ? "bg-primary/10 text-primary hover:bg-primary/20 dark:bg-primary/20 dark:text-primary font-semibold border border-primary/30"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground border border-transparent",
              )}
              onClick={() => setShowMobileStats(!showMobileStats)}
              title="Toggle summary details"
              aria-label="Toggle Stats"
            >
              <PieChart className="h-3.5 w-3.5" />
              <span>Stats</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "h-7.5 rounded-md transition-all active:scale-95 px-2 gap-1 text-xs",
                showMobileFilters
                  ? "bg-primary/10 text-primary hover:bg-primary/20 dark:bg-primary/20 dark:text-primary font-semibold border border-primary/30"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground border border-transparent",
              )}
              onClick={() => setShowMobileFilters(!showMobileFilters)}
              title="Toggle filters"
              aria-label="Toggle Filters"
            >
              <Filter className="h-3.5 w-3.5" />
              <span>Filters</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "h-7.5 rounded-md transition-all active:scale-95 px-2 gap-1 text-xs",
                mobileViewMode === "cards"
                  ? "bg-primary/10 text-primary hover:bg-primary/20 dark:bg-primary/20 dark:text-primary font-semibold border border-primary/30"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground border border-transparent",
              )}
              onClick={() =>
                setMobileViewMode(
                  mobileViewMode === "cards" ? "table" : "cards",
                )
              }
              title={
                mobileViewMode === "cards"
                  ? "Switch to Table view"
                  : "Switch to Cards view"
              }
              aria-label="Toggle Table or Cards view"
            >
              {mobileViewMode === "cards" ? (
                <>
                  <Table className="h-3.5 w-3.5" />
                  <span>Table</span>
                </>
              ) : (
                <>
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>Cards</span>
                </>
              )}
            </Button>

            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "h-7.5 rounded-md transition-all active:scale-95 px-2 gap-1 text-xs",
                density === "compact"
                  ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold border border-amber-500/30 hover:bg-amber-500/25"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground border border-transparent",
              )}
              onClick={toggleDensity}
              title={
                density === "compact"
                  ? "Switch to standard row height (44px)"
                  : "Switch to compact row height (28px)"
              }
              aria-label="Toggle Table Density"
            >
              <Rows3 className={cn("h-3.5 w-3.5", density === "compact" && "text-amber-500")} />
              <span>Compact</span>
            </Button>
          </div>
        </div>
      )}

      {/* Filters */}
      <TransactionFilters
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(0);
        }}
        minAmount={minAmount}
        onMinAmountChange={setMinAmount}
        maxAmount={maxAmount}
        onMaxAmountChange={setMaxAmount}
        startDate={startDate}
        onStartDateChange={setStartDate}
        endDate={endDate}
        onEndDateChange={setEndDate}
        onClearAdvanced={() => {
          setMinAmount("");
          setMaxAmount("");
          setStartDate("");
          setEndDate("");
        }}
        accountFilter={accountFilter}
        onAccountFilterChange={(v) => {
          setAccountFilter(v);
          setPage(0);
        }}
        investmentAccounts={investmentAccounts}
        ownershipFilter={ownershipFilter}
        onOwnershipFilterChange={(v) => {
          setOwnershipFilter(v);
          setPage(0);
        }}
        uniqueOwnerships={uniqueOwnerships}
        securityFilter={securityFilter}
        onSecurityFilterChange={(v) => {
          setSecurityFilter(v);
          setPage(0);
        }}
        securityOptions={securityOptions}
        typeFilter={typeFilter}
        onTypeFilterChange={(v) => {
          setTypeFilter(v);
          setPage(0);
        }}
        txTypeOptions={txTypeOptions}
        yearFilter={yearFilter}
        onYearFilterChange={(v) => {
          setYearFilter(v);
          setPage(0);
        }}
        years={years}
        statusFilter={statusFilter}
        onStatusFilterChange={(v) => {
          setStatusFilter(v);
          setPage(0);
        }}
        isAnyFilterActive={!!isAnyFilterActive}
        onClearAllFilters={() => {
          setAccountFilter([]);
          setOwnershipFilter("all");
          setSecurityFilter([]);
          setTypeFilter([]);
          setYearFilter("all");
          setStatusFilter("all");
          setMinAmount("");
          setMaxAmount("");
          setStartDate("");
          setEndDate("");
          setSearch("");
          setPage(0);
        }}
        className={!showMobileFilters ? "hidden md:flex" : undefined}
      />

      <div className="flex flex-col md:flex-row gap-4 items-start md:items-center justify-between mt-4">
        <div className="flex items-center gap-2">
          {selectedIds.size > 0 ? (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setBulkEditOpen(true)}
              >
                Bulk Edit {selectedIds.size} Selected
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setBulkDeleteConfirmOpen(true)}
              >
                Delete {selectedIds.size} Selected
              </Button>
              {allTx.filter(
                (t) => selectedIds.has(t.id) && t.status === "imported",
              ).length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="border-emerald-500/20 hover:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                  onClick={() =>
                    handleApproveInvestmentTxs(
                      allTx
                        .filter(
                          (t) =>
                            selectedIds.has(t.id) && t.status === "imported",
                        )
                        .map((t) => t.id),
                    )
                  }
                >
                  Approve Selected (
                  {
                    allTx.filter(
                      (t) => selectedIds.has(t.id) && t.status === "imported",
                    ).length
                  }
                  )
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="h-8 text-xs"
                onClick={() => setSelectedIds(new Set())}
              >
                Clear Selection
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-muted-foreground">
                {filtered.length} transactions
              </span>
              {subtotalData &&
                Object.keys(subtotalData).map((ccy) => {
                  const { gross, net } = subtotalData[ccy];
                  return (
                    <div
                      key={ccy}
                      className={cn(
                        "flex items-center gap-2 px-2.5 py-1 bg-muted/60 dark:bg-muted/30 border border-border rounded-md text-xs font-mono transition-all duration-300",
                        isMasked &&
                          "filter blur-sm select-none pointer-events-none",
                      )}
                    >
                      <span className="font-semibold text-muted-foreground uppercase">
                        {ccy} Sub-total:
                      </span>
                      <span
                        className="font-semibold text-foreground"
                        title="Sum of Gross Amount"
                      >
                        Gross: {formatCurrency(gross, ccy as any)}
                      </span>
                      <span className="text-muted-foreground">|</span>
                      <span
                        className={cn(
                          "font-bold",
                          net >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400",
                        )}
                        title="Sum of Net Amount (Cash Impact)"
                      >
                        Net: {formatCurrency(net, ccy as any)}
                      </span>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
        {totalPages > 1 && (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
            >
              Previous
            </Button>
            <span className="text-sm">
              Page {page + 1} of {totalPages}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page === totalPages - 1}
            >
              Next
            </Button>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="flex-1 rounded-lg border border-border overflow-hidden bg-card flex flex-col min-h-0">
        <div className="overflow-auto custom-scrollbar flex-1 min-h-0">
          <table
            className={cn(
              "w-full text-sm relative transactions-table",
              mobileViewMode === "cards" && "responsive-table",
            )}
          >
            <thead className="sticky top-0 z-20 shadow-sm bg-muted/95 backdrop-blur-xs">
              <tr className="border-b border-border group">
                <th className="text-center px-3 py-2.5 w-16">Actions</th>
                <th
                  className={cn(
                    "px-3 py-2.5 w-10",
                    mobileViewMode === "cards" && "hidden md:table-cell",
                  )}
                >
                  <Checkbox
                    checked={(() => {
                      const editablePaged = paged.filter((t) =>
                        hasEditAccessForAccount(t.accountId),
                      );
                      return (
                        selectedIds.size === editablePaged.length &&
                        editablePaged.length > 0
                      );
                    })()}
                    onCheckedChange={toggleSelectAll}
                  />
                </th>
                <th
                  className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort("date")}
                >
                  <div className="flex items-center gap-1">
                    Date{" "}
                    {sortCol === "date" ? (
                      sortDir === "asc" ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />
                    )}
                  </div>
                </th>
                <th
                  className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort("account")}
                >
                  <div className="flex items-center gap-1">
                    Account{" "}
                    {sortCol === "account" ? (
                      sortDir === "asc" ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />
                    )}
                  </div>
                </th>
                <th
                  className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort("security")}
                >
                  <div className="flex items-center gap-1">
                    Symbol{" "}
                    {sortCol === "security" ? (
                      sortDir === "asc" ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />
                    )}
                  </div>
                </th>
                <th
                  className={cn(
                    "text-left px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none",
                    mobileViewMode === "cards" && "hidden md:table-cell",
                  )}
                  onClick={() => toggleSort("name")}
                >
                  <div className="flex items-center gap-1">
                    Name{" "}
                    {sortCol === "name" ? (
                      sortDir === "asc" ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />
                    )}
                  </div>
                </th>
                <th
                  className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort("type")}
                >
                  <div className="flex items-center gap-1">
                    Type{" "}
                    {sortCol === "type" ? (
                      sortDir === "asc" ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />
                    )}
                  </div>
                </th>
                <th
                  className={cn(
                    "text-right px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none",
                    mobileViewMode === "cards" && "hidden md:table-cell",
                  )}
                  onClick={() => toggleSort("shares")}
                >
                  <div className="flex items-center justify-end gap-1">
                    Shares{" "}
                    {sortCol === "shares" ? (
                      sortDir === "asc" ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />
                    )}
                  </div>
                </th>
                <th
                  className={cn(
                    "text-right px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none",
                    mobileViewMode === "cards" && "hidden md:table-cell",
                  )}
                  onClick={() => toggleSort("price")}
                >
                  <div className="flex items-center justify-end gap-1">
                    Price{" "}
                    {sortCol === "price" ? (
                      sortDir === "asc" ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />
                    )}
                  </div>
                </th>
                <th
                  className={cn(
                    "text-right px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none",
                    mobileViewMode === "cards" && "hidden md:table-cell",
                  )}
                  onClick={() => toggleSort("amount")}
                >
                  <div className="flex items-center justify-end gap-1">
                    Gross Amount{" "}
                    {sortCol === "amount" ? (
                      sortDir === "asc" ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />
                    )}
                  </div>
                </th>
                <th
                  className={cn(
                    "text-right px-3 py-2.5 text-xs font-medium text-muted-foreground",
                    mobileViewMode === "cards" && "hidden md:table-cell",
                  )}
                >
                  Commission
                </th>
                <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">
                  Net Amount
                </th>
                {isFilteredBySingleAccount &&
                  !selectedAccount?.isMultiCurrency && (
                    <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">
                      Balance
                    </th>
                  )}
                {isFilteredBySingleAccount &&
                  selectedAccount?.isMultiCurrency && (
                    <>
                      <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">
                        Balance ({selectedAccount.currency})
                      </th>
                      <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">
                        Balance ({selectedAccount.secondaryCurrency})
                      </th>
                    </>
                  )}
                {isFilteredBySingleSecurity && (
                  <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">
                    Shares Held
                  </th>
                )}
                <th
                  className={cn(
                    "text-left px-3 py-2.5 text-xs font-medium text-muted-foreground",
                    mobileViewMode === "cards" && "hidden md:table-cell",
                  )}
                >
                  Classification
                </th>
                <th className="text-center px-3 py-2.5 w-16 text-xs font-medium text-muted-foreground">
                  Delete
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {paged.length === 0 && (
                <tr>
                  <td
                    colSpan={
                      14 +
                      (isFilteredBySingleAccount
                        ? selectedAccount?.isMultiCurrency
                          ? 2
                          : 1
                        : 0) +
                      (isFilteredBySingleSecurity ? 1 : 0)
                    }
                    className="text-center py-12 text-muted-foreground"
                  >
                    No transactions found
                  </td>
                </tr>
              )}
              {paged.map((t) => {
                const sec = t.securityId ? secMap.get(t.securityId) : null;
                const acct = acctMap.get(t.accountId);

                const netVal = (() => {
                  const c = Math.abs(t.commission || 0);
                  const typeLower = t.type.toLowerCase();
                  const hasSharesAndPrice =
                    t.shares &&
                    ((t as any).pricePerShare != null || t.price != null);
                  const amt =
                    hasSharesAndPrice &&
                    (typeLower === "buy" || typeLower === "sell")
                      ? Math.abs(
                          t.shares! *
                            ((t as any).pricePerShare != null
                              ? (t as any).pricePerShare
                              : t.price!)!,
                        )
                      : Math.abs(t.amount || 0);
                  let net = amt;
                  const tDef = typeMap.get(typeLower);
                  if (tDef) {
                    if (tDef.cashImpact === "decrease") net = amt + c;
                    else if (tDef.cashImpact === "increase") net = amt - c;
                    else net = c;
                  }
                  if (
                    tDef?.cashImpact === "decrease" ||
                    tDef?.cashImpact === "none"
                  ) {
                    return -net;
                  }
                  return net;
                })();

                const isFuture = isFutureDate(t.date);

                return (
                  <tr
                    key={t.id}
                    data-testid={`row-tx-${t.id}`}
                    className={cn(
                      "border-b border-border last:border-0 hover:bg-muted/30 transition-colors",
                      t.status === "imported" &&
                        "bg-cyan-50/50 hover:bg-cyan-100/50 dark:bg-cyan-950/10 dark:hover:bg-cyan-900/20",
                      isFuture &&
                        "bg-amber-500/5 hover:bg-amber-500/10 dark:bg-amber-500/10 dark:hover:bg-amber-500/15",
                    )}
                  >
                    <td
                      className={cn(
                        "px-2 text-center tx-col-actions",
                        density === "compact" ? "py-1" : "py-2.5",
                        isFuture && "border-l-2 border-l-amber-500",
                      )}
                    >
                      {hasEditAccessForAccount(t.accountId) ? (
                        <div className="flex items-center justify-center gap-0.5">
                          {t.status === "imported" && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/20"
                              onClick={() => handleApproveInvestmentTxs([t.id])}
                              title="Approve Transaction"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground opacity-80 hover:opacity-100 focus-visible:opacity-100"
                            onClick={() => handleInspect(t)}
                            title="Inspect Details"
                          >
                            <FileText className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => openEdit(t)}
                            data-testid={`button-edit-tx-${t.id}`}
                            title="Edit Transaction"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-blue-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/20"
                            onClick={() => duplicateTx(t)}
                            title="Duplicate Transaction"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground"
                            onClick={() => handleInspect(t)}
                            title="Inspect Details"
                          >
                            <FileText className="h-3.5 w-3.5" />
                          </Button>
                          <span className="text-[10px] text-muted-foreground">
                            View
                          </span>
                        </div>
                      )}
                    </td>
                    <td
                      className={cn(
                        "px-3 tx-col-checkbox",
                        density === "compact" ? "py-1" : "py-2.5",
                        mobileViewMode === "cards" && "hidden md:table-cell",
                      )}
                    >
                      {hasEditAccessForAccount(t.accountId) ? (
                        <Checkbox
                          checked={selectedIds.has(t.id)}
                          onCheckedChange={() => {}}
                          onClick={(e) => handleCheckboxClick(e, t.id)}
                        />
                      ) : (
                        <div className="w-4 h-4" />
                      )}
                    </td>
                    <td
                      className={cn(
                        "px-3 text-xs font-mono tx-col-date",
                        density === "compact" ? "py-1" : "py-2.5",
                      )}
                    >
                      <div className="flex items-center gap-1.5">
                        {isFuture && (
                          <Badge
                            variant="outline"
                            className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 px-1 py-0 text-[9px] font-semibold flex items-center gap-0.5"
                          >
                            <Clock className="h-2.5 w-2.5" />
                            Future
                          </Badge>
                        )}
                        <span
                          className={cn(
                            isFuture &&
                              "text-amber-600 dark:text-amber-400 font-semibold",
                          )}
                        >
                          {t.date.split("T")[0]}
                        </span>
                      </div>
                    </td>
                    <td
                      className={cn(
                        "px-3 text-xs tx-col-account",
                        density === "compact" ? "py-1" : "py-2.5",
                      )}
                    >
                      {acct?.name || "—"}
                    </td>
                    <td
                      className={cn(
                        "px-3 text-xs tx-col-symbol cursor-pointer hover:text-primary transition-colors select-none",
                        density === "compact" ? "py-1" : "py-2.5",
                      )}
                      onClick={() => handleSymbolClick(t)}
                      onDoubleClick={(e) => handleSymbolOrNameDoubleClick(e, t)}
                      title={hasEditAccessForAccount(t.accountId) ? "Click to inspect, double-click to edit" : "Click to inspect"}
                    >
                      {sec ? (
                        <span className="font-mono font-semibold bg-muted px-1.5 py-0.5 rounded hover:underline">
                          {(sec as any).symbol || sec.symbol}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td
                      className={cn(
                        "px-3 text-xs truncate max-w-[150px] tx-col-name cursor-pointer hover:underline select-none",
                        density === "compact" ? "py-1" : "py-2.5",
                        mobileViewMode === "cards" && "hidden md:table-cell",
                      )}
                      onDoubleClick={(e) => handleSymbolOrNameDoubleClick(e, t)}
                      title={
                        hasEditAccessForAccount(t.accountId)
                          ? `${sec?.name || ""} (Double-click to edit)`
                          : sec?.name || ""
                      }
                    >
                      {sec ? (
                        sec.name
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td
                      className={cn(
                        "px-3 tx-col-type",
                        density === "compact" ? "py-1" : "py-2.5",
                      )}
                    >
                      <Badge
                        className={cn(
                          "text-xs border-0 px-1.5 py-0",
                          TYPE_COLORS[t.type] ||
                            "bg-gray-100 text-gray-700 dark:bg-slate-800 dark:text-slate-300",
                        )}
                      >
                        {t.type === "currency_conversion" ||
                        (t.type as string) === "Currency Conversion"
                          ? "Currency Conversion"
                          : t.type}
                      </Badge>
                    </td>
                    <td
                      className={cn(
                        "px-3 text-right text-xs font-mono tx-col-shares",
                        density === "compact" ? "py-1" : "py-2.5",
                        mobileViewMode === "cards" && "hidden md:table-cell",
                      )}
                    >
                      {t.type === "currency_conversion" ||
                      (t.type as string) === "Currency Conversion"
                        ? "—"
                        : t.shares != null
                          ? t.shares
                          : "—"}
                    </td>
                    <td
                      className={cn(
                        "px-3 text-right text-xs font-mono tx-col-price transition-all duration-300",
                        density === "compact" ? "py-1" : "py-2.5",
                        mobileViewMode === "cards" && "hidden md:table-cell",
                        isMasked &&
                          "filter blur-sm select-none pointer-events-none",
                      )}
                    >
                      {t.type === "currency_conversion" ||
                      (t.type as string) === "Currency Conversion"
                        ? t.targetAmount && t.amount
                          ? `${(Math.abs(t.targetAmount) / Math.abs(t.amount)).toFixed(4)} ${t.targetCurrency}/${t.currency}`
                          : "—"
                        : ((t as any).pricePerShare ?? t.price) != null
                          ? formatCurrency(
                              (t as any).pricePerShare ?? t.price,
                              t.currency as "CAD" | "USD",
                            )
                          : "—"}
                    </td>
                    <td
                      className={cn(
                        "px-3 text-right text-xs font-mono tx-col-gross transition-all duration-300",
                        density === "compact" ? "py-1" : "py-2.5",
                        mobileViewMode === "cards" && "hidden md:table-cell",
                        isMasked &&
                          "filter blur-sm select-none pointer-events-none",
                      )}
                    >
                      {t.type === "currency_conversion" ||
                      (t.type as string) === "Currency Conversion" ? (
                        <span className="flex flex-col items-end">
                          <span className="text-muted-foreground text-[10px]">
                            {formatCurrency(
                              -Math.abs(t.amount),
                              t.currency as "CAD" | "USD",
                            )}{" "}
                            ➔
                          </span>
                          <span>
                            {formatCurrency(
                              Math.abs(t.targetAmount || 0),
                              (t.targetCurrency as "CAD" | "USD") || "USD",
                            )}
                          </span>
                        </span>
                      ) : (
                        formatCurrency(
                          t.shares &&
                            ((t as any).pricePerShare != null ||
                              t.price != null) &&
                            (t.type.toLowerCase() === "buy" ||
                              t.type.toLowerCase() === "sell")
                            ? t.shares *
                                ((t as any).pricePerShare != null
                                  ? (t as any).pricePerShare
                                  : t.price!)!
                            : t.amount,
                          t.currency as "CAD" | "USD",
                        )
                      )}
                    </td>
                    <td
                      className={cn(
                        "px-3 text-right text-xs font-mono tx-col-commission transition-all duration-300",
                        density === "compact" ? "py-1" : "py-2.5",
                        mobileViewMode === "cards" && "hidden md:table-cell",
                        isMasked &&
                          "filter blur-sm select-none pointer-events-none",
                      )}
                    >
                      {t.commission
                        ? formatCurrency(
                            t.commission,
                            t.currency as "CAD" | "USD",
                          )
                        : "—"}
                    </td>
                    <td
                      className={cn(
                        "px-3 text-right text-xs font-mono font-semibold tx-col-net transition-all duration-300",
                        density === "compact" ? "py-1" : "py-2.5",
                        netVal < 0
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-emerald-600 dark:text-emerald-400",
                        isMasked &&
                          "filter blur-sm select-none pointer-events-none",
                      )}
                    >
                      {t.type === "currency_conversion" ||
                      (t.type as string) === "Currency Conversion"
                        ? "—"
                        : formatCurrency(netVal, t.currency as "CAD" | "USD")}
                    </td>
                    {isFilteredBySingleAccount &&
                      !selectedAccount?.isMultiCurrency && (
                        <td
                          className={cn(
                            "px-3 text-right text-xs font-mono text-muted-foreground tx-col-balance transition-all duration-300",
                            density === "compact" ? "py-1" : "py-2.5",
                            isMasked &&
                              "filter blur-sm select-none pointer-events-none",
                          )}
                        >
                          {txBalances.has(t.id) ? (
                            <div className="flex flex-col items-end">
                              {(t.type === "currency_conversion" ||
                                (t.type as string) === "Currency Conversion") &&
                              t.targetCurrency ? (
                                <>
                                  <div>
                                    {formatCurrency(
                                      txBalances.get(t.id)![t.currency] || 0,
                                      t.currency as "CAD" | "USD",
                                    )}
                                  </div>
                                  <div>
                                    {formatCurrency(
                                      txBalances.get(t.id)![t.targetCurrency] ||
                                        0,
                                      t.targetCurrency as
                                        | "CAD"
                                        | "USD"
                                        | undefined,
                                    )}
                                  </div>
                                </>
                              ) : (
                                formatCurrency(
                                  txBalances.get(t.id)![t.currency] || 0,
                                  t.currency as "CAD" | "USD",
                                )
                              )}
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                      )}
                    {isFilteredBySingleAccount &&
                      selectedAccount?.isMultiCurrency && (
                        <>
                          <td
                            className={cn(
                              "px-3 text-right text-xs font-mono text-muted-foreground tx-col-balance transition-all duration-300",
                              density === "compact" ? "py-1" : "py-2.5",
                              isMasked &&
                                "filter blur-sm select-none pointer-events-none",
                            )}
                          >
                            {txBalances.has(t.id)
                              ? formatCurrency(
                                  txBalances.get(t.id)![
                                    selectedAccount.currency
                                  ] || 0,
                                  selectedAccount.currency,
                                )
                              : "—"}
                          </td>
                          <td
                            className={cn(
                              "px-3 text-right text-xs font-mono text-muted-foreground tx-col-balance transition-all duration-300",
                              density === "compact" ? "py-1" : "py-2.5",
                              isMasked &&
                                "filter blur-sm select-none pointer-events-none",
                            )}
                          >
                            {txBalances.has(t.id)
                              ? formatCurrency(
                                  txBalances.get(t.id)![
                                    selectedAccount.secondaryCurrency!
                                  ] || 0,
                                  selectedAccount.secondaryCurrency!,
                                )
                              : "—"}
                          </td>
                        </>
                      )}
                    {isFilteredBySingleSecurity && (
                      <td
                        className={cn(
                          "px-3 text-right text-xs font-mono text-muted-foreground tx-col-shares-held",
                          density === "compact" ? "py-1" : "py-2.5",
                        )}
                      >
                        {securitySharesMap.has(t.id)
                          ? securitySharesMap
                              .get(t.id)!
                              .toLocaleString(undefined, {
                                minimumFractionDigits: 0,
                                maximumFractionDigits: 4,
                              })
                          : "—"}
                      </td>
                    )}
                    <td
                      className={cn(
                        "px-3 text-xs text-muted-foreground tx-col-classification",
                        density === "compact" ? "py-1" : "py-2.5",
                        mobileViewMode === "cards" && "hidden md:table-cell",
                      )}
                    >
                      {t.distributionClassification || "—"}
                    </td>
                    <td
                      className={cn(
                        "px-3 text-center tx-col-delete",
                        density === "compact" ? "py-1" : "py-2.5",
                      )}
                    >
                      {hasEditAccessForAccount(t.accountId) ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:bg-destructive/10"
                          onClick={() => deleteTx(t.id)}
                          data-testid={`button-delete-tx-${t.id}`}
                          title="Delete Transaction"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between shrink-0 pt-1">
          <p className="text-xs text-muted-foreground">
            Showing {page * PAGE_SIZE + 1}–
            {Math.min((page + 1) * PAGE_SIZE, filtered.length)} of{" "}
            {filtered.length}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 0}
              onClick={() => setPage((p) => p - 1)}
              data-testid="button-prev-page"
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages - 1}
              onClick={() => setPage((p) => p + 1)}
              data-testid="button-next-page"
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Bulk Operations Dialogs */}
      <TransactionBulkDialogs
        bulkDeleteConfirmOpen={bulkDeleteConfirmOpen}
        setBulkDeleteConfirmOpen={setBulkDeleteConfirmOpen}
        selectedCount={selectedIds.size}
        onExecuteBulkDelete={executeBulkDelete}
        bulkEditOpen={bulkEditOpen}
        setBulkEditOpen={setBulkEditOpen}
        bulkForm={bulkForm}
        setBulkForm={setBulkForm}
        investmentAccounts={investmentAccounts}
        bulkInvestmentAccountOptions={bulkInvestmentAccountOptions}
        dynamicTxTypes={dynamicTxTypes}
        securities={securities}
        onBulkSave={bulkSave}
      />

      {/* Add / Edit Transaction & New Security Dialog */}
      <TransactionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        form={form}
        setForm={setForm}
        isSaving={isSaving}
        onSave={saveTx}
        addAnother={addAnother}
        setAddAnother={setAddAnother}
        investmentAccounts={investmentAccounts}
        dialogInvestmentAccountOptions={dialogInvestmentAccountOptions}
        allTx={allTx}
        txTypeOptions={txTypeOptions}
        securityOptions={securityOptions}
        securities={securities}
        typeMap={typeMap}
      />

      {/* Floating Undo Banner */}
      {lastMutation && (
        <UndoBanner
          label={`Transaction ${lastMutation.type}`}
          onUndo={handleUndo}
          onDismiss={() => setLastMutation(null)}
        />
      )}

      {/* Floating Selection Telemetry & Bulk Actions */}
      <FloatingSelectionBar
        selectedCount={selectedIds.size}
        totalAmount={selectedTxSum}
        currency={selectedAccount?.currency || "CAD"}
        onClear={() => setSelectedIds(new Set())}
        onBulkEdit={() => setBulkEditOpen(true)}
        onBulkDelete={() => setBulkDeleteConfirmOpen(true)}
      />

      {/* Slide-over Transaction Inspector Drawer */}
      <TransactionInspectorDrawer
        open={!!inspectingTx}
        onOpenChange={(open) => {
          if (!open) setInspectingTx(null);
        }}
        transaction={inspectingTx}
        onEdit={(tx) => {
          const orig = allTx.find((x) => x.id === tx.id);
          if (orig) openEdit(orig);
        }}
        onDuplicate={(tx) => {
          const orig = allTx.find((x) => x.id === tx.id);
          if (orig) duplicateTx(orig);
        }}
        onDelete={(tx) => {
          const orig = allTx.find((x) => x.id === tx.id);
          if (orig) deleteTx(orig.id);
        }}
      />

      {/* Investment Transactions Deduplication Dialog */}
      <Dialog open={dedupOpen} onOpenChange={setDedupOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[88vh] flex flex-col p-6">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="h-5 w-5 text-amber-500" />
              <DialogTitle>
                Find & Resolve Duplicate Investment Transactions
              </DialogTitle>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Identify duplicate investment transactions using fuzzy logic (date
              window, transaction type, shares, security, and amount matching).
            </p>
          </DialogHeader>

          {/* Controls Bar: Scope, Date Window, Confidence */}
          <div className="bg-muted/40 border border-border/60 rounded-lg p-3 space-y-2.5 my-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Scope control */}
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Analysis Scope
                </Label>
                <Select
                  value={dedupScope}
                  onValueChange={(val: "within_account" | "cross_account") =>
                    handleRecalculateDuplicates(
                      val,
                      dedupDaysTolerance,
                      dedupMinConfidence,
                    )
                  }
                >
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="within_account">
                      Within accounts only (Default)
                    </SelectItem>
                    <SelectItem value="cross_account">
                      Across accounts
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Date window control */}
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Date Tolerance
                </Label>
                <Select
                  value={String(dedupDaysTolerance)}
                  onValueChange={(val) =>
                    handleRecalculateDuplicates(
                      dedupScope,
                      parseInt(val, 10),
                      dedupMinConfidence,
                    )
                  }
                >
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">± 1 day</SelectItem>
                    <SelectItem value="3">± 3 days (Recommended)</SelectItem>
                    <SelectItem value="7">± 7 days</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Confidence filter */}
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Confidence Level
                </Label>
                <Select
                  value={dedupMinConfidence}
                  onValueChange={(val: "all" | "high") =>
                    handleRecalculateDuplicates(
                      dedupScope,
                      dedupDaysTolerance,
                      val,
                    )
                  }
                >
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Candidates (≥70%)</SelectItem>
                    <SelectItem value="high">High Confidence (≥85%)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/40">
              <span>
                Found <strong>{dedupGroups.length}</strong> duplicate group
                {dedupGroups.length === 1 ? "" : "s"} •{" "}
                <strong>{selectedDupIds.size}</strong> transaction
                {selectedDupIds.size === 1 ? "" : "s"} marked for deletion
              </span>
              <span className="italic">
                {dedupScope === "within_account"
                  ? "Analyzing each account independently"
                  : "Comparing transactions across all accounts"}
              </span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto pr-1 my-2 space-y-3">
            {dedupGroups.length === 0 ? (
              <div className="text-center py-10 border border-dashed rounded-lg space-y-2 bg-muted/10">
                <Check className="h-8 w-8 text-emerald-500 mx-auto" />
                <p className="text-sm font-semibold">
                  No duplicate transactions found
                </p>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  All investment transactions appear to be unique.
                </p>
              </div>
            ) : (
              dedupGroups.map((group, gIdx) => {
                const accMap = new Map(
                  (investmentAccounts || []).map((a) => [a.id, a]),
                );
                const secMap = new Map(
                  (securities || []).map((s) => [s.id, s]),
                );

                return (
                  <div
                    key={group.id || gIdx}
                    className="border border-border rounded-lg p-3 bg-muted/15 space-y-2.5"
                  >
                    <div className="flex justify-between items-center text-xs flex-wrap gap-2 pb-1 border-b border-border/40">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[11px] text-muted-foreground uppercase tracking-wider">
                          Group #{gIdx + 1}
                        </span>
                        <Badge
                          variant="outline"
                          className={`text-[10px] py-0 px-1.5 font-semibold ${
                            group.similarity >= 0.88
                              ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                              : "border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                          }`}
                        >
                          {Math.round(group.similarity * 100)}% Match
                        </Badge>
                        {group.isCrossAccount && (
                          <Badge
                            variant="outline"
                            className="text-[10px] py-0 px-1.5 border-purple-300 bg-purple-50 text-purple-800 dark:bg-purple-950/40 dark:text-purple-300 font-medium"
                          >
                            Cross-Account
                          </Badge>
                        )}
                        <div className="hidden sm:flex items-center gap-1">
                          {group.reasons.slice(0, 2).map((r, ri) => (
                            <span
                              key={ri}
                              className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded"
                            >
                              {r}
                            </span>
                          ))}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold text-foreground bg-muted/80 px-2 py-0.5 rounded">
                        {formatCurrency(
                          group.transactions[0].amount,
                          group.transactions[0].currency || "CAD",
                        )}
                      </span>
                    </div>

                    <div className="divide-y divide-border/50 text-xs">
                      {group.transactions.map((t) => {
                        const acc = accMap.get(t.accountId);
                        const sec = t.securityId
                          ? secMap.get(t.securityId)
                          : undefined;
                        const isMarkedDelete = selectedDupIds.has(t.id);
                        const isRecommendedKeep =
                          group.recommendedKeepId === t.id;

                        return (
                          <div
                            key={t.id}
                            className="py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 flex-1 min-w-0">
                              <Checkbox
                                checked={isMarkedDelete}
                                onCheckedChange={(checked) => {
                                  setSelectedDupIds((prev) => {
                                    const next = new Set(prev);
                                    if (checked) next.add(t.id);
                                    else next.delete(t.id);
                                    return next;
                                  });
                                }}
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] py-0 px-1 font-semibold"
                                  >
                                    {t.type}
                                  </Badge>
                                  <span className="font-semibold truncate">
                                    {sec
                                      ? `${sec.symbol} - ${sec.name}`
                                      : t.notes || "Cash / Transfer"}
                                  </span>
                                  {isRecommendedKeep && (
                                    <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-100/60 dark:bg-emerald-950/40 px-1.5 py-0.2 rounded">
                                      Recommended to Keep
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-muted-foreground flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5">
                                  <span className="font-mono">{t.date}</span>
                                  <span>•</span>
                                  <span className="font-medium text-foreground">
                                    {acc?.name || "Unknown Account"}
                                  </span>
                                  {t.shares !== undefined &&
                                    t.shares !== null && (
                                      <>
                                        <span>•</span>
                                        <span>
                                          {t.shares} shares @{" "}
                                          {formatCurrency(
                                            t.pricePerShare ?? t.price ?? 0,
                                            t.currency,
                                          )}
                                        </span>
                                      </>
                                    )}
                                  {t.notes && (
                                    <>
                                      <span>•</span>
                                      <span className="italic truncate max-w-[140px]">
                                        "{t.notes}"
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              {isMarkedDelete ? (
                                <Badge
                                  variant="destructive"
                                  className="text-[10px] font-semibold py-0.5 px-2"
                                >
                                  DELETE
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] font-semibold py-0.5 px-2 border-emerald-300 text-emerald-700 bg-emerald-50 dark:bg-emerald-950/30"
                                >
                                  KEEP
                                </Badge>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <DialogFooter className="flex flex-col sm:flex-row gap-2 mt-auto pt-3 border-t">
            <Button
              variant="outline"
              onClick={() => setDedupOpen(false)}
              className="flex-1 sm:flex-initial"
            >
              Cancel
            </Button>
            <Button
              onClick={handleResolveDuplicates}
              variant="destructive"
              className="flex-1 sm:flex-initial font-semibold"
              disabled={selectedDupIds.size === 0}
            >
              Delete Selected Duplicates ({selectedDupIds.size})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
