import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useAppSettings, useAccountPermissions, usePortfolioPermissions } from '../hooks/useFinanceData';
import { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { useAuth } from '../contexts/AuthContext';
import { fetchQuotes } from '@/lib/marketData';
import { db, type Portfolio, type Account } from '@/lib/db';
import { formatCurrency } from '@/lib/csvUtils';
import { Plus, Pencil, Trash2, ChevronDown, ChevronRight, Building2, Eye, EyeOff, Hash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useShowFullNumbers } from '@/hooks/useShowFullNumbers';
import { cn, generateId } from '@/lib/utils';

const ACCOUNT_TYPE_COLORS: Record<string, string> = {
  RRSP: 'bg-blue-100 text-blue-700',
  TFSA: 'bg-emerald-100 text-emerald-700',
  RESP: 'bg-violet-100 text-violet-700',
  'Non-Registered': 'bg-gray-100 text-gray-700',
  LIRA: 'bg-amber-100 text-amber-700',
  FHSA: 'bg-pink-100 text-pink-700',
};

type PortfolioForm = { name: string; description: string };
type AccountForm = {
  name: string; type: Account['type']; currency: 'CAD' | 'USD';
  isMultiCurrency: boolean; secondaryCurrency: 'CAD' | 'USD';
  institution: string; beneficiary: string; portfolioId: string;
  ownership: string;
};

const defaultAccountForm: AccountForm = {
  name: '', type: 'RRSP', currency: 'CAD', isMultiCurrency: false, secondaryCurrency: 'USD', institution: '', beneficiary: '', portfolioId: '', ownership: 'Individual',
};

export default function Portfolios() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [_, setLocation] = useLocation();
  const [showFullNumbers, setShowFullNumbers] = useShowFullNumbers();
  const [isBlurred, setIsBlurred] = useState(true);

  useEffect(() => {
    if (!user) return;
    const remember = localStorage.getItem(`finney_${user.id}_remember_blur_state`) === 'true';
    if (remember) {
      const saved = localStorage.getItem(`finney_${user.id}_hide_portfolios_values`);
      setIsBlurred(saved !== 'false');
    } else {
      setIsBlurred(true);
    }
  }, [user]);

  const toggleBlur = () => {
    setIsBlurred(prev => {
      const nextVal = !prev;
      if (!user) return nextVal;
      const remember = localStorage.getItem(`finney_${user.id}_remember_blur_state`) === 'true';
      if (remember) {
        localStorage.setItem(`finney_${user.id}_hide_portfolios_values`, String(nextVal));
      } else {
        localStorage.removeItem(`finney_${user.id}_hide_portfolios_values`);
      }
      return nextVal;
    });
  };

  const queryClient = useQueryClient();
  const [expandedPortfolios, setExpandedPortfolios] = useState<Set<string>>(new Set());
  const [portfolioDialog, setPortfolioDialog] = useState<{ open: boolean; editing?: Portfolio }>({ open: false });
  const [usdCadRate, setUsdCadRate] = useState<number | null>(null);
  const appSettingsQuery = useAppSettings();

  const [ownershipTypes, setOwnershipTypes] = useState<string[]>([]);
  const [customOwnershipOpen, setCustomOwnershipOpen] = useState(false);
  const [newOwnershipName, setNewOwnershipName] = useState('');

  useEffect(() => {
    if (!user) return;
    const userKey = `finney_${user.id}_ownership_types`;
    const stored = localStorage.getItem(userKey);
    if (stored) {
      try {
        setOwnershipTypes(JSON.parse(stored));
      } catch {
        setOwnershipTypes(['Individual', 'Joint', 'Corporate', 'Trust']);
      }
    } else {
      const storedGlobal = localStorage.getItem('finney_ownership_types');
      if (storedGlobal) {
        try {
          const parsed = JSON.parse(storedGlobal);
          localStorage.setItem(userKey, storedGlobal);
          setOwnershipTypes(parsed);
          return;
        } catch {}
      }
      const defaults = ['Individual', 'Joint', 'Corporate', 'Trust'];
      localStorage.setItem(userKey, JSON.stringify(defaults));
      setOwnershipTypes(defaults);
    }
  }, [user]);

  const addCustomOwnership = () => {
    const trimmed = newOwnershipName.trim();
    if (!trimmed || !user) return;
    if (ownershipTypes.includes(trimmed)) {
      toast({ title: 'Ownership type already exists', variant: 'destructive' });
      return;
    }
    const updated = [...ownershipTypes, trimmed];
    setOwnershipTypes(updated);
    localStorage.setItem(`finney_${user.id}_ownership_types`, JSON.stringify(updated));
    setNewOwnershipName('');
  };

  const removeCustomOwnership = (name: string) => {
    if (name === 'Individual') {
      toast({ title: 'Cannot remove default Individual ownership', variant: 'destructive' });
      return;
    }
    if (!user) return;
    const updated = ownershipTypes.filter(x => x !== name);
    setOwnershipTypes(updated);
    localStorage.setItem(`finney_${user.id}_ownership_types`, JSON.stringify(updated));
    if (accountForm.ownership === name) {
      setAccountForm(f => ({ ...f, ownership: 'Individual' }));
    }
  };

  const [accountDialog, setAccountDialog] = useState<{ open: boolean; editing?: Account; portfolioId?: string }>({ open: false });
  const [portfolioForm, setPortfolioForm] = useState<PortfolioForm>({ name: '', description: '' });
  const [accountForm, setAccountForm] = useState<AccountForm>(defaultAccountForm);

  const [selectedPortfolios, setSelectedPortfolios] = useState<Set<string>>(new Set());

  const homeCurrency = appSettingsQuery.data?.homeCurrency || 'CAD';

  useEffect(() => {
    fetchQuotes(['USDCAD=X']).then(qs => {
      const q = qs.find(x => x.symbol === 'USDCAD=X');
      if (q) setUsdCadRate(q.price);
    }).catch(() => {});
  }, []);
  const [selectedAccounts, setSelectedAccounts] = useState<Set<string>>(new Set());
  const [bulkEditAccountsOpen, setBulkEditAccountsOpen] = useState(false);
  const [bulkAccountForm, setBulkAccountForm] = useState<{ type?: Account['type'] | ''; currency?: 'CAD' | 'USD' | ''; portfolioId?: string }>({});

  const portfolios = usePortfolios().data || [];
  const accounts = useAccounts().data || [];
  const accountPermissions = useAccountPermissions().data || [];
  const portfolioPermissions = usePortfolioPermissions().data || [];
  const holdings = useHoldings().data || [];
  const prices = usePrices().data || [];
  const securities = useSecurities().data || [];

  const hasEditAccessForAccount = (accountId: string) => {
    if (user?.role === 'admin') return true;
    const perm = accountPermissions.find(p => p.accountId === accountId);
    return perm?.permissionLevel === 'edit';
  };

  const hasEditAccessForPortfolio = (portfolioId: string) => {
    if (user?.role === 'admin') return true;
    const perm = portfolioPermissions.find(p => p.portfolioId === portfolioId);
    return perm?.permissionLevel === 'edit';
  };

  const accountHasData = async (accountId: string): Promise<boolean> => {
    try {
      const txs = await db.transactions.where('accountId').equals(accountId).toArray();
      if (txs.length > 0) return true;
    } catch {}
    try {
      const ltxs = await db.ledgerTransactions.where('accountId').equals(accountId).toArray();
      if (ltxs.length > 0) return true;
    } catch {}
    try {
      const holds = await db.holdings.where('accountId').equals(accountId).toArray();
      if (holds.length > 0) return true;
    } catch {}
    try {
      const contrs = await db.contributions.where('accountId').equals(accountId).toArray();
      if (contrs.length > 0) return true;
    } catch {}
    try {
      const splits = await db.ledgerSplits.where('accountId').equals(accountId).toArray();
      if (splits.length > 0) return true;
    } catch {}
    const acc = accounts.find(a => a.id === accountId);
    if (acc?.balances && Object.values(acc.balances).some(b => b !== 0)) return true;
    return false;
  };

  const portfolioHasData = async (portfolioId: string): Promise<boolean> => {
    const portAccounts = accounts.filter(a => a.portfolioId === portfolioId);
    for (const a of portAccounts) {
      if (await accountHasData(a.id)) return true;
    }
    return false;
  };

  const [dataPresence, setDataPresence] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!accounts || accounts.length === 0) return;
    const checkAll = async () => {
      const presence: Record<string, boolean> = {};
      for (const acc of accounts) {
        presence[`account-${acc.id}`] = await accountHasData(acc.id);
      }
      for (const port of portfolios) {
        presence[`portfolio-${port.id}`] = await portfolioHasData(port.id);
      }
      setDataPresence(presence);
    };
    checkAll();
  }, [accounts, portfolios, holdings]);

  const priceMap = new Map((prices || []).map(p => [p.symbol, p]));
  const secMap = new Map((securities || []).map(s => [s.id, s]));

  const calculateAccountValue = (accountId: string, currency: string) => {
    const accHoldings = holdings.filter(h => h.accountId === accountId);
    const acc = accounts.find(a => a.id === accountId);
    
    let cadMv = 0;
    let usdMv = 0;
    const rate = usdCadRate || 1;

    accHoldings.forEach(h => {
      const sec = securities.find(s => s.id === h.securityId);
      const price = sec ? prices.find(p => p.symbol === sec.symbol) : null;
      const shares = Number(h.shares) || 0;
      const avgCost = Number(h.averageCost) || 0;
      const bookVal = (h.bookValue != null && !isNaN(Number(h.bookValue))) ? Number(h.bookValue) : shares * avgCost;
      let mv = bookVal;
      let mvCurrency = acc?.currency || 'CAD';

      if (price && sec && acc) {
        mvCurrency = price.currency || sec.currency || acc.currency;
        mv = shares * price.price;
      }

      if (isNaN(mv)) mv = 0;

      if (mvCurrency === 'CAD') cadMv += mv;
      else if (mvCurrency === 'USD') usdMv += mv;
    });

    const balances = acc?.balances || {};
    const cadCash = balances['CAD'] || 0;
    const usdCash = balances['USD'] || 0;

    let totalHomeCurrency = 0;
    if (homeCurrency === 'CAD') {
      totalHomeCurrency = (cadMv + cadCash) + (usdMv + usdCash) * rate;
    } else {
      totalHomeCurrency = (usdMv + usdCash) + (cadMv + cadCash) / rate;
    }

    return {
      cadMv, usdMv, cadCash, usdCash,
      cadTotal: cadMv + cadCash,
      usdTotal: usdMv + usdCash,
      totalHomeCurrency
    };
  };

  function togglePortfolio(id: string) {
    setExpandedPortfolios(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function openNewPortfolio() {
    setPortfolioForm({ name: '', description: '' });
    setPortfolioDialog({ open: true });
  }

  function openEditPortfolio(p: Portfolio) {
    setPortfolioForm({ name: p.name, description: p.description || '' });
    setPortfolioDialog({ open: true, editing: p });
  }

  async function savePortfolio() {
    if (!portfolioForm.name.trim()) return;
    if (portfolioDialog.editing) {
      await db.portfolios.update(portfolioDialog.editing.id, { name: portfolioForm.name, description: portfolioForm.description });
      toast({ title: 'Portfolio updated' });
    } else {
      await db.portfolios.add({ id: generateId(), name: portfolioForm.name, description: portfolioForm.description, baseCurrency: 'CAD', createdAt: new Date().toISOString() });
      toast({ title: 'Portfolio created' });
    }
    await queryClient.invalidateQueries({ queryKey: ['portfolios'] });
    setPortfolioDialog({ open: false });
  }

  async function deletePortfolio(id: string) {
    if (await portfolioHasData(id)) {
      toast({
        title: "Cannot Delete Portfolio",
        description: "This portfolio has accounts with existing data. Redirecting to settings.",
        variant: "destructive"
      });
      setLocation('/settings');
      return;
    }
    const acctIds = (accounts || []).filter(a => a.portfolioId === id).map(a => a.id);
    await db.transactions.where('accountId').anyOf(acctIds).delete();
    await db.holdings.where('accountId').anyOf(acctIds).delete();
    await db.accounts.where('portfolioId').equals(id).delete();
    await db.portfolios.delete(id);
    await queryClient.invalidateQueries({ queryKey: ['portfolios'] });
    await queryClient.invalidateQueries({ queryKey: ['accounts'] });
    await queryClient.invalidateQueries({ queryKey: ['transactions'] });
    await queryClient.invalidateQueries({ queryKey: ['holdings'] });
    toast({ title: 'Portfolio deleted' });
  }

  function openNewAccount(portfolioId: string) {
    setAccountForm({ ...defaultAccountForm, portfolioId, ownership: 'Individual' });
    setAccountDialog({ open: true, portfolioId });
  }

  function openEditAccount(a: Account) {
    setAccountForm({
      name: a.name, type: a.type, currency: a.currency as any,
      isMultiCurrency: a.isMultiCurrency || false, secondaryCurrency: (a.secondaryCurrency as any) || 'USD',
      institution: a.institution || '', beneficiary: a.beneficiary || '',
      portfolioId: a.portfolioId || '',
      ownership: a.ownership || 'Individual'
    });
    setAccountDialog({ open: true, editing: a });
  }

  async function saveAccount() {
    if (!accountForm.name.trim()) return;
    const data = {
      name: accountForm.name, type: accountForm.type, currency: accountForm.currency,
      isMultiCurrency: accountForm.isMultiCurrency, secondaryCurrency: accountForm.secondaryCurrency,
      institution: accountForm.institution, beneficiary: accountForm.beneficiary,
      portfolioId: accountForm.portfolioId,
      ownership: accountForm.ownership || 'Individual',
    };
    if (accountDialog.editing) {
      await db.accounts.update(accountDialog.editing.id, data);
      toast({ title: 'Account updated' });
    } else {
      await db.accounts.add({ id: generateId(), ...data, createdAt: new Date().toISOString() });
      toast({ title: 'Account created' });
    }
    await queryClient.invalidateQueries({ queryKey: ['accounts'] });
    setAccountDialog({ open: false });
  }

  async function deleteAccount(id: string) {
    if (await accountHasData(id)) {
      toast({
        title: "Cannot Delete Account",
        description: "This account has existing transaction or holding data. Redirecting to settings.",
        variant: "destructive"
      });
      setLocation('/settings');
      return;
    }
    if (!confirm('Delete account? All transactions will be lost.')) return;
    await db.transactions.where('accountId').equals(id).delete();
    await db.holdings.where('accountId').equals(id).delete();
    await db.accounts.delete(id);
    await queryClient.invalidateQueries({ queryKey: ['accounts'] });
    await queryClient.invalidateQueries({ queryKey: ['transactions'] });
    await queryClient.invalidateQueries({ queryKey: ['holdings'] });
    toast({ title: 'Account deleted' });
  }

  function toggleSelectPortfolio(id: string) {
    setSelectedPortfolios(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAccount(id: string) {
    setSelectedAccounts(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function bulkDeletePortfolios() {
    let hasData = false;
    for (const id of Array.from(selectedPortfolios)) {
      if (await portfolioHasData(id)) {
        hasData = true;
        break;
      }
    }
    if (hasData) {
      toast({
        title: "Cannot Delete Portfolios",
        description: "One or more of the selected portfolios contain accounts with existing data. Redirecting to settings.",
        variant: "destructive"
      });
      setLocation('/settings');
      return;
    }
    if (!confirm(`Delete ${selectedPortfolios.size} portfolios and ALL their accounts/transactions?`)) return;
    for (const id of Array.from(selectedPortfolios)) {
      const acctIds = (accounts || []).filter(a => a.portfolioId === id).map(a => a.id);
      await db.transactions.where('accountId').anyOf(acctIds).delete();
      await db.holdings.where('accountId').anyOf(acctIds).delete();
      await db.accounts.where('portfolioId').equals(id).delete();
      await db.portfolios.delete(id);
    }
    await queryClient.invalidateQueries({ queryKey: ['portfolios'] });
    await queryClient.invalidateQueries({ queryKey: ['accounts'] });
    await queryClient.invalidateQueries({ queryKey: ['transactions'] });
    await queryClient.invalidateQueries({ queryKey: ['holdings'] });
    setSelectedPortfolios(new Set());
    toast({ title: 'Portfolios deleted' });
  }

  async function bulkDeleteAccounts() {
    let hasData = false;
    for (const id of Array.from(selectedAccounts)) {
      if (await accountHasData(id)) {
        hasData = true;
        break;
      }
    }
    if (hasData) {
      toast({
        title: "Cannot Delete Accounts",
        description: "One or more of the selected accounts have existing data. Redirecting to settings.",
        variant: "destructive"
      });
      setLocation('/settings');
      return;
    }
    if (!confirm(`Delete ${selectedAccounts.size} accounts and ALL their transactions?`)) return;
    for (const id of Array.from(selectedAccounts)) {
      await db.transactions.where('accountId').equals(id).delete();
      await db.holdings.where('accountId').equals(id).delete();
      await db.accounts.delete(id);
    }
    await queryClient.invalidateQueries({ queryKey: ['accounts'] });
    await queryClient.invalidateQueries({ queryKey: ['transactions'] });
    await queryClient.invalidateQueries({ queryKey: ['holdings'] });
    setSelectedAccounts(new Set());
    toast({ title: 'Accounts deleted' });
  }

  async function bulkSaveAccounts() {
    const updates: any = {};
    if (bulkAccountForm.type) updates.type = bulkAccountForm.type;
    if (bulkAccountForm.currency) updates.currency = bulkAccountForm.currency;
    if (bulkAccountForm.portfolioId) updates.portfolioId = bulkAccountForm.portfolioId;

    if (Object.keys(updates).length === 0) {
      setBulkEditAccountsOpen(false);
      return;
    }

    for (const id of Array.from(selectedAccounts)) {
      await db.accounts.update(id, updates);
    }
    await queryClient.invalidateQueries({ queryKey: ['accounts'] });
    setBulkEditAccountsOpen(false);
    setSelectedAccounts(new Set());
    setBulkAccountForm({});
    toast({ title: 'Accounts updated' });
  }

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold">Portfolios</h1>
            <button
              onClick={toggleBlur}
              className="p-1 hover:bg-muted rounded transition-colors text-muted-foreground hover:text-foreground focus:outline-none cursor-pointer flex items-center justify-center border border-border bg-background shadow-xs shrink-0"
              title={isBlurred ? "Show Info" : "Hide Info"}
            >
              {isBlurred ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>

            <button
              onClick={() => setShowFullNumbers(!showFullNumbers)}
              className={cn(
                "p-1 hover:bg-muted rounded transition-colors focus:outline-none cursor-pointer flex items-center justify-center border shadow-xs shrink-0",
                showFullNumbers 
                  ? "bg-accent text-accent-foreground border-accent" 
                  : "text-muted-foreground hover:text-foreground border-border bg-background"
              )}
              title={showFullNumbers ? "Abbreviate number format" : "Unabbreviate number format"}
            >
              <Hash className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="text-muted-foreground text-sm">Manage portfolios and accounts</p>
        </div>
        {user?.role === 'admin' && (
          <Button onClick={openNewPortfolio} size="sm" data-testid="button-new-portfolio">
            <Plus className="h-4 w-4 mr-1" /> New Portfolio
          </Button>
        )}
      </div>

      {(selectedPortfolios.size > 0 || selectedAccounts.size > 0) && (
        <div className="bg-muted/50 border rounded-lg p-3 flex flex-col gap-2">
          {selectedPortfolios.size > 0 && user?.role === 'admin' && (
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{selectedPortfolios.size} portfolios selected</span>
              <Button size="sm" variant="destructive" onClick={bulkDeletePortfolios}>Delete Portfolios</Button>
            </div>
          )}
          {selectedAccounts.size > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{selectedAccounts.size} accounts selected</span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setBulkEditAccountsOpen(true)}>Edit Accounts</Button>
                {user?.role === 'admin' && (
                  <Button size="sm" variant="destructive" onClick={bulkDeleteAccounts}>Delete Accounts</Button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
        {(portfolios || []).map(portfolio => {
          const portAccounts = (accounts || []).filter(a => a.portfolioId === portfolio.id);
          const totalValue = portAccounts.reduce((s, a) => s + calculateAccountValue(a.id, a.currency).totalHomeCurrency, 0);
          return (
            <Card key={portfolio.id} data-testid={`card-portfolio-${portfolio.id}`} className="flex flex-col h-full glass-card hover:shadow-md transition-shadow">
              <CardHeader className="pb-3 border-b border-border/40">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    {user?.role === 'admin' && (
                      <Checkbox checked={selectedPortfolios.has(portfolio.id)} onCheckedChange={() => toggleSelectPortfolio(portfolio.id)} />
                    )}
                    <div>
                      <CardTitle className="text-base font-bold truncate max-w-[150px]">{portfolio.name}</CardTitle>
                      {portfolio.description && <p className="text-xs text-muted-foreground line-clamp-1">{portfolio.description}</p>}
                    </div>
                  </div>
                  <div className="flex gap-0.5">
                    {hasEditAccessForPortfolio(portfolio.id) && (
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEditPortfolio(portfolio)} data-testid={`button-edit-portfolio-${portfolio.id}`}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {user?.role === 'admin' && !dataPresence[`portfolio-${portfolio.id}`] && (
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => deletePortfolio(portfolio.id)} data-testid={`button-delete-portfolio-${portfolio.id}`}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-4 flex-1 flex flex-col justify-between">
                <div>
                  <div className="mb-4 bg-muted/20 border border-border/30 rounded-lg p-3 flex justify-between items-center">
                    <div>
                      <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Total Value</p>
                      <p className={cn("text-xl font-black transition-all duration-300", isBlurred && "filter blur-md select-none pointer-events-none")}>
                        {formatCurrency(totalValue, homeCurrency)}
                      </p>
                    </div>
                    <Badge variant="outline" className="text-xs font-semibold py-0.5">
                      {portAccounts.length} account{portAccounts.length !== 1 ? 's' : ''}
                    </Badge>
                  </div>
                  
                  <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1 custom-scrollbar">
                    {portAccounts.length === 0 ? (
                      <p className="text-xs text-muted-foreground/50 py-4 italic text-center">No accounts in this portfolio</p>
                    ) : (
                      portAccounts.map(acct => {
                        const v = calculateAccountValue(acct.id, acct.currency);
                        const BANKING_ACCOUNT_TYPES = ['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'];
                        const isBanking = BANKING_ACCOUNT_TYPES.includes(acct.type);
                        
                        return (
                          <div key={acct.id} data-testid={`row-account-${acct.id}`}
                            className="p-2.5 rounded-md bg-muted/40 border border-border/50 hover:bg-muted/60 transition-colors flex flex-col gap-2">
                            <div className="flex items-start justify-between">
                              <div className="flex items-center gap-2 max-w-[70%]">
                                {hasEditAccessForAccount(acct.id) && (
                                  <Checkbox checked={selectedAccounts.has(acct.id)} onCheckedChange={() => toggleSelectAccount(acct.id)} />
                                )}
                                <div className="truncate">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <p className="text-xs font-semibold hover:text-primary transition-colors truncate">
                                      <Link href={isBanking ? `/ledger?account=${acct.id}` : `/transactions?account=${acct.id}`}>{acct.name}</Link>
                                    </p>
                                    {hasEditAccessForAccount(acct.id) && (
                                      <Link href={isBanking ? `/import-expenses?account=${acct.id}` : `/import?account=${acct.id}`} className="text-[10px] text-blue-500 hover:text-blue-600 dark:text-blue-400 dark:hover:text-blue-300 font-semibold underline">
                                        Import
                                      </Link>
                                    )}
                                  </div>
                                  <p className="text-[10px] text-muted-foreground truncate">
                                    {acct.institution ? `${acct.institution} · ` : ''}
                                    {acct.isMultiCurrency ? 'Multi' : acct.currency}
                                    {acct.ownership ? ` · ${acct.ownership}` : ''}
                                  </p>
                                </div>
                              </div>
                              <div className="flex gap-0.5">
                                {hasEditAccessForAccount(acct.id) && (
                                  <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => openEditAccount(acct)} data-testid={`button-edit-account-${acct.id}`}>
                                    <Pencil className="h-3 w-3" />
                                  </Button>
                                )}
                                {user?.role === 'admin' && !dataPresence[`account-${acct.id}`] && (
                                  <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:bg-destructive/10" onClick={() => deleteAccount(acct.id)} data-testid={`button-delete-account-${acct.id}`}>
                                    <Trash2 className="h-3 w-3" />
                                  </Button>
                                )}
                              </div>
                            </div>
                            
                            <div className="flex items-center justify-between text-[11px] border-t border-border/30 pt-1.5 font-mono text-muted-foreground">
                              <span>Total ({homeCurrency})</span>
                              <span className={cn("font-semibold text-foreground transition-all duration-300", isBlurred && "filter blur-md select-none pointer-events-none")}>
                                {formatCurrency(v.totalHomeCurrency, homeCurrency)}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
                
                {hasEditAccessForPortfolio(portfolio.id) && (
                  <Button variant="outline" size="sm" className="w-full mt-3 h-8 text-xs border-dashed border-2 hover:border-solid" onClick={() => openNewAccount(portfolio.id)} data-testid={`button-add-account-${portfolio.id}`}>
                    <Plus className="h-3.5 w-3.5 mr-1" /> Add Account
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Portfolio Dialog */}
      <Dialog open={portfolioDialog.open} onOpenChange={o => setPortfolioDialog({ open: o })}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{portfolioDialog.editing ? 'Edit Portfolio' : 'New Portfolio'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="portfolio-name">Name</Label>
              <Input id="portfolio-name" data-testid="input-portfolio-name" value={portfolioForm.name} onChange={e => setPortfolioForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Primary Portfolio" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="portfolio-desc">Description (optional)</Label>
              <Input id="portfolio-desc" data-testid="input-portfolio-description" value={portfolioForm.description} onChange={e => setPortfolioForm(f => ({ ...f, description: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPortfolioDialog({ open: false })}>Cancel</Button>
            <Button onClick={savePortfolio} data-testid="button-save-portfolio">Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Account Dialog */}
      <Dialog open={accountDialog.open} onOpenChange={o => setAccountDialog({ open: o })}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{accountDialog.editing ? 'Edit Account' : 'New Account'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Account Name</Label>
                <Input data-testid="input-account-name" value={accountForm.name} onChange={e => setAccountForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Main RRSP" />
              </div>
              <div className="space-y-1.5">
                <Label>Type</Label>
                <Select value={accountForm.type} onValueChange={v => setAccountForm(f => ({ ...f, type: v as Account['type'] }))}>
                  <SelectTrigger data-testid="select-account-type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(['RRSP', 'TFSA', 'RESP', 'Non-Registered', 'LIRA', 'FHSA'] as const).map(t => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Primary Currency</Label>
                  <Select value={accountForm.currency} onValueChange={v => setAccountForm(f => ({ ...f, currency: v as 'CAD' | 'USD' }))}>
                    <SelectTrigger data-testid="select-account-currency"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CAD">CAD</SelectItem>
                      <SelectItem value="USD">USD</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center space-x-2 pt-2">
                  <Checkbox 
                    id="is-multi-currency" 
                    checked={accountForm.isMultiCurrency} 
                    onCheckedChange={(c) => setAccountForm(f => ({ ...f, isMultiCurrency: !!c }))} 
                  />
                  <Label htmlFor="is-multi-currency">Multi-Currency Account</Label>
                </div>
                {accountForm.isMultiCurrency && (
                  <div className="space-y-1.5 animate-in fade-in zoom-in-95 duration-200">
                    <Label>Secondary Currency</Label>
                    <Select value={accountForm.secondaryCurrency} onValueChange={v => setAccountForm(f => ({ ...f, secondaryCurrency: v as 'CAD' | 'USD' }))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="CAD">CAD</SelectItem>
                        <SelectItem value="USD">USD</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              <div className="space-y-1.5">
                <Label>Institution</Label>
                <Input data-testid="input-account-institution" value={accountForm.institution} onChange={e => setAccountForm(f => ({ ...f, institution: e.target.value }))} placeholder="e.g. Questrade" />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label>Ownership</Label>
                  <Button variant="link" className="h-auto p-0 text-xs text-blue-500 hover:text-blue-600" onClick={(e) => { e.preventDefault(); setCustomOwnershipOpen(true); }}>
                    Customize
                  </Button>
                </div>
                <Select value={accountForm.ownership || 'Individual'} onValueChange={v => setAccountForm(f => ({ ...f, ownership: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ownershipTypes.map(t => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {accountForm.type === 'RESP' && (
              <div className="space-y-1.5">
                <Label>Beneficiary (Child Name)</Label>
                <Input data-testid="input-account-beneficiary" value={accountForm.beneficiary} onChange={e => setAccountForm(f => ({ ...f, beneficiary: e.target.value }))} placeholder="Child's name" />
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Portfolio</Label>
              <Select value={accountForm.portfolioId} onValueChange={v => setAccountForm(f => ({ ...f, portfolioId: v }))}>
                <SelectTrigger data-testid="select-account-portfolio"><SelectValue placeholder="Select portfolio" /></SelectTrigger>
                <SelectContent>
                  {(portfolios || []).map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccountDialog({ open: false })}>Cancel</Button>
            <Button onClick={saveAccount} data-testid="button-save-account">Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkEditAccountsOpen} onOpenChange={setBulkEditAccountsOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Bulk Edit Accounts</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Portfolio</Label>
              <Select value={bulkAccountForm.portfolioId} onValueChange={v => setBulkAccountForm(f => ({ ...f, portfolioId: v }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  {(portfolios || []).map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Type</Label>
                <Select value={bulkAccountForm.type} onValueChange={v => setBulkAccountForm(f => ({ ...f, type: v as any }))}>
                  <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                  <SelectContent>
                    {(['RRSP', 'TFSA', 'RESP', 'Non-Registered', 'LIRA', 'FHSA'] as const).map(t => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Currency</Label>
                <Select value={bulkAccountForm.currency} onValueChange={v => setBulkAccountForm(f => ({ ...f, currency: v as any }))}>
                  <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CAD">CAD</SelectItem>
                    <SelectItem value="USD">USD</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkEditAccountsOpen(false)}>Cancel</Button>
            <Button onClick={bulkSaveAccounts}>Apply to {selectedAccounts.size} accounts</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Custom Ownership Manager Dialog */}
      <Dialog open={customOwnershipOpen} onOpenChange={setCustomOwnershipOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Customize Ownership Types</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="flex gap-2">
              <Input
                placeholder="New ownership name, e.g. Joint Wife"
                value={newOwnershipName}
                onChange={e => setNewOwnershipName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addCustomOwnership()}
              />
              <Button onClick={addCustomOwnership}>Add</Button>
            </div>
            
            <div className="border rounded-md divide-y divide-border/60 max-h-48 overflow-y-auto bg-muted/10">
              {ownershipTypes.map(name => (
                <div key={name} className="flex items-center justify-between p-2 text-sm">
                  <span>{name}</span>
                  {name !== 'Individual' ? (
                    <Button variant="ghost" size="sm" className="h-7 px-2 text-destructive hover:bg-destructive/10" onClick={() => removeCustomOwnership(name)}>
                      Delete
                    </Button>
                  ) : (
                    <span className="text-[10px] text-muted-foreground font-semibold px-2">System Default</span>
                  )}
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setCustomOwnershipOpen(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

