import { useState, useCallback, useMemo, useEffect } from "react";
import { db, type ExpenseCategory, type LedgerTransaction } from "@/lib/db";
import { matchImportTransaction } from "@workspace/finance-logic";
import { parseFile, type ParsedTransaction } from "@/lib/importUtils";
import { parseDate } from "@/lib/csvUtils";
import {
  Upload,
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  Check,
  AlertCircle,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
  useLedgerTransactions,
  useLedgerSplits,
  useRules,
  useDistributionImports,
  useAccountPermissions,
} from "../hooks/useFinanceData";
import { useAuth } from "../contexts/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  cn,
  getDaysDiff as getDaysDiffUtils,
  hasEditAccessForAccount as hasEditAccess,
} from "@/lib/utils";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLocation } from "wouter";
import { SearchableSelect } from "@/components/SearchableSelect";

type Step = "upload" | "map" | "preview" | "done";

function parseDateWithFormat(
  value: string,
  format: "auto" | "MM/DD/YYYY" | "DD/MM/YYYY" | "YYYY-MM-DD",
): string | null {
  if (!value) return null;
  value = value.trim();

  if (format === "YYYY-MM-DD") {
    const m = value.match(/^(\d{4})[-/](\d{2})[-/](\d{2})$/);
    if (m) {
      const isoStr = `${m[1]}-${m[2]}-${m[3]}`;
      if (!isNaN(new Date(isoStr).getTime())) return isoStr;
    }
  } else if (format === "MM/DD/YYYY") {
    const m = value.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (m) {
      const isoStr = `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
      if (!isNaN(new Date(isoStr).getTime())) return isoStr;
    }
  } else if (format === "DD/MM/YYYY") {
    const m = value.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (m) {
      const isoStr = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
      if (!isNaN(new Date(isoStr).getTime())) return isoStr;
    }
  }

  return parseDate(value);
}

const EXPENSE_FIELDS = [
  { key: "date", label: "Date", required: true, patterns: ["date", "time"] },
  {
    key: "payee",
    label: "Payee / Description",
    required: true,
    patterns: ["payee", "description", "name", "title"],
  },
  {
    key: "amount",
    label: "Amount",
    required: true,
    patterns: ["amount", "value", "total"],
  },
  {
    key: "category",
    label: "Category",
    required: false,
    patterns: ["category", "group"],
  },
  {
    key: "memo",
    label: "Memo / Notes",
    required: false,
    patterns: ["memo", "notes"],
  },
];

type ProcessedRow = ParsedTransaction & {
  originalIndex: number;
  valid: boolean;
  error?: string;
  assignedCategoryId?: string;
  assignedAccountId?: string;
  isNewCategory?: boolean;
  autoCategorizedFromDb?: boolean;
  isDuplicate?: boolean;
  duplicateOf?: string;
};

export default function ExpenseImport() {
  const { toast } = useToast();
  const [_, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>("upload");
  const [dragging, setDragging] = useState(false);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [parsed, setParsed] = useState<ProcessedRow[]>([]);
  const [importSessionCount, setImportSessionCount] = useState(0);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<number | null>(null);

  // New state variables
  const [filterTab, setFilterTab] = useState<
    "all" | "errors" | "duplicates" | "uncategorized"
  >("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortConfig, setSortConfig] = useState<{
    key: string;
    direction: "asc" | "desc";
  } | null>(null);
  const [createdCategories, setCreatedCategories] = useState<ExpenseCategory[]>(
    [],
  );

  const accountPermissionsQuery = useAccountPermissions();
  const accountPermissions = accountPermissionsQuery.data || [];
  const { user } = useAuth();

  const hasEditAccessForAccount = (accountId: string) => {
    return hasEditAccess(accountId, user, accountPermissions);
  };

  const accounts = useAccounts().data || [];
  const categories = useCategories().data || [];
  const rules = useRules().data || [];
  const ledgerTransactions = useLedgerTransactions().data || [];

  const [categoryResolutions, setCategoryResolutions] = useState<
    Record<string, string>
  >({});

  useEffect(() => {
    if (!user) return;

    // Load mapping
    const userKeyMapping = `finney_${user.id}_expense_col_mapping`;
    const savedMapping =
      localStorage.getItem(userKeyMapping) ||
      localStorage.getItem("finney_expense_col_mapping");
    if (savedMapping) {
      try {
        setMapping(JSON.parse(savedMapping));
        if (!localStorage.getItem(userKeyMapping)) {
          localStorage.setItem(userKeyMapping, savedMapping);
        }
      } catch {}
    }

    // Load category resolutions
    const userKeyResolutions = `finney_${user.id}_expense_category_resolutions`;
    const savedResolutions =
      localStorage.getItem(userKeyResolutions) ||
      localStorage.getItem("finney_expense_category_resolutions");
    if (savedResolutions) {
      try {
        setCategoryResolutions(JSON.parse(savedResolutions));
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
      `finney_${user.id}_expense_col_mapping`,
      JSON.stringify(mapping),
    );
  }, [mapping, user]);

  // Save resolutions whenever they change
  useEffect(() => {
    if (!user) return;
    localStorage.setItem(
      `finney_${user.id}_expense_category_resolutions`,
      JSON.stringify(categoryResolutions),
    );
  }, [categoryResolutions, user]);

  const allCategories = useMemo(() => {
    const map = new Map<string, ExpenseCategory>();
    (categories || []).forEach((c) => map.set(c.id, c));
    createdCategories.forEach((c) => map.set(c.id, c));
    return Array.from(map.values());
  }, [categories, createdCategories]);

  const bankingAccounts = useMemo(() => {
    return (accounts || [])
      .filter((a) =>
        [
          "Checking",
          "Savings",
          "Credit Card",
          "Cash",
          "Line of Credit",
          "Expenses",
        ].includes(a.type as string),
      )
      .filter((a) => hasEditAccessForAccount(a.id));
  }, [accounts, accountPermissions, user]);

  const bankingAccountOptions = useMemo(() => {
    return bankingAccounts.map((a) => ({ value: a.id, label: a.name }));
  }, [bankingAccounts]);

  const handleSort = (key: string) => {
    setSortConfig((current) => {
      if (current?.key === key) {
        return current.direction === "asc" ? { key, direction: "desc" } : null;
      }
      return { key, direction: "asc" };
    });
  };

  const handleAddCategory = useCallback(
    async (customVal: string): Promise<string> => {
      const trimmed = customVal.trim();
      if (!trimmed) return "";

      let group = "General";
      let name = trimmed;
      if (trimmed.includes(":")) {
        const parts = trimmed.split(":");
        group = parts[0].trim();
        name = parts
          .slice(1)
          .map((p) => p.trim())
          .join(":");
      }

      const existing = allCategories.find(
        (c) =>
          c.name.toLowerCase() === name.toLowerCase() &&
          c.group.toLowerCase() === group.toLowerCase(),
      );
      if (existing) return existing.id;

      const newId = crypto.randomUUID();
      const newCat: ExpenseCategory = {
        id: newId,
        name,
        group,
        type: "Expense",
        excludeFromExpenses: false,
      };

      await db.expenseCategories.add(newCat);
      setCreatedCategories((prev) => [...prev, newCat]);
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      toast({
        title: "Category created",
        description: `Created new category "${group}: ${name}"`,
      });
      return newId;
    },
    [allCategories, queryClient, toast],
  );

  const handleBulkSetAccount = (val: string) => {
    if (!val) return;
    const count = selectedRowIndices.size;
    setParsed((prev) =>
      prev.map((r) => {
        if (selectedRowIndices.has(r.originalIndex)) {
          return { ...r, assignedAccountId: val };
        }
        return r;
      }),
    );
    const targetAccountName =
      bankingAccounts.find((a) => a.id === val)?.name || val;
    toast({
      title: `Bulk updated ${count} transactions`,
      description: `Assigned account: ${targetAccountName}`,
    });
    setSelectedRowIndices(new Set());
  };

  const handleBulkCategorize = async (val: string) => {
    let resolvedVal = val;
    if (
      val !== "none" &&
      val !== "" &&
      !allCategories.some((c) => c.id === val)
    ) {
      resolvedVal = await handleAddCategory(val);
    }
    const categoryId =
      resolvedVal === "none" || !resolvedVal ? undefined : resolvedVal;

    setParsed((prev) =>
      prev.map((r) => {
        if (selectedRowIndices.has(r.originalIndex) && r.valid) {
          if (categoryId) {
            setCategoryResolutions((res) => ({
              ...res,
              [r.payee.trim()]: categoryId,
            }));
          }
          return { ...r, assignedCategoryId: categoryId };
        }
        return r;
      }),
    );
    toast({
      title: `Bulk updated ${selectedRowIndices.size} transactions`,
      description: `Assigned category: ${val === "none" ? "Uncategorized" : allCategories.find((c) => c.id === resolvedVal)?.name || val}`,
    });
    setSelectedRowIndices(new Set());
  };

  const handleBulkChangeSign = () => {
    setParsed((prev) =>
      prev.map((r) => {
        if (selectedRowIndices.has(r.originalIndex)) {
          return { ...r, amount: -r.amount };
        }
        return r;
      }),
    );
    toast({
      title: "Amounts inverted",
      description: `Inverted sign of ${selectedRowIndices.size} selected transactions`,
    });
  };

  const handleBulkDelete = () => {
    if (
      !confirm(
        `Delete ${selectedRowIndices.size} transactions from the import preview?`,
      )
    )
      return;
    setParsed((prev) =>
      prev.filter((r) => !selectedRowIndices.has(r.originalIndex)),
    );
    setSelectedRowIndices(new Set());
    toast({
      title: "Transactions deleted",
      description: "Removed selected transactions from preview",
    });
  };

  const SortIcon = ({ column }: { column: string }) => {
    if (sortConfig?.key !== column) return null;
    return (
      <span className="ml-1 inline-block text-[10px]">
        {sortConfig.direction === "asc" ? "▲" : "▼"}
      </span>
    );
  };

  const [resolveRowIdx, setResolveRowIdx] = useState<number | null>(null);
  const [resolveData, setResolveData] = useState<Partial<ProcessedRow>>({});
  const [processing, setProcessing] = useState(false);
  const [processingProgress, setProcessingProgress] = useState(0);

  const [expenseTemplates, setExpenseTemplates] = useState<
    Record<string, Record<string, string>>
  >({});
  const [templateNameForm, setTemplateNameForm] = useState("");
  const [showSaveTemplateDialog, setShowSaveTemplateDialog] = useState(false);
  const [dateFormat, setDateFormat] = useState<
    "auto" | "MM/DD/YYYY" | "DD/MM/YYYY" | "YYYY-MM-DD"
  >("auto");

  useEffect(() => {
    if (!user) return;

    // Load templates
    const userKeyTemplates = `finney_${user.id}_expense_templates`;
    const savedTemplates =
      localStorage.getItem(userKeyTemplates) ||
      localStorage.getItem("finney_expense_templates");
    if (savedTemplates) {
      try {
        setExpenseTemplates(JSON.parse(savedTemplates));
        if (!localStorage.getItem(userKeyTemplates)) {
          localStorage.setItem(userKeyTemplates, savedTemplates);
        }
      } catch {}
    }

    // Load date format
    const userKeyDateFormat = `finney_${user.id}_expense_date_format`;
    const savedDateFormat =
      localStorage.getItem(userKeyDateFormat) ||
      localStorage.getItem("finney_expense_date_format");
    if (savedDateFormat) {
      setDateFormat(savedDateFormat as any);
      if (!localStorage.getItem(userKeyDateFormat)) {
        localStorage.setItem(userKeyDateFormat, savedDateFormat);
      }
    }
  }, [user]);

  // Save templates whenever they change
  useEffect(() => {
    if (!user) return;
    localStorage.setItem(
      `finney_${user.id}_expense_templates`,
      JSON.stringify(expenseTemplates),
    );
  }, [expenseTemplates, user]);

  // Save date format whenever it changes
  useEffect(() => {
    if (!user) return;
    localStorage.setItem(`finney_${user.id}_expense_date_format`, dateFormat);
  }, [dateFormat, user]);

  // Auto-select from URL or first account if none selected
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const type = params.get("type");
    const acctId = params.get("account");

    if (type === "investment") {
      setLocation(
        `/import${acctId ? `?account=${encodeURIComponent(acctId)}` : ""}`,
      );
      return;
    }

    if (acctId && accounts.length > 0) {
      const acct = accounts.find((a) => a.id === acctId);
      if (acct) {
        const isBanking = [
          "Checking",
          "Savings",
          "Credit Card",
          "Cash",
          "Line of Credit",
          "Expenses",
        ].includes(acct.type as string);
        if (!isBanking) {
          setLocation(`/import?account=${encodeURIComponent(acctId)}`);
          return;
        }
        setSelectedAccountId(acctId);
        return;
      }
    }

    if (acctId && bankingAccounts.some((a) => a.id === acctId)) {
      setSelectedAccountId(acctId);
    } else if (!selectedAccountId && bankingAccounts.length > 0) {
      setSelectedAccountId(bankingAccounts[0].id);
    }
  }, [accounts, bankingAccounts, selectedAccountId, setLocation]);

  // Selection state
  const [selectedRowIndices, setSelectedRowIndices] = useState<Set<number>>(
    new Set(),
  );
  const [lastInitializedKey, setLastInitializedKey] = useState("");

  // Days difference helper
  const getDaysDiff = useCallback(getDaysDiffUtils, []);

  // Payee match helper
  const isPayeeMatch = useCallback((p1: string, p2: string): boolean => {
    const s1 = p1.toLowerCase().trim();
    const s2 = p2.toLowerCase().trim();
    if (!s1 || !s2) return false;

    // 1. Case-insensitive substring inclusion
    if (s1 === s2 || s1.includes(s2) || s2.includes(s1)) {
      return true;
    }

    // 2. Word token intersection ratio (>= 50% matching tokens with length > 2 chars)
    const tokens1 = s1.split(/\s+/).filter((t) => t.length > 2);
    const tokens2 = s2.split(/\s+/).filter((t) => t.length > 2);
    if (tokens1.length > 0 && tokens2.length > 0) {
      const set1 = new Set(tokens1);
      const set2 = new Set(tokens2);
      const intersection = [...set1].filter((t) => set2.has(t));
      const minLen = Math.min(set1.size, set2.size);
      if (minLen > 0 && intersection.length / minLen >= 0.5) {
        return true;
      }
    }

    // 3. Levenshtein distance similarity (>= 80% similarity for strings > 4 chars)
    if (s1.length > 4 && s2.length > 4) {
      const track = Array(s2.length + 1)
        .fill(null)
        .map(() => Array(s1.length + 1).fill(null));
      for (let i = 0; i <= s1.length; i += 1) {
        track[0][i] = i;
      }
      for (let j = 0; j <= s2.length; j += 1) {
        track[j][0] = j;
      }
      for (let j = 1; j <= s2.length; j += 1) {
        for (let i = 1; i <= s1.length; i += 1) {
          const indicator = s1[i - 1] === s2[j - 1] ? 0 : 1;
          track[j][i] = Math.min(
            track[j][i - 1] + 1, // deletion
            track[j - 1][i] + 1, // insertion
            track[j - 1][i - 1] + indicator, // substitution
          );
        }
      }
      const distance = track[s2.length][s1.length];
      const maxLen = Math.max(s1.length, s2.length);
      const similarity = 1 - distance / maxLen;
      if (similarity >= 0.8) {
        return true;
      }
    }

    return false;
  }, []);

  // Compute duplicate status dynamically using fuzzy matching
  const processedRows = useMemo(() => {
    if (!selectedAccountId || !ledgerTransactions.length) {
      return parsed.map((r) => ({ ...r, isDuplicate: false }));
    }

    const txsByAccount = new Map<string, typeof ledgerTransactions>();
    for (const t of ledgerTransactions) {
      if (!t.accountId) continue;
      const list = txsByAccount.get(t.accountId);
      if (list) list.push(t);
      else txsByAccount.set(t.accountId, [t]);
    }

    return parsed.map((r) => {
      if (!r.valid || !r.date) return { ...r, isDuplicate: false };

      const rowAccountId = r.assignedAccountId || selectedAccountId;
      const existingTxs = txsByAccount.get(rowAccountId) || [];

      const match = matchImportTransaction(
        {
          date: r.date,
          amount: r.amount,
          payee: r.payee,
          accountId: rowAccountId,
        },
        existingTxs,
        {
          dateToleranceDays: 3,
          amountTolerance: 0.01,
          similarityThreshold: 0.72,
        },
      );

      return {
        ...r,
        isDuplicate: match.isDuplicate,
        duplicateOf: match.isDuplicate ? match.reason : undefined,
      };
    });
  }, [parsed, selectedAccountId, ledgerTransactions]);

  const displayedRows = useMemo(() => {
    let sorted = [...processedRows];
    if (filterTab === "errors") {
      sorted = sorted.filter((r) => !r.valid);
    } else if (filterTab === "duplicates") {
      sorted = sorted.filter((r) => r.isDuplicate);
    } else if (filterTab === "uncategorized") {
      sorted = sorted.filter((r) => r.valid && !r.assignedCategoryId);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      sorted = sorted.filter((r) => {
        const payeeMatch = r.payee.toLowerCase().includes(q);
        const memoMatch = r.memo?.toLowerCase().includes(q) || false;
        const dateMatch = r.date?.toLowerCase().includes(q) || false;
        const amountMatch = r.amount.toString().includes(q);

        let categoryMatch = false;
        if (r.assignedCategoryId) {
          const cat = allCategories.find((c) => c.id === r.assignedCategoryId);
          if (cat) {
            const label =
              cat.group === cat.name ? cat.name : `${cat.group}:${cat.name}`;
            categoryMatch = label.toLowerCase().includes(q);
          }
        }

        return (
          payeeMatch || memoMatch || dateMatch || amountMatch || categoryMatch
        );
      });
    }

    if (sortConfig) {
      const { key, direction } = sortConfig;
      sorted.sort((a, b) => {
        let valA = a[key as keyof ProcessedRow] as any;
        let valB = b[key as keyof ProcessedRow] as any;

        if (key === "category") {
          const catA = allCategories.find((c) => c.id === a.assignedCategoryId);
          const catB = allCategories.find((c) => c.id === b.assignedCategoryId);
          valA = catA
            ? catA.group === catA.name
              ? catA.name
              : `${catA.group}:${catA.name}`
            : "";
          valB = catB
            ? catB.group === catB.name
              ? catB.name
              : `${catB.group}:${catB.name}`
            : "";
        }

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
    }

    return sorted;
  }, [processedRows, filterTab, searchQuery, sortConfig, allCategories]);

  // Master toggle helper
  const selectableDisplayedRows = useMemo(() => {
    if (filterTab === "errors") {
      return displayedRows;
    }
    if (filterTab === "duplicates") {
      return displayedRows;
    }
    return displayedRows.filter((r) => r.valid);
  }, [displayedRows, filterTab]);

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
    return processedRows.filter(
      (r) => r.isDuplicate && selectedRowIndices.has(r.originalIndex),
    ).length;
  }, [processedRows, selectedRowIndices]);

  const duplicateCount = useMemo(() => {
    return processedRows.filter((r) => r.isDuplicate).length;
  }, [processedRows]);

  const sortedCategoriesForDropdown = useMemo(() => {
    return [...allCategories].sort((a, b) => {
      const labelA = a.group === a.name ? a.name : `${a.group}:${a.name}`;
      const labelB = b.group === b.name ? b.name : `${b.group}:${b.name}`;
      return labelA.localeCompare(labelB);
    });
  }, [allCategories]);

  const [previewPage, setPreviewPage] = useState(0);
  const PREVIEW_PAGE_SIZE = 50;

  const paginatedPreviewRows = useMemo(() => {
    const start = previewPage * PREVIEW_PAGE_SIZE;
    return displayedRows.slice(start, start + PREVIEW_PAGE_SIZE);
  }, [displayedRows, previewPage]);

  const totalPages = useMemo(() => {
    return Math.ceil(displayedRows.length / PREVIEW_PAGE_SIZE);
  }, [displayedRows.length]);

  useEffect(() => {
    setPreviewPage(0);
  }, [filterTab, searchQuery, sortConfig]);

  useEffect(() => {
    const maxPage = Math.max(
      0,
      Math.ceil(displayedRows.length / PREVIEW_PAGE_SIZE) - 1,
    );
    if (previewPage > maxPage) {
      setPreviewPage(maxPage);
    }
  }, [displayedRows.length, previewPage]);

  useEffect(() => {
    const errorCount = parsed.filter((r) => !r.valid).length;
    if (errorCount === 0 && filterTab === "errors") {
      setFilterTab("all");
    }
    const dupCount = processedRows.filter((r) => r.isDuplicate).length;
    if (dupCount === 0 && filterTab === "duplicates") {
      setFilterTab("all");
    }
  }, [parsed, processedRows, filterTab]);

  // Reset defaults on account/parse change
  useEffect(() => {
    const currentKey = `${importSessionCount}-${selectedAccountId}`;
    if (currentKey !== lastInitializedKey) {
      const initialSelected = new Set<number>();
      processedRows.forEach((r) => {
        if (r.valid) {
          initialSelected.add(r.originalIndex);
        }
      });
      setSelectedRowIndices(initialSelected);
      setLastInitializedKey(currentKey);
      setPreviewPage(0);
    }
  }, [
    processedRows,
    selectedAccountId,
    lastInitializedKey,
    importSessionCount,
  ]);

  async function handleFile(file: File) {
    try {
      const result = await parseFile(file);
      setImportSessionCount((c) => c + 1);

      if (result.type === "csv") {
        setHeaders(result.headers);
        setRawRows(result.rows);

        const autoMap: Record<string, string> = {};
        for (const field of EXPENSE_FIELDS) {
          const matches = field.patterns;
          for (const hdr of result.headers) {
            if (matches.some((m) => hdr.toLowerCase().includes(m))) {
              autoMap[field.key] = hdr;
              break;
            }
          }
        }

        const savedMappingStr = user
          ? localStorage.getItem(`finney_${user.id}_expense_col_mapping`) ||
            localStorage.getItem("finney_expense_col_mapping")
          : localStorage.getItem("finney_expense_col_mapping");
        let savedMapping: Record<string, string> = {};
        try {
          if (savedMappingStr) savedMapping = JSON.parse(savedMappingStr);
        } catch (e) {}

        const finalMap = { ...autoMap };
        for (const key of Object.keys(savedMapping)) {
          if (savedMapping[key] && result.headers.includes(savedMapping[key])) {
            finalMap[key] = savedMapping[key];
          }
        }
        setMapping(finalMap);
        setStep("map");
      } else {
        await processTransactions(result.txs);
      }
    } catch (e: any) {
      toast({
        title: "Error parsing file",
        description: e.message,
        variant: "destructive",
      });
    }
  }

  async function handleLoadTemplate(name: string) {
    if (!expenseTemplates[name]) return;
    setMapping(expenseTemplates[name]);
    toast({ title: `Loaded template: ${name}` });
  }

  function handleSaveTemplate() {
    if (!templateNameForm.trim()) return;
    setExpenseTemplates((prev) => ({
      ...prev,
      [templateNameForm]: mapping,
    }));
    setShowSaveTemplateDialog(false);
    toast({ title: "Template saved" });
  }

  async function applyMapping() {
    const txs: ParsedTransaction[] = rawRows.map((r) => {
      const dateRaw = mapping.date ? r[mapping.date] : "";
      const date = parseDateWithFormat(dateRaw, dateFormat) || "";
      let amountStr = (mapping.amount ? r[mapping.amount] : "0")
        .trim()
        .replace(/[$, ]/g, "");
      let isNegative = false;
      if (amountStr.startsWith("(") && amountStr.endsWith(")")) {
        isNegative = true;
        amountStr = amountStr.slice(1, -1);
      } else if (amountStr.startsWith("-")) {
        isNegative = true;
        amountStr = amountStr.substring(1);
      }
      const amountRaw = (parseFloat(amountStr) || 0) * (isNegative ? -1 : 1);
      const payee = mapping.payee ? r[mapping.payee] : "Unknown Payee";
      const category = mapping.category ? r[mapping.category] : undefined;
      const memo = mapping.memo ? r[mapping.memo] : undefined;
      return { date, amount: amountRaw, payee, category, memo };
    });

    await processTransactions(txs);
  }

  async function processTransactions(txs: ParsedTransaction[]) {
    try {
      setProcessing(true);
      setProcessingProgress(0);
      await new Promise((r) => setTimeout(r, 10)); // Force render loading dialog

      const currentDbCats =
        (await db.expenseCategories.toArray()) as ExpenseCategory[];
      const rulesArr = [...(rules || [])].sort(
        (a, b) => b.priority - a.priority,
      );

      // Build payee -> category history map (precedence 3)
      const payeeCategoryMap = new Map<
        string,
        { categoryId: string; date: string }
      >();
      for (const t of ledgerTransactions) {
        if (t.categoryId) {
          const key = t.payee.toLowerCase().trim();
          const existing = payeeCategoryMap.get(key);
          if (
            !existing ||
            new Date(t.date).getTime() > new Date(existing.date).getTime()
          ) {
            payeeCategoryMap.set(key, {
              categoryId: t.categoryId,
              date: t.date,
            });
          }
        }
      }

      const processed: ProcessedRow[] = [];
      const newCats: ExpenseCategory[] = [];
      let idx = 0;
      const total = txs.length;

      for (let i = 0; i < total; i++) {
        const tx = txs[i];
        let assignedCategoryId: string | undefined;
        let isNewCategory = false;
        let autoCategorizedFromDb = false;

        // 1. Mapped directly from CSV column
        if (tx.category) {
          const catStr = tx.category.trim();
          let group = catStr;
          let name = catStr;

          if (catStr.includes(":")) {
            const parts = catStr.split(":");
            group = parts[0].trim();
            name = parts
              .slice(1)
              .map((p) => p.trim())
              .join(":");
          }

          let existing = currentDbCats.find(
            (c) =>
              c.name.toLowerCase() === name.toLowerCase() &&
              c.group.toLowerCase() === group.toLowerCase(),
          );

          if (!existing) {
            existing = {
              id: crypto.randomUUID(),
              name,
              group,
              type: "Expense",
            };
            currentDbCats.push(existing);
            newCats.push(existing);
            isNewCategory = true;
          }
          assignedCategoryId = existing.id;
        }

        // 2. Matching rule from rules database
        if (!assignedCategoryId) {
          for (const rule of rulesArr) {
            const target =
              rule.matchField === "payee" ? tx.payee : tx.memo || "";
            const t = target.toLowerCase();
            const v = rule.matchValue.toLowerCase();

            let possibleId: string | undefined;
            if (rule.matchType === "exact" && t === v) {
              possibleId = rule.assignCategoryId;
            } else if (rule.matchType === "contains" && t.includes(v)) {
              possibleId = rule.assignCategoryId;
            } else if (rule.matchType === "regex") {
              try {
                if (new RegExp(rule.matchValue, "i").test(target)) {
                  possibleId = rule.assignCategoryId;
                }
              } catch (e) {}
            }
            if (possibleId && currentDbCats.some((c) => c.id === possibleId)) {
              assignedCategoryId = possibleId;
              break;
            }
          }
        }

        // 3. Most recent matching payee from existing ledger transactions database
        if (!assignedCategoryId) {
          const match = payeeCategoryMap.get(tx.payee.toLowerCase().trim());
          if (match && currentDbCats.some((c) => c.id === match.categoryId)) {
            assignedCategoryId = match.categoryId;
            autoCategorizedFromDb = true;
          }
        }

        // 4. LocalStorage category resolutions map
        if (!assignedCategoryId) {
          const res = categoryResolutions[tx.payee.trim()];
          if (res && currentDbCats.some((c) => c.id === res)) {
            assignedCategoryId = res;
          }
        }

        processed.push({
          ...tx,
          originalIndex: idx++,
          assignedCategoryId,
          isNewCategory,
          autoCategorizedFromDb,
          valid: !!tx.date && !isNaN(tx.amount),
          error:
            !tx.date || isNaN(tx.amount) ? "Invalid date or amount" : undefined,
        });

        if (i > 0 && i % 50 === 0) {
          setProcessingProgress(Math.round((i / total) * 100));
          await new Promise((r) => setTimeout(r, 0)); // Yield to update progress
        }
      }

      if (newCats.length > 0) {
        await db.expenseCategories.bulkAdd(newCats);
        setCreatedCategories((prev) => [...prev, ...newCats]);
        await queryClient.invalidateQueries({ queryKey: ["categories"] });
      }

      setParsed(processed);
      setProcessing(false);
      setStep("preview");
    } catch (e: any) {
      setProcessing(false);
      toast({
        title: "Error processing transactions",
        description: e.message,
        variant: "destructive",
      });
    }
  }

  const onDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) await handleFile(file);
  }, []);

  async function doImport() {
    if (!selectedAccountId) {
      toast({ title: "Please select an account", variant: "destructive" });
      return;
    }
    try {
      setImporting(true);
      setImportProgress(0);
      await new Promise((r) => setTimeout(r, 10)); // Force render before blocking

      const validRows = processedRows.filter(
        (r) => r.valid && selectedRowIndices.has(r.originalIndex),
      );
      const baseTime = Date.now();
      const txs: LedgerTransaction[] = validRows.map((r, index) => ({
        id: crypto.randomUUID(),
        accountId: r.assignedAccountId || selectedAccountId,
        date: r.date,
        payee: r.payee,
        amount: r.amount,
        categoryId: r.assignedCategoryId || null,
        isSplit: false,
        memo: r.memo || null,
        tags: [],
        status: "imported",
        importId: `${r.assignedAccountId || selectedAccountId}-${r.date}-${r.amount}-${r.payee}`,
        createdAt: new Date(baseTime + index).toISOString(),
      }));

      const toImport = txs;

      const chunkSize = 250;
      for (let i = 0; i < toImport.length; i += chunkSize) {
        const chunk = toImport.slice(i, i + chunkSize);
        await db.ledgerTransactions.bulkAdd(chunk);
        setImportProgress(
          Math.round(((i + chunk.length) / toImport.length) * 100),
        );
        await new Promise((r) => setTimeout(r, 10));
      }

      // Invalidate queries in the background, don't await the network refetch of 18,000+ records before showing done step
      queryClient
        .invalidateQueries({ queryKey: ["ledgerTransactions"] })
        .catch(console.error);
      queryClient
        .invalidateQueries({ queryKey: ["categories"] })
        .catch(console.error);

      setImporting(false);
      setImportProgress(null);
      setStep("done");
      toast({ title: `Imported ${toImport.length} transactions.` });
    } catch (err: any) {
      console.error("Import failed:", err);
      toast({
        title: "Import failed",
        description: err.message || "An error occurred during import",
        variant: "destructive",
      });
      setImporting(false);
      setImportProgress(null);
    }
  }

  const STEPS = [
    { key: "upload", label: "Upload" },
    { key: "map", label: "Map Columns" },
    { key: "preview", label: "Review & Categorize" },
    { key: "done", label: "Complete" },
  ];

  const stepIdx = STEPS.findIndex((s) => s.key === step);

  return (
    <div className="p-6 space-y-6 ">
      <div>
        <h1 className="text-2xl font-bold">Import Everyday Transactions</h1>
        <p className="text-muted-foreground text-sm">
          Import from CSV, QIF, or OFX with auto-categorization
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
                  ? "bg-blue-500 text-white"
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

      {step === "upload" && (
        <div className="space-y-6">
          <Tabs
            value="banking"
            onValueChange={(v) => {
              if (v === "investment")
                setLocation(
                  `/import${selectedAccountId ? `?account=${encodeURIComponent(selectedAccountId)}` : ""}`,
                );
            }}
          >
            <TabsList>
              <TabsTrigger value="investment">Investment Import</TabsTrigger>
              <TabsTrigger value="banking">Banking Import</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="space-y-1.5 max-w-md pt-2">
            <Label className="font-semibold text-blue-600 dark:text-blue-400">
              Import into account
            </Label>
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg border-2 border-blue-500 bg-blue-50/40 dark:bg-blue-950/10">
              {bankingAccounts.length > 5 ? (
                <SearchableSelect
                  options={bankingAccountOptions}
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
                  <SelectTrigger className="border-blue-500/20 dark:border-blue-400/20 font-medium bg-background">
                    <SelectValue placeholder="Select account" />
                  </SelectTrigger>
                  <SelectContent>
                    {bankingAccounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              "border-2 border-dashed rounded-xl p-16 text-center transition-colors cursor-pointer",
              dragging
                ? "border-primary bg-primary/5"
                : "border-border hover:border-primary/50 hover:bg-muted/30",
            )}
            onClick={() => document.getElementById("csv-upload")?.click()}
          >
            <Upload className="h-8 w-8 mx-auto mb-3 text-muted-foreground" />
            <p className="font-medium">Drop your CSV, QIF, or OFX file here</p>
            <p className="text-sm text-muted-foreground mt-1">
              or click to browse
            </p>
            <input
              id="csv-upload"
              type="file"
              accept=".csv,.qif,.ofx,.qfx"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.[0]) handleFile(e.target.files[0]);
              }}
            />
          </div>
        </div>
      )}

      {step === "map" && (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Detected {headers.length} columns, {rawRows.length} rows. Map your
              CSV columns to the app's fields.
            </p>
            {Object.keys(expenseTemplates).length > 0 && (
              <div className="flex items-center gap-2 border p-1.5 rounded-md bg-muted/30">
                <Label className="text-xs text-muted-foreground whitespace-nowrap">
                  <Wand2 className="h-3 w-3 inline mr-1" /> Load Template
                </Label>
                <Select onValueChange={handleLoadTemplate}>
                  <SelectTrigger className="w-48 h-8 text-xs">
                    <SelectValue placeholder="Select..." />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.keys(expenseTemplates).map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <div className="space-y-3">
            {EXPENSE_FIELDS.map((field) => (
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
                  <SelectTrigger className="w-56">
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
              </div>
            ))}

            <div className="flex items-center gap-4 border-t pt-3 mt-3">
              <div className="w-48 flex items-center gap-1.5">
                <span className="text-sm font-medium">Date Format</span>
              </div>
              <Select
                value={dateFormat}
                onValueChange={(v: any) => setDateFormat(v)}
              >
                <SelectTrigger className="w-56">
                  <SelectValue placeholder="Auto-detect" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Auto-detect</SelectItem>
                  <SelectItem value="MM/DD/YYYY">
                    MM/DD/YYYY (e.g. 12/25/2026)
                  </SelectItem>
                  <SelectItem value="DD/MM/YYYY">
                    DD/MM/YYYY (e.g. 25/12/2026)
                  </SelectItem>
                  <SelectItem value="YYYY-MM-DD">
                    YYYY-MM-DD (e.g. 2026-12-25)
                  </SelectItem>
                </SelectContent>
              </Select>
              {mapping.date && rawRows[0] && (
                <span className="text-xs text-muted-foreground italic">
                  Parsed as:{" "}
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                    {parseDateWithFormat(
                      rawRows[0][mapping.date],
                      dateFormat,
                    ) || "Invalid Date"}
                  </span>
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center justify-between mt-6">
            <div className="flex gap-3">
              <Button variant="outline" onClick={() => setStep("upload")}>
                Back
              </Button>
              <Button onClick={applyMapping}>Next Step</Button>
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

      {step === "preview" && (
        <div className="space-y-4">
          {/* Row 1: Badges & Destination Account */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-muted/20 p-3 rounded-lg border border-border/60">
            <div className="flex flex-wrap items-center gap-3">
              <Badge
                className={cn(
                  "border-0 font-medium py-1 px-2.5",
                  parsed.filter((r) => r.valid).length > 0
                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
                    : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400",
                )}
              >
                {parsed.filter((r) => r.valid).length} valid
              </Badge>
              {parsed.filter((r) => !r.valid).length > 0 && (
                <Badge className="border-0 bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400 font-medium py-1 px-2.5">
                  {parsed.filter((r) => !r.valid).length} errors
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span>Importing into:</span>
              <span className="font-semibold text-foreground">
                {bankingAccounts.find((a) => a.id === selectedAccountId)
                  ?.name || "Unknown Account"}
              </span>
            </div>
          </div>

          {/* Row 2: Filtering Tabs & Search */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mt-1">
            <Tabs
              value={filterTab}
              onValueChange={(v) => setFilterTab(v as any)}
              className="w-full md:w-auto"
            >
              <TabsList className="h-9 w-full md:w-auto justify-start">
                <TabsTrigger
                  value="all"
                  className="text-xs px-3 h-8 flex-1 md:flex-initial"
                >
                  All ({parsed.length})
                </TabsTrigger>
                {parsed.filter((r) => !r.valid).length > 0 && (
                  <TabsTrigger
                    value="errors"
                    className="text-xs px-3 h-8 data-[state=active]:bg-rose-100 data-[state=active]:text-rose-800 dark:data-[state=active]:bg-rose-950/40 dark:data-[state=active]:text-rose-400 bg-rose-50/50 text-rose-700 dark:bg-rose-950/10 dark:text-rose-500 flex-1 md:flex-initial"
                  >
                    Errors ({parsed.filter((r) => !r.valid).length})
                  </TabsTrigger>
                )}
                {duplicateCount > 0 && (
                  <TabsTrigger
                    value="duplicates"
                    className="text-xs px-3 h-8 data-[state=active]:bg-amber-100 data-[state=active]:text-amber-800 dark:data-[state=active]:bg-amber-950/40 dark:data-[state=active]:text-amber-400 bg-amber-50/50 text-amber-700 dark:bg-amber-950/10 dark:text-amber-500 flex-1 md:flex-initial"
                  >
                    Duplicates ({duplicateCount})
                  </TabsTrigger>
                )}
                {processedRows.filter((r) => r.valid && !r.assignedCategoryId)
                  .length > 0 && (
                  <TabsTrigger
                    value="uncategorized"
                    className="text-xs px-3 h-8 data-[state=active]:bg-blue-100 data-[state=active]:text-blue-800 dark:data-[state=active]:bg-blue-950/40 dark:data-[state=active]:text-blue-400 bg-blue-50/50 text-blue-700 dark:bg-blue-950/10 dark:text-blue-500 flex-1 md:flex-initial"
                  >
                    Uncategorized (
                    {
                      processedRows.filter(
                        (r) => r.valid && !r.assignedCategoryId,
                      ).length
                    }
                    )
                  </TabsTrigger>
                )}
              </TabsList>
            </Tabs>
            <Input
              placeholder="Search payee, memo, category..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 w-full md:w-72 text-xs bg-background"
            />
          </div>

          {/* Row 3: Conditional Selection & Bulk Action Bar */}
          {selectedRowIndices.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-purple-500/5 dark:bg-purple-950/15 border border-purple-500/20 rounded-lg animate-in fade-in slide-in-from-top-1">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-semibold text-purple-700 dark:text-purple-400 whitespace-nowrap">
                  {selectedRowIndices.size} selected
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground border border-border bg-background"
                  onClick={() => setSelectedRowIndices(new Set())}
                >
                  Clear Selection
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <SearchableSelect
                  options={bankingAccountOptions}
                  value=""
                  onValueChange={(val) => handleBulkSetAccount(val)}
                  className="h-8 text-xs w-full sm:w-48 bg-background"
                  placeholder="Bulk set account..."
                  searchPlaceholder="Search accounts..."
                />
                <SearchableSelect
                  options={[
                    { value: "none", label: "Uncategorized" },
                    ...(sortedCategoriesForDropdown || []).map((c) => ({
                      value: c.id,
                      label:
                        c.group === c.name ? c.name : `${c.group}:${c.name}`,
                    })),
                  ]}
                  value=""
                  allowCustom={true}
                  onValueChange={(val) => handleBulkCategorize(val)}
                  className="h-8 text-xs w-full sm:w-48 bg-background"
                  placeholder="Bulk set category..."
                  searchPlaceholder="Search categories..."
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5 text-xs border-purple-500/20 hover:bg-purple-500/10 text-purple-700 dark:text-purple-400 bg-background flex-1 sm:flex-initial"
                  onClick={handleBulkChangeSign}
                >
                  Change Sign (+/-)
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  className="h-8 px-2.5 text-xs flex-1 sm:flex-initial"
                  onClick={handleBulkDelete}
                >
                  Delete Selected
                </Button>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-border overflow-hidden bg-card">
            <div className="overflow-x-auto max-h-[500px]">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted/90 backdrop-blur z-10">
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
                      className="text-left px-3 py-2 font-medium text-muted-foreground w-28 cursor-pointer hover:bg-muted/50"
                      onClick={() => handleSort("valid")}
                    >
                      Status <SortIcon column="valid" />
                    </th>
                    <th
                      className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted/50"
                      onClick={() => handleSort("date")}
                    >
                      Date <SortIcon column="date" />
                    </th>
                    <th
                      className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted/50"
                      onClick={() => handleSort("payee")}
                    >
                      Payee <SortIcon column="payee" />
                    </th>
                    <th
                      className="text-left px-3 py-2 font-medium text-muted-foreground w-64 cursor-pointer hover:bg-muted/50"
                      onClick={() => handleSort("category")}
                    >
                      Category <SortIcon column="category" />
                    </th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground w-48">
                      Account
                    </th>
                    <th
                      className="text-right px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted/50"
                      onClick={() => handleSort("amount")}
                    >
                      Amount <SortIcon column="amount" />
                    </th>
                    <th className="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedPreviewRows.map((r) => (
                    <tr
                      key={r.originalIndex}
                      className={cn(
                        "border-b border-border last:border-0 hover:bg-muted/30",
                        !r.valid && "bg-rose-50",
                      )}
                    >
                      <td className="w-10 px-3 py-2 text-center">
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
                      <td className="px-3 py-2">
                        {!r.valid ? (
                          <Badge variant="destructive" className="text-[10px]">
                            Error
                          </Badge>
                        ) : r.isDuplicate ? (
                          <Badge
                            variant="outline"
                            className="border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-50 text-[10px]"
                          >
                            Potential Duplicate
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-50 text-[10px]"
                          >
                            New
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {r.date || (
                          <span className="text-rose-500 font-medium">
                            invalid
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 min-w-[200px]">
                        <div className="font-medium mb-1">{r.payee}</div>
                        <Input
                          placeholder="Add memo..."
                          value={r.memo || ""}
                          onChange={(e) => {
                            const newParsed = [...parsed];
                            const targetIdx = newParsed.findIndex(
                              (x) => x.originalIndex === r.originalIndex,
                            );
                            if (targetIdx !== -1) {
                              newParsed[targetIdx].memo = e.target.value;
                              setParsed(newParsed);
                            }
                          }}
                          className="h-7 text-xs bg-muted/40 hover:bg-muted/80 focus:bg-background border-border/50 text-muted-foreground focus:text-foreground w-full max-w-md"
                        />
                        {r.isDuplicate && r.duplicateOf && (
                          <div
                            className="text-[10px] text-amber-600 dark:text-amber-500 font-medium mt-1 bg-amber-50 dark:bg-amber-950/20 border border-amber-200/50 px-2 py-0.5 rounded w-fit max-w-lg"
                            title={r.duplicateOf}
                          >
                            Potential duplicate match: {r.duplicateOf}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <SearchableSelect
                          options={[
                            { value: "none", label: "Uncategorized" },
                            ...(sortedCategoriesForDropdown || []).map((c) => ({
                              value: c.id,
                              label:
                                c.group === c.name
                                  ? c.name
                                  : `${c.group}:${c.name}`,
                            })),
                          ]}
                          value={r.assignedCategoryId || "none"}
                          allowCustom={true}
                          onValueChange={async (val) => {
                            let resolvedVal = val;
                            if (
                              val !== "none" &&
                              !allCategories.some((c) => c.id === val)
                            ) {
                              resolvedVal = await handleAddCategory(val);
                            }

                            const newParsed = [...parsed];
                            const targetIdx = newParsed.findIndex(
                              (x) => x.originalIndex === r.originalIndex,
                            );
                            if (targetIdx !== -1) {
                              newParsed[targetIdx].assignedCategoryId =
                                resolvedVal === "none" || !resolvedVal
                                  ? undefined
                                  : resolvedVal;
                              setParsed(newParsed);

                              if (resolvedVal !== "none" && resolvedVal) {
                                setCategoryResolutions((prev) => ({
                                  ...prev,
                                  [r.payee.trim()]: resolvedVal,
                                }));
                              }
                            }
                          }}
                          className="h-8 text-xs"
                          placeholder="Uncategorized"
                          searchPlaceholder="Search categories..."
                        />
                        {r.isNewCategory && (
                          <div className="mt-1 flex items-center gap-1 text-[10px] text-blue-600 font-medium bg-blue-50 px-1.5 py-0.5 rounded w-fit">
                            <Wand2 className="h-3 w-3" /> Auto-added
                          </div>
                        )}
                        {r.autoCategorizedFromDb && (
                          <div className="mt-1 flex items-center gap-1 text-[10px] text-emerald-600 font-medium bg-emerald-50 px-1.5 py-0.5 rounded w-fit">
                            <Wand2 className="h-3 w-3" /> Auto-categorized
                            (History)
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Select
                          value={r.assignedAccountId || selectedAccountId}
                          onValueChange={(val) => {
                            const newParsed = [...parsed];
                            const targetIdx = newParsed.findIndex(
                              (x) => x.originalIndex === r.originalIndex,
                            );
                            if (targetIdx !== -1) {
                              newParsed[targetIdx].assignedAccountId = val;
                              setParsed(newParsed);
                            }
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs bg-muted/40 w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {bankingAccounts.map((a) => (
                              <SelectItem
                                key={a.id}
                                value={a.id}
                                className="text-xs"
                              >
                                {a.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </td>
                      <td
                        className={cn(
                          "px-3 py-2 text-right font-medium",
                          (r.amount || 0) >= 0 ? "text-emerald-600" : "",
                        )}
                      >
                        {r.amount}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs"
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
                            className="h-7 px-2 text-xs text-rose-500 hover:text-rose-600 hover:bg-rose-50"
                            onClick={() => {
                              const remainingErrors = parsed.filter(
                                (x) =>
                                  !x.valid &&
                                  x.originalIndex !== r.originalIndex,
                              );
                              if (remainingErrors.length === 0) {
                                setFilterTab("all");
                              }
                              setSelectedRowIndices((prev) => {
                                const next = new Set(prev);
                                next.delete(r.originalIndex);
                                return next;
                              });
                              setParsed((prev) =>
                                prev.filter(
                                  (x) => x.originalIndex !== r.originalIndex,
                                ),
                              );
                            }}
                          >
                            Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-4 py-3 bg-muted/20">
                <div className="text-xs text-muted-foreground">
                  Showing{" "}
                  {Math.min(
                    displayedRows.length,
                    previewPage * PREVIEW_PAGE_SIZE + 1,
                  )}
                  –
                  {Math.min(
                    displayedRows.length,
                    (previewPage + 1) * PREVIEW_PAGE_SIZE,
                  )}{" "}
                  of {displayedRows.length} transactions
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
          <div className="flex flex-col gap-4 mt-4 items-end">
            <div className="flex gap-3">
              <Button
                variant="outline"
                onClick={() => setStep("upload")}
                disabled={importing}
              >
                Back
              </Button>
              <Button
                onClick={doImport}
                disabled={importing || selectedRowIndices.size === 0}
              >
                {importing
                  ? "Importing..."
                  : `Import ${selectedRowIndices.size} Transactions`}
              </Button>
            </div>
          </div>
        </div>
      )}

      {step === "done" && (
        <div className="text-center py-12 space-y-4">
          <div className="w-14 h-14 rounded-full bg-blue-100 flex items-center justify-center mx-auto">
            <Check className="h-7 w-7 text-blue-600" />
          </div>
          <p className="text-lg font-semibold">Import Complete</p>
          <p className="text-sm text-muted-foreground">
            Your everyday transactions have been added to the ledger.
          </p>
          <div className="flex justify-center gap-3">
            <Button
              onClick={() => {
                setStep("upload");
                setParsed([]);
              }}
            >
              Import Another File
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                setLocation(`/ledger?account=${selectedAccountId}`)
              }
            >
              Go to Ledger
            </Button>
          </div>
        </div>
      )}

      {/* Save Template Dialog */}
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
                placeholder="e.g. Scotiabank Credit Card"
                autoFocus
              />
              <p className="text-xs text-muted-foreground mt-1">
                This will save your column mappings for future use.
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

      {/* Resolve Dialog */}
      <Dialog
        open={resolveRowIdx !== null}
        onOpenChange={(open) => !open && setResolveRowIdx(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Resolve Row {resolveRowIdx !== null ? resolveRowIdx + 1 : ""}
            </DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-4">
            <div className="space-y-2">
              <Label>Date (YYYY-MM-DD)</Label>
              <Input
                value={resolveData.date || ""}
                onChange={(e) =>
                  setResolveData((d) => ({ ...d, date: e.target.value }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Payee</Label>
              <Input
                value={resolveData.payee || ""}
                onChange={(e) =>
                  setResolveData((d) => ({ ...d, payee: e.target.value }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Amount</Label>
              <Input
                type="number"
                step="0.01"
                value={
                  resolveData.amount !== undefined ? resolveData.amount : ""
                }
                onChange={(e) =>
                  setResolveData((d) => ({
                    ...d,
                    amount: parseFloat(e.target.value) || 0,
                  }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Memo / Notes</Label>
              <Input
                value={resolveData.memo || ""}
                onChange={(e) =>
                  setResolveData((d) => ({ ...d, memo: e.target.value }))
                }
              />
            </div>
            <div className="space-y-2 col-span-2">
              <Label>Category</Label>
              <Select
                value={resolveData.assignedCategoryId || "none"}
                onValueChange={(val) =>
                  setResolveData((d) => ({
                    ...d,
                    assignedCategoryId: val === "none" ? undefined : val,
                  }))
                }
              >
                <SelectTrigger className="w-full text-xs">
                  <SelectValue placeholder="Uncategorized" />
                </SelectTrigger>
                <SelectContent
                  position="popper"
                  className="max-h-[200px] overflow-y-auto"
                >
                  <SelectItem value="none">Uncategorized</SelectItem>
                  {(sortedCategoriesForDropdown || []).map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.group === c.name ? c.name : `${c.group}:${c.name}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResolveRowIdx(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (resolveRowIdx !== null) {
                  const newParsed = [...parsed];
                  const targetIdx = newParsed.findIndex(
                    (r) => r.originalIndex === resolveRowIdx,
                  );
                  if (targetIdx !== -1) {
                    const updated = { ...newParsed[targetIdx], ...resolveData };
                    let err;
                    if (!updated.date) err = "Invalid date";
                    else if (isNaN(updated.amount)) err = "Invalid amount";
                    updated.valid = !err;
                    updated.error = err;
                    newParsed[targetIdx] = updated as ProcessedRow;
                    setParsed(newParsed);

                    if (
                      updated.assignedCategoryId &&
                      updated.assignedCategoryId !== "none"
                    ) {
                      setCategoryResolutions((prev) => ({
                        ...prev,
                        [updated.payee.trim()]: updated.assignedCategoryId!,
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

      {/* Processing Dialog */}
      <Dialog open={processing}>
        <DialogContent className="sm:max-w-md [&>button]:hidden">
          <DialogHeader>
            <DialogTitle>Categorizing Transactions</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col items-center justify-center space-y-4 py-6">
            <div className="h-8 w-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
            <div className="space-y-1.5 w-full">
              <div className="flex justify-between text-xs text-muted-foreground font-medium">
                <span>Matching rules and auto-categorizing rows...</span>
                <span>{processingProgress}%</span>
              </div>
              <Progress value={processingProgress} className="h-2 w-full" />
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Importing Dialog */}
      <Dialog open={importing}>
        <DialogContent className="sm:max-w-md [&>button]:hidden">
          <DialogHeader>
            <DialogTitle>Importing Transactions</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col items-center justify-center space-y-4 py-6">
            <div className="h-8 w-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
            <div className="space-y-1.5 w-full">
              <div className="flex justify-between text-xs text-muted-foreground font-medium">
                <span>Please wait while we save your transactions...</span>
                <span>{importProgress ?? 0}%</span>
              </div>
              <Progress value={importProgress ?? 0} className="h-2 w-full" />
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
