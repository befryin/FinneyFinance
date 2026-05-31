import { useState, useRef } from 'react';
import { db } from '@/lib/db';
import { exportToCSV } from '@/lib/csvUtils';
import { Download, GripVertical, Check, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { useAccounts, useSecurities, useTransactionTypes } from '../hooks/useFinanceData';
import { cn } from '@/lib/utils';

const DEFAULT_COLUMNS = [
  { key: 'date', label: 'Date' },
  { key: 'account', label: 'Account Name' },
  { key: 'type', label: 'Transaction Type' },
  { key: 'ticker', label: 'Ticker' },
  { key: 'securityName', label: 'Security Name' },
  { key: 'shares', label: 'Shares' },
  { key: 'price', label: 'Price' },
  { key: 'amount', label: 'Amount' },
  { key: 'balance', label: 'Balance' },
  { key: 'balanceUSD', label: 'Balance (USD)' },
  { key: 'commission', label: 'Commission' },
  { key: 'currency', label: 'Currency' },
  { key: 'classification', label: 'Classification' },
  { key: 'taxYear', label: 'Tax Year' },
  { key: 'notes', label: 'Notes' },
];

export default function ExportPage() {
  const { toast } = useToast();
  const [accountFilter, setAccountFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [exporting, setExporting] = useState(false);

  const [columns, setColumns] = useState<{key: string, label: string, selected: boolean}[]>(() => {
    const saved = localStorage.getItem('finney_export_columns');
    if (saved) {
      try { 
        const parsed = JSON.parse(saved); 
        const existingKeys = new Set(parsed.map((c: any) => c.key));
        const missing = DEFAULT_COLUMNS.filter(c => !existingKeys.has(c.key)).map(c => ({...c, selected: false}));
        return [...parsed, ...missing];
      } catch (e) {}
    }
    return DEFAULT_COLUMNS.map(c => ({...c, selected: true}));
  });

  const dragItem = useRef<number | null>(null);
  const dragOverItem = useRef<number | null>(null);

  function handleSort() {
    if (dragItem.current !== null && dragOverItem.current !== null && dragItem.current !== dragOverItem.current) {
      setColumns(prev => {
        const next = [...prev];
        const draggedItemContent = next.splice(dragItem.current!, 1)[0];
        next.splice(dragOverItem.current!, 0, draggedItemContent);
        return next;
      });
    }
    dragItem.current = null;
    dragOverItem.current = null;
  }

  function saveLayout() {
    localStorage.setItem('finney_export_columns', JSON.stringify(columns));
    toast({ title: 'Export layout saved' });
  }

  const accounts = useAccounts().data || [];
  const securities = useSecurities().data || [];
  const txTypes = useTransactionTypes().data || [];

  const secMap = new Map((securities || []).map(s => [s.id, s]));
  const acctMap = new Map((accounts || []).map(a => [a.id, a]));
  const typeMap = new Map((txTypes || []).map(t => [t.name.toLowerCase(), t]));

  function toggleCol(index: number) {
    setColumns(prev => {
      const next = [...prev];
      next[index].selected = !next[index].selected;
      return next;
    });
  }

  async function getProcessedRows(limit?: number) {
    let allTxs = (await db.transactions.orderBy('date').toArray()) as import('@/lib/db').Transaction[];
    if (accountFilter !== 'all') allTxs = allTxs.filter(t => t.accountId === accountFilter);

    const rows: Record<string, unknown>[] = [];
    const txsByAccount = new Map<string, typeof allTxs>();
    for (const t of allTxs) {
      if (!txsByAccount.has(t.accountId)) txsByAccount.set(t.accountId, []);
      txsByAccount.get(t.accountId)!.push(t);
    }

    for (const [, accTxs] of txsByAccount.entries()) {
      const chronologicalTxs = [...accTxs].sort((a, b) => {
        const dateDiff = a.date.localeCompare(b.date);
        if (dateDiff !== 0) return dateDiff;
        const order = (t: import('@/lib/db').Transaction) => {
          const type = t.type.toLowerCase();
          if (['deposit', 'contribution', 'transfer in', 'dividend', 'interest', 'return of capital', 'capital gain distribution', 'cash', 'stock lending'].includes(type)) return 0;
          if (type === 'sell') return 1;
          if (type === 'currency_conversion' || type === 'currency conversion') return 2;
          if (['buy', 'reinvested dividend'].includes(type)) return 3;
          if (['withdrawal', 'transfer out', 'fee', 'tax'].includes(type)) return 4;
          
          const tDef = typeMap.get(type);
          if (tDef) {
            if (tDef.cashImpact === 'increase') return 0;
            if (tDef.cashImpact === 'decrease') return 4;
          }
          return 5;
        };
        return order(a) - order(b);
      });

      let balances: Record<string, number> = {};
      for (const t of chronologicalTxs) {
        let amt = Math.abs(t.amount || 0);
        let c = Math.abs(t.commission || 0);
        const type = t.type.toLowerCase();
        
        if (balances[t.currency] === undefined) balances[t.currency] = 0;
        
        const tDef = typeMap.get(type);
        if (type === 'currency_conversion' || type === 'currency conversion') {
          balances[t.currency] -= (amt + c);
          if (t.targetCurrency) {
            if (balances[t.targetCurrency] === undefined) balances[t.targetCurrency] = 0;
            balances[t.targetCurrency] += Math.abs(t.targetAmount || 0);
          }
        } else if (tDef) {
          if (tDef.cashImpact === 'increase') {
            balances[t.currency] += (amt - c);
          } else if (tDef.cashImpact === 'decrease') {
            balances[t.currency] -= (amt + c);
          } else {
            balances[t.currency] -= c;
          }
        }


        if (startDate && t.date < startDate) continue;
        if (endDate && t.date > endDate) continue;

        const sec = t.securityId ? secMap.get(t.securityId) : null;
        const acct = acctMap.get(t.accountId);
        
        rows.push({
          date: t.date.split('T')[0],
          account: acct?.name || '',
          type: t.type,
          symbol: sec?.symbol || '',
          securityName: sec?.name || '',
          shares: t.shares ?? '',
          price: t.price ?? '',
          amount: t.amount,
          balance: balances[t.currency] ? balances[t.currency].toFixed(2) : (t.currency ? '0.00' : ''),
          balanceUSD: balances['USD'] ? balances['USD'].toFixed(2) : (t.currency === 'USD' ? '0.00' : ''),
          commission: t.commission ?? '',
          currency: t.currency,
          classification: t.distributionClassification || '',
          taxYear: t.taxYear ?? '',
          notes: t.notes || '',
        });
      }
    }

    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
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

  const [preview, setPreview] = useState<Record<string, unknown>[]>([]);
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
          <div className="grid grid-cols-3 gap-3">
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
              <Label>Start Date</Label>
              <Input type="date" data-testid="input-export-start" value={startDate} onChange={e => setStartDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>End Date</Label>
              <Input type="date" data-testid="input-export-end" value={endDate} onChange={e => setEndDate(e.target.value)} />
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm">Columns to Include (Drag to reorder)</h2>
            <div className="flex items-center gap-4">
              <div className="flex gap-2">
                <button className="text-xs text-primary hover:underline" onClick={() => setColumns(prev => prev.map(c => ({...c, selected: true})))}>Select all</button>
                <span className="text-muted-foreground text-xs">·</span>
                <button className="text-xs text-primary hover:underline" onClick={() => setColumns(prev => prev.map(c => ({...c, selected: false})))}>Clear</button>
              </div>
              <Button variant="secondary" size="sm" onClick={saveLayout} className="h-7 text-xs">
                <Save className="h-3.5 w-3.5 mr-1" /> Save Layout
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
            {columns.map((col, index) => (
              <div
                key={col.key}
                draggable
                onDragStart={() => (dragItem.current = index)}
                onDragEnter={() => (dragOverItem.current = index)}
                onDragEnd={handleSort}
                onDragOver={(e) => e.preventDefault()}
                className={cn('flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-colors cursor-move bg-card', col.selected ? 'border-primary bg-primary/5 text-foreground' : 'border-border text-muted-foreground hover:border-primary/40')}
              >
                <GripVertical className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                <button
                  onClick={() => toggleCol(index)}
                  className="flex flex-1 items-center gap-2 text-left"
                >
                  <div className={cn('w-4 h-4 rounded flex items-center justify-center flex-shrink-0', col.selected ? 'bg-primary text-primary-foreground' : 'border border-border')}>
                    {col.selected && <Check className="h-2.5 w-2.5" />}
                  </div>
                  <span className="truncate">{col.label}</span>
                </button>
              </div>
            ))}
          </div>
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
