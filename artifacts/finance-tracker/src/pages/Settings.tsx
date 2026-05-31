import pkg from "../../package.json";
import { useState, useEffect } from 'react';
import { db } from '@/lib/db';
import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports } from '../hooks/useFinanceData';
import { AlertTriangle, Download, Upload, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { Separator } from '@/components/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useQueryClient } from '@tanstack/react-query';
import { RssFeedSettings } from '@/components/RssFeedSettings';
import { UserAdminSettings } from '@/components/UserAdminSettings';

export default function SettingsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [clearDialog, setClearDialog] = useState(false);
  const [clearScope, setClearScope] = useState<{type: 'all' | 'portfolio' | 'account', id?: string}>({type: 'all'});
  const [clearing, setClearing] = useState(false);
  
  const portfolios = usePortfolios().data || [];
  const [appSettingsState, setAppSettingsState] = useState<any>({});
  useEffect(() => {
    const saved = localStorage.getItem('finhub_app_settings');
    if (saved) {
      try {
        setAppSettingsState(JSON.parse(saved));
      } catch (e) {}
    } else {
      setAppSettingsState({
        homeCurrency: 'CAD',
        yahooFinanceUrl: "https://query2.finance.yahoo.com/v8/finance/chart/",
        stooqUrl: "https://stooq.com/q/l/",
        tradingViewWidgetUrl: "https://s.tradingview.com/widgetembed/",
        tradingViewChartUrl: "https://www.tradingview.com/chart/",
        googleFinanceUrl: "https://www.google.com/finance/beta/quote/"
      });
    }
  }, []);

  const saveSettings = async (updates: any) => {
    const newSettings = { ...appSettingsState, ...updates };
    setAppSettingsState(newSettings);
    localStorage.setItem('finhub_app_settings', JSON.stringify(newSettings));
    toast({ title: 'Settings saved' });
  };
  
  const accounts = useAccounts().data || [];
  const [incomeAccounts, setIncomeAccounts] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem('finhub_income_accounts');
      if (stored) return JSON.parse(stored);
    } catch {}
    return [];
  });

  useEffect(() => {
    if (accounts && !localStorage.getItem('finhub_income_accounts')) {
      const nonReg = accounts.filter(a => a.type === 'Non-Registered').map(a => a.id);
      setIncomeAccounts(nonReg);
    }
  }, [accounts]);

  const toggleIncomeAccount = (id: string) => {
    const newAccounts = incomeAccounts.includes(id) 
      ? incomeAccounts.filter(a => a !== id)
      : [...incomeAccounts, id];
    setIncomeAccounts(newAccounts);
    localStorage.setItem('finhub_income_accounts', JSON.stringify(newAccounts));
  };

  async function exportBackup() {
    const data = {
      portfolios: await db.portfolios.toArray(),
      accounts: await db.accounts.toArray(),
      securities: await db.securities.toArray(),
      transactions: await db.transactions.toArray(),
      holdings: await db.holdings.toArray(),
      contributionRecords: await db.contributionRecords.toArray(),
      distributionImports: await db.distributionImports.toArray(),
      exportedAt: new Date().toISOString(),
      version: 1,
    };
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `finney-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ title: 'Backup exported' });
  }

  async function importBackup(file: File) {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data.portfolios || !data.accounts || !data.transactions) {
        toast({ title: 'Invalid backup file', variant: 'destructive' });
        return;
      }
      await db.portfolios.bulkPut(data.portfolios);
      await db.accounts.bulkPut(data.accounts);
      await db.securities.bulkPut(data.securities || []);
      await db.transactions.bulkPut(data.transactions);
      await db.holdings.bulkPut(data.holdings || []);
      await db.contributionRecords.bulkPut(data.contributionRecords || []);
      await db.distributionImports.bulkPut(data.distributionImports || []);
      await queryClient.invalidateQueries();
      toast({ title: 'Backup restored successfully' });
    } catch {
      toast({ title: 'Error importing backup', variant: 'destructive' });
    }
  }

  async function clearData() {
    setClearing(true);
    try {
      if (clearScope.type === 'all') {
        await db.portfolios.clear();
        await db.accounts.clear();
        await db.securities.clear();
        await db.transactions.clear();
        await db.holdings.clear();
        await db.contributionRecords.clear();
        await db.priceCache.clear();
        await db.distributionImports.clear();
        toast({ title: 'All data cleared' });
      } else if (clearScope.type === 'portfolio' && clearScope.id) {
        const acctIds = accounts.filter(a => a.portfolioId === clearScope.id).map(a => a.id);
        await db.transactions.where('accountId').anyOf(acctIds).delete();
        await db.holdings.where('accountId').anyOf(acctIds).delete();
        toast({ title: 'Portfolio transactions cleared' });
      } else if (clearScope.type === 'account' && clearScope.id) {
        await db.transactions.where('accountId').equals(clearScope.id).delete();
        await db.holdings.where('accountId').equals(clearScope.id).delete();
        toast({ title: 'Account transactions cleared' });
      }
      await queryClient.invalidateQueries();
      setClearDialog(false);
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="p-6 space-y-6 ">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-muted-foreground text-sm">App configuration and data management</p>
      </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-lg flex items-center"><AlertTriangle className="mr-2 h-5 w-5 text-destructive" /> Danger Zone</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <Select value={clearScope.type} onValueChange={(v: any) => setClearScope({type: v})}>
                <SelectTrigger className="w-[180px]">
                  <SelectValue placeholder="Scope" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Entire Database</SelectItem>
                  <SelectItem value="portfolio">Specific Portfolio</SelectItem>
                  <SelectItem value="account">Specific Account</SelectItem>
                </SelectContent>
              </Select>
              
              {clearScope.type === 'portfolio' && (
                <Select value={clearScope.id || ''} onValueChange={(v) => setClearScope({...clearScope, id: v})}>
                  <SelectTrigger className="w-[180px]">
                    <SelectValue placeholder="Select Portfolio" />
                  </SelectTrigger>
                  <SelectContent>
                    {portfolios.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              {clearScope.type === 'account' && (
                <Select value={clearScope.id || ''} onValueChange={(v) => setClearScope({...clearScope, id: v})}>
                  <SelectTrigger className="w-[180px]">
                    <SelectValue placeholder="Select Account" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}

              <Button variant="destructive" onClick={() => setClearDialog(true)} disabled={!clearScope.type || (clearScope.type !== 'all' && !clearScope.id)}>
                <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Clear Data
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-lg">External Integrations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="space-y-1.5">
              <Label className="text-xs">Home Currency</Label>
              <Select value={appSettingsState.homeCurrency || 'CAD'} onValueChange={v => {
                setAppSettingsState({ ...appSettingsState, homeCurrency: v });
              }}>
                <SelectTrigger className="w-full text-xs h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="CAD">CAD</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Yahoo Finance URL</Label>
              <Input 
                value={appSettingsState.yahooFinanceUrl || ''} 
                onChange={e => setAppSettingsState({ ...appSettingsState, yahooFinanceUrl: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Google Finance URL</Label>
              <Input 
                value={appSettingsState.googleFinanceUrl || ''} 
                onChange={e => setAppSettingsState({ ...appSettingsState, googleFinanceUrl: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">TradingView Widget URL</Label>
              <Input 
                value={appSettingsState.tradingViewWidgetUrl || ''} 
                onChange={e => setAppSettingsState({ ...appSettingsState, tradingViewWidgetUrl: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">TradingView Chart URL</Label>
              <Input 
                value={appSettingsState.tradingViewChartUrl || ''} 
                onChange={e => setAppSettingsState({ ...appSettingsState, tradingViewChartUrl: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Stooq API URL</Label>
              <Input 
                value={appSettingsState.stooqUrl || ''} 
                onChange={e => setAppSettingsState({ ...appSettingsState, stooqUrl: e.target.value })}
              />
            </div>
            <div className="flex justify-between items-center pt-2">
              <Button variant="outline" size="sm" onClick={() => saveSettings({
                yahooFinanceUrl: "https://query2.finance.yahoo.com/v8/finance/chart/",
                stooqUrl: "https://stooq.com/q/l/",
                tradingViewWidgetUrl: "https://s.tradingview.com/widgetembed/",
                tradingViewChartUrl: "https://www.tradingview.com/chart/",
                googleFinanceUrl: "https://www.google.com/finance/beta/quote/"
              })}>
                Reset to Defaults
              </Button>
              <Button variant="default" size="sm" onClick={() => saveSettings(appSettingsState)}>
                Save Integrations
              </Button>
            </div>
          </CardContent>
        </Card>

      <UserAdminSettings />

      <RssFeedSettings 
        appSettingsState={appSettingsState} 
        setAppSettingsState={setAppSettingsState} 
        saveSettings={saveSettings} 
      />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">About Finney</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex items-center justify-between py-1">
            <span className="text-muted-foreground">Storage</span>
            <span className="font-medium">SQLite Database (local server)</span>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-muted-foreground">Data Privacy</span>
            <span className="font-medium">All data stays on your device</span>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-muted-foreground">Market Data</span>
            <span className="font-medium">Yahoo Finance (15-min delay)</span>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-muted-foreground">Currency</span>
            <span className="font-medium">CAD primary, USD supported</span>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-muted-foreground">Version</span>
            <span className="font-medium">{pkg.version}</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Registered Account Room</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Enter your known contribution room from CRA MyAccount for accurate tracking.</p>
          <div className="grid grid-cols-3 gap-4">
            {(['RRSP', 'TFSA', 'RESP'] as const).map(type => {
              const storageKey = `folio_room_${type.toLowerCase()}`;
              const [val, setVal] = useState(() => localStorage.getItem(storageKey) || '');
              return (
                <div key={type} className="space-y-1.5">
                  <Label className="text-xs">{type} Room ($)</Label>
                  <Input
                    type="number"
                    data-testid={`input-room-${type.toLowerCase()}`}
                    value={val}
                    onChange={e => {
                      setVal(e.target.value);
                      localStorage.setItem(storageKey, e.target.value);
                    }}
                    placeholder="0.00"
                    className="text-sm"
                  />
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Dashboard Settings</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <p className="text-sm font-medium mb-1">Income Tracking Accounts</p>
            <p className="text-xs text-muted-foreground mb-3">Select which accounts to include when calculating the "Total Income" KPI on the Overview Dashboard.</p>
            <div className="space-y-2 max-h-40 overflow-y-auto border rounded-md p-3">
              {(accounts || []).map(acc => (
                <div key={acc.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id={`acc-${acc.id}`}
                    checked={incomeAccounts.includes(acc.id)}
                    onChange={() => toggleIncomeAccount(acc.id)}
                    className="rounded border-gray-300"
                  />
                  <Label htmlFor={`acc-${acc.id}`} className="text-sm cursor-pointer">{acc.name} ({acc.type})</Label>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Data Management</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between py-2">
            <div>
              <p className="text-sm font-medium">Export Backup</p>
              <p className="text-xs text-muted-foreground">Download all your data as a JSON file</p>
            </div>
            <Button variant="outline" size="sm" onClick={exportBackup} data-testid="button-export-backup">
              <Download className="h-3.5 w-3.5 mr-1.5" /> Export
            </Button>
          </div>
          <Separator />
          <div className="flex items-center justify-between py-2">
            <div>
              <p className="text-sm font-medium">Import Backup</p>
              <p className="text-xs text-muted-foreground">Restore from a previously exported JSON backup</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => document.getElementById('backup-import')?.click()} data-testid="button-import-backup">
              <Upload className="h-3.5 w-3.5 mr-1.5" /> Import
            </Button>
          </div>
          <input id="backup-import" type="file" accept=".json" className="hidden"
            onChange={e => { if (e.target.files?.[0]) importBackup(e.target.files[0]); }} />
          <Separator />
          <div className="flex items-center justify-between py-2">
            <div>
              <p className="text-sm font-medium text-destructive">Clear Transactions</p>
              <p className="text-xs text-muted-foreground">Delete transactions for a specific account or portfolio</p>
            </div>
            <Button variant="destructive" size="sm" onClick={() => { setClearScope({type: 'portfolio'}); setClearDialog(true); }}>
              <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Clear Scope...
            </Button>
          </div>
          <Separator />
          <div className="flex items-center justify-between py-2">
            <div>
              <p className="text-sm font-medium text-destructive">Clear All Data</p>
              <p className="text-xs text-muted-foreground">Permanently delete all portfolios, accounts, and transactions</p>
            </div>
            <Button variant="destructive" size="sm" onClick={() => { setClearScope({type: 'all'}); setClearDialog(true); }} data-testid="button-clear-data">
              <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Clear All Data
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Tax Information (Canada)</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-2">
          <p>Capital gains inclusion rate: 50% (verify with CRA).</p>
          <p>TFSA annual limit: $7,000 (2024). Cumulative room since 2009 for eligible Canadians: $95,000.</p>
          <p>RRSP limit: 18% of prior year earned income, up to $31,560 (2024).</p>
          <p>RESP lifetime contribution limit: $50,000 per beneficiary. CESG: 20% on first $2,500/yr = $500/yr, lifetime max $7,200.</p>
          <p className="text-xs">This app is for tracking purposes only. Consult a tax professional for advice.</p>
        </CardContent>
      </Card>

      <Dialog open={clearDialog} onOpenChange={setClearDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" /> {clearScope.type === 'all' ? 'Clear All Data' : 'Clear Transactions'}
            </DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-4">
            {clearScope.type === 'all' ? (
              <p className="text-sm text-muted-foreground">
                This will permanently delete all portfolios, accounts, securities, transactions, holdings, and contribution records. This action cannot be undone. Export a backup first if you want to keep your data.
              </p>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Select a scope to delete all its transactions and holdings. The portfolio or account will remain, but its transaction history will be wiped.
                </p>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label>Scope Type</Label>
                    <Select value={clearScope.type} onValueChange={(v: any) => setClearScope({type: v})}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="portfolio">Portfolio</SelectItem>
                        <SelectItem value="account">Account</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Target</Label>
                    <Select value={clearScope.id || ''} onValueChange={v => setClearScope(s => ({...s, id: v}))}>
                      <SelectTrigger><SelectValue placeholder="Select target..." /></SelectTrigger>
                      <SelectContent>
                        {clearScope.type === 'portfolio' 
                          ? portfolios.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)
                          : accounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)
                        }
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setClearDialog(false)}>Cancel</Button>
            <Button variant="destructive" onClick={clearData} disabled={clearing || (clearScope.type !== 'all' && !clearScope.id)} data-testid="button-confirm-clear">
              {clearing ? 'Clearing...' : 'Yes, Delete Selected'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
