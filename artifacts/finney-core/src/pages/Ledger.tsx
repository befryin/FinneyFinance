import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports } from '../hooks/useFinanceData';
import { useFormDraft } from '../hooks/useFormDraft';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useMemo, useEffect, useCallback } from 'react';
import { db, type LedgerTransaction, type LedgerSplit } from '@/lib/db';
import { formatCurrency } from '@/lib/csvUtils';
import { Plus, Pencil, Trash2, ReceiptText, ArrowRightLeft, Search, Filter, ChevronDown, ChevronUp, ArrowUpDown, SlidersHorizontal, X, Check, ChevronsUpDown } from 'lucide-react';
import { Link } from 'wouter';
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
import { cn } from '@/lib/utils';

type SplitForm = { categoryId: string; amount: number; memo: string; accountId?: string };
type TransactionForm = {
  accountId: string;
  date: string;
  payee: string;
  amount: number;
  categoryId: string; // 'split' if it's a split, 'transfer' if it's a transfer
  transferAccountId: string;
  memo: string;
  status: 'cleared' | 'pending' | 'reconciled';
  splits: SplitForm[];
};

const defaultTxForm: TransactionForm = {
  accountId: '', date: new Date().toISOString().split('T')[0], payee: '', amount: 0,
  categoryId: '', transferAccountId: '', memo: '', status: 'cleared', splits: []
};

export default function Ledger() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<{ open: boolean; editing?: LedgerTransaction; editingSplits?: LedgerSplit[] }>({ open: false });
  const [form, setForm, clearDraft] = useFormDraft<TransactionForm>('finney_ledger_draft', defaultTxForm);
  const [searchTerm, setSearchTerm] = useState('');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [payeeFilter, setPayeeFilter] = useState<string>('all');
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [payeeOpen, setPayeeOpen] = useState(false);
  
  // Advanced filters
  const [advancedSearchOpen, setAdvancedSearchOpen] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [memoSearch, setMemoSearch] = useState('');

  // Sorting
  const [sortCol, setSortCol] = useState<'date' | 'account' | 'payee' | 'category' | 'amount'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const accounts = useAccounts().data || [];
  const categories = useCategories().data || [];
  const transactions = useLedgerTransactions().data || [];
  const splits = useLedgerSplits().data || [];

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const accId = params.get('account');
    if (accId) {
      setAccountFilter(accId);
    }
  }, []);

  const [page, setPage] = useState(0);
  const PAGE_SIZE = 100;

  const bankingAccounts = useMemo(() => {
    return (accounts || []).filter(a => ['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'].includes(a.type as string));
  }, [accounts]);

  const catMap = new Map((categories || []).map(c => [c.id, c]));
  const accMap = new Map((accounts || []).map(a => [a.id, a]));

  const uniquePayees = useMemo(() => {
    const payees = new Set<string>();
    transactions.forEach(t => {
      if (t.payee) payees.add(t.payee.trim());
    });
    return Array.from(payees).sort((a, b) => a.localeCompare(b));
  }, [transactions]);

  const sortedCategoriesForDropdown = useMemo(() => {
    return [...categories].sort((a, b) => {
      const labelA = a.group === a.name ? a.name : `${a.group}:${a.name}`;
      const labelB = b.group === b.name ? b.name : `${b.group}:${b.name}`;
      return labelA.localeCompare(labelB);
    });
  }, [categories]);

  const filteredTx = useMemo(() => {
    let res = [...(transactions || [])];
    
    // Apply filters
    if (accountFilter !== 'all') {
      res = res.filter(t => t.accountId === accountFilter || t.transferAccountId === accountFilter);
    }
    if (categoryFilter !== 'all') {
      if (categoryFilter === 'uncategorized') {
        res = res.filter(t => !t.categoryId && !t.isSplit && !t.transferAccountId);
      } else if (categoryFilter === 'split') {
        res = res.filter(t => t.isSplit);
      } else if (categoryFilter === 'transfer') {
        res = res.filter(t => !!t.transferAccountId);
      } else {
        res = res.filter(t => t.categoryId === categoryFilter);
      }
    }
    if (payeeFilter !== 'all') {
      res = res.filter(t => t.payee?.trim() === payeeFilter);
    }
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      res = res.filter(t => t.payee.toLowerCase().includes(term) || (t.memo && t.memo.toLowerCase().includes(term)));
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
      
      // Secondary sort by date desc if sorted by something else
      if (sortCol !== 'date') {
        return new Date(b.date).getTime() - new Date(a.date).getTime();
      }
      return 0;
    });
    
    return res;
  }, [transactions, accountFilter, categoryFilter, payeeFilter, searchTerm, startDate, endDate, minAmount, maxAmount, statusFilter, memoSearch, sortCol, sortDir, accMap, catMap]);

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
    return !!(searchTerm || accountFilter !== 'all' || categoryFilter !== 'all' || payeeFilter !== 'all' || startDate || endDate || minAmount || maxAmount || statusFilter !== 'all' || memoSearch);
  }, [searchTerm, accountFilter, categoryFilter, payeeFilter, startDate, endDate, minAmount, maxAmount, statusFilter, memoSearch]);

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

  function openNew() {
    if (dialog.editing) {
      setForm({ ...defaultTxForm, accountId: accountFilter !== 'all' ? accountFilter : (bankingAccounts[0]?.id || '') });
    } else if (!form.accountId) {
      setForm(f => ({ ...f, accountId: accountFilter !== 'all' ? accountFilter : (bankingAccounts[0]?.id || '') }));
    }
    setDialog({ open: true });
  }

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
      splits: txSplits.map(s => ({ categoryId: s.categoryId, amount: s.amount, memo: s.memo || '' })),
    });
    setDialog({ open: true, editing: t, editingSplits: txSplits });
  }

  async function remove(t: LedgerTransaction) {
    if (!confirm('Are you sure you want to delete this transaction?')) return;
    try {
      if (t.isSplit) {
        const txSplits = splits.filter(s => s.transactionId === t.id);
        for (const s of txSplits) {
          await db.ledgerSplits.delete(s.id);
        }
      }
      await db.ledgerTransactions.delete(t.id);
      
      await queryClient.invalidateQueries({ queryKey: ['ledgerTransactions'] });
      await queryClient.invalidateQueries({ queryKey: ['ledgerSplits'] });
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
    setForm(f => ({
      ...f,
      splits: [...f.splits, { categoryId: '', amount: 0, memo: '' }]
    }));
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
      const txData: Omit<LedgerTransaction, 'id' | 'createdAt'> = {
        accountId: form.accountId,
        date: form.date,
        payee: form.payee,
        amount: Number(form.amount),
        categoryId: isSplit || isTransfer ? null : (form.categoryId || null),
        isSplit,
        memo: form.memo || null,
        tags: [],
        status: form.status,
        transferAccountId: isTransfer ? form.transferAccountId : undefined,
      };
      
      const txId = dialog.editing?.id || crypto.randomUUID();
      
      if (dialog.editing) {
        await db.ledgerTransactions.update(txId, txData);
        if (dialog.editingSplits) {
          for (const s of dialog.editingSplits) {
            await db.ledgerSplits.delete(s.id);
          }
        }
      } else {
        await db.ledgerTransactions.add({
          id: txId,
          ...txData,
          createdAt: new Date().toISOString(),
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
          });
        }
      }
      
      await queryClient.invalidateQueries({ queryKey: ['ledgerTransactions'] });
      await queryClient.invalidateQueries({ queryKey: ['ledgerSplits'] });
      
      clearDraft();
      setDialog({ open: false });
      toast({ title: dialog.editing ? 'Transaction updated' : 'Transaction added' });
    } catch (e: any) {
      toast({ title: 'Error saving transaction', description: e.message, variant: 'destructive' });
    }
  }

// ... skipped down to UI ...
  return (
    <div className="p-6 space-y-5 h-full flex flex-col">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Ledger</h1>
          <p className="text-muted-foreground text-sm">All transactions across your accounts</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href="/import">Import Transactions</Link>
          </Button>
          <Button onClick={openNew} size="sm">
            <Plus className="h-4 w-4 mr-1" /> Add Transaction
          </Button>
        </div>
      </div>

      {selectedAccount && selectedAccount.type !== 'Expenses' && (
        <div className="bg-muted/40 border p-4 rounded-lg flex justify-between items-center shadow-sm">
          <div>
            <p className="text-xs text-muted-foreground uppercase font-bold tracking-wider mb-0.5">Total Account Value</p>
            <h2 className="text-xl font-bold">
              {formatCurrency(
                (selectedAccount.balances?.['CAD'] || 0) + (selectedAccount.balances?.['USD'] || 0),
                selectedAccount.currency
              )}
            </h2>
          </div>
        </div>
      )}

      <div className="space-y-3 bg-card p-3 rounded-lg border shadow-sm">
        <div className="flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              placeholder="Search payee or memo..." 
              className="pl-8 h-9 text-sm" 
              value={searchTerm} 
              onChange={(e) => { setSearchTerm(e.target.value); setPage(0); }} 
            />
          </div>
          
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
            <PopoverContent className="w-[200px] p-0" align="start">
              <Command>
                <CommandInput placeholder="Search categories..." />
                <CommandList>
                  <CommandEmpty>No category found.</CommandEmpty>
                  <CommandGroup className="max-h-[300px] overflow-y-auto">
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
                    {sortedCategoriesForDropdown.map((c) => (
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
            <PopoverContent className="w-[200px] p-0" align="start">
              <Command>
                <CommandInput placeholder="Search payees..." />
                <CommandList>
                  <CommandEmpty>No payee found.</CommandEmpty>
                  <CommandGroup className="max-h-[300px] overflow-y-auto">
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
            {(startDate || endDate || minAmount || maxAmount || statusFilter !== 'all' || memoSearch) && (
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
                setCategoryFilter('all');
                setPayeeFilter('all');
                setStartDate('');
                setEndDate('');
                setMinAmount('');
                setMaxAmount('');
                setStatusFilter('all');
                setMemoSearch('');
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
                  <SelectItem value="cleared">Cleared</SelectItem>
                  <SelectItem value="reconciled">Reconciled</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
      </div>

      {isFiltered && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-emerald-50/50 dark:bg-emerald-950/10 border border-emerald-100 dark:border-emerald-900/50 p-3 rounded-lg shadow-sm">
            <p className="text-[10px] text-emerald-800 dark:text-emerald-400 font-bold uppercase tracking-wider">Filtered Inflow</p>
            <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 font-mono mt-1">
              {Object.entries(filteredInflow).map(([ccy, val]) => (
                <div key={ccy}>{formatCurrency(val, ccy as any)}</div>
              ))}
              {Object.keys(filteredInflow).length === 0 && <div>{formatCurrency(0, 'CAD')}</div>}
            </div>
          </div>
          <div className="bg-rose-50/50 dark:bg-rose-950/10 border border-rose-100 dark:border-rose-900/50 p-3 rounded-lg shadow-sm">
            <p className="text-[10px] text-rose-800 dark:text-rose-400 font-bold uppercase tracking-wider">Filtered Outflow</p>
            <div className="text-sm font-bold text-rose-600 dark:text-rose-400 font-mono mt-1">
              {Object.entries(filteredOutflow).map(([ccy, val]) => (
                <div key={ccy}>{formatCurrency(val, ccy as any)}</div>
              ))}
              {Object.keys(filteredOutflow).length === 0 && <div>{formatCurrency(0, 'CAD')}</div>}
            </div>
          </div>
          <div className="bg-blue-50/50 dark:bg-blue-950/10 border border-blue-100 dark:border-blue-900/50 p-3 rounded-lg shadow-sm">
            <p className="text-[10px] text-blue-800 dark:text-blue-400 font-bold uppercase tracking-wider">Filtered Net Change</p>
            <div className="text-sm font-bold text-blue-600 dark:text-blue-400 font-mono mt-1">
              {Object.entries(subTotals).map(([ccy, val]) => (
                <div key={ccy}>{formatCurrency(val, ccy as any)}</div>
              ))}
              {Object.keys(subTotals).length === 0 && <div>{formatCurrency(0, 'CAD')}</div>}
            </div>
          </div>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filteredTx.length)} of {filteredTx.length}</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Previous</Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages - 1} onClick={() => setPage(p => p + 1)}>Next</Button>
          </div>
        </div>
      )}

      <div className="flex-1 max-h-[calc(100vh-250px)] overflow-auto border rounded-lg bg-card relative">
        <table className="w-full text-sm text-left relative">
          <thead className="bg-muted/95 backdrop-blur supports-[backdrop-filter]:bg-muted/50 sticky top-0 z-20 shadow-sm text-muted-foreground font-medium">
            <tr>
              <th className="px-4 py-3 cursor-pointer hover:bg-muted select-none group" onClick={() => handleSort('date')}>
                <div className="flex items-center gap-1">
                  Date
                  {sortCol === 'date' ? (
                    sortDir === 'asc' ? <ChevronUp className="h-3.5 w-3.5 text-primary" /> : <ChevronDown className="h-3.5 w-3.5 text-primary" />
                  ) : (
                    <ArrowUpDown className="h-3.5 w-3.5 opacity-0 group-hover:opacity-50" />
                  )}
                </div>
              </th>
              <th className="px-4 py-3 cursor-pointer hover:bg-muted select-none group" onClick={() => handleSort('account')}>
                <div className="flex items-center gap-1">
                  Account
                  {sortCol === 'account' ? (
                    sortDir === 'asc' ? <ChevronUp className="h-3.5 w-3.5 text-primary" /> : <ChevronDown className="h-3.5 w-3.5 text-primary" />
                  ) : (
                    <ArrowUpDown className="h-3.5 w-3.5 opacity-0 group-hover:opacity-50" />
                  )}
                </div>
              </th>
              <th className="px-4 py-3 cursor-pointer hover:bg-muted select-none group" onClick={() => handleSort('payee')}>
                <div className="flex items-center gap-1">
                  Payee
                  {sortCol === 'payee' ? (
                    sortDir === 'asc' ? <ChevronUp className="h-3.5 w-3.5 text-primary" /> : <ChevronDown className="h-3.5 w-3.5 text-primary" />
                  ) : (
                    <ArrowUpDown className="h-3.5 w-3.5 opacity-0 group-hover:opacity-50" />
                  )}
                </div>
              </th>
              <th className="px-4 py-3 cursor-pointer hover:bg-muted select-none group" onClick={() => handleSort('category')}>
                <div className="flex items-center gap-1">
                  Category
                  {sortCol === 'category' ? (
                    sortDir === 'asc' ? <ChevronUp className="h-3.5 w-3.5 text-primary" /> : <ChevronDown className="h-3.5 w-3.5 text-primary" />
                  ) : (
                    <ArrowUpDown className="h-3.5 w-3.5 opacity-0 group-hover:opacity-50" />
                  )}
                </div>
              </th>
              <th className="px-4 py-3 text-right cursor-pointer hover:bg-muted select-none group" onClick={() => handleSort('amount')}>
                <div className="flex items-center justify-end gap-1">
                  Amount
                  {sortCol === 'amount' ? (
                    sortDir === 'asc' ? <ChevronUp className="h-3.5 w-3.5 text-primary" /> : <ChevronDown className="h-3.5 w-3.5 text-primary" />
                  ) : (
                    <ArrowUpDown className="h-3.5 w-3.5 opacity-0 group-hover:opacity-50" />
                  )}
                </div>
              </th>
              <th className="px-4 py-3 text-right w-16"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {paginatedTx.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-16 text-center text-muted-foreground">
                  <ReceiptText className="h-8 w-8 mx-auto mb-2 opacity-40" />
                  No transactions found.
                </td>
              </tr>
            ) : paginatedTx.map(t => {
              const acc = accMap.get(t.accountId);
              const isExpense = t.amount < 0;
              let catDisplay = '';
              if (t.isSplit) {
                catDisplay = 'Split';
              } else if (t.transferAccountId) {
                const trAcc = accMap.get(t.transferAccountId);
                catDisplay = `Transfer ${isExpense ? 'to' : 'from'} ${trAcc?.name || 'Unknown'}`;
              } else if (t.categoryId) {
                const c = catMap.get(t.categoryId);
                catDisplay = c ? (c.group === c.name ? c.name : `${c.group}:${c.name}`) : 'Uncategorized';
              } else {
                catDisplay = 'Uncategorized';
              }

              return (
                <tr key={t.id} className="hover:bg-muted/30 transition-colors group">
                  <td className="px-4 py-3 whitespace-nowrap">{t.date}</td>
                  <td className="px-4 py-3">{acc?.name || 'Unknown'}</td>
                  <td className="px-4 py-3 font-medium">
                    {t.payee}
                    {t.memo && <div className="text-xs text-muted-foreground font-normal mt-0.5">{t.memo}</div>}
                  </td>
                  <td className="px-4 py-3">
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
                  <td className={`px-4 py-3 text-right font-medium ${isExpense ? '' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {formatCurrency(t.amount, acc?.currency || 'CAD')}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => {
                          if ((t as any).isSplitItem) {
                             const parent = transactions.find(x => x.id === (t as any).originalTransactionId);
                             if (parent) openEdit(parent);
                          } else {
                             openEdit(t);
                          }
                        }}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => remove(t)}>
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

      <Dialog open={dialog.open} onOpenChange={o => setDialog({ open: o })}>
        <DialogContent className=" max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{dialog.editing ? 'Edit Transaction' : 'New Transaction'}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-4">
            <div className="space-y-2">
              <Label>Account</Label>
              <Select value={form.accountId} onValueChange={v => setForm(f => ({ ...f, accountId: v }))}>
                <SelectTrigger><SelectValue placeholder="Select account" /></SelectTrigger>
                <SelectContent>
                  {bankingAccounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Date</Label>
              <Input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
            </div>
            <div className="space-y-2 col-span-2">
              <Label>Payee</Label>
              <Input value={form.payee} onChange={e => setForm(f => ({ ...f, payee: e.target.value }))} placeholder="Who or what is this transaction for?" />
            </div>
            
            <div className="space-y-2">
              <Label>Category</Label>
              <Select value={form.categoryId} onValueChange={v => setForm(f => ({ ...f, categoryId: v }))}>
                <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="split">➗ Split Transaction...</SelectItem>
                  <SelectItem value="transfer">🔄 Transfer to/from...</SelectItem>
                  <div className="my-2 border-t" />
                  {(categories || []).map(c => <SelectItem key={c.id} value={c.id}>{c.group === c.name ? c.name : `${c.group}:${c.name}`}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Amount (Negative for expenses)</Label>
              <MathInput 
                value={form.amount} 
                onValueChange={(val) => setForm(f => ({ ...f, amount: val }))} 
                placeholder="-50.00 or 10+15"
              />
              <p className="text-[10px] text-muted-foreground">Tip: You can use math operators like 10+15</p>
            </div>

            {form.categoryId === 'transfer' && (
              <div className="space-y-2 col-span-2 bg-muted/50 p-3 rounded-md border border-border/50">
                <Label>Transfer Account</Label>
                <Select value={form.transferAccountId} onValueChange={v => setForm(f => ({ ...f, transferAccountId: v }))}>
                  <SelectTrigger><SelectValue placeholder="Select destination account" /></SelectTrigger>
                  <SelectContent>
                    {(accounts || []).filter(a => a.id !== form.accountId).map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}

            {form.categoryId === 'split' && (
              <div className="space-y-4 col-span-2 bg-muted/30 p-4 rounded-md border border-border/50">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold">Splits</h4>
                  <span className="text-xs text-muted-foreground">
                    Remaining: {formatCurrency(form.amount - form.splits.reduce((s, split) => s + (split.amount || 0), 0))}
                  </span>
                </div>
                {form.splits.map((split, i) => (
                  <div key={i} className="flex gap-2 items-start">
                    <div className="flex-1 space-y-1">
                      <Select value={split.categoryId} onValueChange={v => updateSplit(i, 'categoryId', v)}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Category" /></SelectTrigger>
                        <SelectContent>
                          {(categories || []).map(c => <SelectItem key={c.id} value={c.id}>{c.group === c.name ? c.name : `${c.group}:${c.name}`}</SelectItem>)}
                        </SelectContent>
                      </Select>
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
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog({ open: false })}>Cancel</Button>
            <Button onClick={save}>Save Transaction</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
