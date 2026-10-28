import { useState, useMemo, useEffect, useRef } from 'react';
import { db } from '@/lib/db';
import { exportCSV, exportQIF, exportOFX } from '@/lib/exportUtils';
import { DateRangePreset, DATE_RANGE_PRESETS, getDateRangeFromPreset } from '@/lib/dateUtils';
import { Download, FileSpreadsheet, FileCode2, GripVertical, Plus, X, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports } from '../hooks/useFinanceData';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

const DEFAULT_EXPENSE_COLUMNS = [
  { key: 'date', label: 'Date' },
  { key: 'account', label: 'Account Name' },
  { key: 'payee', label: 'Payee' },
  { key: 'amount', label: 'Amount' },
  { key: 'category', label: 'Category' },
  { key: 'memo', label: 'Memo' },
  { key: 'status', label: 'Status' }
];

export default function ExpenseExport() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [selectedAccountId, setSelectedAccountId] = useState('all');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [flipSign, setFlipSign] = useState<boolean>(() => {
    return localStorage.getItem('finney_expense_export_flip_sign') === 'true';
  });
  const [columns, setColumns] = useState<{key: string, label: string, selected: boolean}[]>(
    DEFAULT_EXPENSE_COLUMNS.map(c => ({...c, selected: true}))
  );

  useEffect(() => {
    localStorage.setItem('finney_expense_export_flip_sign', String(flipSign));
  }, [flipSign]);

  const handlePresetChange = (preset: DateRangePreset) => {
    setDatePreset(preset);
    if (preset !== 'custom') {
      const range = getDateRangeFromPreset(preset);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
    }
  };

  useEffect(() => {
    if (!user) return;
    const userKey = `finney_${user.id}_expense_export_columns`;
    const saved = localStorage.getItem(userKey) || localStorage.getItem('finney_expense_export_columns');
    if (saved) {
      try { 
        const parsed = JSON.parse(saved); 
        const existingKeys = new Set(parsed.map((c: any) => c.key));
        const missing = DEFAULT_EXPENSE_COLUMNS.filter(c => !existingKeys.has(c.key)).map(c => ({...c, selected: false}));
        setColumns([...parsed, ...missing]);
      } catch (e) {}
    }
  }, [user]);

  const dragItemKey = useRef<string | null>(null);
  const dragOverItemKey = useRef<string | null>(null);

  function handleSort() {
    if (dragItemKey.current !== null && dragOverItemKey.current !== null && dragItemKey.current !== dragOverItemKey.current) {
      setColumns(prev => {
        const next = [...prev];
        const dragIdx = next.findIndex(c => c.key === dragItemKey.current);
        const overIdx = next.findIndex(c => c.key === dragOverItemKey.current);
        if (dragIdx !== -1 && overIdx !== -1) {
          const draggedItemContent = next.splice(dragIdx, 1)[0];
          next.splice(overIdx, 0, draggedItemContent);
        }
        return next;
      });
    }
    dragItemKey.current = null;
    dragOverItemKey.current = null;
  }

  function selectCol(key: string) {
    setColumns(prev => {
      const index = prev.findIndex(c => c.key === key);
      if (index === -1) return prev;
      const next = [...prev];
      const col = { ...next[index], selected: true };
      next.splice(index, 1);
      
      const lastSelectedIndex = next.map(c => c.selected).lastIndexOf(true);
      next.splice(lastSelectedIndex + 1, 0, col);
      return next;
    });
  }

  function deselectCol(key: string) {
    setColumns(prev => {
      return prev.map(c => c.key === key ? { ...c, selected: false } : c);
    });
  }

  function saveLayout() {
    if (!user) return;
    localStorage.setItem(`finney_${user.id}_expense_export_columns`, JSON.stringify(columns));
    toast({ title: 'Export layout saved' });
  }

  const accounts = useAccounts().data || [];
  const categories = useCategories().data || [];
  const transactions = useLedgerTransactions().data || [];

  const bankingAccounts = useMemo(() => {
    return (accounts || []).filter(a => ['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'].includes(a.type as string));
  }, [accounts]);

  const filteredTransactions = useMemo(() => {
    if (!transactions) return [];
    let list = transactions;
    if (selectedAccountId !== 'all') {
      list = list.filter(t => t.accountId === selectedAccountId);
    }
    if (startDate) {
      list = list.filter(t => t.date >= startDate);
    }
    if (endDate) {
      list = list.filter(t => t.date <= endDate);
    }
    return list;
  }, [transactions, selectedAccountId, startDate, endDate]);

  function doExport(format: 'CSV' | 'QIF' | 'OFX') {
    if (!filteredTransactions || !categories || !accounts) return;

    const txsToExport = filteredTransactions;
    const acct = selectedAccountId !== 'all' ? bankingAccounts.find(a => a.id === selectedAccountId) : undefined;
    const signNotice = flipSign ? ' (signs flipped)' : '';

    if (format === 'CSV') {
      const activeCols = columns.filter(c => c.selected).map(c => c.key);
      exportCSV(txsToExport, categories, acct || bankingAccounts, activeCols, { flipSign });
      toast({ title: `Exported ${txsToExport.length} transactions as CSV${signNotice}` });
    } else if (format === 'QIF' && acct) {
      exportQIF(txsToExport, categories, acct, { flipSign });
      toast({ title: `Exported ${txsToExport.length} transactions as QIF${signNotice}` });
    } else if (format === 'OFX' && acct) {
      exportOFX(txsToExport, acct, { flipSign });
      toast({ title: `Exported ${txsToExport.length} transactions as OFX${signNotice}` });
    }
  }

  return (
    <div className="p-6 space-y-6 ">
      <div>
        <h1 className="text-2xl font-bold">Export Everyday Transactions</h1>
        <p className="text-muted-foreground text-sm">Download your ledger data in CSV, QIF, or OFX formats.</p>
      </div>

      <Card>
        <CardContent className="p-6 space-y-6">
          <div className="space-y-4">
            <h2 className="font-semibold text-sm">Filters</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="space-y-1.5">
                <Label>Account</Label>
                <Select value={selectedAccountId} onValueChange={setSelectedAccountId}>
                  <SelectTrigger data-testid="select-expense-export-account">
                    <SelectValue placeholder="All Accounts" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Accounts</SelectItem>
                    {bankingAccounts.map(a => (
                      <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Date Range</Label>
                <Select value={datePreset} onValueChange={(val: DateRangePreset) => handlePresetChange(val)}>
                  <SelectTrigger data-testid="select-expense-export-date-preset">
                    <SelectValue placeholder="All Time" />
                  </SelectTrigger>
                  <SelectContent>
                    {DATE_RANGE_PRESETS.map(p => (
                      <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Start Date</Label>
                <Input
                  type="date"
                  data-testid="input-expense-export-start"
                  value={startDate}
                  onChange={e => {
                    setStartDate(e.target.value);
                    setDatePreset('custom');
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label>End Date</Label>
                <Input
                  type="date"
                  data-testid="input-expense-export-end"
                  value={endDate}
                  onChange={e => {
                    setEndDate(e.target.value);
                    setDatePreset('custom');
                  }}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {filteredTransactions.length} transaction{filteredTransactions.length === 1 ? '' : 's'} matching current filters.
              {selectedAccountId === 'all' && ' (Note: QIF and OFX formats require exporting a single account at a time.)'}
            </p>
          </div>

          {/* Amount Sign Flip Setting */}
          <div className="flex items-center justify-between p-3.5 rounded-xl border bg-muted/20">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Label htmlFor="flip-sign-toggle" className="text-sm font-medium cursor-pointer">
                  Flip amount signs (+ / -)
                </Label>
                {flipSign && (
                  <Badge variant="secondary" className="text-[10px] py-0 px-1.5 h-4 bg-primary/10 text-primary border-primary/20">
                    Flipping signs
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Inverts amount signs in the exported file (e.g. expenses become positive numbers, income becomes negative).
              </p>
            </div>
            <Switch
              id="flip-sign-toggle"
              data-testid="toggle-flip-sign"
              checked={flipSign}
              onCheckedChange={setFlipSign}
            />
          </div>

          {/* Column Configuration Section */}
          <div className="space-y-4 bg-muted/5 border border-border/60 rounded-xl p-5 shadow-sm transition-all hover:border-border/80 animate-in fade-in duration-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/40">
              <div>
                <h3 className="font-semibold text-sm flex items-center gap-2 text-card-foreground">
                  Configure CSV Export Columns
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Drag to reorder columns, click fields to add/remove. Numbered badges show final CSV sequence.
                </p>
              </div>
              <div className="flex items-center gap-3 self-end sm:self-auto">
                <div className="flex gap-2">
                  <button 
                    type="button"
                    className="text-xs text-primary/80 hover:text-primary transition-colors hover:underline font-medium bg-transparent border-0 p-0 cursor-pointer" 
                    onClick={() => setColumns(prev => prev.map(c => ({...c, selected: true})))}
                  >
                    Select all
                  </button>
                  <span className="text-muted-foreground/40 text-xs">|</span>
                  <button 
                    type="button"
                    className="text-xs text-muted-foreground hover:text-foreground transition-colors hover:underline font-medium bg-transparent border-0 p-0 cursor-pointer" 
                    onClick={() => setColumns(prev => prev.map(c => ({...c, selected: false})))}
                  >
                    Clear
                  </button>
                </div>
                <Button variant="outline" size="sm" onClick={saveLayout} className="h-7 text-xs px-2 border-border/60 shadow-sm">
                  <Save className="h-3.5 w-3.5 mr-1 text-muted-foreground" /> Save Layout
                </Button>
              </div>
            </div>

            {/* Active Columns */}
            <div className="space-y-2">
              <span className="text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                Active Columns ({columns.filter(c => c.selected).length})
              </span>
              {columns.filter(c => c.selected).length === 0 ? (
                <div className="border border-dashed border-border rounded-lg p-5 text-center text-xs text-muted-foreground bg-muted/5">
                  No columns selected. Click available fields below to add them to the CSV.
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5 p-0.5">
                  {columns.filter(c => c.selected).map((col, idx) => (
                    <div
                      key={col.key}
                      draggable
                      onDragStart={() => (dragItemKey.current = col.key)}
                      onDragEnter={() => (dragOverItemKey.current = col.key)}
                      onDragEnd={handleSort}
                      onDragOver={(e) => e.preventDefault()}
                      className={cn(
                        "flex items-center gap-1 pl-2 pr-1.5 py-1 rounded-full border text-[11px] font-medium bg-gradient-to-b from-card to-muted/15 border-primary/20 text-foreground shadow-sm cursor-move select-none transition-all duration-200",
                        "hover:border-primary/50 hover:shadow active:scale-95"
                      )}
                    >
                      <GripVertical className="h-3 w-3 text-muted-foreground/60 hover:text-primary transition-colors flex-shrink-0" />
                      <span className="flex items-center justify-center h-3.5 min-w-[14px] px-0.5 rounded-full bg-primary text-[9px] font-bold text-primary-foreground leading-none">
                        {idx + 1}
                      </span>
                      <span className="truncate max-w-[120px]">{col.label}</span>
                      <button
                        type="button"
                        onClick={() => deselectCol(col.key)}
                        className="h-3.5 w-3.5 rounded-full flex items-center justify-center hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors ml-0.5"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Available Columns */}
            {columns.filter(c => !c.selected).length > 0 && (
              <div className="space-y-2 pt-2 border-t border-border/40">
                <span className="text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                  Available Fields ({columns.filter(c => !c.selected).length})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {columns.filter(c => !c.selected).map((col) => (
                    <button
                      key={col.key}
                      type="button"
                      onClick={() => selectCol(col.key)}
                      className={cn(
                        "flex items-center gap-0.5 px-2.5 py-1 rounded-full border border-dashed border-border text-[11px] text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-primary/5 bg-transparent transition-all duration-200 active:scale-95"
                      )}
                    >
                      <Plus className="h-2.5 w-2.5 text-muted-foreground/50 hover:text-primary transition-colors" />
                      <span>{col.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t">
            <div className="space-y-3 text-center p-4 border rounded-lg bg-muted/20 animate-in slide-in-from-bottom-2 duration-300">
              <div className="w-12 h-12 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
                <FileSpreadsheet className="h-6 w-6 animate-pulse" />
              </div>
              <h3 className="font-semibold text-sm">CSV Format</h3>
              <p className="text-xs text-muted-foreground">Standard comma-separated values. Best for Excel or Google Sheets.</p>
              <Button onClick={() => doExport('CSV')} className="w-full" disabled={filteredTransactions.length === 0 || columns.filter(c => c.selected).length === 0}>
                <Download className="h-4 w-4 mr-2" /> Export CSV
              </Button>
            </div>

            <div className="space-y-3 text-center p-4 border rounded-lg bg-muted/20 animate-in slide-in-from-bottom-2 duration-300 delay-75">
              <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
                <FileCode2 className="h-6 w-6" />
              </div>
              <h3 className="font-semibold text-sm">QIF Format</h3>
              <p className="text-xs text-muted-foreground">Quicken Interchange Format. Broadly supported by finance apps.</p>
              <Button onClick={() => doExport('QIF')} className="w-full" disabled={selectedAccountId === 'all' || filteredTransactions.length === 0}>
                <Download className="h-4 w-4 mr-2" /> Export QIF
              </Button>
            </div>

            <div className="space-y-3 text-center p-4 border rounded-lg bg-muted/20 animate-in slide-in-from-bottom-2 duration-300 delay-150">
              <div className="w-12 h-12 bg-purple-100 text-purple-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
                <FileCode2 className="h-6 w-6" />
              </div>
              <h3 className="font-semibold text-sm">OFX Format</h3>
              <p className="text-xs text-muted-foreground">Open Financial Exchange. The standard format for bank statements.</p>
              <Button onClick={() => doExport('OFX')} className="w-full" disabled={selectedAccountId === 'all' || filteredTransactions.length === 0}>
                <Download className="h-4 w-4 mr-2" /> Export OFX
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
