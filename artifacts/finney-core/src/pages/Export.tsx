import { useState, useRef, useEffect } from 'react';
import { exportToCSV } from '@/lib/csvUtils';
import { DateRangePreset, DATE_RANGE_PRESETS, getDateRangeFromPreset } from '@/lib/dateUtils';
import { calculateRunningBalances, sortTransactionsChronologically, getChronologicalOrder } from '@workspace/finance-logic';
import { Download, GripVertical, Plus, X, Save, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '../contexts/AuthContext';
import { useAccounts, useSecurities, useTransactionTypes, useTransactions } from '../hooks/useFinanceData';
import { cn } from '@/lib/utils';

const DEFAULT_COLUMNS = [
  { key: 'date', label: 'Date' },
  { key: 'account', label: 'Account Name' },
  { key: 'type', label: 'Transaction Type' },
  { key: 'ticker', label: 'Ticker' },
  { key: 'securityName', label: 'Security Name' },
  { key: 'shares', label: 'Shares' },
  { key: 'price', label: 'Price' },
  { key: 'amount', label: 'Gross Amount' },
  { key: 'commission', label: 'Commission' },
  { key: 'netAmount', label: 'Net Amount' },
  { key: 'balance', label: 'Balance' },
  { key: 'balanceUSD', label: 'Balance (USD)' },
  { key: 'currency', label: 'Currency' },
  { key: 'classification', label: 'Classification' },
  { key: 'taxYear', label: 'Tax Year' },
  { key: 'notes', label: 'Notes' },
];

export default function ExportPage() {
  const { toast } = useToast();
  const [accountFilter, setAccountFilter] = useState('all');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [exporting, setExporting] = useState(false);
  const [preview, setPreview] = useState<Record<string, unknown>[]>([]);

  const handlePresetChange = (preset: DateRangePreset) => {
    setDatePreset(preset);
    if (preset !== 'custom') {
      const range = getDateRangeFromPreset(preset);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
    }
  };

  const { user } = useAuth();
  const [columns, setColumns] = useState<{key: string, label: string, selected: boolean}[]>(DEFAULT_COLUMNS.map(c => ({...c, selected: true})));

  useEffect(() => {
    if (!user) return;
    const userKey = `finney_${user.id}_export_columns`;
    const saved = localStorage.getItem(userKey) || localStorage.getItem('finney_export_columns');
    if (saved) {
      try { 
        const parsed = JSON.parse(saved); 
        const existingKeys = new Set(parsed.map((c: any) => c.key));
        const missing = DEFAULT_COLUMNS.filter(c => !existingKeys.has(c.key)).map(c => ({...c, selected: false}));
        setColumns([...parsed, ...missing]);
        if (!localStorage.getItem(userKey)) {
          localStorage.setItem(userKey, saved);
        }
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
    localStorage.setItem(`finney_${user.id}_export_columns`, JSON.stringify(columns));
    toast({ title: 'Export layout saved' });
  }

  const accountsQuery = useAccounts();
  const securitiesQuery = useSecurities();
  const txTypesQuery = useTransactionTypes();
  const allTransactionsQuery = useTransactions('all');

  const accounts = accountsQuery.data || [];
  const securities = securitiesQuery.data || [];
  const txTypes = txTypesQuery.data || [];
  const allTransactions = allTransactionsQuery.data || [];

  const isLoading = accountsQuery.isLoading || securitiesQuery.isLoading || txTypesQuery.isLoading || allTransactionsQuery.isLoading;

  const secMap = new Map((securities || []).map(s => [s.id, s]));
  const acctMap = new Map((accounts || []).map(a => [a.id, a]));
  const typeMap = new Map((txTypes || []).map(t => [t.name.toLowerCase(), t]));

  if (isLoading) {
    return (
      <div className="p-6 flex flex-col items-center justify-center min-h-[300px] space-y-4">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">Loading transaction and portfolio data...</p>
      </div>
    );
  }



  async function getProcessedRows(limit?: number) {
    let allTxs = [...allTransactions] as import('@/lib/db').Transaction[];
    if (accountFilter !== 'all') allTxs = allTxs.filter(t => t.accountId === accountFilter);

    const rows: Record<string, unknown>[] = [];
    const txsByAccount = new Map<string, typeof allTxs>();
    for (const t of allTxs) {
      if (!txsByAccount.has(t.accountId)) txsByAccount.set(t.accountId, []);
      txsByAccount.get(t.accountId)!.push(t);
    }

    for (const [, accTxs] of txsByAccount.entries()) {
      const chronologicalTxs = sortTransactionsChronologically(accTxs as any, typeMap as any);

      let balances: Record<string, number> = {};
      for (const t of chronologicalTxs) {
        balances = calculateRunningBalances([t as any], typeMap as any, balances);


        if (startDate && t.date < startDate) continue;
        if (endDate && t.date > endDate) continue;

        const sec = t.securityId ? secMap.get(t.securityId) : null;
        const acct = acctMap.get(t.accountId);
        
        // Calculate Gross Amount and Net Amount dynamically for Buy/Sell transactions
        const typeLower = t.type.toLowerCase();
        const c = Math.abs(t.commission || 0);
        const hasSharesAndPrice = t.shares && ((t as any).pricePerShare != null || t.price != null);
        const amt = (hasSharesAndPrice && (typeLower === 'buy' || typeLower === 'sell'))
          ? Math.abs(t.shares! * ((t as any).pricePerShare != null ? (t as any).pricePerShare : t.price!)!)
          : Math.abs(t.amount || 0);
        let net = amt;
        const tDef = typeMap.get(typeLower);
        if (tDef) {
          if (tDef.cashImpact === 'decrease') net = amt + c;
          else if (tDef.cashImpact === 'increase') net = amt - c;
          else net = c;
        } else {
          // Fallback matching balances.ts
          if (['deposit', 'contribution', 'transfer in', 'dividend', 'interest', 'capital gain distribution', 'cash', 'return of capital', 'stock lending'].includes(typeLower)) {
            net = amt - c;
          } else if (['withdrawal', 'transfer out', 'fee', 'tax', 'buy', 'reinvested dividend'].includes(typeLower)) {
            net = amt + c;
          } else if (typeLower === 'sell') {
            net = amt - c;
          }
        }
        
        const cashImpactSign = (tDef?.cashImpact === 'decrease' || tDef?.cashImpact === 'none' || (!tDef && ['withdrawal', 'transfer out', 'fee', 'tax', 'buy', 'reinvested dividend'].includes(typeLower))) ? -1 : 1;
        const netAmountVal = cashImpactSign * net;
        
        rows.push({
          date: t.date.split('T')[0],
          account: acct?.name || '',
          type: t.type,
          ticker: sec?.symbol || '',
          securityName: sec?.name || '',
          shares: t.shares ?? '',
          price: (t as any).pricePerShare ?? t.price ?? '',
          amount: (hasSharesAndPrice && (typeLower === 'buy' || typeLower === 'sell'))
            ? (t.shares! * ((t as any).pricePerShare != null ? (t as any).pricePerShare : t.price!)!)
            : t.amount,
          commission: t.commission ?? '',
          netAmount: netAmountVal.toFixed(2),
          balance: acct ? (balances[acct.currency] ? balances[acct.currency].toFixed(2) : '0.00') : '',
          balanceUSD: acct?.isMultiCurrency && acct.secondaryCurrency ? (balances[acct.secondaryCurrency] ? balances[acct.secondaryCurrency].toFixed(2) : '0.00') : '',
          currency: t.currency,
          classification: t.distributionClassification || '',
          taxYear: t.taxYear ?? '',
          notes: (t as any).description ?? t.notes ?? '',
          _tx: t,
        });
      }
    }

    rows.sort((a, b) => {
      const txA = (a as any)._tx;
      const txB = (b as any)._tx;
      const dateDiff = txA.date.localeCompare(txB.date);
      if (dateDiff !== 0) return dateDiff;
      
      const cmpType = getChronologicalOrder(txA, typeMap as any) - getChronologicalOrder(txB, typeMap as any);
      if (cmpType !== 0) return cmpType;
      
      return txA.id.localeCompare(txB.id);
    });
    if (limit) return rows.slice(0, limit);
    return rows;
  }

  async function doExport() {
    setExporting(true);
    try {
      const rows = await getProcessedRows();
      const cols = columns.filter(c => c.selected).map(c => c.key);
      exportToCSV(rows, cols, `finney-transactions-${new Date().toISOString().split('T')[0]}.csv`);
      toast({ title: `Exported ${rows.length} transactions` });
    } finally {
      setExporting(false);
    }
  }

  async function loadPreview() {
    const rows = await getProcessedRows(5);
    setPreview(rows);
  }

  const activeCols = columns.filter(c => c.selected);

  return (
    <div className="p-6 space-y-6 ">
      <div>
        <h1 className="text-2xl font-bold">Export Transactions</h1>
        <p className="text-muted-foreground text-sm">Export your transaction history to CSV</p>
      </div>

      <div className="grid grid-cols-1 gap-6">
        <div className="space-y-4">
          <h2 className="font-semibold text-sm">Filters</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1.5">
              <Label>Account</Label>
              <Select value={accountFilter} onValueChange={setAccountFilter}>
                <SelectTrigger data-testid="select-export-account"><SelectValue placeholder="All Accounts" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Accounts</SelectItem>
                  {(accounts || []).map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Date Range</Label>
              <Select value={datePreset} onValueChange={(val: DateRangePreset) => handlePresetChange(val)}>
                <SelectTrigger data-testid="select-export-date-preset">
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
                data-testid="input-export-start"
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
                data-testid="input-export-end"
                value={endDate}
                onChange={e => {
                  setEndDate(e.target.value);
                  setDatePreset('custom');
                }}
              />
            </div>
          </div>
        </div>

        <div className="space-y-4 bg-card border border-border/80 rounded-xl p-5 shadow-sm transition-all hover:border-border">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/60">
            <div>
              <h2 className="font-semibold text-sm flex items-center gap-2 text-card-foreground">
                Configure Export Fields
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Drag to reorder active columns, click fields to add/remove. Numbered badges indicate final CSV column sequence.
              </p>
            </div>
            <div className="flex items-center gap-3 self-end sm:self-auto">
              <div className="flex gap-2.5">
                <button 
                  className="text-xs text-primary/80 hover:text-primary transition-colors hover:underline font-medium" 
                  onClick={() => setColumns(prev => prev.map(c => ({...c, selected: true})))}
                >
                  Select all
                </button>
                <span className="text-muted-foreground/40 text-xs">|</span>
                <button 
                  className="text-xs text-muted-foreground hover:text-foreground transition-colors hover:underline font-medium" 
                  onClick={() => setColumns(prev => prev.map(c => ({...c, selected: false})))}
                >
                  Clear
                </button>
              </div>
              <Button variant="outline" size="sm" onClick={saveLayout} className="h-8 text-xs px-3 shadow-sm border-border/60">
                <Save className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" /> Save Layout
              </Button>
            </div>
          </div>

          <div className="space-y-2.5">
            <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              Active Columns ({activeCols.length})
            </span>
            {activeCols.length === 0 ? (
              <div className="border border-dashed border-border rounded-lg p-6 text-center text-sm text-muted-foreground bg-muted/5">
                No columns selected. Click available fields below to add them to the CSV.
              </div>
            ) : (
              <div className="flex flex-wrap gap-2 p-1">
                {activeCols.map((col, idx) => (
                  <div
                    key={col.key}
                    draggable
                    onDragStart={() => (dragItemKey.current = col.key)}
                    onDragEnter={() => (dragOverItemKey.current = col.key)}
                    onDragEnd={handleSort}
                    onDragOver={(e) => e.preventDefault()}
                    className={cn(
                      "flex items-center gap-1.5 pl-2.5 pr-2 py-1.5 rounded-full border text-xs font-medium bg-gradient-to-b from-card to-muted/10 border-primary/20 text-foreground shadow-sm cursor-move select-none transition-all duration-200",
                      "hover:border-primary/50 hover:shadow hover:-translate-y-0.5 active:scale-95"
                    )}
                  >
                    <GripVertical className="h-3.5 w-3.5 text-muted-foreground/60 hover:text-primary transition-colors flex-shrink-0" />
                    <span className="flex items-center justify-center h-4 min-w-4 px-1 rounded-full bg-primary text-[10px] font-bold text-primary-foreground leading-none">
                      {idx + 1}
                    </span>
                    <span className="truncate max-w-[150px]">{col.label}</span>
                    <button
                      onClick={() => deselectCol(col.key)}
                      className="h-4 w-4 rounded-full flex items-center justify-center hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors ml-0.5"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {columns.filter(c => !c.selected).length > 0 && (
            <div className="space-y-2.5 pt-3 border-t border-border/40">
              <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Available Fields ({columns.filter(c => !c.selected).length})
              </span>
              <div className="flex flex-wrap gap-2">
                {columns.filter(c => !c.selected).map((col) => (
                  <button
                    key={col.key}
                    onClick={() => selectCol(col.key)}
                    className={cn(
                      "flex items-center gap-1 px-3 py-1.5 rounded-full border border-dashed border-border text-xs text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-primary/5 bg-transparent transition-all duration-200 hover:-translate-y-0.5 active:scale-95"
                    )}
                  >
                    <Plus className="h-3 w-3 text-muted-foreground/50 hover:text-primary transition-colors" />
                    <span>{col.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm">Preview (first 5 rows)</h2>
            <Button variant="outline" size="sm" onClick={loadPreview} data-testid="button-preview-export">Load Preview</Button>
          </div>
          {preview.length > 0 && activeCols.length > 0 && (
            <div className="rounded-lg border border-border overflow-x-auto">
              <table className="text-xs w-full">
                <thead className="bg-muted/50">
                  <tr>
                    {activeCols.map(c => (
                      <th key={c.key} className="text-left px-3 py-2 font-medium text-muted-foreground whitespace-nowrap">{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.map((row, i) => (
                    <tr key={i} className="border-t border-border">
                      {activeCols.map(c => (
                        <td key={c.key} className="px-3 py-1.5 whitespace-nowrap">{String(row[c.key] ?? '')}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <Button onClick={doExport} disabled={exporting || activeCols.length === 0} className="w-fit" data-testid="button-download-csv">
          <Download className="h-4 w-4 mr-2" />
          {exporting ? 'Exporting...' : 'Download CSV'}
        </Button>
      </div>
    </div>
  );
}
