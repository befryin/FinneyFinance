import React, { useState, useEffect } from "react";
import {
  type Account,
  type ExpenseCategory,
  type LedgerTransaction,
  type LedgerRecurringTransaction,
} from "@/lib/db";
import { type SplitForm } from "./LedgerTransactionDialog";
import { SplitTaxPopover, type AppliedTaxInfo } from "./SplitTaxPopover";
import { formatTaxRate, type TaxRate } from "@/lib/taxRates";
import { type TransactionDuplicateGroup } from "@workspace/finance-logic";
import { formatCurrency } from "@/lib/csvUtils";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { MathInput } from "@/components/MathInput";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Plus, Trash2, ArrowRightLeft, Check } from "lucide-react";

export type RecurringTransactionForm = {
  accountId: string;
  payee: string;
  amount: number;
  categoryId: string;
  transferAccountId: string;
  memo: string;
  frequency: "daily" | "weekly" | "biweekly" | "monthly" | "annually";
  startDate: string;
  nextDueDate: string;
  isActive: boolean;
  splits: SplitForm[];
};

interface LedgerRecurringDialogProps {
  recurringDialog: {
    open: boolean;
    editing?: LedgerRecurringTransaction;
  };
  setRecurringDialog: React.Dispatch<
    React.SetStateAction<{
      open: boolean;
      editing?: LedgerRecurringTransaction;
    }>
  >;
  recurringForm: RecurringTransactionForm;
  setRecurringForm: React.Dispatch<React.SetStateAction<RecurringTransactionForm>>;
  recurringAmountSign: "negative" | "positive";
  setRecurringAmountSign: React.Dispatch<React.SetStateAction<"negative" | "positive">>;
  accounts: Account[];
  bankingAccounts: Account[];
  dialogAccountOptions: { value: string; label: string }[];
  payeeOptions: { value: string; label: string }[];
  categoryOptions: { value: string; label: string; group?: string }[];
  plainCategoryOptions: { value: string; label: string; group?: string }[];
  taxRates?: TaxRate[];
  updateRecurringSplit: (
    idx: number,
    field: keyof SplitForm,
    value: string | number,
  ) => void;
  addRecurringSplit: () => void;
  saveRecurring: () => void;
}

export function LedgerRecurringDialog({
  recurringDialog,
  setRecurringDialog,
  recurringForm,
  setRecurringForm,
  recurringAmountSign,
  setRecurringAmountSign,
  accounts,
  bankingAccounts,
  dialogAccountOptions,
  payeeOptions,
  categoryOptions,
  plainCategoryOptions,
  taxRates = [],
  updateRecurringSplit,
  addRecurringSplit,
  saveRecurring,
}: LedgerRecurringDialogProps) {
  const [selectedTaxId, setSelectedTaxId] = useState<string>(() => taxRates[0]?.id || "");
  const [appliedTaxByIdx, setAppliedTaxByIdx] = useState<Record<number, AppliedTaxInfo>>({});

  useEffect(() => {
    if (!recurringDialog.open) {
      setAppliedTaxByIdx({});
    }
  }, [recurringDialog.open, recurringDialog.editing?.id]);

  useEffect(() => {
    if (taxRates.length > 0 && !taxRates.some((t) => t.id === selectedTaxId)) {
      setSelectedTaxId(taxRates[0]!.id);
    }
  }, [taxRates, selectedTaxId]);

  const selectedAccountCurrency =
    ((accounts || []).find((a) => a.id === recurringForm.accountId)?.currency as "CAD" | "USD") || "CAD";

  const handleRecurringSplitAmountChange = (idx: number, val: number) => {
    setAppliedTaxByIdx((prev) => {
      if (!(idx in prev)) return prev;
      const next = { ...prev };
      delete next[idx];
      return next;
    });
    updateRecurringSplit(idx, "amount", val);
  };

  const handleRemoveRecurringSplit = (index: number) => {
    setRecurringForm((f) => ({
      ...f,
      splits: f.splits.filter((_, idx) => idx !== index),
    }));
    setAppliedTaxByIdx((prev) => {
      const next: Record<number, AppliedTaxInfo> = {};
      Object.entries(prev).forEach(([k, info]) => {
        const idx = Number(k);
        if (idx < index) next[idx] = info;
        else if (idx > index) next[idx - 1] = info;
      });
      return next;
    });
  };

  const handleApplyRecurringSplitTax = (
    idx: number,
    tax: TaxRate,
    newAmount: number,
    taxAmount: number,
  ) => {
    const originalAmount = Number(recurringForm.splits[idx]?.amount) || 0;
    updateRecurringSplit(idx, "amount", newAmount);
    setAppliedTaxByIdx((prev) => ({
      ...prev,
      [idx]: {
        taxId: tax.id,
        name: tax.name,
        rate: tax.rate,
        originalAmount,
        taxAmount,
      },
    }));
  };

  const handleRevertRecurringSplitTax = (idx: number) => {
    const info = appliedTaxByIdx[idx];
    if (!info) return;
    updateRecurringSplit(idx, "amount", info.originalAmount);
    setAppliedTaxByIdx((prev) => {
      const next = { ...prev };
      delete next[idx];
      return next;
    });
  };

  return (
    <Dialog
      open={recurringDialog.open}
      onOpenChange={(o) => setRecurringDialog({ open: o })}
    >
      <DialogContent className="max-w-[540px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {recurringDialog.editing
              ? "Edit Recurring Schedule"
              : "New Recurring Schedule"}
          </DialogTitle>
        </DialogHeader>

        {/* Account Context */}
        <div className="bg-purple-500/10 dark:bg-purple-500/20 border-2 border-purple-500/30 p-3.5 rounded-lg space-y-1.5 -mx-1 mt-1">
          <Label className="text-purple-700 dark:text-purple-400 font-bold text-xs uppercase tracking-wider">
            Account
          </Label>
          {bankingAccounts.length > 5 ? (
            <SearchableSelect
              options={dialogAccountOptions}
              value={recurringForm.accountId}
              onValueChange={(v) => {
                const acct = (accounts || []).find((a) => a.id === v);
                const isExpense =
                  acct &&
                  (acct.type === "Expenses" || acct.type === "Credit Card");
                if (isExpense) setRecurringAmountSign("negative");
                let amt = recurringForm.amount;
                if (isExpense && amt > 0) amt = -amt;
                else if (!isExpense && amt < 0) amt = Math.abs(amt);
                setRecurringForm((f) => ({
                  ...f,
                  accountId: v,
                  amount: amt,
                }));
              }}
              placeholder="Select account"
              className="font-semibold text-foreground bg-background border-purple-500/30"
            />
          ) : (
            <Select
              value={recurringForm.accountId}
              onValueChange={(v) => {
                const acct = (accounts || []).find((a) => a.id === v);
                const isExpense =
                  acct &&
                  (acct.type === "Expenses" || acct.type === "Credit Card");
                if (isExpense) setRecurringAmountSign("negative");
                let amt = recurringForm.amount;
                if (isExpense && amt > 0) amt = -amt;
                else if (!isExpense && amt < 0) amt = Math.abs(amt);
                setRecurringForm((f) => ({
                  ...f,
                  accountId: v,
                  amount: amt,
                }));
              }}
            >
              <SelectTrigger className="font-semibold text-foreground bg-background border-purple-500/30">
                <SelectValue placeholder="Select account" />
              </SelectTrigger>
              <SelectContent>
                {bankingAccounts.map((a) => (
                  <SelectItem
                    key={a.id}
                    value={a.id}
                    className="font-semibold"
                  >
                    {a.name} ({a.currency})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4 py-4">
          <div className="space-y-2 col-span-2">
            <Label>Payee</Label>
            <SearchableSelect
              options={payeeOptions}
              value={recurringForm.payee}
              onValueChange={(v) =>
                setRecurringForm((f) => ({ ...f, payee: v }))
              }
              allowCustom
              placeholder="Select or type payee..."
              searchPlaceholder="Search payees..."
            />
          </div>

          <div className="space-y-2">
            <Label>Start Date</Label>
            <Input
              type="date"
              value={recurringForm.startDate}
              onChange={(e) =>
                setRecurringForm((f) => ({ ...f, startDate: e.target.value }))
              }
            />
          </div>

          <div className="space-y-2">
            <Label>Next Due Date</Label>
            <Input
              type="date"
              value={recurringForm.nextDueDate}
              onChange={(e) =>
                setRecurringForm((f) => ({
                  ...f,
                  nextDueDate: e.target.value,
                }))
              }
            />
          </div>

          <div className="space-y-2">
            {(() => {
              const selectedAcct = (accounts || []).find(
                (a) => a.id === recurringForm.accountId,
              );
              const isExpenseAcct =
                selectedAcct &&
                (selectedAcct.type === "Expenses" ||
                  selectedAcct.type === "Credit Card");
              if (isExpenseAcct) {
                return (
                  <>
                    <Label>Amount</Label>
                    <div className="flex gap-1.5 items-center">
                      <Button
                        type="button"
                        variant={
                          recurringAmountSign === "negative"
                            ? "default"
                            : "outline"
                        }
                        size="sm"
                        className={cn(
                          "w-10 h-9 text-base font-bold shrink-0",
                          recurringAmountSign === "negative"
                            ? "bg-rose-600 hover:bg-rose-700 border-rose-600"
                            : "text-emerald-600 border-emerald-400 hover:bg-emerald-50",
                        )}
                        onClick={() => {
                          const newSign =
                            recurringAmountSign === "negative"
                              ? "positive"
                              : "negative";
                          setRecurringAmountSign(newSign);
                          setRecurringForm((f) => ({
                            ...f,
                            amount:
                              newSign === "negative"
                                ? -Math.abs(f.amount)
                                : Math.abs(f.amount),
                          }));
                        }}
                        title={
                          recurringAmountSign === "negative"
                            ? "Expense (click for refund/credit)"
                            : "Refund/Credit (click for expense)"
                        }
                      >
                        {recurringAmountSign === "negative" ? "−" : "+"}
                      </Button>
                      <MathInput
                        value={Math.abs(recurringForm.amount)}
                        onValueChange={(val) => {
                          const abs = Math.abs(val);
                          setRecurringForm((f) => ({
                            ...f,
                            amount:
                              recurringAmountSign === "negative" ? -abs : abs,
                          }));
                        }}
                        placeholder="50.00"
                        className="flex-1"
                      />
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      {recurringAmountSign === "negative"
                        ? "🔴 Expense — click − to mark as refund/credit"
                        : "🟢 Refund/Credit — click + to mark as expense"}
                    </p>
                  </>
                );
              }
              return (
                <>
                  <Label>Amount</Label>
                  <MathInput
                    value={recurringForm.amount}
                    onValueChange={(val) =>
                      setRecurringForm((f) => ({ ...f, amount: val }))
                    }
                    placeholder="-50.00 or 10+15"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Tip: You can use math operators like 10+15
                  </p>
                </>
              );
            })()}
          </div>

          <div className="space-y-2">
            <Label>Frequency</Label>
            <Select
              value={recurringForm.frequency}
              onValueChange={(v) =>
                setRecurringForm((f) => ({ ...f, frequency: v as any }))
              }
            >
              <SelectTrigger>
                <SelectValue placeholder="Select frequency" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="daily">Daily</SelectItem>
                <SelectItem value="weekly">Weekly</SelectItem>
                <SelectItem value="biweekly">Bi-weekly</SelectItem>
                <SelectItem value="monthly">Monthly</SelectItem>
                <SelectItem value="annually">Annually</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2 col-span-2">
            <Label>Category</Label>
            <SearchableSelect
              options={categoryOptions}
              value={recurringForm.categoryId}
              onValueChange={(v) =>
                setRecurringForm((f) => ({ ...f, categoryId: v }))
              }
              placeholder="Select category..."
              searchPlaceholder="Search categories..."
            />
          </div>

          {recurringForm.categoryId === "transfer" && (
            <div className="space-y-2 col-span-2 bg-muted/50 p-3 rounded-md border border-border/50">
              <Label>Transfer Account</Label>
              <SearchableSelect
                options={(accounts || [])
                  .filter((a) => a.id !== recurringForm.accountId)
                  .map((a) => ({
                    value: a.id,
                    label: `${a.name} (${a.currency})`,
                  }))}
                value={recurringForm.transferAccountId}
                onValueChange={(v) =>
                  setRecurringForm((f) => ({ ...f, transferAccountId: v }))
                }
                placeholder="Select opposing account..."
                searchPlaceholder="Search accounts..."
              />
            </div>
          )}

          {recurringForm.categoryId === "split" && (
            <div className="space-y-4 col-span-2 bg-muted/30 p-4 rounded-md border border-border/50">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold">Splits</h4>
                <span className="text-xs text-muted-foreground">
                  Remaining:{" "}
                  {formatCurrency(
                    recurringForm.amount -
                      recurringForm.splits.reduce(
                        (sum, split) => sum + (split.amount || 0),
                        0,
                      ),
                  )}
                </span>
              </div>
              {recurringForm.splits.map((split, i) => {
                const appliedTax = appliedTaxByIdx[i] || null;
                return (
                <div
                  key={i}
                  className="space-y-1.5 p-2.5 rounded-md bg-background/60 border border-border/30"
                >
                  <div className="flex gap-1.5 items-start">
                    <div className="flex-1 min-w-0 space-y-1">
                      <SearchableSelect
                        options={plainCategoryOptions}
                        value={split.categoryId}
                        onValueChange={(v) =>
                          updateRecurringSplit(i, "categoryId", v)
                        }
                        placeholder="Select category..."
                        searchPlaceholder="Search categories..."
                        className="h-8 text-xs py-0"
                      />
                    </div>
                    <div className="w-24 shrink-0 space-y-1">
                      <MathInput
                        value={split.amount}
                        onValueChange={(v) =>
                          handleRecurringSplitAmountChange(i, v)
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <SplitTaxPopover
                      amount={Number(split.amount) || 0}
                      currency={selectedAccountCurrency}
                      taxRates={taxRates}
                      selectedTaxId={selectedTaxId}
                      onSelectedTaxIdChange={setSelectedTaxId}
                      appliedTax={appliedTax}
                      onApplyTax={(tax, newAmount, taxAmount) =>
                        handleApplyRecurringSplitTax(i, tax, newAmount, taxAmount)
                      }
                      onRevertTax={() => handleRevertRecurringSplitTax(i)}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0 text-destructive"
                      aria-label={`Remove split line ${i + 1}`}
                      onClick={() => handleRemoveRecurringSplit(i)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                  {appliedTax && (
                    <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-primary/5 border border-primary/15 text-[11px]">
                      <span className="text-muted-foreground truncate">
                        <span className="font-medium text-foreground">{appliedTax.name}</span>{" "}
                        <span className="font-mono">({formatTaxRate(appliedTax.rate)})</span>{" "}
                        added{" "}
                        <span className="font-mono text-foreground">
                          {appliedTax.taxAmount >= 0 ? "+" : ""}
                          {formatCurrency(appliedTax.taxAmount, selectedAccountCurrency)}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRevertRecurringSplitTax(i)}
                        className="text-[11px] font-medium text-primary hover:underline shrink-0 cursor-pointer"
                      >
                        Undo
                      </button>
                    </div>
                  )}
                  <div className="flex gap-2 items-center mt-1.5">
                    <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium shrink-0 w-12">
                      Account
                    </span>
                    <Select
                      value={split.accountId || "__parent__"}
                      onValueChange={(v) =>
                        updateRecurringSplit(
                          i,
                          "accountId",
                          v === "__parent__" ? "" : v,
                        )
                      }
                    >
                      <SelectTrigger className="h-7 text-xs flex-1">
                        <SelectValue placeholder="Parent account" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__parent__" className="text-xs">
                          Parent account (default)
                        </SelectItem>
                        {bankingAccounts
                          .filter((a) => a.id !== recurringForm.accountId)
                          .map((a) => (
                            <SelectItem
                              key={a.id}
                              value={a.id}
                              className="text-xs"
                            >
                              {a.name} ({a.currency})
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex gap-2 items-center mt-1.5">
                    <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium shrink-0 w-12">
                      Memo
                    </span>
                    <Input
                      value={split.memo || ""}
                      onChange={(e) =>
                        updateRecurringSplit(i, "memo", e.target.value)
                      }
                      className="h-7 text-xs flex-1"
                      placeholder="Split memo..."
                    />
                  </div>
                </div>
                );
              })}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addRecurringSplit}
                className="w-full text-xs h-8"
              >
                <Plus className="h-3 w-3 mr-1" /> Add Split Line
              </Button>
            </div>
          )}

          <div className="space-y-2 col-span-2">
            <Label>Memo / Notes</Label>
            <Input
              value={recurringForm.memo}
              onChange={(e) =>
                setRecurringForm((f) => ({ ...f, memo: e.target.value }))
              }
              placeholder="Optional notes"
            />
          </div>

          <div className="flex items-center gap-2 col-span-2 py-1">
            <Checkbox
              id="recurring-active"
              checked={recurringForm.isActive}
              onCheckedChange={(checked) =>
                setRecurringForm((f) => ({ ...f, isActive: !!checked }))
              }
            />
            <Label
              htmlFor="recurring-active"
              className="text-sm font-medium cursor-pointer"
            >
              Active schedule (creates alerts when due)
            </Label>
          </div>
        </div>
        <DialogFooter className="flex gap-2 justify-end w-full border-t pt-4">
          <Button
            variant="outline"
            onClick={() => setRecurringDialog({ open: false })}
            className="flex-1 sm:flex-initial"
          >
            Cancel
          </Button>
          <Button onClick={saveRecurring} className="flex-1 sm:flex-initial">
            Save Schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface LedgerRenamePayeeDialogProps {
  renamePayeeDialog: {
    open: boolean;
    oldName?: string;
    newName?: string;
  };
  setRenamePayeeDialog: React.Dispatch<
    React.SetStateAction<{
      open: boolean;
      oldName?: string;
      newName?: string;
    }>
  >;
  uniquePayees: string[];
  renamePayee: () => void;
}

export function LedgerRenamePayeeDialog({
  renamePayeeDialog,
  setRenamePayeeDialog,
  uniquePayees,
  renamePayee,
}: LedgerRenamePayeeDialogProps) {
  return (
    <Dialog
      open={renamePayeeDialog.open}
      onOpenChange={(o) => setRenamePayeeDialog((d) => ({ ...d, open: o }))}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rename Payee</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Select Existing Payee</Label>
            <SearchableSelect
              options={uniquePayees.map((p) => ({ value: p, label: p }))}
              value={renamePayeeDialog.oldName || ""}
              onValueChange={(v) =>
                setRenamePayeeDialog((d) => ({
                  ...d,
                  oldName: v,
                  newName: d.newName || v,
                }))
              }
              placeholder="Choose payee to rename..."
              searchPlaceholder="Search payees..."
            />
          </div>
          <div className="space-y-1.5">
            <Label>New Payee Name</Label>
            <Input
              value={renamePayeeDialog.newName || ""}
              onChange={(e) =>
                setRenamePayeeDialog((d) => ({
                  ...d,
                  newName: e.target.value,
                }))
              }
              placeholder="e.g. Walmart"
            />
          </div>
        </div>
        <DialogFooter className="flex flex-col sm:flex-row gap-2">
          <Button
            variant="outline"
            onClick={() => setRenamePayeeDialog({ open: false })}
            className="flex-1 sm:flex-initial"
          >
            Cancel
          </Button>
          <Button
            onClick={renamePayee}
            className="flex-1 sm:flex-initial"
            disabled={
              !renamePayeeDialog.oldName || !renamePayeeDialog.newName?.trim()
            }
          >
            Rename Payee
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface LedgerDeduplicateDialogProps {
  dedupOpen: boolean;
  setDedupOpen: React.Dispatch<React.SetStateAction<boolean>>;
  dedupScope: "within_account" | "cross_account";
  dedupDaysTolerance: number;
  dedupMinConfidence: "all" | "high";
  handleRecalculateDuplicates: (
    scope: "within_account" | "cross_account",
    daysTolerance: number,
    minConfidence: "all" | "high",
  ) => void;
  dedupGroups: TransactionDuplicateGroup<LedgerTransaction>[];
  selectedDupIds: Set<string>;
  setSelectedDupIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  accMap: Map<string, Account>;
  catMap: Map<string, ExpenseCategory>;
  handleResolveDuplicates: () => void;
}

export function LedgerDeduplicateDialog({
  dedupOpen,
  setDedupOpen,
  dedupScope,
  dedupDaysTolerance,
  dedupMinConfidence,
  handleRecalculateDuplicates,
  dedupGroups,
  selectedDupIds,
  setSelectedDupIds,
  accMap,
  catMap,
  handleResolveDuplicates,
}: LedgerDeduplicateDialogProps) {
  return (
    <Dialog open={dedupOpen} onOpenChange={setDedupOpen}>
      <DialogContent className="sm:max-w-3xl max-h-[88vh] flex flex-col p-6">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="h-5 w-5 text-amber-500" />
            <DialogTitle>Find & Resolve Duplicate Transactions</DialogTitle>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Identify duplicate transactions using fuzzy logic (payee cleaning,
            Jaro-Winkler distance, token analysis, date window, and amount
            matching).
          </p>
        </DialogHeader>

        {/* Controls Bar: Scope, Date Window, Confidence */}
        <div className="bg-muted/40 border border-border/60 rounded-lg p-3 space-y-2.5 my-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Scope control */}
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                Analysis Scope
              </Label>
              <Select
                value={dedupScope}
                onValueChange={(val: "within_account" | "cross_account") =>
                  handleRecalculateDuplicates(
                    val,
                    dedupDaysTolerance,
                    dedupMinConfidence,
                  )
                }
              >
                <SelectTrigger className="h-8 text-xs bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="within_account">
                    Within accounts only (Default)
                  </SelectItem>
                  <SelectItem value="cross_account">
                    Across multiple banking accounts
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Date window control */}
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                Date Tolerance
              </Label>
              <Select
                value={String(dedupDaysTolerance)}
                onValueChange={(val) =>
                  handleRecalculateDuplicates(
                    dedupScope,
                    parseInt(val, 10),
                    dedupMinConfidence,
                  )
                }
              >
                <SelectTrigger className="h-8 text-xs bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">± 1 day</SelectItem>
                  <SelectItem value="3">± 3 days (Recommended)</SelectItem>
                  <SelectItem value="7">± 7 days</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Confidence filter */}
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                Confidence Level
              </Label>
              <Select
                value={dedupMinConfidence}
                onValueChange={(val: "all" | "high") =>
                  handleRecalculateDuplicates(
                    dedupScope,
                    dedupDaysTolerance,
                    val,
                  )
                }
              >
                <SelectTrigger className="h-8 text-xs bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Candidates (≥70%)</SelectItem>
                  <SelectItem value="high">High Confidence (≥85%)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/40">
            <span>
              Found <strong>{dedupGroups.length}</strong> duplicate group
              {dedupGroups.length === 1 ? "" : "s"} •{" "}
              <strong>{selectedDupIds.size}</strong> transaction
              {selectedDupIds.size === 1 ? "" : "s"} marked for deletion
            </span>
            <span className="italic">
              {dedupScope === "within_account"
                ? "Analyzing each account independently"
                : "Comparing transactions across all accounts"}
            </span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto pr-1 my-2 space-y-3">
          {dedupGroups.length === 0 ? (
            <div className="text-center py-10 border border-dashed rounded-lg space-y-2 bg-muted/10">
              <Check className="h-8 w-8 text-emerald-500 mx-auto" />
              <p className="text-sm font-semibold">
                No duplicate transactions found
              </p>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                Try widening the date tolerance or checking across multiple
                banking accounts.
              </p>
            </div>
          ) : (
            dedupGroups.map((group, gIdx) => (
              <div
                key={group.id || gIdx}
                className="border border-border rounded-lg p-3 bg-muted/15 space-y-2.5"
              >
                <div className="flex justify-between items-center text-xs flex-wrap gap-2 pb-1 border-b border-border/40">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[11px] text-muted-foreground uppercase tracking-wider">
                      Group #{gIdx + 1}
                    </span>
                    <Badge
                      variant="outline"
                      className={`text-[10px] py-0 px-1.5 font-semibold ${
                        group.similarity >= 0.88
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                          : "border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                      }`}
                    >
                      {Math.round(group.similarity * 100)}% Match
                    </Badge>
                    {group.isCrossAccount && (
                      <Badge
                        variant="outline"
                        className="text-[10px] py-0 px-1.5 border-purple-300 bg-purple-50 text-purple-800 dark:bg-purple-950/40 dark:text-purple-300 font-medium"
                      >
                        Cross-Account
                      </Badge>
                    )}
                    <div className="hidden sm:flex items-center gap-1">
                      {group.reasons.slice(0, 2).map((r, ri) => (
                        <span
                          key={ri}
                          className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded"
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold text-foreground bg-muted/80 px-2 py-0.5 rounded">
                    {formatCurrency(
                      group.transactions[0].amount,
                      accMap.get(group.transactions[0].accountId)?.currency ||
                        "CAD",
                    )}
                  </span>
                </div>

                <div className="divide-y divide-border/50 text-xs">
                  {group.transactions.map((t) => {
                    const acc = accMap.get(t.accountId);
                    const cat = catMap.get(t.categoryId || "");
                    const isMarkedDelete = selectedDupIds.has(t.id);
                    const isRecommendedKeep =
                      group.recommendedKeepId === t.id;

                    return (
                      <div
                        key={t.id}
                        className="py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          <Checkbox
                            checked={isMarkedDelete}
                            onCheckedChange={(checked) => {
                              setSelectedDupIds((prev) => {
                                const next = new Set(prev);
                                if (checked) next.add(t.id);
                                else next.delete(t.id);
                                return next;
                              });
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold truncate">
                                {t.payee}
                              </span>
                              {t.status === "reconciled" && (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] font-normal text-emerald-600 bg-emerald-50 border-emerald-200 py-0 px-1"
                                >
                                  Reconciled
                                </Badge>
                              )}
                              {t.status === "imported" && (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] font-normal text-cyan-600 bg-cyan-50 border-cyan-200 py-0 px-1"
                                >
                                  Imported
                                </Badge>
                              )}
                              {isRecommendedKeep && (
                                <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-100/60 dark:bg-emerald-950/40 px-1.5 py-0.2 rounded">
                                  Recommended to Keep
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-muted-foreground flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5">
                              <span className="font-mono">{t.date}</span>
                              <span>•</span>
                              <span className="font-medium text-foreground">
                                {acc?.name || "Unknown Account"}
                              </span>
                              <span>•</span>
                              <span className="truncate">
                                {cat ? cat.name : "Uncategorized"}
                              </span>
                              {t.memo && (
                                <>
                                  <span>•</span>
                                  <span className="italic truncate max-w-[140px]">
                                    "{t.memo}"
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          {isMarkedDelete ? (
                            <Badge
                              variant="destructive"
                              className="text-[10px] font-semibold py-0.5 px-2"
                            >
                              DELETE
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-[10px] font-semibold py-0.5 px-2 border-emerald-300 text-emerald-700 bg-emerald-50 dark:bg-emerald-950/30"
                            >
                              KEEP
                            </Badge>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <DialogFooter className="flex flex-col sm:flex-row gap-2 mt-auto pt-3 border-t">
          <Button
            variant="outline"
            onClick={() => setDedupOpen(false)}
            className="flex-1 sm:flex-initial"
          >
            Cancel
          </Button>
          <Button
            onClick={handleResolveDuplicates}
            variant="destructive"
            className="flex-1 sm:flex-initial font-semibold"
            disabled={selectedDupIds.size === 0}
          >
            Delete Selected Duplicates ({selectedDupIds.size})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
