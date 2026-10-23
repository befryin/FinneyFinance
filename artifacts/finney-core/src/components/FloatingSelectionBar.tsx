import React from 'react';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/csvUtils';
import { usePrivacy } from '@/contexts/PrivacyContext';
import { cn } from '@/lib/utils';
import { CheckSquare, X, Trash2, Edit3, Calculator } from 'lucide-react';

interface FloatingSelectionBarProps {
  selectedCount: number;
  totalAmount?: number;
  currency?: string;
  onClear: () => void;
  onBulkEdit?: () => void;
  onBulkDelete?: () => void;
  extraActions?: React.ReactNode;
}

export function FloatingSelectionBar({
  selectedCount,
  totalAmount,
  currency = 'CAD',
  onClear,
  onBulkEdit,
  onBulkDelete,
  extraActions,
}: FloatingSelectionBarProps) {
  const { isMasked } = usePrivacy();

  if (selectedCount === 0) return null;

  const average = totalAmount != null && selectedCount > 0 ? totalAmount / selectedCount : null;
  const isPositive = (totalAmount || 0) >= 0;

  return (
    <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 max-w-2xl w-[92%] sm:w-auto animate-in fade-in slide-in-from-bottom-5 duration-300">
      <div className="flex items-center gap-2 sm:gap-3 px-3.5 sm:px-4 py-2.5 rounded-2xl bg-sidebar/95 backdrop-blur-md border border-sidebar-border shadow-2xl text-sidebar-foreground">
        {/* Count badge */}
        <div className="flex items-center gap-1.5 font-semibold text-xs sm:text-sm pl-1 pr-2">
          <CheckSquare className="h-4 w-4 text-primary" />
          <span>{selectedCount}</span>
          <span className="hidden sm:inline text-sidebar-foreground/70 font-normal">selected</span>
        </div>

        {/* Sum & Avg Telemetry */}
        {totalAmount != null && (
          <div className="flex items-center gap-2.5 px-2.5 py-1 rounded-lg bg-sidebar-accent/50 border border-sidebar-border/60 text-xs font-mono">
            <div>
              <span className="text-[10px] text-sidebar-foreground/60 mr-1 uppercase tracking-tight">Sum:</span>
              <span
                className={cn(
                  "font-bold transition-all duration-300",
                  isPositive ? "text-emerald-500 dark:text-emerald-400" : "text-rose-500 dark:text-rose-400",
                  isMasked && "filter blur-sm select-none pointer-events-none"
                )}
              >
                {isPositive ? '+' : ''}
                {formatCurrency(totalAmount, currency as any)}
              </span>
            </div>

            {average != null && (
              <div className="hidden md:block pl-2 border-l border-sidebar-border/60 text-sidebar-foreground/70">
                <span className="text-[10px] text-sidebar-foreground/60 mr-1 uppercase tracking-tight">Avg:</span>
                <span className={cn(isMasked && "filter blur-sm select-none pointer-events-none")}>
                  {formatCurrency(average, currency as any)}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Action buttons */}
        <div className="flex items-center gap-1.5 ml-auto">
          {extraActions}

          {onBulkEdit && (
            <Button
              variant="outline"
              size="sm"
              onClick={onBulkEdit}
              className="h-8 px-2.5 text-xs font-medium cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5 sm:mr-1.5" />
              <span className="hidden sm:inline">Bulk Edit</span>
            </Button>
          )}

          {onBulkDelete && (
            <Button
              variant="outline"
              size="sm"
              onClick={onBulkDelete}
              className="h-8 px-2.5 text-xs text-rose-500 hover:text-rose-600 hover:bg-rose-500/10 border-rose-500/30 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5 sm:mr-1.5" />
              <span className="hidden sm:inline">Delete</span>
            </Button>
          )}

          <Button
            variant="ghost"
            size="sm"
            onClick={onClear}
            className="h-8 w-8 p-0 rounded-full hover:bg-sidebar-accent text-sidebar-foreground/70 hover:text-sidebar-foreground cursor-pointer"
            title="Clear selection"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
