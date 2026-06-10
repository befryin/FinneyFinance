import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports } from '../hooks/useFinanceData';
import { useFormDraft } from '../hooks/useFormDraft';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useMemo, useEffect, useCallback } from 'react';
import { db, type LedgerTransaction, type LedgerSplit } from '@/lib/db';
import { formatCurrency } from '@/lib/csvUtils';
import { Plus, Pencil, Trash2, ReceiptText, ArrowRightLeft, Search, Filter, ChevronDown, ChevronUp, ArrowUpDown, SlidersHorizontal, X, Check, ChevronsUpDown, Copy, Undo2, Download } from 'lucide-react';
import { Link } from 'wouter';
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
import { cn } from '@/lib/utils';
import { Checkbox } from '@/components/ui/checkbox';
import { SearchableSelect } from '@/components/SearchableSelect';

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
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [payeeOpen, setPayeeOpen] = useState(false);
  const [addAnother, setAddAnother] = useState(false);
  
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

  // Sorting
  const [sortCol, setSortCol] = useState<'date' | 'account' | 'payee' | 'category' | 'amount'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Bulk Edit selection and form states
  const [selectedTxIds, setSelectedTxIds] = useState<Set<string>>(new Set());
  const [bulkFields, setBulkFields] = useState({ date: false, payee: false, category: false });
  const [bulkValues, setBulkValues] = useState({ date: '', payee: '', categoryId: '' });
  const [bulkCategoryOpen, setBulkCategoryOpen] = useState(false);
  const [bulkPayeeOpen, setBulkPayeeOpen] = useState(false);
  const [bulkPayeeSearch, setBulkPayeeSearch] = useState('');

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

  const filteredTx = useMemo(() => {
    let res = [...(transactions || [])];
    
    // Apply filters
    if (yearFilter !== 'all') {
      res = res.filter(t => t.date.startsWith(yearFilter));
    }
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
      
      if (sortCol !== 'date') {
        return new Date(b.date).getTime() - new Date(a.date).getTime();
      }
      return 0;
    });
    
    return res;
  }, [transactions, accountFilter, categoryFilter, payeeFilter, yearFilter, searchTerm, startDate, endDate, minAmount, maxAmount, statusFilter, memoSearch, sortCol, sortDir, accMap, catMap]);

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
    return !!(searchTerm || accountFilter !== 'all' || categoryFilter !== 'all' || payeeFilter !== 'all' || yearFilter !== 'all' || startDate || endDate || minAmount || maxAmount || statusFilter !== 'all' || memoSearch);
  }, [searchTerm, accountFilter, categoryFilter, payeeFilter, yearFilter, startDate, endDate, minAmount, maxAmount, statusFilter, memoSearch]);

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

  const toggleSelectAll = useCallback(() => {
    const allFilteredIds = filteredTx.map(t => t.id);
    const isAllSelected = allFilteredIds.length > 0 && allFilteredIds.every(id => selectedTxIds.has(id));
    
    setSelectedTxIds(prev => {
      const next = new Set(prev);
      if (isAllSelected) {
        allFilteredIds.forEach(id => next.delete(id));
      } else {
        allFilteredIds.forEach(id => next.add(id));
      }
      return next;
    });
  }, [filteredTx, selectedTxIds]);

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
      setBulkFields({ date: false, payee: false, category: false });
      setBulkValues({ date: '', payee: '', categoryId: '' });
    } catch (err: any) {
      console.error("Bulk update failed:", err);
      toast({ title: 'Failed to bulk update transactions', description: err.message, variant: 'destructive' });
    }
  };

  function openNew() {
    const sortedTxs = [...transactions].sort((a, b) => {
      const dateCompare = b.date.localeCompare(a.date);
      if (dateCompare !== 0) return dateCompare;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
    const mostRecent = sortedTxs[0];

    if (mostRecent) {
      const txSplits = splits.filter(s => s.transactionId === mostRecent.id);
      setForm({
        accountId: accountFilter !== 'all' ? accountFilter : mostRecent.accountId,
        date: mostRecent.date,
        payee: mostRecent.payee,
        amount: mostRecent.amount,
        categoryId: mostRecent.isSplit ? 'split' : (mostRecent.transferAccountId ? 'transfer' : (mostRecent.categoryId || '')),
        transferAccountId: mostRecent.transferAccountId || '',
        memo: mostRecent.memo || '',
        status: mostRecent.status || 'cleared',
        splits: txSplits.map(s => ({ categoryId: s.categoryId, amount: s.amount, memo: s.memo || '', accountId: s.accountId || undefined }))
      });
    } else {
      setForm({ ...defaultTxForm, accountId: accountFilter !== 'all' ? accountFilter : (bankingAccounts[0]?.id || '') });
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
      splits: txSplits.map(s => ({ categoryId: s.categoryId, amount: s.amount, memo: s.memo || '' })),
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
          splits: isSplit ? form.splits.map(s => ({ id: '', transactionId: txId, categoryId: s.categoryId, amount: s.amount, memo: s.memo })) : undefined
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

  return (
    <div className="p-6 space-y-5 h-full flex flex-col">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-baseline gap-3">
            <h1 className="text-2xl font-bold">Ledger</h1>
            {selectedAccount && (
              <span className="text-sm font-semibold text-muted-foreground bg-muted px-2.5 py-1 rounded-md border">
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
        <div className="flex gap-2">
          {lastMutation && (
            <Button size="sm" variant="outline" onClick={handleUndo} className="border-amber-500 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/20 flex items-center gap-1.5">
              <Undo2 className="h-3.5 w-3.5" />
              Undo Last ({lastMutation.type})
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const expensesToExport = filteredTx.filter(t => t.amount < 0);
              exportCSV(expensesToExport, categories, accounts);
            }}
            disabled={filteredTx.length === 0}
            className="flex items-center gap-1.5"
          >
            <Download className="h-3.5 w-3.5" /> Export Expenses CSV
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href="/import">Import Transactions</Link>
          </Button>
          <Button onClick={openNew} size="sm">
            <Plus className="h-4 w-4 mr-1" /> Add Transaction
          </Button>
        </div>
      </div>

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
                setYearFilter('all');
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
                    options={uniquePayees.map(p => ({ value: p, label: p }))}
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
                    options={[
                      { value: 'uncategorized', label: 'Uncategorized (Clear)' },
                      ...sortedCategoriesForDropdown.map(c => ({
                        value: c.id,
                        label: c.group === c.name ? c.name : `${c.group}:${c.name}`
                      }))
                    ]}
                    value={bulkValues.categoryId}
                    onValueChange={v => setBulkValues(prev => ({ ...prev, categoryId: v }))}
                    placeholder="Select category..."
                  />
                </div>
              )}
            </div>
            
            <Button 
              size="sm" 
              className="h-8" 
              onClick={handleBulkUpdate}
              disabled={
                filteredTx.filter(t => selectedTxIds.has(t.id)).length === 0 ||
                (!bulkFields.date && !bulkFields.payee && !bulkFields.category)
              }
            >
              Apply Changes
            </Button>
          </div>
        </div>
      )}

      {/* Summary Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
        <div className="h-full overflow-auto custom-scrollbar" style={{ maxHeight: "calc(100vh - 380px)" }}>
          <table className="w-full text-sm relative">
            <thead className="sticky top-0 bg-muted/95 backdrop-blur-xs z-10">
              <tr className="border-b border-border text-xs font-semibold text-muted-foreground text-left">
                <th className="px-4 py-3 text-center w-28">Actions</th>
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Account</th>
                <th className="px-4 py-3 text-left">Payee / Memo</th>
                <th className="px-4 py-3 text-left">Category</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right w-16">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {paginatedTx.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-muted-foreground">No transactions found</td>
                </tr>
              )}
              {paginatedTx.map(t => {
                const acc = accMap.get(t.accountId);
                const cat = catMap.get(t.categoryId || '');
                const catDisplay = cat ? (cat.group === cat.name ? cat.name : `${cat.group}:${cat.name}`) : 'uncategorized';
                
                const isExpense = t.amount < 0;

                return (
                  <tr key={t.id} className="hover:bg-muted/30 transition-colors group">
                    <td className="px-4 py-3 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <Checkbox 
                          checked={selectedTxIds.has(t.id)} 
                          onCheckedChange={() => toggleSelect(t.id)}
                          aria-label="Select row"
                        />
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
                    </td>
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
                    <td className={cn("px-4 py-3 text-right font-mono font-semibold", isExpense ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400")}>
                      {isExpense ? '' : '+'}{formatCurrency(t.amount, acc?.currency || 'CAD')}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive opacity-0 group-hover:opacity-100 transition-opacity" onClick={() => remove(t)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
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

      {/* Add / Edit Dialog */}
      <Dialog open={dialog.open} onOpenChange={o => setDialog({ open: o })}>
        <DialogContent className="max-w-[500px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{dialog.editing ? 'Edit Transaction' : 'New Transaction'}</DialogTitle>
          </DialogHeader>

          {/* Account Context Visual Highlight Block */}
          <div className="bg-purple-500/10 dark:bg-purple-500/20 border-2 border-purple-500/30 p-3.5 rounded-lg space-y-1.5 -mx-1 mt-1">
            <Label className="text-purple-700 dark:text-purple-400 font-bold text-xs uppercase tracking-wider">Account</Label>
            <Select value={form.accountId} onValueChange={v => setForm(f => ({ ...f, accountId: v }))}>
              <SelectTrigger className="font-semibold text-foreground bg-background border-purple-500/30">
                <SelectValue placeholder="Select account" />
              </SelectTrigger>
              <SelectContent>
                {bankingAccounts.map(a => <SelectItem key={a.id} value={a.id} className="font-semibold">{a.name} ({a.currency})</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-4 py-4">
            <div className="space-y-2 col-span-2">
              <Label>Payee</Label>
              <SearchableSelect
                options={uniquePayees.map(p => ({ value: p, label: p }))}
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
              <Label>Amount (Negative for expenses)</Label>
              <MathInput 
                value={form.amount} 
                onValueChange={(val) => setForm(f => ({ ...f, amount: val }))} 
                placeholder="-50.00 or 10+15"
              />
              <p className="text-[10px] text-muted-foreground">Tip: You can use math operators like 10+15</p>
            </div>

            <div className="space-y-2 col-span-2">
              <Label>Category</Label>
              <SearchableSelect
                options={[
                  { value: 'split', label: '➗ Split Transaction...' },
                  { value: 'transfer', label: '🔄 Transfer to/from...' },
                  ...sortedCategoriesForDropdown.map(c => ({
                    value: c.id,
                    label: c.group === c.name ? c.name : `${c.group}:${c.name}`
                  }))
                ]}
                value={form.categoryId}
                onValueChange={v => setForm(f => ({ ...f, categoryId: v }))}
                placeholder="Select category..."
                searchPlaceholder="Search categories..."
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
                  <div key={i} className="flex gap-2 items-start">
                    <div className="flex-1 space-y-1">
                      <SearchableSelect
                        options={sortedCategoriesForDropdown.map(c => ({
                          value: c.id,
                          label: c.group === c.name ? c.name : `${c.group}:${c.name}`
                        }))}
                        value={split.categoryId}
                        onValueChange={v => updateSplit(i, 'categoryId', v)}
                        placeholder="Select category..."
                        searchPlaceholder="Search categories..."
                        className="h-8 text-xs py-0"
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
          <DialogFooter className="flex items-center justify-between sm:justify-between w-full border-t pt-4">
            <div className="flex items-center gap-2">
              <Checkbox id="ledger-add-another" checked={addAnother} onCheckedChange={(checked) => setAddAnother(!!checked)} />
              <Label htmlFor="ledger-add-another" className="text-xs text-muted-foreground select-none cursor-pointer">Add another after saving</Label>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setDialog({ open: false })}>Cancel</Button>
              <Button onClick={save}>Save Transaction</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
