import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/SearchableSelect';
import { formatCurrency } from '@/lib/csvUtils';
import { fetchQuotes, searchSymbols } from '@/lib/marketData';
import { apiFetch } from '@/lib/api';
import { db, type Transaction, type Account, type Security } from '@/lib/db';
import { useAssetCategories } from '@/hooks/useFinanceData';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/use-toast';

export type TxForm = Omit<Transaction, 'id' | 'createdAt'> & { 
  id?: string; 
  commission?: number; 
  taxYear?: number; 
  notes?: string; 
  targetCurrency?: 'CAD' | 'USD' | string; 
  targetAmount?: number; 
  transferAccountId?: string;
  isCleared?: boolean;
  isImported?: boolean;
};

export interface TransactionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: TxForm;
  setForm: React.Dispatch<React.SetStateAction<TxForm>>;
  isSaving: boolean;
  onSave: () => void;
  addAnother: boolean;
  setAddAnother: (v: boolean) => void;
  investmentAccounts: Account[];
  dialogInvestmentAccountOptions: Array<{ value: string; label: string }>;
  allTx: Transaction[];
  txTypeOptions: Array<{ value: string; label: string }>;
  securityOptions: Array<{ value: string; label: string }>;
  securities: Security[];
  typeMap: Map<string, any>;
}

export function TransactionDialog({
  open,
  onOpenChange,
  form,
  setForm,
  isSaving,
  onSave,
  addAnother,
  setAddAnother,
  investmentAccounts,
  dialogInvestmentAccountOptions,
  allTx,
  txTypeOptions,
  securityOptions,
  securities,
  typeMap,
}: TransactionDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const assetCategoriesQuery = useAssetCategories();
  const assetCategories = assetCategoriesQuery.data || [];

  const [newSecDialog, setNewSecDialog] = useState<{ open: boolean; symbol: string } | null>(null);
  const [newSecName, setNewSecName] = useState('');
  const [newSecCurrency, setNewSecCurrency] = useState<'CAD' | 'USD'>('USD');
  const [newSecType, setNewSecType] = useState<'Stock' | 'ETF' | 'Mutual Fund' | 'Bond' | 'GIC' | 'Cash' | 'Other'>('ETF');
  const [isSavingNewSec, setIsSavingNewSec] = useState(false);
  const [isFetchingQuote, setIsFetchingQuote] = useState(false);

  useEffect(() => {
    if (newSecDialog?.open && newSecDialog.symbol) {
      const cleanSymbol = newSecDialog.symbol.trim().toUpperCase();
      setNewSecName(cleanSymbol);
      setNewSecCurrency(cleanSymbol.endsWith('.TO') ? 'CAD' : 'USD');
      setNewSecType('ETF');
      setIsFetchingQuote(true);

      fetchQuotes([cleanSymbol])
        .then(quotes => {
          const quote = quotes.find(q => q.symbol.toUpperCase() === cleanSymbol);
          if (quote && quote.currency) {
            const cur = quote.currency.toUpperCase();
            if (cur === 'CAD' || cur === 'USD') {
              setNewSecCurrency(cur as 'CAD' | 'USD');
            }
          }
        })
        .catch(err => {
          console.warn("Failed to auto-fetch Yahoo Quote for security:", err);
        });

      searchSymbols(cleanSymbol)
        .then(results => {
          const res = results.find(r => r.symbol.toUpperCase() === cleanSymbol);
          if (res) {
            if (res.shortname) setNewSecName(res.shortname);
            if (res.type) {
              const typeLower = res.type.toLowerCase();
              if (typeLower.includes('equity')) setNewSecType('Stock');
              else if (typeLower.includes('etf')) setNewSecType('ETF');
              else if (typeLower.includes('mutualfund')) setNewSecType('Mutual Fund');
            }
          }
        })
        .catch(err => {
          console.warn("Failed to search Yahoo symbol info:", err);
        })
        .finally(() => {
          setIsFetchingQuote(false);
        });
    }
  }, [newSecDialog]);

  async function saveNewSecurity() {
    if (!newSecDialog?.symbol || !newSecName.trim() || isSavingNewSec) return;
    setIsSavingNewSec(true);
    const cleanSymbol = newSecDialog.symbol.trim().toUpperCase();
    const cleanName = newSecName.trim();

    try {
      const conflict = securities.find((s: any) => s.symbol.toUpperCase() === cleanSymbol);
      if (conflict) {
        setForm(f => ({ ...f, securityId: conflict.id, currency: conflict.currency }));
        setNewSecDialog(null);
        toast({ title: "Security already exists", description: `Selected existing entry for ${cleanSymbol}.` });
        return;
      }

      const otherCatId = assetCategories.find((c: any) => c.name.toLowerCase() === 'other')?.id || 'other';
      const newSecId = crypto.randomUUID();
      const newSec = {
        id: newSecId,
        symbol: cleanSymbol,
        name: cleanName,
        type: newSecType,
        currency: newSecCurrency,
        assetClass: 'Other',
        assetAllocations: JSON.stringify([{ categoryId: otherCatId, weight: 1.0 }])
      };

      await db.securities.add(newSec);

      apiFetch(`/finance/securities/${newSecId}/refresh-yahoo-data`, { method: 'POST' })
        .catch(err => console.warn("Auto Yahoo allocation load failed:", err));

      await queryClient.invalidateQueries({ queryKey: ['securities'] });
      await queryClient.invalidateQueries({ queryKey: ['prices'] });

      setForm(f => ({ ...f, securityId: newSecId, currency: newSecCurrency }));
      setNewSecDialog(null);

      toast({
        title: "Security created",
        description: `Successfully created ${cleanSymbol} — ${cleanName}`,
      });
    } catch (err: any) {
      toast({
        title: "Error creating security",
        description: err.message || "Failed to create security.",
        variant: "destructive"
      });
    } finally {
      setIsSavingNewSec(false);
    }
  }

  function handleAmountChange(val: string) {
    const amount = parseFloat(val) || 0;
    setForm(f => {
      const next = { ...f, amount };
      if (next.shares && !next.price) next.price = amount / next.shares;
      else if (next.price && !next.shares) next.shares = amount / next.price;
      else if (next.shares && next.price) next.price = amount / next.shares;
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

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-[500px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form.id ? 'Edit Transaction' : 'New Transaction'}</DialogTitle>
          </DialogHeader>

          {/* Account Context Visual Highlight Block */}
          <div className="bg-emerald-500/10 dark:bg-emerald-500/20 border-2 border-emerald-500/30 p-3 rounded-lg space-y-1.5 -mx-1 mt-1">
            <Label className="text-emerald-700 dark:text-emerald-400 font-bold text-xs uppercase tracking-wider">Account</Label>
            {investmentAccounts.length > 5 ? (
              <SearchableSelect
                options={dialogInvestmentAccountOptions}
                value={form.accountId}
                onValueChange={v => setForm(f => {
                  const recentTx = allTx.find(x => x.accountId === v);
                  const defaultCurrency = recentTx ? recentTx.currency : 'CAD';
                  return { ...f, accountId: v, currency: defaultCurrency as any };
                })}
                placeholder="Select account"
                className="font-semibold text-foreground bg-background border-emerald-500/30"
              />
            ) : (
              <Select value={form.accountId} onValueChange={v => setForm(f => {
                const recentTx = allTx.find(x => x.accountId === v);
                const defaultCurrency = recentTx ? recentTx.currency : 'CAD';
                return { ...f, accountId: v, currency: defaultCurrency as any };
              })}>
                <SelectTrigger className="font-semibold text-foreground bg-background border-emerald-500/30" data-testid="select-tx-account">
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  {investmentAccounts.map(a => <SelectItem key={a.id} value={a.id} className="font-semibold">{a.name} ({a.currency})</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 py-2">
            <div className="space-y-1.5">
              <Label>Date</Label>
              <Input
                type="date"
                data-testid="input-tx-date"
                value={form.date ? form.date.split('T')[0] : ''}
                onChange={e => setForm(f => ({ ...f, date: e.target.value }))}
              />
            </div>
            
            <div className="space-y-1.5">
              <Label>Transaction Type</Label>
              <SearchableSelect
                options={txTypeOptions}
                value={form.type}
                onValueChange={v => setForm(f => ({ ...f, type: v as Transaction['type'] }))}
                placeholder="Select type..."
                searchPlaceholder="Search type..."
              />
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
              <Label>{(form.type === 'currency_conversion' || form.type === 'Currency Conversion') ? 'Source Amount' : 'Amount'}</Label>
              <Input
                type="number"
                step="0.01"
                data-testid="input-tx-amount"
                value={form.amount}
                onChange={e => handleAmountChange(e.target.value)}
              />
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
                  <Label>Target Amount (Received)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    data-testid="input-tx-target-amount"
                    value={form.targetAmount || ''}
                    onChange={e => setForm(f => ({ ...f, targetAmount: parseFloat(e.target.value) || 0 }))}
                  />
                </div>
              </>
            )}

            {(form.type === 'Transfer In' || form.type === 'Transfer Out') && (
              <div className="col-span-2 space-y-1.5 bg-cyan-500/5 dark:bg-cyan-500/10 border border-cyan-500/20 p-2.5 rounded-md">
                <Label className="text-cyan-700 dark:text-cyan-400 font-semibold text-xs">Transfer Destination/Source Account</Label>
                {investmentAccounts.filter(a => a.id !== form.accountId).length > 5 ? (
                  <SearchableSelect
                    options={investmentAccounts.filter(a => a.id !== form.accountId).map(a => ({ value: a.id, label: `${a.name} (${a.currency})` }))}
                    value={form.transferAccountId || ''}
                    onValueChange={v => setForm(f => ({ ...f, transferAccountId: v }))}
                    placeholder="Select opposing account"
                    className="border-cyan-500/30 bg-background"
                  />
                ) : (
                  <Select value={form.transferAccountId || ''} onValueChange={v => setForm(f => ({ ...f, transferAccountId: v }))}>
                    <SelectTrigger className="border-cyan-500/30 bg-background"><SelectValue placeholder="Select opposing account" /></SelectTrigger>
                    <SelectContent>
                      {investmentAccounts.filter(a => a.id !== form.accountId).map(a => (
                        <SelectItem key={a.id} value={a.id}>{a.name} ({a.currency})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <p className="text-[10px] text-muted-foreground mt-1">Creating a transfer will automatically create a matching transaction in the target account.</p>
              </div>
            )}

            <div className="col-span-2 space-y-1.5">
              <Label>Security (optional)</Label>
              <SearchableSelect
                options={securityOptions}
                value={form.securityId || ''}
                onValueChange={v => {
                  if (v && !securities.some(s => s.id === v)) {
                    setNewSecDialog({ open: true, symbol: v });
                  } else {
                    const secId = v === '' ? undefined : v;
                    const sec = securities?.find(s => s.id === secId);
                    setForm(f => ({ ...f, securityId: secId, currency: sec && sec.currency ? (sec.currency as 'CAD'|'USD') : f.currency }));
                  }
                }}
                allowCustom
                placeholder="Select security (or none)"
                searchPlaceholder="Search security..."
              />
            </div>

            <div className="space-y-1.5">
              <Label>Shares (optional)</Label>
              <Input
                type="number"
                step="0.0001"
                data-testid="input-tx-shares"
                value={form.shares ?? ''}
                onChange={e => handleSharesChange(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Price/Share (optional)</Label>
              <Input
                type="number"
                step="0.0001"
                data-testid="input-tx-price"
                value={form.price ?? ''}
                onChange={e => handlePriceChange(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Commission (optional)</Label>
              <Input
                type="number"
                step="0.01"
                data-testid="input-tx-commission"
                value={form.commission ?? ''}
                onChange={e => setForm(f => ({ ...f, commission: e.target.value ? parseFloat(e.target.value) : undefined }))}
              />
            </div>
            {form.type !== 'currency_conversion' && form.type !== 'Currency Conversion' && (
              <div className="space-y-1.5">
                <Label>Net Amount (Cash Impact)</Label>
                <Input
                  type="text"
                  disabled
                  value={(() => {
                    const amt = Math.abs(form.amount || 0);
                    const c = Math.abs(form.commission || 0);
                    let net = amt;
                    const type = form.type || '';
                    const tDef = typeMap.get(type.toLowerCase());
                    if (tDef) {
                      if (tDef.cashImpact === 'decrease') {
                        net = amt + c;
                        net = -net;
                      } else if (tDef.cashImpact === 'increase') {
                        net = (amt - c);
                      } else {
                        net = -c;
                      }
                    }
                    if (!form.amount && !form.commission && form.amount !== 0) return '';
                    return formatCurrency(net, form.currency as "CAD" | "USD");
                  })()}
                  className="bg-muted text-muted-foreground font-mono text-xs"
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Tax Year (optional)</Label>
              <Input
                type="number"
                data-testid="input-tx-taxyear"
                value={form.taxYear ?? ''}
                onChange={e => setForm(f => ({ ...f, taxYear: e.target.value ? parseInt(e.target.value) : undefined }))}
              />
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label>Notes</Label>
              <Input
                data-testid="input-tx-notes"
                value={form.notes || ''}
                onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between w-full border-t pt-4">
            <div className="flex items-center gap-2">
              <Checkbox id="add-another" checked={addAnother} onCheckedChange={(checked) => setAddAnother(!!checked)} />
              <Label htmlFor="add-another" className="text-xs text-muted-foreground select-none cursor-pointer">Add another after saving</Label>
            </div>
            <div className="flex gap-2 justify-end w-full sm:w-auto">
              <Button variant="outline" onClick={() => onOpenChange(false)} className="flex-1 sm:flex-initial">Cancel</Button>
              <Button onClick={onSave} disabled={isSaving} data-testid="button-save-tx" className="flex-1 sm:flex-initial">{isSaving ? 'Saving...' : 'Save'}</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add New Security Dialog */}
      <Dialog open={!!newSecDialog?.open} onOpenChange={(o) => !o && setNewSecDialog(null)}>
        <DialogContent className="max-w-[450px]">
          <DialogHeader>
            <DialogTitle>Add New Security</DialogTitle>
            <p className="text-sm text-muted-foreground">
              Create a new security configuration. Ticker information will be auto-loaded if available on Yahoo Finance.
            </p>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="new-sec-symbol" className="text-xs">Ticker Symbol</Label>
                <Input
                  id="new-sec-symbol"
                  disabled
                  value={newSecDialog?.symbol || ''}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-sec-name" className="text-xs">Security Name</Label>
                <Input
                  id="new-sec-name"
                  placeholder={isFetchingQuote ? "Loading quote name..." : "e.g. Manulife US REIT"}
                  value={newSecName}
                  onChange={(e) => setNewSecName(e.target.value)}
                  disabled={isFetchingQuote}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="new-sec-type" className="text-xs">Security Type</Label>
                <Select value={newSecType} onValueChange={(v: any) => setNewSecType(v)}>
                  <SelectTrigger id="new-sec-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Stock">Stock</SelectItem>
                    <SelectItem value="ETF">ETF</SelectItem>
                    <SelectItem value="Mutual Fund">Mutual Fund</SelectItem>
                    <SelectItem value="Bond">Bond</SelectItem>
                    <SelectItem value="GIC">GIC</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-sec-currency" className="text-xs">Currency</Label>
                <Select value={newSecCurrency} onValueChange={(v: any) => setNewSecCurrency(v)}>
                  <SelectTrigger id="new-sec-currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CAD">CAD</SelectItem>
                    <SelectItem value="USD">USD</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-[10px] text-muted-foreground mt-2">
              Note: This will automatically allocate 100% of the asset distribution to the "Other" category. You can modify allocations later on the Settings or Target Allocation pages.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewSecDialog(null)}>Cancel</Button>
            <Button onClick={saveNewSecurity} disabled={isSavingNewSec || isFetchingQuote || !newSecName.trim()}>
              {isSavingNewSec ? "Saving..." : "Add Security"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
