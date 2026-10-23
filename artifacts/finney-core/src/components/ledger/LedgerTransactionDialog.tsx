import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/SearchableSelect';
import { MathInput } from '@/components/MathInput';
import { formatCurrency } from '@/lib/csvUtils';
import { cn } from '@/lib/utils';
import { Plus, Trash2 } from 'lucide-react';
import type { Account, LedgerTransaction } from '@/lib/db';

export type SplitForm = { categoryId: string; amount: number; memo: string; accountId?: string };

export type TransactionForm = {
  date: string;
  payee: string;
  amount: number;
  accountId: string;
  categoryId: string;
  memo: string;
  status: 'imported' | 'cleared' | 'reconciled' | 'pending';
  transferAccountId?: string;
  splits: SplitForm[];
};

export interface LedgerTransactionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing?: LedgerTransaction;
  form: TransactionForm;
  setForm: React.Dispatch<React.SetStateAction<TransactionForm>>;
  amountSign: 'negative' | 'positive';
  setAmountSign: (sign: 'negative' | 'positive') => void;
  bankingAccounts: Account[];
  accounts: Account[];
  dialogAccountOptions: Array<{ value: string; label: string }>;
  payeeOptions: Array<{ value: string; label: string }>;
  categoryOptions: Array<{ value: string; label: string }>;
  plainCategoryOptions: Array<{ value: string; label: string }>;
  handleCreateCategory?: (query: string) => Promise<string | null>;
  addAnother: boolean;
  setAddAnother: (b: boolean) => void;
  onSave: () => void;
}

export function LedgerTransactionDialog({
  open,
  onOpenChange,
  editing,
  form,
  setForm,
  amountSign,
  setAmountSign,
  bankingAccounts,
  accounts,
  dialogAccountOptions,
  payeeOptions,
  categoryOptions,
  plainCategoryOptions,
  handleCreateCategory,
  addAnother,
  setAddAnother,
  onSave,
}: LedgerTransactionDialogProps) {
  function updateSplit(index: number, field: keyof SplitForm, value: any) {
    setForm(f => {
      const nextSplits = [...f.splits];
      nextSplits[index] = { ...nextSplits[index], [field]: value };
      return { ...f, splits: nextSplits };
    });
  }

  function addSplit() {
    setForm(f => {
      const currentSum = f.splits.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
      const remaining = Number((f.amount - currentSum).toFixed(2));
      const initialAmount = Math.abs(remaining) > 0.0001 ? remaining : 0;
      return {
        ...f,
        splits: [...f.splits, { categoryId: '', amount: initialAmount, memo: '', accountId: '' }]
      };
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[500px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit Transaction' : 'New Transaction'}</DialogTitle>
        </DialogHeader>

        {/* Account Context Visual Highlight Block */}
        <div className="bg-purple-500/10 dark:bg-purple-500/20 border-2 border-purple-500/30 p-3.5 rounded-lg space-y-1.5 -mx-1 mt-1">
          <Label className="text-purple-700 dark:text-purple-400 font-bold text-xs uppercase tracking-wider">Account</Label>
          {bankingAccounts.length > 5 ? (
            <SearchableSelect
              options={dialogAccountOptions}
              value={form.accountId}
              onValueChange={v => {
                const acct = (accounts || []).find(a => a.id === v);
                const isExpense = acct && (acct.type === 'Expenses' || acct.type === 'Credit Card');
                if (isExpense) setAmountSign('negative');
                let amt = form.amount;
                if (isExpense && amt > 0) amt = -amt;
                else if (!isExpense && amt < 0) amt = Math.abs(amt);
                setForm(f => ({ ...f, accountId: v, amount: amt }));
              }}
              placeholder="Select account"
              className="font-semibold text-foreground bg-background border-purple-500/30"
            />
          ) : (
            <Select value={form.accountId} onValueChange={v => {
              const acct = (accounts || []).find(a => a.id === v);
              const isExpense = acct && (acct.type === 'Expenses' || acct.type === 'Credit Card');
              if (isExpense) setAmountSign('negative');
              let amt = form.amount;
              if (isExpense && amt > 0) amt = -amt;
              else if (!isExpense && amt < 0) amt = Math.abs(amt);
              setForm(f => ({ ...f, accountId: v, amount: amt }));
            }}>
              <SelectTrigger className="font-semibold text-foreground bg-background border-purple-500/30">
                <SelectValue placeholder="Select account" />
              </SelectTrigger>
              <SelectContent>
                {bankingAccounts.map(a => <SelectItem key={a.id} value={a.id} className="font-semibold">{a.name} ({a.currency})</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4 py-4">
          <div className="space-y-2 col-span-2">
            <Label>Payee</Label>
            <SearchableSelect
              options={payeeOptions}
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
            {(() => {
              const selectedAcct = (accounts || []).find(a => a.id === form.accountId);
              const isExpenseAcct = selectedAcct && (selectedAcct.type === 'Expenses' || selectedAcct.type === 'Credit Card');
              if (isExpenseAcct) {
                return (
                  <>
                    <Label>Amount</Label>
                    <div className="flex gap-1.5 items-center">
                      <Button
                        type="button"
                        variant={amountSign === 'negative' ? 'default' : 'outline'}
                        size="sm"
                        className={cn('w-10 h-9 text-base font-bold shrink-0', amountSign === 'negative' ? 'bg-rose-600 hover:bg-rose-700 border-rose-600 text-white' : 'text-emerald-600 border-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/20')}
                        onClick={() => {
                          const newSign = amountSign === 'negative' ? 'positive' : 'negative';
                          setAmountSign(newSign);
                          setForm(f => ({ ...f, amount: newSign === 'negative' ? -Math.abs(f.amount) : Math.abs(f.amount) }));
                        }}
                        title={amountSign === 'negative' ? 'Expense (click for refund/credit)' : 'Refund/Credit (click for expense)'}
                      >
                        {amountSign === 'negative' ? '−' : '+'}
                      </Button>
                      <MathInput
                        value={Math.abs(form.amount)}
                        onValueChange={(val: number) => {
                          const abs = Math.abs(val);
                          setForm(f => ({ ...f, amount: amountSign === 'negative' ? -abs : abs }));
                        }}
                        placeholder="50.00"
                        className="flex-1"
                      />
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      {amountSign === 'negative' ? '🔴 Expense — click − to mark as refund/credit' : '🟢 Refund/Credit — click + to mark as expense'}
                    </p>
                  </>
                );
              }
              return (
                <>
                  <Label>Amount</Label>
                  <MathInput
                    value={form.amount}
                    onValueChange={(val: number) => setForm(f => ({ ...f, amount: val }))}
                    placeholder="-50.00 or 10+15"
                  />
                  <p className="text-[10px] text-muted-foreground">Tip: You can use math operators like 10+15</p>
                </>
              );
            })()}
          </div>

          <div className="space-y-2 col-span-2">
            <Label>Category</Label>
            <SearchableSelect
              options={categoryOptions}
              value={form.categoryId}
              onValueChange={v => setForm(f => ({ ...f, categoryId: v }))}
              placeholder="Select category..."
              searchPlaceholder="Search or type Group:Name to create..."
              onCreateNew={handleCreateCategory}
            />
          </div>

          {form.categoryId === 'transfer' && (
            <div className="space-y-2 col-span-2 bg-muted/50 p-3 rounded-md border border-border/50">
              <Label>Transfer Account</Label>
              <SearchableSelect
                options={(accounts || []).filter(a => a.id !== form.accountId).map(a => ({ value: a.id, label: `${a.name} (${a.currency})` }))}
                value={form.transferAccountId || ''}
                onValueChange={v => setForm(f => ({ ...f, transferAccountId: v }))}
                placeholder="Select opposing account..."
                searchPlaceholder="Search accounts..."
              />
            </div>
          )}

          {form.categoryId === 'split' && (() => {
            const splitSum = form.splits.reduce((sum, split) => sum + (Number(split.amount) || 0), 0);
            const remaining = Math.round(((Number(form.amount) || 0) - splitSum + Number.EPSILON) * 100) / 100;
            const isBalanced = Math.abs(remaining) < 0.005;
            return (
              <div className="space-y-4 col-span-2 bg-muted/30 p-4 rounded-md border border-border/50">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">Splits</h4>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold border transition-colors",
                      isBalanced
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                        : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                    )}
                  >
                    {isBalanced ? "✓ Balanced" : `${formatCurrency(remaining)} remaining`}
                  </span>
                </div>
                {form.splits.map((split, i) => (
                  <div key={i} className="space-y-1.5 p-2.5 rounded-md bg-background/60 border border-border/30">
                    <div className="flex gap-2 items-start">
                      <div className="flex-1 space-y-1">
                        <SearchableSelect
                          options={plainCategoryOptions}
                          value={split.categoryId}
                          onValueChange={v => updateSplit(i, 'categoryId', v)}
                          placeholder="Select category..."
                          searchPlaceholder="Search or create..."
                          className="h-8 text-xs py-0"
                          onCreateNew={handleCreateCategory}
                        />
                      </div>
                      <div className="w-24 space-y-1">
                        <MathInput 
                          value={split.amount} 
                          onValueChange={(v: number) => updateSplit(i, 'amount', v)} 
                          className="h-8 text-xs"
                        />
                      </div>
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => setForm(f => ({...f, splits: f.splits.filter((_, idx) => idx !== i)}))}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <div className="flex gap-2 items-center mt-1.5">
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium shrink-0 w-12">Account</span>
                      <Select value={split.accountId || '__parent__'} onValueChange={v => updateSplit(i, 'accountId', v === '__parent__' ? '' : v)}>
                        <SelectTrigger className="h-7 text-xs flex-1">
                          <SelectValue placeholder="Parent account" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__parent__" className="text-xs">Parent account (default)</SelectItem>
                          {bankingAccounts.filter(a => a.id !== form.accountId).map(a => (
                            <SelectItem key={a.id} value={a.id} className="text-xs">{a.name} ({a.currency})</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex gap-2 items-center mt-1.5">
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium shrink-0 w-12">Memo</span>
                      <Input 
                        value={split.memo || ''} 
                        onChange={e => updateSplit(i, 'memo', e.target.value)}
                        className="h-7 text-xs flex-1"
                        placeholder="Split memo..."
                      />
                    </div>
                  </div>
                ))}
                <Button type="button" variant="outline" size="sm" onClick={addSplit} className="w-full text-xs h-8">
                  <Plus className="h-3 w-3 mr-1" /> Add Split Line
                </Button>
              </div>
            );
          })()}

          <div className="space-y-2 col-span-2">
            <Label>Memo / Notes</Label>
            <Input value={form.memo} onChange={e => setForm(f => ({ ...f, memo: e.target.value }))} placeholder="Optional notes" />
          </div>
        </div>
        <DialogFooter className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between w-full border-t pt-4">
          <div className="flex items-center gap-2">
            <Checkbox id="ledger-add-another" checked={addAnother} onCheckedChange={(checked) => setAddAnother(!!checked)} />
            <Label htmlFor="ledger-add-another" className="text-xs text-muted-foreground select-none cursor-pointer">Add another after saving</Label>
          </div>
          <div className="flex gap-2 justify-end w-full sm:w-auto">
            <Button variant="outline" onClick={() => onOpenChange(false)} className="flex-1 sm:flex-initial">Cancel</Button>
            <Button onClick={onSave} className="flex-1 sm:flex-initial">Save Transaction</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
