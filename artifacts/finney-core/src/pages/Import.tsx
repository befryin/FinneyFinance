import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { db, type Transaction } from "@/lib/db";
import { calculateFuzzySimilarity } from "@workspace/finance-logic";
import { parseCSV, parseDate, type ColumnMapping } from "@/lib/csvUtils";
import {
  Upload,
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  Check,
  AlertCircle,
  Wand2,
  RefreshCw,
  Terminal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import {
  usePortfolios,
  useAccounts,
  useHoldings,
  useSecurities,
  usePrices,
  useTransactions,
  useContributions,
  useCategories,
  useAssetCategories,
  useLedgerTransactions,
  useLedgerSplits,
  useRules,
  useDistributionImports,
  useTransactionTypes,
  useAccountPermissions,
} from "../hooks/useFinanceData";
import { useAuth } from "../contexts/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import {
  cn,
  generateId,
  getDaysDiff as getDaysDiffUtils,
  hasEditAccessForAccount as hasEditAccess,
} from "@/lib/utils";
import {
  searchSymbols,
  inferAssetAllocations,
  type SearchResult,
} from "../lib/marketData";
import { apiFetch } from "@/lib/api";
import { Link, useLocation } from "wouter";
import { SearchableSelect } from "@/components/SearchableSelect";

// const TX_TYPES = ['Buy', 'Sell', 'Dividend', 'Interest', 'Contribution', 'Withdrawal', 'Transfer In', 'Transfer Out', 'Distribution', 'Return of Capital', 'Capital Gain Distribution', 'Fee', 'Reinvested Dividend', 'Stock Split', 'Tax', 'Cash', 'Stock Lending', 'Currency Conversion'] as const;

const APP_FIELDS = [
  { key: "date", label: "Date", required: true },
  { key: "type", label: "Transaction Type", required: true },
  {
    key: "amount",
    label: "Amount (or Source Currency Amount for Currency Conversions)",
    required: true,
  },
  { key: "account", label: "Account", required: false },
  { key: "symbol", label: "Ticker / Symbol", required: false },
  { key: "securityName", label: "Security Name / Desc.", required: false },
  { key: "shares", label: "Shares / Units", required: false },
  { key: "price", label: "Price Per Share", required: false },
  { key: "commission", label: "Commission", required: false },
  { key: "currency", label: "Currency", required: false },
  { key: "targetCurrency", label: "Target Currency", required: false },
  { key: "targetAmount", label: "Target Amount (Received)", required: false },
  { key: "notes", label: "Notes", required: false },
  {
    key: "classification",
    label: "Distribution Classification",
    required: false,
  },
  { key: "splitRatio", label: "Split Ratio (e.g. 2 for 2:1)", required: false },
] as const;

type Step =
  | "upload"
  | "associate"
  | "map"
  | "map-actions"
  | "resolve-symbols"
  | "preview"
  | "done";

type ParsedRow = {
  originalIndex: number;
  date: string | null;
  type: string;
  amount: number;
  assignedAccountId?: string;
  symbol?: string;
  shares?: number;
  price?: number;
  commission?: number;
  currency?: "CAD" | "USD";
  targetCurrency?: string;
  targetAmount?: number;
  notes?: string;
  classification?: string;
  splitRatio?: number;
  valid: boolean;
  error?: string;
  isNewSecurity?: boolean;
  securityName?: string;
  isDuplicate?: boolean;
  duplicateOf?: string;
};

export default function ImportPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [_, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>("upload");
  const [importMode, setImportMode] = useState<"investment" | "banking">(
    "investment",
  );
  const [dragging, setDragging] = useState(false);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [actionMapping, setActionMapping] = useState<Record<string, string>>(
    {},
  );
  const [importTemplates, setImportTemplates] = useState<
    Record<
      string,
      {
        colMapping: Record<string, string>;
        actionMapping: Record<string, string>;
      }
    >
  >({});
  const [templateNameForm, setTemplateNameForm] = useState("");
  const [showSaveTemplateDialog, setShowSaveTemplateDialog] = useState(false);

  const [parsed, setParsed] = useState<ParsedRow[]>([]);
  const [importSessionCount, setImportSessionCount] = useState(0);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [importing, setImporting] = useState(false);
  const [autoMapCash, setAutoMapCash] = useState(true);
  const [commissionIncludedInAmount, setCommissionIncludedInAmount] =
    useState(false);

  // TDDI states
  const [importSource, setImportSource] = useState<"csv" | "tddi">("csv");
  const [pdfDirectory, setPdfDirectory] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const [scanLogs, setScanLogs] = useState<string[]>([]);
  const [scannedStatements, setScannedStatements] = useState<any[]>([]);
  const [tddiParsedTransactions, setTddiParsedTransactions] = useState<
    Record<string, ParsedRow[]>
  >({});
  const [existingTransactionsMap, setExistingTransactionsMap] = useState<
    Record<string, Transaction[]>
  >({});
  const [activeAccountTabId, setActiveAccountTabId] = useState<string>("");

  // Resolution state
  const [symbolResolutions, setSymbolResolutions] = useState<
    Record<string, string>
  >({});

  useEffect(() => {
    if (!user) return;

    // Load mapping
    const userKeyMapping = `finney_${user.id}_import_col_mapping`;
    const savedMapping =
      localStorage.getItem(userKeyMapping) ||
      localStorage.getItem("finney_import_col_mapping");
    if (savedMapping) {
      try {
        setMapping(JSON.parse(savedMapping));
        if (!localStorage.getItem(userKeyMapping)) {
          localStorage.setItem(userKeyMapping, savedMapping);
        }
      } catch {}
    }

    // Load action mapping
    const userKeyAction = `finney_${user.id}_import_action_mapping`;
    const savedAction =
      localStorage.getItem(userKeyAction) ||
      localStorage.getItem("finney_import_action_mapping");
    if (savedAction) {
      try {
        setActionMapping(JSON.parse(savedAction));
        if (!localStorage.getItem(userKeyAction)) {
          localStorage.setItem(userKeyAction, savedAction);
        }
      } catch {}
    }

    // Load templates
    const userKeyTemplates = `finney_${user.id}_import_templates`;
    const savedTemplates =
      localStorage.getItem(userKeyTemplates) ||
      localStorage.getItem("finney_import_templates");
    if (savedTemplates) {
      try {
        setImportTemplates(JSON.parse(savedTemplates));
        if (!localStorage.getItem(userKeyTemplates)) {
          localStorage.setItem(userKeyTemplates, savedTemplates);
        }
      } catch {}
    }

    // Load symbol resolutions
    const userKeyResolutions = `finney_${user.id}_ticker_resolutions`;
    const savedResolutions =
      localStorage.getItem(userKeyResolutions) ||
      localStorage.getItem("finney_ticker_resolutions");
    if (savedResolutions) {
      try {
        setSymbolResolutions(JSON.parse(savedResolutions));
        if (!localStorage.getItem(userKeyResolutions)) {
          localStorage.setItem(userKeyResolutions, savedResolutions);
        }
      } catch {}
    }
  }, [user]);

  // Save mapping whenever it changes
  useEffect(() => {
    if (!user) return;
    localStorage.setItem(
      `finney_${user.id}_import_col_mapping`,
      JSON.stringify(mapping),
    );
  }, [mapping, user]);

  // Save actionMapping whenever it changes
  useEffect(() => {
    if (!user) return;
    localStorage.setItem(
      `finney_${user.id}_import_action_mapping`,
      JSON.stringify(actionMapping),
    );
  }, [actionMapping, user]);

  // Save importTemplates whenever it changes
  useEffect(() => {
    if (!user) return;
    localStorage.setItem(
      `finney_${user.id}_import_templates`,
      JSON.stringify(importTemplates),
    );
  }, [importTemplates, user]);

  // Save symbolResolutions whenever it changes
  useEffect(() => {
    if (!user) return;
    localStorage.setItem(
      `finney_${user.id}_ticker_resolutions`,
      JSON.stringify(symbolResolutions),
    );
  }, [symbolResolutions, user]);
  const [symbolSuggestions, setSymbolSuggestions] = useState<
    Record<string, SearchResult[]>
  >({});
  const [resolvingTickers, setResolvingTickers] = useState(false);
  const searchTimeouts = useRef<Record<string, NodeJS.Timeout>>({});

  // Preview enhancements
  const [filterTab, setFilterTab] = useState<"all" | "errors" | "duplicates">(
    "all",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [sortConfig, setSortConfig] = useState<{
    key: keyof ParsedRow;
    direction: "asc" | "desc";
  } | null>(null);
  const [importProgress, setImportProgress] = useState<number | null>(null);
  const [resolveRowIdx, setResolveRowIdx] = useState<number | null>(null);
  const [resolveData, setResolveData] = useState<Partial<ParsedRow>>({});
  const [nameConflicts, setNameConflicts] = useState<
    Record<string, { dbName: string; csvName: string; update: boolean }>
  >({});

  const accountPermissionsQuery = useAccountPermissions();
  const accountPermissions = accountPermissionsQuery.data || [];

  const hasEditAccessForAccount = (accountId: string) => {
    return hasEditAccess(accountId, user, accountPermissions);
  };

  const accountsData = useAccounts().data || [];
  const accounts = [...accountsData];

  const eligibleAccounts = useMemo(() => {
    const list = (accounts || []).filter((a) =>
      importMode === "investment"
        ? ![
            "Checking",
            "Savings",
            "Credit Card",
            "Cash",
            "Line of Credit",
            "Expenses",
          ].includes(a.type as string)
        : [
            "Checking",
            "Savings",
            "Credit Card",
            "Cash",
            "Line of Credit",
            "Expenses",
          ].includes(a.type as string),
    );
    return list.filter((a) => hasEditAccessForAccount(a.id));
  }, [accounts, importMode, accountPermissions, user]);

  const eligibleAccountOptions = useMemo(() => {
    return eligibleAccounts.map((a) => ({
      value: a.id,
      label: `${a.name} (${a.type})`,
    }));
  }, [eligibleAccounts]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const type = params.get("type");
    const acctId = params.get("account");

    if (type === "banking") {
      setLocation(
        `/import-expenses${acctId ? `?account=${encodeURIComponent(acctId)}` : ""}`,
      );
      return;
    }

    if (acctId && accountsData.length > 0) {
      const acct = accountsData.find((a) => a.id === acctId);
      if (acct) {
        const isBanking = [
          "Checking",
          "Savings",
          "Credit Card",
          "Cash",
          "Line of Credit",
          "Expenses",
        ].includes(acct.type as string);
        if (isBanking) {
          setLocation(`/import-expenses?account=${encodeURIComponent(acctId)}`);
          return;
        }
        setSelectedAccountId(acctId);
        return;
      }
    }

    if (!selectedAccountId && eligibleAccounts.length > 0) {
      setSelectedAccountId(eligibleAccounts[0].id);
    }
  }, [accountsData, eligibleAccounts, selectedAccountId, setLocation]);

  const [newlyCreatedAccount, setNewlyCreatedAccount] = useState<{
    id: string;
    name: string;
    type: string;
  } | null>(null);

  if (
    newlyCreatedAccount &&
    !accounts.find((a) => a.id === newlyCreatedAccount.id)
  ) {
    accounts.push(newlyCreatedAccount as any);
  }

  const securities = useSecurities().data || [];
  const assetCategories = useAssetCategories().data || [];
  const txTypesQuery = useTransactionTypes();
  const txTypes = txTypesQuery.data || [];
  const dynamicTxTypes = txTypes.map((t) => t.name).sort();
  const typeMap = new Map(txTypes.map((t) => [t.name.toLowerCase(), t]));

  const txTypeOptions = useMemo(
    () => dynamicTxTypes.map((t) => ({ value: t, label: t })),
    [dynamicTxTypes],
  );

  const securitySelectOptions = useMemo(() => {
    const seen = new Set<string>();
    const opts: { value: string; label: string }[] = [
      { value: "none", label: "— No Security —" },
    ];
    for (const s of securities) {
      const sym = (s.symbol || "").toUpperCase();
      if (sym && !seen.has(sym)) {
        seen.add(sym);
        opts.push({
          value: sym,
          label: `${s.symbol} — ${s.name}`,
        });
      }
    }
    return opts;
  }, [securities]);

  // All transactions for per-row duplicate detection across assigned accounts
  const allTransactions = useTransactions("all").data || [];
  const [selectedRowIndices, setSelectedRowIndices] = useState<Set<number>>(
    new Set(),
  );
  const [lastInitializedKey, setLastInitializedKey] = useState("");

  const getDaysDiff = useCallback(getDaysDiffUtils, []);

  const applySecurityToRow = useCallback(
    (row: ParsedRow, val: string): ParsedRow => {
      if (!val || val === "none" || !val.trim()) {
        return {
          ...row,
          symbol: undefined,
          securityName: undefined,
          isNewSecurity: false,
        };
      }
      const sym = val.trim().toUpperCase();
      const existing = securities.find(
        (s) => (s.symbol || "").toUpperCase() === sym,
      );
      const inferredCcy =
        (existing?.currency as "CAD" | "USD") ||
        row.currency ||
        (sym.endsWith(".TO") || sym.endsWith(".V") ? "CAD" : "USD");
      return {
        ...row,
        symbol: sym,
        securityName: existing
          ? existing.name
          : row.symbol === sym && row.securityName
            ? row.securityName
            : sym,
        isNewSecurity: !existing,
        currency: row.currency || inferredCcy,
      };
    },
    [securities],
  );

  const updatePreviewRow = useCallback(
    (originalIndex: number, updater: (r: ParsedRow) => ParsedRow) => {
      if (importSource === "csv") {
        setParsed((prev) =>
          prev.map((r) =>
            r.originalIndex === originalIndex ? updater(r) : r,
          ),
        );
      } else {
        setTddiParsedTransactions((prev) => {
          const list = prev[activeAccountTabId] || [];
          return {
            ...prev,
            [activeAccountTabId]: list.map((r) =>
              r.originalIndex === originalIndex ? updater(r) : r,
            ),
          };
        });
      }
    },
    [importSource, activeAccountTabId],
  );

  const handleBulkSetAccount = useCallback(
    (val: string) => {
      if (!val) return;
      const count = selectedRowIndices.size;
      if (importSource === "csv") {
        setParsed((prev) =>
          prev.map((r) =>
            selectedRowIndices.has(r.originalIndex)
              ? { ...r, assignedAccountId: val }
              : r,
          ),
        );
      } else {
        setTddiParsedTransactions((prev) => ({
          ...prev,
          [activeAccountTabId]: (prev[activeAccountTabId] || []).map((r) =>
            selectedRowIndices.has(r.originalIndex)
              ? { ...r, assignedAccountId: val }
              : r,
          ),
        }));
      }
      const targetAccountName =
        eligibleAccounts.find((a) => a.id === val)?.name || val;
      toast({
        title: `Bulk updated ${count} transactions`,
        description: `Assigned account: ${targetAccountName}`,
      });
    },
    [
      selectedRowIndices,
      importSource,
      activeAccountTabId,
      eligibleAccounts,
      toast,
    ],
  );

  const handleBulkSetType = useCallback(
    (val: string) => {
      if (!val) return;
      const count = selectedRowIndices.size;
      if (importSource === "csv") {
        setParsed((prev) =>
          prev.map((r) =>
            selectedRowIndices.has(r.originalIndex) ? { ...r, type: val } : r,
          ),
        );
      } else {
        setTddiParsedTransactions((prev) => ({
          ...prev,
          [activeAccountTabId]: (prev[activeAccountTabId] || []).map((r) =>
            selectedRowIndices.has(r.originalIndex) ? { ...r, type: val } : r,
          ),
        }));
      }
      toast({
        title: `Bulk updated ${count} transactions`,
        description: `Set transaction type: ${val}`,
      });
    },
    [selectedRowIndices, importSource, activeAccountTabId, toast],
  );

  const handleBulkSetSecurity = useCallback(
    (val: string) => {
      if (!val) return;
      const count = selectedRowIndices.size;
      if (importSource === "csv") {
        setParsed((prev) =>
          prev.map((r) =>
            selectedRowIndices.has(r.originalIndex)
              ? applySecurityToRow(r, val)
              : r,
          ),
        );
      } else {
        setTddiParsedTransactions((prev) => ({
          ...prev,
          [activeAccountTabId]: (prev[activeAccountTabId] || []).map((r) =>
            selectedRowIndices.has(r.originalIndex)
              ? applySecurityToRow(r, val)
              : r,
          ),
        }));
      }
      toast({
        title: `Bulk updated ${count} transactions`,
        description: `Set security: ${val === "none" ? "None" : val.toUpperCase()}`,
      });
    },
    [
      selectedRowIndices,
      importSource,
      activeAccountTabId,
      applySecurityToRow,
      toast,
    ],
  );

  const handleBulkSetCurrency = useCallback(
    (val: "CAD" | "USD") => {
      if (!val) return;
      const count = selectedRowIndices.size;
      if (importSource === "csv") {
        setParsed((prev) =>
          prev.map((r) =>
            selectedRowIndices.has(r.originalIndex)
              ? { ...r, currency: val }
              : r,
          ),
        );
      } else {
        setTddiParsedTransactions((prev) => ({
          ...prev,
          [activeAccountTabId]: (prev[activeAccountTabId] || []).map((r) =>
            selectedRowIndices.has(r.originalIndex)
              ? { ...r, currency: val }
              : r,
          ),
        }));
      }
      toast({
        title: `Bulk updated ${count} transactions`,
        description: `Set currency: ${val}`,
      });
    },
    [selectedRowIndices, importSource, activeAccountTabId, toast],
  );

  const processedRowsWithDuplicateStatus = useMemo(() => {
    if (!allTransactions.length) {
      return parsed.map((r: ParsedRow) => ({ ...r, isDuplicate: false }));
    }

    const txsByAccount = new Map<string, Transaction[]>();
    for (const t of allTransactions) {
      let list = txsByAccount.get(t.accountId);
      if (!list) {
        list = [];
        txsByAccount.set(t.accountId, list);
      }
      list.push(t);
    }

    return parsed.map((r: ParsedRow) => {
      const targetAccountId = r.assignedAccountId || selectedAccountId;
      const accountTxs = targetAccountId
        ? txsByAccount.get(targetAccountId) || []
        : [];
      if (!r.valid || !accountTxs.length) {
        return { ...r, isDuplicate: false, duplicateOf: undefined };
      }

      const resolvedSym = r.symbol
        ? (symbolResolutions[r.symbol] || r.symbol).toUpperCase()
        : undefined;
      const sec = resolvedSym
        ? securities.find((s) => s.symbol.toUpperCase() === resolvedSym)
        : undefined;
      const secId = sec?.id || null;

      const mappedType = r.type ? actionMapping[r.type] || r.type : "Buy";

      const dup = accountTxs.find((t) => {
        // Date within 5 days
        const days = getDaysDiff(t.date, r.date || "");
        if (days > 5.05) return false;

        // Type match (case-insensitive)
        if (t.type.toLowerCase() !== mappedType.toLowerCase()) return false;

        // Security symbol match (or security name fuzzy match)
        const tSec = securities.find((s) => s.id === t.securityId);
        const secMatches =
          (t.securityId && secId && t.securityId === secId) ||
          (tSec && resolvedSym && tSec.symbol.toUpperCase() === resolvedSym) ||
          (!t.securityId && !secId);

        if (!secMatches && tSec && r.symbol) {
          const sim = calculateFuzzySimilarity(
            tSec.name || tSec.symbol,
            r.symbol,
          );
          if (sim.score < 0.85) return false;
        } else if (!secMatches) {
          return false;
        }

        // Shares quantity match (within epsilon)
        const tShares = t.shares || 0;
        const rShares = r.shares || 0;
        if (Math.abs(tShares - rShares) > 0.0001) return false;

        // Amount match (within $0.05 or exact)
        const amountDiff = Math.abs(Math.abs(t.amount) - Math.abs(r.amount));
        if (amountDiff > 0.05) return false;

        return true;
      });

      return {
        ...r,
        isDuplicate: !!dup,
        duplicateOf: dup
          ? `${dup.date} - ${dup.type} ${dup.shares || 0} shares (${dup.amount})`
          : undefined,
      };
    });
  }, [
    parsed,
    selectedAccountId,
    allTransactions,
    symbolResolutions,
    securities,
    actionMapping,
    getDaysDiff,
  ]);

  // Sync selection state defaults
  useEffect(() => {
    const currentKey = `${importSessionCount}-${selectedAccountId}`;
    if (currentKey !== lastInitializedKey) {
      const initialSelected = new Set<number>();
      processedRowsWithDuplicateStatus.forEach((r: ParsedRow) => {
        if (r.valid) {
          initialSelected.add(r.originalIndex);
        }
      });
      setSelectedRowIndices(initialSelected);
      setLastInitializedKey(currentKey);
      setPreviewPage(0);
    }
  }, [
    processedRowsWithDuplicateStatus,
    selectedAccountId,
    lastInitializedKey,
    importSessionCount,
  ]);

  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [newPortName, setNewPortName] = useState("");
  const [newAccName, setNewAccName] = useState("");
  const [newAccType, setNewAccType] = useState("RRSP");
  const [newAccCurrency, setNewAccCurrency] = useState("CAD");

  async function handleCreatePortfolioAndAccount() {
    if (!newPortName.trim() || !newAccName.trim()) return;
    const portId = generateId();
    const accId = generateId();
    await db.portfolios.add({
      id: portId,
      name: newPortName,
      baseCurrency: "CAD",
      createdAt: new Date().toISOString(),
    });
    await db.accounts.add({
      id: accId,
      portfolioId: portId,
      name: newAccName,
      type: newAccType,
      currency: newAccCurrency,
      institution: "",
      createdAt: new Date().toISOString(),
    });
    setNewlyCreatedAccount({ id: accId, name: newAccName, type: newAccType });
    setSelectedAccountId(accId);
    setShowCreateDialog(false);
    toast({ title: "Portfolio and Account created!" });
  }

  async function handleFile(file: File) {
    if (!selectedAccountId) {
      toast({
        title: "Account required",
        description:
          "Please select a portfolio/account before uploading your CSV.",
        variant: "destructive",
      });
      return;
    }
    try {
      const { headers: h, rows } = await parseCSV(file);
      setImportSessionCount((c) => c + 1);
      setHeaders(h);
      setRawRows(rows);
      // Auto-map based on common header names
      const autoMap: Record<string, string> = {};
      for (const field of APP_FIELDS) {
        const patterns: Record<string, string[]> = {
          date: ["date", "trade date", "settlement date", "transaction date"],
          type: ["type", "transaction type", "activity", "action"],
          amount: ["amount", "total", "net amount", "value"],
          account: ["account", "account name", "portfolio"],
          symbol: ["ticker", "symbol"],
          securityName: ["security", "name", "description", "fund"],
          shares: ["shares", "units", "quantity", "qty"],
          price: ["price", "unit price", "price per share"],
          commission: ["commission", "fee", "fees", "charges"],
          currency: ["currency", "ccy"],
          notes: ["notes", "description", "memo", "comment"],
          classification: [
            "classification",
            "income type",
            "distribution type",
          ],
          splitRatio: ["split", "ratio"],
        };
        const matches = patterns[field.key] || [field.key];
        for (const hdr of h) {
          if (matches.some((m) => hdr.toLowerCase().includes(m))) {
            autoMap[field.key] = hdr;
            break;
          }
        }
      }
      const savedMappingStr = user
        ? localStorage.getItem(`finney_${user.id}_import_col_mapping`) ||
          localStorage.getItem("finney_import_col_mapping")
        : localStorage.getItem("finney_import_col_mapping");
      let savedMapping: Record<string, string> = {};
      try {
        if (savedMappingStr) savedMapping = JSON.parse(savedMappingStr);
      } catch (e) {}

      const finalMap = { ...autoMap };
      for (const key of Object.keys(savedMapping)) {
        if (savedMapping[key] && h.includes(savedMapping[key])) {
          finalMap[key] = savedMapping[key];
        }
      }
      setMapping(finalMap);
      setStep("map");
    } catch {
      toast({ title: "Error parsing CSV", variant: "destructive" });
    }
  }

  function handleLoadTemplate(name: string) {
    if (!importTemplates[name]) return;
    setMapping(importTemplates[name].colMapping || {});
    setActionMapping(importTemplates[name].actionMapping || {});
    toast({ title: `Loaded template: ${name}` });
  }

  function handleSaveTemplate() {
    if (!templateNameForm.trim()) return;
    setImportTemplates((prev) => ({
      ...prev,
      [templateNameForm]: { colMapping: mapping, actionMapping: actionMapping },
    }));
    setShowSaveTemplateDialog(false);
    toast({ title: "Template saved" });
  }

  async function runTddiScan() {
    if (!pdfDirectory.trim()) {
      toast({ title: "Directory path required", variant: "destructive" });
      return;
    }
    setIsScanning(true);
    setScanLogs([]);
    setScannedStatements([]);
    try {
      const response = await fetch(`/api/finance/import-tddi/process`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("finney_token")}`,
        },
        body: JSON.stringify({ directory: pdfDirectory.trim() }),
      });

      if (!response.ok) {
        const errJson = await response.json();
        throw new Error(errJson.error || "Failed to start scanning");
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error("No stream reader available");

      const decoder = new TextDecoder();
      let buffer = "";
      const statements: any[] = [];

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const data = JSON.parse(line);
            if (data.status === "processing") {
              setScanLogs((prev) => [
                ...prev,
                `[Processing] Parsing ${data.filename}...`,
              ]);
            } else if (data.status === "completed") {
              let autoAccountId = "";
              if (data.accountNumber) {
                const found = accounts.find(
                  (a) =>
                    a.name
                      .replace(/[^a-zA-Z0-9]/g, "")
                      .toLowerCase()
                      .includes(data.accountNumber.toLowerCase()) ||
                    (a.institution &&
                      a.institution
                        .toLowerCase()
                        .includes(data.accountNumber.toLowerCase())),
                );
                if (found) {
                  autoAccountId = found.id;
                }
              }
              if (!autoAccountId && accounts.length > 0) {
                const investAccs = accounts.filter(
                  (a) =>
                    ![
                      "Checking",
                      "Savings",
                      "Credit Card",
                      "Cash",
                      "Line of Credit",
                      "Expenses",
                    ].includes(a.type as string),
                );
                if (investAccs.length === 1) {
                  autoAccountId = investAccs[0].id;
                }
              }

              statements.push({
                ...data,
                associatedAccountId: autoAccountId,
                selected: true,
              });
              setScanLogs((prev) => [
                ...prev,
                `[Success] Extracted ${data.transactions.length} transactions from ${data.filename} (Acct: ${data.accountNumber || "Unknown"}, Year: ${data.year || "Unknown"}).`,
              ]);
            } else if (data.status === "error") {
              setScanLogs((prev) => [
                ...prev,
                `[Error] Failed parsing ${data.filename || ""}: ${data.error}`,
              ]);
            } else if (data.status === "done") {
              setScanLogs((prev) => [
                ...prev,
                `[Done] Completed processing all PDFs.`,
              ]);
            }
          } catch (e) {
            setScanLogs((prev) => [...prev, line]);
          }
        }
      }

      setScannedStatements(statements);
      if (statements.length > 0) {
        toast({
          title: `Scanned ${statements.length} statements successfully`,
        });
        setStep("associate");
      } else {
        toast({
          title: "No statements parsed successfully",
          variant: "destructive",
        });
      }
    } catch (err: any) {
      toast({ title: "Error: " + err.message, variant: "destructive" });
      setScanLogs((prev) => [...prev, `[Exception] ${err.message}`]);
    } finally {
      setIsScanning(false);
    }
  }

  async function loadTddiPreview() {
    setImporting(true);
    try {
      const map: Record<string, Transaction[]> = {};
      for (const stmt of scannedStatements) {
        if (
          stmt.selected &&
          stmt.associatedAccountId &&
          !map[stmt.associatedAccountId]
        ) {
          const txs = await apiFetch(
            `/finance/accounts/${stmt.associatedAccountId}/transactions`,
          );
          map[stmt.associatedAccountId] = txs;
        }
      }
      setExistingTransactionsMap(map);

      const initialParsed: Record<string, ParsedRow[]> = {};
      let globalIndex = 0;
      const secBySymbol = new Map(
        (securities || []).map((s) => [s.symbol.toUpperCase(), s]),
      );

      scannedStatements.forEach((stmt) => {
        if (!stmt.selected || !stmt.associatedAccountId) return;
        const accId = stmt.associatedAccountId;
        if (!initialParsed[accId]) {
          initialParsed[accId] = [];
        }

        stmt.transactions.forEach((tx: any) => {
          globalIndex++;
          const date = tx.date;
          const rawType = tx.activity;

          let typeStr = rawType;
          if (rawType === "ReInvDiv") typeStr = "Reinvested Dividend";
          else if (rawType === "Div") typeStr = "Dividend";
          else if (rawType === "IntInc") typeStr = "Interest";
          else if (rawType === "Cash") {
            typeStr = tx.amount >= 0 ? "Contribution" : "Withdrawal";
          }

          const symbol = tx.description
            ? tx.description.trim().toUpperCase()
            : "";
          const isSecurityTx = [
            "Buy",
            "Sell",
            "Dividend",
            "Reinvested Dividend",
            "Return of Capital",
            "Capital Gain Distribution",
            "Stock Lending",
          ].includes(typeStr);

          let securityName = "";
          if (symbol) {
            const sec = secBySymbol.get(symbol);
            if (sec) {
              securityName = sec.name;
            }
          }

          const amount = Math.abs(tx.amount || 0);
          const shares = tx.quantity || undefined;
          const price = tx.price || undefined;
          const commission = tx.commission || undefined;

          let error: string | undefined;
          if (!date) error = "Invalid date";
          if (!amount && amount !== 0) error = "Invalid amount";

          const row: ParsedRow = {
            originalIndex: globalIndex,
            date,
            type: typeStr,
            amount,
            assignedAccountId: accId,
            symbol: isSecurityTx ? symbol : undefined,
            securityName: isSecurityTx ? securityName : undefined,
            shares,
            price,
            commission,
            currency: "CAD",
            valid: !error,
            error,
          };

          initialParsed[accId].push(row);
        });
      });

      const finalParsed: Record<string, ParsedRow[]> = {};
      const uniqueAccIds = Object.keys(initialParsed);

      uniqueAccIds.forEach((accId) => {
        const rows = initialParsed[accId];
        const accTxs = map[accId] || [];

        const amountMap = new Map<number, Transaction[]>();
        accTxs.forEach((t) => {
          const key = Math.abs(t.amount);
          let list = amountMap.get(key);
          if (!list) {
            list = [];
            amountMap.set(key, list);
          }
          list.push(t);
        });

        finalParsed[accId] = rows.map((r) => {
          if (!r.valid) return { ...r, isDuplicate: false };

          const resolvedSym = r.symbol ? r.symbol.toUpperCase() : undefined;
          const sec = resolvedSym
            ? securities.find((s) => s.symbol.toUpperCase() === resolvedSym)
            : undefined;
          const secId = sec?.id || null;

          const dup = accTxs.find((t: Transaction) => {
            const days = getDaysDiff(t.date, r.date || "");
            if (days > 3.05) return false;
            if (t.type.toLowerCase() !== r.type.toLowerCase()) return false;

            const tSec = securities.find((s) => s.id === t.securityId);
            const secMatches =
              (t.securityId && secId && t.securityId === secId) ||
              (tSec &&
                resolvedSym &&
                tSec.symbol.toUpperCase() === resolvedSym) ||
              (!t.securityId && !secId);

            if (!secMatches && tSec && r.symbol) {
              const sim = calculateFuzzySimilarity(
                tSec.name || tSec.symbol,
                r.symbol,
              );
              if (sim.score < 0.85) return false;
            } else if (!secMatches) {
              return false;
            }

            const tShares = t.shares || 0;
            const rShares = r.shares || 0;
            if (Math.abs(tShares - rShares) > 0.0001) return false;

            const amountDiff = Math.abs(
              Math.abs(t.amount) - Math.abs(r.amount),
            );
            if (amountDiff > 0.05) return false;

            return true;
          });

          return {
            ...r,
            isDuplicate: !!dup,
            duplicateOf: dup
              ? `${dup.date} - ${dup.type} ${dup.shares || 0} shares (${dup.amount})`
              : undefined,
          };
        });
      });

      setTddiParsedTransactions(finalParsed);

      const initialSelected = new Set<number>();
      Object.keys(finalParsed).forEach((accId) => {
        finalParsed[accId].forEach((r) => {
          if (r.valid) {
            initialSelected.add(r.originalIndex);
          }
        });
      });
      setSelectedRowIndices(initialSelected);

      if (uniqueAccIds.length > 0) {
        setActiveAccountTabId(uniqueAccIds[0]);
      }

      setStep("preview");
    } catch (err: any) {
      console.error(err);
      toast({
        title: "Error loading preview",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setImporting(false);
    }
  }

  async function doTddiImport(targetAccountId?: string) {
    try {
      setImporting(true);
      setImportProgress(0);
      await new Promise((r) => setTimeout(r, 10));

      const secBySymbol = new Map(
        (securities || []).map((s) => [s.symbol.toUpperCase(), s]),
      );
      const accountsToImport = targetAccountId
        ? [targetAccountId]
        : uniqueAssociatedAccountIds;
      const allRowsToImport: { accountId: string; row: ParsedRow }[] = [];

      accountsToImport.forEach((accId) => {
        const rows = tddiParsedTransactions[accId] || [];
        rows.forEach((r) => {
          if (r.valid && selectedRowIndices.has(r.originalIndex)) {
            allRowsToImport.push({ accountId: accId, row: r });
          }
        });
      });

      if (allRowsToImport.length === 0) {
        toast({
          title: "No transactions selected for import",
          variant: "destructive",
        });
        setImporting(false);
        return;
      }

      const missingSymbols = new Map<
        string,
        { name: string; currency?: "CAD" | "USD" }
      >();
      allRowsToImport.forEach(({ row: r }) => {
        if (r.symbol && !secBySymbol.has(r.symbol)) {
          if (!missingSymbols.has(r.symbol) || r.securityName) {
            missingSymbols.set(r.symbol, {
              name: r.securityName || "",
              currency: r.currency,
            });
          }
        }
      });

      const newSecs: any[] = [];
      for (const [symbol, info] of Array.from(missingSymbols.entries())) {
        const isSynthetic = /_S\d{4}$/.test(symbol);
        let finalName = info.name;
        if (!finalName) {
          finalName = isSynthetic
            ? `Synthetic Security (${symbol})`
            : `${symbol} (Auto-added)`;
        }
        const secType = isSynthetic ? ("Other" as const) : ("Stock" as const);
        const inferredCurrency =
          info.currency ||
          (symbol &&
          typeof symbol === "string" &&
          (symbol.endsWith(".TO") || symbol.endsWith(".V"))
            ? "CAD"
            : "USD");

        const newSec = {
          id: generateId(),
          symbol,
          name: finalName,
          currency: inferredCurrency,
          type: secType,
          assetClass: "Equity" as const,
          assetAllocations: inferAssetAllocations(
            symbol,
            secType,
            assetCategories,
          ),
          exchange: isSynthetic ? "None" : "Unknown",
          createdAt: new Date().toISOString(),
        };
        newSecs.push(newSec);
        secBySymbol.set(symbol, newSec as any);
      }

      if (newSecs.length > 0) {
        await db.securities.bulkAdd(newSecs);
      }

      const txs: any[] = allRowsToImport.map(({ accountId, row: r }) => {
        const sec = r.symbol ? secBySymbol.get(r.symbol) : undefined;
        const resolvedAccountId = r.assignedAccountId || accountId;
        return {
          id: generateId(),
          accountId: resolvedAccountId,
          securityId: sec?.id || null,
          date: r.date!,
          type: r.type,
          shares: r.shares ?? null,
          pricePerShare: r.price ?? null,
          amount: r.amount,
          commission: r.commission ?? null,
          currency: r.currency || sec?.currency || "CAD",
          targetCurrency: r.targetCurrency || null,
          targetAmount: r.targetAmount || null,
          description: r.notes || null,
          approved: true,
          createdAt: new Date().toISOString(),
          status: "imported",
        };
      });

      const chunkSize = 250;
      for (let i = 0; i < txs.length; i += chunkSize) {
        const chunk = txs.slice(i, i + chunkSize);
        await db.transactions.bulkAdd(chunk);
        setImportProgress(Math.round(((i + chunk.length) / txs.length) * 100));
        await new Promise((r) => setTimeout(r, 10));
      }

      const affectedAccounts = Array.from(
        new Set(txs.map((t) => t.accountId).filter(Boolean)),
      );

      for (const accId of affectedAccounts) {
        try {
          await apiFetch(`/finance/accounts/${accId}/recalculate-holdings`, {
            method: "POST",
          });
        } catch (err) {
          console.error(
            `Holdings recalculation failed for account ${accId}:`,
            err,
          );
        }
      }

      queryClient
        .invalidateQueries({ queryKey: ["securities"] })
        .catch(console.error);
      queryClient
        .invalidateQueries({ queryKey: ["transactions"] })
        .catch(console.error);
      queryClient
        .invalidateQueries({ queryKey: ["holdings"] })
        .catch(console.error);
      queryClient
        .invalidateQueries({ queryKey: ["accounts"] })
        .catch(console.error);

      setImporting(false);
      setImportProgress(null);
      setStep("done");
      toast({
        title: `Imported ${txs.length} transactions across ${affectedAccounts.length} accounts`,
      });
    } catch (err: any) {
      console.error("Import failed", err);
      toast({
        title: "Import failed",
        description: err.message || "An error occurred during import",
        variant: "destructive",
      });
      setImporting(false);
      setImportProgress(null);
    }
  }

  function handleTabChange(val: string) {
    setActiveAccountTabId(val);
    setPreviewPage(0);
    setFilterTab("all");
  }

  const onDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) await handleFile(file);
  }, []);

  function buildActionMapping() {
    if (!mapping.type) {
      setStep("preview");
      buildPreview();
      return;
    }
    const uniqueActions = new Set<string>();
    rawRows.forEach((r) => {
      const v = r[mapping.type]?.trim();
      if (v) uniqueActions.add(v);
    });

    if (uniqueActions.size === 0) {
      prepareTickers();
      return;
    }

    const currentMapping = { ...actionMapping };
    uniqueActions.forEach((action) => {
      if (!currentMapping[action]) {
        const matched = dynamicTxTypes.find(
          (t) => t.toLowerCase() === action.toLowerCase(),
        );
        currentMapping[action] = matched || "";
      }
    });
    setActionMapping(currentMapping);
    setStep("map-actions");
  }

  async function prepareTickers() {
    if (!mapping.securityName) {
      buildPreview();
      return;
    }
    const missing = new Set<string>();
    rawRows.forEach((r) => {
      const typeRaw = (mapping.type ? r[mapping.type] : "").trim();
      const typeStr = actionMapping[typeRaw] || typeRaw || "Buy";
      const isSecurityTx = [
        "Buy",
        "Sell",
        "Dividend",
        "Reinvested Dividend",
        "Return of Capital",
        "Capital Gain Distribution",
        "Stock Lending",
      ].includes(typeStr);

      const symbol = mapping.symbol ? r[mapping.symbol]?.trim() : "";
      const secName = r[mapping.securityName]?.trim();

      if (isSecurityTx && !symbol && secName) {
        missing.add(secName);
      }
    });

    if (missing.size === 0) {
      buildPreview();
      return;
    }

    setStep("resolve-symbols");
    setResolvingTickers(true);
    const suggestions: Record<string, SearchResult[]> = {};
    const resolutions: Record<string, string> = {};

    for (const name of missing) {
      const cleanName = name.toLowerCase().trim();
      const localMatch = securities.find((s) => {
        if (!s.name) return false;
        const dbName = s.name.toLowerCase().trim();
        return (
          dbName === cleanName ||
          dbName.includes(cleanName) ||
          cleanName.includes(dbName)
        );
      });

      let results: SearchResult[] = [];
      if (localMatch) {
        results.push({
          symbol: localMatch.symbol,
          shortname: localMatch.name,
          exchange: localMatch.exchange || "Local",
          type: localMatch.type || "Stock",
        });
      }

      try {
        const yahooResults = await searchSymbols(name);
        for (const yr of yahooResults) {
          if (!results.some((r) => r.symbol === yr.symbol)) {
            results.push(yr);
          }
        }
      } catch (err) {
        console.error("Yahoo search failed for:", name, err);
      }

      suggestions[name] = results;
      resolutions[name] = results.length > 0 ? results[0].symbol : "";
    }

    setSymbolSuggestions(suggestions);
    setSymbolResolutions(resolutions);
    setResolvingTickers(false);
  }

  function handleCustomTickerChange(name: string, value: string) {
    setSymbolResolutions((m) => ({ ...m, [name]: value.toUpperCase() }));
    if (searchTimeouts.current[name])
      clearTimeout(searchTimeouts.current[name]);
    if (value.length >= 2) {
      const timer = setTimeout(async () => {
        try {
          const localMatches = securities
            .filter(
              (s) =>
                (s.symbol &&
                  s.symbol.toLowerCase().includes(value.toLowerCase())) ||
                (s.name && s.name.toLowerCase().includes(value.toLowerCase())),
            )
            .slice(0, 3)
            .map((s) => ({
              symbol: s.symbol,
              shortname: s.name,
              exchange: s.exchange || "Local",
              type: s.type,
            }));

          const res = await searchSymbols(value);
          const combined: SearchResult[] = [...localMatches];
          for (const r of res) {
            if (!combined.some((c) => c.symbol === r.symbol)) combined.push(r);
          }
          setSymbolSuggestions((m) => ({ ...m, [name]: combined.slice(0, 6) }));
        } catch (err) {
          console.error("Search failed:", err);
        }
      }, 400);
      searchTimeouts.current[name] = timer as any;
    }
  }

  function buildPreview() {
    const secBySymbol = new Map(
      (securities || []).map((s) => [
        ((s as any).symbol || (s as any).symbol).toUpperCase(),
        s,
      ]),
    );
    const rows: ParsedRow[] = rawRows.map((r, i) => {
      const dateRaw = mapping.date ? r[mapping.date] : "";
      const date = parseDate(dateRaw);
      const rawType = (mapping.type ? r[mapping.type] : "").trim();
      const typeStrOriginal = actionMapping[rawType] || rawType || "Buy";

      const amountRawStr = (mapping.amount ? r[mapping.amount] : "0")
        .trim()
        .replace(/[$, ]/g, "");
      let isNegative = false;
      let cleanAmountStr = amountRawStr;
      if (cleanAmountStr.startsWith("(") && cleanAmountStr.endsWith(")")) {
        isNegative = true;
        cleanAmountStr = cleanAmountStr.substring(1, cleanAmountStr.length - 1);
      } else if (cleanAmountStr.startsWith("-")) {
        isNegative = true;
        cleanAmountStr = cleanAmountStr.substring(1);
      }
      const amountRaw =
        (parseFloat(cleanAmountStr) || 0) * (isNegative ? -1 : 1);
      let typeStr = typeStrOriginal;
      let symbol = mapping.symbol
        ? r[mapping.symbol]?.trim().toUpperCase()
        : undefined;
      const secName = mapping.securityName
        ? r[mapping.securityName]?.trim()
        : undefined;

      if (!symbol && secName && symbolResolutions[secName]) {
        symbol = symbolResolutions[secName].toUpperCase();
      }

      if (!symbol && secName) {
        let hash = 0;
        for (let j = 0; j < secName.length; j++)
          hash = (Math.imul(31, hash) + secName.charCodeAt(j)) | 0;
        const words = secName.trim().split(/\s+/);
        let acronym = "";
        if (words.length >= 2) {
          acronym = words
            .map((w) => w[0])
            .join("")
            .replace(/[^A-Za-z0-9]/g, "")
            .toUpperCase();
          if (acronym.length > 4) acronym = acronym.substring(0, 4);
        }
        if (acronym.length < 2) {
          acronym = secName
            .replace(/[^A-Za-z0-9]/g, "")
            .substring(0, 3)
            .toUpperCase();
        }
        symbol = `${acronym}_S${Math.abs(hash).toString().substring(0, 4)}`;
      }
      const isNewSecurity = symbol ? !secBySymbol.has(symbol) : false;
      const sharesStr = mapping.shares
        ? r[mapping.shares]?.toString().replace(/[$,\s]/g, "")
        : "";
      const shares = sharesStr ? parseFloat(sharesStr) : undefined;
      const priceStr = mapping.price
        ? r[mapping.price]?.toString().replace(/[$,\s]/g, "")
        : "";
      const price = priceStr ? parseFloat(priceStr) : undefined;
      const commission = mapping.commission
        ? parseFloat(r[mapping.commission]?.replace(/[$,]/g, "")) || undefined
        : undefined;
      const accountRaw = mapping.account ? r[mapping.account]?.trim() : "";
      const matchedAccount = accountRaw
        ? eligibleAccounts.find(
            (a) =>
              a.id === accountRaw ||
              a.name.toLowerCase() === accountRaw.toLowerCase(),
          )
        : undefined;
      const assignedAccountId =
        matchedAccount?.id || selectedAccountId || undefined;
      const existingSec = symbol ? secBySymbol.get(symbol) : undefined;
      const rawCurrency = mapping.currency
        ? r[mapping.currency]?.trim().toUpperCase()
        : undefined;
      const currency =
        rawCurrency === "CAD" || rawCurrency === "USD"
          ? rawCurrency
          : (existingSec?.currency as "CAD" | "USD") ||
            (eligibleAccounts.find((a) => a.id === assignedAccountId)
              ?.currency as "CAD" | "USD") ||
            "CAD";
      const targetCurrency = mapping.targetCurrency
        ? r[mapping.targetCurrency]?.trim().toUpperCase()
        : undefined;
      const targetAmountStr = mapping.targetAmount
        ? r[mapping.targetAmount]?.replace(/[$,]/g, "")
        : undefined;
      const targetAmount = targetAmountStr
        ? parseFloat(targetAmountStr)
        : undefined;
      const notes = mapping.notes ? r[mapping.notes] : undefined;
      const classification = mapping.classification
        ? r[mapping.classification]
        : undefined;
      const splitRatio = mapping.splitRatio
        ? parseFloat(r[mapping.splitRatio]) || undefined
        : undefined;

      if (autoMapCash && !symbol && amountRaw !== 0) {
        if (
          !rawType ||
          !actionMapping[rawType] ||
          actionMapping[rawType] === "Cash" ||
          typeStrOriginal === "Cash"
        ) {
          typeStr = amountRaw < 0 ? "Withdrawal" : "Contribution";
        }
      }

      let error: string | undefined;
      if (!date) error = `Row ${i + 1}: Invalid date "${dateRaw}"`;
      if (!amountRaw && amountRaw !== 0) error = `Row ${i + 1}: Invalid amount`;

      let finalAmount = Math.abs(amountRaw);
      if (commissionIncludedInAmount && commission) {
        const tDef = typeMap.get(typeStr.toLowerCase());
        if (tDef) {
          if (tDef.cashImpact === "decrease" || tDef.cashImpact === "none") {
            finalAmount = finalAmount - commission; // Deduct commission from amount since it was already factored into the raw amount
          } else if (tDef.cashImpact === "increase") {
            finalAmount += commission;
          }
        } else if (
          typeStr === "currency_conversion" ||
          typeStr.toLowerCase() === "currency conversion"
        ) {
          finalAmount = finalAmount - commission;
        }
      }

      return {
        originalIndex: i + 2,
        date,
        type: typeStr,
        amount: finalAmount,
        assignedAccountId,
        symbol,
        securityName: secName || existingSec?.name,
        shares,
        price,
        commission,
        currency: currency as "CAD" | "USD" | undefined,
        targetCurrency: targetCurrency as "CAD" | "USD" | undefined,
        targetAmount,
        notes,
        classification,
        splitRatio,
        valid: !error,
        error,
        isNewSecurity,
      };
    });

    // Check for name conflicts
    const conflicts: Record<
      string,
      { dbName: string; csvName: string; update: boolean }
    > = {};
    rows.forEach((r) => {
      if (r.symbol && r.securityName && !r.isNewSecurity) {
        const existing = secBySymbol.get(r.symbol);
        if (existing && existing.name !== r.securityName) {
          // Normalize names to avoid trivial conflicts
          const existingNorm = existing.name
            .toLowerCase()
            .trim()
            .replace(/inc\.?|corp\.?|ltd\.?|co\.?/g, "")
            .trim();
          const newNorm = r.securityName
            .toLowerCase()
            .trim()
            .replace(/inc\.?|corp\.?|ltd\.?|co\.?/g, "")
            .trim();
          if (
            existingNorm !== newNorm &&
            !existing.name.includes("(Auto-added)")
          ) {
            if (!conflicts[r.symbol]) {
              conflicts[r.symbol] = {
                dbName: existing.name,
                csvName: r.securityName,
                update: false,
              };
            }
          } else if (existing.name.includes("(Auto-added)")) {
            // Automatically update if the existing name is just an auto-added placeholder
            conflicts[r.symbol] = {
              dbName: existing.name,
              csvName: r.securityName,
              update: true,
            };
          }
        }
      }
    });
    setNameConflicts(conflicts);

    setParsed(rows);
    setStep("preview");
  }

  async function doImport() {
    const validRows = processedRowsWithDuplicateStatus.filter(
      (r: ParsedRow) => r.valid && selectedRowIndices.has(r.originalIndex),
    );
    if (
      validRows.some((r: ParsedRow) => !(r.assignedAccountId || selectedAccountId))
    ) {
      toast({
        title: "Please assign an account to all selected transactions",
        variant: "destructive",
      });
      return;
    }
    try {
      setImporting(true);
      setImportProgress(0);
      await new Promise((r) => setTimeout(r, 10)); // Force render before blocking

      const secBySymbol = new Map(
        (securities || []).map((s) => [
          ((s as any).symbol || (s as any).symbol).toUpperCase(),
          s,
        ]),
      );

      const missingSymbols = new Map<
        string,
        { name: string; currency?: "CAD" | "USD" }
      >(); // ticker -> info
      validRows.forEach((r: ParsedRow) => {
        if (r.symbol && !secBySymbol.has(r.symbol)) {
          if (!missingSymbols.has(r.symbol) || r.securityName) {
            missingSymbols.set(r.symbol, {
              name: r.securityName || "",
              currency: r.currency,
            });
          }
        }
      });

      const newSecs: any[] = [];
      for (const [symbol, info] of Array.from(missingSymbols.entries())) {
        const isSynthetic = /_S\d{4}$/.test(symbol);
        let finalName = info.name;
        if (!finalName) {
          finalName = isSynthetic
            ? `Synthetic Security (${symbol})`
            : `${symbol} (Auto-added)`;
        }
        const secType = isSynthetic ? ("Other" as const) : ("Stock" as const);

        // Infer currency: use CSV currency if present, otherwise check for CAD exchange suffixes, else default to USD
        const inferredCurrency =
          info.currency ||
          (symbol &&
          typeof symbol === "string" &&
          (symbol.endsWith(".TO") || symbol.endsWith(".V"))
            ? "CAD"
            : "USD");

        const newSec = {
          id: generateId(),
          symbol,
          name: finalName,
          currency: inferredCurrency,
          type: secType,
          assetClass: "Equity" as const,
          assetAllocations: inferAssetAllocations(
            symbol,
            secType,
            assetCategories,
          ),
          exchange: isSynthetic ? "None" : "Unknown",
          createdAt: new Date().toISOString(),
        };
        newSecs.push(newSec);
        secBySymbol.set(symbol, newSec as any);
      }

      if (newSecs.length > 0) {
        await db.securities.bulkAdd(newSecs);
      }

      // Process name updates
      for (const [symbol, conflict] of Object.entries(nameConflicts)) {
        if (conflict.update) {
          const sec = secBySymbol.get(symbol);
          if (sec) {
            await db.securities.update(sec.id, { name: conflict.csvName });
            sec.name = conflict.csvName; // update in memory for transactions
          }
        }
      }

      const txs: Transaction[] = validRows.map((r: ParsedRow) => {
        const sec = r.symbol ? secBySymbol.get(r.symbol) : undefined;
        const type = r.type ? actionMapping[r.type] || r.type : "Buy";
        const targetAccountId = (r.assignedAccountId || selectedAccountId)!;
        return {
          id: generateId(),
          accountId: targetAccountId,
          securityId: sec?.id || null,
          date: r.date!,
          type,
          shares: r.shares ?? null,
          pricePerShare: r.price ?? null,
          amount: r.amount!,
          commission: r.commission ?? null,
          currency: r.currency || sec?.currency || "CAD",
          targetCurrency: r.targetCurrency || null,
          targetAmount: r.targetAmount || null,
          description: r.notes || null,
          distributionClassification:
            (r.classification as Transaction["distributionClassification"]) ||
            null,
          splitRatio: r.splitRatio ?? null,
          approved: true,
          createdAt: new Date().toISOString(),
          status: "imported",
        } as any;
      });

      const chunkSize = 250;
      for (let i = 0; i < txs.length; i += chunkSize) {
        const chunk = txs.slice(i, i + chunkSize);
        await db.transactions.bulkAdd(chunk);
        setImportProgress(Math.round(((i + chunk.length) / txs.length) * 100));
        await new Promise((r) => setTimeout(r, 10));
      }

      const affectedAccountIds = Array.from(
        new Set(txs.map((t) => t.accountId).filter(Boolean)),
      );

      // Recalculate holdings and invalidate queries in the background to avoid blocking the UI transition to 'done'
      Promise.all(
        affectedAccountIds.map((accId) =>
          apiFetch(`/finance/accounts/${accId}/recalculate-holdings`, {
            method: "POST",
          }),
        ),
      )
        .then(() => {
          queryClient
            .invalidateQueries({ queryKey: ["securities"] })
            .catch(console.error);
          queryClient
            .invalidateQueries({ queryKey: ["transactions"] })
            .catch(console.error);
          queryClient
            .invalidateQueries({ queryKey: ["holdings"] })
            .catch(console.error);
          queryClient
            .invalidateQueries({ queryKey: ["accounts"] })
            .catch(console.error);
        })
        .catch((err) => {
          console.error("Holdings recalculation failed:", err);
        });

      setImporting(false);
      setImportProgress(null);
      setStep("done");
      toast({ title: `Imported ${txs.length} transactions` });
    } catch (err: any) {
      console.error("Import failed", err);
      toast({
        title: "Import failed",
        description: err.message || "An error occurred during import",
        variant: "destructive",
      });
      setImporting(false);
      setImportProgress(null);
    }
  }

  const STEPS = useMemo(() => {
    if (importSource === "csv") {
      return [
        { key: "upload", label: "Upload" },
        { key: "map", label: "Map Columns" },
        { key: "map-actions", label: "Map Actions" },
        { key: "resolve-symbols", label: "Resolve Tickers" },
        { key: "preview", label: "Preview" },
        { key: "done", label: "Complete" },
      ];
    } else {
      return [
        { key: "upload", label: "Scan statements" },
        { key: "associate", label: "Associate Accounts" },
        { key: "preview", label: "Preview" },
        { key: "done", label: "Complete" },
      ];
    }
  }, [importSource]);

  const uniqueAssociatedAccountIds = useMemo(() => {
    const ids = new Set<string>();
    scannedStatements.forEach((s) => {
      if (s.selected && s.associatedAccountId) {
        ids.add(s.associatedAccountId);
      }
    });
    return Array.from(ids);
  }, [scannedStatements]);

  const searchedParsed = useMemo(() => {
    let rows = [...processedRowsWithDuplicateStatus];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      rows = rows.filter((r) => {
        const symbolMatch = r.symbol?.toLowerCase().includes(q) || false;
        const securityMatch =
          r.securityName?.toLowerCase().includes(q) || false;
        const typeMatch = r.type?.toLowerCase().includes(q) || false;
        const amountMatch = r.amount?.toString().includes(q) || false;
        const dateMatch = r.date?.toLowerCase().includes(q) || false;
        const sharesMatch = r.shares?.toString().includes(q) || false;
        return (
          symbolMatch ||
          securityMatch ||
          typeMatch ||
          amountMatch ||
          dateMatch ||
          sharesMatch
        );
      });
    }
    return rows;
  }, [processedRowsWithDuplicateStatus, searchQuery]);

  const sortedParsed = useMemo(() => {
    const sorted = [...searchedParsed];
    if (!sortConfig) return sorted;
    const { key, direction } = sortConfig;
    sorted.sort((a, b) => {
      let valA = a[key] as any;
      let valB = b[key] as any;

      if (typeof valA === "string" && typeof valB === "string") {
        return direction === "asc"
          ? valA.localeCompare(valB)
          : valB.localeCompare(valA);
      }
      if (typeof valA === "number" && typeof valB === "number") {
        return direction === "asc" ? valA - valB : valB - valA;
      }
      if (key === "valid") {
        const aVal = a.valid ? 1 : 0;
        const bVal = b.valid ? 1 : 0;
        return direction === "asc" ? aVal - bVal : bVal - aVal;
      }
      return 0;
    });
    return sorted;
  }, [searchedParsed, sortConfig]);

  const displayedParsed = useMemo(() => {
    if (filterTab === "errors") {
      return sortedParsed.filter((r) => !r.valid);
    } else if (filterTab === "duplicates") {
      return sortedParsed.filter((r) => r.isDuplicate);
    }
    return sortedParsed;
  }, [sortedParsed, filterTab]);

  const displayedTddiRows = useMemo(() => {
    if (importSource !== "tddi") return [];
    let list = [...(tddiParsedTransactions[activeAccountTabId] || [])];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter((r) => {
        const symbolMatch = r.symbol?.toLowerCase().includes(q) || false;
        const typeMatch = r.type?.toLowerCase().includes(q) || false;
        const amountMatch = r.amount?.toString().includes(q) || false;
        const dateMatch = r.date?.toLowerCase().includes(q) || false;
        const sharesMatch = r.shares?.toString().includes(q) || false;
        return (
          symbolMatch || typeMatch || amountMatch || dateMatch || sharesMatch
        );
      });
    }

    if (sortConfig) {
      const { key, direction } = sortConfig;
      list.sort((a, b) => {
        let valA = a[key] as any;
        let valB = b[key] as any;
        if (typeof valA === "string" && typeof valB === "string") {
          return direction === "asc"
            ? valA.localeCompare(valB)
            : valB.localeCompare(valA);
        }
        if (typeof valA === "number" && typeof valB === "number") {
          return direction === "asc" ? valA - valB : valB - valA;
        }
        return 0;
      });
    }

    if (filterTab === "errors") {
      return list.filter((r) => !r.valid);
    } else if (filterTab === "duplicates") {
      return list.filter((r) => r.isDuplicate);
    }
    return list;
  }, [
    tddiParsedTransactions,
    activeAccountTabId,
    searchQuery,
    sortConfig,
    filterTab,
    importSource,
  ]);

  const activeDuplicateCount = useMemo(() => {
    return (tddiParsedTransactions[activeAccountTabId] || []).filter(
      (r) => r.isDuplicate,
    ).length;
  }, [tddiParsedTransactions, activeAccountTabId]);

  const activeErrorCount = useMemo(() => {
    return (tddiParsedTransactions[activeAccountTabId] || []).filter(
      (r) => !r.valid,
    ).length;
  }, [tddiParsedTransactions, activeAccountTabId]);

  const activeAllCount = useMemo(() => {
    return (tddiParsedTransactions[activeAccountTabId] || []).length;
  }, [tddiParsedTransactions, activeAccountTabId]);

  const selectableDisplayedTddiRows = useMemo(() => {
    if (filterTab === "errors") {
      return displayedTddiRows;
    }
    if (filterTab === "duplicates") {
      return displayedTddiRows;
    }
    return displayedTddiRows.filter((r) => r.valid);
  }, [displayedTddiRows, filterTab]);

  const allDisplayedTddiSelected = useMemo(() => {
    if (selectableDisplayedTddiRows.length === 0) return false;
    return selectableDisplayedTddiRows.every((r) =>
      selectedRowIndices.has(r.originalIndex),
    );
  }, [selectableDisplayedTddiRows, selectedRowIndices]);

  const selectableDisplayedRows = useMemo(() => {
    if (filterTab === "errors") {
      return displayedParsed;
    }
    if (filterTab === "duplicates") {
      return displayedParsed;
    }
    return displayedParsed.filter((r) => r.valid);
  }, [displayedParsed, filterTab]);

  const allDisplayedSelected = useMemo(() => {
    if (selectableDisplayedRows.length === 0) return false;
    return selectableDisplayedRows.every((r) =>
      selectedRowIndices.has(r.originalIndex),
    );
  }, [selectableDisplayedRows, selectedRowIndices]);

  const selectedErrorsCount = useMemo(() => {
    return parsed.filter(
      (r) => !r.valid && selectedRowIndices.has(r.originalIndex),
    ).length;
  }, [parsed, selectedRowIndices]);

  const selectedDuplicatesCount = useMemo(() => {
    return processedRowsWithDuplicateStatus.filter(
      (r) => r.isDuplicate && selectedRowIndices.has(r.originalIndex),
    ).length;
  }, [processedRowsWithDuplicateStatus, selectedRowIndices]);

  const duplicateCount = useMemo(() => {
    return processedRowsWithDuplicateStatus.filter((r) => r.isDuplicate).length;
  }, [processedRowsWithDuplicateStatus]);

  const [previewPage, setPreviewPage] = useState(0);
  const PREVIEW_PAGE_SIZE = 50;

  const paginatedPreviewRows = useMemo(() => {
    const start = previewPage * PREVIEW_PAGE_SIZE;
    return displayedParsed.slice(start, start + PREVIEW_PAGE_SIZE);
  }, [displayedParsed, previewPage]);

  const totalPages = useMemo(() => {
    return Math.ceil(displayedParsed.length / PREVIEW_PAGE_SIZE);
  }, [displayedParsed.length]);

  useEffect(() => {
    setPreviewPage(0);
  }, [filterTab, sortConfig, searchQuery]);

  useEffect(() => {
    const maxPage = Math.max(
      0,
      Math.ceil(displayedParsed.length / PREVIEW_PAGE_SIZE) - 1,
    );
    if (previewPage > maxPage) {
      setPreviewPage(maxPage);
    }
  }, [displayedParsed.length, previewPage]);

  useEffect(() => {
    const errorCount = parsed.filter((r) => !r.valid).length;
    if (errorCount === 0 && filterTab === "errors") {
      setFilterTab("all");
    }
    const dupCount = processedRowsWithDuplicateStatus.filter(
      (r) => r.isDuplicate,
    ).length;
    if (dupCount === 0 && filterTab === "duplicates") {
      setFilterTab("all");
    }
  }, [parsed, processedRowsWithDuplicateStatus, filterTab]);

  const handleSort = (key: keyof ParsedRow) => {
    setSortConfig((current) => {
      if (current?.key === key) {
        return current.direction === "asc" ? { key, direction: "desc" } : null;
      }
      return { key, direction: "asc" };
    });
  };

  const SortIcon = ({ column }: { column: keyof ParsedRow }) => {
    if (sortConfig?.key !== column) return null;
    return (
      <span className="ml-1 inline-block text-[10px]">
        {sortConfig.direction === "asc" ? "▲" : "▼"}
      </span>
    );
  };

  const stepIdx = STEPS.findIndex((s) => s.key === step);

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Import Transactions</h1>
        <p className="text-muted-foreground text-sm">
          Import from CSV with custom column mapping
        </p>
      </div>

      {/* Step indicator */}
      <div className="flex items-center gap-2">
        {STEPS.map((s, i) => (
          <div key={s.key} className="flex items-center gap-2">
            <div
              className={cn(
                "w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold transition-colors",
                i < stepIdx
                  ? "bg-emerald-500 text-white"
                  : i === stepIdx
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground",
              )}
            >
              {i < stepIdx ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </div>
            <span
              className={cn(
                "text-sm",
                i === stepIdx ? "font-medium" : "text-muted-foreground",
              )}
            >
              {s.label}
            </span>
            {i < STEPS.length - 1 && (
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            )}
          </div>
        ))}
      </div>

      {/* Step 1: Upload */}
      {step === "upload" && (
        <div className="space-y-6">
          <div className="space-y-3">
            <Tabs
              value="investment"
              onValueChange={(v) => {
                if (v === "banking")
                  setLocation(
                    `/import-expenses${selectedAccountId ? `?account=${encodeURIComponent(selectedAccountId)}` : ""}`,
                  );
              }}
            >
              <TabsList>
                <TabsTrigger value="investment">Investment Import</TabsTrigger>
                <TabsTrigger value="banking">Banking Import</TabsTrigger>
              </TabsList>
            </Tabs>

            {/* Toggle between CSV and TD statements */}
            <div className="flex gap-2 p-1 border rounded-lg max-w-xl bg-muted/20">
              <button
                type="button"
                className={cn(
                  "flex-1 py-1.5 px-3 rounded-md text-xs font-semibold transition-all",
                  importSource === "csv"
                    ? "bg-white text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setImportSource("csv")}
              >
                CSV File Upload
              </button>
              <button
                type="button"
                className={cn(
                  "flex-1 py-1.5 px-3 rounded-md text-xs font-semibold transition-all",
                  importSource === "tddi"
                    ? "bg-white text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setImportSource("tddi")}
              >
                TD Statements Scan
              </button>
            </div>

            {importSource === "csv" && (
              <div className="space-y-1.5 max-w-md pt-2">
                <Label className="font-semibold text-blue-600 dark:text-blue-400">
                  Import into account
                </Label>
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg border-2 border-blue-500 bg-blue-50/40 dark:bg-blue-950/10">
                  {eligibleAccounts.length > 5 ? (
                    <SearchableSelect
                      options={eligibleAccountOptions}
                      value={selectedAccountId}
                      onValueChange={setSelectedAccountId}
                      placeholder="Select account"
                      className="border-blue-500/20 dark:border-blue-400/20 font-medium bg-background"
                    />
                  ) : (
                    <Select
                      value={selectedAccountId}
                      onValueChange={setSelectedAccountId}
                    >
                      <SelectTrigger
                        data-testid="select-import-account"
                        className="border-blue-500/20 dark:border-blue-400/20 font-medium bg-background"
                      >
                        <SelectValue placeholder="Select account" />
                      </SelectTrigger>
                      <SelectContent>
                        {eligibleAccounts.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.name} ({a.type})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  {importMode === "investment" && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowCreateDialog(true)}
                    >
                      New Portfolio
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>

          {importSource === "csv" ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              data-testid="dropzone-csv"
              className={cn(
                "border-2 border-dashed rounded-xl p-16 text-center transition-colors cursor-pointer",
                dragging
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/50 hover:bg-muted/30",
              )}
              onClick={() => document.getElementById("csv-upload")?.click()}
            >
              <Upload className="h-8 w-8 mx-auto mb-3 text-muted-foreground" />
              <p className="font-medium">Drop your CSV file here</p>
              <p className="text-sm text-muted-foreground mt-1">
                or click to browse
              </p>
              <input
                id="csv-upload"
                type="file"
                accept=".csv"
                className="hidden"
                data-testid="input-csv-file"
                onChange={(e) => {
                  if (e.target.files?.[0]) handleFile(e.target.files[0]);
                }}
              />
            </div>
          ) : (
            <div className="space-y-6">
              <div className="space-y-4 max-w-xl">
                <div className="space-y-1.5">
                  <Label className="font-semibold text-primary">
                    PDF Directory Search Path
                  </Label>
                  <Input
                    placeholder="e.g. /path/to/statements"
                    value={pdfDirectory}
                    onChange={(e) => setPdfDirectory(e.target.value)}
                    className="bg-background border-primary/30 font-mono"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Specify the absolute directory path containing your TD
                    Direct Investing statement PDFs.
                  </p>
                </div>
                <Button
                  onClick={runTddiScan}
                  disabled={isScanning || !pdfDirectory.trim()}
                >
                  {isScanning ? (
                    <>
                      <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />
                      Scanning Statements...
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4 mr-1.5" />
                      Scan & Parse Statements
                    </>
                  )}
                </Button>
              </div>

              {(isScanning || scanLogs.length > 0) && (
                <div className="space-y-2 max-w-3xl">
                  <Label className="text-xs font-semibold flex items-center gap-1.5">
                    <Terminal className="h-4 w-4 text-primary" /> Live Progress
                    Terminal Logs
                  </Label>
                  <div className="bg-zinc-950 text-zinc-100 font-mono p-4 rounded-lg text-xs space-y-1 h-48 overflow-y-auto border border-zinc-800 shadow-inner">
                    {scanLogs.map((log, idx) => (
                      <div
                        key={idx}
                        className={cn(
                          log.startsWith("[Success]") && "text-emerald-400",
                          log.startsWith("[Error]") && "text-rose-400",
                          log.startsWith("[Processing]") && "text-sky-300",
                          log.startsWith("[Exception]") &&
                            "text-yellow-400 font-bold",
                        )}
                      >
                        {log}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Step 1.5: Associate Accounts */}
      {step === "associate" && (
        <div className="space-y-6">
          <div>
            <h3 className="font-semibold text-lg">
              Associate Statement Files to Accounts
            </h3>
            <p className="text-sm text-muted-foreground">
              Map each parsed statement to its corresponding Finney portfolio
              account.
            </p>
          </div>
          <div className="rounded-lg border border-border overflow-hidden bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/50 border-b border-border">
                  <th className="w-12 text-center p-3 text-xs font-medium text-muted-foreground">
                    Import
                  </th>
                  <th className="text-left p-3 text-xs font-medium text-muted-foreground">
                    Statement File
                  </th>
                  <th className="text-left p-3 text-xs font-medium text-muted-foreground">
                    Detected Account
                  </th>
                  <th className="text-left p-3 text-xs font-medium text-muted-foreground">
                    Year
                  </th>
                  <th className="text-left p-3 text-xs font-medium text-muted-foreground">
                    Transactions
                  </th>
                  <th className="text-left p-3 text-xs font-medium text-muted-foreground w-64">
                    Finney Account
                  </th>
                </tr>
              </thead>
              <tbody>
                {scannedStatements.map((stmt, idx) => (
                  <tr
                    key={idx}
                    className="border-b border-border hover:bg-muted/10"
                  >
                    <td className="text-center p-3">
                      <Checkbox
                        checked={stmt.selected}
                        onCheckedChange={(c) => {
                          setScannedStatements((prev) => {
                            const next = [...prev];
                            next[idx] = { ...next[idx], selected: !!c };
                            return next;
                          });
                        }}
                      />
                    </td>
                    <td className="p-3 font-medium text-xs font-mono">
                      {stmt.filename}
                    </td>
                    <td className="p-3 text-xs">
                      {stmt.accountNumber || (
                        <span className="text-muted-foreground italic">
                          Not detected
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-xs">
                      {stmt.year || (
                        <span className="text-muted-foreground italic">
                          Not detected
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-xs font-semibold">
                      {stmt.transactions?.length || 0}
                    </td>
                    <td className="p-3">
                      <Select
                        value={stmt.associatedAccountId}
                        onValueChange={(val) => {
                          setScannedStatements((prev) => {
                            const next = [...prev];
                            next[idx] = {
                              ...next[idx],
                              associatedAccountId: val,
                            };
                            return next;
                          });
                        }}
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue placeholder="Select Account" />
                        </SelectTrigger>
                        <SelectContent>
                          {(accounts || [])
                            .filter(
                              (a) =>
                                ![
                                  "Checking",
                                  "Savings",
                                  "Credit Card",
                                  "Cash",
                                  "Line of Credit",
                                  "Expenses",
                                ].includes(a.type as string),
                            )
                            .filter((a) => hasEditAccessForAccount(a.id))
                            .map((a) => (
                              <SelectItem key={a.id} value={a.id}>
                                {a.name} ({a.type})
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex gap-3 justify-end pt-4 border-t">
            <Button variant="outline" onClick={() => setStep("upload")}>
              Back
            </Button>
            <Button
              onClick={loadTddiPreview}
              disabled={
                scannedStatements.filter(
                  (s) => s.selected && s.associatedAccountId,
                ).length === 0
              }
            >
              Load Preview (
              {
                scannedStatements.filter(
                  (s) => s.selected && s.associatedAccountId,
                ).length
              }{" "}
              Associated)
            </Button>
          </div>
        </div>
      )}

      {/* Step 2: Map Columns */}
      {step === "map" && (
        <div className="space-y-5">
          <p className="text-sm text-muted-foreground">
            Detected {headers.length} columns, {rawRows.length} rows. Map your
            CSV columns to the app's fields.
          </p>
          <div className="space-y-3">
            {APP_FIELDS.map((field) => (
              <div key={field.key} className="flex items-center gap-4">
                <div className="w-48 flex items-center gap-1.5">
                  <span className="text-sm font-medium">{field.label}</span>
                  {field.required && (
                    <span className="text-xs text-rose-500">*</span>
                  )}
                </div>
                <Select
                  value={mapping[field.key] || "none"}
                  onValueChange={(v) =>
                    setMapping((m) => ({
                      ...m,
                      [field.key]: v === "none" ? "" : v,
                    }))
                  }
                >
                  <SelectTrigger
                    className="w-56"
                    data-testid={`select-mapping-${field.key}`}
                  >
                    <SelectValue placeholder="Not mapped" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">— Not mapped —</SelectItem>
                    {headers
                      .filter((h) => h.trim())
                      .map((h) => (
                        <SelectItem key={h} value={h}>
                          {h}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {mapping[field.key] && rawRows[0] && (
                  <span className="text-xs text-muted-foreground italic truncate max-w-[120px]">
                    e.g. "{rawRows[0][mapping[field.key]]}"
                  </span>
                )}
                {field.key === "amount" && (
                  <div className="flex items-center gap-2 ml-4">
                    <Checkbox
                      id="comm-inc"
                      checked={commissionIncludedInAmount}
                      onCheckedChange={(c) =>
                        setCommissionIncludedInAmount(!!c)
                      }
                    />
                    <Label htmlFor="comm-inc" className="text-xs font-normal">
                      Amount is Net of Commission (i.e. already factored in)
                    </Label>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="space-y-1.5 flex items-center justify-end">
            {Object.keys(importTemplates).length > 0 && (
              <div className="space-y-1.5 mr-4 border p-2 rounded-md bg-muted/30">
                <Label className="text-xs text-muted-foreground flex items-center gap-1">
                  <Wand2 className="h-3 w-3" /> Load Template
                </Label>
                <Select onValueChange={handleLoadTemplate}>
                  <SelectTrigger className="w-48 h-8 text-xs">
                    <SelectValue placeholder="Select a template..." />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.keys(importTemplates).map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <div className="flex gap-3">
            <Button
              variant="outline"
              onClick={() => setStep("upload")}
              data-testid="button-import-back"
            >
              Back
            </Button>
            <Button
              onClick={buildActionMapping}
              data-testid="button-import-next"
            >
              Next Step
            </Button>
          </div>
        </div>
      )}

      {/* Step 2.5: Map Actions */}
      {step === "map-actions" && (
        <div className="space-y-5">
          <p className="text-sm text-muted-foreground">
            Map the action types found in your CSV to the transaction types in
            the app.
          </p>
          <div className="space-y-3">
            {Object.keys(actionMapping).map((action) => (
              <div key={action} className="flex items-center gap-4">
                <div className="w-48 flex items-center gap-1.5">
                  <span className="text-sm font-medium">{action}</span>
                </div>
                <Select
                  value={actionMapping[action] || "none"}
                  onValueChange={(v) =>
                    setActionMapping((m) => ({
                      ...m,
                      [action]: v === "none" ? "" : v,
                    }))
                  }
                >
                  <SelectTrigger className="w-56">
                    <SelectValue placeholder="Not mapped" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">— Not mapped —</SelectItem>
                    {dynamicTxTypes.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-border flex items-center gap-2 mt-4">
            <input
              type="checkbox"
              id="auto-map-cash"
              checked={autoMapCash}
              onChange={(e) => setAutoMapCash(e.target.checked)}
              className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
            />
            <Label
              htmlFor="auto-map-cash"
              className="font-normal cursor-pointer"
            >
              Automatically map unmapped cash flows to Contribution / Withdrawal
              based on amount (+/-)
            </Label>
          </div>

          <div className="flex items-center justify-between mt-6">
            <div className="flex gap-3">
              <Button variant="outline" onClick={() => setStep("map")}>
                Back
              </Button>
              <Button onClick={prepareTickers}>Next Step</Button>
            </div>
            <Button
              variant="secondary"
              onClick={() => setShowSaveTemplateDialog(true)}
            >
              Save as Template...
            </Button>
          </div>
        </div>
      )}

      {/* Step 2.75: Resolve Missing Tickers */}
      {step === "resolve-symbols" && (
        <div className="space-y-5">
          <p className="text-sm text-muted-foreground">
            Some security transactions are missing ticker symbols. We've tried
            to match them based on the security name. Please review and update
            if necessary.
          </p>

          {resolvingTickers ? (
            <div className="py-8 flex flex-col items-center justify-center space-y-3">
              <div className="h-6 w-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              <p className="text-sm text-muted-foreground">
                Fetching ticker suggestions from Yahoo Finance...
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-border overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 border-b border-border">
                    <tr>
                      <th className="text-left px-4 py-2 font-medium text-muted-foreground w-[25%]">
                        Security Name
                      </th>
                      <th className="text-left px-4 py-2 font-medium text-muted-foreground w-[55%]">
                        Suggested Tickers
                      </th>
                      <th className="text-left px-4 py-2 font-medium text-muted-foreground w-[20%]">
                        Custom / Search
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {Object.keys(symbolResolutions).map((name) => {
                      const suggestions = symbolSuggestions[name] || [];
                      return (
                        <tr key={name} className="hover:bg-muted/30">
                          <td className="px-4 py-3 align-top">
                            <p className="text-sm font-semibold text-primary">
                              {name}
                            </p>
                            <p className="text-[10px] text-muted-foreground mt-0.5">
                              Missing Ticker
                            </p>
                          </td>
                          <td className="px-4 py-3 align-top">
                            {suggestions.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {suggestions.slice(0, 5).map((s) => (
                                  <div
                                    key={s.symbol}
                                    onClick={() =>
                                      setSymbolResolutions((m) => ({
                                        ...m,
                                        [name]: s.symbol,
                                      }))
                                    }
                                    className={cn(
                                      "p-1.5 rounded-md border text-left cursor-pointer transition-colors w-[140px] flex-shrink-0",
                                      symbolResolutions[name] === s.symbol
                                        ? "border-primary bg-primary/10 ring-1 ring-primary"
                                        : "border-border hover:border-primary/50 hover:bg-muted/50 bg-background",
                                    )}
                                  >
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-bold text-xs truncate max-w-[80px]">
                                        {s.symbol}
                                      </span>
                                      <span className="text-[9px] text-muted-foreground truncate">
                                        {s.exchange}
                                      </span>
                                    </div>
                                    <p
                                      className="text-[10px] text-muted-foreground truncate mt-0.5"
                                      title={s.shortname}
                                    >
                                      {s.shortname}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[11px] font-medium text-amber-700 bg-amber-50 px-2 py-1 rounded border border-amber-200">
                                No suggestions found.
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 align-top">
                            <input
                              type="text"
                              className="flex h-8 w-full rounded-md border border-input bg-transparent px-2.5 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                              placeholder="Type to search..."
                              value={symbolResolutions[name]}
                              onChange={(e) =>
                                handleCustomTickerChange(name, e.target.value)
                              }
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex gap-3 mt-6">
            <Button
              variant="outline"
              onClick={() => setStep("map-actions")}
              disabled={resolvingTickers}
            >
              Back
            </Button>
            <Button onClick={buildPreview} disabled={resolvingTickers}>
              Preview Import
            </Button>
          </div>
        </div>
      )}

      {/* Step 3: Preview */}
      {step === "preview" && importSource === "csv" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <Tabs
                value={filterTab}
                onValueChange={(v) => setFilterTab(v as any)}
              >
                <TabsList className="h-8">
                  <TabsTrigger value="all" className="text-xs px-2.5 h-7">
                    All ({parsed.length})
                  </TabsTrigger>
                  {parsed.filter((r) => !r.valid).length > 0 && (
                    <TabsTrigger
                      value="errors"
                      className="text-xs px-2.5 h-7 data-[state=active]:bg-rose-100 data-[state=active]:text-rose-800 bg-rose-50/50 text-rose-700"
                    >
                      Errors ({parsed.filter((r) => !r.valid).length})
                    </TabsTrigger>
                  )}
                  {duplicateCount > 0 && (
                    <TabsTrigger
                      value="duplicates"
                      className="text-xs px-2.5 h-7 data-[state=active]:bg-amber-100 data-[state=active]:text-amber-800 bg-amber-50/50 text-amber-700"
                    >
                      Duplicates ({duplicateCount})
                    </TabsTrigger>
                  )}
                </TabsList>
              </Tabs>
              <Input
                placeholder="Search ticker, security, type..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 w-64 text-xs bg-background"
              />
              <div className="flex items-center gap-2">
                <Label className="text-xs text-muted-foreground whitespace-nowrap">
                  Default Account:
                </Label>
                <Select
                  value={selectedAccountId}
                  onValueChange={(val) => {
                    const prevDefault = selectedAccountId;
                    setSelectedAccountId(val);
                    setParsed((prev) =>
                      prev.map((r) =>
                        !r.assignedAccountId ||
                        r.assignedAccountId === prevDefault
                          ? { ...r, assignedAccountId: val }
                          : r,
                      ),
                    );
                  }}
                >
                  <SelectTrigger
                    className="h-8 w-48 text-xs"
                    data-testid="select-preview-default-account"
                  >
                    <SelectValue placeholder="Select account" />
                  </SelectTrigger>
                  <SelectContent>
                    {eligibleAccounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name} ({a.type})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {selectedRowIndices.size > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-muted-foreground hover:text-foreground border border-border"
                  onClick={() => setSelectedRowIndices(new Set())}
                >
                  Clear Selection
                </Button>
              )}
              {filterTab === "errors" && selectedErrorsCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-rose-200"
                  onClick={() => {
                    setParsed((prev) =>
                      prev.filter(
                        (r) =>
                          r.valid || !selectedRowIndices.has(r.originalIndex),
                      ),
                    );
                    setSelectedRowIndices((prev) => {
                      const next = new Set(prev);
                      parsed.forEach((r) => {
                        if (
                          !r.valid &&
                          selectedRowIndices.has(r.originalIndex)
                        ) {
                          next.delete(r.originalIndex);
                        }
                      });
                      return next;
                    });
                    toast({
                      title: `Deleted ${selectedErrorsCount} error transactions`,
                    });
                  }}
                >
                  Delete Selected Errors ({selectedErrorsCount})
                </Button>
              )}
              {filterTab === "duplicates" && selectedDuplicatesCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-amber-600 hover:text-amber-700 hover:bg-amber-50 border border-amber-200"
                  onClick={() => {
                    const duplicatesToDelete = new Set(
                      processedRowsWithDuplicateStatus
                        .filter(
                          (r) =>
                            r.isDuplicate &&
                            selectedRowIndices.has(r.originalIndex),
                        )
                        .map((r) => r.originalIndex),
                    );
                    setParsed((prev) =>
                      prev.filter(
                        (r) => !duplicatesToDelete.has(r.originalIndex),
                      ),
                    );
                    setSelectedRowIndices((prev) => {
                      const next = new Set(prev);
                      duplicatesToDelete.forEach((idx) => next.delete(idx));
                      return next;
                    });
                    toast({
                      title: `Deleted ${selectedDuplicatesCount} duplicate transactions`,
                    });
                  }}
                >
                  Delete Selected Duplicates ({selectedDuplicatesCount})
                </Button>
              )}
              {parsed.filter((r) => !r.valid).length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                  onClick={() => {
                    setSelectedRowIndices((prev) => {
                      const next = new Set(prev);
                      parsed.forEach((r) => {
                        if (!r.valid) {
                          next.delete(r.originalIndex);
                        }
                      });
                      return next;
                    });
                    setParsed((p) => p.filter((r) => r.valid));
                  }}
                >
                  Remove Invalid
                </Button>
              )}
            </div>
          </div>

          {selectedRowIndices.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/40 border border-border rounded-lg px-4 py-2">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-medium">
                  {selectedRowIndices.size} selected
                </span>
                <div className="h-4 w-px bg-border" />
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    Account:
                  </span>
                  <div className="w-44">
                    <SearchableSelect
                      value=""
                      onValueChange={handleBulkSetAccount}
                      options={eligibleAccountOptions}
                      placeholder="Assign account..."
                      searchPlaceholder="Search accounts..."
                      className="h-7 text-xs bg-background"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    Type:
                  </span>
                  <div className="w-40">
                    <SearchableSelect
                      value=""
                      onValueChange={handleBulkSetType}
                      options={txTypeOptions}
                      placeholder="Set type..."
                      searchPlaceholder="Search types..."
                      className="h-7 text-xs bg-background"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    Security:
                  </span>
                  <div className="w-48">
                    <SearchableSelect
                      value=""
                      onValueChange={handleBulkSetSecurity}
                      options={securitySelectOptions}
                      allowCustom={true}
                      placeholder="Set security..."
                      searchPlaceholder="Search or type ticker..."
                      className="h-7 text-xs bg-background"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    Currency:
                  </span>
                  <Select
                    value=""
                    onValueChange={(val) =>
                      handleBulkSetCurrency(val as "CAD" | "USD")
                    }
                  >
                    <SelectTrigger className="h-7 w-24 text-xs bg-background">
                      <SelectValue placeholder="Currency" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CAD">CAD</SelectItem>
                      <SelectItem value="USD">USD</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}

          {Object.keys(nameConflicts).length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-md p-4 space-y-3">
              <div className="flex items-start gap-2">
                <AlertCircle className="h-5 w-5 text-amber-600 mt-0.5" />
                <div>
                  <h4 className="font-semibold text-amber-900 text-sm">
                    Security Name Conflicts Detected
                  </h4>
                  <p className="text-amber-700 text-xs mt-1">
                    Some securities in your import file have different names
                    than what is currently saved in your database.
                  </p>
                </div>
              </div>
              <div className="space-y-2 mt-2">
                {Object.entries(nameConflicts).map(([symbol, conflict]) => (
                  <div
                    key={symbol}
                    className="flex items-center gap-3 bg-white p-2 rounded border border-amber-100 text-sm"
                  >
                    <div className="flex-1">
                      <span className="font-semibold">{symbol}</span>:
                      <span className="text-muted-foreground ml-1 line-through">
                        {conflict.dbName}
                      </span>
                      <span className="mx-2 text-muted-foreground">&rarr;</span>
                      <span className="font-medium">{conflict.csvName}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        id={`update-${symbol}`}
                        checked={conflict.update}
                        onChange={(e) =>
                          setNameConflicts((prev) => ({
                            ...prev,
                            [symbol]: {
                              ...prev[symbol],
                              update: e.target.checked,
                            },
                          }))
                        }
                        className="h-4 w-4 rounded border-amber-300 text-amber-600 focus:ring-amber-500"
                      />
                      <Label
                        htmlFor={`update-${symbol}`}
                        className="text-xs font-normal cursor-pointer text-amber-900"
                      >
                        Update database
                      </Label>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-lg border border-border overflow-hidden">
            <div className="overflow-x-auto max-h-[450px]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted/80 z-10">
                  <tr className="border-b border-border">
                    <th className="w-10 px-3 py-2 text-center">
                      <Checkbox
                        checked={allDisplayedSelected}
                        onCheckedChange={(checked) => {
                          const next = new Set(selectedRowIndices);
                          if (checked) {
                            selectableDisplayedRows.forEach((r) => {
                              next.add(r.originalIndex);
                            });
                          } else {
                            selectableDisplayedRows.forEach((r) => {
                              next.delete(r.originalIndex);
                            });
                          }
                          setSelectedRowIndices(next);
                        }}
                      />
                    </th>
                    <th
                      className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted"
                      onClick={() => handleSort("originalIndex")}
                    >
                      Row <SortIcon column="originalIndex" />
                    </th>
                    <th
                      className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted w-28"
                      onClick={() => handleSort("valid")}
                    >
                      Status <SortIcon column="valid" />
                    </th>
                    <th
                      className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted"
                      onClick={() => handleSort("date")}
                    >
                      Date <SortIcon column="date" />
                    </th>
                    <th
                      className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted w-40"
                      onClick={() => handleSort("assignedAccountId")}
                    >
                      Account <SortIcon column="assignedAccountId" />
                    </th>
                    <th
                      className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted w-40"
                      onClick={() => handleSort("type")}
                    >
                      Type <SortIcon column="type" />
                    </th>
                    <th
                      className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted w-44"
                      onClick={() => handleSort("symbol")}
                    >
                      Ticker <SortIcon column="symbol" />
                    </th>
                    <th
                      className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted w-40"
                      onClick={() => handleSort("securityName")}
                    >
                      Security <SortIcon column="securityName" />
                    </th>
                    <th
                      className="text-right px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted"
                      onClick={() => handleSort("shares")}
                    >
                      Shares <SortIcon column="shares" />
                    </th>
                    <th
                      className="text-right px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted"
                      onClick={() => handleSort("amount")}
                    >
                      Amount <SortIcon column="amount" />
                    </th>
                    <th
                      className="text-right px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted"
                      onClick={() => handleSort("commission")}
                    >
                      Commission <SortIcon column="commission" />
                    </th>
                    <th
                      className="text-center px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted w-24"
                      onClick={() => handleSort("currency")}
                    >
                      Currency <SortIcon column="currency" />
                    </th>
                    <th className="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedPreviewRows.map((r) => {
                    const rowTypeOptions =
                      r.type && !dynamicTxTypes.includes(r.type)
                        ? [r.type, ...dynamicTxTypes]
                        : dynamicTxTypes;
                    const rowSecOptions =
                      r.symbol &&
                      !securitySelectOptions.some(
                        (o) => o.value === r.symbol?.toUpperCase(),
                      )
                        ? [
                            ...securitySelectOptions,
                            {
                              value: r.symbol.toUpperCase(),
                              label: `${r.symbol.toUpperCase()} — ${r.securityName || "New Security"}`,
                            },
                          ]
                        : securitySelectOptions;
                    return (
                      <tr
                        key={r.originalIndex}
                        data-testid={`row-preview-${r.originalIndex}`}
                        className={cn(
                          "border-b border-border last:border-0 hover:bg-muted/30",
                          !r.valid && "bg-rose-50",
                        )}
                      >
                        <td className="w-10 px-3 py-1.5 text-center">
                          <Checkbox
                            disabled={!r.valid && filterTab !== "errors"}
                            checked={selectedRowIndices.has(r.originalIndex)}
                            onCheckedChange={(checked) => {
                              const next = new Set(selectedRowIndices);
                              if (checked) {
                                next.add(r.originalIndex);
                              } else {
                                next.delete(r.originalIndex);
                              }
                              setSelectedRowIndices(next);
                            }}
                          />
                        </td>
                        <td className="px-3 py-1.5 font-mono text-muted-foreground">
                          {r.originalIndex}
                        </td>
                        <td className="px-3 py-1.5">
                          {!r.valid ? (
                            <div className="flex items-center gap-1 text-rose-500 font-medium">
                              <AlertCircle
                                className="h-3.5 w-3.5"
                                aria-label={r.error}
                              />
                              <span>Error</span>
                            </div>
                          ) : r.isDuplicate ? (
                            <div className="space-y-0.5">
                              <Badge
                                variant="outline"
                                className="border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-50 text-[10px] py-0 px-1"
                              >
                                Potential Duplicate
                              </Badge>
                              {r.duplicateOf && (
                                <div
                                  className="text-[9px] text-amber-600 font-mono truncate max-w-[120px]"
                                  title={r.duplicateOf}
                                >
                                  Matches: {r.duplicateOf}
                                </div>
                              )}
                            </div>
                          ) : (
                            <Badge
                              variant="outline"
                              className="border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-50 text-[10px] py-0 px-1"
                            >
                              New
                            </Badge>
                          )}
                        </td>
                        <td className="px-3 py-1.5 font-mono">
                          {r.date || (
                            <span className="text-rose-500">invalid</span>
                          )}
                        </td>
                        <td className="px-2 py-1">
                          <Select
                            value={r.assignedAccountId || selectedAccountId}
                            onValueChange={(val) =>
                              updatePreviewRow(r.originalIndex, (row) => ({
                                ...row,
                                assignedAccountId: val,
                              }))
                            }
                          >
                            <SelectTrigger className="h-7 w-36 text-xs">
                              <SelectValue placeholder="Select account" />
                            </SelectTrigger>
                            <SelectContent>
                              {eligibleAccounts.map((a) => (
                                <SelectItem key={a.id} value={a.id}>
                                  {a.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="px-2 py-1">
                          <Select
                            value={r.type || "Buy"}
                            onValueChange={(val) =>
                              updatePreviewRow(r.originalIndex, (row) => ({
                                ...row,
                                type: val,
                              }))
                            }
                          >
                            <SelectTrigger className="h-7 w-36 text-xs">
                              <SelectValue placeholder="Type" />
                            </SelectTrigger>
                            <SelectContent>
                              {rowTypeOptions.map((t) => (
                                <SelectItem key={t} value={t}>
                                  {t}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="px-2 py-1 font-mono">
                          <div className="flex items-center gap-1">
                            <div className="w-36">
                              <SearchableSelect
                                value={
                                  r.symbol ? r.symbol.toUpperCase() : "none"
                                }
                                onValueChange={(val) =>
                                  updatePreviewRow(r.originalIndex, (row) =>
                                    applySecurityToRow(row, val),
                                  )
                                }
                                options={rowSecOptions}
                                allowCustom={true}
                                placeholder="— No Security —"
                                searchPlaceholder="Ticker or name..."
                                className="h-7 text-xs font-mono"
                              />
                            </div>
                            {r.isNewSecurity && (
                              <Badge
                                variant="outline"
                                className="text-[9px] px-1 py-0 h-4 uppercase shrink-0"
                              >
                                New
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-2 py-1">
                          <Input
                            value={r.securityName || ""}
                            placeholder="Security name..."
                            onChange={(e) =>
                              updatePreviewRow(r.originalIndex, (row) => ({
                                ...row,
                                securityName: e.target.value || undefined,
                              }))
                            }
                            className="h-7 w-36 text-xs"
                          />
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {r.shares ?? "—"}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {r.amount}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {r.commission ?? "—"}
                        </td>
                        <td className="px-2 py-1 text-center font-mono">
                          <Select
                            value={r.currency || "CAD"}
                            onValueChange={(val) =>
                              updatePreviewRow(r.originalIndex, (row) => ({
                                ...row,
                                currency: val as "CAD" | "USD",
                              }))
                            }
                          >
                            <SelectTrigger className="h-7 w-20 text-xs font-mono mx-auto">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="CAD">CAD</SelectItem>
                              <SelectItem value="USD">USD</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="px-3 py-1.5 text-right flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-xs"
                            onClick={() => {
                              setResolveRowIdx(r.originalIndex);
                              setResolveData(r);
                            }}
                          >
                            Resolve
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-xs text-rose-500 hover:text-rose-600 hover:bg-rose-50"
                            onClick={() => {
                              setSelectedRowIndices((prev) => {
                                const next = new Set(prev);
                                next.delete(r.originalIndex);
                                return next;
                              });
                              setParsed((p) =>
                                p.filter(
                                  (x) => x.originalIndex !== r.originalIndex,
                                ),
                              );
                            }}
                          >
                            Delete
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-4 py-3 bg-muted/20">
                <div className="text-xs text-muted-foreground">
                  Showing{" "}
                  {Math.min(
                    displayedParsed.length,
                    previewPage * PREVIEW_PAGE_SIZE + 1,
                  )}
                  –
                  {Math.min(
                    displayedParsed.length,
                    (previewPage + 1) * PREVIEW_PAGE_SIZE,
                  )}{" "}
                  of {displayedParsed.length} transactions
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    disabled={previewPage === 0}
                    onClick={() => setPreviewPage(0)}
                  >
                    <ChevronsLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    disabled={previewPage === 0}
                    onClick={() => setPreviewPage((p) => p - 1)}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="text-xs font-medium px-2">
                    Page {previewPage + 1} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    disabled={previewPage === totalPages - 1}
                    onClick={() => setPreviewPage((p) => p + 1)}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    disabled={previewPage === totalPages - 1}
                    onClick={() => setPreviewPage(totalPages - 1)}
                  >
                    <ChevronsRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-4">
            <div className="flex gap-3">
              <Button
                variant="outline"
                onClick={() => setStep("map")}
                data-testid="button-preview-back"
                disabled={importing}
              >
                Back
              </Button>
              <Button
                onClick={doImport}
                disabled={importing || selectedRowIndices.size === 0}
                data-testid="button-confirm-import"
              >
                {importing
                  ? `Importing...`
                  : `Import ${selectedRowIndices.size} Transactions`}
              </Button>
            </div>
            {importing && importProgress !== null && (
              <div className="space-y-1.5 max-w-sm">
                <div className="flex justify-between text-xs text-muted-foreground font-medium">
                  <span>Import progress</span>
                  <span>{importProgress}%</span>
                </div>
                <Progress value={importProgress} className="h-2" />
              </div>
            )}
          </div>
        </div>
      )}

      {step === "preview" && importSource === "tddi" && (
        <div className="space-y-4">
          <Tabs
            value={activeAccountTabId}
            onValueChange={handleTabChange}
            className="w-full"
          >
            <TabsList className="mb-2">
              {uniqueAssociatedAccountIds.map((accId) => {
                const acc = accounts.find((a) => a.id === accId);
                const count = (tddiParsedTransactions[accId] || []).length;
                return (
                  <TabsTrigger key={accId} value={accId}>
                    {acc ? acc.name : "Unknown Account"} ({count})
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <Tabs
                value={filterTab}
                onValueChange={(v) => setFilterTab(v as any)}
              >
                <TabsList className="h-8">
                  <TabsTrigger value="all" className="text-xs px-2.5 h-7">
                    All ({activeAllCount})
                  </TabsTrigger>
                  {activeErrorCount > 0 && (
                    <TabsTrigger
                      value="errors"
                      className="text-xs px-2.5 h-7 data-[state=active]:bg-rose-100 data-[state=active]:text-rose-800 bg-rose-50/50 text-rose-700"
                    >
                      Errors ({activeErrorCount})
                    </TabsTrigger>
                  )}
                  {activeDuplicateCount > 0 && (
                    <TabsTrigger
                      value="duplicates"
                      className="text-xs px-2.5 h-7 data-[state=active]:bg-amber-100 data-[state=active]:text-amber-800 bg-amber-50/50 text-amber-700"
                    >
                      Duplicates ({activeDuplicateCount})
                    </TabsTrigger>
                  )}
                </TabsList>
              </Tabs>
              <Input
                placeholder="Search ticker, type..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 w-64 text-xs bg-background"
              />
            </div>

            <div className="flex items-center gap-2">
              {filterTab === "errors" && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-rose-200"
                  onClick={() => {
                    const errorsToDelete = new Set(
                      (tddiParsedTransactions[activeAccountTabId] || [])
                        .filter(
                          (r) =>
                            !r.valid && selectedRowIndices.has(r.originalIndex),
                        )
                        .map((r) => r.originalIndex),
                    );
                    setTddiParsedTransactions((prev) => ({
                      ...prev,
                      [activeAccountTabId]: (
                        prev[activeAccountTabId] || []
                      ).filter((r) => !errorsToDelete.has(r.originalIndex)),
                    }));
                    setSelectedRowIndices((prev) => {
                      const next = new Set(prev);
                      errorsToDelete.forEach((idx) => next.delete(idx));
                      return next;
                    });
                  }}
                >
                  Delete Selected Errors
                </Button>
              )}
              {filterTab === "duplicates" && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-amber-600 hover:text-amber-700 hover:bg-amber-50 border border-amber-200"
                  onClick={() => {
                    const duplicatesToDelete = new Set(
                      (tddiParsedTransactions[activeAccountTabId] || [])
                        .filter(
                          (r) =>
                            r.isDuplicate &&
                            selectedRowIndices.has(r.originalIndex),
                        )
                        .map((r) => r.originalIndex),
                    );
                    setTddiParsedTransactions((prev) => ({
                      ...prev,
                      [activeAccountTabId]: (
                        prev[activeAccountTabId] || []
                      ).filter((r) => !duplicatesToDelete.has(r.originalIndex)),
                    }));
                    setSelectedRowIndices((prev) => {
                      const next = new Set(prev);
                      duplicatesToDelete.forEach((idx) => next.delete(idx));
                      return next;
                    });
                  }}
                >
                  Delete Selected Duplicates
                </Button>
              )}
            </div>
          </div>

          {selectedRowIndices.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/40 border border-border rounded-lg px-4 py-2">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-medium">
                  {selectedRowIndices.size} selected
                </span>
                <div className="h-4 w-px bg-border" />
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    Account:
                  </span>
                  <div className="w-44">
                    <SearchableSelect
                      value=""
                      onValueChange={handleBulkSetAccount}
                      options={eligibleAccountOptions}
                      placeholder="Assign account..."
                      searchPlaceholder="Search accounts..."
                      className="h-7 text-xs bg-background"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    Type:
                  </span>
                  <div className="w-40">
                    <SearchableSelect
                      value=""
                      onValueChange={handleBulkSetType}
                      options={txTypeOptions}
                      placeholder="Set type..."
                      searchPlaceholder="Search types..."
                      className="h-7 text-xs bg-background"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    Security:
                  </span>
                  <div className="w-48">
                    <SearchableSelect
                      value=""
                      onValueChange={handleBulkSetSecurity}
                      options={securitySelectOptions}
                      allowCustom={true}
                      placeholder="Set security..."
                      searchPlaceholder="Search or type ticker..."
                      className="h-7 text-xs bg-background"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    Currency:
                  </span>
                  <Select
                    value=""
                    onValueChange={(val) =>
                      handleBulkSetCurrency(val as "CAD" | "USD")
                    }
                  >
                    <SelectTrigger className="h-7 w-24 text-xs bg-background">
                      <SelectValue placeholder="Currency" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CAD">CAD</SelectItem>
                      <SelectItem value="USD">USD</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-border overflow-hidden">
            <div className="overflow-x-auto max-h-[450px]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted/80 z-10">
                  <tr className="border-b border-border">
                    <th className="w-10 px-3 py-2 text-center">
                      <Checkbox
                        checked={allDisplayedTddiSelected}
                        onCheckedChange={(checked) => {
                          const next = new Set(selectedRowIndices);
                          if (checked) {
                            selectableDisplayedTddiRows.forEach((r) => {
                              next.add(r.originalIndex);
                            });
                          } else {
                            selectableDisplayedTddiRows.forEach((r) => {
                              next.delete(r.originalIndex);
                            });
                          }
                          setSelectedRowIndices(next);
                        }}
                      />
                    </th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground w-12">
                      Row
                    </th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground w-28">
                      Status
                    </th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground">
                      Date
                    </th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground w-40">
                      Account
                    </th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground w-40">
                      Type
                    </th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground w-44">
                      Ticker
                    </th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground w-40">
                      Security
                    </th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">
                      Shares
                    </th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">
                      Amount
                    </th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground">
                      Commission
                    </th>
                    <th className="text-center px-3 py-2 font-medium text-muted-foreground w-24">
                      Currency
                    </th>
                    <th className="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {displayedTddiRows
                    .slice(
                      previewPage * PREVIEW_PAGE_SIZE,
                      (previewPage + 1) * PREVIEW_PAGE_SIZE,
                    )
                    .map((r) => {
                      const rowTypeOptions =
                        r.type && !dynamicTxTypes.includes(r.type)
                          ? [r.type, ...dynamicTxTypes]
                          : dynamicTxTypes;
                      const rowSecOptions =
                        r.symbol &&
                        !securitySelectOptions.some(
                          (o) => o.value === r.symbol?.toUpperCase(),
                        )
                          ? [
                              ...securitySelectOptions,
                              {
                                value: r.symbol.toUpperCase(),
                                label: `${r.symbol.toUpperCase()} — ${r.securityName || "New Security"}`,
                              },
                            ]
                          : securitySelectOptions;
                      return (
                        <tr
                          key={r.originalIndex}
                          className={cn(
                            "border-b border-border last:border-0 hover:bg-muted/30",
                            !r.valid && "bg-rose-50",
                          )}
                        >
                          <td className="w-10 px-3 py-1.5 text-center">
                            <Checkbox
                              disabled={!r.valid && filterTab !== "errors"}
                              checked={selectedRowIndices.has(r.originalIndex)}
                              onCheckedChange={(checked) => {
                                const next = new Set(selectedRowIndices);
                                if (checked) {
                                  next.add(r.originalIndex);
                                } else {
                                  next.delete(r.originalIndex);
                                }
                                setSelectedRowIndices(next);
                              }}
                            />
                          </td>
                          <td className="px-3 py-1.5 font-mono text-muted-foreground">
                            {r.originalIndex}
                          </td>
                          <td className="px-3 py-1.5">
                            {!r.valid ? (
                              <div className="flex items-center gap-1 text-rose-500 font-medium">
                                <AlertCircle
                                  className="h-3.5 w-3.5"
                                  aria-label={r.error}
                                />
                                <span>Error</span>
                              </div>
                            ) : r.isDuplicate ? (
                              <div className="space-y-0.5">
                                <Badge
                                  variant="outline"
                                  className="border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-50 text-[10px] py-0 px-1"
                                >
                                  Potential Duplicate
                                </Badge>
                                {r.duplicateOf && (
                                  <div
                                    className="text-[9px] text-amber-600 font-mono truncate max-w-[120px]"
                                    title={r.duplicateOf}
                                  >
                                    Matches: {r.duplicateOf}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <Badge
                                variant="outline"
                                className="border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-50 text-[10px] py-0 px-1"
                              >
                                New
                              </Badge>
                            )}
                          </td>
                          <td className="px-3 py-1.5 font-mono">
                            {r.date || (
                              <span className="text-rose-500">invalid</span>
                            )}
                          </td>
                          <td className="px-2 py-1">
                            <Select
                              value={r.assignedAccountId || activeAccountTabId}
                              onValueChange={(val) =>
                                updatePreviewRow(r.originalIndex, (row) => ({
                                  ...row,
                                  assignedAccountId: val,
                                }))
                              }
                            >
                              <SelectTrigger className="h-7 w-36 text-xs">
                                <SelectValue placeholder="Select account" />
                              </SelectTrigger>
                              <SelectContent>
                                {eligibleAccounts.map((a) => (
                                  <SelectItem key={a.id} value={a.id}>
                                    {a.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="px-2 py-1">
                            <Select
                              value={r.type || "Buy"}
                              onValueChange={(val) =>
                                updatePreviewRow(r.originalIndex, (row) => ({
                                  ...row,
                                  type: val,
                                }))
                              }
                            >
                              <SelectTrigger className="h-7 w-36 text-xs">
                                <SelectValue placeholder="Type" />
                              </SelectTrigger>
                              <SelectContent>
                                {rowTypeOptions.map((t) => (
                                  <SelectItem key={t} value={t}>
                                    {t}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="px-2 py-1 font-mono">
                            <div className="flex items-center gap-1">
                              <div className="w-36">
                                <SearchableSelect
                                  value={
                                    r.symbol ? r.symbol.toUpperCase() : "none"
                                  }
                                  onValueChange={(val) =>
                                    updatePreviewRow(r.originalIndex, (row) =>
                                      applySecurityToRow(row, val),
                                    )
                                  }
                                  options={rowSecOptions}
                                  allowCustom={true}
                                  placeholder="— No Security —"
                                  searchPlaceholder="Ticker or name..."
                                  className="h-7 text-xs font-mono"
                                />
                              </div>
                              {r.isNewSecurity && (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] px-1 py-0 h-4 uppercase shrink-0"
                                >
                                  New
                                </Badge>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-1">
                            <Input
                              value={r.securityName || ""}
                              placeholder="Security name..."
                              onChange={(e) =>
                                updatePreviewRow(r.originalIndex, (row) => ({
                                  ...row,
                                  securityName: e.target.value || undefined,
                                }))
                              }
                              className="h-7 w-36 text-xs"
                            />
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {r.shares ?? "—"}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {r.amount}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {r.commission ?? "—"}
                          </td>
                          <td className="px-2 py-1 text-center font-mono">
                            <Select
                              value={r.currency || "CAD"}
                              onValueChange={(val) =>
                                updatePreviewRow(r.originalIndex, (row) => ({
                                  ...row,
                                  currency: val as "CAD" | "USD",
                                }))
                              }
                            >
                              <SelectTrigger className="h-7 w-20 text-xs font-mono mx-auto">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="CAD">CAD</SelectItem>
                                <SelectItem value="USD">USD</SelectItem>
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="px-3 py-1.5 text-right flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-xs"
                              onClick={() => {
                                setResolveRowIdx(r.originalIndex);
                                setResolveData(r);
                              }}
                            >
                              Resolve
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-xs text-rose-500 hover:text-rose-600 hover:bg-rose-50"
                              onClick={() => {
                                setSelectedRowIndices((prev) => {
                                  const next = new Set(prev);
                                  next.delete(r.originalIndex);
                                  return next;
                                });
                                setTddiParsedTransactions((prev) => ({
                                  ...prev,
                                  [activeAccountTabId]: (
                                    prev[activeAccountTabId] || []
                                  ).filter(
                                    (x) => x.originalIndex !== r.originalIndex,
                                  ),
                                }));
                              }}
                            >
                              Delete
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          {displayedTddiRows.length > PREVIEW_PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-border pt-4">
              <span className="text-xs text-muted-foreground">
                Showing {previewPage * PREVIEW_PAGE_SIZE + 1} to{" "}
                {Math.min(
                  (previewPage + 1) * PREVIEW_PAGE_SIZE,
                  displayedTddiRows.length,
                )}{" "}
                of {displayedTddiRows.length} transactions
              </span>
              <div className="flex gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8"
                  onClick={() => setPreviewPage(0)}
                  disabled={previewPage === 0}
                >
                  <ChevronLeft className="h-4 w-4 mr-0.5" /> First
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8"
                  onClick={() => setPreviewPage((p) => Math.max(0, p - 1))}
                  disabled={previewPage === 0}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8"
                  onClick={() => setPreviewPage((p) => p + 1)}
                  disabled={
                    (previewPage + 1) * PREVIEW_PAGE_SIZE >=
                    displayedTddiRows.length
                  }
                >
                  Next
                </Button>
              </div>
            </div>
          )}

          {importing && importProgress !== null && (
            <div className="space-y-1.5 max-w-md">
              <div className="flex justify-between text-xs font-semibold">
                <span>Importing transactions...</span>
                <span>{importProgress}%</span>
              </div>
              <Progress value={importProgress} className="h-2" />
            </div>
          )}

          <div className="flex justify-between pt-4 border-t">
            <Button
              variant="outline"
              onClick={() => setStep("associate")}
              disabled={importing}
            >
              Back
            </Button>
            <div className="flex gap-3">
              <Button
                variant="outline"
                onClick={() => doTddiImport(activeAccountTabId)}
                disabled={importing}
              >
                Import{" "}
                {accounts.find((a) => a.id === activeAccountTabId)?.name ||
                  "Active Account"}{" "}
                Only
              </Button>
              <Button onClick={() => doTddiImport()} disabled={importing}>
                Import All Accounts
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Step 4: Done */}
      {step === "done" && (
        <div className="text-center py-12 space-y-4">
          <div className="w-14 h-14 rounded-full bg-emerald-100 flex items-center justify-center mx-auto">
            <Check className="h-7 w-7 text-emerald-600" />
          </div>
          <p className="text-lg font-semibold">Import Complete</p>
          <p className="text-sm text-muted-foreground">
            Your transactions have been added successfully.
          </p>
          <div className="flex justify-center gap-3">
            <Button
              onClick={() => {
                setStep("upload");
                setHeaders([]);
                setRawRows([]);
                setParsed([]);
                setScannedStatements([]);
              }}
              data-testid="button-import-again"
            >
              Import Another File
            </Button>
            {selectedAccountId && (
              <Button variant="outline" asChild>
                <Link href={`/transactions?account=${selectedAccountId}`}>
                  View Transactions
                </Link>
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Create Portfolio/Account Dialog */}
      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Portfolio & Account</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Portfolio Name</Label>
              <Input
                value={newPortName}
                onChange={(e) => setNewPortName(e.target.value)}
                placeholder="e.g. Retirement Savings"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Account Name</Label>
              <Input
                value={newAccName}
                onChange={(e) => setNewAccName(e.target.value)}
                placeholder="e.g. Wealthsimple RRSP"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Account Type</Label>
                <Select value={newAccType} onValueChange={setNewAccType}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(
                      [
                        "RRSP",
                        "TFSA",
                        "RESP",
                        "Non-Registered",
                        "LIRA",
                        "FHSA",
                      ] as const
                    ).map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Currency</Label>
                <Select
                  value={newAccCurrency}
                  onValueChange={setNewAccCurrency}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CAD">CAD</SelectItem>
                    <SelectItem value="USD">USD</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowCreateDialog(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleCreatePortfolioAndAccount}
              disabled={!newPortName.trim() || !newAccName.trim()}
            >
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resolve Dialog */}
      <Dialog
        open={resolveRowIdx !== null}
        onOpenChange={(open) => !open && setResolveRowIdx(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resolve Row {resolveData.originalIndex}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-4">
            <div className="space-y-2">
              <Label>Account</Label>
              <Select
                value={
                  resolveData.assignedAccountId ||
                  (importSource === "csv"
                    ? selectedAccountId
                    : activeAccountTabId)
                }
                onValueChange={(v) =>
                  setResolveData((d) => ({ ...d, assignedAccountId: v }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  {eligibleAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} ({a.type})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Date</Label>
              <Input
                value={resolveData.date || ""}
                onChange={(e) =>
                  setResolveData((d) => ({ ...d, date: e.target.value }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Type</Label>
              <Select
                value={resolveData.type || ""}
                onValueChange={(v) =>
                  setResolveData((d) => ({ ...d, type: v }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent
                  position="popper"
                  className="max-h-[300px] overflow-y-auto"
                >
                  {(resolveData.type &&
                  !dynamicTxTypes.includes(resolveData.type)
                    ? [resolveData.type, ...dynamicTxTypes]
                    : dynamicTxTypes
                  ).map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Security</Label>
              <SearchableSelect
                value={
                  resolveData.symbol
                    ? resolveData.symbol.toUpperCase()
                    : "none"
                }
                onValueChange={(val) =>
                  setResolveData((d) =>
                    applySecurityToRow(d as ParsedRow, val),
                  )
                }
                options={
                  resolveData.symbol &&
                  !securitySelectOptions.some(
                    (o) => o.value === resolveData.symbol?.toUpperCase(),
                  )
                    ? [
                        ...securitySelectOptions,
                        {
                          value: resolveData.symbol.toUpperCase(),
                          label: `${resolveData.symbol.toUpperCase()} — ${resolveData.securityName || "New Security"}`,
                        },
                      ]
                    : securitySelectOptions
                }
                allowCustom={true}
                placeholder="Select or type ticker..."
                searchPlaceholder="Search securities..."
              />
            </div>
            <div className="space-y-2">
              <Label>Ticker</Label>
              <Input
                value={resolveData.symbol || ""}
                onChange={(e) => {
                  const sym = e.target.value.toUpperCase();
                  const existing = securities.find(
                    (s) => (s.symbol || "").toUpperCase() === sym,
                  );
                  setResolveData((d) => ({
                    ...d,
                    symbol: sym || undefined,
                    securityName: existing ? existing.name : d.securityName,
                    isNewSecurity: sym ? !existing : false,
                  }));
                }}
              />
            </div>
            <div className="space-y-2">
              <Label>Security Name</Label>
              <Input
                value={resolveData.securityName || ""}
                onChange={(e) =>
                  setResolveData((d) => ({
                    ...d,
                    securityName: e.target.value || undefined,
                  }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Amount</Label>
              <Input
                type="number"
                step="0.01"
                value={resolveData.amount || 0}
                onChange={(e) =>
                  setResolveData((d) => ({
                    ...d,
                    amount: parseFloat(e.target.value) || 0,
                  }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Currency</Label>
              <Select
                value={resolveData.currency || "CAD"}
                onValueChange={(v) =>
                  setResolveData((d) => ({
                    ...d,
                    currency: v as "CAD" | "USD",
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CAD">CAD</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Commission</Label>
              <Input
                type="number"
                step="0.01"
                value={resolveData.commission || ""}
                onChange={(e) =>
                  setResolveData((d) => ({
                    ...d,
                    commission: parseFloat(e.target.value) || undefined,
                  }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Shares</Label>
              <Input
                type="number"
                step="0.0001"
                value={resolveData.shares || ""}
                onChange={(e) =>
                  setResolveData((d) => ({
                    ...d,
                    shares: parseFloat(e.target.value) || undefined,
                  }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Price</Label>
              <Input
                type="number"
                step="0.01"
                value={resolveData.price || ""}
                onChange={(e) =>
                  setResolveData((d) => ({
                    ...d,
                    price: parseFloat(e.target.value) || undefined,
                  }))
                }
              />
            </div>
            {(resolveData.type === "currency_conversion" ||
              resolveData.type?.toLowerCase() === "currency conversion") && (
              <>
                <div className="space-y-2">
                  <Label>Target Currency</Label>
                  <Select
                    value={resolveData.targetCurrency || "USD"}
                    onValueChange={(v) =>
                      setResolveData((d) => ({
                        ...d,
                        targetCurrency: v as "CAD" | "USD",
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CAD">CAD</SelectItem>
                      <SelectItem value="USD">USD</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Target Amount</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={resolveData.targetAmount || ""}
                    onChange={(e) =>
                      setResolveData((d) => ({
                        ...d,
                        targetAmount: parseFloat(e.target.value) || undefined,
                      }))
                    }
                  />
                </div>
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResolveRowIdx(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (resolveRowIdx !== null) {
                  if (importSource === "csv") {
                    const newParsed = [...parsed];
                    const targetIdx = newParsed.findIndex(
                      (r) => r.originalIndex === resolveRowIdx,
                    );
                    if (targetIdx !== -1) {
                      const updated = {
                        ...newParsed[targetIdx],
                        ...resolveData,
                      };
                      let err;
                      if (!parseDate(updated.date || "")) err = "Invalid date";
                      else if (!updated.amount && updated.amount !== 0)
                        err = "Invalid amount";
                      updated.valid = !err;
                      updated.error = err;
                      newParsed[targetIdx] = updated as ParsedRow;
                      setParsed(newParsed);
                    }
                  } else {
                    const list = [
                      ...(tddiParsedTransactions[activeAccountTabId] || []),
                    ];
                    const targetIdx = list.findIndex(
                      (r) => r.originalIndex === resolveRowIdx,
                    );
                    if (targetIdx !== -1) {
                      const updated = { ...list[targetIdx], ...resolveData };
                      let err;
                      if (!parseDate(updated.date || "")) err = "Invalid date";
                      else if (!updated.amount && updated.amount !== 0)
                        err = "Invalid amount";
                      updated.valid = !err;
                      updated.error = err;
                      list[targetIdx] = updated as ParsedRow;
                      setTddiParsedTransactions((prev) => ({
                        ...prev,
                        [activeAccountTabId]: list,
                      }));
                    }
                  }
                }
                setResolveRowIdx(null);
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={showSaveTemplateDialog}
        onOpenChange={setShowSaveTemplateDialog}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save Import Template</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label>Template Name</Label>
              <Input
                value={templateNameForm}
                onChange={(e) => setTemplateNameForm(e.target.value)}
                placeholder="e.g. Wealthsimple Import"
                autoFocus
              />
              <p className="text-xs text-muted-foreground mt-1">
                This will save your column mappings and action mappings for
                future use.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowSaveTemplateDialog(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleSaveTemplate}
              disabled={!templateNameForm.trim()}
            >
              Save Template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
