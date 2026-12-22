import React from 'react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { formatCurrency } from '@/lib/csvUtils';
import { usePrivacy } from '@/contexts/PrivacyContext';
import { cn } from '@/lib/utils';
import {
  Calendar,
  Landmark,
  Tag,
  FileText,
  TrendingUp,
  TrendingDown,
  ArrowRightLeft,
  Edit2,
  Copy,
  Trash2,
  CheckCircle2,
  Clock,
  Coins,
  Scale,
  Hash,
} from 'lucide-react';

export type InspectableTransaction = {
  id: string;
  kind: 'ledger' | 'investment';
  date: string;
  amount: number;
  currency?: string;
  accountId?: string;
  accountName?: string;
  payee?: string;
  memo?: string;
  categoryName?: string;
  status?: string;
  isSplit?: boolean;
  splits?: Array<{ id: string; categoryName?: string; amount: number; memo?: string }>;
  transferAccountName?: string;
  // Investment-specific
  securitySymbol?: string;
  securityName?: string;
  shares?: number;
  price?: number;
  commission?: number;
  type?: string;
  targetCurrency?: string;
  targetAmount?: number;
  runningBalance?: number;
};

interface TransactionInspectorDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transaction: InspectableTransaction | null;
  onEdit?: (tx: InspectableTransaction) => void;
  onDuplicate?: (tx: InspectableTransaction) => void;
  onDelete?: (tx: InspectableTransaction) => void;
}

export function TransactionInspectorDrawer({
  open,
  onOpenChange,
  transaction,
  onEdit,
  onDuplicate,
  onDelete,
}: TransactionInspectorDrawerProps) {
  const { isMasked } = usePrivacy();

  if (!transaction) return null;

  const isPositive = transaction.amount >= 0;
  const ccy = (transaction.currency || 'CAD') as 'CAD' | 'USD';

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-md w-full overflow-y-auto p-0 flex flex-col gap-0 border-l border-border/80 shadow-2xl bg-card">
        {/* Header Hero */}
        <div className="p-6 pb-5 border-b border-border/60 bg-muted/20">
          <div className="flex items-center justify-between gap-2 mb-3">
            <Badge
              variant="outline"
              className="text-xs uppercase font-mono tracking-wider font-semibold px-2 py-0.5"
            >
              {transaction.kind === 'investment' ? (transaction.type || 'Investment') : 'Banking'}
            </Badge>

            <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
              {transaction.status === 'reconciled' ? (
                <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Reconciled
                </span>
              ) : transaction.status === 'cleared' ? (
                <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Cleared
                </span>
              ) : transaction.status === 'pending' ? (
                <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
                  <Clock className="h-3.5 w-3.5" /> Not Cleared
                </span>
              ) : (
                <span className="flex items-center gap-1 text-muted-foreground">
                  <Clock className="h-3.5 w-3.5" /> {transaction.status || 'Posted'}
                </span>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <div
              className={cn(
                "text-2xl sm:text-3xl font-extrabold tracking-tight font-mono transition-all duration-300",
                isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-foreground",
                isMasked && "filter blur-sm select-none pointer-events-none"
              )}
            >
              {isPositive ? '+' : ''}
              {formatCurrency(transaction.amount, ccy)}
            </div>
            <p className="text-base font-semibold text-foreground/90 truncate">
              {transaction.kind === 'investment'
                ? (transaction.securitySymbol ? `${transaction.securitySymbol} · ${transaction.securityName || ''}` : transaction.payee || 'Investment Transaction')
                : (transaction.payee || 'Transaction')}
            </p>
          </div>
        </div>

        {/* Details List */}
        <div className="flex-1 p-6 space-y-5 text-sm">
          {/* Key Attributes */}
          <div className="space-y-3.5 rounded-lg border border-border/60 bg-muted/10 p-3.5">
            <div className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-2 text-muted-foreground text-xs font-medium">
                <Calendar className="h-3.5 w-3.5 shrink-0" /> Date
              </span>
              <span className="font-mono text-xs font-semibold text-foreground">
                {transaction.date}
              </span>
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-2 text-muted-foreground text-xs font-medium">
                <Landmark className="h-3.5 w-3.5 shrink-0" /> Account
              </span>
              <span className="text-xs font-medium text-foreground truncate max-w-[200px]">
                {transaction.accountName || transaction.accountId || '—'}
              </span>
            </div>

            {transaction.categoryName && (
              <div className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-2 text-muted-foreground text-xs font-medium">
                  <Tag className="h-3.5 w-3.5 shrink-0" /> Category
                </span>
                <Badge variant="secondary" className="text-xs font-normal">
                  {transaction.categoryName}
                </Badge>
              </div>
            )}

            {transaction.transferAccountName && (
              <div className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-2 text-muted-foreground text-xs font-medium">
                  <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" /> Transfer Counterparty
                </span>
                <span className="text-xs font-medium text-foreground truncate max-w-[200px]">
                  {transaction.transferAccountName}
                </span>
              </div>
            )}

            {transaction.runningBalance != null && (
              <div className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-2 text-muted-foreground text-xs font-medium">
                  <Scale className="h-3.5 w-3.5 shrink-0" /> Running Balance
                </span>
                <span
                  className={cn(
                    "font-mono text-xs font-semibold text-foreground transition-all duration-300",
                    isMasked && "filter blur-sm select-none pointer-events-none"
                  )}
                >
                  {formatCurrency(transaction.runningBalance, ccy)}
                </span>
              </div>
            )}
          </div>

          {/* Investment Specifics */}
          {transaction.kind === 'investment' && (
            <div className="space-y-2.5 rounded-lg border border-border/60 bg-muted/10 p-3.5">
              <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Execution Breakdown
              </h4>
              <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
                {transaction.shares != null && (
                  <div>
                    <span className="text-muted-foreground block text-[11px]">Shares</span>
                    <span className="font-mono font-medium text-foreground">
                      {transaction.shares.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                    </span>
                  </div>
                )}
                {transaction.price != null && (
                  <div>
                    <span className="text-muted-foreground block text-[11px]">Price / Share</span>
                    <span
                      className={cn(
                        "font-mono font-medium text-foreground transition-all duration-300",
                        isMasked && "filter blur-sm select-none pointer-events-none"
                      )}
                    >
                      {formatCurrency(transaction.price, ccy)}
                    </span>
                  </div>
                )}
                {transaction.commission != null && transaction.commission > 0 && (
                  <div>
                    <span className="text-muted-foreground block text-[11px]">Commission</span>
                    <span
                      className={cn(
                        "font-mono font-medium text-foreground transition-all duration-300",
                        isMasked && "filter blur-sm select-none pointer-events-none"
                      )}
                    >
                      {formatCurrency(transaction.commission, ccy)}
                    </span>
                  </div>
                )}
                {transaction.targetCurrency && transaction.targetAmount != null && (
                  <div className="col-span-2 pt-1 border-t border-border/40">
                    <span className="text-muted-foreground block text-[11px]">Currency Exchange</span>
                    <span
                      className={cn(
                        "font-mono font-medium text-foreground transition-all duration-300",
                        isMasked && "filter blur-sm select-none pointer-events-none"
                      )}
                    >
                      {formatCurrency(transaction.amount, ccy)} ➔ {formatCurrency(transaction.targetAmount, transaction.targetCurrency as any)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Splits Breakdown */}
          {transaction.isSplit && transaction.splits && transaction.splits.length > 0 && (
            <div className="space-y-2.5 rounded-lg border border-border/60 bg-muted/10 p-3.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                  Split Allocations
                </h4>
                <span className="text-[11px] font-mono text-muted-foreground">
                  {transaction.splits.length} splits
                </span>
              </div>
              <div className="space-y-2 pt-1">
                {transaction.splits.map((s, idx) => (
                  <div
                    key={s.id || idx}
                    className="flex items-center justify-between text-xs py-1 border-b border-border/30 last:border-b-0"
                  >
                    <div className="truncate max-w-[180px]">
                      <span className="font-medium text-foreground block truncate">
                        {s.categoryName || 'Uncategorized'}
                      </span>
                      {s.memo && <span className="text-[10px] text-muted-foreground truncate block">{s.memo}</span>}
                    </div>
                    <span
                      className={cn(
                        "font-mono font-semibold",
                        s.amount < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400",
                        isMasked && "filter blur-sm select-none pointer-events-none"
                      )}
                    >
                      {s.amount < 0 ? '' : '+'}{formatCurrency(s.amount, ccy)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Memo / Notes */}
          {transaction.memo && (
            <div className="space-y-1.5 rounded-lg border border-border/60 bg-muted/10 p-3.5">
              <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <FileText className="h-3.5 w-3.5" /> Notes & Memo
              </span>
              <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                {transaction.memo}
              </p>
            </div>
          )}

          {/* Metadata ID */}
          <div className="flex items-center justify-between text-[11px] text-muted-foreground/60 font-mono pt-2">
            <span>TX-ID</span>
            <span className="truncate max-w-[200px] select-all">{transaction.id}</span>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-border/80 bg-muted/20 flex items-center justify-between gap-2">
          {onDelete && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onDelete(transaction);
                onOpenChange(false);
              }}
              className="text-destructive hover:bg-destructive/10 border-destructive/30 hover:border-destructive text-xs"
            >
              <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Delete
            </Button>
          )}

          <div className="flex items-center gap-2 ml-auto">
            {onDuplicate && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onDuplicate(transaction);
                  onOpenChange(false);
                }}
                className="text-xs"
              >
                <Copy className="h-3.5 w-3.5 mr-1.5" /> Duplicate
              </Button>
            )}

            {onEdit && (
              <Button
                size="sm"
                onClick={() => {
                  onEdit(transaction);
                  onOpenChange(false);
                }}
                className="text-xs font-semibold"
              >
                <Edit2 className="h-3.5 w-3.5 mr-1.5" /> Edit
              </Button>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
