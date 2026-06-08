import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useTransactionTypes } from '../hooks/useFinanceData';
import { useFormDraft } from '../hooks/useFormDraft';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useMemo, useEffect } from 'react';
import { db, type Transaction } from '@/lib/db';
import { formatCurrency } from '@/lib/csvUtils';
import { apiFetch } from '@/lib/api';
import { calculateRunningBalances, getChronologicalOrder, sortTransactionsChronologically } from '@workspace/finance-logic';
import { Link } from 'wouter';
import { Plus, Pencil, Trash2, Search, Filter, ArrowUpDown, ChevronDown, ChevronUp , RefreshCw } from "lucide-react";
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

// Dynamic types loaded from DB
// const TX_TYPES = ['Buy', 'Sell', 'Dividend', 'Interest', 'Contribution', 'Withdrawal', 'Transfer In', 'Transfer Out', 'Distribution', 'Return of Capital', 'Capital Gain Distribution', 'Fee', 'Reinvested Dividend', 'currency_conversion', 'Cash', 'Stock Lending'] as const;
const TYPE_COLORS: Record<string, string> = {
  Buy: 'bg-blue-100 text-blue-700', Sell: 'bg-rose-100 text-rose-700',
  Dividend: 'bg-emerald-100 text-emerald-700', Interest: 'bg-emerald-100 text-emerald-700',
  currency_conversion: 'bg-purple-100 text-purple-700',
  Contribution: 'bg-violet-100 text-violet-700', Withdrawal: 'bg-orange-100 text-orange-700',
  Distribution: 'bg-amber-100 text-amber-700', 'Return of Capital': 'bg-gray-100 text-gray-700',
  'Capital Gain Distribution': 'bg-yellow-100 text-yellow-700', Fee: 'bg-red-100 text-red-700',
  'Reinvested Dividend': 'bg-teal-100 text-teal-700',
  'Transfer In': 'bg-cyan-100 text-cyan-700', 'Transfer Out': 'bg-pink-100 text-pink-700',
  Cash: 'bg-green-100 text-green-700',
  'Stock Lending': 'bg-amber-100 text-amber-700',
};

const PAGE_SIZE = 50;

type TxForm = Omit<Transaction, 'id' | 'createdAt'> & { id?: string };

const blankForm = (): TxForm => ({
  accountId: '', securityId: '', date: new Date().toISOString().split('T')[0],
  type: 'Buy', shares: undefined, price: undefined, amount: 0, commission: undefined,
  currency: 'CAD', targetCurrency: 'USD', targetAmount: 0, notes: '', distributionClassification: undefined, taxYear: undefined,
  approved: true, importBatch: undefined,
});

export default function Transactions() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [accountFilter, setAccountFilter] = useState('all');
  const [securityFilter, setSecurityFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const accId = params.get('account');
    if (accId) setAccountFilter(accId);
    const secId = params.get('security');
    if (secId) setSecurityFilter(secId);
  }, []);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm, clearDraft] = useFormDraft<TxForm>('finney_tx_draft', blankForm());
  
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

  const accounts = accountsQuery.data || [];
  const securities = securitiesQuery.data || [];
  const allTx = allTxQuery.data || [];
  const txTypes = txTypesQuery.data || [];
  const typeMap = new Map(txTypes.map(t => [t.name.toLowerCase(), t]));
  const dynamicTxTypes = txTypes.map(t => t.name).sort();

  const isLoading = accountsQuery.isLoading || securitiesQuery.isLoading || allTxQuery.isLoading || txTypesQuery.isLoading;

  const secMap = useMemo(() => new Map((securities || []).map(s => [s.id, s])), [securities]);
  const acctMap = useMemo(() => new Map((accounts || []).map(a => [a.id, a])), [accounts]);

  const safeAccountValue = useMemo(() => {
    return (accountFilter === 'all' || accounts.some(a => a.id === accountFilter)) ? accountFilter : 'all';
  }, [accountFilter, accounts]);

  const safeSecurityValue = useMemo(() => {
    return (securityFilter === 'all' || securities.some(s => s.id === securityFilter)) ? securityFilter : 'all';
  }, [securityFilter, securities]);

  const isFilteredByAccount = accountFilter !== 'all';
  const selectedAccount = useMemo(() => isFilteredByAccount ? accounts.find(a => a.id === accountFilter) : null, [accounts, accountFilter, isFilteredByAccount]);

  const txBalances = useMemo(() => {
    const map = new Map<string, Record<string, number>>();
    if (isFilteredByAccount && selectedAccount && allTx.length) {
      const txsForAccount = allTx.filter(t => t.accountId === accountFilter);
      const chronologicalTxs = sortTransactionsChronologically(txsForAccount as any, typeMap as any);
      
      let currentBalances: Record<string, number> = {};
      for (const t of chronologicalTxs) {
        currentBalances = calculateRunningBalances([t as any], typeMap as any, currentBalances);
        map.set(t.id, { ...currentBalances });
      }
    }
    return map;
  }, [allTx, accountFilter, isFilteredByAccount, selectedAccount, typeMap]);

  const effectiveSortDir = sortDir;

  const filtered = useMemo(() => {
    return (allTx || []).filter(t => {
      if (accountFilter !== 'all' && t.accountId !== accountFilter) return false;
      if (securityFilter !== 'all' && t.securityId !== securityFilter) return false;
      if (typeFilter !== 'all') {
        const dbType = (t.type || '').toLowerCase();
        const filter = typeFilter.toLowerCase();
        if (dbType !== filter && dbType.replace('_', ' ') !== filter) return false;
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
  }, [allTx, accountFilter, securityFilter, typeFilter, yearFilter, minAmount, maxAmount, startDate, endDate, search, sortCol, sortDir, secMap, acctMap, typeMap]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paged = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  function toggleSort(col: string) {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortCol(col); setSortDir('asc'); }
  }

  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (selectedIds.size === paged.length && paged.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(paged.map(t => t.id)));
    }
  }

  async function bulkDelete() {
    if (!confirm(`Delete ${selectedIds.size} transactions?`)) return;
    const ids = Array.from(selectedIds);
    const chunkSize = 20;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      await Promise.all(chunk.map(id => db.transactions.delete(id)));
    }
    const accs = new Set(Array.from(selectedIds).map(id => allTx.find(x => x.id === id)?.accountId).filter(Boolean));
    for (const a of Array.from(accs)) {
      await apiFetch(`/finance/accounts/${a}/recalculate-holdings`, { method: 'POST' });
    }
    
    await queryClient.invalidateQueries({ queryKey: ['transactions'] });
    await queryClient.invalidateQueries({ queryKey: ['holdings'] });
    await queryClient.invalidateQueries({ queryKey: ['accounts'] });
    
    setSelectedIds(new Set());
    toast({ title: 'Transactions deleted' });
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
    const chunkSize = 20;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      await Promise.all(chunk.map(id => db.transactions.update(id, updates)));
    }
    const accs = new Set(Array.from(selectedIds).map(id => allTx.find(x => x.id === id)?.accountId).filter(Boolean));
    if (updates.accountId) accs.add(updates.accountId); // recalculate new account too
    
    for (const a of Array.from(accs)) {
      await apiFetch(`/finance/accounts/${a}/recalculate-holdings`, { method: 'POST' });
    }

    await queryClient.invalidateQueries({ queryKey: ['transactions'] });
    await queryClient.invalidateQueries({ queryKey: ['holdings'] });
    await queryClient.invalidateQueries({ queryKey: ['accounts'] });

    setBulkEditOpen(false);
    setSelectedIds(new Set());
    setBulkForm({});
    toast({ title: 'Transactions updated' });
  }

  const years = Array.from(new Set((allTx || []).map(t => t.date.substring(0, 4)))).sort().reverse();

  function openNew() {
    if (form.id) {
      setForm({ ...blankForm(), accountId: (accounts || [])[0]?.id || '' });
    } else if (!form.accountId) {
      setForm(f => ({ ...f, accountId: (accounts || [])[0]?.id || '' }));
    }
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

  function handleAmountChange(val: string) {
    const amount = parseFloat(val) || 0;
    setForm(f => {
      const next = { ...f, amount };
      if (next.shares && !next.price) next.price = amount / next.shares;
      else if (next.price && !next.shares) next.shares = amount / next.price;
      else if (next.shares && next.price) next.price = amount / next.shares; // If user forces amount change, adjust price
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

  async function saveTx() {
    if (!form.accountId || !form.date || form.amount === undefined || isSaving) return;
    setIsSaving(true);
    try {
      const data: Omit<Transaction, 'id' | 'createdAt'> = {
        accountId: form.accountId, securityId: form.securityId || undefined,
        date: form.date, type: form.type, shares: form.shares ? Number(form.shares) : undefined,
        pricePerShare: form.price ? Number(form.price) : undefined, amount: Number(form.amount),
        commission: form.commission ? Number(form.commission) : undefined,
        currency: form.currency,
        targetCurrency: (form.type === 'currency_conversion' || form.type === 'Currency Conversion') ? form.targetCurrency : undefined,
        targetAmount: (form.type === 'currency_conversion' || form.type === 'Currency Conversion') ? Number(form.targetAmount) : undefined,
        
        distributionClassification: form.distributionClassification,
        taxYear: form.taxYear ? Number(form.taxYear) : undefined,
        approved: form.approved, importBatch: form.importBatch,
      };
      if (form.id) {
        await db.transactions.update(form.id, data);
        toast({ title: 'Transaction updated' });
      } else {
        await db.transactions.add({ id: crypto.randomUUID(), ...data, createdAt: new Date().toISOString() });
        toast({ title: 'Transaction added' });
      }
      
      await apiFetch(`/finance/accounts/${form.accountId}/recalculate-holdings`, { method: 'POST' });
      
      await queryClient.invalidateQueries({ queryKey: ['transactions'] });
      await queryClient.invalidateQueries({ queryKey: ['holdings'] });
      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
      
      clearDraft();
      setDialogOpen(false);
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteTx(id: string) {
    const t = allTx.find(x => x.id === id);
    await db.transactions.delete(id);
    if (t?.accountId) {
      await apiFetch(`/finance/accounts/${t.accountId}/recalculate-holdings`, { method: 'POST' });
    }
    
    await queryClient.invalidateQueries({ queryKey: ['transactions'] });
    await queryClient.invalidateQueries({ queryKey: ['holdings'] });
    await queryClient.invalidateQueries({ queryKey: ['accounts'] });
    
    toast({ title: 'Transaction deleted' });
  }

  if (isLoading) {
    return <div className="p-8 flex justify-center"><RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div>
            <h1 className="text-2xl font-bold">Transactions</h1>
            <p className="text-muted-foreground text-sm">{filtered.length} transactions</p>
          </div>
          {isFilteredByAccount && selectedAccount && (
            <div className="ml-4 flex items-center gap-3 bg-muted/50 px-4 py-2 rounded-lg border text-sm">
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
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex gap-2">
            <Button size="sm" variant="outline" asChild>
              <Link href="/import">Import Transactions</Link>
            </Button>
            <Button size="sm" onClick={openNew} data-testid="button-add-transaction">
              <Plus className="h-4 w-4 mr-1" /> Add Transaction
            </Button>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2 items-center">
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
                Clear Filters
              </Button>
            </div>
          </PopoverContent>
        </Popover>
        <Select value={safeAccountValue} onValueChange={v => { setAccountFilter(v); setPage(0); }}>
          <SelectTrigger className="w-40 h-8 text-sm" data-testid="select-account-tx-filter"><SelectValue placeholder="All Accounts" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Accounts</SelectItem>
            {(accounts || []).map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={safeSecurityValue} onValueChange={v => { setSecurityFilter(v); setPage(0); }}>
          <SelectTrigger className="w-48 h-8 text-sm" data-testid="select-security-tx-filter"><SelectValue placeholder="All Securities" /></SelectTrigger>
          <SelectContent className="max-h-[300px]">
            <SelectItem value="all">All Securities</SelectItem>
            {(securities || []).map(s => <SelectItem key={s.id} value={s.id}>{s.symbol} — {s.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={v => { setTypeFilter(v); setPage(0); }}>
          <SelectTrigger className="w-40 h-8 text-sm" data-testid="select-type-tx-filter"><SelectValue placeholder="All Types" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            {dynamicTxTypes.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={yearFilter} onValueChange={v => { setYearFilter(v); setPage(0); }}>
          <SelectTrigger className="w-28 h-8 text-sm" data-testid="select-year-tx-filter"><SelectValue placeholder="All Years" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Years</SelectItem>
            {years.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
          </SelectContent>
        </Select>

      </div>

      <div className="flex flex-col md:flex-row gap-4 items-start md:items-center justify-between mt-4">
        <div className="flex items-center gap-2">
          {selectedIds.size > 0 ? (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setBulkEditOpen(true)}>Bulk Edit {selectedIds.size} Selected</Button>
              <Button size="sm" variant="destructive" onClick={bulkDelete}>Delete {selectedIds.size} Selected</Button>
            </div>
          ) : (
            <span className="text-sm text-muted-foreground">{filtered.length} transactions</span>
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
      <div className="rounded-lg border border-border overflow-hidden">
        <div className="max-h-[calc(100vh-250px)] overflow-auto">
          <table className="w-full text-sm relative">
            <thead className="sticky top-0 z-20 shadow-sm bg-muted/95 backdrop-blur supports-[backdrop-filter]:bg-muted/50">
              <tr className="border-b border-border group">
                <th className="px-3 py-2.5 w-10">
                  <Checkbox checked={selectedIds.size === paged.length && paged.length > 0} onCheckedChange={toggleSelectAll} />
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
                <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none" onClick={() => toggleSort('name')}>
                  <div className="flex items-center gap-1">Name {sortCol === 'name' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />}</div>
                </th>
                <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none" onClick={() => toggleSort('type')}>
                  <div className="flex items-center gap-1">Type {sortCol === 'type' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />}</div>
                </th>
                <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none" onClick={() => toggleSort('shares')}>
                  <div className="flex items-center justify-end gap-1">Shares {sortCol === 'shares' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />}</div>
                </th>
                <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none" onClick={() => toggleSort('price')}>
                  <div className="flex items-center justify-end gap-1">Price {sortCol === 'price' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />}</div>
                </th>
                <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none" onClick={() => toggleSort('amount')}>
                  <div className="flex items-center justify-end gap-1">Gross Amount {sortCol === 'amount' ? (sortDir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-0 group-hover:opacity-50" />}</div>
                </th>
                <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Commission</th>
                <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Net Amount</th>
                {isFilteredByAccount && !selectedAccount?.isMultiCurrency && <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Balance</th>}
                {isFilteredByAccount && selectedAccount?.isMultiCurrency && (
                  <>
                    <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Balance ({selectedAccount.currency})</th>
                    <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Balance ({selectedAccount.secondaryCurrency})</th>
                  </>
                )}
                <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground">Classification</th>
                <th className="px-2 py-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {paged.length === 0 && (
                <tr><td colSpan={11} className="text-center py-12 text-muted-foreground">No transactions found</td></tr>
              )}
              {paged.map(t => {
                const sec = t.securityId ? secMap.get(t.securityId) : null;
                const acct = acctMap.get(t.accountId);
                return (
                  <tr key={t.id} data-testid={`row-tx-${t.id}`} className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                    <td className="px-3 py-2">
                      <Checkbox checked={selectedIds.has(t.id)} onCheckedChange={() => toggleSelect(t.id)} />
                    </td>
                    <td className="px-3 py-2 text-xs font-mono">{t.date.split('T')[0]}</td>
                    <td className="px-3 py-2 text-xs">{acct?.name || '—'}</td>
                    <td className="px-3 py-2 text-xs">
                      {sec ? <span className="font-mono font-semibold bg-muted px-1.5 py-0.5 rounded">{(sec as any).symbol || sec.symbol}</span> : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-3 py-2 text-xs truncate max-w-[150px]" title={sec?.name || ''}>
                      {sec ? sec.name : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-3 py-2">
                      <Badge className={cn('text-xs border-0 px-1.5 py-0', TYPE_COLORS[t.type] || 'bg-gray-100 text-gray-700')}>{(t.type === 'currency_conversion' || t.type === 'Currency Conversion') ? 'Currency Conversion' : t.type}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right text-xs font-mono">{(t.type === 'currency_conversion' || t.type === 'Currency Conversion') ? '—' : (t.shares != null ? t.shares : '—')}</td>
                    <td className="px-3 py-2 text-right text-xs font-mono">{(t.type === 'currency_conversion' || t.type === 'Currency Conversion') ? (t.targetAmount && t.amount ? `${(Math.abs(t.targetAmount) / Math.abs(t.amount)).toFixed(4)} ${t.targetCurrency}/${t.currency}` : '—') : (((t as any).pricePerShare ?? t.price) != null ? formatCurrency(((t as any).pricePerShare ?? t.price), t.currency as "CAD" | "USD") : '—')}</td>
                    <td className="px-3 py-2 text-right text-xs font-mono">{(t.type === 'currency_conversion' || t.type === 'Currency Conversion') ? (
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
                    <td className="px-3 py-2 text-right text-xs font-mono">{t.commission ? formatCurrency(t.commission, t.currency as "CAD" | "USD") : '—'}</td>
                    <td className="px-3 py-2 text-right text-xs font-mono font-semibold">{(t.type === 'currency_conversion' || t.type === 'Currency Conversion') ? '—' : (() => {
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
                         if (net > 0) return formatCurrency(-net, t.currency as "CAD" | "USD");
                         return formatCurrency(net, t.currency as "CAD" | "USD");
                      }
                      return formatCurrency(net, t.currency as "CAD" | "USD");
                    })()}</td>
                    {isFilteredByAccount && !selectedAccount?.isMultiCurrency && (
                      <td className="px-3 py-2 text-right text-xs font-mono text-muted-foreground">
                        {txBalances.has(t.id) ? (
                          <div className="flex flex-col items-end">
                            {(t.type === 'currency_conversion' || t.type === 'Currency Conversion') && t.targetCurrency ? (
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
                    {isFilteredByAccount && selectedAccount?.isMultiCurrency && (
                      <>
                        <td className="px-3 py-2 text-right text-xs font-mono text-muted-foreground">
                          {txBalances.has(t.id) ? formatCurrency(txBalances.get(t.id)![selectedAccount.currency] || 0, selectedAccount.currency) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right text-xs font-mono text-muted-foreground">
                          {txBalances.has(t.id) ? formatCurrency(txBalances.get(t.id)![selectedAccount.secondaryCurrency!] || 0, selectedAccount.secondaryCurrency!) : '—'}
                        </td>
                      </>
                    )}
                    <td className="px-3 py-2 text-xs text-muted-foreground">{t.distributionClassification || '—'}</td>
                    <td className="px-2 py-2">
                      <div className="flex gap-1">
                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => openEdit(t)} data-testid={`button-edit-tx-${t.id}`}>
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={() => deleteTx(t.id)} data-testid={`button-delete-tx-${t.id}`}>
                          <Trash2 className="h-3 w-3" />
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

      <Dialog open={bulkEditOpen} onOpenChange={setBulkEditOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Bulk Edit Transactions</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Account</Label>
              <Select value={bulkForm.accountId} onValueChange={v => setBulkForm(f => ({ ...f, accountId: v }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="unchanged">— No Change —</SelectItem>
                  {investmentAccounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                </SelectContent>
              </Select>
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
              <Select value={bulkForm.securityId} onValueChange={v => setBulkForm(f => ({ ...f, securityId: v }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="unchanged">— No Change —</SelectItem>
                  <SelectItem value="none">None (clear security)</SelectItem>
                  {(securities || []).map(s => <SelectItem key={s.id} value={s.id}>{s.symbol} — {s.name}</SelectItem>)}
                </SelectContent>
              </Select>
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
        <DialogContent className="">
          <DialogHeader><DialogTitle>{form.id ? 'Edit Transaction' : 'New Transaction'}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3 py-2">
            <div className="space-y-1.5">
              <Label>Date</Label>
              <Input type="date" data-testid="input-tx-date" value={form.date.split('T')[0]} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={form.type} onValueChange={v => setForm(f => ({ ...f, type: v as Transaction['type'] }))}>
                <SelectTrigger data-testid="select-tx-type"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-[300px]">
                  {dynamicTxTypes.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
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
              <Label>{(form.type === 'currency_conversion' || form.type === 'Currency Conversion') ? 'Source Amount (Amount Deducted)' : 'Amount'}</Label>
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
                  <Label>Target Amount (Amount Received)</Label>
                  <Input type="number" step="0.01" data-testid="input-tx-target-amount" value={form.targetAmount || ''} onChange={e => setForm(f => ({ ...f, targetAmount: parseFloat(e.target.value) || 0 }))} />
                </div>
              </>
            )}
            <div className="space-y-1.5">
              <Label>Account</Label>
              <Select value={form.accountId} onValueChange={v => setForm(f => ({ ...f, accountId: v }))}>
                <SelectTrigger data-testid="select-tx-account"><SelectValue placeholder="Select account" /></SelectTrigger>
                <SelectContent>
                  {investmentAccounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Security (optional)</Label>
              <Select value={form.securityId || 'none'} onValueChange={v => {
                const secId = v === 'none' ? undefined : v;
                const sec = securities?.find(s => s.id === secId);
                setForm(f => ({ ...f, securityId: secId, currency: sec && sec.currency ? (sec.currency as 'CAD'|'USD') : f.currency }));
              }}>
                <SelectTrigger data-testid="select-tx-security"><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None (cash)</SelectItem>
                  {(securities || []).map(s => <SelectItem key={s.id} value={s.id}>{s.symbol} — {s.name}</SelectItem>)}
                </SelectContent>
              </Select>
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
            {(form.type as string) !== 'currency_conversion' && (form.type as string) !== 'Currency Conversion' && (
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
                      net = -net; // Decrease cash -> negative net amount
                    } else if (tDef.cashImpact === 'increase') {
                      net = (amt - c);
                    } else {
                      net = -c; // 'none' cashImpact -> only commission affects cash
                    }
                  }
                  if (!form.amount && !form.commission && form.amount !== 0) return '';
                  return formatCurrency(net, form.currency as "CAD" | "USD");
                })()} className="bg-muted text-muted-foreground font-mono" />
              </div>
            )}
            {/* Currency selector removed, it is already rendered above */}
            <div className="space-y-1.5">
              <Label>Tax Year (optional)</Label>
              <Input type="number" data-testid="input-tx-taxyear" value={form.taxYear ?? ''} onChange={e => setForm(f => ({ ...f, taxYear: e.target.value ? parseInt(e.target.value) : undefined }))} />
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label>Notes</Label>
              <Input data-testid="input-tx-notes" value={form.notes || ''} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button onClick={saveTx} disabled={isSaving} data-testid="button-save-tx">{isSaving ? 'Saving...' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
