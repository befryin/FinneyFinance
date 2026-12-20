import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useCdsTaxBreakdowns, useTransactionTypes } from '../hooks/useFinanceData';
import { calculateHoldings } from '@workspace/finance-logic';
import { useState, useMemo } from 'react';
import { db, type DistributionImport, type CdsTaxBreakdown } from '@/lib/db';
import { apiFetch, apiRawFetch } from '@/lib/api';
import { parseCSV } from '@/lib/csvUtils';
import * as XLSX from 'xlsx';
import { formatCurrency } from '@/lib/csvUtils';
import { Check, X, Upload, Globe, AlertCircle, Pencil, Save, Link2, Terminal, Cpu, FileText, RefreshCw, Play, CheckCircle2, Calculator } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

type Distribution = {
  symbol: string;
  ex_date?: string;
  pay_date?: string;
  per_unit: number;
  classifications: {
    eligible_div?: number;
    non_eligible_div?: number;
    capital_gains?: number;
    return_of_capital?: number;
    interest?: number;
    foreign_income?: number;
  };
};

type BreakdownDraft = {
  totalAmount: number;
  dividend: number;
  capitalGain: number;
  returnOfCapital: number;
  foreignIncome: number;
  otherIncome: number;
};

const CDS_BOX_NAMES: Record<string, string> = {
  '21': 'Capital Gains',
  '23': 'Actual Eligible Dividends',
  '24': 'Foreign Business Income',
  '25': 'Foreign Non-Business Income',
  '26': 'Other Income',
  '29': 'Other Income',
  '30': 'Capital Gains Eligible for Deduction',
  '31': 'Capital Gains Distributions',
  '33': 'Foreign Business Income Tax Paid',
  '34': 'Foreign Non-Business Income Tax Paid',
  '37': 'Interest from Canadian Sources',
  '38': 'Foreign Business Income Exempt',
  '39': 'Taxable Dividends (Other than Eligible)',
  '42': 'Return of Capital',
  '49': 'Actual Eligible Dividends (T3 Slip)',
  '50': 'Taxable Eligible Dividends (T3 Slip)',
  '51': 'Total Capital Gains'
};

export default function Distributions() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // CDS Parser states
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [pdfDirectory, setPdfDirectory] = useState<string>('');
  const [logs, setLogs] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [taxYearFilter, setTaxYearFilter] = useState('2025');
  const [applyingTicker, setApplyingTicker] = useState<string | null>(null);

  // Queries
  const accountsQuery = useAccounts();
  const holdingsQuery = useHoldings();
  const securitiesQuery = useSecurities();
  const cdsTaxBreakdownsQuery = useCdsTaxBreakdowns();
  const allTransactionsQuery = useTransactions('all');
  const txTypesQuery = useTransactionTypes();

  const accountsList = accountsQuery.data || [];
  const holdingsList = holdingsQuery.data || [];
  const securitiesList = securitiesQuery.data || [];
  const cdsList = cdsTaxBreakdownsQuery.data || [];
  const allTxList = allTransactionsQuery.data || [];
  const allTxTypes = txTypesQuery.data || [];

  // Set default selected account on load
  useMemo(() => {
    if (accountsList.length > 0 && !selectedAccountId) {
      const firstInvest = accountsList.find(a => ['RRSP', 'TFSA', 'RESP', 'Non-Registered', 'LIRA', 'FHSA'].includes(a.type));
      setSelectedAccountId(firstInvest?.id || accountsList[0].id);
    }
  }, [accountsList, selectedAccountId]);

  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [fetchUrl, setFetchUrl] = useState('');
  const [symbolHint, setSymbolHint] = useState('');
  const [provider, setProvider] = useState('ishares-ca');
  const [fetchYear, setFetchYear] = useState('2025');
  const [fetching, setFetching] = useState(false);
  const [fetchedPreview, setFetchedPreview] = useState<Distribution[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<BreakdownDraft>({ totalAmount: 0, dividend: 0, capitalGain: 0, returnOfCapital: 0, foreignIncome: 0, otherIncome: 0 });

  async function runCdsProcess() {
    if (!selectedAccountId) {
      toast({ title: 'Select an account first', variant: 'destructive' });
      return;
    }
    setIsProcessing(true);
    setLogs([]);
    try {
      const response = await apiRawFetch(`/finance/accounts/${selectedAccountId}/process-cds`, {
        method: 'POST',
        body: JSON.stringify({ pdfDirectory: pdfDirectory.trim() }),
      });

      if (!response.ok) {
        const errJson = await response.json();
        throw new Error(errJson.error || 'Failed to start parsing');
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('No stream reader available');

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const data = JSON.parse(line);
            if (data.status === 'processing') {
              setLogs(prev => [...prev, `[Processing] Parsing ${data.filename}...`]);
            } else if (data.status === 'completed') {
              setLogs(prev => [
                ...prev,
                `[Success] Extracted ${data.ticker} (${data.year}) from ${data.filename}.`
              ]);
            } else if (data.status === 'error') {
              setLogs(prev => [
                ...prev,
                `[Error] Failed parsing ${data.filename || ''}: ${data.error}`
              ]);
            } else if (data.status === 'done') {
              setLogs(prev => [...prev, `[Done] Completed processing all PDFs.`]);
            }
          } catch (e) {
            setLogs(prev => [...prev, line]);
          }
        }
      }
      
      queryClient.invalidateQueries({ queryKey: ['cdsTaxBreakdowns'] });
      toast({ title: 'CDS T3/T5 PDF processing completed!' });
    } catch (err: any) {
      toast({ title: 'Error processing PDFs: ' + err.message, variant: 'destructive' });
      setLogs(prev => [...prev, `[Exception] ${err.message}`]);
    } finally {
      setIsProcessing(false);
    }
  }

  async function applyCdsLedger(ticker: string, year: number) {
    if (!selectedAccountId) return;
    setApplyingTicker(ticker);
    try {
      const data = await apiFetch(`/finance/accounts/${selectedAccountId}/apply-cds-ledger`, {
        method: 'POST',
        body: JSON.stringify({ ticker, year }),
      });

      toast({
        title: 'Ledger updated successfully',
        description: `Created Return of Capital and Reinvested Capital Gain adjustments for ${ticker} (${data.sharesHeld.toFixed(2)} shares).`
      });

      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['holdings'] });
    } catch (err: any) {
      toast({ title: 'Error: ' + err.message, variant: 'destructive' });
    } finally {
      setApplyingTicker(null);
    }
  }

  const pending = useDistributionImports('pending').data || [];
  const approved = useDistributionImports('approved').data || [];
  const history = [...(approved || []), ...(useDistributionImports('rejected').data || [])]
    .sort((a, b) => new Date(b.importedAt).getTime() - new Date(a.importedAt).getTime());

  // Annual tax summary — group approved distributions by year + ticker
  const annualSummary = useMemo(() => {
    const map = new Map<string, {
      year: number; symbol: string;
      dividend: number; capitalGain: number; roc: number;
      foreignIncome: number; otherIncome: number; total: number; count: number;
    }>();
    for (const item of (approved || [])) {
      const year = parseInt(item.exDate.slice(0, 4));
      const key = `${year}|${item.symbol}`;
      const e = map.get(key) ?? { year, symbol: item.symbol, dividend: 0, capitalGain: 0, roc: 0, foreignIncome: 0, otherIncome: 0, total: 0, count: 0 };
      e.dividend += item.breakdown.dividend ?? 0;
      e.capitalGain += item.breakdown.capitalGain ?? 0;
      e.roc += item.breakdown.returnOfCapital ?? 0;
      e.foreignIncome += item.breakdown.foreignIncome ?? 0;
      e.otherIncome += item.breakdown.otherIncome ?? 0;
      e.total += item.totalAmount;
      e.count += 1;
      map.set(key, e);
    }
    return Array.from(map.values()).sort((a, b) => b.year - a.year || a.symbol.localeCompare(b.symbol));
  }, [approved]);

  async function approve(item: DistributionImport, silent = false) {
    const cleanSym = item.symbol.trim().toUpperCase();
    // Match by exact symbol first, then Canadian suffix/base symbol fallback (fixes broken where('ticker'))
    let sec = securitiesList.find(s => s.symbol.toUpperCase() === cleanSym) || null;
    if (!sec) {
      sec = await db.securities.where('symbol').equals(cleanSym).first();
    }
    if (!sec) {
      sec = securitiesList.find(s => s.symbol.split('.')[0].toUpperCase() === cleanSym.split('.')[0]) || null;
    }

    if (!sec) {
      if (!silent) {
        toast({ title: `Security ${item.symbol} not found`, description: 'Add the security first before approving its distribution.', variant: 'destructive' });
      }
      return;
    }

    const txTypeMap = new Map(allTxTypes.map(t => [t.name.toLowerCase(), t]));
    const exDateKey = (item.exDate || '').slice(0, 10);

    // Find every account holding shares of this security on the ex-date and multiply per-unit rates by ex-date shares
    const txs: any[] = [];
    const accountsWithShares: Array<{ accountId: string; shares: number; currency: string }> = [];

    for (const acct of accountsList) {
      const acctSecTxs = allTxList.filter(
        t => t.accountId === acct.id && t.securityId === sec!.id && (!exDateKey || (t.date || '').slice(0, 10) <= exDateKey),
      );
      if (acctSecTxs.length === 0) continue;
      const hList = calculateHoldings(acctSecTxs as any, acct.id, txTypeMap as any);
      const matchH = hList.find(h => h.securityId === sec!.id);
      if (matchH && matchH.shares > 0.0001) {
        accountsWithShares.push({ accountId: acct.id, shares: matchH.shares, currency: sec.currency || acct.currency || 'CAD' });
      }
    }

    // Fallback to current holdings table if historical ex-date transactions are missing
    if (accountsWithShares.length === 0) {
      const currentHoldings = holdingsList.filter(h => h.securityId === sec!.id && Number(h.shares) > 0.0001);
      for (const h of currentHoldings) {
        const acct = accountsList.find(a => a.id === h.accountId);
        accountsWithShares.push({ accountId: h.accountId, shares: Number(h.shares), currency: sec.currency || acct?.currency || 'CAD' });
      }
    }

    const bd = item.breakdown || {};
    for (const target of accountsWithShares) {
      const baseTx = {
        accountId: target.accountId,
        securityId: sec.id,
        date: item.exDate,
        currency: target.currency,
        approved: true,
        isManual: false,
        createdAt: new Date().toISOString(),
      };
      const mult = (perUnit: number) => Math.round(perUnit * target.shares * 10000) / 10000;

      if (bd.dividend) txs.push({ ...baseTx, id: crypto.randomUUID(), type: 'Dividend' as const, amount: mult(bd.dividend), description: `Distribution: Dividend (${target.shares.toFixed(4)} sh @ ${bd.dividend}/u)` });
      if (bd.returnOfCapital) txs.push({ ...baseTx, id: crypto.randomUUID(), type: 'Return of Capital' as const, amount: mult(bd.returnOfCapital), description: `Distribution: ROC (${target.shares.toFixed(4)} sh @ ${bd.returnOfCapital}/u)` });
      if (bd.capitalGain) txs.push({ ...baseTx, id: crypto.randomUUID(), type: 'Capital Gain Distribution' as const, amount: mult(bd.capitalGain), description: `Distribution: Capital Gain (${target.shares.toFixed(4)} sh @ ${bd.capitalGain}/u)` });
      if (bd.foreignIncome) txs.push({ ...baseTx, id: crypto.randomUUID(), type: 'Distribution' as const, amount: mult(bd.foreignIncome), description: `Distribution: Foreign Income (${target.shares.toFixed(4)} sh @ ${bd.foreignIncome}/u)` });
      if (bd.otherIncome) txs.push({ ...baseTx, id: crypto.randomUUID(), type: 'Distribution' as const, amount: mult(bd.otherIncome), description: `Distribution: Other Income (${target.shares.toFixed(4)} sh @ ${bd.otherIncome}/u)` });

      if (txs.length === 0 && item.totalAmount > 0) {
        txs.push({ ...baseTx, id: crypto.randomUUID(), type: 'Distribution' as const, amount: mult(item.totalAmount), description: `Distribution (${target.shares.toFixed(4)} sh @ ${item.totalAmount}/u)` });
      }
    }

    if (txs.length > 0) {
      await db.transactions.bulkAdd(txs);
    }
    await db.distributionImports.update(item.id, { status: 'approved' });
    queryClient.invalidateQueries({ queryKey: ['distributionImports'] });
    queryClient.invalidateQueries({ queryKey: ['transactions'] });
    queryClient.invalidateQueries({ queryKey: ['holdings'] });

    if (!silent) {
      toast({
        title: `Approved distribution for ${item.symbol}`,
        description: accountsWithShares.length > 0
          ? `Posted ${txs.length} transaction(s) across ${accountsWithShares.length} account(s).`
          : 'Marked approved (no shares held on ex-date).',
      });
    }
  }

  async function approveAll() {
    await Promise.all((pending || []).map(item => approve(item, true)));
    toast({ title: `Approved ${pending?.length || 0} distributions` });
  }

  async function reject(id: string) {
    await db.distributionImports.update(id, { status: 'rejected' });
    toast({ title: 'Distribution rejected' });
  }

  function startEdit(item: DistributionImport) {
    setEditingId(item.id);
    setEditDraft({
      totalAmount: item.totalAmount,
      dividend: item.breakdown.dividend ?? 0,
      capitalGain: item.breakdown.capitalGain ?? 0,
      returnOfCapital: item.breakdown.returnOfCapital ?? 0,
      foreignIncome: item.breakdown.foreignIncome ?? 0,
      otherIncome: item.breakdown.otherIncome ?? 0,
    });
  }

  async function saveEdit(id: string) {
    await db.distributionImports.update(id, {
      totalAmount: editDraft.totalAmount,
      breakdown: {
        dividend: editDraft.dividend || undefined,
        capitalGain: editDraft.capitalGain || undefined,
        returnOfCapital: editDraft.returnOfCapital || undefined,
        foreignIncome: editDraft.foreignIncome || undefined,
        otherIncome: editDraft.otherIncome || undefined,
      },
    });
    setEditingId(null);
    toast({ title: 'Distribution updated' });
  }

  async function handleFile(file: File) {
    setImporting(true);
    try {
      let rows: any[] = [];
      if (file.name.toLowerCase().endsWith('.xlsx') || file.name.toLowerCase().endsWith('.xls')) {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array' });
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        const rawJson = XLSX.utils.sheet_to_json(firstSheet, { header: 1 }) as any[][];
        
        let headerRowIdx = 0;
        for (let i = 0; i < Math.min(20, rawJson.length); i++) {
          const rowStr = (rawJson[i] || []).join(' ').toLowerCase();
          if (rowStr.includes('ticker') || rowStr.includes('symbol') || rowStr.includes('fund')) {
            headerRowIdx = i;
            break;
          }
        }
        
        const headers = rawJson[headerRowIdx] || [];
        for (let i = headerRowIdx + 1; i < rawJson.length; i++) {
          const row = rawJson[i];
          if (!row || row.length === 0) continue;
          const obj: any = {};
          headers.forEach((h: string, idx: number) => {
            if (h) obj[h.toString().trim()] = row[idx];
          });
          rows.push(obj);
        }
      } else {
        const parsed = await parseCSV(file);
        rows = parsed.rows;
      }

      const items: DistributionImport[] = rows.map(row => {
        const symbol = (row['Ticker'] || row['ticker'] || row['Symbol'] || row['symbol'] || row['Fund'] || '').toString().trim().toUpperCase();
        let exDateRaw = row['Ex Date'] || row['ex_date'] || row['Ex-Date'] || row['date'] || row['Record Date'] || '';
        if (typeof exDateRaw === 'number') {
           // Excel date number
           const date = new Date(Math.round((exDateRaw - 25569) * 86400 * 1000));
           exDateRaw = date.toISOString().split('T')[0];
        }
        const exDate = exDateRaw.toString();
        const payDate = row['Pay Date'] || row['pay_date'] || '';
        
        // Some files format amounts with $ or commas. Clean them up.
        const cleanNum = (v: any) => parseFloat(v?.toString().replace(/[$ ,]/g, '') || '0') || 0;
        
        const total = cleanNum(row['Total'] || row['total'] || row['Amount'] || row['amount'] || row['Cash Distribution']);
        const dividend = cleanNum(row['Dividend'] || row['dividend'] || row['Eligible Dividend']);
        const capitalGain = cleanNum(row['Capital Gain'] || row['capital_gain'] || row['CG'] || row['Capital Gains']);
        const roc = cleanNum(row['Return of Capital'] || row['ROC'] || row['roc']);
        const foreign = cleanNum(row['Foreign Income'] || row['foreign_income']);
        const other = cleanNum(row['Other'] || row['other'] || row['Interest']);
        
        return {
          id: crypto.randomUUID(), symbol, exDate, payDate: payDate || undefined,
          totalAmount: total || dividend + capitalGain + roc + foreign + other,
          breakdown: {
            dividend: dividend || undefined, capitalGain: capitalGain || undefined,
            returnOfCapital: roc || undefined, foreignIncome: foreign || undefined, otherIncome: other || undefined,
          },
          status: 'pending' as const, importedAt: new Date().toISOString(),
        };
      }).filter((i: any) => i.symbol && i.exDate);
      await db.distributionImports.bulkAdd(items);
      toast({ title: `Imported ${items.length} distribution records` });
    } catch (e) {
      toast({ title: 'Error parsing file: ' + (e as Error).message, variant: 'destructive' });
    } finally {
      setImporting(false);
    }
  }

  async function fetchFromUrl() {
    let url = fetchUrl.trim();
    if (!url) {
      if (provider === 'vanguard-ca') url = 'https://fund-docs.vanguard.com/ETF-Distribution-History.xlsx';
      else if (provider === 'bmo') url = `https://www.bmo.com/assets/pdfs/bmo-etfs-tax-distribution-history-${fetchYear}-en.xlsx`;
      else if (provider === 'ishares-ca') url = `https://www.blackrock.com/ca/investors/en/literature/tax-information/distribution-characteristics-${fetchYear}-en.xlsx`;
      else return;
    }
    setFetching(true);
    setFetchedPreview([]);
    try {
      const res = await apiRawFetch(`/proxy-file?url=${encodeURIComponent(url)}`);
      if (!res.ok) throw new Error(`Failed to fetch file (HTTP ${res.status})`);
      const blob = await res.blob();
      const file = new File([blob], "downloaded.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      await handleFile(file);
    } catch (e) {
      toast({
        title: 'Fetch failed',
        description: `Error: ${(e as Error).message}. ETF providers frequently block automated requests (HTTP 403) or change file locations (HTTP 404). Please download the distribution spreadsheet manually from the provider's portal and drop/upload the file below.`,
        variant: 'destructive',
      });
    } finally {
      setFetching(false);
    }
  }

  async function importFetched() {
    const items: DistributionImport[] = fetchedPreview.map(d => ({
      id: crypto.randomUUID(),
      symbol: d.symbol,
      exDate: d.ex_date || new Date().toISOString().split('T')[0]!,
      payDate: d.pay_date,
      totalAmount: d.per_unit,
      breakdown: {
        dividend: (d.classifications.eligible_div || 0) + (d.classifications.non_eligible_div || 0) || undefined,
        capitalGain: d.classifications.capital_gains || undefined,
        returnOfCapital: d.classifications.return_of_capital || undefined,
        foreignIncome: d.classifications.foreign_income || undefined,
        otherIncome: d.classifications.interest || undefined,
      },
      status: 'pending' as const,
      importedAt: new Date().toISOString(),
    }));
    await db.distributionImports.bulkAdd(items);
    setFetchedPreview([]);
    setFetchUrl('');
    toast({ title: `Added ${items.length} distribution(s) to pending review` });
  }

  const numInput = (label: string, field: keyof BreakdownDraft) => (
    <div>
      <p className="text-[10px] text-muted-foreground mb-0.5">{label}</p>
      <Input
        type="number" step="0.0001" min="0" className="h-6 text-xs num px-1.5 w-24"
        value={editDraft[field] || ''}
        onChange={e => setEditDraft(d => ({ ...d, [field]: parseFloat(e.target.value) || 0 }))}
      />
    </div>
  );

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Tax Breakdown Manager</h1>
        <p className="text-muted-foreground text-sm">Import, review, edit, and approve ETF tax breakdown distributions</p>
      </div>

      <Tabs defaultValue="pending">
        <TabsList>
          <TabsTrigger value="pending">
            Pending
            {(pending || []).length > 0 && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 text-xs font-semibold">{(pending || []).length}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="annual">Annual Summary</TabsTrigger>
          <TabsTrigger value="import">Import</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
          <TabsTrigger value="cds">CDS T3/T5 Parser</TabsTrigger>
        </TabsList>

        {/* ── Pending Approval ── */}
        <TabsContent value="pending" className="mt-4 space-y-4">
          {(pending || []).length === 0 ? (
            <div className="text-center py-16 text-muted-foreground">
              <Check className="h-8 w-8 mx-auto mb-3 opacity-40 text-emerald-500" />
              <p>No pending distributions to review</p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  Review and edit breakdown amounts before approving. ROC (return of capital) reduces your ACB.
                </p>
                <Button size="sm" onClick={approveAll}>
                  <Check className="h-3.5 w-3.5 mr-1" /> Approve All
                </Button>
              </div>
              <div className="rounded-lg border border-border overflow-x-auto">
                <table className="w-full text-sm min-w-[780px]">
                  <thead>
                    <tr className="bg-muted/50 border-b border-border">
                      <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground">Ticker</th>
                      <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground">Ex-Date</th>
                      <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Total/Unit</th>
                      <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Dividend</th>
                      <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Cap Gain</th>
                      <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">
                        <span className="text-amber-600">ROC ↓ACB</span>
                      </th>
                      <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Foreign</th>
                      <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Other</th>
                      <th className="px-3 py-2.5 text-xs font-medium text-muted-foreground text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(pending || []).map(item => (
                      editingId === item.id ? (
                        /* ── Inline Edit Row ── */
                        <tr key={item.id} className="border-b border-border bg-blue-50">
                          <td className="px-3 py-2 num font-semibold text-xs">{item.symbol}</td>
                          <td className="px-3 py-2 text-xs text-muted-foreground">{item.exDate}</td>
                          <td colSpan={6} className="px-3 py-2">
                            <div className="flex flex-wrap gap-3 items-end">
                              {numInput('Total/Unit', 'totalAmount')}
                              {numInput('Dividend', 'dividend')}
                              {numInput('Cap Gain', 'capitalGain')}
                              <div>
                                <p className="text-[10px] text-amber-600 font-medium mb-0.5">ROC ↓ACB</p>
                                <Input
                                  type="number" step="0.0001" min="0" className="h-6 text-xs num px-1.5 w-24 border-amber-300 focus:ring-amber-400"
                                  value={editDraft.returnOfCapital || ''}
                                  onChange={e => setEditDraft(d => ({ ...d, returnOfCapital: parseFloat(e.target.value) || 0 }))}
                                />
                              </div>
                              {numInput('Foreign', 'foreignIncome')}
                              {numInput('Other', 'otherIncome')}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right">
                            <div className="flex gap-1 justify-end">
                              <Button size="icon" variant="default" className="h-6 w-6" onClick={() => saveEdit(item.id)}>
                                <Save className="h-3 w-3" />
                              </Button>
                              <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setEditingId(null)}>
                                <X className="h-3 w-3" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        /* ── Normal Row ── */
                        <tr key={item.id} className="border-b border-border last:border-0 hover:bg-muted/20">
                          <td className="px-3 py-2 num font-semibold text-xs">{item.symbol}</td>
                          <td className="px-3 py-2 text-xs">{item.exDate}</td>
                          <td className="px-3 py-2 text-right text-xs font-semibold num">{formatCurrency(item.totalAmount)}</td>
                          <td className="px-3 py-2 text-right text-xs text-muted-foreground num">{item.breakdown.dividend ? formatCurrency(item.breakdown.dividend) : '—'}</td>
                          <td className="px-3 py-2 text-right text-xs text-muted-foreground num">{item.breakdown.capitalGain ? formatCurrency(item.breakdown.capitalGain) : '—'}</td>
                          <td className="px-3 py-2 text-right text-xs num">
                            {item.breakdown.returnOfCapital
                              ? <span className="text-amber-700 font-medium">{formatCurrency(item.breakdown.returnOfCapital)}</span>
                              : <span className="text-muted-foreground">—</span>}
                          </td>
                          <td className="px-3 py-2 text-right text-xs text-muted-foreground num">{item.breakdown.foreignIncome ? formatCurrency(item.breakdown.foreignIncome) : '—'}</td>
                          <td className="px-3 py-2 text-right text-xs text-muted-foreground num">{item.breakdown.otherIncome ? formatCurrency(item.breakdown.otherIncome) : '—'}</td>
                          <td className="px-3 py-2">
                            <div className="flex gap-1 justify-end">
                              <Button size="icon" variant="ghost" className="h-6 w-6 text-muted-foreground hover:text-foreground" onClick={() => startEdit(item)}>
                                <Pencil className="h-3 w-3" />
                              </Button>
                              <Button size="icon" variant="ghost" className="h-6 w-6 text-emerald-600 hover:text-emerald-700" onClick={() => approve(item)}>
                                <Check className="h-3.5 w-3.5" />
                              </Button>
                              <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive" onClick={() => reject(item.id)}>
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      )
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                <p className="text-xs text-amber-800 font-medium">About Return of Capital (ROC)</p>
                <p className="text-xs text-amber-700 mt-1">ROC distributions are not taxable in the year received, but they reduce your Adjusted Cost Base (ACB). A lower ACB increases your capital gain when you eventually sell. Approving a distribution with ROC records it as a transaction and reduces your ACB automatically.</p>
              </div>
            </>
          )}
        </TabsContent>

        {/* ── Annual Tax Summary ── */}
        <TabsContent value="annual" className="mt-4 space-y-4">
          <div>
            <p className="text-sm text-muted-foreground">
              Year-end tax breakdown of approved distributions — use this to prepare your T3/T5 slips and Schedule 3. ROC amounts reduce ACB.
            </p>
          </div>
          {annualSummary.length === 0 ? (
            <div className="text-center py-16 text-muted-foreground">
              <p>No approved distributions yet</p>
              <p className="text-xs mt-1">Approve pending distributions to see the annual breakdown here</p>
            </div>
          ) : (
            <>
              {/* Group by year */}
              {Array.from(new Set(annualSummary.map(r => r.year))).map(year => {
                const rows = annualSummary.filter(r => r.year === year);
                const totals = rows.reduce((acc, r) => ({
                  dividend: acc.dividend + r.dividend,
                  capitalGain: acc.capitalGain + r.capitalGain,
                  roc: acc.roc + r.roc,
                  foreignIncome: acc.foreignIncome + r.foreignIncome,
                  otherIncome: acc.otherIncome + r.otherIncome,
                  total: acc.total + r.total,
                }), { dividend: 0, capitalGain: 0, roc: 0, foreignIncome: 0, otherIncome: 0, total: 0 });

                return (
                  <div key={year} className="space-y-2">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-sm">{year} Tax Year</h3>
                      <span className="text-xs text-muted-foreground">{rows.length} security{rows.length !== 1 ? 'ies' : 'y'} · {rows.reduce((s, r) => s + r.count, 0)} distributions</span>
                    </div>
                    <div className="rounded-lg border border-border overflow-hidden">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-muted/50 border-b border-border">
                            <th className="text-left px-3 py-2 font-medium text-muted-foreground">Ticker</th>
                            <th className="text-right px-3 py-2 font-medium text-muted-foreground">Dividend</th>
                            <th className="text-right px-3 py-2 font-medium text-muted-foreground">Cap Gain</th>
                            <th className="text-right px-3 py-2 font-medium text-muted-foreground text-amber-600">ROC ↓ACB</th>
                            <th className="text-right px-3 py-2 font-medium text-muted-foreground">Foreign</th>
                            <th className="text-right px-3 py-2 font-medium text-muted-foreground">Other</th>
                            <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total Paid</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map(r => (
                            <tr key={r.symbol} className="border-b border-border last:border-0 hover:bg-muted/10">
                              <td className="px-3 py-1.5 font-semibold num">{r.symbol}</td>
                              <td className="px-3 py-1.5 text-right num text-muted-foreground">{r.dividend > 0 ? formatCurrency(r.dividend) : '—'}</td>
                              <td className="px-3 py-1.5 text-right num text-muted-foreground">{r.capitalGain > 0 ? formatCurrency(r.capitalGain) : '—'}</td>
                              <td className="px-3 py-1.5 text-right num">
                                {r.roc > 0
                                  ? <span className="text-amber-700 font-medium">{formatCurrency(r.roc)}</span>
                                  : <span className="text-muted-foreground">—</span>}
                              </td>
                              <td className="px-3 py-1.5 text-right num text-muted-foreground">{r.foreignIncome > 0 ? formatCurrency(r.foreignIncome) : '—'}</td>
                              <td className="px-3 py-1.5 text-right num text-muted-foreground">{r.otherIncome > 0 ? formatCurrency(r.otherIncome) : '—'}</td>
                              <td className="px-3 py-1.5 text-right num font-semibold">{formatCurrency(r.total)}</td>
                            </tr>
                          ))}
                          {/* Year totals row */}
                          <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                            <td className="px-3 py-2 text-xs">Total {year}</td>
                            <td className="px-3 py-2 text-right text-xs num">{totals.dividend > 0 ? formatCurrency(totals.dividend) : '—'}</td>
                            <td className="px-3 py-2 text-right text-xs num">{totals.capitalGain > 0 ? formatCurrency(totals.capitalGain) : '—'}</td>
                            <td className="px-3 py-2 text-right text-xs num">
                              {totals.roc > 0 ? <span className="text-amber-700">{formatCurrency(totals.roc)}</span> : '—'}
                            </td>
                            <td className="px-3 py-2 text-right text-xs num">{totals.foreignIncome > 0 ? formatCurrency(totals.foreignIncome) : '—'}</td>
                            <td className="px-3 py-2 text-right text-xs num">{totals.otherIncome > 0 ? formatCurrency(totals.otherIncome) : '—'}</td>
                            <td className="px-3 py-2 text-right text-xs num">{formatCurrency(totals.total)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </TabsContent>

        {/* ── Import ── */}
        <TabsContent value="import" className="mt-4 space-y-5">
          {/* Scraping Warning Banner */}
          <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-4 flex gap-3 text-sm text-amber-800">
            <AlertCircle className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h4 className="font-semibold text-amber-900">ETF Provider Fetch Notice</h4>
              <p className="text-xs text-amber-700 leading-relaxed">
                ETF providers (Vanguard, BMO, and BlackRock/iShares) frequently block automated scraper bots with security systems (like Cloudflare or Akamai) or update their distribution file URLs.
              </p>
              <p className="text-xs text-amber-700 font-medium">
                <strong>If automated fetch fails:</strong> Please download the distribution XLSX/CSV file manually from the provider's official tax center, then drag-and-drop or select it in the file upload area below.
              </p>
            </div>
          </div>

          {/* Quick Links to Tax Portals */}
          <div className="rounded-lg border border-border p-4 space-y-3 bg-muted/10">
            <h3 className="font-semibold text-sm flex items-center gap-1.5">
              <Link2 className="h-4 w-4 text-primary" /> Official ETF Provider Tax Centers
            </h3>
            <p className="text-xs text-muted-foreground font-normal">
              If automated fetching fails, you can download the annual tax breakdown spreadsheets directly from the providers below:
            </p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <a
                href="https://www.cdsinnovations.ca/"
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col p-3 rounded-lg border bg-card hover:bg-muted/30 transition-colors group text-center"
              >
                <span className="text-xs font-bold group-hover:text-primary transition-colors">CDS Innovations</span>
                <span className="text-[10px] text-muted-foreground mt-1 font-normal">Official CDS Tax Portal</span>
              </a>
              <a
                href="https://www.blackrock.com/ca/investors/en/literature/tax-information"
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col p-3 rounded-lg border bg-card hover:bg-muted/30 transition-colors group text-center"
              >
                <span className="text-xs font-bold group-hover:text-primary transition-colors">iShares Canada</span>
                <span className="text-[10px] text-muted-foreground mt-1 font-normal">Distribution Characteristics</span>
              </a>
              <a
                href="https://www.vanguard.ca/en/investor/resources-learning/tax-information"
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col p-3 rounded-lg border bg-card hover:bg-muted/30 transition-colors group text-center"
              >
                <span className="text-xs font-bold group-hover:text-primary transition-colors">Vanguard Canada</span>
                <span className="text-[10px] text-muted-foreground mt-1 font-normal">ETF Tax Breakdown Reports</span>
              </a>
              <a
                href="https://www.bmo.com/main/personal/investing/etfs/tax-information/"
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col p-3 rounded-lg border bg-card hover:bg-muted/30 transition-colors group text-center"
              >
                <span className="text-xs font-bold group-hover:text-primary transition-colors">BMO ETFs</span>
                <span className="text-[10px] text-muted-foreground mt-1 font-normal">BMO ETF Tax Breakdown Files</span>
              </a>
            </div>
          </div>

          {/* Fetch from URL */}
          <div className="rounded-lg border border-border p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-muted-foreground" />
              <h3 className="font-semibold text-sm">Fetch from ETF provider page</h3>
            </div>
            <div className="flex items-center gap-2 text-xs text-blue-600 bg-blue-50 rounded p-2">
              <Globe className="h-3.5 w-3.5 flex-shrink-0" />
              <span>Downloads static XLSX files directly from the provider.</span>
            </div>
            <div className="grid md:grid-cols-3 gap-3 items-end">
              <div>
                <Label className="text-xs">Provider</Label>
                <Select value={provider} onValueChange={setProvider}>
                  <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ishares-ca">iShares Canada</SelectItem>
                    <SelectItem value="bmo">BMO ETFs</SelectItem>
                    <SelectItem value="vanguard-ca">Vanguard Canada</SelectItem>
                    <SelectItem value="generic">Other / Generic</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Tax Year</Label>
                <Select value={fetchYear} onValueChange={setFetchYear}>
                  <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="2025">2025</SelectItem>
                    <SelectItem value="2024">2024</SelectItem>
                    <SelectItem value="2023">2023</SelectItem>
                    <SelectItem value="2022">2022</SelectItem>
                    <SelectItem value="2021">2021</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Or custom URL</Label>
                <Input placeholder="Leave blank to use default" className="h-8 text-sm" value={fetchUrl} onChange={e => setFetchUrl(e.target.value)} />
              </div>
            </div>
            <Button size="sm" onClick={fetchFromUrl} disabled={fetching}>
              {fetching ? 'Fetching…' : 'Fetch distributions'}
            </Button>
          </div>

          {/* Drag & Drop File Upload */}
          <div
            onDragOver={e => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files?.[0]) {
                await handleFile(e.dataTransfer.files[0]);
              }
            }}
            className={cn(
              'border-2 border-dashed rounded-xl p-12 text-center transition-all duration-200 cursor-pointer',
              dragging
                ? 'border-primary bg-primary/5 scale-[0.99] shadow-sm'
                : 'border-border hover:border-primary/50 hover:bg-muted/30 hover:shadow-sm'
            )}
            onClick={() => document.getElementById('dist-file-upload')?.click()}
          >
            <Upload className="h-8 w-8 mx-auto mb-3 text-muted-foreground" />
            <p className="font-semibold text-sm text-foreground">Drag and drop your distribution file here</p>
            <p className="text-xs text-muted-foreground mt-1 font-normal">Supports iShares, BMO, and Vanguard XLSX, XLS, or CSV files</p>
            <p className="text-[10px] text-muted-foreground/80 mt-2 font-normal">Or click to browse from your computer</p>
            <input
              id="dist-file-upload"
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={async (e) => {
                if (e.target.files?.[0]) {
                  await handleFile(e.target.files[0]);
                }
              }}
            />
          </div>
        </TabsContent>

        {/* ── History ── */}
        <TabsContent value="history" className="mt-4">
          {(history || []).length === 0 ? (
            <div className="text-center py-16 text-muted-foreground">No distribution history</div>
          ) : (
            <div className="rounded-lg border border-border overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-muted/50 border-b border-border">
                    <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground">Ticker</th>
                    <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground">Ex-Date</th>
                    <th className="text-right px-3 py-2.5 text-xs font-medium text-muted-foreground">Total/Unit</th>
                    <th className="text-right px-3 py-2.5 text-xs font-medium text-amber-600">ROC</th>
                    <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground">Status</th>
                    <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground">Imported</th>
                  </tr>
                </thead>
                <tbody>
                  {(history || []).map(item => (
                    <tr key={item.id} className="border-b border-border last:border-0 hover:bg-muted/20">
                      <td className="px-3 py-2 num font-semibold text-xs">{item.symbol}</td>
                      <td className="px-3 py-2 text-xs">{item.exDate}</td>
                      <td className="px-3 py-2 text-right text-xs font-semibold num">{formatCurrency(item.totalAmount)}</td>
                      <td className="px-3 py-2 text-right text-xs num">
                        {item.breakdown.returnOfCapital
                          ? <span className="text-amber-700 font-medium">{formatCurrency(item.breakdown.returnOfCapital)}</span>
                          : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="px-3 py-2">
                        <Badge className={cn('text-xs border-0', item.status === 'approved' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700')}>
                          {item.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{new Date(item.importedAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        {/* ── CDS T3/T5 Parser Workspace ── */}
        <TabsContent value="cds" className="mt-4 space-y-5">
          {/* Quick Links Banner */}
          <div className="rounded-lg border border-border p-4 space-y-3 bg-muted/10">
            <h3 className="font-semibold text-sm flex items-center gap-1.5">
              <Link2 className="h-4 w-4 text-primary" /> Official ETF Provider Tax Portals
            </h3>
            <p className="text-xs text-muted-foreground font-normal">
              Need to download T3/T5 PDF slips? Retrieve PDF breakdown sheets from these portals:
            </p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <a
                href="https://www.cdsinnovations.ca/"
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col p-3 rounded-lg border bg-card hover:bg-muted/30 transition-colors group text-center"
              >
                <span className="text-xs font-bold group-hover:text-primary transition-colors">CDS Innovations</span>
                <span className="text-[10px] text-muted-foreground mt-1 font-normal">Official CDS Tax Portal</span>
              </a>
              <a
                href="https://www.blackrock.com/ca/investors/en/literature/tax-information"
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col p-3 rounded-lg border bg-card hover:bg-muted/30 transition-colors group text-center"
              >
                <span className="text-xs font-bold group-hover:text-primary transition-colors">iShares Canada</span>
                <span className="text-[10px] text-muted-foreground mt-1 font-normal">Distribution Characteristics</span>
              </a>
              <a
                href="https://www.vanguard.ca/en/investor/resources-learning/tax-information"
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col p-3 rounded-lg border bg-card hover:bg-muted/30 transition-colors group text-center"
              >
                <span className="text-xs font-bold group-hover:text-primary transition-colors">Vanguard Canada</span>
                <span className="text-[10px] text-muted-foreground mt-1 font-normal">ETF Tax Breakdown Reports</span>
              </a>
              <a
                href="https://www.bmo.com/main/personal/investing/etfs/tax-information/"
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col p-3 rounded-lg border bg-card hover:bg-muted/30 transition-colors group text-center"
              >
                <span className="text-xs font-bold group-hover:text-primary transition-colors">BMO ETFs</span>
                <span className="text-[10px] text-muted-foreground mt-1 font-normal">BMO ETF Tax Breakdown Files</span>
              </a>
            </div>
          </div>

          {/* Config & Controls */}
          <div className="rounded-lg border border-border p-5 space-y-4 bg-card shadow-sm">
            <div className="flex items-center gap-2 border-b pb-3">
              <Cpu className="h-5 w-5 text-primary" />
              <div>
                <h3 className="font-semibold text-sm">Parser Configurations</h3>
                <p className="text-xs text-muted-foreground">Select account and target PDF folder to extract T3/T5 per-unit breakdown rates.</p>
              </div>
            </div>

            <div className="grid md:grid-cols-4 gap-4 items-end">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Select Account</Label>
                <Select value={selectedAccountId} onValueChange={setSelectedAccountId}>
                  <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Select Account" /></SelectTrigger>
                  <SelectContent>
                    {(accountsList || []).map(a => <SelectItem key={a.id} value={a.id}>{a.name} ({a.type})</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <Label className="text-xs font-medium">PDF Directory Search Path</Label>
                <Input 
                  placeholder="Local folder path" 
                  className="h-9 text-sm" 
                  value={pdfDirectory} 
                  onChange={e => setPdfDirectory(e.target.value)} 
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Tax Year</Label>
                <Select value={taxYearFilter} onValueChange={setTaxYearFilter}>
                  <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="2025">2025</SelectItem>
                    <SelectItem value="2024">2024</SelectItem>
                    <SelectItem value="2023">2023</SelectItem>
                    <SelectItem value="2022">2022</SelectItem>
                    <SelectItem value="2021">2021</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex justify-between items-center pt-2">
              <p className="text-xs text-muted-foreground max-w-md">
                Reads CDS PDF files inside the directory, parses metadata & tables using pdfplumber, and stores results directly in SQLite.
              </p>
              <Button size="sm" onClick={runCdsProcess} disabled={isProcessing} className="bg-primary hover:bg-primary/95 text-white font-medium shadow-sm transition-all">
                {isProcessing ? (
                  <>
                    <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />
                    Extracting PDFs...
                  </>
                ) : (
                  <>
                    <Terminal className="h-4 w-4 mr-1.5" />
                    Process Canadian Holdings
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Live Progress Terminal Log */}
          {(isProcessing || logs.length > 0) && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 font-mono text-[11px] leading-relaxed text-zinc-300 shadow-md">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-3">
                <div className="flex items-center gap-2">
                  <div className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="font-semibold text-zinc-400">Extractor Live Output Log</span>
                </div>
                <Button size="icon" variant="ghost" className="h-5 w-5 text-zinc-500 hover:text-zinc-300 hover:bg-zinc-900" onClick={() => setLogs([])}>
                  <X className="h-3 w-3" />
                </Button>
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1.5 scrollbar-thin scrollbar-thumb-zinc-800">
                {logs.map((log, idx) => (
                  <div key={idx} className={cn(
                    log.startsWith('[Success]') && 'text-emerald-400',
                    log.startsWith('[Error]') && 'text-rose-400',
                    log.startsWith('[Processing]') && 'text-blue-400',
                    log.startsWith('[Done]') && 'text-amber-400 font-bold'
                  )}>
                    {log}
                  </div>
                ))}
                {logs.length === 0 && <div className="text-zinc-500 italic">Starting PDF plumber engine...</div>}
              </div>
            </div>
          )}

          {/* Account Canadian Holdings & Details */}
          {selectedAccountId && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-base flex items-center gap-2">
                  <FileText className="h-5 w-5 text-muted-foreground" />
                  Canadian Holdings Status ({taxYearFilter} Tax Year)
                </h3>
              </div>

              {(() => {
                const accountHoldings = holdingsList.filter(h => h.accountId === selectedAccountId && h.shares > 0);
                const canadianHoldings = accountHoldings.map(h => {
                  const sec = securitiesList.find(s => s.id === h.securityId);
                  return { holding: h, security: sec };
                }).filter(x => x.security && x.security.currency === 'CAD');

                if (canadianHoldings.length === 0) {
                  return (
                    <div className="text-center py-10 rounded-lg border border-dashed border-border bg-card/50 text-muted-foreground">
                      No CAD-denominated stock or ETF holdings found in the selected account.
                    </div>
                  );
                }

                return (
                  <div className="grid gap-5">
                    {canadianHoldings.map(({ holding, security }) => {
                      if (!security) return null;
                      const cleanTicker = security.symbol.split('.')[0].toUpperCase();
                      
                      // Check for matching tax breakdowns in DB
                      const matchedTaxData = cdsList.filter(
                        c => c.ticker.toUpperCase() === cleanTicker && c.year === parseInt(taxYearFilter)
                      );

                      const hasBreakdown = matchedTaxData.length > 0;
                      const breakdown = matchedTaxData[0];

                      return (
                        <div key={holding.id} className="rounded-xl border border-border bg-card shadow-sm overflow-hidden hover:border-primary/30 transition-all duration-200">
                          {/* Card Header */}
                          <div className="bg-muted/30 px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-sm bg-primary/10 text-primary px-2 py-0.5 rounded">
                                  {security.symbol}
                                </span>
                                <h4 className="font-semibold text-sm text-foreground">{security.name}</h4>
                              </div>
                              <p className="text-xs text-muted-foreground">
                                Shares held: <span className="font-semibold">{holding.shares.toFixed(4)}</span>
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              {hasBreakdown ? (
                                <>
                                  <Badge className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold px-2 py-0.5 rounded-full flex items-center gap-1">
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    CDS Parsed
                                  </Badge>
                                  <Button 
                                    size="sm" 
                                    variant="outline" 
                                    className="h-8 text-xs flex items-center gap-1"
                                    onClick={() => applyCdsLedger(cleanTicker, parseInt(taxYearFilter))}
                                    disabled={applyingTicker === cleanTicker}
                                  >
                                    <Calculator className="h-3.5 w-3.5 text-primary" />
                                    {applyingTicker === cleanTicker ? 'Syncing...' : 'Apply Ledger Adjustments'}
                                  </Button>
                                </>
                              ) : (
                                <Badge className="bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-semibold px-2 py-0.5 rounded-full flex items-center gap-1 animate-pulse">
                                  <AlertCircle className="h-3.5 w-3.5" />
                                  Missing T3/T5 PDF
                                </Badge>
                              )}
                            </div>
                          </div>

                          {/* Card Body - Breakdown Table */}
                          {hasBreakdown && breakdown ? (
                            <div className="p-5 space-y-4">
                              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs bg-muted/20 p-3 rounded-lg border">
                                <div>
                                  <p className="text-muted-foreground">Calculation Method</p>
                                  <p className="font-semibold mt-0.5">{breakdown.method}</p>
                                </div>
                                <div>
                                  <p className="text-muted-foreground">Total Paid / Unit</p>
                                  <p className="font-semibold mt-0.5 font-mono">{formatCurrency(breakdown.totalDistribution)}</p>
                                </div>
                                <div>
                                  <p className="text-muted-foreground">Source Slip File</p>
                                  <p className="font-semibold mt-0.5 truncate text-blue-600 hover:underline" title={breakdown.pdfPath}>
                                    <a href={`file:///${breakdown.pdfPath.replace(/\\/g, '/')}`} target="_blank" rel="noopener noreferrer">
                                      {breakdown.filename}
                                    </a>
                                  </p>
                                </div>
                                <div>
                                  <p className="text-muted-foreground">Parsed Timestamp</p>
                                  <p className="font-semibold mt-0.5">{new Date(breakdown.fetchedAt).toLocaleString()}</p>
                                </div>
                              </div>

                              <div className="rounded-lg border overflow-hidden">
                                <table className="w-full text-xs">
                                  <thead>
                                    <tr className="bg-muted/50 border-b border-border">
                                      <th className="text-left px-4 py-2 font-medium text-muted-foreground w-20 border-r">Box ID</th>
                                      <th className="text-left px-4 py-2 font-medium text-muted-foreground">Tax Box Description</th>
                                      <th className="text-right px-4 py-2 font-medium text-muted-foreground w-36">Rate / Unit</th>
                                      <th className="text-right px-4 py-2 font-medium text-muted-foreground w-44">
                                        <span className="font-semibold text-foreground">Calculated Value (x {holding.shares.toFixed(2)} sh)</span>
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(() => {
                                      const boxIds = [21, 23, 24, 25, 26, 29, 30, 31, 33, 34, 37, 38, 39, 42, 49, 50, 51];
                                      const nonZeroBoxes = boxIds.map(box => {
                                        const rate = (breakdown as any)[`box${box}`] || 0.0;
                                        return { box, rate };
                                      }).filter(x => x.rate > 0);

                                      if (nonZeroBoxes.length === 0) {
                                        return (
                                          <tr>
                                            <td colSpan={4} className="text-center py-6 text-muted-foreground italic">
                                              No tax breakdown values reported for this year (distributions classified entirely as regular other/eligible dividends).
                                            </td>
                                          </tr>
                                        );
                                      }

                                      return nonZeroBoxes.map(({ box, rate }) => {
                                        const calculatedVal = rate * holding.shares;
                                        const isCostBasisChange = box === 42 || box === 21;

                                        return (
                                          <tr key={box} className={cn(
                                            'border-b border-border last:border-0 hover:bg-muted/10',
                                            isCostBasisChange && 'bg-amber-50/20 hover:bg-amber-50/40'
                                          )}>
                                            <td className="px-4 py-2 font-mono font-bold text-center bg-muted/40 w-20 border-r">{box}</td>
                                            <td className="px-4 py-2 flex items-center gap-1.5">
                                              {CDS_BOX_NAMES[box.toString()] || 'Unknown Box'}
                                              {box === 42 && (
                                                <Badge variant="outline" className="border-amber-300 text-amber-800 bg-amber-50 text-[10px] py-0 px-1 font-normal select-none">
                                                  Reduces ACB
                                                </Badge>
                                              )}
                                              {box === 21 && (
                                                <Badge variant="outline" className="border-blue-300 text-blue-800 bg-blue-50 text-[10px] py-0 px-1 font-normal select-none">
                                                  Phantom Reinvestment
                                                </Badge>
                                              )}
                                            </td>
                                            <td className="px-4 py-2 text-right font-mono text-muted-foreground">{rate.toFixed(6)}</td>
                                            <td className="px-4 py-2 text-right font-mono font-bold text-foreground">
                                              {formatCurrency(calculatedVal)}
                                            </td>
                                          </tr>
                                        );
                                      });
                                    })()}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          ) : (
                            <div className="p-6 text-center text-xs text-muted-foreground bg-muted/5">
                              No parsed year-end slip found. Please trigger file processing to extract tax box data.
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}