import { useState, useCallback, useEffect } from 'react';
import { db, type Transaction } from '@/lib/db';
import { parseCSV, parseDate, type ColumnMapping } from '@/lib/csvUtils';
import { Upload, ChevronRight, Check, AlertCircle, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/hooks/use-toast';
import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports } from '../hooks/useFinanceData';
import { cn } from '@/lib/utils';
import { searchSymbols, type SearchResult } from '@/lib/marketData';
import { generateId } from '@/lib/utils';

const TX_TYPES = ['Buy', 'Sell', 'Dividend', 'Interest', 'Contribution', 'Withdrawal', 'Transfer In', 'Transfer Out', 'Distribution', 'Return of Capital', 'Capital Gain Distribution', 'Fee', 'Reinvested Dividend', 'Stock Split', 'Tax'] as const;

const APP_FIELDS = [
  { key: 'date', label: 'Date', required: true },
  { key: 'type', label: 'Transaction Type', required: true },
  { key: 'amount', label: 'Amount', required: true },
  { key: 'ticker', label: 'Ticker / Symbol', required: false },
  { key: 'securityName', label: 'Security Name / Desc.', required: false },
  { key: 'shares', label: 'Shares / Units', required: false },
  { key: 'price', label: 'Price Per Share', required: false },
  { key: 'commission', label: 'Commission', required: false },
  { key: 'currency', label: 'Currency', required: false },
  { key: 'notes', label: 'Notes', required: false },
  { key: 'classification', label: 'Distribution Classification', required: false },
  { key: 'splitRatio', label: 'Split Ratio (e.g. 2 for 2:1)', required: false },
] as const;

type Step = 'upload' | 'map' | 'map-actions' | 'resolve-tickers' | 'preview' | 'done';

type ParsedRow = {
  originalIndex: number;
  date: string | null; type: string; amount: number; ticker?: string;
  shares?: number; price?: number; commission?: number; currency: 'CAD' | 'USD';
  notes?: string; classification?: string; splitRatio?: number; valid: boolean; error?: string;
  isNewSecurity?: boolean;
};

export default function ImportPage() {
  const { toast } = useToast();
  const [step, setStep] = useState<Step>('upload');
  const [dragging, setDragging] = useState(false);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>(() => {
    try { const saved = localStorage.getItem('finney_import_col_mapping'); return saved ? JSON.parse(saved) : {}; } catch { return {}; }
  });
  useEffect(() => { localStorage.setItem('finney_import_col_mapping', JSON.stringify(mapping)); }, [mapping]);

  const [actionMapping, setActionMapping] = useState<Record<string, string>>(() => {
    try { const saved = localStorage.getItem('finney_import_action_mapping'); return saved ? JSON.parse(saved) : {}; } catch { return {}; }
  });
  useEffect(() => { localStorage.setItem('finney_import_action_mapping', JSON.stringify(actionMapping)); }, [actionMapping]);
  const [parsed, setParsed] = useState<ParsedRow[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [importing, setImporting] = useState(false);
  const [autoMapCash, setAutoMapCash] = useState(true);

  // Resolution state
  const [tickerResolutions, setTickerResolutions] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('finney_ticker_resolutions');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  
  useEffect(() => {
    localStorage.setItem('finney_ticker_resolutions', JSON.stringify(tickerResolutions));
  }, [tickerResolutions]);
  const [tickerSuggestions, setTickerSuggestions] = useState<Record<string, SearchResult[]>>({});
  const [resolvingTickers, setResolvingTickers] = useState(false);
  const [searchTimeouts, setSearchTimeouts] = useState<Record<string, NodeJS.Timeout>>({});
  
  // Preview enhancements
  const [showErrorsOnly, setShowErrorsOnly] = useState(false);
  const [sortConfig, setSortConfig] = useState<{ key: keyof ParsedRow; direction: 'asc' | 'desc' } | null>(null);
  const [importProgress, setImportProgress] = useState<number | null>(null);
  const [resolveRowIdx, setResolveRowIdx] = useState<number | null>(null);
  const [resolveData, setResolveData] = useState<Partial<ParsedRow>>({});

  const accountsData = useAccounts().data || [];
  const accounts = [...accountsData]; 
  const [newlyCreatedAccount, setNewlyCreatedAccount] = useState<{id: string, name: string, type: string} | null>(null);
  
  if (newlyCreatedAccount && !accounts.find(a => a.id === newlyCreatedAccount.id)) {
    accounts.push(newlyCreatedAccount as any);
  }

  const securities = useSecurities().data || [];

  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [newPortName, setNewPortName] = useState('');
  const [newAccName, setNewAccName] = useState('');
  const [newAccType, setNewAccType] = useState('RRSP');
  const [newAccCurrency, setNewAccCurrency] = useState('CAD');

  async function handleCreatePortfolioAndAccount() {
    if (!newPortName.trim() || !newAccName.trim()) return;
    const portId = generateId();
    const accId = generateId();
    await db.portfolios.add({ id: portId, name: newPortName, baseCurrency: 'CAD', createdAt: new Date().toISOString() });
    await db.accounts.add({
      id: accId, portfolioId: portId, name: newAccName, type: newAccType, 
      currency: newAccCurrency, institution: '', cashBalance: 0, createdAt: new Date().toISOString()
    });
    setNewlyCreatedAccount({ id: accId, name: newAccName, type: newAccType });
    setSelectedAccountId(accId);
    setShowCreateDialog(false);
    toast({ title: 'Portfolio and Account created!' });
  }

  async function handleFile(file: File) {
    try {
      const { headers: h, rows } = await parseCSV(file);
      setHeaders(h);
      setRawRows(rows);
      // Auto-map based on common header names
      const autoMap: Record<string, string> = {};
      for (const field of APP_FIELDS) {
        const patterns: Record<string, string[]> = {
          date: ['date', 'trade date', 'settlement date', 'transaction date'],
          type: ['type', 'transaction type', 'activity', 'action'],
          amount: ['amount', 'total', 'net amount', 'value'],
          ticker: ['ticker', 'symbol'],
          securityName: ['security', 'name', 'description', 'fund'],
          shares: ['shares', 'units', 'quantity', 'qty'],
          price: ['price', 'unit price', 'price per share'],
          commission: ['commission', 'fee', 'fees', 'charges'],
          currency: ['currency', 'ccy'],
          notes: ['notes', 'description', 'memo', 'comment'],
          classification: ['classification', 'income type', 'distribution type'],
          splitRatio: ['split', 'ratio'],
        };
        const matches = patterns[field.key] || [field.key];
        for (const hdr of h) {
          if (matches.some(m => hdr.toLowerCase().includes(m))) {
            autoMap[field.key] = hdr;
            break;
          }
        }
      }
      const savedMappingStr = localStorage.getItem('finney_import_col_mapping');
      let savedMapping: Record<string, string> = {};
      try { if (savedMappingStr) savedMapping = JSON.parse(savedMappingStr); } catch (e) {}
      
      const finalMap = { ...autoMap };
      for (const key of Object.keys(savedMapping)) {
        if (savedMapping[key] && h.includes(savedMapping[key])) {
          finalMap[key] = savedMapping[key];
        }
      }
      setMapping(finalMap);
      setStep('map');
    } catch {
      toast({ title: 'Error parsing CSV', variant: 'destructive' });
    }
  }

  const onDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) await handleFile(file);
  }, []);

  function buildActionMapping() {
    if (!mapping.type) {
      setStep('preview');
      buildPreview();
      return;
    }
    const uniqueActions = new Set<string>();
    rawRows.forEach(r => {
      const v = r[mapping.type]?.trim();
      if (v) uniqueActions.add(v);
    });
    
    if (uniqueActions.size === 0) {
      prepareTickers();
      return;
    }

    const currentMapping = { ...actionMapping };
    uniqueActions.forEach(action => {
      if (!currentMapping[action]) {
        const matched = TX_TYPES.find(t => t.toLowerCase() === action.toLowerCase());
        currentMapping[action] = matched || '';
      }
    });
    setActionMapping(currentMapping);
    setStep('map-actions');
  }

  async function prepareTickers() {
    if (!mapping.securityName) {
      buildPreview();
      return;
    }
    const missing = new Set<string>();
    rawRows.forEach(r => {
      const typeRaw = (mapping.type ? r[mapping.type] : '').trim();
      const typeStr = actionMapping[typeRaw] || typeRaw || 'Buy';
      const isSecurityTx = ['Buy', 'Sell', 'Dividend', 'Reinvested Dividend', 'Return of Capital', 'Capital Gain Distribution'].includes(typeStr);
      
      const ticker = mapping.ticker ? r[mapping.ticker]?.trim() : '';
      const secName = r[mapping.securityName]?.trim();
      
      if (isSecurityTx && !ticker && secName) {
        missing.add(secName);
      }
    });

    if (missing.size === 0) {
      buildPreview();
      return;
    }

    setStep('resolve-tickers');
    setResolvingTickers(true);
    const suggestions: Record<string, SearchResult[]> = {};
    const resolutions: Record<string, string> = {};
    
    for (const name of missing) {
      const results = await searchSymbols(name);
      suggestions[name] = results;
      resolutions[name] = results.length > 0 ? results[0].symbol : '';
    }
    
    setTickerSuggestions(suggestions);
    setTickerResolutions(resolutions);
    setResolvingTickers(false);
  }

  function handleCustomTickerChange(name: string, value: string) {
    setTickerResolutions(m => ({ ...m, [name]: value.toUpperCase() }));
    if (searchTimeouts[name]) clearTimeout(searchTimeouts[name]);
    if (value.length >= 2) {
      const timer = setTimeout(async () => {
        const localMatches = securities
          .filter(s => s.ticker.toLowerCase().includes(value.toLowerCase()) || s.name.toLowerCase().includes(value.toLowerCase()))
          .slice(0, 3)
          .map(s => ({ symbol: s.ticker, shortname: s.name, exchange: s.exchange || 'Local', type: s.type }));
          
        const res = await searchSymbols(value);
        const combined: SearchResult[] = [...localMatches];
        for (const r of res) {
          if (!combined.some(c => c.symbol === r.symbol)) combined.push(r);
        }
        setTickerSuggestions(m => ({ ...m, [name]: combined.slice(0, 6) }));
      }, 400);
      setSearchTimeouts(m => ({ ...m, [name]: timer }));
    }
  }

  function buildPreview() {
    const secByTicker = new Map((securities || []).map(s => [((s as any).ticker || (s as any).symbol).toUpperCase(), s]));
    const rows: ParsedRow[] = rawRows.map((r, i) => {
      const dateRaw = mapping.date ? r[mapping.date] : '';
      const date = parseDate(dateRaw);
      const rawType = (mapping.type ? r[mapping.type] : '').trim();
      const typeStrOriginal = actionMapping[rawType] || rawType || 'Buy';
      
      const amountRawStr = (mapping.amount ? r[mapping.amount] : '0').trim().replace(/[$, ]/g, '');
      let isNegative = false;
      let cleanAmountStr = amountRawStr;
      if (cleanAmountStr.startsWith('(') && cleanAmountStr.endsWith(')')) {
        isNegative = true;
        cleanAmountStr = cleanAmountStr.substring(1, cleanAmountStr.length - 1);
      } else if (cleanAmountStr.startsWith('-')) {
        isNegative = true;
        cleanAmountStr = cleanAmountStr.substring(1);
      }
      const amountRaw = (parseFloat(cleanAmountStr) || 0) * (isNegative ? -1 : 1);
      let typeStr = typeStrOriginal;
      let ticker = mapping.ticker ? r[mapping.ticker]?.trim().toUpperCase() : undefined;
      const secName = mapping.securityName ? r[mapping.securityName]?.trim() : undefined;
      
      if (!ticker && secName && tickerResolutions[secName]) {
        ticker = tickerResolutions[secName].toUpperCase();
      }
      
      if (!ticker && secName) {
        const namePart = secName.replace(/[^A-Za-z0-9]/g, '').substring(0, 4).toUpperCase();
        let hash = 0;
        for (let j = 0; j < secName.length; j++) hash = Math.imul(31, hash) + secName.charCodeAt(j) | 0;
        ticker = `SYN-${namePart}-${Math.abs(hash).toString().substring(0, 4)}`;
      }
      const isNewSecurity = ticker ? !secByTicker.has(ticker) : false;
      const shares = mapping.shares ? parseFloat(r[mapping.shares]) || undefined : undefined;
      const price = mapping.price ? parseFloat(r[mapping.price]?.replace(/[$,]/g, '')) || undefined : undefined;
      const commission = mapping.commission ? parseFloat(r[mapping.commission]?.replace(/[$,]/g, '')) || undefined : undefined;
      const currency = (mapping.currency ? r[mapping.currency] : 'CAD') as 'CAD' | 'USD';
      const notes = mapping.notes ? r[mapping.notes] : undefined;
      const classification = mapping.classification ? r[mapping.classification] : undefined;
      const splitRatio = mapping.splitRatio ? parseFloat(r[mapping.splitRatio]) || undefined : undefined;

      if (autoMapCash && !ticker && amountRaw !== 0) {
        if (!rawType || !actionMapping[rawType] || actionMapping[rawType] === 'Cash' || typeStrOriginal === 'Cash') {
          typeStr = amountRaw < 0 ? 'Withdrawal' : 'Contribution';
        }
      }

      let error: string | undefined;
      if (!date) error = `Row ${i + 1}: Invalid date "${dateRaw}"`;
      if (!amountRaw && amountRaw !== 0) error = `Row ${i + 1}: Invalid amount`;

      return { originalIndex: i + 2, date, type: typeStr, amount: Math.abs(amountRaw), ticker, shares, price, commission, currency, notes, classification, splitRatio, valid: !error, error, isNewSecurity };
    });
    setParsed(rows);
    setStep('preview');
  }

  async function doImport() {
    if (!selectedAccountId) { toast({ title: 'Please select an account', variant: 'destructive' }); return; }
    try {
      setImporting(true);
      setImportProgress(0);
      await new Promise(r => setTimeout(r, 10)); // Force render before blocking

      const secByTicker = new Map((securities || []).map(s => [((s as any).ticker || (s as any).symbol).toUpperCase(), s]));
    const validRows = parsed.filter(r => r.valid);
    
    const missingTickers = new Set<string>();
    validRows.forEach(r => {
      if (r.ticker && !secByTicker.has(r.ticker)) missingTickers.add(r.ticker);
    });
    
    for (const ticker of missingTickers) {
      const isSynthetic = ticker.startsWith('SYN-');
      const newSec = {
        id: generateId(),
        ticker: ticker,
        symbol: ticker,
        name: isSynthetic ? `Synthetic Security (${ticker})` : `${ticker} (Auto-added)`,
        currency: 'CAD' as const,
        type: isSynthetic ? 'Other' as const : 'Stock' as const,
        assetClass: 'Equity' as const,
        exchange: isSynthetic ? 'None' : 'Unknown',
        createdAt: new Date().toISOString(),
      };
      await db.securities.add(newSec);
      secByTicker.set(ticker, newSec as any);
    }

    const txs: Transaction[] = validRows.map(r => {
      const sec = r.ticker ? secByTicker.get(r.ticker) : undefined;
      let type: Transaction['type'] = 'Buy';
      const typeStr = r.type.trim();
      const matched = TX_TYPES.find(t => t.toLowerCase() === typeStr.toLowerCase());
      if (matched) type = matched as Transaction['type'];
      return {
        id: generateId(), accountId: selectedAccountId,
        securityId: sec?.id || null, date: r.date!, type,
        shares: r.shares ?? null, pricePerShare: r.price ?? null, amount: r.amount,
        commission: r.commission ?? null, currency: r.currency, description: r.notes || null,
        distributionClassification: (r.classification as Transaction['distributionClassification']) || null,
        splitRatio: r.splitRatio ?? null,
        approved: true, createdAt: new Date().toISOString(),
      } as any;
    });
    
    const chunkSize = 25;
    for (let i = 0; i < txs.length; i += chunkSize) {
      const chunk = txs.slice(i, i + chunkSize);
      await db.transactions.bulkAdd(chunk);
      setImportProgress(Math.round(((i + chunk.length) / txs.length) * 100));
      await new Promise(r => setTimeout(r, 50));
    }
    
    // Recalculate holdings for the account
    await fetch(`/api/finance/accounts/${selectedAccountId}/recalculate-holdings`, { 
      method: 'POST',
      headers: { 'Authorization': `Bearer ${localStorage.getItem('finney_token')}` }
    });
    
      setImporting(false);
      setImportProgress(null);
      setStep('done');
      toast({ title: `Imported ${txs.length} transactions` });
    } catch (err: any) {
      console.error('Import failed', err);
      toast({ title: 'Import failed', description: err.message || 'An error occurred during import', variant: 'destructive' });
      setImporting(false);
      setImportProgress(null);
    }
  }

  const STEPS: { key: string; label: string }[] = [
    { key: 'upload', label: 'Upload' },
    { key: 'map', label: 'Map Columns' },
    { key: 'map-actions', label: 'Map Actions' },
    { key: 'resolve-tickers', label: 'Resolve Tickers' },
    { key: 'preview', label: 'Preview' },
    { key: 'done', label: 'Complete' },
  ];

  const sortedParsed = [...parsed].sort((a, b) => {
    if (!sortConfig) return 0;
    const { key, direction } = sortConfig;
    let valA = a[key] as any;
    let valB = b[key] as any;
    
    if (typeof valA === 'string' && typeof valB === 'string') {
      return direction === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
    }
    if (typeof valA === 'number' && typeof valB === 'number') {
      return direction === 'asc' ? valA - valB : valB - valA;
    }
    if (key === 'valid') {
      const aVal = a.valid ? 1 : 0;
      const bVal = b.valid ? 1 : 0;
      return direction === 'asc' ? aVal - bVal : bVal - aVal;
    }
    return 0;
  });

  const displayedParsed = showErrorsOnly ? sortedParsed.filter(r => !r.valid) : sortedParsed;

  const handleSort = (key: keyof ParsedRow) => {
    setSortConfig(current => {
      if (current?.key === key) {
        return current.direction === 'asc' ? { key, direction: 'desc' } : null;
      }
      return { key, direction: 'asc' };
    });
  };

  const SortIcon = ({ column }: { column: keyof ParsedRow }) => {
    if (sortConfig?.key !== column) return null;
    return <span className="ml-1 inline-block text-[10px]">{sortConfig.direction === 'asc' ? '▲' : '▼'}</span>;
  };

  const stepIdx = STEPS.findIndex(s => s.key === step);

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Import Transactions</h1>
        <p className="text-muted-foreground text-sm">Import from CSV with custom column mapping</p>
      </div>

      {/* Step indicator */}
      <div className="flex items-center gap-2">
        {STEPS.map((s, i) => (
          <div key={s.key} className="flex items-center gap-2">
            <div className={cn('w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold transition-colors',
              i < stepIdx ? 'bg-emerald-500 text-white' :
              i === stepIdx ? 'bg-primary text-primary-foreground' :
              'bg-muted text-muted-foreground')}>
              {i < stepIdx ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </div>
            <span className={cn('text-sm', i === stepIdx ? 'font-medium' : 'text-muted-foreground')}>{s.label}</span>
            {i < STEPS.length - 1 && <ChevronRight className="h-4 w-4 text-muted-foreground" />}
          </div>
        ))}
      </div>

      {/* Step 1: Upload */}
      {step === 'upload' && (
        <div
          onDragOver={e => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          data-testid="dropzone-csv"
          className={cn('border-2 border-dashed rounded-xl p-16 text-center transition-colors cursor-pointer', dragging ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50 hover:bg-muted/30')}
          onClick={() => document.getElementById('csv-upload')?.click()}
        >
          <Upload className="h-8 w-8 mx-auto mb-3 text-muted-foreground" />
          <p className="font-medium">Drop your CSV file here</p>
          <p className="text-sm text-muted-foreground mt-1">or click to browse</p>
          <input id="csv-upload" type="file" accept=".csv" className="hidden" data-testid="input-csv-file"
            onChange={e => { if (e.target.files?.[0]) handleFile(e.target.files[0]); }} />
        </div>
      )}

      {/* Step 2: Map Columns */}
      {step === 'map' && (
        <div className="space-y-5">
          <p className="text-sm text-muted-foreground">Detected {headers.length} columns, {rawRows.length} rows. Map your CSV columns to the app's fields.</p>
          <div className="space-y-3">
            {APP_FIELDS.map(field => (
              <div key={field.key} className="flex items-center gap-4">
                <div className="w-48 flex items-center gap-1.5">
                  <span className="text-sm font-medium">{field.label}</span>
                  {field.required && <span className="text-xs text-rose-500">*</span>}
                </div>
                <Select value={mapping[field.key] || 'none'} onValueChange={v => setMapping(m => ({ ...m, [field.key]: v === 'none' ? '' : v }))}>
                  <SelectTrigger className="w-56" data-testid={`select-mapping-${field.key}`}><SelectValue placeholder="Not mapped" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">— Not mapped —</SelectItem>
                    {headers.filter(h => h.trim()).map(h => <SelectItem key={h} value={h}>{h}</SelectItem>)}
                  </SelectContent>
                </Select>
                {mapping[field.key] && rawRows[0] && (
                  <span className="text-xs text-muted-foreground italic truncate max-w-[120px]">e.g. "{rawRows[0][mapping[field.key]]}"</span>
                )}
              </div>
            ))}
          </div>
          <div className="space-y-1.5">
            <Label>Import into account</Label>
            <div className="flex items-center gap-2">
              <Select value={selectedAccountId} onValueChange={setSelectedAccountId}>
                <SelectTrigger className="w-64" data-testid="select-import-account"><SelectValue placeholder="Select account" /></SelectTrigger>
                <SelectContent>
                  {(accounts || []).map(a => <SelectItem key={a.id} value={a.id}>{a.name} ({a.type})</SelectItem>)}
                </SelectContent>
              </Select>
              <Button variant="outline" size="sm" onClick={() => setShowCreateDialog(true)}>
                New Portfolio
              </Button>
            </div>
          </div>
          <div className="flex gap-3">
            <Button variant="outline" onClick={() => setStep('upload')} data-testid="button-import-back">Back</Button>
            <Button onClick={buildActionMapping} data-testid="button-import-next">Next Step</Button>
          </div>
        </div>
      )}

      {/* Step 2.5: Map Actions */}
      {step === 'map-actions' && (
        <div className="space-y-5">
          <p className="text-sm text-muted-foreground">Map the action types found in your CSV to the transaction types in the app.</p>
          <div className="space-y-3">
            {Object.keys(actionMapping).map(action => (
              <div key={action} className="flex items-center gap-4">
                <div className="w-48 flex items-center gap-1.5">
                  <span className="text-sm font-medium">{action}</span>
                </div>
                <Select value={actionMapping[action] || 'none'} onValueChange={v => setActionMapping(m => ({ ...m, [action]: v === 'none' ? '' : v }))}>
                  <SelectTrigger className="w-56"><SelectValue placeholder="Not mapped" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">— Not mapped —</SelectItem>
                    {TX_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </div>
          
          <div className="pt-4 border-t border-border flex items-center gap-2 mt-4">
            <input 
              type="checkbox" 
              id="auto-map-cash"
              checked={autoMapCash}
              onChange={e => setAutoMapCash(e.target.checked)}
              className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
            />
            <Label htmlFor="auto-map-cash" className="font-normal cursor-pointer">
              Automatically map unmapped cash flows to Contribution / Withdrawal based on amount (+/-)
            </Label>
          </div>

          <div className="flex gap-3 mt-6">
            <Button variant="outline" onClick={() => setStep('map')}>Back</Button>
            <Button onClick={prepareTickers}>Next Step</Button>
          </div>
        </div>
      )}

      {/* Step 2.75: Resolve Missing Tickers */}
      {step === 'resolve-tickers' && (
        <div className="space-y-5">
          <p className="text-sm text-muted-foreground">Some security transactions are missing ticker symbols. We've tried to match them based on the security name. Please review and update if necessary.</p>
          
          {resolvingTickers ? (
            <div className="py-8 flex flex-col items-center justify-center space-y-3">
              <div className="h-6 w-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              <p className="text-sm text-muted-foreground">Fetching ticker suggestions from Yahoo Finance...</p>
            </div>
          ) : (
            <div className="rounded-lg border border-border overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 border-b border-border">
                    <tr>
                      <th className="text-left px-4 py-2 font-medium text-muted-foreground w-[25%]">Security Name</th>
                      <th className="text-left px-4 py-2 font-medium text-muted-foreground w-[55%]">Suggested Tickers</th>
                      <th className="text-left px-4 py-2 font-medium text-muted-foreground w-[20%]">Custom / Search</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {Object.keys(tickerResolutions).map(name => {
                      const suggestions = tickerSuggestions[name] || [];
                      return (
                        <tr key={name} className="hover:bg-muted/30">
                          <td className="px-4 py-3 align-top">
                            <p className="text-sm font-semibold text-primary">{name}</p>
                            <p className="text-[10px] text-muted-foreground mt-0.5">Missing Ticker</p>
                          </td>
                          <td className="px-4 py-3 align-top">
                            {suggestions.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {suggestions.slice(0, 5).map(s => (
                                  <div 
                                    key={s.symbol}
                                    onClick={() => setTickerResolutions(m => ({ ...m, [name]: s.symbol }))}
                                    className={cn(
                                      "p-1.5 rounded-md border text-left cursor-pointer transition-colors w-[140px] flex-shrink-0",
                                      tickerResolutions[name] === s.symbol 
                                        ? "border-primary bg-primary/10 ring-1 ring-primary" 
                                        : "border-border hover:border-primary/50 hover:bg-muted/50 bg-background"
                                    )}
                                  >
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-bold text-xs truncate max-w-[80px]">{s.symbol}</span>
                                      <span className="text-[9px] text-muted-foreground truncate">{s.exchange}</span>
                                    </div>
                                    <p className="text-[10px] text-muted-foreground truncate mt-0.5" title={s.shortname}>{s.shortname}</p>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[11px] font-medium text-amber-700 bg-amber-50 px-2 py-1 rounded border border-amber-200">No suggestions found.</span>
                            )}
                          </td>
                          <td className="px-4 py-3 align-top">
                            <input 
                              type="text" 
                              className="flex h-8 w-full rounded-md border border-input bg-transparent px-2.5 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                              placeholder="Type to search..."
                              value={tickerResolutions[name]}
                              onChange={e => handleCustomTickerChange(name, e.target.value)}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex gap-3 mt-6">
            <Button variant="outline" onClick={() => setStep('map-actions')} disabled={resolvingTickers}>Back</Button>
            <Button onClick={buildPreview} disabled={resolvingTickers}>Preview Import</Button>
          </div>
        </div>
      )}

      {/* Step 3: Preview */}
      {step === 'preview' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Badge className={cn('border-0', parsed.filter(r => r.valid).length > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-600')}>
                {parsed.filter(r => r.valid).length} valid
              </Badge>
              {parsed.filter(r => !r.valid).length > 0 && (
                <Badge className="border-0 bg-rose-100 text-rose-700">
                  {parsed.filter(r => !r.valid).length} errors
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2">
              {parsed.filter(r => !r.valid).length > 0 && (
                <Button variant="ghost" size="sm" className="h-8 text-rose-600 hover:text-rose-700 hover:bg-rose-50" onClick={() => setParsed(p => p.filter(r => r.valid))}>
                  Remove Invalid
                </Button>
              )}
              <input 
                type="checkbox" 
                id="show-errors"
                checked={showErrorsOnly}
                onChange={e => setShowErrorsOnly(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
              />
              <Label htmlFor="show-errors" className="font-normal cursor-pointer text-sm">
                Show errors only
              </Label>
            </div>
          </div>
          <div className="rounded-lg border border-border overflow-hidden">
            <div className="overflow-x-auto max-h-[400px]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted/80">
                  <tr className="border-b border-border">
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted" onClick={() => handleSort('originalIndex')}>Row <SortIcon column="originalIndex"/></th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted" onClick={() => handleSort('valid')}>Status <SortIcon column="valid"/></th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted" onClick={() => handleSort('date')}>Date <SortIcon column="date"/></th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted" onClick={() => handleSort('type')}>Type <SortIcon column="type"/></th>
                    <th className="text-left px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted" onClick={() => handleSort('ticker')}>Ticker <SortIcon column="ticker"/></th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted" onClick={() => handleSort('shares')}>Shares <SortIcon column="shares"/></th>
                    <th className="text-right px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted" onClick={() => handleSort('amount')}>Amount <SortIcon column="amount"/></th>
                    <th className="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {displayedParsed.map((r, i) => (
                    <tr key={r.originalIndex} data-testid={`row-preview-${r.originalIndex}`} className={cn('border-b border-border last:border-0', !r.valid && 'bg-rose-50')}>
                      <td className="px-3 py-1.5 font-mono text-muted-foreground">{r.originalIndex}</td>
                      <td className="px-3 py-1.5">
                        {r.valid ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <AlertCircle className="h-3.5 w-3.5 text-rose-500" aria-label={r.error} />}
                      </td>
                      <td className="px-3 py-1.5 font-mono">{r.date || <span className="text-rose-500">invalid</span>}</td>
                      <td className="px-3 py-1.5">{r.type}</td>
                      <td className="px-3 py-1.5 font-mono">
                        {r.ticker || '—'}
                        {r.isNewSecurity && (
                          <div className="mt-1 flex items-center gap-1 text-[10px] text-blue-600 font-medium bg-blue-50 px-1.5 py-0.5 rounded w-fit">
                            <Wand2 className="h-3 w-3" /> Auto-added
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono">{r.shares ?? '—'}</td>
                      <td className="px-3 py-1.5 text-right font-mono">{r.amount}</td>
                      <td className="px-3 py-1.5 text-right flex justify-end gap-1">
                        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => { setResolveRowIdx(r.originalIndex); setResolveData(r); }}>Resolve</Button>
                        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs text-rose-500 hover:text-rose-600 hover:bg-rose-50" onClick={() => setParsed(p => p.filter(x => x.originalIndex !== r.originalIndex))}>Delete</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="flex flex-col gap-4">
            <div className="flex gap-3">
              <Button variant="outline" onClick={() => setStep('map')} data-testid="button-preview-back" disabled={importing}>Back</Button>
              <Button onClick={doImport} disabled={importing || parsed.filter(r => r.valid).length === 0} data-testid="button-confirm-import">
                {importing ? `Importing...` : `Import ${parsed.filter(r => r.valid).length} Transactions`}
              </Button>
            </div>
            {importing && importProgress !== null && (
              <div className="space-y-1.5 max-w-sm">
                <div className="flex justify-between text-xs text-muted-foreground font-medium">
                  <span>Import progress</span>
                  <span>{importProgress}%</span>
                </div>
                <Progress value={importProgress} className="h-2" />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Step 4: Done */}
      {step === 'done' && (
        <div className="text-center py-12 space-y-4">
          <div className="w-14 h-14 rounded-full bg-emerald-100 flex items-center justify-center mx-auto">
            <Check className="h-7 w-7 text-emerald-600" />
          </div>
          <p className="text-lg font-semibold">Import Complete</p>
          <p className="text-sm text-muted-foreground">Your transactions have been added successfully.</p>
          <Button onClick={() => { setStep('upload'); setHeaders([]); setRawRows([]); setParsed([]); }} data-testid="button-import-again">
            Import Another File
          </Button>
        </div>
      )}

      {/* Create Portfolio/Account Dialog */}
      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Portfolio & Account</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Portfolio Name</Label>
              <Input value={newPortName} onChange={e => setNewPortName(e.target.value)} placeholder="e.g. Retirement Savings" />
            </div>
            <div className="space-y-1.5">
              <Label>Account Name</Label>
              <Input value={newAccName} onChange={e => setNewAccName(e.target.value)} placeholder="e.g. Wealthsimple RRSP" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Account Type</Label>
                <Select value={newAccType} onValueChange={setNewAccType}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(['RRSP', 'TFSA', 'RESP', 'Non-Registered', 'LIRA', 'FHSA'] as const).map(t => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Currency</Label>
                <Select value={newAccCurrency} onValueChange={setNewAccCurrency}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CAD">CAD</SelectItem>
                    <SelectItem value="USD">USD</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreateDialog(false)}>Cancel</Button>
            <Button onClick={handleCreatePortfolioAndAccount} disabled={!newPortName.trim() || !newAccName.trim()}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Resolve Dialog */}
      <Dialog open={resolveRowIdx !== null} onOpenChange={(open) => !open && setResolveRowIdx(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Resolve Row {resolveData.originalIndex}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-4">
            <div className="space-y-2"><Label>Date</Label><Input value={resolveData.date || ''} onChange={e => setResolveData(d => ({ ...d, date: e.target.value }))} /></div>
            <div className="space-y-2">
              <Label>Type</Label>
              <Select value={resolveData.type || ''} onValueChange={v => setResolveData(d => ({ ...d, type: v }))}>
                <SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger>
                <SelectContent>{TX_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2"><Label>Ticker</Label><Input value={resolveData.ticker || ''} onChange={e => setResolveData(d => ({ ...d, ticker: e.target.value.toUpperCase() }))} /></div>
            <div className="space-y-2"><Label>Amount</Label><Input type="number" step="0.01" value={resolveData.amount || 0} onChange={e => setResolveData(d => ({ ...d, amount: parseFloat(e.target.value) || 0 }))} /></div>
            <div className="space-y-2"><Label>Shares</Label><Input type="number" step="0.0001" value={resolveData.shares || ''} onChange={e => setResolveData(d => ({ ...d, shares: parseFloat(e.target.value) || undefined }))} /></div>
            <div className="space-y-2"><Label>Price</Label><Input type="number" step="0.01" value={resolveData.price || ''} onChange={e => setResolveData(d => ({ ...d, price: parseFloat(e.target.value) || undefined }))} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResolveRowIdx(null)}>Cancel</Button>
            <Button onClick={() => {
              if (resolveRowIdx !== null) {
                const newParsed = [...parsed];
                const targetIdx = newParsed.findIndex(r => r.originalIndex === resolveRowIdx);
                if (targetIdx !== -1) {
                  const updated = { ...newParsed[targetIdx], ...resolveData };
                  let err;
                  if (!parseDate(updated.date || '')) err = 'Invalid date';
                  else if (!updated.amount && updated.amount !== 0) err = 'Invalid amount';
                  updated.valid = !err;
                  updated.error = err;
                  newParsed[targetIdx] = updated as ParsedRow;
                  setParsed(newParsed);
                }
              }
              setResolveRowIdx(null);
            }}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}