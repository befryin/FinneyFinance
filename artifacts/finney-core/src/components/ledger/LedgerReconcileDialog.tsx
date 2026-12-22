import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { formatCurrency } from '@/lib/csvUtils';
import { cn } from '@/lib/utils';
import type { LedgerTransaction } from '@/lib/db';

export interface LedgerReconcileDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accountName: string;
  currency: 'CAD' | 'USD';
  reconcileStep: 'details' | 'match';
  setReconcileStep: (step: 'details' | 'match') => void;
  reconciledBalance: number;
  statementDate: string;
  setStatementDate: (d: string) => void;
  statementEndingBalance: string;
  setStatementEndingBalance: (b: string) => void;
  onStartReconciliation: () => void;
  clearedBalance: number;
  diff: number;
  unreconciledTx: LedgerTransaction[];
  reconcileClearedIds: Set<string>;
  setReconcileClearedIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  onFinishReconciliation: () => void;
}

export function LedgerReconcileDialog({
  open,
  onOpenChange,
  accountName,
  currency,
  reconcileStep,
  setReconcileStep,
  reconciledBalance,
  statementDate,
  setStatementDate,
  statementEndingBalance,
  setStatementEndingBalance,
  onStartReconciliation,
  clearedBalance,
  diff,
  unreconciledTx,
  reconcileClearedIds,
  setReconcileClearedIds,
  onFinishReconciliation,
}: LedgerReconcileDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] flex flex-col p-6">
        <DialogHeader>
          <DialogTitle>Reconcile Account: {accountName}</DialogTitle>
        </DialogHeader>

        {reconcileStep === 'details' ? (
          <div className="space-y-4 py-4">
            <p className="text-xs text-muted-foreground">
              To reconcile your account, enter the statement ending date and the ending balance from your bank statement.
            </p>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Beginning Balance</Label>
                <Input
                  type="text"
                  disabled
                  value={formatCurrency(reconciledBalance, currency)}
                  className="font-mono bg-muted"
                />
                <p className="text-[10px] text-muted-foreground">Sum of previously reconciled transactions.</p>
              </div>
              
              <div className="space-y-1.5">
                <Label>Statement Ending Date</Label>
                <Input
                  type="date"
                  value={statementDate}
                  onChange={e => setStatementDate(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Statement Ending Balance</Label>
              <Input
                type="number"
                step="0.01"
                placeholder="0.00"
                value={statementEndingBalance}
                onChange={e => setStatementEndingBalance(e.target.value)}
                className="font-mono"
              />
            </div>

            <DialogFooter className="pt-4 border-t">
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button 
                onClick={onStartReconciliation}
                disabled={!statementEndingBalance || isNaN(parseFloat(statementEndingBalance))}
              >
                Start Reconciliation
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Reconciliation Info Panels */}
            <div className="grid grid-cols-4 gap-2 bg-muted/40 p-3 rounded-lg border text-xs font-mono mb-4">
              <div className="flex flex-col">
                <span className="text-[10px] text-muted-foreground uppercase">Statement Ending</span>
                <span className="font-semibold">{formatCurrency(parseFloat(statementEndingBalance) || 0, currency)}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-[10px] text-muted-foreground uppercase">Cleared Balance</span>
                <span className="font-semibold">{formatCurrency(clearedBalance, currency)}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-[10px] text-muted-foreground uppercase">Beginning Bal.</span>
                <span className="font-semibold text-muted-foreground">{formatCurrency(reconciledBalance, currency)}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-[10px] text-muted-foreground uppercase">Difference</span>
                <span className={cn(
                  "font-bold",
                  Math.abs(diff) < 0.005 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                )}>
                  {formatCurrency(diff, currency)}
                </span>
              </div>
            </div>

            {/* Transactions List */}
            <div className="flex-1 overflow-y-auto pr-1 space-y-2 mb-4 border rounded-lg p-2 max-h-[350px]">
              <div className="flex justify-between items-center px-1 text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                <span>Match to Bank Statement</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setReconcileClearedIds(new Set(unreconciledTx.map(t => t.id)))}
                    className="text-primary hover:underline cursor-pointer"
                  >
                    Clear All
                  </button>
                  <span>|</span>
                  <button
                    type="button"
                    onClick={() => setReconcileClearedIds(new Set())}
                    className="text-primary hover:underline cursor-pointer"
                  >
                    Clear None
                  </button>
                </div>
              </div>

              <div className="divide-y divide-border/50 text-xs">
                {unreconciledTx.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">All transactions reconciled!</div>
                ) : (
                  unreconciledTx.map(t => {
                    const isChecked = reconcileClearedIds.has(t.id);
                    const isExpense = t.amount < 0;
                    return (
                      <div key={t.id} className="py-2 flex items-center justify-between gap-3 hover:bg-muted/10 px-1 rounded transition-colors">
                        <div className="flex items-center gap-2.5 flex-1 min-w-0">
                          <Checkbox
                            checked={isChecked}
                            onCheckedChange={(checked) => {
                              setReconcileClearedIds(prev => {
                                const next = new Set(prev);
                                if (checked) {
                                  next.add(t.id);
                                } else {
                                  next.delete(t.id);
                                }
                                return next;
                              });
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold truncate">{t.payee}</div>
                            <div className="text-[10px] text-muted-foreground flex gap-2 mt-0.5">
                              <span>{t.date}</span>
                              <span>•</span>
                              <span>{t.status === 'imported' ? 'Imported' : t.status === 'pending' ? 'Not Cleared' : 'Cleared'}</span>
                            </div>
                          </div>
                        </div>
                        <span className={cn(
                          "font-mono font-semibold text-right",
                          isExpense ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"
                        )}>
                          {isExpense ? '' : '+'}{formatCurrency(t.amount, currency)}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <DialogFooter className="flex flex-col sm:flex-row gap-2 mt-auto border-t pt-4">
              <Button variant="outline" onClick={() => setReconcileStep('details')} className="flex-1 sm:flex-initial">
                Back
              </Button>
              <div className="flex gap-2 sm:ml-auto w-full sm:w-auto">
                <Button variant="outline" onClick={() => onOpenChange(false)} className="flex-1 sm:flex-initial">
                  Cancel
                </Button>
                <Button 
                  onClick={onFinishReconciliation}
                  disabled={Math.abs(diff) >= 0.005}
                  className="flex-1 sm:flex-initial"
                >
                  Finish Reconciliation
                </Button>
              </div>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
