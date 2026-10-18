import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useAccountPermissions, useAppSettings, useLedgerRecurringTransactions } from '../hooks/useFinanceData';
import { useFormDraft } from '../hooks/useFormDraft';
import { useAuth } from '../contexts/AuthContext';
import QueryErrorState from '@/components/QueryErrorState';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useMemo, useEffect, useCallback } from 'react';
import { db, type LedgerTransaction, type LedgerSplit, type LedgerRecurringTransaction } from '@/lib/db';
import { formatCurrency } from '@/lib/csvUtils';
import { Plus, Pencil, Trash2, ReceiptText, ArrowRightLeft, Search, Filter, ChevronDown, ChevronUp, ArrowUpDown, SlidersHorizontal, X, Check, ChevronsUpDown, Copy, Undo2, Download, Tags, Clock, PieChart, Table, LayoutGrid, RefreshCw } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { exportCSV } from '@/lib/exportUtils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { MathInput } from '@/components/MathInput';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from '@/components/ui/command';
import { cn, isFutureDate, getDaysDiff as getDaysDiffUtils, hasEditAccessForAccount as hasEditAccess } from '@/lib/utils';
import { Checkbox } from '@/components/ui/checkbox';
import { SearchableSelect } from '@/components/SearchableSelect';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import Categories from '@/pages/Categories';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';

type SplitForm = { categoryId: string; amount: number; memo: string; accountId?: string };
type TransactionForm = {
  accountId: string;
  date: string;
  payee: string;
  amount: number;
  categoryId: string; // 'split' if it's a split, 'transfer' if it's a transfer
  transferAccountId: string;
  memo: string;
  status: 'cleared' | 'pending' | 'reconciled' | 'imported';
  splits: SplitForm[];
};

const defaultTxForm: TransactionForm = {
  accountId: '', date: new Date().toISOString().split('T')[0], payee: '', amount: 0,
  categoryId: '', transferAccountId: '', memo: '', status: 'cleared', splits: []
};

type RecurringTransactionForm = {
  accountId: string;
  payee: string;
  amount: number;
  categoryId: string;
  transferAccountId: string;
  memo: string;
  frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'annually';
  startDate: string;
  nextDueDate: string;
  isActive: boolean;
  splits: SplitForm[];
};

const defaultRecurringForm: RecurringTransactionForm = {
  accountId: '', payee: '', amount: 0, categoryId: '', transferAccountId: '', memo: '',
  frequency: 'monthly', startDate: new Date().toISOString().split('T')[0],
  nextDueDate: new Date().toISOString().split('T')[0], isActive: true, splits: []
};

function fuzzyMatch(term: string, fields: (string | null | undefined)[]): boolean {
  const cleanTerm = term.trim().toLowerCase();
  if (!cleanTerm) return true;
  
  const words = cleanTerm.split(/\s+/).filter(Boolean);
  
  return words.every(word => {
    return fields.some(field => {
      if (!field) return false;
      const f = field.toLowerCase();
      if (f.includes(word)) return true;
      
      let wordIdx = 0;
      for (let fIdx = 0; fIdx < f.length; fIdx++) {
        if (f[fIdx] === word[wordIdx]) {
          wordIdx++;
          if (wordIdx === word.length) return true;
        }
      }
      return false;
    });
  });
}

function getAccountBgColor(accountId: string): string {
  let hash = 0;
  for (let i = 0; i < accountId.length; i++) {
    hash = accountId.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash % 360);
  return `hsla(${hue}, 65%, 50%, 0.05)`;
}



export default function Ledger() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<{ open: boolean; editing?: LedgerTransaction; editingSplits?: LedgerSplit[] }>({ open: false });
  const [form, setForm, clearDraft] = useFormDraft<TransactionForm>('finney_ledger_draft', defaultTxForm);
  const [searchTerm, setSearchTerm] = useState('');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [ownershipFilter, setOwnershipFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [payeeFilter, setPayeeFilter] = useState<string>('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [payeeOpen, setPayeeOpen] = useState(false);
  const [addAnother, setAddAnother] = useState(false);
  const [expandedTxIds, setExpandedTxIds] = useState<Set<string>>(new Set());

  const toggleExpandTx = (id: string) => {
    setExpandedTxIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  
  // Mobile UI collapsible/toggle states
  const [showMobileStats, setShowMobileStats] = useState(() => localStorage.getItem('finney_show_mobile_stats') !== 'false');
  const [showMobileFilters, setShowMobileFilters] = useState(() => localStorage.getItem('finney_show_mobile_filters') !== 'false');
  const [mobileViewMode, setMobileViewMode] = useState<'cards' | 'table'>(() => (localStorage.getItem('finney_mobile_view_mode') as 'cards' | 'table') || 'cards');

  useEffect(() => {
    localStorage.setItem('finney_show_mobile_stats', String(showMobileStats));
  }, [showMobileStats]);

  useEffect(() => {
    localStorage.setItem('finney_show_mobile_filters', String(showMobileFilters));
  }, [showMobileFilters]);

  useEffect(() => {
    localStorage.setItem('finney_mobile_view_mode', mobileViewMode);
  }, [mobileViewMode]);

  const [location, setLocation] = useLocation();
  
  // Undo state
  const [lastMutation, setLastMutation] = useState<{
    type: 'add' | 'edit' | 'delete';
    tx: LedgerTransaction;
    oldTx?: LedgerTransaction;
    splits?: LedgerSplit[];
    oldSplits?: LedgerSplit[];
  } | null>(null);
  
  // Advanced filters
  const [advancedSearchOpen, setAdvancedSearchOpen] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [memoSearch, setMemoSearch] = useState('');
  const [useFuzzySearch, setUseFuzzySearch] = useState(false);
  // Sign toggle for expense/credit card accounts ('negative' = expense, 'positive' = refund/credit)
  const [amountSign, setAmountSign] = useState<'negative' | 'positive'>('negative');
  const [recurringAmountSign, setRecurringAmountSign] = useState<'negative' | 'positive'>('negative');

  // Sorting
  const [sortCol, setSortCol] = useState<'date' | 'account' | 'payee' | 'category' | 'amount'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Bulk Edit selection and form states
  const [selectedTxIds, setSelectedTxIds] = useState<Set<string>>(new Set());
  const [dedupOpen, setDedupOpen] = useState(false);
  const [dedupGroups, setDedupGroups] = useState<LedgerTransaction[][]>([]);
  const [selectedDupIds, setSelectedDupIds] = useState<Set<string>>(new Set());
  const [bulkFields, setBulkFields] = useState({ date: false, payee: false, category: false, account: false });
  const [bulkValues, setBulkValues] = useState({ date: '', payee: '', categoryId: '', accountId: '' });
  const [bulkCategoryOpen, setBulkCategoryOpen] = useState(false);
  const [bulkPayeeOpen, setBulkPayeeOpen] = useState(false);
  const [bulkPayeeSearch, setBulkPayeeSearch] = useState('');
  const [renamePayeeDialog, setRenamePayeeDialog] = useState<{ open: boolean; oldName?: string; newName?: string }>({ open: false });

  // Reconciliation states
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [reconcileStep, setReconcileStep] = useState<'details' | 'match'>('details');
  const [statementDate, setStatementDate] = useState(new Date().toISOString().split('T')[0]);
  const [statementEndingBalance, setStatementEndingBalance] = useState('');
  const [reconcileClearedIds, setReconcileClearedIds] = useState<Set<string>>(new Set());

  const accountPermissionsQuery = useAccountPermissions();
  const accountPermissions = accountPermissionsQuery.data || [];
  const { user } = useAuth();
  const appSettingsQuery = useAppSettings();

  const accountsQuery = useAccounts();
  const categoriesQuery = useCategories();
  const transactionsQuery = useLedgerTransactions();
  const splitsQuery = useLedgerSplits();
  const recurringTxsQuery = useLedgerRecurringTransactions();

  const isLoading = accountPermissionsQuery.isLoading ||
                    appSettingsQuery.isLoading ||
                    accountsQuery.isLoading ||
                    categoriesQuery.isLoading ||
                    transactionsQuery.isLoading ||
                    splitsQuery.isLoading ||
                    recurringTxsQuery.isLoading;

  const isError = accountPermissionsQuery.isError ||
                  appSettingsQuery.isError ||
                  accountsQuery.isError ||
                  categoriesQuery.isError ||
                  transactionsQuery.isError ||
                  splitsQuery.isError ||
                  recurringTxsQuery.isError;

  const handleRetry = () => {
    accountPermissionsQuery.refetch();
    appSettingsQuery.refetch();
    accountsQuery.refetch();
    categoriesQuery.refetch();
    transactionsQuery.refetch();
    splitsQuery.refetch();
    recurringTxsQuery.refetch();
  };

  const localDefault = user ? (localStorage.getItem(`finney_${user.id}_default_expense_account_id`) || localStorage.getItem('finney_default_expense_account_id')) : null;
  const defaultExpenseAccountId = localDefault || appSettingsQuery.data?.defaultExpenseAccountId;
  const [filterInitialized, setFilterInitialized] = useState(false);

  const hasEditAccessForAccount = (accountId: string) => {
    return hasEditAccess(accountId, user, accountPermissions);
  };

  const accounts = accountsQuery.data || [];
  const categories = categoriesQuery.data || [];
  const transactions = transactionsQuery.data || [];
  const splits = splitsQuery.data || [];
  const recurringTxs = recurringTxsQuery.data || [];

  const [viewMode, setViewMode] = useState<'transactions' | 'recurring'>('transactions');
  const [recurringDialog, setRecurringDialog] = useState<{ open: boolean; editing?: LedgerRecurringTransaction }>({ open: false });
  const [recurringForm, setRecurringForm] = useState<RecurringTransactionForm>(defaultRecurringForm);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const accId = params.get('account');
    if (accId) {
      setAccountFilter(accId);
      setFilterInitialized(true);
    } else if (defaultExpenseAccountId && !filterInitialized) {
      setAccountFilter(defaultExpenseAccountId);
      setFilterInitialized(true);
    }
  }, [defaultExpenseAccountId, filterInitialized]);

  const todayStr = useMemo(() => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }, []);

  const dueRecurringCount = useMemo(() => {
    return recurringTxs.filter(r => r.isActive && r.nextDueDate <= todayStr).length;
  }, [recurringTxs, todayStr]);

  const [page, setPage] = useState(0);
  const PAGE_SIZE = 100;

  const bankingAccounts = useMemo(() => {
    return (accounts || []).filter(a => ['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'].includes(a.type as string));
  }, [accounts]);

  const uniqueOwnerships = useMemo(() => {
    const set = new Set<string>();
    for (const a of bankingAccounts) {
      if (a.ownership) set.add(a.ownership);
    }
    return Array.from(set).sort();
  }, [bankingAccounts]);

  const catMap = new Map((categories || []).map(c => [c.id, c]));
  const accMap = new Map((accounts || []).map(a => [a.id, a]));

  // Computed running balances for single account view
  const runningBalances = useMemo(() => {
    if (accountFilter === 'all') return new Map<string, number>();
    
    // Get all transactions for the selected account (either as source, destination, or assigned split line)
    const acctTx = transactions.filter(t => {
      if (t.accountId === accountFilter || t.transferAccountId === accountFilter) return true;
      if (t.isSplit) {
        const txSplits = splits.filter(s => s.transactionId === t.id);
        return txSplits.some(s => s.accountId === accountFilter);
      }
      return false;
    });
    
    // Sort them chronologically (ascending)
    acctTx.sort((a, b) => {
      if (a.date !== b.date) {
        return a.date.localeCompare(b.date);
      }
      const timeA = a.createdAt || '';
      const timeB = b.createdAt || '';
      if (timeA !== timeB) {
        return timeA.localeCompare(timeB);
      }
      return a.id.localeCompare(b.id);
    });
    
    const balances = new Map<string, number>();
    let currentBalance = 0;
    for (const t of acctTx) {
      let change = 0;
      if (t.accountId === accountFilter) {
        change = t.amount;
      } else if (t.transferAccountId === accountFilter) {
        change = -t.amount;
      } else if (t.isSplit) {
        const txSplits = splits.filter(s => s.transactionId === t.id);
        for (const s of txSplits) {
          if (s.accountId === accountFilter) {
            change += s.amount;
          }
        }
      }
      currentBalance += change;
      balances.set(t.id, currentBalance);
    }
    return balances;
  }, [transactions, splits, accountFilter]);

  // Reconciliation calculations
  const acctTransactions = useMemo(() => {
    if (accountFilter === 'all') return [];
    return transactions.filter(t => {
      if (t.accountId === accountFilter || t.transferAccountId === accountFilter) return true;
      if (t.isSplit) {
        const txSplits = splits.filter(s => s.transactionId === t.id);
        return txSplits.some(s => s.accountId === accountFilter);
      }
      return false;
    });
  }, [transactions, splits, accountFilter]);

  const reconciledBalance = useMemo(() => {
    let sum = 0;
    for (const t of acctTransactions) {
      if (t.status === 'reconciled') {
        let change = 0;
        if (t.accountId === accountFilter) {
          change = t.amount;
        } else if (t.transferAccountId === accountFilter) {
          change = -t.amount;
        } else if (t.isSplit) {
          const txSplits = splits.filter(s => s.transactionId === t.id);
          for (const s of txSplits) {
            if (s.accountId === accountFilter) {
              change += s.amount;
            }
          }
        }
        sum += change;
      }
    }
    return sum;
  }, [acctTransactions, splits, accountFilter]);

  const unreconciledTx = useMemo(() => {
    return acctTransactions.filter(t => t.status !== 'reconciled');
  }, [acctTransactions]);

  const clearedBalance = useMemo(() => {
    let sum = reconciledBalance;
    for (const t of unreconciledTx) {
      if (reconcileClearedIds.has(t.id)) {
        let change = 0;
        if (t.accountId === accountFilter) {
          change = t.amount;
        } else if (t.transferAccountId === accountFilter) {
          change = -t.amount;
        } else if (t.isSplit) {
          const txSplits = splits.filter(s => s.transactionId === t.id);
          for (const s of txSplits) {
            if (s.accountId === accountFilter) {
              change += s.amount;
            }
          }
        }
        sum += change;
      }
    }
    return sum;
  }, [reconciledBalance, unreconciledTx, reconcileClearedIds, accountFilter, splits]);

  const diff = useMemo(() => {
    return Number(statementEndingBalance || 0) - clearedBalance;
  }, [statementEndingBalance, clearedBalance]);

  const startReconciliation = () => {
    const initialCleared = new Set(
      unreconciledTx
        .filter(t => t.status === 'cleared' || t.status === 'imported')
        .map(t => t.id)
    );
    setReconcileClearedIds(initialCleared);
    setReconcileStep('match');
  };

  const finishReconciliation = async () => {
    try {
      const transactionsToUpdate = unreconciledTx
        .filter(t => reconcileClearedIds.has(t.id))
        .map(t => ({ ...t, status: 'reconciled' as const }));

      if (transactionsToUpdate.length > 0) {
        await db.ledgerTransactions.bulkPut(transactionsToUpdate);
      }
      
      await queryClient.invalidateQueries({ queryKey: ['ledgerTransactions'] });
      toast({
        title: "Reconciliation complete",
        description: `Successfully reconciled ${transactionsToUpdate.length} transactions.`,
      });
      setReconcileOpen(false);
      setReconcileStep('details');
      setReconcileClearedIds(new Set());
      setStatementEndingBalance('');
    } catch (err) {
      console.error(err);
      toast({
        title: "Error",
        description: "Failed to save reconciled transactions.",
        variant: "destructive"
      });
    }
  };

  const uniquePayees = useMemo(() => {
    const payees = new Set<string>();
    transactions.forEach(t => {
      if (t.payee) payees.add(t.payee.trim());
    });
    return Array.from(payees).sort((a, b) => a.localeCompare(b));
  }, [transactions]);

  const uniqueYears = useMemo(() => {
    const years = new Set<string>();
    transactions.forEach(t => {
      if (t.date) {
        const y = t.date.substring(0, 4);
        if (/^\d{4}$/.test(y)) {
          years.add(y);
        }
      }
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [transactions]);

  const sortedCategoriesForDropdown = useMemo(() => {
    return [...categories].sort((a, b) => {
      const labelA = a.group === a.name ? a.name : `${a.group}:${a.name}`;
      const labelB = b.group === b.name ? b.name : `${b.group}:${b.name}`;
      return labelA.localeCompare(labelB);
    });
  }, [categories]);

  const payeeOptions = useMemo(() => {
    return uniquePayees.map(p => ({ value: p, label: p }));
  }, [uniquePayees]);

  const plainCategoryOptions = useMemo(() => {
    return sortedCategoriesForDropdown.map(c => ({
      value: c.id,
      label: c.group === c.name ? c.name : `${c.group}:${c.name}`
    }));
  }, [sortedCategoriesForDropdown]);

  const categoryOptions = useMemo(() => {
    return [
      { value: 'split', label: '➗ Split Transaction...' },
      { value: 'transfer', label: '🔄 Transfer to/from...' },
      ...plainCategoryOptions
    ];
  }, [plainCategoryOptions]);

  const handleCreateCategory = useCallback(async (query: string): Promise<string | null> => {
    try {
      // Parse "Group:Name" format, otherwise use query as both group and name
      const parts = query.split(':').map(s => s.trim()).filter(Boolean);
      const group = parts.length > 1 ? parts[0]! : query.trim();
      const name = parts.length > 1 ? parts.slice(1).join(':') : query.trim();

      const newId = crypto.randomUUID();
      await db.expenseCategories.add({
        id: newId,
        name,
        group,
        type: 'Expense',
        excludeFromExpenses: false,
      });
      await queryClient.invalidateQueries({ queryKey: ['categories'] });
      toast({ title: `Category "${group === name ? name : `${group}:${name}`}" created` });
      return newId;
    } catch (e: any) {
      toast({ title: 'Failed to create category', description: e.message, variant: 'destructive' });
      return null;
    }
  }, [queryClient, toast]);

  const bulkCategoryOptions = useMemo(() => {
    return [
      { value: 'uncategorized', label: 'Uncategorized (Clear)' },
      ...plainCategoryOptions
    ];
  }, [plainCategoryOptions]);

  const bulkAccountOptions = useMemo(() => {
    return accounts
      .filter(a => ['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'].includes(a.type as string))
      .filter(a => hasEditAccessForAccount(a.id))
      .map(a => ({ value: a.id, label: `${a.name} (${a.type})` }));
  }, [accounts, accountPermissions, user]);

  const filterAccountOptions = useMemo(() => {
    return [
      { value: 'all', label: 'All Accounts' },
      ...bankingAccounts.map(a => ({ value: a.id, label: a.name }))
    ];
  }, [bankingAccounts]);

  const dialogAccountOptions = useMemo(() => {
    return bankingAccounts
      .filter(a => hasEditAccessForAccount(a.id))
      .map(a => ({ value: a.id, label: `${a.name} (${a.currency})` }));
  }, [bankingAccounts, accountPermissions, user]);


  const filteredTx = useMemo(() => {
    let res = [...(transactions || [])];
    
    // Apply filters
    if (yearFilter !== 'all') {
      res = res.filter(t => t.date.startsWith(yearFilter));
    }
    if (accountFilter !== 'all') {
      res = res.filter(t => {
        if (t.accountId === accountFilter || t.transferAccountId === accountFilter) return true;
        if (t.isSplit) {
          const txSplits = splits.filter(s => s.transactionId === t.id);
          return txSplits.some(s => s.accountId === accountFilter);
        }
        return false;
      });
    }
    if (ownershipFilter !== 'all') {
      res = res.filter(t => {
        const acct = accMap.get(t.accountId);
        if (acct?.ownership === ownershipFilter) return true;
        if (t.transferAccountId) {
          const xferAcct = accMap.get(t.transferAccountId);
          if (xferAcct?.ownership === ownershipFilter) return true;
        }
        if (t.isSplit) {
          const txSplits = splits.filter(s => s.transactionId === t.id);
          return txSplits.some(s => s.accountId && accMap.get(s.accountId)?.ownership === ownershipFilter);
        }
        return false;
      });
    }
    if (categoryFilter !== 'all') {
      if (categoryFilter === 'uncategorized') {
        res = res.filter(t => !t.categoryId && !t.isSplit && !t.transferAccountId);
      } else if (categoryFilter === 'split') {
        res = res.filter(t => t.isSplit);
      } else if (categoryFilter === 'transfer') {
        res = res.filter(t => !!t.transferAccountId);
      } else {
        const selectedCat = categories.find(c => c.id === categoryFilter);
        if (selectedCat && selectedCat.group === selectedCat.name) {
          res = res.filter(t => {
            if (t.categoryId === categoryFilter) return true;
            if (!t.categoryId) return false;
            const cat = catMap.get(t.categoryId);
            return cat && cat.group === selectedCat.group;
          });
        } else {
          res = res.filter(t => t.categoryId === categoryFilter);
        }
      }
    }
    if (payeeFilter !== 'all') {
      res = res.filter(t => t.payee?.trim() === payeeFilter);
    }
    if (searchTerm) {
      if (useFuzzySearch) {
        res = res.filter(t => {
          const acc = accMap.get(t.accountId);
          const amountStr = t.amount.toString();
          const absAmountStr = Math.abs(t.amount).toString();
          const formattedAmountStr = formatCurrency(t.amount, acc?.currency || 'CAD');
          const absFormattedAmountStr = formatCurrency(Math.abs(t.amount), acc?.currency || 'CAD');
          
          let categoryNames: string[] = [];
          if (t.transferAccountId) {
            categoryNames.push("transfer");
            const targetAcc = accMap.get(t.transferAccountId);
            if (targetAcc) {
              categoryNames.push(targetAcc.name);
            }
          } else if (t.isSplit) {
            categoryNames.push("split");
            const txSplits = splits.filter(s => s.transactionId === t.id);
            for (const s of txSplits) {
              const cat = catMap.get(s.categoryId);
              if (cat) {
                categoryNames.push(cat.name);
                categoryNames.push(cat.group);
                categoryNames.push(`${cat.group}:${cat.name}`);
              }
              if (s.accountId) {
                const sAcc = accMap.get(s.accountId);
                if (sAcc) categoryNames.push(sAcc.name);
              }
            }
          } else {
            const cat = catMap.get(t.categoryId || '');
            if (cat) {
              categoryNames.push(cat.name);
              categoryNames.push(cat.group);
              categoryNames.push(`${cat.group}:${cat.name}`);
            } else {
              categoryNames.push("uncategorized");
            }
          }

          const fieldsToSearch = [
            t.payee,
            t.memo,
            amountStr,
            absAmountStr,
            formattedAmountStr,
            absFormattedAmountStr,
            ...categoryNames
          ];
          
          return fuzzyMatch(searchTerm, fieldsToSearch);
        });
      } else {
        const lowerSearch = searchTerm.toLowerCase();
        res = res.filter(t => {
          let categoryNames: string[] = [];
          if (t.transferAccountId) {
            categoryNames.push("transfer");
            const targetAcc = accMap.get(t.transferAccountId);
            if (targetAcc) categoryNames.push(targetAcc.name);
          } else if (t.isSplit) {
            categoryNames.push("split");
            const txSplits = splits.filter(s => s.transactionId === t.id);
            for (const s of txSplits) {
              const cat = catMap.get(s.categoryId);
              if (cat) {
                categoryNames.push(cat.name);
                categoryNames.push(cat.group);
              }
              if (s.accountId) {
                const sAcc = accMap.get(s.accountId);
                if (sAcc) categoryNames.push(sAcc.name);
              }
            }
          } else {
            const cat = catMap.get(t.categoryId || '');
            if (cat) {
              categoryNames.push(cat.name);
              categoryNames.push(cat.group);
            } else {
              categoryNames.push("uncategorized");
            }
          }

          const catMatch = categoryNames.some(c => c.toLowerCase().includes(lowerSearch));
          return (t.payee?.toLowerCase().includes(lowerSearch) || false) || 
                 (t.memo?.toLowerCase().includes(lowerSearch) || false) ||
                 catMatch;
        });
      }
    }
    
    // Advanced filters
    if (startDate) {
      res = res.filter(t => t.date >= startDate);
    }
    if (endDate) {
      res = res.filter(t => t.date <= endDate);
    }
    if (minAmount) {
      res = res.filter(t => Math.abs(t.amount) >= Number(minAmount));
    }
    if (maxAmount) {
      res = res.filter(t => Math.abs(t.amount) <= Number(maxAmount));
    }
    if (statusFilter !== 'all') {
      res = res.filter(t => t.status === statusFilter);
    }
    if (memoSearch) {
      res = res.filter(t => t.memo?.toLowerCase().includes(memoSearch.toLowerCase()));
    }
    
    // Sort
    res.sort((a, b) => {
      let valA: any;
      let valB: any;
      
      switch (sortCol) {
        case 'date':
          valA = a.date;
          valB = b.date;
          break;
        case 'account':
          valA = accMap.get(a.accountId)?.name || '';
          valB = accMap.get(b.accountId)?.name || '';
          break;
        case 'payee':
          valA = a.payee.toLowerCase();
          valB = b.payee.toLowerCase();
          break;
        case 'category':
          valA = a.isSplit ? 'split' : a.transferAccountId ? 'transfer' : (catMap.get(a.categoryId || '')?.name || 'uncategorized');
          valB = b.isSplit ? 'split' : b.transferAccountId ? 'transfer' : (catMap.get(b.categoryId || '')?.name || 'uncategorized');
          valA = valA.toLowerCase();
          valB = valB.toLowerCase();
          break;
        case 'amount':
          valA = a.amount;
          valB = b.amount;
          break;
        default:
          valA = a.date;
          valB = b.date;
      }
      
      if (valA < valB) return sortDir === 'asc' ? -1 : 1;
      if (valA > valB) return sortDir === 'asc' ? 1 : -1;
      
      if (sortCol !== 'date') {
        return new Date(b.date).getTime() - new Date(a.date).getTime();
      }
      return 0;
    });
    
    return res;
  }, [transactions, accountFilter, ownershipFilter, categoryFilter, payeeFilter, yearFilter, searchTerm, startDate, endDate, minAmount, maxAmount, statusFilter, memoSearch, useFuzzySearch, sortCol, sortDir, accMap, catMap, splits]);

  const totalPages = Math.ceil(filteredTx.length / PAGE_SIZE);
  const paginatedTx = useMemo(() => {
    return filteredTx.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  }, [filteredTx, page]);

  const subTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    filteredTx.forEach(t => {
      const acc = accMap.get(t.accountId);
      const currency = acc?.currency || 'CAD';
      totals[currency] = (totals[currency] || 0) + t.amount;
    });
    return totals;
  }, [filteredTx, accMap]);

  const filteredInflow = useMemo(() => {
    const totals: Record<string, number> = {};
    filteredTx.filter(t => t.amount > 0).forEach(t => {
      const acc = accMap.get(t.accountId);
      const currency = acc?.currency || 'CAD';
      totals[currency] = (totals[currency] || 0) + t.amount;
    });
    return totals;
  }, [filteredTx, accMap]);

  const filteredOutflow = useMemo(() => {
    const totals: Record<string, number> = {};
    filteredTx.filter(t => t.amount < 0).forEach(t => {
      const acc = accMap.get(t.accountId);
      const currency = acc?.currency || 'CAD';
      totals[currency] = (totals[currency] || 0) + t.amount;
    });
    return totals;
  }, [filteredTx, accMap]);

  const isFiltered = useMemo(() => {
    return !!(searchTerm || accountFilter !== 'all' || ownershipFilter !== 'all' || categoryFilter !== 'all' || payeeFilter !== 'all' || yearFilter !== 'all' || startDate || endDate || minAmount || maxAmount || statusFilter !== 'all' || memoSearch || useFuzzySearch);
  }, [searchTerm, accountFilter, ownershipFilter, categoryFilter, payeeFilter, yearFilter, startDate, endDate, minAmount, maxAmount, statusFilter, memoSearch, useFuzzySearch]);

  const selectedAccount = useMemo(() => {
    return accountFilter !== 'all' ? accounts.find(a => a.id === accountFilter) : null;
  }, [accounts, accountFilter]);

  const handleSort = useCallback((col: typeof sortCol) => {
    if (sortCol === col) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortCol(col);
      setSortDir(col === 'date' || col === 'amount' ? 'desc' : 'asc');
    }
    setPage(0);
  }, [sortCol]);

  const getDaysDiff = useCallback(getDaysDiffUtils, []);

  const isPayeeMatch = useCallback((p1: string, p2: string): boolean => {
    const s1 = p1.toLowerCase().trim();
    const s2 = p2.toLowerCase().trim();
    if (!s1 || !s2) return false;

    if (s1 === s2 || s1.includes(s2) || s2.includes(s1)) return true;

    const tokens1 = s1.split(/\s+/).filter(t => t.length > 2);
    const tokens2 = s2.split(/\s+/).filter(t => t.length > 2);
    if (tokens1.length > 0 && tokens2.length > 0) {
      const set1 = new Set(tokens1);
      const set2 = new Set(tokens2);
      const intersection = [...set1].filter(t => set2.has(t));
      const minLen = Math.min(set1.size, set2.size);
      if (minLen > 0 && (intersection.length / minLen) >= 0.5) return true;
    }

    if (s1.length > 4 && s2.length > 4) {
      const track = Array(s2.length + 1).fill(null).map(() => Array(s1.length + 1).fill(null));
      for (let i = 0; i <= s1.length; i += 1) track[0][i] = i;
      for (let j = 0; j <= s2.length; j += 1) track[j][0] = j;
      for (let j = 1; j <= s2.length; j += 1) {
        for (let i = 1; i <= s1.length; i += 1) {
          const indicator = s1[i - 1] === s2[j - 1] ? 0 : 1;
          track[j][i] = Math.min(
            track[j][i - 1] + 1,
            track[j - 1][i] + 1,
            track[j - 1][i - 1] + indicator
          );
        }
      }
      const distance = track[s2.length][s1.length];
      const maxLen = Math.max(s1.length, s2.length);
      const similarity = 1 - distance / maxLen;
      if (similarity >= 0.8) return true;
    }
    return false;
  }, []);

  const findDuplicates = useCallback(() => {
    const targetTxs = accountFilter !== 'all' ? transactions.filter(t => t.accountId === accountFilter) : transactions;
    const sorted = [...targetTxs].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const groups: LedgerTransaction[][] = [];
    const visited = new Set<string>();

    for (let i = 0; i < sorted.length; i++) {
      const t1 = sorted[i];
      if (visited.has(t1.id)) continue;
      const group: LedgerTransaction[] = [t1];
      for (let j = i + 1; j < sorted.length; j++) {
        const t2 = sorted[j];
        if (visited.has(t2.id)) continue;
        if (t1.accountId !== t2.accountId) continue;
        if (Math.abs(t1.amount) !== Math.abs(t2.amount)) continue;
        const days = getDaysDiff(t1.date, t2.date);
        if (days > 5.05) continue;
        if (!isPayeeMatch(t1.payee, t2.payee)) continue;
        group.push(t2);
        visited.add(t2.id);
      }
      if (group.length > 1) {
        groups.push(group);
        visited.add(t1.id);
      }
    }
    return groups;
  }, [transactions, accountFilter, getDaysDiff, isPayeeMatch]);

  const handleOpenDeduplicate = () => {
    const groups = findDuplicates();
    setDedupGroups(groups);
    const toDelete = new Set<string>();
    groups.forEach(group => {
      for (let i = 1; i < group.length; i++) {
        toDelete.add(group[i].id);
      }
    });
    setSelectedDupIds(toDelete);
    if (groups.length === 0) {
      toast({ title: 'No duplicates found', description: 'All transactions appear to be unique.' });
    } else {
      setDedupOpen(true);
    }
  };

  const handleResolveDuplicates = async () => {
    const idsToDelete = Array.from(selectedDupIds);
    if (idsToDelete.length === 0) return;
    try {
      const txsToDelete = transactions.filter(t => idsToDelete.includes(t.id));
      for (const t of txsToDelete) {
        if (t.isSplit) {
          const txSplits = splits.filter(s => s.transactionId === t.id);
          for (const s of txSplits) {
            await db.ledgerSplits.delete(s.id);
          }
        }
        await db.ledgerTransactions.delete(t.id);
      }
      toast({ title: `Successfully deleted ${txsToDelete.length} duplicate transaction(s)` });
      await queryClient.invalidateQueries({ queryKey: ['ledgerTransactions'] });
      await queryClient.invalidateQueries({ queryKey: ['ledgerSplits'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      setDedupOpen(false);
      setSelectedDupIds(new Set());
    } catch (err: any) {
      console.error("Deduplication resolution failed:", err);
      toast({ title: 'Failed to delete duplicates', description: err.message, variant: 'destructive' });
    }
  };

  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);

  const toggleSelect = useCallback((id: string) => {
    setSelectedTxIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleCheckboxClick = useCallback((e: React.MouseEvent, currentId: string) => {
    if (e.shiftKey && lastSelectedId) {
      const visibleTx = paginatedTx;
      const lastIdx = visibleTx.findIndex(t => t.id === lastSelectedId);
      const currentIdx = visibleTx.findIndex(t => t.id === currentId);

      if (lastIdx !== -1 && currentIdx !== -1) {
        const start = Math.min(lastIdx, currentIdx);
        const end = Math.max(lastIdx, currentIdx);
        
        const targetState = !selectedTxIds.has(currentId);

        setSelectedTxIds(prev => {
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

    setSelectedTxIds(prev => {
      const next = new Set(prev);
      if (next.has(currentId)) {
        next.delete(currentId);
      } else {
        next.add(currentId);
      }
      return next;
    });
    setLastSelectedId(currentId);
  }, [paginatedTx, selectedTxIds, lastSelectedId, accountPermissions, user]);

  const toggleSelectAll = useCallback(() => {
    const editableFilteredIds = filteredTx.filter(t => hasEditAccessForAccount(t.accountId)).map(t => t.id);
    const isAllSelected = editableFilteredIds.length > 0 && editableFilteredIds.every(id => selectedTxIds.has(id));
    
    setSelectedTxIds(prev => {
      const next = new Set(prev);
      if (isAllSelected) {
        editableFilteredIds.forEach(id => next.delete(id));
      } else {
        editableFilteredIds.forEach(id => next.add(id));
      }
      return next;
    });
  }, [filteredTx, selectedTxIds, accountPermissions, user]);

  const handleBulkUpdate = async () => {
    const idsToEdit = filteredTx.filter(t => selectedTxIds.has(t.id)).map(t => t.id);
    if (idsToEdit.length === 0) return;

    try {
      const splitTxIds = transactions.filter(t => idsToEdit.includes(t.id) && t.isSplit).map(t => t.id);
      
      const updated = transactions
        .filter(t => idsToEdit.includes(t.id))
        .map(t => {
          const item = { ...t };
          if (bulkFields.date && bulkValues.date) {
            item.date = bulkValues.date;
          }
          if (bulkFields.payee && bulkValues.payee.trim()) {
            item.payee = bulkValues.payee.trim();
          }
          if (bulkFields.category) {
            item.categoryId = bulkValues.categoryId === 'uncategorized' ? null : bulkValues.categoryId;
            item.isSplit = false;
            item.transferAccountId = undefined;
          }
          if (bulkFields.account && bulkValues.accountId) {
            item.accountId = bulkValues.accountId;
          }
          return item;
        });

      if (bulkFields.category && splitTxIds.length > 0) {
        for (let i = 0; i < splitTxIds.length; i += 200) {
          const chunk = splitTxIds.slice(i, i + 200);
          await db.ledgerSplits.where('transactionId').anyOf(chunk).delete();
        }
      }

      await db.ledgerTransactions.bulkPut(updated);
      
      toast({ title: `Successfully updated ${updated.length} transactions` });
      await queryClient.invalidateQueries({ queryKey: ['ledgerTransactions'] });
      await queryClient.invalidateQueries({ queryKey: ['ledgerSplits'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      
      setSelectedTxIds(new Set());
      setBulkFields({ date: false, payee: false, category: false, account: false });
      setBulkValues({ date: '', payee: '', categoryId: '', accountId: '' });
    } catch (err: any) {
      console.error("Bulk update failed:", err);
      toast({ title: 'Failed to bulk update transactions', description: err.message, variant: 'destructive' });
    }
  };

  const handleBulkDelete = async () => {
    const idsToDelete = filteredTx.filter(t => selectedTxIds.has(t.id)).map(t => t.id);
    if (idsToDelete.length === 0) return;

    if (!confirm(`Are you sure you want to delete ${idsToDelete.length} transactions?`)) return;

    try {
      const splitTxIds = transactions.filter(t => idsToDelete.includes(t.id) && t.isSplit).map(t => t.id);
      
      if (splitTxIds.length > 0) {
        for (let i = 0; i < splitTxIds.length; i += 200) {
          const chunk = splitTxIds.slice(i, i + 200);
          await db.ledgerSplits.where('transactionId').anyOf(chunk).delete();
        }
      }

      for (let i = 0; i < idsToDelete.length; i += 200) {
        const chunk = idsToDelete.slice(i, i + 200);
        await db.ledgerTransactions.where('id').anyOf(chunk).delete();
      }

      toast({ title: `Successfully deleted ${idsToDelete.length} transactions` });
      await queryClient.invalidateQueries({ queryKey: ['ledgerTransactions'] });
      await queryClient.invalidateQueries({ queryKey: ['ledgerSplits'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      
      setSelectedTxIds(new Set());
    } catch (err: any) {
      console.error("Bulk delete failed:", err);
      toast({ title: 'Failed to bulk delete transactions', description: err.message, variant: 'destructive' });
    }
  };

  const handleApproveTxs = async (ids: string[]) => {
    try {
      const updated = transactions
        .filter(t => ids.includes(t.id))
        .map(t => ({ ...t, status: 'cleared' as const }));
      
      await db.ledgerTransactions.bulkPut(updated);
      toast({ title: `Successfully approved ${updated.length} transaction(s)` });
      await queryClient.invalidateQueries({ queryKey: ['ledgerTransactions'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      
      setSelectedTxIds(prev => {
        const next = new Set(prev);
        ids.forEach(id => next.delete(id));
        return next;
      });
    } catch (err: any) {
      console.error("Approve failed:", err);
      toast({ title: 'Failed to approve transactions', description: err.message, variant: 'destructive' });
    }
  };

  const handleBulkChangeSign = async () => {
    const idsToEdit = filteredTx.filter(t => selectedTxIds.has(t.id)).map(t => t.id);
    if (idsToEdit.length === 0) return;
    try {
      const updated = transactions
        .filter(t => idsToEdit.includes(t.id))
        .map(t => ({ ...t, amount: -t.amount }));
      
      const splitTxIds = updated.filter(t => t.isSplit).map(t => t.id);
      if (splitTxIds.length > 0) {
        const splitsToUpdate = [];
        for (let i = 0; i < splitTxIds.length; i += 200) {
          const chunk = splitTxIds.slice(i, i + 200);
          const chunkSplits = await db.ledgerSplits.where('transactionId').anyOf(chunk).toArray();
          splitsToUpdate.push(...chunkSplits.map((s: any) => ({ ...s, amount: -s.amount })));
        }
        if (splitsToUpdate.length > 0) {
          await db.ledgerSplits.bulkPut(splitsToUpdate);
        }
      }

      await db.ledgerTransactions.bulkPut(updated);
      toast({ title: `Successfully inverted signs for ${updated.length} transaction(s)` });
      await queryClient.invalidateQueries({ queryKey: ['ledgerTransactions'] });
      await queryClient.invalidateQueries({ queryKey: ['ledgerSplits'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      setSelectedTxIds(new Set());
    } catch (err: any) {
      console.error("Bulk sign change failed:", err);
      toast({ title: 'Failed to bulk change transaction signs', description: err.message, variant: 'destructive' });
    }
  };

  const openNew = useCallback(() => {
    clearDraft();
    const targetAccountId = accountFilter !== 'all' ? accountFilter : (bankingAccounts[0]?.id || '');
    setForm({
      ...defaultTxForm,
      date: new Date().toISOString().split('T')[0],
      accountId: targetAccountId,
    });
    setDialog({ open: true });
  }, [accountFilter, bankingAccounts, setForm, clearDraft]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    let updated = false;

    if (params.get('add') === 'true') {
      openNew();
      const defaultAcc = (() => {
        if (!user) return undefined;
        const localDefault = localStorage.getItem(`finney_${user.id}_default_expense_account_id`) || localStorage.getItem('finney_default_expense_account_id');
        if (localDefault !== null) return localDefault || undefined;
        return appSettingsQuery.data?.defaultExpenseAccountId || undefined;
      })();
      if (defaultAcc && defaultAcc !== 'all') {
        setForm(f => ({ ...f, accountId: defaultAcc }));
      }
      updated = true;
    }

    if (params.get('search') === 'true') {
      setShowMobileFilters(true);
      setTimeout(() => {
        document.getElementById('ledger-search-input')?.focus();
      }, 150);
      updated = true;
    }

    if (updated) {
      setLocation('/ledger', { replace: true });
    }
  }, [location, setLocation, appSettingsQuery.data, user, openNew, setForm]);

  function openEdit(t: LedgerTransaction) {
    const txSplits = splits.filter(s => s.transactionId === t.id);
    setForm({
      accountId: t.accountId,
      date: t.date,
      payee: t.payee,
      amount: t.amount,
      categoryId: t.isSplit ? 'split' : (t.transferAccountId ? 'transfer' : (t.categoryId || '')),
      transferAccountId: t.transferAccountId || '',
      memo: t.memo || '',
      status: t.status as any,
      splits: txSplits.map(s => ({ categoryId: s.categoryId, amount: s.amount, memo: s.memo || '', accountId: s.accountId || undefined })),
    });
    // Detect sign from existing amount for expense accounts
    const txAcct = (accounts || []).find(a => a.id === t.accountId);
    if (txAcct && (txAcct.type === 'Expenses' || txAcct.type === 'Credit Card')) {
      setAmountSign(t.amount >= 0 ? 'positive' : 'negative');
    }
    setDialog({ open: true, editing: t, editingSplits: txSplits });
  }

  function duplicateTx(t: LedgerTransaction) {
    const txSplits = splits.filter(s => s.transactionId === t.id);
    setForm({
      accountId: t.accountId,
      date: t.date,
      payee: t.payee,
      amount: t.amount,
      categoryId: t.isSplit ? 'split' : (t.transferAccountId ? 'transfer' : (t.categoryId || '')),
      transferAccountId: t.transferAccountId || '',
      memo: t.memo || '',
      status: t.status as any,
      splits: txSplits.map(s => ({ categoryId: s.categoryId, amount: s.amount, memo: s.memo || '', accountId: s.accountId || undefined })),
    });
    setDialog({ open: true }); // Editing is undefined, making it a new record
    toast({ title: 'Pre-filled for duplication' });
  }

  async function handleUndo() {
    if (!lastMutation) return;
    const { type, tx, oldTx, splits: mSplits, oldSplits } = lastMutation;
    try {
      if (type === 'add') {
        await db.ledgerTransactions.delete(tx.id);
        await db.ledgerSplits.where('transactionId').equals(tx.id).delete();
        toast({ title: 'Undo successful: Transaction removed' });
      } else if (type === 'edit' && oldTx) {
        await db.ledgerTransactions.update(oldTx.id, oldTx);
        // Delete current splits
        await db.ledgerSplits.where('transactionId').equals(tx.id).delete();
        // Restore old splits
        if (oldSplits) {
          for (const s of oldSplits) {
            await db.ledgerSplits.add(s);
          }
        }
        toast({ title: 'Undo successful: Reverted transaction changes' });
      } else if (type === 'delete') {
        await db.ledgerTransactions.add(tx);
        if (mSplits) {
          for (const s of mSplits) {
            await db.ledgerSplits.add(s);
          }
        }
        toast({ title: 'Undo successful: Restored deleted transaction' });
      }

      await queryClient.invalidateQueries({ queryKey: ['ledgerTransactions'] });
      await queryClient.invalidateQueries({ queryKey: ['ledgerSplits'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      setLastMutation(null);
    } catch (err: any) {
      toast({ title: 'Undo failed', description: err.message, variant: 'destructive' });
    }
  }

  async function remove(t: LedgerTransaction) {
    if (!confirm('Are you sure you want to delete this transaction?')) return;
    try {
      const txSplits = splits.filter(s => s.transactionId === t.id);
      if (t.isSplit) {
        for (const s of txSplits) {
          await db.ledgerSplits.delete(s.id);
        }
      }
      await db.ledgerTransactions.delete(t.id);
      
      setLastMutation({
        type: 'delete',
        tx: t,
        splits: txSplits
      });

      await queryClient.invalidateQueries({ queryKey: ['ledgerTransactions'] });
      await queryClient.invalidateQueries({ queryKey: ['ledgerSplits'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      toast({ title: 'Transaction deleted' });
    } catch (e: any) {
      toast({ title: 'Error deleting transaction', description: e.message, variant: 'destructive' });
    }
  }

  function updateSplit(index: number, field: keyof SplitForm, value: any) {
    setForm(f => {
      const nextSplits = [...f.splits];
      nextSplits[index] = { ...nextSplits[index], [field]: value };
      return { ...f, splits: nextSplits };
    });
  }

  function addSplit() {
    setForm(f => {
      const currentSum = f.splits.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
      const remaining = Number((f.amount - currentSum).toFixed(2));
      const initialAmount = Math.abs(remaining) > 0.0001 ? remaining : 0;
      return {
        ...f,
        splits: [...f.splits, { categoryId: '', amount: initialAmount, memo: '', accountId: '' }]
      };
    });
  }

  async function renamePayee() {
    if (!renamePayeeDialog.oldName || !renamePayeeDialog.newName?.trim()) return;
    const oldName = renamePayeeDialog.oldName;
    const newName = renamePayeeDialog.newName.trim();

    try {
      const itemsToUpdate = transactions.filter(t => t.payee === oldName);
      if (itemsToUpdate.length > 0) {
        const updated = itemsToUpdate.map(t => ({ ...t, payee: newName }));
        await db.ledgerTransactions.bulkPut(updated);
      }
      toast({ title: `Successfully renamed payee "${oldName}" to "${newName}" across ${itemsToUpdate.length} transactions.` });
      await queryClient.invalidateQueries({ queryKey: ['ledgerTransactions'] });
      setRenamePayeeDialog({ open: false });
    } catch (err: any) {
      console.error("Rename payee failed:", err);
      toast({ title: 'Failed to rename payee', description: err.message, variant: 'destructive' });
    }
  }

  async function save() {
    if (!form.accountId || !form.date || !form.payee) {
      toast({ title: 'Missing fields', description: 'Please fill in all required fields.', variant: 'destructive' });
      return;
    }
    
    const isSplit = form.categoryId === 'split';
    const isTransfer = form.categoryId === 'transfer';
    
    if (isSplit) {
      const totalSplits = form.splits.reduce((sum, s) => sum + (s.amount || 0), 0);
      if (Math.abs(totalSplits - form.amount) > 0.001) {
        toast({ title: 'Split mismatch', description: 'The split amounts must sum to the transaction amount.', variant: 'destructive' });
        return;
      }
      if (form.splits.some(s => !s.categoryId)) {
        toast({ title: 'Missing category', description: 'Please select a category for all split lines.', variant: 'destructive' });
        return;
      }
    }
    
    try {
      const txData: any = {
        accountId: form.accountId,
        date: form.date,
        payee: form.payee,
        amount: Number(form.amount),
        categoryId: isSplit || isTransfer ? null : (form.categoryId || null),
        isSplit,
        memo: form.memo || null,
        tags: [],
        status: form.status || 'cleared',
        transferAccountId: isTransfer ? (form.transferAccountId || null) : null,
      };
      
      const txId = dialog.editing?.id || crypto.randomUUID();
      const currentSplits = splits.filter(s => s.transactionId === txId);
      
      if (dialog.editing) {
        await db.ledgerTransactions.update(txId, txData);
        if (dialog.editingSplits) {
          for (const s of dialog.editingSplits) {
            await db.ledgerSplits.delete(s.id);
          }
        }
        setLastMutation({
          type: 'edit',
          tx: { id: txId, ...txData },
          oldTx: dialog.editing,
          oldSplits: dialog.editingSplits
        });
      } else {
        const newTx = {
          id: txId,
          ...txData,
          createdAt: new Date().toISOString(),
        };
        await db.ledgerTransactions.add(newTx);
        setLastMutation({
          type: 'add',
          tx: newTx,
          splits: isSplit ? form.splits.map(s => ({ id: '', transactionId: txId, categoryId: s.categoryId, amount: s.amount, memo: s.memo, accountId: s.accountId || null })) : undefined
        });
      }
      
      if (isSplit) {
        for (const s of form.splits) {
          await db.ledgerSplits.add({
            id: crypto.randomUUID(),
            transactionId: txId,
            categoryId: s.categoryId,
            amount: Number(s.amount),
            memo: s.memo || null,
            accountId: s.accountId || null,
          });
        }
      }
      
      await queryClient.invalidateQueries({ queryKey: ['ledgerTransactions'] });
      await queryClient.invalidateQueries({ queryKey: ['ledgerSplits'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      
      if (addAnother) {
        setForm(f => ({
          ...defaultTxForm,
          accountId: f.accountId,
          date: f.date,
          categoryId: f.categoryId,
          transferAccountId: f.transferAccountId
        }));
        toast({ title: 'Saved. Ready for next transaction.' });
      } else {
        clearDraft();
        setDialog({ open: false });
      }
    } catch (e: any) {
      toast({ title: 'Error saving transaction', description: e.message, variant: 'destructive' });
    }
  }

  // Recurring schedules helper functions
  function calculateNextDueDate(currentDueDateStr: string, frequency: string): string {
    const date = new Date(currentDueDateStr + 'T00:00:00');
    switch (frequency.toLowerCase()) {
      case 'daily':
        date.setDate(date.getDate() + 1);
        break;
      case 'weekly':
        date.setDate(date.getDate() + 7);
        break;
      case 'biweekly':
        date.setDate(date.getDate() + 14);
        break;
      case 'monthly':
        date.setMonth(date.getMonth() + 1);
        break;
      case 'annually':
        date.setFullYear(date.getFullYear() + 1);
        break;
      default:
        date.setDate(date.getDate() + 30);
    }
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function openNewRecurring() {
    setRecurringForm({
      ...defaultRecurringForm,
      accountId: accountFilter !== 'all' ? accountFilter : (bankingAccounts[0]?.id || '')
    });
    setRecurringDialog({ open: true });
  }

  function openEditRecurring(item: LedgerRecurringTransaction) {
    let formSplits: SplitForm[] = [];
    if (item.splits) {
      formSplits = typeof item.splits === 'string' ? JSON.parse(item.splits) : item.splits;
    }
    setRecurringForm({
      accountId: item.accountId,
      payee: item.payee,
      amount: item.amount,
      categoryId: item.isSplit ? 'split' : (item.transferAccountId ? 'transfer' : (item.categoryId || '')),
      transferAccountId: item.transferAccountId || '',
      memo: item.memo || '',
      frequency: item.frequency,
      startDate: item.startDate,
      nextDueDate: item.nextDueDate,
      isActive: item.isActive,
      splits: formSplits
    });
    // Detect sign from existing amount for expense accounts
    const rAcct = (accounts || []).find(a => a.id === item.accountId);
    if (rAcct && (rAcct.type === 'Expenses' || rAcct.type === 'Credit Card')) {
      setRecurringAmountSign(item.amount >= 0 ? 'positive' : 'negative');
    }
    setRecurringDialog({ open: true, editing: item });
  }

  async function deleteRecurring(item: LedgerRecurringTransaction) {
    if (!confirm(`Are you sure you want to delete the schedule for "${item.payee}"?`)) return;
    try {
      await db.ledgerRecurringTransactions.delete(item.id);
      await queryClient.invalidateQueries({ queryKey: ['ledgerRecurringTransactions'] });
      toast({ title: 'Recurring schedule deleted' });
    } catch (e: any) {
      toast({ title: 'Error deleting schedule', description: e.message, variant: 'destructive' });
    }
  }

  async function postRecurring(item: LedgerRecurringTransaction) {
    try {
      const txId = crypto.randomUUID();
      const isSplit = item.isSplit;
      const isTransfer = !!item.transferAccountId;
      
      const txData: any = {
        accountId: item.accountId,
        date: item.nextDueDate,
        payee: item.payee,
        amount: Number(item.amount),
        categoryId: isSplit || isTransfer ? null : (item.categoryId || null),
        isSplit,
        memo: item.memo || null,
        tags: [],
        status: 'cleared' as const,
        transferAccountId: item.transferAccountId || null,
      };

      const newTx = {
        id: txId,
        ...txData,
        createdAt: new Date().toISOString(),
      };

      await db.ledgerTransactions.add(newTx);

      if (isSplit && item.splits) {
        const parsedSplits = typeof item.splits === 'string' ? JSON.parse(item.splits) : item.splits;
        for (const s of parsedSplits) {
          await db.ledgerSplits.add({
            id: crypto.randomUUID(),
            transactionId: txId,
            categoryId: s.categoryId,
            amount: Number(s.amount),
            memo: s.memo || null,
            accountId: s.accountId || null,
          });
        }
      }

      const updatedNextDue = calculateNextDueDate(item.nextDueDate, item.frequency);
      await db.ledgerRecurringTransactions.update(item.id, {
        nextDueDate: updatedNextDue
      });

      await queryClient.invalidateQueries({ queryKey: ['ledgerTransactions'] });
      await queryClient.invalidateQueries({ queryKey: ['ledgerSplits'] });
      await queryClient.invalidateQueries({ queryKey: ['ledgerRecurringTransactions'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });

      toast({
        title: 'Transaction Posted',
        description: `Posted ${item.payee} to ledger. Next due date is ${updatedNextDue}.`
      });
    } catch (e: any) {
      toast({ title: 'Error posting transaction', description: e.message, variant: 'destructive' });
    }
  }

  async function skipRecurring(item: LedgerRecurringTransaction) {
    try {
      const updatedNextDue = calculateNextDueDate(item.nextDueDate, item.frequency);
      await db.ledgerRecurringTransactions.update(item.id, {
        nextDueDate: updatedNextDue
      });
      await queryClient.invalidateQueries({ queryKey: ['ledgerRecurringTransactions'] });
      toast({
        title: 'Occurrence Skipped',
        description: `Skipped occurrence for ${item.payee}. Next due date is ${updatedNextDue}.`
      });
    } catch (e: any) {
      toast({ title: 'Error skipping occurrence', description: e.message, variant: 'destructive' });
    }
  }

  async function toggleRecurringActive(item: LedgerRecurringTransaction) {
    try {
      const nextActive = !item.isActive;
      await db.ledgerRecurringTransactions.update(item.id, {
        isActive: nextActive
      });
      await queryClient.invalidateQueries({ queryKey: ['ledgerRecurringTransactions'] });
      toast({
        title: nextActive ? 'Schedule Activated' : 'Schedule Paused',
        description: `Schedule for ${item.payee} is now ${nextActive ? 'active' : 'paused'}.`
      });
    } catch (e: any) {
      toast({ title: 'Error updating schedule', description: e.message, variant: 'destructive' });
    }
  }

  async function saveRecurring() {
    if (!recurringForm.accountId || !recurringForm.payee || !recurringForm.startDate || !recurringForm.nextDueDate) {
      toast({ title: 'Missing fields', description: 'Please fill in all required fields.', variant: 'destructive' });
      return;
    }

    const isSplit = recurringForm.categoryId === 'split';
    const isTransfer = recurringForm.categoryId === 'transfer';

    if (isSplit) {
      const totalSplits = recurringForm.splits.reduce((sum, s) => sum + (s.amount || 0), 0);
      if (Math.abs(totalSplits - recurringForm.amount) > 0.001) {
        toast({ title: 'Split mismatch', description: 'The split amounts must sum to the schedule amount.', variant: 'destructive' });
        return;
      }
      if (recurringForm.splits.some(s => !s.categoryId)) {
        toast({ title: 'Missing category', description: 'Please select a category for all split lines.', variant: 'destructive' });
        return;
      }
    }

    try {
      const serializedSplits = isSplit ? JSON.stringify(recurringForm.splits.map(s => ({
        categoryId: s.categoryId,
        amount: Number(s.amount),
        memo: s.memo || '',
        accountId: s.accountId || ''
      }))) : null;

      const scheduleData: any = {
        accountId: recurringForm.accountId,
        payee: recurringForm.payee,
        amount: Number(recurringForm.amount),
        categoryId: isSplit || isTransfer ? null : (recurringForm.categoryId || null),
        isSplit,
        memo: recurringForm.memo || null,
        tags: JSON.stringify([]),
        transferAccountId: isTransfer ? (recurringForm.transferAccountId || null) : null,
        frequency: recurringForm.frequency,
        startDate: recurringForm.startDate,
        nextDueDate: recurringForm.nextDueDate,
        isActive: recurringForm.isActive,
        splits: serializedSplits
      };

      if (recurringDialog.editing) {
        await db.ledgerRecurringTransactions.update(recurringDialog.editing.id, scheduleData);
        toast({ title: 'Recurring schedule updated' });
      } else {
        await db.ledgerRecurringTransactions.add({
          id: crypto.randomUUID(),
          ...scheduleData,
          createdAt: new Date().toISOString()
        });
        toast({ title: 'Recurring schedule created' });
      }

      await queryClient.invalidateQueries({ queryKey: ['ledgerRecurringTransactions'] });
      setRecurringDialog({ open: false });
    } catch (e: any) {
      toast({ title: 'Error saving schedule', description: e.message, variant: 'destructive' });
    }
  }

  function addRecurringSplit() {
    setRecurringForm(f => {
      const currentSum = f.splits.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
      const remaining = Number((f.amount - currentSum).toFixed(2));
      const initialAmount = Math.abs(remaining) > 0.0001 ? remaining : 0;
      return {
        ...f,
        splits: [...f.splits, { categoryId: '', amount: initialAmount, memo: '', accountId: '' }]
      };
    });
  }

  function updateRecurringSplit(index: number, field: keyof SplitForm, value: any) {
    setRecurringForm(f => {
      const nextSplits = [...f.splits];
      nextSplits[index] = { ...nextSplits[index], [field]: value };
      return { ...f, splits: nextSplits };
    });
  }

  const isAllSelected = useMemo(() => {
    const editable = filteredTx.filter(t => hasEditAccessForAccount(t.accountId));
    return editable.length > 0 && editable.every(t => selectedTxIds.has(t.id));
  }, [filteredTx, selectedTxIds, accountPermissions, user]);

  const isSomeSelected = useMemo(() => {
    const editable = filteredTx.filter(t => hasEditAccessForAccount(t.accountId));
    const isAll = editable.length > 0 && editable.every(t => selectedTxIds.has(t.id));
    return !isAll && editable.some(t => selectedTxIds.has(t.id));
  }, [filteredTx, selectedTxIds, accountPermissions, user]);

  if (isLoading) {
    return (
      <div className="p-8 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground min-h-[400px] bg-[#000B18]">
        <RefreshCw className="h-8 w-8 animate-spin text-primary" />
        <span>Loading ledger data...</span>
      </div>
    );
  }

  if (isError) {
    return (
      <QueryErrorState
        title="Failed to Load Ledger Data"
        onRetry={handleRetry}
      />
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 flex-1 min-h-0 flex flex-col">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-baseline gap-2 sm:gap-3">
            <h1 className="text-xl sm:text-2xl font-bold">Ledger</h1>
            {selectedAccount && (
              <span className="text-xs sm:text-sm font-semibold text-muted-foreground bg-muted px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md border">
                {selectedAccount.name}:{' '}
                <span className="font-mono text-foreground font-bold">
                  {(() => {
                    const balance = (selectedAccount.balances?.['CAD'] || 0) + (selectedAccount.balances?.['USD'] || 0);
                    const isExpense = selectedAccount.type === 'Expenses';
                    const displayValue = isExpense ? Math.abs(balance) : balance;
                    return formatCurrency(displayValue, selectedAccount.currency);
                  })()}
                </span>
              </span>
            )}
          </div>
          <p className="text-muted-foreground text-sm">All transactions across your accounts</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {lastMutation && (
            <Button size="sm" variant="outline" onClick={handleUndo} className="border-amber-500 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/20 flex items-center gap-1.5">
              <Undo2 className="h-3.5 w-3.5" />
              Undo Last ({lastMutation.type})
            </Button>
          )}

          {/* Primary Action */}
          {viewMode === 'transactions' ? (
            <>
              {(accountFilter === 'all' || hasEditAccessForAccount(accountFilter)) && (
                <Button onClick={openNew} size="sm" className="bg-primary hover:bg-primary/95 text-primary-foreground font-semibold flex items-center gap-1">
                  <Plus className="h-4 w-4" /> Add Transaction
                </Button>
              )}

              {(accountFilter === 'all' || hasEditAccessForAccount(accountFilter)) && (
                <Button size="sm" variant="outline" asChild>
                  <Link href={`/import-expenses${accountFilter !== 'all' ? `?account=${encodeURIComponent(accountFilter)}` : ''}`}>Import Transactions</Link>
                </Button>
              )}

              <Button
                size="sm"
                variant="outline"
                onClick={() => setReconcileOpen(true)}
                disabled={accountFilter === 'all' || !hasEditAccessForAccount(accountFilter)}
                title={accountFilter === 'all' ? "Select a single account to reconcile" : !hasEditAccessForAccount(accountFilter) ? "You do not have permission to reconcile this account" : "Reconcile account"}
              >
                Reconcile
              </Button>
            </>
          ) : (
            (accountFilter === 'all' || hasEditAccessForAccount(accountFilter)) && (
              <Button onClick={openNewRecurring} size="sm" className="bg-primary hover:bg-primary/95 text-primary-foreground font-semibold flex items-center gap-1">
                <Plus className="h-4 w-4" /> Add Schedule
              </Button>
            )
          )}

          {/* Utilities Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" className="flex items-center gap-1">
                Utilities <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem
                disabled={filteredTx.length === 0}
                onClick={() => {
                  const expensesToExport = filteredTx.filter(t => t.amount < 0);
                  exportCSV(expensesToExport, categories, accounts);
                }}
                className="flex items-center gap-2 cursor-pointer text-sm"
              >
                <Download className="h-4 w-4 text-muted-foreground" /> Export Expenses CSV
              </DropdownMenuItem>
              {(accountFilter === 'all' || hasEditAccessForAccount(accountFilter)) && (
                <DropdownMenuItem
                  onClick={() => setRenamePayeeDialog({ open: true })}
                  className="flex items-center gap-2 cursor-pointer text-sm"
                >
                  <Pencil className="h-4 w-4 text-muted-foreground" /> Rename Payee
                </DropdownMenuItem>
              )}
              {(accountFilter === 'all' || hasEditAccessForAccount(accountFilter)) && (
                <DropdownMenuItem
                  onClick={handleOpenDeduplicate}
                  className="flex items-center gap-2 cursor-pointer text-sm"
                >
                  <ArrowRightLeft className="h-4 w-4 text-muted-foreground" /> De-duplicate
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="flex items-center gap-1 border-b border-border pb-1 mb-2">
        <Button
          variant={viewMode === 'transactions' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setViewMode('transactions')}
          className="font-semibold text-xs h-8 px-3"
        >
          Transactions
        </Button>
        <Button
          variant={viewMode === 'recurring' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setViewMode('recurring')}
          className="font-semibold text-xs h-8 px-3 relative"
        >
          Recurring Schedules
          {dueRecurringCount > 0 && (
            <span className="ml-1.5 inline-flex items-center justify-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white animate-pulse">
              {dueRecurringCount}
            </span>
          )}
        </Button>
      </div>

      {viewMode === 'recurring' ? (
        <div className="space-y-4 flex-1 flex flex-col min-h-0">
          {dueRecurringCount > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/20 text-amber-800 dark:text-amber-300 rounded-lg p-3 flex items-center justify-between text-xs shadow-xs">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <span>You have <strong>{dueRecurringCount}</strong> recurring transaction{dueRecurringCount > 1 ? 's' : ''} due or overdue. Click "Post" to record them in the ledger.</span>
              </div>
            </div>
          )}

          <div className="flex-1 rounded-lg border border-border overflow-hidden bg-card flex flex-col min-h-0">
            <div className="overflow-auto custom-scrollbar flex-1">
              <table className="w-full text-sm relative">
                <thead className="sticky top-0 bg-muted/95 backdrop-blur-xs z-10">
                  <tr className="border-b border-border text-xs font-semibold text-muted-foreground text-left">
                    <th className="px-4 py-3 w-20 text-center">Status</th>
                    <th className="px-4 py-3">Payee</th>
                    <th className="px-4 py-3">Account</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Frequency</th>
                    <th className="px-4 py-3">Next Due Date</th>
                    <th className="px-4 py-3 text-right w-32">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {recurringTxs.length === 0 && (
                    <tr>
                      <td colSpan={8} className="text-center py-12 text-muted-foreground">No recurring schedules created yet. Click "Add Schedule" to create one.</td>
                    </tr>
                  )}
                  {recurringTxs.map(item => {
                    const acc = accMap.get(item.accountId);
                    const isExpense = item.amount < 0;
                    const isOverdue = item.isActive && item.nextDueDate <= todayStr;
                    
                    let catDisplay = 'uncategorized';
                    if (item.transferAccountId) {
                      catDisplay = 'Transfer';
                    } else if (item.isSplit) {
                      catDisplay = 'Split';
                    } else if (item.categoryId) {
                      const cat = catMap.get(item.categoryId);
                      catDisplay = cat ? (cat.group === cat.name ? cat.name : `${cat.group}:${cat.name}`) : 'uncategorized';
                    }

                    return (
                      <tr key={item.id} className={cn(
                        "hover:bg-muted/30 transition-colors group",
                        !item.isActive && "opacity-60",
                        isOverdue && "bg-amber-500/5 hover:bg-amber-500/10 dark:bg-amber-500/10 dark:hover:bg-amber-500/15"
                      )}>
                        <td className="px-4 py-3 text-center">
                          <button
                            onClick={() => toggleRecurringActive(item)}
                            className={cn(
                              "inline-flex items-center justify-center px-2 py-0.5 rounded text-[10px] font-bold uppercase transition-colors cursor-pointer",
                              item.isActive 
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400" 
                                : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-400"
                            )}
                          >
                            {item.isActive ? "Active" : "Paused"}
                          </button>
                        </td>
                        <td className="px-4 py-3 font-medium">
                          <div>
                            {item.payee}
                            {item.memo && <div className="text-xs text-muted-foreground font-normal mt-0.5">{item.memo}</div>}
                          </div>
                        </td>
                        <td className="px-4 py-3">{acc?.name || 'Unknown'}</td>
                        <td className="px-4 py-3">
                          {item.isSplit ? (
                            <Badge variant="outline" className="font-normal text-xs bg-slate-100 dark:bg-slate-800">Split</Badge>
                          ) : item.transferAccountId ? (
                            <Badge variant="secondary" className="font-normal text-xs flex w-fit items-center gap-1">
                              <ArrowRightLeft className="h-3 w-3" /> Transfer
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground">{catDisplay}</span>
                          )}
                        </td>
                        <td className={cn("px-4 py-3 text-right font-mono font-semibold", isExpense ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400")}>
                          {isExpense ? '' : '+'}{formatCurrency(item.amount, acc?.currency || 'CAD')}
                        </td>
                        <td className="px-4 py-3 capitalize">{item.frequency}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            {isOverdue && (
                              <Badge variant="outline" className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 px-1 py-0 text-[10px] font-semibold flex items-center gap-0.5">
                                <Clock className="h-3 w-3" />
                                Due
                              </Badge>
                            )}
                            <span className={cn(isOverdue && "text-amber-600 dark:text-amber-400 font-semibold")}>{item.nextDueDate}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {item.isActive && (
                              <>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/20"
                                  onClick={() => postRecurring(item)}
                                  title="Post Transaction"
                                >
                                  <Check className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/20"
                                  onClick={() => skipRecurring(item)}
                                  title="Skip Occurrence"
                                >
                                  <ArrowRightLeft className="h-4 w-4" />
                                </Button>
                              </>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 opacity-75 hover:opacity-100"
                              onClick={() => openEditRecurring(item)}
                              title="Edit Schedule"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-destructive hover:bg-destructive/10"
                              onClick={() => deleteRecurring(item)}
                              title="Delete Schedule"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <>
          {dueRecurringCount > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/20 text-amber-800 dark:text-amber-300 rounded-lg p-3 flex items-center justify-between text-xs shadow-xs mb-3">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400 animate-pulse" />
                <span>You have <strong>{dueRecurringCount}</strong> recurring transaction{dueRecurringCount > 1 ? 's' : ''} due or overdue.</span>
              </div>
              <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs bg-background hover:bg-muted" onClick={() => setViewMode('recurring')}>
                Review Schedules
              </Button>
            </div>
          )}
          
          {/* Mobile view controls */}
          <div className="flex md:hidden items-center justify-between bg-muted/40 p-2 rounded-lg border border-border/80 text-xs mb-3 shadow-xs">
            <span className="font-semibold text-muted-foreground ml-1">View Options</span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-8 px-2.5 gap-1 text-xs rounded-md transition-all",
                  showMobileStats 
                    ? "bg-primary/10 text-primary hover:bg-primary/20 dark:bg-primary/20 dark:text-primary-foreground" 
                    : "text-muted-foreground hover:bg-muted"
                )}
                onClick={() => setShowMobileStats(!showMobileStats)}
                title="Toggle summary cards"
              >
                <PieChart className="h-3.5 w-3.5" />
                <span>Stats</span>
              </Button>

              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-8 px-2.5 gap-1 text-xs rounded-md transition-all",
                  showMobileFilters 
                    ? "bg-primary/10 text-primary hover:bg-primary/20 dark:bg-primary/20 dark:text-primary-foreground" 
                    : "text-muted-foreground hover:bg-muted"
                )}
                onClick={() => setShowMobileFilters(!showMobileFilters)}
                title="Toggle search and filters"
              >
                <Filter className="h-3.5 w-3.5" />
                <span>Filters</span>
              </Button>

              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 gap-1 text-xs rounded-md transition-all text-muted-foreground hover:bg-muted"
                onClick={() => setMobileViewMode(mobileViewMode === 'cards' ? 'table' : 'cards')}
                title={mobileViewMode === 'cards' ? "Switch to Table view" : "Switch to Cards view"}
              >
                {mobileViewMode === 'cards' ? (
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
            </div>
          </div>

          <div className={cn("space-y-3 bg-card p-3 rounded-lg border shadow-sm", !showMobileFilters && "hidden md:block")}>
        <div className="flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              id="ledger-search-input"
              placeholder="Search payee or memo..." 
              className="pl-8 h-9 text-sm" 
              value={searchTerm} 
              onChange={(e) => { setSearchTerm(e.target.value); setPage(0); }} 
            />
          </div>
          
          {bankingAccounts.length > 5 ? (
            <SearchableSelect
              options={filterAccountOptions}
              value={accountFilter}
              onValueChange={v => { setAccountFilter(v); setPage(0); }}
              placeholder="All Accounts"
              className="w-[180px] h-9 text-sm"
            />
          ) : (
            <Select value={accountFilter} onValueChange={v => { setAccountFilter(v); setPage(0); }}>
              <SelectTrigger className="w-[180px] h-9 text-sm">
                <SelectValue placeholder="All Accounts" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Accounts</SelectItem>
                {bankingAccounts.map(a => (
                  <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {uniqueOwnerships.length > 0 && (
            <Select value={ownershipFilter} onValueChange={v => { setOwnershipFilter(v); setPage(0); }}>
              <SelectTrigger className="w-[140px] h-9 text-sm">
                <SelectValue placeholder="All Ownership" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Ownership</SelectItem>
                {uniqueOwnerships.map(o => (
                  <SelectItem key={o} value={o}>{o}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Select value={yearFilter} onValueChange={v => { setYearFilter(v); setPage(0); }}>
            <SelectTrigger className="w-[120px] h-9 text-sm">
              <SelectValue placeholder="All Years" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Years</SelectItem>
              {uniqueYears.map(y => (
                <SelectItem key={y} value={y}>{y}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          
          <div className="flex items-center gap-1">
            <Popover open={categoryOpen} onOpenChange={setCategoryOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={categoryOpen}
                  className="w-[180px] h-9 justify-between text-left font-normal text-sm"
                >
                  <span className="truncate">
                    {categoryFilter === 'all'
                      ? 'All Categories'
                      : categoryFilter === 'uncategorized'
                        ? 'Uncategorized'
                        : categoryFilter === 'split'
                          ? 'Split'
                          : categoryFilter === 'transfer'
                            ? 'Transfer'
                            : categories.find(c => c.id === categoryFilter)
                              ? (() => {
                                  const c = categories.find(c => c.id === categoryFilter)!;
                                  return c.group === c.name ? c.name : `${c.group}:${c.name}`;
                                })()
                              : 'All Categories'}
                  </span>
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[200px] p-0 resize overflow-hidden min-h-[200px] h-[350px] max-h-[80vh] flex flex-col" align="start">
                <Command className="flex-1 flex flex-col h-full overflow-hidden">
                  <CommandInput placeholder="Search categories..." />
                  <CommandList className="max-h-none flex-1">
                    <CommandEmpty>No category found.</CommandEmpty>
                    <CommandGroup className="overflow-y-auto">
                      <CommandItem
                        value="all"
                        onSelect={() => {
                          setCategoryFilter('all');
                          setPage(0);
                          setCategoryOpen(false);
                        }}
                      >
                        <Check
                          className={cn(
                            "mr-2 h-4 w-4",
                            categoryFilter === 'all' ? "opacity-100" : "opacity-0"
                          )}
                        />
                        All Categories
                      </CommandItem>
                      <CommandItem
                        value="uncategorized"
                        onSelect={() => {
                          setCategoryFilter('uncategorized');
                          setPage(0);
                          setCategoryOpen(false);
                        }}
                      >
                        <Check
                          className={cn(
                            "mr-2 h-4 w-4",
                            categoryFilter === 'uncategorized' ? "opacity-100" : "opacity-0"
                          )}
                        />
                        Uncategorized
                      </CommandItem>
                      <CommandItem
                        value="split"
                        onSelect={() => {
                          setCategoryFilter('split');
                          setPage(0);
                          setCategoryOpen(false);
                        }}
                      >
                        <Check
                          className={cn(
                            "mr-2 h-4 w-4",
                            categoryFilter === 'split' ? "opacity-100" : "opacity-0"
                          )}
                        />
                        Split
                      </CommandItem>
                      <CommandItem
                        value="transfer"
                        onSelect={() => {
                          setCategoryFilter('transfer');
                          setPage(0);
                          setCategoryOpen(false);
                        }}
                      >
                        <Check
                          className={cn(
                            "mr-2 h-4 w-4",
                            categoryFilter === 'transfer' ? "opacity-100" : "opacity-0"
                          )}
                        />
                        Transfer
                      </CommandItem>
                      {sortedCategoriesForDropdown.map(c => (
                        <CommandItem
                          key={c.id}
                          value={`${c.group}:${c.name}`}
                          onSelect={() => {
                            setCategoryFilter(c.id);
                            setPage(0);
                            setCategoryOpen(false);
                          }}
                        >
                          <Check
                            className={cn(
                              "mr-2 h-4 w-4",
                              categoryFilter === c.id ? "opacity-100" : "opacity-0"
                            )}
                          />
                          <span className="truncate">
                            {c.group === c.name ? c.name : `${c.group}:${c.name}`}
                          </span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>

            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" title="Manage Categories">
                  <Tags className="h-4 w-4 text-muted-foreground hover:text-foreground" />
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-[90vw] sm:max-w-3xl overflow-y-auto p-0">
                <Categories />
              </SheetContent>
            </Sheet>
          </div>

          <Popover open={payeeOpen} onOpenChange={setPayeeOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                role="combobox"
                aria-expanded={payeeOpen}
                className="w-[180px] h-9 justify-between text-left font-normal text-sm"
              >
                <span className="truncate">
                  {payeeFilter === 'all' ? 'All Payees' : payeeFilter}
                </span>
                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[200px] p-0 resize overflow-hidden min-h-[200px] h-[350px] max-h-[80vh] flex flex-col" align="start">
              <Command className="flex-1 flex flex-col h-full overflow-hidden">
                <CommandInput placeholder="Search payees..." />
                <CommandList className="max-h-none flex-1">
                  <CommandEmpty>No payee found.</CommandEmpty>
                  <CommandGroup className="overflow-y-auto">
                    <CommandItem
                      value="all"
                      onSelect={() => {
                        setPayeeFilter('all');
                        setPage(0);
                        setPayeeOpen(false);
                      }}
                    >
                      <Check
                        className={cn(
                          "mr-2 h-4 w-4",
                          payeeFilter === 'all' ? "opacity-100" : "opacity-0"
                        )}
                      />
                      All Payees
                    </CommandItem>
                    {uniquePayees.map((p) => (
                      <CommandItem
                        key={p}
                        value={p}
                        onSelect={() => {
                          setPayeeFilter(p);
                          setPage(0);
                          setPayeeOpen(false);
                        }}
                      >
                        <Check
                          className={cn(
                            "mr-2 h-4 w-4",
                            payeeFilter === p ? "opacity-100" : "opacity-0"
                          )}
                        />
                        <span className="truncate">{p}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>

          <Button
            variant="outline"
            size="sm"
            className="h-9 text-xs"
            onClick={() => setAdvancedSearchOpen(!advancedSearchOpen)}
          >
            <SlidersHorizontal className="h-4 w-4 mr-2" />
            Advanced
            {(startDate || endDate || minAmount || maxAmount || statusFilter !== 'all' || memoSearch || useFuzzySearch) && (
              <Badge className="ml-2 px-1 text-[10px] h-4 leading-none bg-primary text-primary-foreground">Active</Badge>
            )}
          </Button>

          {isFiltered && (
            <Button
              variant="ghost"
              size="sm"
              className="h-9 text-xs text-muted-foreground"
              onClick={() => {
                setSearchTerm('');
                setAccountFilter('all');
                setOwnershipFilter('all');
                setCategoryFilter('all');
                setPayeeFilter('all');
                setYearFilter('all');
                setStartDate('');
                setEndDate('');
                setMinAmount('');
                setMaxAmount('');
                setStatusFilter('all');
                setMemoSearch('');
                setUseFuzzySearch(false);
                setPage(0);
              }}
            >
              <X className="h-4 w-4 mr-1.5" /> Clear Filters
            </Button>
          )}
        </div>

        {advancedSearchOpen && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-3 border-t border-dashed animate-in fade-in slide-in-from-top-1 duration-200">
            <div className="space-y-1">
              <Label className="text-[10px] font-semibold text-muted-foreground uppercase">Start Date</Label>
              <Input type="date" className="h-8 text-xs" value={startDate} onChange={e => { setStartDate(e.target.value); setPage(0); }} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] font-semibold text-muted-foreground uppercase">End Date</Label>
              <Input type="date" className="h-8 text-xs" value={endDate} onChange={e => { setEndDate(e.target.value); setPage(0); }} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] font-semibold text-muted-foreground uppercase">Min Amount</Label>
              <Input type="number" step="0.01" placeholder="0.00" className="h-8 text-xs" value={minAmount} onChange={e => { setMinAmount(e.target.value); setPage(0); }} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] font-semibold text-muted-foreground uppercase">Max Amount</Label>
              <Input type="number" step="0.01" placeholder="0.00" className="h-8 text-xs" value={maxAmount} onChange={e => { setMaxAmount(e.target.value); setPage(0); }} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] font-semibold text-muted-foreground uppercase">Memo Content</Label>
              <Input placeholder="Search memo text..." className="h-8 text-xs" value={memoSearch} onChange={e => { setMemoSearch(e.target.value); setPage(0); }} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] font-semibold text-muted-foreground uppercase">Status</Label>
              <Select value={statusFilter} onValueChange={v => { setStatusFilter(v); setPage(0); }}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="imported">Imported (Pending Approval)</SelectItem>
                  <SelectItem value="cleared">Cleared</SelectItem>
                  <SelectItem value="reconciled">Reconciled</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center space-x-2 pt-4">
              <Checkbox 
                id="ledger-fuzzy-search" 
                checked={useFuzzySearch} 
                onCheckedChange={(checked) => { setUseFuzzySearch(!!checked); setPage(0); }} 
              />
              <div className="grid gap-1 leading-none">
                <Label htmlFor="ledger-fuzzy-search" className="text-[10px] font-semibold text-muted-foreground cursor-pointer uppercase">
                  Fuzzy Search
                </Label>
                <p className="text-[9px] text-muted-foreground font-normal">
                  Includes category, amount, splits.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {selectedTxIds.size > 0 && (
        <div className="bg-blue-50/40 border border-blue-200 dark:border-blue-800/60 dark:bg-blue-950/10 p-4 rounded-lg flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm animate-in fade-in duration-200">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-blue-800 dark:text-blue-300">
              {filteredTx.filter(t => selectedTxIds.has(t.id)).length} of {selectedTxIds.size} selected transactions match active filters
            </span>
            <Button variant="ghost" size="sm" className="h-7 text-xs text-blue-600 dark:text-blue-400 font-semibold" onClick={() => setSelectedTxIds(new Set())}>
              Clear selection
            </Button>
          </div>
          
          <div className="flex flex-wrap items-center gap-4 md:gap-6">
            <div className="flex items-center gap-2">
              <Checkbox 
                id="bulk-edit-date" 
                checked={bulkFields.date} 
                onCheckedChange={(checked) => setBulkFields(prev => ({ ...prev, date: !!checked }))}
              />
              <Label htmlFor="bulk-edit-date" className="text-xs font-semibold text-muted-foreground select-none cursor-pointer">Date</Label>
              {bulkFields.date && (
                <Input 
                  type="date" 
                  className="h-8 text-xs w-[170px]" 
                  value={bulkValues.date} 
                  onChange={e => setBulkValues(prev => ({ ...prev, date: e.target.value }))}
                />
              )}
            </div>

            <div className="flex items-center gap-2">
              <Checkbox 
                id="bulk-edit-payee" 
                checked={bulkFields.payee} 
                onCheckedChange={(checked) => setBulkFields(prev => ({ ...prev, payee: !!checked }))}
              />
              <Label htmlFor="bulk-edit-payee" className="text-xs font-semibold text-muted-foreground select-none cursor-pointer">Payee</Label>
              {bulkFields.payee && (
                <div className="w-[180px]">
                  <SearchableSelect
                    options={payeeOptions}
                    value={bulkValues.payee}
                    onValueChange={v => setBulkValues(prev => ({ ...prev, payee: v }))}
                    allowCustom
                    placeholder="Select or type..."
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Checkbox 
                id="bulk-edit-category" 
                checked={bulkFields.category} 
                onCheckedChange={(checked) => setBulkFields(prev => ({ ...prev, category: !!checked }))}
              />
              <Label htmlFor="bulk-edit-category" className="text-xs font-semibold text-muted-foreground select-none cursor-pointer">Category</Label>
              {bulkFields.category && (
                <div className="w-[180px]">
                  <SearchableSelect
                    options={bulkCategoryOptions}
                    value={bulkValues.categoryId}
                    onValueChange={v => setBulkValues(prev => ({ ...prev, categoryId: v }))}
                    placeholder="Select category..."
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Checkbox 
                id="bulk-edit-account" 
                checked={bulkFields.account} 
                onCheckedChange={(checked) => setBulkFields(prev => ({ ...prev, account: !!checked }))}
              />
              <Label htmlFor="bulk-edit-account" className="text-xs font-semibold text-muted-foreground select-none cursor-pointer">Account</Label>
              {bulkFields.account && (
                <div className="w-[180px]">
                  {bulkAccountOptions.length > 5 ? (
                    <SearchableSelect
                      options={bulkAccountOptions}
                      value={bulkValues.accountId}
                      onValueChange={v => setBulkValues(prev => ({ ...prev, accountId: v }))}
                      placeholder="Select account..."
                    />
                  ) : (
                    <Select value={bulkValues.accountId} onValueChange={v => setBulkValues(prev => ({ ...prev, accountId: v }))}>
                      <SelectTrigger className="h-8 text-xs font-semibold text-foreground bg-background"><SelectValue placeholder="Select account..." /></SelectTrigger>
                      <SelectContent>
                        {bulkAccountOptions.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              )}
            </div>
            
            <Button 
              size="sm" 
              className="h-8" 
              onClick={handleBulkUpdate}
              disabled={
                filteredTx.filter(t => selectedTxIds.has(t.id)).length === 0 ||
                (!bulkFields.date && !bulkFields.payee && !bulkFields.category && !bulkFields.account)
              }
            >
              Apply Changes
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 border-blue-500/20 hover:bg-blue-500/10 text-blue-700 dark:text-blue-400"
              onClick={handleBulkChangeSign}
              disabled={filteredTx.filter(t => selectedTxIds.has(t.id)).length === 0}
            >
              Change Sign (+/-)
            </Button>
            {user?.role === 'admin' && (
              <Button
                variant="destructive"
                size="sm"
                className="h-8"
                onClick={handleBulkDelete}
                disabled={filteredTx.filter(t => selectedTxIds.has(t.id)).length === 0}
              >
                Delete Selected ({filteredTx.filter(t => selectedTxIds.has(t.id)).length})
              </Button>
            )}
            {filteredTx.filter(t => selectedTxIds.has(t.id) && t.status === 'imported').length > 0 && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 border-emerald-500/20 hover:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                onClick={() => handleApproveTxs(filteredTx.filter(t => selectedTxIds.has(t.id) && t.status === 'imported').map(t => t.id))}
              >
                Approve Selected ({filteredTx.filter(t => selectedTxIds.has(t.id) && t.status === 'imported').length})
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Summary Stats Cards */}
      <div className={cn("grid grid-cols-1 md:grid-cols-3 gap-4 animate-in fade-in duration-200", !showMobileStats && "hidden md:grid")}>
        <Card className="shadow-xs bg-muted/20">
          <CardContent className="p-4 flex flex-col">
            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Inflow</span>
            <div className="flex gap-4 mt-1">
              {Object.entries(filteredInflow).map(([ccy, val]) => (
                <span key={ccy} className="text-lg font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                  {formatCurrency(val, ccy as any)}
                </span>
              ))}
              {Object.keys(filteredInflow).length === 0 && (
                <span className="text-lg font-bold text-muted-foreground font-mono">{formatCurrency(0, 'CAD')}</span>
              )}
            </div>
          </CardContent>
        </Card>
        <Card className="shadow-xs bg-muted/20">
          <CardContent className="p-4 flex flex-col">
            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Outflow</span>
            <div className="flex gap-4 mt-1">
              {Object.entries(filteredOutflow).map(([ccy, val]) => (
                <span key={ccy} className="text-lg font-bold text-rose-600 dark:text-rose-400 font-mono">
                  {formatCurrency(val, ccy as any)}
                </span>
              ))}
              {Object.keys(filteredOutflow).length === 0 && (
                <span className="text-lg font-bold text-muted-foreground font-mono">{formatCurrency(0, 'CAD')}</span>
              )}
            </div>
          </CardContent>
        </Card>
        <Card className="shadow-xs bg-muted/20">
          <CardContent className="p-4 flex flex-col">
            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Net Change</span>
            <div className="flex gap-4 mt-1">
              {Object.entries(subTotals).map(([ccy, val]) => (
                <span key={ccy} className={cn("text-lg font-bold font-mono", val >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                  {val >= 0 ? '+' : ''}{formatCurrency(val, ccy as any)}
                </span>
              ))}
              {Object.keys(subTotals).length === 0 && (
                <span className="text-lg font-bold text-muted-foreground font-mono">{formatCurrency(0, 'CAD')}</span>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Grid Container */}
      <div className="flex-1 rounded-lg border border-border overflow-hidden bg-card">
        <div className="overflow-auto custom-scrollbar max-h-[350px] md:max-h-[calc(100vh-380px)]">
          <table className={cn("w-full text-sm relative ledger-table", mobileViewMode === 'cards' && "responsive-table")}>
            <thead className="sticky top-0 bg-muted/95 backdrop-blur-xs z-10">
              <tr className="border-b border-border text-xs font-semibold text-muted-foreground text-left">
                <th className="px-4 py-3 w-28">
                  <div className="flex items-center justify-center gap-2">
                    <Checkbox
                      checked={isAllSelected ? true : isSomeSelected ? "indeterminate" : false}
                      onCheckedChange={toggleSelectAll}
                      aria-label="Select all filtered transactions"
                      className="border-muted-foreground/50 data-[state=checked]:border-primary"
                    />
                    <span>Actions</span>
                    <button
                      type="button"
                      onClick={() => {
                        setStatusFilter(prev => prev === 'imported' ? 'all' : 'imported');
                        setPage(0);
                      }}
                      className={cn(
                        "p-1 rounded border transition-all cursor-pointer",
                        statusFilter === 'imported'
                          ? "bg-cyan-100 border-cyan-300 text-cyan-700 dark:bg-cyan-950/40 dark:border-cyan-800 dark:text-cyan-400"
                          : "border-transparent text-muted-foreground/60 hover:text-foreground hover:bg-muted"
                      )}
                      title="Filter to show only imported transactions not yet approved"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                  </div>
                </th>
                <th className="px-4 py-3 text-center w-12" title="Reconciliation Status">S</th>
                <th className="px-4 py-3 text-left cursor-pointer hover:bg-muted/50 select-none group" onClick={() => handleSort('date')}>
                  <div className="flex items-center gap-1">
                    Date
                    {sortCol === 'date' ? (
                      sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />
                    )}
                  </div>
                </th>
                <th className="px-4 py-3 text-left cursor-pointer hover:bg-muted/50 select-none group" onClick={() => handleSort('account')}>
                  <div className="flex items-center gap-1">
                    Account
                    {sortCol === 'account' ? (
                      sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />
                    )}
                  </div>
                </th>
                <th className="px-4 py-3 text-left cursor-pointer hover:bg-muted/50 select-none group" onClick={() => handleSort('payee')}>
                  <div className="flex items-center gap-1">
                    Payee / Memo
                    {sortCol === 'payee' ? (
                      sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />
                    )}
                  </div>
                </th>
                <th className="px-4 py-3 text-left cursor-pointer hover:bg-muted/50 select-none group" onClick={() => handleSort('category')}>
                  <div className="flex items-center gap-1">
                    Category
                    {sortCol === 'category' ? (
                      sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />
                    )}
                  </div>
                </th>
                <th className="px-4 py-3 text-right cursor-pointer hover:bg-muted/50 select-none group" onClick={() => handleSort('amount')}>
                  <div className="flex items-center justify-end gap-1">
                    Amount
                    {sortCol === 'amount' ? (
                      sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />
                    )}
                  </div>
                </th>
                {accountFilter !== 'all' && (
                  <th className="px-4 py-3 text-right">Balance</th>
                )}
                <th className="px-4 py-3 text-right w-16">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {paginatedTx.length === 0 && (
                <tr>
                  <td colSpan={accountFilter !== 'all' ? 9 : 8} className="text-center py-12 text-muted-foreground">No transactions found</td>
                </tr>
              )}
              {paginatedTx.map(t => {
                const acc = accMap.get(t.accountId);
                const cat = catMap.get(t.categoryId || '');
                const catDisplay = cat ? (cat.group === cat.name ? cat.name : `${cat.group}:${cat.name}`) : 'uncategorized';
                
                const isExpense = t.amount < 0;
                const isFuture = isFutureDate(t.date);
                const bgStyle = isFuture ? undefined : (accountFilter === 'all' ? { backgroundColor: getAccountBgColor(t.accountId) } : undefined);

                return (
                  <tr key={t.id} style={bgStyle} className={cn(
                    "hover:bg-muted/30 transition-colors group",
                    t.status === 'imported' && "bg-cyan-50/50 hover:bg-cyan-100/50 dark:bg-cyan-950/10 dark:hover:bg-cyan-900/20",
                    isFuture && "bg-amber-500/5 hover:bg-amber-500/10 dark:bg-amber-500/10 dark:hover:bg-amber-500/15"
                  )}>
                    <td className={cn("px-4 py-3 text-center ledger-col-actions", isFuture && "border-l-4 border-l-amber-500")}>
                      {hasEditAccessForAccount(t.accountId) ? (
                        <div className="flex items-center justify-center gap-1">
                          <Checkbox 
                            checked={selectedTxIds.has(t.id)} 
                            onCheckedChange={() => {}}
                            onClick={(e) => handleCheckboxClick(e, t.id)}
                            aria-label="Select row"
                          />
                          {t.status === 'imported' && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/20"
                              onClick={() => handleApproveTxs([t.id])}
                              title="Approve"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          <Button variant="ghost" size="icon" className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity" onClick={() => {
                              if ((t as any).isSplitItem) {
                                 const parent = transactions.find(x => x.id === (t as any).originalTransactionId);
                                 if (parent) openEdit(parent);
                              } else {
                                 openEdit(t);
                              }
                            }} title="Edit">
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-blue-500 hover:text-blue-600 opacity-0 group-hover:opacity-100 transition-opacity" onClick={() => duplicateTx(t)} title="Duplicate">
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">View Only</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap ledger-col-status">
                      {t.status === 'reconciled' ? (
                        <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400" title="Reconciled">
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                      ) : t.status === 'cleared' ? (
                        <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-400 font-semibold text-[10px]" title="Cleared">
                          C
                        </span>
                      ) : t.status === 'imported' ? (
                        <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-cyan-100 text-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-400 font-semibold text-[10px]" title="Imported (Not Approved)">
                          I
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950/20 dark:text-amber-500 font-semibold text-[10px]" title="Pending">
                          P
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap ledger-col-date">
                      <div className="flex items-center gap-1.5">
                        {isFuture && (
                          <Badge variant="outline" className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 px-1 py-0 text-[10px] font-semibold flex items-center gap-0.5">
                            <Clock className="h-3 w-3" />
                            Future
                          </Badge>
                        )}
                        <span className={cn(isFuture && "text-amber-600 dark:text-amber-400 font-semibold")}>{t.date}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 ledger-col-account">{acc?.name || 'Unknown'}</td>
                    <td className="px-4 py-3 font-medium ledger-col-payee">
                      {t.payee}
                      {t.memo && <div className="text-xs text-muted-foreground font-normal mt-0.5">{t.memo}</div>}
                    </td>
                    <td className="px-4 py-3 ledger-col-category">
                      {t.isSplit ? (
                        <Badge variant="outline" className="font-normal text-xs bg-slate-100 dark:bg-slate-800">Split</Badge>
                      ) : t.transferAccountId ? (
                        <Badge variant="secondary" className="font-normal text-xs flex w-fit items-center gap-1">
                          <ArrowRightLeft className="h-3 w-3" /> Transfer
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">{catDisplay}</span>
                      )}
                    </td>
                    <td className={cn("px-4 py-3 text-right font-mono font-semibold ledger-col-amount", isExpense ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400")}>
                      {(() => {
                        // When viewing a specific account, show the split amount assigned to this account
                        if (accountFilter !== 'all' && t.isSplit && t.accountId !== accountFilter && !t.transferAccountId) {
                          const txSplits = splits.filter(s => s.transactionId === t.id);
                          const splitSum = txSplits.filter(s => s.accountId === accountFilter).reduce((sum, s) => sum + s.amount, 0);
                          const isSplitExpense = splitSum < 0;
                          return <span className={cn(isSplitExpense ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400")}>
                            {isSplitExpense ? '' : '+'}{formatCurrency(splitSum, acc?.currency || 'CAD')}
                            <span className="text-[10px] text-muted-foreground ml-1" title={`Full amount: ${formatCurrency(t.amount, acc?.currency || 'CAD')}`}>split</span>
                          </span>;
                        }
                        return <>{isExpense ? '' : '+'}{formatCurrency(t.amount, acc?.currency || 'CAD')}</>;
                      })()}
                    </td>
                    {accountFilter !== 'all' && (
                      <td className="px-4 py-3 text-right font-mono text-muted-foreground whitespace-nowrap ledger-col-balance">
                        {formatCurrency(runningBalances.get(t.id) || 0, acc?.currency || 'CAD')}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right ledger-col-delete">
                      {hasEditAccessForAccount(t.accountId) ? (
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive opacity-0 group-hover:opacity-100 transition-opacity" onClick={() => remove(t)}>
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

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-2">
          <p className="text-xs text-muted-foreground">
            Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filteredTx.length)} of {filteredTx.length}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Previous</Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages - 1} onClick={() => setPage(p => p + 1)}>Next</Button>
          </div>
        </div>
      )}
        </>
      )}

      {/* Add / Edit Dialog */}
      <Dialog open={dialog.open} onOpenChange={o => setDialog({ open: o })}>
        <DialogContent className="max-w-[500px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{dialog.editing ? 'Edit Transaction' : 'New Transaction'}</DialogTitle>
          </DialogHeader>

          {/* Account Context Visual Highlight Block */}
          <div className="bg-purple-500/10 dark:bg-purple-500/20 border-2 border-purple-500/30 p-3.5 rounded-lg space-y-1.5 -mx-1 mt-1">
            <Label className="text-purple-700 dark:text-purple-400 font-bold text-xs uppercase tracking-wider">Account</Label>
            {bankingAccounts.length > 5 ? (
              <SearchableSelect
                options={dialogAccountOptions}
                value={form.accountId}
                onValueChange={v => {
                  const acct = (accounts || []).find(a => a.id === v);
                  const isExpense = acct && (acct.type === 'Expenses' || acct.type === 'Credit Card');
                  if (isExpense) setAmountSign('negative');
                  let amt = form.amount;
                  if (isExpense && amt > 0) amt = -amt;
                  else if (!isExpense && amt < 0) amt = Math.abs(amt);
                  setForm(f => ({ ...f, accountId: v, amount: amt }));
                }}
                placeholder="Select account"
                className="font-semibold text-foreground bg-background border-purple-500/30"
              />
            ) : (
              <Select value={form.accountId} onValueChange={v => {
                const acct = (accounts || []).find(a => a.id === v);
                const isExpense = acct && (acct.type === 'Expenses' || acct.type === 'Credit Card');
                if (isExpense) setAmountSign('negative');
                // Flip sign if switching to/from expense account
                let amt = form.amount;
                if (isExpense && amt > 0) amt = -amt;
                else if (!isExpense && amt < 0) amt = Math.abs(amt);
                setForm(f => ({ ...f, accountId: v, amount: amt }));
              }}>
                <SelectTrigger className="font-semibold text-foreground bg-background border-purple-500/30">
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  {bankingAccounts.map(a => <SelectItem key={a.id} value={a.id} className="font-semibold">{a.name} ({a.currency})</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4 py-4">
            <div className="space-y-2 col-span-2">
              <Label>Payee</Label>
              <SearchableSelect
                options={payeeOptions}
                value={form.payee}
                onValueChange={v => setForm(f => ({ ...f, payee: v }))}
                allowCustom
                placeholder="Select or type payee..."
                searchPlaceholder="Search payees..."
              />
            </div>
            
            <div className="space-y-2">
              <Label>Date</Label>
              <Input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
            </div>

            <div className="space-y-2">
              {(() => {
                const selectedAcct = (accounts || []).find(a => a.id === form.accountId);
                const isExpenseAcct = selectedAcct && (selectedAcct.type === 'Expenses' || selectedAcct.type === 'Credit Card');
                if (isExpenseAcct) {
                  return (
                    <>
                      <Label>Amount</Label>
                      <div className="flex gap-1.5 items-center">
                        <Button
                          type="button"
                          variant={amountSign === 'negative' ? 'default' : 'outline'}
                          size="sm"
                          className={cn('w-10 h-9 text-base font-bold shrink-0', amountSign === 'negative' ? 'bg-rose-600 hover:bg-rose-700 border-rose-600' : 'text-emerald-600 border-emerald-400 hover:bg-emerald-50')}
                          onClick={() => {
                            const newSign = amountSign === 'negative' ? 'positive' : 'negative';
                            setAmountSign(newSign);
                            setForm(f => ({ ...f, amount: newSign === 'negative' ? -Math.abs(f.amount) : Math.abs(f.amount) }));
                          }}
                          title={amountSign === 'negative' ? 'Expense (click for refund/credit)' : 'Refund/Credit (click for expense)'}
                        >
                          {amountSign === 'negative' ? '−' : '+'}
                        </Button>
                        <MathInput
                          value={Math.abs(form.amount)}
                          onValueChange={(val) => {
                            const abs = Math.abs(val);
                            setForm(f => ({ ...f, amount: amountSign === 'negative' ? -abs : abs }));
                          }}
                          placeholder="50.00"
                          className="flex-1"
                        />
                      </div>
                      <p className="text-[10px] text-muted-foreground">
                        {amountSign === 'negative' ? '🔴 Expense — click − to mark as refund/credit' : '🟢 Refund/Credit — click + to mark as expense'}
                      </p>
                    </>
                  );
                }
                return (
                  <>
                    <Label>Amount</Label>
                    <MathInput
                      value={form.amount}
                      onValueChange={(val) => setForm(f => ({ ...f, amount: val }))}
                      placeholder="-50.00 or 10+15"
                    />
                    <p className="text-[10px] text-muted-foreground">Tip: You can use math operators like 10+15</p>
                  </>
                );
              })()}
            </div>

            <div className="space-y-2 col-span-2">
              <Label>Category</Label>
              <SearchableSelect
                options={categoryOptions}
                value={form.categoryId}
                onValueChange={v => setForm(f => ({ ...f, categoryId: v }))}
                placeholder="Select category..."
                searchPlaceholder="Search or type Group:Name to create..."
                onCreateNew={handleCreateCategory}
              />
            </div>

            {form.categoryId === 'transfer' && (
              <div className="space-y-2 col-span-2 bg-muted/50 p-3 rounded-md border border-border/50">
                <Label>Transfer Account</Label>
                <SearchableSelect
                  options={(accounts || []).filter(a => a.id !== form.accountId).map(a => ({ value: a.id, label: `${a.name} (${a.currency})` }))}
                  value={form.transferAccountId}
                  onValueChange={v => setForm(f => ({ ...f, transferAccountId: v }))}
                  placeholder="Select opposing account..."
                  searchPlaceholder="Search accounts..."
                />
              </div>
            )}

            {form.categoryId === 'split' && (
              <div className="space-y-4 col-span-2 bg-muted/30 p-4 rounded-md border border-border/50">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold">Splits</h4>
                  <span className="text-xs text-muted-foreground">
                    Remaining: {formatCurrency(form.amount - form.splits.reduce((sum, split) => sum + (split.amount || 0), 0))}
                  </span>
                </div>
                {form.splits.map((split, i) => (
                  <div key={i} className="space-y-1.5 p-2.5 rounded-md bg-background/60 border border-border/30">
                    <div className="flex gap-2 items-start">
                      <div className="flex-1 space-y-1">
                        <SearchableSelect
                          options={plainCategoryOptions}
                          value={split.categoryId}
                          onValueChange={v => updateSplit(i, 'categoryId', v)}
                          placeholder="Select category..."
                          searchPlaceholder="Search or create..."
                          className="h-8 text-xs py-0"
                          onCreateNew={handleCreateCategory}
                        />
                      </div>
                      <div className="w-24 space-y-1">
                        <MathInput 
                          value={split.amount} 
                          onValueChange={v => updateSplit(i, 'amount', v)} 
                          className="h-8 text-xs"
                        />
                      </div>
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => setForm(f => ({...f, splits: f.splits.filter((_, idx) => idx !== i)}))}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <div className="flex gap-2 items-center mt-1.5">
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium shrink-0 w-12">Account</span>
                      <Select value={split.accountId || '__parent__'} onValueChange={v => updateSplit(i, 'accountId', v === '__parent__' ? '' : v)}>
                        <SelectTrigger className="h-7 text-xs flex-1">
                          <SelectValue placeholder="Parent account" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__parent__" className="text-xs">Parent account (default)</SelectItem>
                          {bankingAccounts.filter(a => a.id !== form.accountId).map(a => (
                            <SelectItem key={a.id} value={a.id} className="text-xs">{a.name} ({a.currency})</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex gap-2 items-center mt-1.5">
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium shrink-0 w-12">Memo</span>
                      <Input 
                        value={split.memo || ''} 
                        onChange={e => updateSplit(i, 'memo', e.target.value)}
                        className="h-7 text-xs flex-1"
                        placeholder="Split memo..."
                      />
                    </div>
                  </div>
                ))}
                <Button type="button" variant="outline" size="sm" onClick={addSplit} className="w-full text-xs h-8">
                  <Plus className="h-3 w-3 mr-1" /> Add Split Line
                </Button>
              </div>
            )}

            <div className="space-y-2 col-span-2">
              <Label>Memo / Notes</Label>
              <Input value={form.memo} onChange={e => setForm(f => ({ ...f, memo: e.target.value }))} placeholder="Optional notes" />
            </div>
          </div>
          <DialogFooter className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between w-full border-t pt-4">
            <div className="flex items-center gap-2">
              <Checkbox id="ledger-add-another" checked={addAnother} onCheckedChange={(checked) => setAddAnother(!!checked)} />
              <Label htmlFor="ledger-add-another" className="text-xs text-muted-foreground select-none cursor-pointer">Add another after saving</Label>
            </div>
            <div className="flex gap-2 justify-end w-full sm:w-auto">
              <Button variant="outline" onClick={() => setDialog({ open: false })} className="flex-1 sm:flex-initial">Cancel</Button>
              <Button onClick={save} className="flex-1 sm:flex-initial">Save Transaction</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Recurring Schedule Add / Edit Dialog */}
      <Dialog open={recurringDialog.open} onOpenChange={o => setRecurringDialog({ open: o })}>
        <DialogContent className="max-w-[500px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{recurringDialog.editing ? 'Edit Recurring Schedule' : 'New Recurring Schedule'}</DialogTitle>
          </DialogHeader>

          {/* Account Context */}
          <div className="bg-purple-500/10 dark:bg-purple-500/20 border-2 border-purple-500/30 p-3.5 rounded-lg space-y-1.5 -mx-1 mt-1">
            <Label className="text-purple-700 dark:text-purple-400 font-bold text-xs uppercase tracking-wider">Account</Label>
            {bankingAccounts.length > 5 ? (
              <SearchableSelect
                options={dialogAccountOptions}
                value={recurringForm.accountId}
                onValueChange={v => {
                  const acct = (accounts || []).find(a => a.id === v);
                  const isExpense = acct && (acct.type === 'Expenses' || acct.type === 'Credit Card');
                  if (isExpense) setRecurringAmountSign('negative');
                  let amt = recurringForm.amount;
                  if (isExpense && amt > 0) amt = -amt;
                  else if (!isExpense && amt < 0) amt = Math.abs(amt);
                  setRecurringForm(f => ({ ...f, accountId: v, amount: amt }));
                }}
                placeholder="Select account"
                className="font-semibold text-foreground bg-background border-purple-500/30"
              />
            ) : (
              <Select value={recurringForm.accountId} onValueChange={v => {
                const acct = (accounts || []).find(a => a.id === v);
                const isExpense = acct && (acct.type === 'Expenses' || acct.type === 'Credit Card');
                if (isExpense) setRecurringAmountSign('negative');
                let amt = recurringForm.amount;
                if (isExpense && amt > 0) amt = -amt;
                else if (!isExpense && amt < 0) amt = Math.abs(amt);
                setRecurringForm(f => ({ ...f, accountId: v, amount: amt }));
              }}>
                <SelectTrigger className="font-semibold text-foreground bg-background border-purple-500/30">
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  {bankingAccounts.map(a => <SelectItem key={a.id} value={a.id} className="font-semibold">{a.name} ({a.currency})</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4 py-4">
            <div className="space-y-2 col-span-2">
              <Label>Payee</Label>
              <SearchableSelect
                options={payeeOptions}
                value={recurringForm.payee}
                onValueChange={v => setRecurringForm(f => ({ ...f, payee: v }))}
                allowCustom
                placeholder="Select or type payee..."
                searchPlaceholder="Search payees..."
              />
            </div>

            <div className="space-y-2">
              <Label>Start Date</Label>
              <Input type="date" value={recurringForm.startDate} onChange={e => setRecurringForm(f => ({ ...f, startDate: e.target.value }))} />
            </div>

            <div className="space-y-2">
              <Label>Next Due Date</Label>
              <Input type="date" value={recurringForm.nextDueDate} onChange={e => setRecurringForm(f => ({ ...f, nextDueDate: e.target.value }))} />
            </div>

            <div className="space-y-2">
              {(() => {
                const selectedAcct = (accounts || []).find(a => a.id === recurringForm.accountId);
                const isExpenseAcct = selectedAcct && (selectedAcct.type === 'Expenses' || selectedAcct.type === 'Credit Card');
                if (isExpenseAcct) {
                  return (
                    <>
                      <Label>Amount</Label>
                      <div className="flex gap-1.5 items-center">
                        <Button
                          type="button"
                          variant={recurringAmountSign === 'negative' ? 'default' : 'outline'}
                          size="sm"
                          className={cn('w-10 h-9 text-base font-bold shrink-0', recurringAmountSign === 'negative' ? 'bg-rose-600 hover:bg-rose-700 border-rose-600' : 'text-emerald-600 border-emerald-400 hover:bg-emerald-50')}
                          onClick={() => {
                            const newSign = recurringAmountSign === 'negative' ? 'positive' : 'negative';
                            setRecurringAmountSign(newSign);
                            setRecurringForm(f => ({ ...f, amount: newSign === 'negative' ? -Math.abs(f.amount) : Math.abs(f.amount) }));
                          }}
                          title={recurringAmountSign === 'negative' ? 'Expense (click for refund/credit)' : 'Refund/Credit (click for expense)'}
                        >
                          {recurringAmountSign === 'negative' ? '−' : '+'}
                        </Button>
                        <MathInput
                          value={Math.abs(recurringForm.amount)}
                          onValueChange={(val) => {
                            const abs = Math.abs(val);
                            setRecurringForm(f => ({ ...f, amount: recurringAmountSign === 'negative' ? -abs : abs }));
                          }}
                          placeholder="50.00"
                          className="flex-1"
                        />
                      </div>
                      <p className="text-[10px] text-muted-foreground">
                        {recurringAmountSign === 'negative' ? '🔴 Expense — click − to mark as refund/credit' : '🟢 Refund/Credit — click + to mark as expense'}
                      </p>
                    </>
                  );
                }
                return (
                  <>
                    <Label>Amount</Label>
                    <MathInput
                      value={recurringForm.amount}
                      onValueChange={(val) => setRecurringForm(f => ({ ...f, amount: val }))}
                      placeholder="-50.00 or 10+15"
                    />
                    <p className="text-[10px] text-muted-foreground">Tip: You can use math operators like 10+15</p>
                  </>
                );
              })()}
            </div>

            <div className="space-y-2">
              <Label>Frequency</Label>
              <Select value={recurringForm.frequency} onValueChange={v => setRecurringForm(f => ({ ...f, frequency: v as any }))}>
                <SelectTrigger>
                  <SelectValue placeholder="Select frequency" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="biweekly">Bi-weekly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="annually">Annually</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2 col-span-2">
              <Label>Category</Label>
              <SearchableSelect
                options={categoryOptions}
                value={recurringForm.categoryId}
                onValueChange={v => setRecurringForm(f => ({ ...f, categoryId: v }))}
                placeholder="Select category..."
                searchPlaceholder="Search categories..."
              />
            </div>

            {recurringForm.categoryId === 'transfer' && (
              <div className="space-y-2 col-span-2 bg-muted/50 p-3 rounded-md border border-border/50">
                <Label>Transfer Account</Label>
                <SearchableSelect
                  options={(accounts || []).filter(a => a.id !== recurringForm.accountId).map(a => ({ value: a.id, label: `${a.name} (${a.currency})` }))}
                  value={recurringForm.transferAccountId}
                  onValueChange={v => setRecurringForm(f => ({ ...f, transferAccountId: v }))}
                  placeholder="Select opposing account..."
                  searchPlaceholder="Search accounts..."
                />
              </div>
            )}

            {recurringForm.categoryId === 'split' && (
              <div className="space-y-4 col-span-2 bg-muted/30 p-4 rounded-md border border-border/50">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold">Splits</h4>
                  <span className="text-xs text-muted-foreground">
                    Remaining: {formatCurrency(recurringForm.amount - recurringForm.splits.reduce((sum, split) => sum + (split.amount || 0), 0))}
                  </span>
                </div>
                {recurringForm.splits.map((split, i) => (
                  <div key={i} className="space-y-1.5 p-2.5 rounded-md bg-background/60 border border-border/30">
                    <div className="flex gap-2 items-start">
                      <div className="flex-1 space-y-1">
                        <SearchableSelect
                          options={plainCategoryOptions}
                          value={split.categoryId}
                          onValueChange={v => updateRecurringSplit(i, 'categoryId', v)}
                          placeholder="Select category..."
                          searchPlaceholder="Search categories..."
                          className="h-8 text-xs py-0"
                        />
                      </div>
                      <div className="w-24 space-y-1">
                        <MathInput 
                          value={split.amount} 
                          onValueChange={v => updateRecurringSplit(i, 'amount', v)} 
                          className="h-8 text-xs"
                        />
                      </div>
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => setRecurringForm(f => ({...f, splits: f.splits.filter((_, idx) => idx !== i)}))}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <div className="flex gap-2 items-center mt-1.5">
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium shrink-0 w-12">Account</span>
                      <Select value={split.accountId || '__parent__'} onValueChange={v => updateRecurringSplit(i, 'accountId', v === '__parent__' ? '' : v)}>
                        <SelectTrigger className="h-7 text-xs flex-1">
                          <SelectValue placeholder="Parent account" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__parent__" className="text-xs">Parent account (default)</SelectItem>
                          {bankingAccounts.filter(a => a.id !== recurringForm.accountId).map(a => (
                            <SelectItem key={a.id} value={a.id} className="text-xs">{a.name} ({a.currency})</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex gap-2 items-center mt-1.5">
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium shrink-0 w-12">Memo</span>
                      <Input 
                        value={split.memo || ''} 
                        onChange={e => updateRecurringSplit(i, 'memo', e.target.value)}
                        className="h-7 text-xs flex-1"
                        placeholder="Split memo..."
                      />
                    </div>
                  </div>
                ))}
                <Button type="button" variant="outline" size="sm" onClick={addRecurringSplit} className="w-full text-xs h-8">
                  <Plus className="h-3 w-3 mr-1" /> Add Split Line
                </Button>
              </div>
            )}

            <div className="space-y-2 col-span-2">
              <Label>Memo / Notes</Label>
              <Input value={recurringForm.memo} onChange={e => setRecurringForm(f => ({ ...f, memo: e.target.value }))} placeholder="Optional notes" />
            </div>

            <div className="flex items-center gap-2 col-span-2 py-1">
              <Checkbox 
                id="recurring-active" 
                checked={recurringForm.isActive} 
                onCheckedChange={(checked) => setRecurringForm(f => ({ ...f, isActive: !!checked }))} 
              />
              <Label htmlFor="recurring-active" className="text-sm font-medium cursor-pointer">Active schedule (creates alerts when due)</Label>
            </div>
          </div>
          <DialogFooter className="flex gap-2 justify-end w-full border-t pt-4">
            <Button variant="outline" onClick={() => setRecurringDialog({ open: false })} className="flex-1 sm:flex-initial">Cancel</Button>
            <Button onClick={saveRecurring} className="flex-1 sm:flex-initial">Save Schedule</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename Payee Dialog */}
      <Dialog open={renamePayeeDialog.open} onOpenChange={o => setRenamePayeeDialog(d => ({ ...d, open: o }))}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename Payee</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Select Existing Payee</Label>
              <SearchableSelect
                options={uniquePayees.map(p => ({ value: p, label: p }))}
                value={renamePayeeDialog.oldName || ''}
                onValueChange={v => setRenamePayeeDialog(d => ({ ...d, oldName: v, newName: d.newName || v }))}
                placeholder="Choose payee to rename..."
                searchPlaceholder="Search payees..."
              />
            </div>
            <div className="space-y-1.5">
              <Label>New Payee Name</Label>
              <Input
                value={renamePayeeDialog.newName || ''}
                onChange={e => setRenamePayeeDialog(d => ({ ...d, newName: e.target.value }))}
                placeholder="e.g. Walmart"
              />
            </div>
          </div>
          <DialogFooter className="flex flex-col sm:flex-row gap-2">
            <Button variant="outline" onClick={() => setRenamePayeeDialog({ open: false })} className="flex-1 sm:flex-initial">Cancel</Button>
            <Button onClick={renamePayee} className="flex-1 sm:flex-initial" disabled={!renamePayeeDialog.oldName || !renamePayeeDialog.newName?.trim()}>Rename Payee</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Deduplication Dialog */}
      <Dialog open={dedupOpen} onOpenChange={setDedupOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col p-6">
          <DialogHeader>
            <DialogTitle>Find & Resolve Duplicates</DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto pr-1 my-4 space-y-4">
            <p className="text-xs text-muted-foreground">
              We found {dedupGroups.length} group(s) of potential duplicate transactions. 
              Keep the checkbox <strong>checked</strong> for the transactions you want to <strong>delete</strong>.
            </p>
            {dedupGroups.map((group, gIdx) => (
              <div key={gIdx} className="border border-border rounded-lg p-3 bg-muted/20 space-y-2">
                <div className="flex justify-between items-center text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                  <span>Group #{gIdx + 1}</span>
                  <span className="font-mono text-xs text-foreground bg-muted px-1.5 py-0.5 rounded">
                    {formatCurrency(group[0].amount, accMap.get(group[0].accountId)?.currency || 'CAD')}
                  </span>
                </div>
                <div className="divide-y divide-border/50 text-xs">
                  {group.map(t => {
                    const acc = accMap.get(t.accountId);
                    const cat = catMap.get(t.categoryId || '');
                    const isChecked = selectedDupIds.has(t.id);
                    return (
                      <div key={t.id} className="py-2 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 flex-1 min-w-0">
                          <Checkbox
                            checked={isChecked}
                            onCheckedChange={(checked) => {
                              setSelectedDupIds(prev => {
                                const next = new Set(prev);
                                if (checked) {
                                  next.add(t.id);
                                } else {
                                  next.delete(t.id);
                                }
                                return next;
                              });
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold truncate">{t.payee}</span>
                              {t.status === 'imported' && (
                                <Badge variant="outline" className="text-[10px] font-normal text-cyan-600 bg-cyan-50 border-cyan-200 py-0 px-1">Imported</Badge>
                              )}
                            </div>
                            <div className="text-[10px] text-muted-foreground flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5">
                              <span>{t.date}</span>
                              <span>•</span>
                              <span>{acc?.name}</span>
                              <span>•</span>
                              <span className="truncate">{cat ? cat.name : 'Uncategorized'}</span>
                            </div>
                          </div>
                        </div>
                        <span className="font-mono text-muted-foreground text-[10px] select-none">
                          {isChecked ? (
                            <span className="text-destructive font-semibold">Delete</span>
                          ) : (
                            <span className="text-emerald-600 font-semibold">Keep</span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <DialogFooter className="flex flex-col sm:flex-row gap-2 mt-auto">
            <Button variant="outline" onClick={() => setDedupOpen(false)} className="flex-1 sm:flex-initial">Cancel</Button>
            <Button 
              onClick={handleResolveDuplicates} 
              variant="destructive"
              className="flex-1 sm:flex-initial" 
              disabled={selectedDupIds.size === 0}
            >
              Delete Selected Duplicates ({selectedDupIds.size})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reconciliation Dialog */}
      <Dialog open={reconcileOpen} onOpenChange={(open) => {
        if (!open) {
          setReconcileStep('details');
          setReconcileClearedIds(new Set());
          setStatementEndingBalance('');
        }
        setReconcileOpen(open);
      }}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] flex flex-col p-6">
          <DialogHeader>
            <DialogTitle>Reconcile Account: {accMap.get(accountFilter)?.name || ''}</DialogTitle>
          </DialogHeader>

          {reconcileStep === 'details' ? (
            <div className="space-y-4 py-4">
              <p className="text-xs text-muted-foreground">
                To reconcile your account, enter the statement ending date and the ending balance from your bank statement.
              </p>
              
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Beginning Balance</Label>
                  <Input
                    type="text"
                    disabled
                    value={formatCurrency(reconciledBalance, accMap.get(accountFilter)?.currency || 'CAD')}
                    className="font-mono bg-muted"
                  />
                  <p className="text-[10px] text-muted-foreground">Sum of previously reconciled transactions.</p>
                </div>
                
                <div className="space-y-1.5">
                  <Label>Statement Ending Date</Label>
                  <Input
                    type="date"
                    value={statementDate}
                    onChange={e => setStatementDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Statement Ending Balance</Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={statementEndingBalance}
                  onChange={e => setStatementEndingBalance(e.target.value)}
                  className="font-mono"
                />
              </div>

              <DialogFooter className="pt-4 border-t">
                <Button variant="outline" onClick={() => setReconcileOpen(false)}>Cancel</Button>
                <Button 
                  onClick={startReconciliation}
                  disabled={!statementEndingBalance || isNaN(parseFloat(statementEndingBalance))}
                >
                  Start Reconciliation
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <div className="flex-1 flex flex-col min-h-0">
              {/* Reconciliation Info Panels */}
              <div className="grid grid-cols-4 gap-2 bg-muted/40 p-3 rounded-lg border text-xs font-mono mb-4">
                <div className="flex flex-col">
                  <span className="text-[10px] text-muted-foreground uppercase">Statement Ending</span>
                  <span className="font-semibold">{formatCurrency(parseFloat(statementEndingBalance) || 0, accMap.get(accountFilter)?.currency || 'CAD')}</span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] text-muted-foreground uppercase">Cleared Balance</span>
                  <span className="font-semibold">{formatCurrency(clearedBalance, accMap.get(accountFilter)?.currency || 'CAD')}</span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] text-muted-foreground uppercase">Beginning Bal.</span>
                  <span className="font-semibold text-muted-foreground">{formatCurrency(reconciledBalance, accMap.get(accountFilter)?.currency || 'CAD')}</span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] text-muted-foreground uppercase">Difference</span>
                  <span className={cn(
                    "font-bold",
                    Math.abs(diff) < 0.005 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                  )}>
                    {formatCurrency(diff, accMap.get(accountFilter)?.currency || 'CAD')}
                  </span>
                </div>
              </div>

              {/* Transactions List */}
              <div className="flex-1 overflow-y-auto pr-1 space-y-2 mb-4 border rounded-lg p-2 max-h-[350px]">
                <div className="flex justify-between items-center px-1 text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                  <span>Match to Bank Statement</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setReconcileClearedIds(new Set(unreconciledTx.map(t => t.id)))}
                      className="text-blue-600 hover:underline cursor-pointer"
                    >
                      Clear All
                    </button>
                    <span>|</span>
                    <button
                      type="button"
                      onClick={() => setReconcileClearedIds(new Set())}
                      className="text-blue-600 hover:underline cursor-pointer"
                    >
                      Clear None
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-border/50 text-xs">
                  {unreconciledTx.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground">All transactions reconciled!</div>
                  ) : (
                    unreconciledTx.map(t => {
                      const isChecked = reconcileClearedIds.has(t.id);
                      const isExpense = t.amount < 0;
                      return (
                        <div key={t.id} className="py-2 flex items-center justify-between gap-3 hover:bg-muted/10 px-1 rounded transition-colors">
                          <div className="flex items-center gap-2.5 flex-1 min-w-0">
                            <Checkbox
                              checked={isChecked}
                              onCheckedChange={(checked) => {
                                setReconcileClearedIds(prev => {
                                  const next = new Set(prev);
                                  if (checked) {
                                    next.add(t.id);
                                  } else {
                                    next.delete(t.id);
                                  }
                                  return next;
                                });
                              }}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold truncate">{t.payee}</div>
                              <div className="text-[10px] text-muted-foreground flex gap-2 mt-0.5">
                                <span>{t.date}</span>
                                <span>•</span>
                                <span>{t.status === 'imported' ? 'Imported' : 'Cleared'}</span>
                              </div>
                            </div>
                          </div>
                          <span className={cn(
                            "font-mono font-semibold text-right",
                            isExpense ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"
                          )}>
                            {isExpense ? '' : '+'}{formatCurrency(t.amount, accMap.get(accountFilter)?.currency || 'CAD')}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <DialogFooter className="flex flex-col sm:flex-row gap-2 mt-auto border-t pt-4">
                <Button variant="outline" onClick={() => setReconcileStep('details')} className="flex-1 sm:flex-initial">
                  Back
                </Button>
                <div className="flex gap-2 sm:ml-auto w-full sm:w-auto">
                  <Button variant="outline" onClick={() => setReconcileOpen(false)} className="flex-1 sm:flex-initial">
                    Cancel
                  </Button>
                  <Button 
                    onClick={finishReconciliation}
                    disabled={Math.abs(diff) >= 0.005}
                    className="flex-1 sm:flex-initial"
                  >
                    Finish Reconciliation
                  </Button>
                </div>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
