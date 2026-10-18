import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useTransactionTypes, useAssetCategories, useAccountPermissions } from '../hooks/useFinanceData';
import { fetchQuotes, searchSymbols } from '../lib/marketData';
import { useFormDraft } from '../hooks/useFormDraft';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useMemo, useEffect, useCallback } from 'react';
import QueryErrorState from '@/components/QueryErrorState';
import { db, type Transaction } from '@/lib/db';
import { formatCurrency } from '@/lib/csvUtils';
import { apiFetch } from '@/lib/api';
import { calculateRunningBalances, getChronologicalOrder, sortTransactionsChronologically } from '@workspace/finance-logic';
import { Link } from 'wouter';
import { useAuth } from '../contexts/AuthContext';
import { Plus, Pencil, Trash2, Search, Filter, ArrowUpDown, ChevronDown, ChevronUp, RefreshCw, Copy, Undo2, Check, Clock, PieChart, Table, LayoutGrid } from "lucide-react";
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { cn, isFutureDate, hasEditAccessForAccount as hasEditAccess } from '@/lib/utils';
import { SearchableSelect } from '@/components/SearchableSelect';
import { MultiSelect } from '@/components/MultiSelect';

const TYPE_COLORS: Record<string, string> = {
  Buy: 'bg-blue-100 text-blue-700', Sell: 'bg-rose-100 text-rose-700',
  Dividend: 'bg-emerald-100 text-emerald-700', Interest: 'bg-emerald-100 text-emerald-700',
  currency_conversion: 'bg-purple-100 text-purple-700',
  'Currency Conversion': 'bg-purple-100 text-purple-700',
  Contribution: 'bg-violet-100 text-violet-700', Withdrawal: 'bg-orange-100 text-orange-700',
  Distribution: 'bg-amber-100 text-amber-700', 'Return of Capital': 'bg-gray-100 text-gray-700',
  'Capital Gain Distribution': 'bg-yellow-100 text-yellow-700', Fee: 'bg-red-100 text-red-700',
  'Reinvested Dividend': 'bg-teal-100 text-teal-700',
  'Transfer In': 'bg-cyan-100 text-cyan-700', 'Transfer Out': 'bg-pink-100 text-pink-700',
  Cash: 'bg-green-100 text-green-700',
  'Stock Lending': 'bg-amber-100 text-amber-700',
};

const PAGE_SIZE = 50;

type TxForm = Omit<Transaction, 'id' | 'createdAt'> & { 
  id?: string;
  transferAccountId?: string;
  transferTransactionId?: string;
};

const blankForm = (): TxForm => ({
  accountId: '', securityId: '', date: new Date().toISOString().split('T')[0],
  type: 'Buy', shares: undefined, price: undefined, amount: 0, commission: undefined,
  currency: 'CAD', targetCurrency: 'USD', targetAmount: 0, notes: '', distributionClassification: undefined, taxYear: undefined,
  approved: true, importBatch: undefined,
  transferAccountId: '', transferTransactionId: '',
});



export default function Transactions() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string[]>([]);
  const [accountFilter, setAccountFilter] = useState<string[]>([]);
  const [ownershipFilter, setOwnershipFilter] = useState<string>('all');
  const [securityFilter, setSecurityFilter] = useState<string[]>([]);
  const [yearFilter, setYearFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'imported' | 'cleared'>('all');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm, clearDraft] = useFormDraft<TxForm>('finney_tx_draft', blankForm());
  const [addAnother, setAddAnother] = useState(false);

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

  const [lastMutation, setLastMutation] = useState<{
    type: 'add' | 'edit' | 'delete';
    tx: any;
    oldTx?: any;
    linkedTx?: any;
    oldLinkedTx?: any;
  } | null>(null);

  // Advanced filters
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  
  // Sorting — default: date desc (newest first)
  const [sortCol, setSortCol] = useState<string>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  
  // Bulk selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState<{
    accountId?: string;
    type?: string;
    date?: string;
    securityId?: string;
    currency?: string;
  }>({});

  const accountsQuery = useAccounts();
  const securitiesQuery = useSecurities();
  const allTxQuery = useTransactions('all');
  const txTypesQuery = useTransactionTypes();
  const assetCategoriesQuery = useAssetCategories();
  const accountPermissionsQuery = useAccountPermissions();

  const { user } = useAuth();
  const accountPermissions = accountPermissionsQuery.data || [];

  const hasEditAccessForAccount = (accountId: string) => {
    return hasEditAccess(accountId, user, accountPermissions);
  };

  const accounts = accountsQuery.data || [];
  const investmentAccounts = accounts.filter(a => !['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'].includes(a.type as string));
  const securities = securitiesQuery.data || [];
  const allTx = allTxQuery.data || [];
  const txTypes = txTypesQuery.data || [];
  const assetCategories = assetCategoriesQuery.data || [];
  const typeMap = new Map(txTypes.map(t => [t.name.toLowerCase(), t]));
  const dynamicTxTypes = txTypes.map(t => t.name).sort();

  const investmentAccountOptions = useMemo(() => {
    return investmentAccounts
      .filter(a => hasEditAccessForAccount(a.id))
      .map(a => ({ value: a.id, label: a.name }));
  }, [investmentAccounts, accountPermissions, user]);

  const bulkInvestmentAccountOptions = useMemo(() => {
    return [
      { value: 'unchanged', label: '— No Change —' },
      ...investmentAccountOptions
    ];
  }, [investmentAccountOptions]);

  const dialogInvestmentAccountOptions = useMemo(() => {
    return investmentAccounts
      .filter(a => hasEditAccessForAccount(a.id))
      .map(a => ({ value: a.id, label: `${a.name} (${a.currency})` }));
  }, [investmentAccounts, accountPermissions, user]);

  const uniqueOwnerships = useMemo(() => {
    const set = new Set<string>();
    for (const a of investmentAccounts || []) {
      if (a.ownership) set.add(a.ownership);
    }
    return Array.from(set).sort();
  }, [investmentAccounts]);

  const isLoading = accountsQuery.isLoading || securitiesQuery.isLoading || allTxQuery.isLoading || txTypesQuery.isLoading || assetCategoriesQuery.isLoading;

  const secMap = useMemo(() => new Map((securities || []).map(s => [s.id, s])), [securities]);
  const acctMap = useMemo(() => new Map((accounts || []).map(a => [a.id, a])), [accounts]);

  // Add custom security dialog state
  const [newSecDialog, setNewSecDialog] = useState<{ open: boolean; symbol: string } | null>(null);
  const [newSecName, setNewSecName] = useState('');
  const [newSecCurrency, setNewSecCurrency] = useState<'CAD' | 'USD'>('USD');
  const [newSecType, setNewSecType] = useState<'Stock' | 'ETF' | 'Mutual Fund' | 'Bond' | 'GIC' | 'Cash' | 'Other'>('ETF');
  const [isFetchingQuote, setIsFetchingQuote] = useState(false);
  const [isSavingNewSec, setIsSavingNewSec] = useState(false);

  useEffect(() => {
    if (newSecDialog?.open && newSecDialog.symbol) {
      const cleanSymbol = newSecDialog.symbol.trim().toUpperCase();
      setNewSecName(cleanSymbol);
      setNewSecCurrency(cleanSymbol.endsWith('.TO') ? 'CAD' : 'USD');
      setNewSecType('ETF');
      setIsFetchingQuote(true);

      fetchQuotes([cleanSymbol])
        .then(quotes => {
          const quote = quotes.find(q => q.symbol.toUpperCase() === cleanSymbol);
          if (quote && quote.currency) {
            const cur = quote.currency.toUpperCase();
            if (cur === 'CAD' || cur === 'USD') {
              setNewSecCurrency(cur as 'CAD' | 'USD');
            }
          }
        })
        .catch(err => {
          console.warn("Failed to auto-fetch Yahoo Quote for security:", err);
        });

      searchSymbols(cleanSymbol)
        .then(results => {
          const res = results.find(r => r.symbol.toUpperCase() === cleanSymbol);
          if (res) {
            if (res.shortname) setNewSecName(res.shortname);
            if (res.type) {
              const typeLower = res.type.toLowerCase();
              if (typeLower.includes('equity')) setNewSecType('Stock');
              else if (typeLower.includes('etf')) setNewSecType('ETF');
              else if (typeLower.includes('mutualfund')) setNewSecType('Mutual Fund');
            }
          }
        })
        .catch(err => {
          console.warn("Failed to search Yahoo symbol info:", err);
        })
        .finally(() => {
          setIsFetchingQuote(false);
        });
    }
  }, [newSecDialog]);

  const txTypeOptions = useMemo(() => {
    return dynamicTxTypes.map(t => ({ value: t, label: t }));
  }, [dynamicTxTypes]);

  const securityOptions = useMemo(() => {
    return securities.map(s => ({ value: s.id, label: `${s.symbol} — ${s.name}` }));
  }, [securities]);


  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const accId = params.get('account');
    if (accId) setAccountFilter([accId]);
    const secId = params.get('security');
    if (secId) setSecurityFilter([secId]);
  }, []);

  const isFilteredBySingleAccount = accountFilter.length === 1;
  const selectedAccount = useMemo(() => isFilteredBySingleAccount ? accounts.find(a => a.id === accountFilter[0]) : null, [accounts, accountFilter, isFilteredBySingleAccount]);

  const isFilteredBySingleSecurity = securityFilter.length === 1;
  const selectedSecurity = useMemo(() => isFilteredBySingleSecurity ? secMap.get(securityFilter[0]) : null, [secMap, securityFilter, isFilteredBySingleSecurity]);

  const { securitySharesMap, latestSharesHeld } = useMemo(() => {
    const map = new Map<string, number>();
    let lastShares = 0;
    if (isFilteredBySingleSecurity && securityFilter[0] && allTx.length) {
      const secId = securityFilter[0];
      const txsForSec = allTx.filter(t => t.securityId === secId && (accountFilter.length === 0 || accountFilter.includes(t.accountId)));
      const chronologicalTxs = sortTransactionsChronologically(txsForSec as any, typeMap as any);
      
      let runningShares = 0;
      for (const t of chronologicalTxs) {
        const typeLower = (t.type || '').toLowerCase();
        const shares = Math.abs(t.shares || 0);
        
        const typeDef = typeMap.get(typeLower);
        let sharesImpact = typeDef?.sharesImpact;
        if (!sharesImpact) {
          if (['buy', 'reinvested dividend', 'transfer in'].includes(typeLower)) {
            sharesImpact = 'increase';
          } else if (['sell', 'transfer out'].includes(typeLower)) {
            sharesImpact = 'decrease';
          } else {
            sharesImpact = 'none';
          }
        }

        if (sharesImpact === 'increase') {
          runningShares += shares;
        } else if (sharesImpact === 'decrease') {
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
  }, [allTx, securityFilter, accountFilter, isFilteredBySingleSecurity, typeMap]);

  const txBalances = useMemo(() => {
    const map = new Map<string, Record<string, number>>();
    if (isFilteredBySingleAccount && selectedAccount && allTx.length) {
      const txsForAccount = allTx.filter(t => t.accountId === accountFilter[0]);
      const chronologicalTxs = sortTransactionsChronologically(txsForAccount as any, typeMap as any);
      
      let currentBalances: Record<string, number> = {};
      for (const t of chronologicalTxs) {
        currentBalances = calculateRunningBalances([t as any], typeMap as any, currentBalances);
        map.set(t.id, { ...currentBalances });
      }
    }
    return map;
  }, [allTx, accountFilter, isFilteredBySingleAccount, selectedAccount, typeMap]);

  const filtered = useMemo(() => {
    return (allTx || []).filter(t => {
      if (accountFilter.length > 0 && !accountFilter.includes(t.accountId)) return false;
      if (ownershipFilter !== 'all') {
        const acct = acctMap.get(t.accountId);
        if (!acct || acct.ownership !== ownershipFilter) return false;
      }
      if (statusFilter !== 'all') {
        const tStatus = t.status || 'cleared';
        if (tStatus !== statusFilter) return false;
      }
      if (securityFilter.length > 0) {
        if (!t.securityId || !securityFilter.includes(t.securityId)) return false;
      }
      if (typeFilter.length > 0) {
        const dbType = (t.type || '').toLowerCase();
        const matches = typeFilter.some(tf => {
          const filter = tf.toLowerCase();
          return dbType === filter || dbType.replace('_', ' ') === filter;
        });
        if (!matches) return false;
      }
      if (yearFilter !== 'all' && !t.date.startsWith(yearFilter)) return false;
      if (minAmount && Math.abs(t.amount) < Number(minAmount)) return false;
      if (maxAmount && Math.abs(t.amount) > Number(maxAmount)) return false;
      if (startDate && t.date < startDate) return false;
      if (endDate && t.date > endDate) return false;
      if (search) {
        const sec = t.securityId ? secMap.get(t.securityId) : null;
        const q = search.toLowerCase();
        const symMatch = sec?.symbol ? sec.symbol.toLowerCase().includes(q) : false;
        const nameMatch = sec?.name ? sec.name.toLowerCase().includes(q) : false;
        const descMatch = (t as any).description ? (t as any).description.toLowerCase().includes(q) : false;
        if (!symMatch && !nameMatch && !descMatch) return false;
      }
      return true;
    }).sort((a, b) => {
      let valA: any = a.date;
      let valB: any = b.date;
      if (sortCol === 'account') { valA = acctMap.get(a.accountId)?.name || ''; valB = acctMap.get(b.accountId)?.name || ''; }
      else if (sortCol === 'security') {
        const sA = a.securityId ? secMap.get(a.securityId) : null;
        const sB = b.securityId ? secMap.get(b.securityId) : null;
        valA = (sA as any)?.symbol || sA?.symbol || '';
        valB = (sB as any)?.symbol || sB?.symbol || '';
      }
      else if (sortCol === 'name') {
        const sA = a.securityId ? secMap.get(a.securityId) : null;
        const sB = b.securityId ? secMap.get(b.securityId) : null;
        valA = sA?.name || '';
        valB = sB?.name || '';
      }
      else if (sortCol === 'type') { valA = a.type; valB = b.type; }
      else if (sortCol === 'shares') { valA = a.shares || 0; valB = b.shares || 0; }
      else if (sortCol === 'price') { valA = (a as any).pricePerShare ?? a.price ?? 0; valB = (b as any).pricePerShare ?? b.price ?? 0; }
      else if (sortCol === 'amount') { valA = a.amount; valB = b.amount; }
      
      if (valA < valB) return sortDir === 'asc' ? -1 : 1;
      if (valA > valB) return sortDir === 'asc' ? 1 : -1;
      
      if (sortCol === 'date') {
        const cmpType = getChronologicalOrder(a as any, typeMap as any) - getChronologicalOrder(b as any, typeMap as any);
        const tieBreaker = cmpType !== 0 ? cmpType : a.id.localeCompare(b.id);
        return sortDir === 'asc' ? tieBreaker : -tieBreaker;
      }
      return 0;
    });
  }, [allTx, accountFilter, ownershipFilter, securityFilter, typeFilter, yearFilter, minAmount, maxAmount, startDate, endDate, search, sortCol, sortDir, secMap, acctMap, typeMap]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paged = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const subtotalData = useMemo(() => {
    const eligibleTypes = new Set(['cash', 'deposit', 'desposit', 'transfer in', 'transfer out', 'dividend', 'reinvested dividend', 'tax', 'fee', 'contribution', 'distribution', 'stock lending', 'withdrawal']);
    const hasEligible = typeFilter.some(tf => eligibleTypes.has(tf.toLowerCase()));
    if (!hasEligible) return null;

    const totals: Record<string, { gross: number; net: number }> = {};
    filtered.forEach(t => {
      const ccy = t.currency || 'CAD';
      if (!totals[ccy]) {
        totals[ccy] = { gross: 0, net: 0 };
      }
      
      const c = Math.abs(t.commission || 0);
      const typeLower = t.type.toLowerCase();
      const hasSharesAndPrice = t.shares && ((t as any).pricePerShare != null || t.price != null);
      const amt = (hasSharesAndPrice && (typeLower === 'buy' || typeLower === 'sell'))
        ? Math.abs(t.shares! * ((t as any).pricePerShare != null ? (t as any).pricePerShare : t.price!)!)
        : Math.abs(t.amount || 0);
      
      let net = amt;
      const tDef = typeMap.get(typeLower);
      if (tDef) {
        if (tDef.cashImpact === 'decrease') net = amt + c;
        else if (tDef.cashImpact === 'increase') net = (amt - c);
        else net = c;
      }
      if (tDef?.cashImpact === 'decrease' || tDef?.cashImpact === 'none') {
        net = -net;
      }

      totals[ccy].gross += amt;
      totals[ccy].net += net;
    });

    return totals;
  }, [filtered, typeFilter, typeMap]);

  function toggleSort(col: string) {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortCol(col); setSortDir('asc'); }
  }

  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);

  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setLastSelectedId(id);
  }

  const handleCheckboxClick = useCallback((e: React.MouseEvent, currentId: string) => {
    if (e.shiftKey && lastSelectedId) {
      const visibleTx = paged;
      const lastIdx = visibleTx.findIndex(t => t.id === lastSelectedId);
      const currentIdx = visibleTx.findIndex(t => t.id === currentId);

      if (lastIdx !== -1 && currentIdx !== -1) {
        const start = Math.min(lastIdx, currentIdx);
        const end = Math.max(lastIdx, currentIdx);
        const targetState = !selectedIds.has(currentId);

        setSelectedIds(prev => {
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
  }, [paged, selectedIds, lastSelectedId, accountPermissions, user]);

  function toggleSelectAll() {
    const editablePaged = paged.filter(t => hasEditAccessForAccount(t.accountId));
    if (selectedIds.size === editablePaged.length && editablePaged.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(editablePaged.map(t => t.id)));
    }
  }

  async function executeBulkDelete() {
    setBulkDeleteConfirmOpen(false);
    const ids = Array.from(selectedIds);
    try {
      await apiFetch('/finance/transactions/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      await queryClient.invalidateQueries({ queryKey: ['transactions'] });
      await queryClient.invalidateQueries({ queryKey: ['holdings'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      setSelectedIds(new Set());
      toast({ title: 'Transactions deleted' });
    } catch (err: any) {
      toast({ title: 'Failed to delete transactions', description: err.message, variant: 'destructive' });
    }
  }

  async function bulkSave() {
    const updates: Partial<Transaction> = {};
    if (bulkForm.accountId && bulkForm.accountId !== 'unchanged') updates.accountId = bulkForm.accountId;
    if (bulkForm.type && bulkForm.type !== 'unchanged') updates.type = bulkForm.type as any;
    if (bulkForm.date) updates.date = bulkForm.date;
    if (bulkForm.currency && bulkForm.currency !== 'unchanged') updates.currency = bulkForm.currency as any;
    
    if (bulkForm.securityId && bulkForm.securityId !== 'unchanged') {
      updates.securityId = bulkForm.securityId === 'none' ? undefined : bulkForm.securityId;
    }

    if (Object.keys(updates).length === 0) {
      setBulkEditOpen(false);
      return;
    }

    const ids = Array.from(selectedIds);
    try {
      await apiFetch('/finance/transactions/bulk-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, updates }),
      });
      await queryClient.invalidateQueries({ queryKey: ['transactions'] });
      await queryClient.invalidateQueries({ queryKey: ['holdings'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });

      setBulkEditOpen(false);
      setSelectedIds(new Set());
      setBulkForm({});
      toast({ title: 'Transactions updated' });
    } catch (err: any) {
      toast({ title: 'Failed to update transactions', description: err.message, variant: 'destructive' });
    }
  }

  const years = Array.from(new Set((allTx || []).map(t => t.date.substring(0, 4)))).sort().reverse();

  function openNew() {
    const defaultAccountId = accountFilter.length === 1 ? accountFilter[0] : (investmentAccounts || [])[0]?.id || '';
    const recentTx = allTx.find(x => x.accountId === defaultAccountId);
    const defaultCurrency = recentTx ? recentTx.currency : 'CAD';

    setForm({ 
      ...blankForm(), 
      accountId: defaultAccountId,
      currency: defaultCurrency as any
    });
    setDialogOpen(true);
  }

  function openEdit(t: Transaction) {
    setForm({ 
      ...t, 
      notes: (t as any).description ?? t.notes,
      price: (t as any).pricePerShare ?? t.price
    });
    setDialogOpen(true);
  }

  function duplicateTx(t: Transaction) {
    setForm({
      ...t,
      id: undefined,
      notes: (t as any).description ?? t.notes,
      price: (t as any).pricePerShare ?? t.price,
      transferTransactionId: undefined // Clear link to make it independent duplicate unless user links it
    });
    setDialogOpen(true);
    toast({ title: 'Pre-filled for duplication' });
  }

  const handleApproveInvestmentTxs = async (ids: string[]) => {
    try {
      await Promise.all(ids.map(id => db.transactions.update(id, { status: 'cleared' })));
      toast({ title: `Successfully approved ${ids.length} transaction(s)` });
      await queryClient.invalidateQueries({ queryKey: ['transactions'] });
      setSelectedIds(prev => {
        const next = new Set(prev);
        ids.forEach(id => next.delete(id));
        return next;
      });
    } catch (err: any) {
      console.error("Approve failed:", err);
      toast({ title: 'Failed to approve transactions', description: err.message, variant: 'destructive' });
    }
  };

  async function handleUndo() {
    if (!lastMutation) return;
    const { type, tx, oldTx, linkedTx, oldLinkedTx } = lastMutation;
    try {
      if (type === 'add') {
        await db.transactions.delete(tx.id);
        if (linkedTx) {
          await db.transactions.delete(linkedTx.id);
        }
        toast({ title: 'Undo successful: Transaction(s) removed' });
      } else if (type === 'edit' && oldTx) {
        await db.transactions.update(oldTx.id, oldTx);
        if (oldLinkedTx) {
          await db.transactions.update(oldLinkedTx.id, oldLinkedTx);
        } else if (linkedTx) {
          // If a linked tx was created during edit but didn't exist before
          await db.transactions.delete(linkedTx.id);
        }
        toast({ title: 'Undo successful: Reverted transaction changes' });
      } else if (type === 'delete') {
        await db.transactions.add(tx);
        if (linkedTx) {
          await db.transactions.add(linkedTx);
        }
        toast({ title: 'Undo successful: Restored deleted transaction(s)' });
      }

      // Recalculate holdings for affected accounts
      const affectedAccs = new Set<string>();
      if (tx.accountId) affectedAccs.add(tx.accountId);
      if (oldTx?.accountId) affectedAccs.add(oldTx.accountId);
      if (linkedTx?.accountId) affectedAccs.add(linkedTx.accountId);
      if (oldLinkedTx?.accountId) affectedAccs.add(oldLinkedTx.accountId);

      for (const a of Array.from(affectedAccs)) {
        await apiFetch(`/finance/accounts/${a}/recalculate-holdings`, { method: 'POST' });
      }

      await queryClient.invalidateQueries({ queryKey: ['transactions'] });
      await queryClient.invalidateQueries({ queryKey: ['holdings'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      setLastMutation(null);
    } catch (err: any) {
      toast({ title: 'Undo failed', description: err.message, variant: 'destructive' });
    }
  }

  function handleAmountChange(val: string) {
    const amount = parseFloat(val) || 0;
    setForm(f => {
      const next = { ...f, amount };
      if (next.shares && !next.price) next.price = amount / next.shares;
      else if (next.price && !next.shares) next.shares = amount / next.price;
      else if (next.shares && next.price) next.price = amount / next.shares;
      return next;
    });
  }

  function handleSharesChange(val: string) {
    const shares = val ? parseFloat(val) : undefined;
    setForm(f => {
      const next = { ...f, shares };
      if (shares && next.price) next.amount = shares * next.price;
      else if (shares && next.amount && !next.price) next.price = next.amount / shares;
      return next;
    });
  }

  function handlePriceChange(val: string) {
    const price = val ? parseFloat(val) : undefined;
    setForm(f => {
      const next = { ...f, price };
      if (price && next.shares) next.amount = next.shares * price;
      else if (price && next.amount && !next.shares) next.shares = next.amount / price;
      return next;
    });
  }

  async function saveNewSecurity() {
    if (!newSecDialog?.symbol || !newSecName.trim() || isSavingNewSec) return;
    setIsSavingNewSec(true);
    const cleanSymbol = newSecDialog.symbol.trim().toUpperCase();
    const cleanName = newSecName.trim();

    try {
      const conflict = securities.find((s: any) => s.symbol.toUpperCase() === cleanSymbol);
      if (conflict) {
        setForm(f => ({ ...f, securityId: conflict.id, currency: conflict.currency }));
        setNewSecDialog(null);
        toast({ title: "Security already exists", description: `Selected existing entry for ${cleanSymbol}.` });
        return;
      }

      const otherCatId = assetCategories.find((c: any) => c.name.toLowerCase() === 'other')?.id || 'other';
      const newSecId = crypto.randomUUID();
      const newSec = {
        id: newSecId,
        symbol: cleanSymbol,
        name: cleanName,
        type: newSecType,
        currency: newSecCurrency,
        assetClass: 'Other',
        assetAllocations: JSON.stringify([{ categoryId: otherCatId, weight: 1.0 }])
      };

      await db.securities.add(newSec);

      apiFetch(`/finance/securities/${newSecId}/refresh-yahoo-data`, { method: 'POST' })
        .catch(err => console.warn("Auto Yahoo allocation load failed:", err));

      await queryClient.invalidateQueries({ queryKey: ['securities'] });
      await queryClient.invalidateQueries({ queryKey: ['prices'] });

      setForm(f => ({ ...f, securityId: newSecId, currency: newSecCurrency }));
      setNewSecDialog(null);

      toast({
        title: "Security created",
        description: `Successfully created ${cleanSymbol} — ${cleanName}`,
      });
    } catch (err: any) {
      toast({
        title: "Failed to create security",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setIsSavingNewSec(false);
    }
  }

  async function saveTx() {
    if (!form.accountId || !form.date || form.amount === undefined || isSaving) return;
    setIsSaving(true);
    try {
      const data: any = {
        accountId: form.accountId, securityId: form.securityId || null,
        date: form.date, type: form.type, shares: form.shares ? Number(form.shares) : null,
        pricePerShare: form.price ? Number(form.price) : null, amount: Number(form.amount),
        commission: form.commission ? Number(form.commission) : null,
        currency: form.currency,
        targetCurrency: (form.type === 'currency_conversion' || form.type === 'Currency Conversion') ? form.targetCurrency : null,
        targetAmount: (form.type === 'currency_conversion' || form.type === 'Currency Conversion') ? Number(form.targetAmount) : null,
        distributionClassification: form.distributionClassification || null,
        taxYear: form.taxYear ? Number(form.taxYear) : null,
        approved: form.approved, importBatch: form.importBatch || null,
      };

      const isTransfer = form.type === 'Transfer In' || form.type === 'Transfer Out';
      let originalTx = form.id ? allTx.find(x => x.id === form.id) : undefined;
      let originalLinkedTx: any = null;
      let matchedLinkedTx: any = null;

      if (isTransfer && form.transferAccountId) {
        const linkId = form.transferTransactionId || crypto.randomUUID();
        const firstId = form.id || crypto.randomUUID();
        
        let secondId: string = crypto.randomUUID();
        if (form.id && originalTx?.transferTransactionId) {
          const existingSecond = allTx.find(x => x.transferTransactionId === originalTx.transferTransactionId && x.id !== form.id);
          if (existingSecond) {
            secondId = existingSecond.id;
            originalLinkedTx = existingSecond;
          }
        }

        const firstTx = {
          id: firstId,
          ...data,
          transferAccountId: form.transferAccountId,
          transferTransactionId: linkId,
          createdAt: originalTx?.createdAt || new Date().toISOString()
        };

        const secondTx = {
          id: secondId,
          accountId: form.transferAccountId,
          securityId: form.securityId || null,
          date: form.date,
          type: form.type === 'Transfer In' ? 'Transfer Out' : 'Transfer In',
          shares: form.shares ? Number(form.shares) : null,
          pricePerShare: form.price ? Number(form.price) : null,
          amount: -Number(form.amount),
          commission: form.commission ? Number(form.commission) : null,
          currency: form.currency,
          targetCurrency: null,
          targetAmount: null,
          distributionClassification: form.distributionClassification || null,
          taxYear: form.taxYear ? Number(form.taxYear) : null,
          approved: form.approved,
          importBatch: form.importBatch || null,
          transferAccountId: form.accountId,
          transferTransactionId: linkId,
          createdAt: originalLinkedTx?.createdAt || new Date().toISOString()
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
            type: 'edit',
            tx: firstTx,
            oldTx: originalTx,
            linkedTx: secondTx,
            oldLinkedTx: originalLinkedTx
          });
          toast({ title: 'Transfer updated' });
        } else {
          await db.transactions.add(firstTx);
          await db.transactions.add(secondTx);
          setLastMutation({
            type: 'add',
            tx: firstTx,
            linkedTx: secondTx
          });
          toast({ title: 'Transfer added' });
        }

        await apiFetch(`/finance/accounts/${form.accountId}/recalculate-holdings`, { method: 'POST' });
        await apiFetch(`/finance/accounts/${form.transferAccountId}/recalculate-holdings`, { method: 'POST' });
      } else {
        // Normal transaction
        const finalData = {
          ...data,
          transferAccountId: null,
          transferTransactionId: null
        };

        if (form.id) {
          await db.transactions.update(form.id, finalData);
          setLastMutation({
            type: 'edit',
            tx: { id: form.id, ...finalData },
            oldTx: originalTx
          });
          toast({ title: 'Transaction updated' });
        } else {
          const newId = crypto.randomUUID();
          const newTx = { id: newId, ...finalData, createdAt: new Date().toISOString() };
          await db.transactions.add(newTx);
          setLastMutation({
            type: 'add',
            tx: newTx
          });
          toast({ title: 'Transaction added' });
        }

        await apiFetch(`/finance/accounts/${form.accountId}/recalculate-holdings`, { method: 'POST' });
      }

      await queryClient.invalidateQueries({ queryKey: ['transactions'] });
      await queryClient.invalidateQueries({ queryKey: ['holdings'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      
      if (addAnother) {
        setForm(f => ({
          ...blankForm(),
          accountId: f.accountId,
          date: f.date,
          currency: f.currency,
          type: f.type,
          targetCurrency: f.targetCurrency
        }));
        toast({ title: 'Saved. Ready for next transaction.' });
      } else {
        clearDraft();
        setDialogOpen(false);
      }
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteTx(id: string) {
    const t = allTx.find(x => x.id === id);
    if (!t) return;
    
    await db.transactions.delete(id);
    let deletedMatched = false;
    let matched: any = null;

    if (t.transferTransactionId) {
      matched = allTx.find(x => x.transferTransactionId === t.transferTransactionId && x.id !== id);
      if (matched) {
        await db.transactions.delete(matched.id);
        deletedMatched = true;
        if (matched.accountId) {
          await apiFetch(`/finance/accounts/${matched.accountId}/recalculate-holdings`, { method: 'POST' });
        }
      }
    }

    if (t.accountId) {
      await apiFetch(`/finance/accounts/${t.accountId}/recalculate-holdings`, { method: 'POST' });
    }

    setLastMutation({
      type: 'delete',
      tx: t,
      linkedTx: matched || undefined
    });

    await queryClient.invalidateQueries({ queryKey: ['transactions'] });
    await queryClient.invalidateQueries({ queryKey: ['holdings'] });
    await queryClient.invalidateQueries({ queryKey: ['accounts'] });
    
    toast({ title: deletedMatched ? 'Transfer transactions deleted' : 'Transaction deleted' });
  }

  if (isLoading) {
    return <div className="p-8 flex justify-center"><RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  const isError = accountsQuery.isError ||
                  securitiesQuery.isError ||
                  allTxQuery.isError ||
                  txTypesQuery.isError ||
                  assetCategoriesQuery.isError ||
                  accountPermissionsQuery.isError;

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

  const isAnyFilterActive = accountFilter.length > 0 || ownershipFilter !== 'all' || securityFilter.length > 0 || typeFilter.length > 0 || yearFilter !== 'all' || minAmount || maxAmount || startDate || endDate || search || statusFilter !== 'all';

  return (
    <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold">Transactions</h1>
            <p className="text-muted-foreground text-sm">{filtered.length} transactions</p>
          </div>
          {isFilteredBySingleAccount && selectedAccount && (
            <div className={cn("flex items-center gap-3 bg-muted/50 px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg border text-xs sm:text-sm animate-in fade-in duration-200", !showMobileStats && "hidden md:flex")}>
              <span className="font-semibold text-foreground">{selectedAccount.name}</span>
              <span className="text-muted-foreground/40">|</span>
              <span className="text-muted-foreground">Cash:</span>
              <div className="flex gap-3">
                {Object.entries(selectedAccount.balances || {}).map(([ccy, val]) => (
                  <span key={ccy} className="font-mono font-medium">{formatCurrency(val, ccy as "CAD" | "USD")}</span>
                ))}
                {Object.keys(selectedAccount.balances || {}).length === 0 && (
                  <span className="font-mono font-medium">{formatCurrency(0, selectedAccount.currency)}</span>
                )}
              </div>
            </div>
          )}
          {isFilteredBySingleSecurity && selectedSecurity && (
            <div className={cn("flex items-center gap-3 bg-muted/50 px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg border text-xs sm:text-sm animate-in fade-in duration-200", !showMobileStats && "hidden md:flex")}>
              <span className="font-semibold text-foreground">{selectedSecurity.symbol}</span>
              <span className="text-muted-foreground/40">|</span>
              <span className="text-muted-foreground">Shares Held:</span>
              <span className="font-mono font-medium">
                {latestSharesHeld.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 4 })}
              </span>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {lastMutation && (
            <Button size="sm" variant="outline" onClick={handleUndo} className="border-amber-500 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/20 flex items-center gap-1.5">
              <Undo2 className="h-3.5 w-3.5" />
              Undo Last ({lastMutation.type})
            </Button>
          )}
          {(!isFilteredBySingleAccount || (selectedAccount && hasEditAccessForAccount(selectedAccount.id))) && (
            <Button size="sm" variant="outline" asChild>
              <Link href={`/import?type=investment${selectedAccount ? `&account=${encodeURIComponent(selectedAccount.id)}` : ''}`}>Import Transactions</Link>
            </Button>
          )}
          {(!isFilteredBySingleAccount || (selectedAccount && hasEditAccessForAccount(selectedAccount.id))) && (
            <Button size="sm" onClick={openNew} data-testid="button-add-transaction">
              <Plus className="h-4 w-4 mr-1" /> Add Transaction
            </Button>
          )}
        </div>
      </div>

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
            title="Toggle summary details"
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
            title="Toggle filters"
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

      {/* Filters */}
      <div className={cn("flex flex-wrap gap-2.5 items-center animate-in fade-in duration-200", !showMobileFilters && "hidden md:flex")}>
        <div className="relative">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8 w-48 h-8 text-sm" placeholder="Search symbol, name..." data-testid="input-search-transactions" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} />
        </div>
        
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 border-dashed">
              <Filter className="h-3.5 w-3.5 mr-2" />
              Advanced
              {(minAmount || maxAmount || startDate || endDate) && (
                <Badge variant="secondary" className="ml-2 px-1 text-[10px] h-4 leading-none">Active</Badge>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-80 p-4" align="start">
            <div className="space-y-4">
              <h4 className="font-medium text-sm">Advanced Filters</h4>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Min Amount</Label>
                  <Input type="number" className="h-8 text-xs" value={minAmount} onChange={e => setMinAmount(e.target.value)} placeholder="0.00" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Max Amount</Label>
                  <Input type="number" className="h-8 text-xs" value={maxAmount} onChange={e => setMaxAmount(e.target.value)} placeholder="0.00" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Start Date</Label>
                  <Input type="date" className="h-8 text-xs" value={startDate} onChange={e => setStartDate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">End Date</Label>
                  <Input type="date" className="h-8 text-xs" value={endDate} onChange={e => setEndDate(e.target.value)} />
                </div>
              </div>
              <Button size="sm" variant="outline" className="w-full" onClick={() => { setMinAmount(''); setMaxAmount(''); setStartDate(''); setEndDate(''); }}>
                Clear Advanced
              </Button>
            </div>
          </PopoverContent>
        </Popover>

        <div className="w-44">
          <MultiSelect
            options={(investmentAccounts || []).map(a => ({ value: a.id, label: a.name }))}
            value={accountFilter}
            onValueChange={v => { setAccountFilter(v); setPage(0); }}
            placeholder="All Accounts"
          />
        </div>

        {uniqueOwnerships.length > 0 && (
          <div className="w-36">
            <Select value={ownershipFilter} onValueChange={v => { setOwnershipFilter(v); setPage(0); }}>
              <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="All Ownership" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Ownership</SelectItem>
                {uniqueOwnerships.map(o => (
                  <SelectItem key={o} value={o}>{o}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="w-48">
          <MultiSelect
            options={securityOptions}
            value={securityFilter}
            onValueChange={v => { setSecurityFilter(v); setPage(0); }}
            placeholder="All Securities"
          />
        </div>

        <div className="w-40">
          <MultiSelect
            options={txTypeOptions}
            value={typeFilter}
            onValueChange={v => { setTypeFilter(v); setPage(0); }}
            placeholder="All Types"
          />
        </div>

        <Select value={yearFilter} onValueChange={v => { setYearFilter(v); setPage(0); }}>
          <SelectTrigger className="w-28 h-8 text-sm" data-testid="select-year-tx-filter"><SelectValue placeholder="All Years" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Years</SelectItem>
            {years.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
          </SelectContent>
        </Select>

        <Select value={statusFilter} onValueChange={v => { setStatusFilter(v as any); setPage(0); }}>
          <SelectTrigger className="w-40 h-8 text-sm"><SelectValue placeholder="All Statuses" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="imported">Imported (Pending Approval)</SelectItem>
            <SelectItem value="cleared">Approved / Cleared</SelectItem>
          </SelectContent>
        </Select>

        {isAnyFilterActive && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setAccountFilter([]);
              setOwnershipFilter('all');
              setSecurityFilter([]);
              setTypeFilter([]);
              setYearFilter('all');
              setStatusFilter('all');
              setMinAmount('');
              setMaxAmount('');
              setStartDate('');
              setEndDate('');
              setSearch('');
              setPage(0);
            }}
            className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            Clear Filters
          </Button>
        )}
      </div>

      <div className="flex flex-col md:flex-row gap-4 items-start md:items-center justify-between mt-4">
        <div className="flex items-center gap-2">
          {selectedIds.size > 0 ? (
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setBulkEditOpen(true)}>Bulk Edit {selectedIds.size} Selected</Button>
              <Button size="sm" variant="destructive" onClick={() => setBulkDeleteConfirmOpen(true)}>Delete {selectedIds.size} Selected</Button>
              {allTx.filter(t => selectedIds.has(t.id) && t.status === 'imported').length > 0 && (
                <Button 
                  size="sm" 
                  variant="outline" 
                  className="border-emerald-500/20 hover:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                  onClick={() => handleApproveInvestmentTxs(allTx.filter(t => selectedIds.has(t.id) && t.status === 'imported').map(t => t.id))}
                >
                  Approve Selected ({allTx.filter(t => selectedIds.has(t.id) && t.status === 'imported').length})
                </Button>
              )}
              <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setSelectedIds(new Set())}>Clear Selection</Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-muted-foreground">{filtered.length} transactions</span>
              {subtotalData && Object.keys(subtotalData).map(ccy => {
                const { gross, net } = subtotalData[ccy];
                return (
                  <div key={ccy} className="flex items-center gap-2 px-2.5 py-1 bg-muted/60 dark:bg-muted/30 border border-border rounded-md text-xs font-mono">
                    <span className="font-semibold text-muted-foreground uppercase">{ccy} Sub-total:</span>
                    <span className="font-semibold text-foreground" title="Sum of Gross Amount">
                      Gross: {formatCurrency(gross, ccy as any)}
                    </span>
                    <span className="text-muted-foreground">|</span>
                    <span className={cn("font-bold", net >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")} title="Sum of Net Amount (Cash Impact)">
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
            <Button size="sm" variant="outline" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}>Previous</Button>
            <span className="text-sm">Page {page + 1} of {totalPages}</span>
            <Button size="sm" variant="outline" onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page === totalPages - 1}>Next</Button>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="rounded-lg border border-border overflow-hidden bg-card">
        <div className="max-h-[350px] md:max-h-[calc(100vh-250px)] overflow-auto custom-scrollbar">
          <table className={cn("w-full text-sm relative transactions-table", mobileViewMode === 'cards' && "responsive-table")}>
            <thead className="sticky top-0 z-20 shadow-sm bg-muted/95 backdrop-blur-xs">
              <tr className="border-b border-border group">
                <th className="text-center px-3 py-2.5 w-16">Actions</th>
                <th className={cn("px-3 py-2.5 w-10", mobileViewMode === 'cards' && "hidden md:table-cell")}>
                  <Checkbox 
                    checked={
                      (() => {
                        const editablePaged = paged.filter(t => hasEditAccessForAccount(t.accountId));
                        return selectedIds.size === editablePaged.length && editablePaged.length > 0;
                      })()
                    } 
                    onCheckedChange={toggleSelectAll} 
                  />
                </th>
                <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none" onClick={() => toggleSort('date')}>
                  <div className="flex items-center gap-1">Date {sortCol === 'date' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />}</div>
                </th>
                <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none" onClick={() => toggleSort('account')}>
                  <div className="flex items-center gap-1">Account {sortCol === 'account' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />}</div>
                </th>
                <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none" onClick={() => toggleSort('security')}>
                  <div className="flex items-center gap-1">Symbol {sortCol === 'security' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />}</div>
                </th>
                <th className={cn("text-left px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none", mobileViewMode === 'cards' && "hidden md:table-cell")} onClick={() => toggleSort('name')}>
                  <div className="flex items-center gap-1">Name {sortCol === 'name' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />}</div>
                </th>
                <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none" onClick={() => toggleSort('type')}>
                  <div className="flex items-center gap-1">Type {sortCol === 'type' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />}</div>
                </th>
                <th className={cn("text-right px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none", mobileViewMode === 'cards' && "hidden md:table-cell")} onClick={() => toggleSort('shares')}>
                  <div className="flex items-center justify-end gap-1">Shares {sortCol === 'shares' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />}</div>
                </th>
                <th className={cn("text-right px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none", mobileViewMode === 'cards' && "hidden md:table-cell")} onClick={() => toggleSort('price')}>
                  <div className="flex items-center justify-end gap-1">Price {sortCol === 'price' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />}</div>
                </th>
                <th className={cn("text-right px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none", mobileViewMode === 'cards' && "hidden md:table-cell")} onClick={() => toggleSort('amount')}>
                  <div className="flex items-center justify-end gap-1">Gross Amount {sortCol === 'amount' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />}</div>
                </th>
                <th className={cn("text-right px-3 py-2.5 text-xs font-medium text-muted-foreground", mobileViewMode === 'cards' && "hidden md:table-cell")}>Commission</th>
                <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Net Amount</th>
                {isFilteredBySingleAccount && !selectedAccount?.isMultiCurrency && <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Balance</th>}
                {isFilteredBySingleAccount && selectedAccount?.isMultiCurrency && (
                  <>
                    <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Balance ({selectedAccount.currency})</th>
                    <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Balance ({selectedAccount.secondaryCurrency})</th>
                  </>
                )}
                {isFilteredBySingleSecurity && (
                  <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Shares Held</th>
                )}
                <th className={cn("text-left px-3 py-2.5 text-xs font-medium text-muted-foreground", mobileViewMode === 'cards' && "hidden md:table-cell")}>Classification</th>
                <th className="text-center px-3 py-2.5 w-16 text-xs font-medium text-muted-foreground">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {paged.length === 0 && (
                <tr><td colSpan={14 + (isFilteredBySingleAccount ? (selectedAccount?.isMultiCurrency ? 2 : 1) : 0) + (isFilteredBySingleSecurity ? 1 : 0)} className="text-center py-12 text-muted-foreground">No transactions found</td></tr>
              )}
              {paged.map(t => {
                const sec = t.securityId ? secMap.get(t.securityId) : null;
                const acct = acctMap.get(t.accountId);

                const netVal = (() => {
                  const c = Math.abs(t.commission || 0);
                  const typeLower = t.type.toLowerCase();
                  const hasSharesAndPrice = t.shares && ((t as any).pricePerShare != null || t.price != null);
                  const amt = (hasSharesAndPrice && (typeLower === 'buy' || typeLower === 'sell'))
                    ? Math.abs(t.shares! * ((t as any).pricePerShare != null ? (t as any).pricePerShare : t.price!)!)
                    : Math.abs(t.amount || 0);
                  let net = amt;
                  const tDef = typeMap.get(typeLower);
                  if (tDef) {
                    if (tDef.cashImpact === 'decrease') net = amt + c;
                    else if (tDef.cashImpact === 'increase') net = (amt - c);
                    else net = c;
                  }
                  if (tDef?.cashImpact === 'decrease' || tDef?.cashImpact === 'none') {
                    return -net;
                  }
                  return net;
                })();

                const isFuture = isFutureDate(t.date);

                return (
                  <tr key={t.id} data-testid={`row-tx-${t.id}`} className={cn(
                    "border-b border-border last:border-0 hover:bg-muted/30 transition-colors",
                    t.status === 'imported' && "bg-cyan-50/50 hover:bg-cyan-100/50 dark:bg-cyan-950/10 dark:hover:bg-cyan-900/20",
                    isFuture && "bg-amber-500/5 hover:bg-amber-500/10 dark:bg-amber-500/10 dark:hover:bg-amber-500/15"
                  )}>
                    <td className={cn("px-2 py-2 text-center tx-col-actions", isFuture && "border-l-2 border-l-amber-500")}>
                      {hasEditAccessForAccount(t.accountId) ? (
                        <div className="flex items-center justify-center gap-0.5">
                          {t.status === 'imported' && (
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
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(t)} data-testid={`button-edit-tx-${t.id}`} title="Edit Transaction">
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-blue-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/20" onClick={() => duplicateTx(t)} title="Duplicate Transaction">
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">View Only</span>
                      )}
                    </td>
                    <td className={cn("px-3 py-2 tx-col-checkbox", mobileViewMode === 'cards' && "hidden md:table-cell")}>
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
                    <td className="px-3 py-2 text-xs font-mono tx-col-date">
                      <div className="flex items-center gap-1.5">
                        {isFuture && (
                          <Badge variant="outline" className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 px-1 py-0 text-[9px] font-semibold flex items-center gap-0.5">
                            <Clock className="h-2.5 w-2.5" />
                            Future
                          </Badge>
                        )}
                        <span className={cn(isFuture && "text-amber-600 dark:text-amber-400 font-semibold")}>{t.date.split('T')[0]}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-xs tx-col-account">{acct?.name || '—'}</td>
                    <td className="px-3 py-2 text-xs tx-col-symbol">
                      {sec ? <span className="font-mono font-semibold bg-muted px-1.5 py-0.5 rounded">{(sec as any).symbol || sec.symbol}</span> : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className={cn("px-3 py-2 text-xs truncate max-w-[150px] tx-col-name", mobileViewMode === 'cards' && "hidden md:table-cell")} title={sec?.name || ''}>
                      {sec ? sec.name : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-3 py-2 tx-col-type">
                      <Badge className={cn('text-xs border-0 px-1.5 py-0', TYPE_COLORS[t.type] || 'bg-gray-100 text-gray-700')}>{(t.type === 'currency_conversion' || (t.type as string) === 'Currency Conversion') ? 'Currency Conversion' : t.type}</Badge>
                    </td>
                    <td className={cn("px-3 py-2 text-right text-xs font-mono tx-col-shares", mobileViewMode === 'cards' && "hidden md:table-cell")}>{(t.type === 'currency_conversion' || (t.type as string) === 'Currency Conversion') ? '—' : (t.shares != null ? t.shares : '—')}</td>
                    <td className={cn("px-3 py-2 text-right text-xs font-mono tx-col-price", mobileViewMode === 'cards' && "hidden md:table-cell")}>{(t.type === 'currency_conversion' || (t.type as string) === 'Currency Conversion') ? (t.targetAmount && t.amount ? `${(Math.abs(t.targetAmount) / Math.abs(t.amount)).toFixed(4)} ${t.targetCurrency}/${t.currency}` : '—') : (((t as any).pricePerShare ?? t.price) != null ? formatCurrency(((t as any).pricePerShare ?? t.price), t.currency as "CAD" | "USD") : '—')}</td>
                    <td className={cn("px-3 py-2 text-right text-xs font-mono tx-col-gross", mobileViewMode === 'cards' && "hidden md:table-cell")}>{(t.type === 'currency_conversion' || (t.type as string) === 'Currency Conversion') ? (
                      <span className="flex flex-col items-end">
                        <span className="text-muted-foreground text-[10px]">{formatCurrency(-Math.abs(t.amount), t.currency as "CAD" | "USD")} ➔</span>
                        <span>{formatCurrency(Math.abs(t.targetAmount || 0), t.targetCurrency as "CAD" | "USD" || 'USD')}</span>
                      </span>
                     ) : formatCurrency(
                      (t.shares && ((t as any).pricePerShare != null || t.price != null) && (t.type.toLowerCase() === 'buy' || t.type.toLowerCase() === 'sell'))
                        ? (t.shares * ((t as any).pricePerShare != null ? (t as any).pricePerShare : t.price!)!)
                        : t.amount,
                      t.currency as "CAD" | "USD"
                    )}</td>
                    <td className={cn("px-3 py-2 text-right text-xs font-mono tx-col-commission", mobileViewMode === 'cards' && "hidden md:table-cell")}>{t.commission ? formatCurrency(t.commission, t.currency as "CAD" | "USD") : '—'}</td>
                    <td className={cn("px-3 py-2 text-right text-xs font-mono font-semibold tx-col-net", netVal < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400")}>
                      {(t.type === 'currency_conversion' || (t.type as string) === 'Currency Conversion') ? '—' : formatCurrency(netVal, t.currency as "CAD" | "USD")}
                    </td>
                    {isFilteredBySingleAccount && !selectedAccount?.isMultiCurrency && (
                      <td className="px-3 py-2 text-right text-xs font-mono text-muted-foreground tx-col-balance">
                        {txBalances.has(t.id) ? (
                          <div className="flex flex-col items-end">
                            {(t.type === 'currency_conversion' || (t.type as string) === 'Currency Conversion') && t.targetCurrency ? (
                              <>
                                <div>{formatCurrency(txBalances.get(t.id)![t.currency] || 0, t.currency as "CAD" | "USD")}</div>
                                <div>{formatCurrency(txBalances.get(t.id)![t.targetCurrency] || 0, t.targetCurrency as "CAD" | "USD" | undefined)}</div>
                              </>
                            ) : (
                              formatCurrency(txBalances.get(t.id)![t.currency] || 0, t.currency as "CAD" | "USD")
                            )}
                          </div>
                        ) : '—'}
                      </td>
                    )}
                    {isFilteredBySingleAccount && selectedAccount?.isMultiCurrency && (
                      <>
                        <td className="px-3 py-2 text-right text-xs font-mono text-muted-foreground tx-col-balance">
                          {txBalances.has(t.id) ? formatCurrency(txBalances.get(t.id)![selectedAccount.currency] || 0, selectedAccount.currency) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right text-xs font-mono text-muted-foreground tx-col-balance">
                          {txBalances.has(t.id) ? formatCurrency(txBalances.get(t.id)![selectedAccount.secondaryCurrency!] || 0, selectedAccount.secondaryCurrency!) : '—'}
                        </td>
                      </>
                    )}
                    {isFilteredBySingleSecurity && (
                      <td className="px-3 py-2 text-right text-xs font-mono text-muted-foreground tx-col-shares-held">
                        {securitySharesMap.has(t.id) ? (
                          securitySharesMap.get(t.id)!.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 4 })
                        ) : '—'}
                      </td>
                    )}
                    <td className={cn("px-3 py-2 text-xs text-muted-foreground tx-col-classification", mobileViewMode === 'cards' && "hidden md:table-cell")}>{t.distributionClassification || '—'}</td>
                    <td className="px-3 py-2 text-center tx-col-delete">
                      {hasEditAccessForAccount(t.accountId) ? (
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:bg-destructive/10" onClick={() => deleteTx(t.id)} data-testid={`button-delete-tx-${t.id}`} title="Delete Transaction">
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
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filtered.length)} of {filtered.length}</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(p => p - 1)} data-testid="button-prev-page">Previous</Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages - 1} onClick={() => setPage(p => p + 1)} data-testid="button-next-page">Next</Button>
          </div>
        </div>
      )}

      {/* Bulk Delete Confirm Dialog */}
      <Dialog open={bulkDeleteConfirmOpen} onOpenChange={setBulkDeleteConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Bulk Delete</DialogTitle>
          </DialogHeader>
          <div className="py-2 text-sm text-muted-foreground">
            Are you sure you want to delete the {selectedIds.size} selected transaction{selectedIds.size !== 1 ? 's' : ''}? This action cannot be undone.
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkDeleteConfirmOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={executeBulkDelete}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Edit Dialog */}
      <Dialog open={bulkEditOpen} onOpenChange={setBulkEditOpen}>
        <DialogContent className="max-w-[450px] max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Bulk Edit Transactions</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Account</Label>
              {investmentAccounts.length > 5 ? (
                <SearchableSelect
                  options={bulkInvestmentAccountOptions}
                  value={bulkForm.accountId || ''}
                  onValueChange={v => setBulkForm(f => ({ ...f, accountId: v }))}
                  placeholder="Leave unchanged"
                />
              ) : (
                <Select value={bulkForm.accountId} onValueChange={v => setBulkForm(f => ({ ...f, accountId: v }))}>
                  <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unchanged">— No Change —</SelectItem>
                    {investmentAccounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={bulkForm.type} onValueChange={v => setBulkForm(f => ({ ...f, type: v as any }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="unchanged">— No Change —</SelectItem>
                  {dynamicTxTypes.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Date</Label>
              <Input type="date" value={bulkForm.date || ''} onChange={e => setBulkForm(f => ({ ...f, date: e.target.value }))} />
              <p className="text-[10px] text-muted-foreground">Leave empty to keep existing dates</p>
            </div>
            <div className="space-y-1.5">
              <Label>Security (Symbol / Name)</Label>
              <SearchableSelect
                options={[
                  { value: 'unchanged', label: '— No Change —' },
                  { value: 'none', label: 'None (clear security)' },
                  ...(securities || []).map(s => ({ value: s.id, label: `${s.symbol} — ${s.name}` }))
                ]}
                value={bulkForm.securityId || 'unchanged'}
                onValueChange={v => setBulkForm(f => ({ ...f, securityId: v }))}
                placeholder="Leave unchanged"
                searchPlaceholder="Search securities..."
              />
            </div>
            <div className="space-y-1.5">
              <Label>Currency</Label>
              <Select value={bulkForm.currency} onValueChange={v => setBulkForm(f => ({ ...f, currency: v }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="unchanged">— No Change —</SelectItem>
                  <SelectItem value="CAD">CAD</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkEditOpen(false)}>Cancel</Button>
            <Button onClick={bulkSave}>Apply to {selectedIds.size} items</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-[500px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form.id ? 'Edit Transaction' : 'New Transaction'}</DialogTitle>
          </DialogHeader>

          {/* Account Context Visual Highlight Block */}
          <div className="bg-emerald-500/10 dark:bg-emerald-500/20 border-2 border-emerald-500/30 p-3 rounded-lg space-y-1.5 -mx-1 mt-1">
            <Label className="text-emerald-700 dark:text-emerald-400 font-bold text-xs uppercase tracking-wider">Account</Label>
            {investmentAccounts.length > 5 ? (
              <SearchableSelect
                options={dialogInvestmentAccountOptions}
                value={form.accountId}
                onValueChange={v => setForm(f => {
                  const recentTx = allTx.find(x => x.accountId === v);
                  const defaultCurrency = recentTx ? recentTx.currency : 'CAD';
                  return { ...f, accountId: v, currency: defaultCurrency as any };
                })}
                placeholder="Select account"
                className="font-semibold text-foreground bg-background border-emerald-500/30"
              />
            ) : (
              <Select value={form.accountId} onValueChange={v => setForm(f => {
                const recentTx = allTx.find(x => x.accountId === v);
                const defaultCurrency = recentTx ? recentTx.currency : 'CAD';
                return { ...f, accountId: v, currency: defaultCurrency as any };
              })}>
                <SelectTrigger className="font-semibold text-foreground bg-background border-emerald-500/30" data-testid="select-tx-account">
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  {investmentAccounts.map(a => <SelectItem key={a.id} value={a.id} className="font-semibold">{a.name} ({a.currency})</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 py-2">
            <div className="space-y-1.5">
              <Label>Date</Label>
              <Input type="date" data-testid="input-tx-date" value={form.date.split('T')[0]} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
            </div>
            
            <div className="space-y-1.5">
              <Label>Transaction Type</Label>
              <SearchableSelect
                options={txTypeOptions}
                value={form.type}
                onValueChange={v => setForm(f => ({ ...f, type: v as Transaction['type'] }))}
                placeholder="Select type..."
                searchPlaceholder="Search type..."
              />
            </div>

            <div className="space-y-1.5">
              <Label>{(form.type === 'currency_conversion' || form.type === 'Currency Conversion') ? 'Source Currency (From)' : 'Currency'}</Label>
              <Select value={form.currency} onValueChange={v => setForm(f => ({ ...f, currency: v as any }))}>
                <SelectTrigger data-testid="select-tx-currency"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="CAD">CAD</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>{(form.type === 'currency_conversion' || form.type === 'Currency Conversion') ? 'Source Amount' : 'Amount'}</Label>
              <Input type="number" step="0.01" data-testid="input-tx-amount" value={form.amount} onChange={e => handleAmountChange(e.target.value)} />
            </div>

            {(form.type === 'currency_conversion' || form.type === 'Currency Conversion') && (
              <>
                <div className="space-y-1.5">
                  <Label>Target Currency (To)</Label>
                  <Select value={form.targetCurrency} onValueChange={v => setForm(f => ({ ...f, targetCurrency: v as any }))}>
                    <SelectTrigger data-testid="select-tx-target-currency"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CAD">CAD</SelectItem>
                      <SelectItem value="USD">USD</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Target Amount (Received)</Label>
                  <Input type="number" step="0.01" data-testid="input-tx-target-amount" value={form.targetAmount || ''} onChange={e => setForm(f => ({ ...f, targetAmount: parseFloat(e.target.value) || 0 }))} />
                </div>
              </>
            )}

            {(form.type === 'Transfer In' || form.type === 'Transfer Out') && (
              <div className="col-span-2 space-y-1.5 bg-cyan-500/5 dark:bg-cyan-500/10 border border-cyan-500/20 p-2.5 rounded-md">
                <Label className="text-cyan-700 dark:text-cyan-400 font-semibold text-xs">Transfer Destination/Source Account</Label>
                {investmentAccounts.filter(a => a.id !== form.accountId).length > 5 ? (
                  <SearchableSelect
                    options={investmentAccounts.filter(a => a.id !== form.accountId).map(a => ({ value: a.id, label: `${a.name} (${a.currency})` }))}
                    value={form.transferAccountId || ''}
                    onValueChange={v => setForm(f => ({ ...f, transferAccountId: v }))}
                    placeholder="Select opposing account"
                    className="border-cyan-500/30 bg-background"
                  />
                ) : (
                  <Select value={form.transferAccountId || ''} onValueChange={v => setForm(f => ({ ...f, transferAccountId: v }))}>
                    <SelectTrigger className="border-cyan-500/30 bg-background"><SelectValue placeholder="Select opposing account" /></SelectTrigger>
                    <SelectContent>
                      {investmentAccounts.filter(a => a.id !== form.accountId).map(a => (
                        <SelectItem key={a.id} value={a.id}>{a.name} ({a.currency})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <p className="text-[10px] text-muted-foreground mt-1">Creating a transfer will automatically create a matching transaction in the target account.</p>
              </div>
            )}

            <div className="col-span-2 space-y-1.5">
              <Label>Security (optional)</Label>
              <SearchableSelect
                options={securityOptions}
                value={form.securityId || ''}
                onValueChange={v => {
                  if (v && !securities.some(s => s.id === v)) {
                    setNewSecDialog({ open: true, symbol: v });
                  } else {
                    const secId = v === '' ? undefined : v;
                    const sec = securities?.find(s => s.id === secId);
                    setForm(f => ({ ...f, securityId: secId, currency: sec && sec.currency ? (sec.currency as 'CAD'|'USD') : f.currency }));
                  }
                }}
                allowCustom
                placeholder="Select security (or none)"
                searchPlaceholder="Search security..."
              />
            </div>

            <div className="space-y-1.5">
              <Label>Shares (optional)</Label>
              <Input type="number" step="0.0001" data-testid="input-tx-shares" value={form.shares ?? ''} onChange={e => handleSharesChange(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Price/Share (optional)</Label>
              <Input type="number" step="0.0001" data-testid="input-tx-price" value={form.price ?? ''} onChange={e => handlePriceChange(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Commission (optional)</Label>
              <Input type="number" step="0.01" data-testid="input-tx-commission" value={form.commission ?? ''} onChange={e => setForm(f => ({ ...f, commission: e.target.value ? parseFloat(e.target.value) : undefined }))} />
            </div>
            {form.type !== 'currency_conversion' && form.type !== 'Currency Conversion' && (
              <div className="space-y-1.5">
                <Label>Net Amount (Cash Impact)</Label>
                <Input type="text" disabled value={(() => {
                  const amt = Math.abs(form.amount || 0);
                  const c = Math.abs(form.commission || 0);
                  let net = amt;
                  const type = form.type || '';
                  const tDef = typeMap.get(type.toLowerCase());
                  if (tDef) {
                    if (tDef.cashImpact === 'decrease') {
                      net = amt + c;
                      net = -net;
                    } else if (tDef.cashImpact === 'increase') {
                      net = (amt - c);
                    } else {
                      net = -c;
                    }
                  }
                  if (!form.amount && !form.commission && form.amount !== 0) return '';
                  return formatCurrency(net, form.currency as "CAD" | "USD");
                })()} className="bg-muted text-muted-foreground font-mono text-xs" />
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Tax Year (optional)</Label>
              <Input type="number" data-testid="input-tx-taxyear" value={form.taxYear ?? ''} onChange={e => setForm(f => ({ ...f, taxYear: e.target.value ? parseInt(e.target.value) : undefined }))} />
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label>Notes</Label>
              <Input data-testid="input-tx-notes" value={form.notes || ''} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
            </div>
          </div>
          <DialogFooter className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between w-full border-t pt-4">
            <div className="flex items-center gap-2">
              <Checkbox id="add-another" checked={addAnother} onCheckedChange={(checked) => setAddAnother(!!checked)} />
              <Label htmlFor="add-another" className="text-xs text-muted-foreground select-none cursor-pointer">Add another after saving</Label>
            </div>
            <div className="flex gap-2 justify-end w-full sm:w-auto">
              <Button variant="outline" onClick={() => setDialogOpen(false)} className="flex-1 sm:flex-initial">Cancel</Button>
              <Button onClick={saveTx} disabled={isSaving} data-testid="button-save-tx" className="flex-1 sm:flex-initial">{isSaving ? 'Saving...' : 'Save'}</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!newSecDialog?.open} onOpenChange={(o) => !o && setNewSecDialog(null)}>
        <DialogContent className="max-w-[450px]">
          <DialogHeader>
            <DialogTitle>Add New Security</DialogTitle>
            <p className="text-sm text-muted-foreground">
              Create a new security configuration. Ticker information will be auto-loaded if available on Yahoo Finance.
            </p>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="new-sec-symbol" className="text-xs">Ticker Symbol</Label>
                <Input
                  id="new-sec-symbol"
                  disabled
                  value={newSecDialog?.symbol || ''}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-sec-name" className="text-xs">Security Name</Label>
                <Input
                  id="new-sec-name"
                  placeholder={isFetchingQuote ? "Loading quote name..." : "e.g. Manulife US REIT"}
                  value={newSecName}
                  onChange={(e) => setNewSecName(e.target.value)}
                  disabled={isFetchingQuote}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="new-sec-type" className="text-xs">Security Type</Label>
                <Select value={newSecType} onValueChange={(v: any) => setNewSecType(v)}>
                  <SelectTrigger id="new-sec-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Stock">Stock</SelectItem>
                    <SelectItem value="ETF">ETF</SelectItem>
                    <SelectItem value="Mutual Fund">Mutual Fund</SelectItem>
                    <SelectItem value="Bond">Bond</SelectItem>
                    <SelectItem value="GIC">GIC</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-sec-currency" className="text-xs">Currency</Label>
                <Select value={newSecCurrency} onValueChange={(v: any) => setNewSecCurrency(v)}>
                  <SelectTrigger id="new-sec-currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CAD">CAD</SelectItem>
                    <SelectItem value="USD">USD</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-[10px] text-muted-foreground mt-2">
              Note: This will automatically allocate 100% of the asset distribution to the "Other" category. You can modify allocations later on the Settings or Target Allocation pages.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewSecDialog(null)}>Cancel</Button>
            <Button onClick={saveNewSecurity} disabled={isSavingNewSec || isFetchingQuote || !newSecName.trim()}>
              {isSavingNewSec ? "Saving..." : "Add Security"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
