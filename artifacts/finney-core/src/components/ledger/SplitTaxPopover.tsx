import { useState, useId } from 'react';
import { Link } from 'wouter';
import { Percent, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatCurrency } from '@/lib/csvUtils';
import { applyTaxRate, formatTaxRate, type TaxRate } from '@/lib/taxRates';
import { cn } from '@/lib/utils';

export interface AppliedTaxInfo {
  taxId: string;
  name: string;
  rate: number;
  originalAmount: number;
  taxAmount: number;
}

interface SplitTaxPopoverProps {
  amount: number;
  currency?: 'CAD' | 'USD';
  taxRates: TaxRate[];
  selectedTaxId: string;
  onSelectedTaxIdChange: (id: string) => void;
  appliedTax?: AppliedTaxInfo | null;
  onApplyTax: (tax: TaxRate, newAmount: number, taxAmount: number) => void;
  onRevertTax?: () => void;
}

export function SplitTaxPopover({
  amount,
  currency = 'CAD',
  taxRates,
  selectedTaxId,
  onSelectedTaxIdChange,
  appliedTax,
  onApplyTax,
  onRevertTax,
}: SplitTaxPopoverProps) {
  const [open, setOpen] = useState(false);
  const selectId = useId();

  const activeTax =
    taxRates.find((t) => t.id === selectedTaxId) || taxRates[0] || null;

  const hasAmount = Number.isFinite(amount) && Math.abs(amount) > 0.0001;
  const previewTotal = activeTax && hasAmount ? applyTaxRate(amount, activeTax.rate) : amount;
  const previewTaxDelta =
    activeTax && hasAmount
      ? Math.round((previewTotal - amount + Number.EPSILON) * 100) / 100
      : 0;

  const handleApply = () => {
    if (!activeTax || !hasAmount) return;
    onApplyTax(activeTax, previewTotal, previewTaxDelta);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant={appliedTax ? 'secondary' : 'outline'}
          size="sm"
          className={cn(
            'h-8 shrink-0 text-xs transition-colors',
            appliedTax
              ? 'px-2 bg-primary/10 text-primary border border-primary/30 hover:bg-primary/15 font-mono'
              : 'w-8 px-0 text-muted-foreground hover:text-foreground',
          )}
          title={
            appliedTax
              ? `${appliedTax.name} (${formatTaxRate(appliedTax.rate)}) applied — click to adjust`
              : 'Add tax to split amount'
          }
          aria-label={
            appliedTax
              ? `Tax applied: ${appliedTax.name} ${formatTaxRate(appliedTax.rate)}`
              : 'Add tax to split amount'
          }
        >
          {appliedTax ? (
            <span className="text-[11px] font-semibold">+{formatTaxRate(appliedTax.rate)}</span>
          ) : (
            <Percent className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-64 p-3 space-y-2.5"
        onInteractOutside={(e) => {
          const target = e.target as HTMLElement | null;
          if (
            target?.closest(
              '[role="listbox"], [data-radix-select-viewport], [data-radix-popper-content-wrapper]',
            )
          ) {
            e.preventDefault();
          }
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">Add Tax</span>
          {activeTax && (
            <span className="text-[11px] font-mono text-muted-foreground">
              {activeTax.name} · {formatTaxRate(activeTax.rate)}
            </span>
          )}
        </div>

        {taxRates.length === 0 ? (
          <div className="text-xs text-muted-foreground space-y-2 py-1">
            <p>No tax rates configured yet.</p>
            <Link
              href="/settings"
              onClick={() => setOpen(false)}
              className="inline-block text-primary hover:underline font-medium"
            >
              Configure rates in Settings
            </Link>
          </div>
        ) : (
          <>
            <div className="space-y-1">
              <Label htmlFor={selectId} className="text-[11px] text-muted-foreground">
                Tax Rate
              </Label>
              <Select
                value={activeTax?.id || ''}
                onValueChange={onSelectedTaxIdChange}
              >
                <SelectTrigger id={selectId} className="h-8 text-xs">
                  <SelectValue placeholder="Choose tax rate..." />
                </SelectTrigger>
                <SelectContent className="z-[60]">
                  {taxRates.map((rate) => (
                    <SelectItem key={rate.id} value={rate.id} className="text-xs">
                      {rate.name} ({formatTaxRate(rate.rate)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {hasAmount && activeTax ? (
              <div className="rounded-md bg-muted/40 border border-border/50 px-2.5 py-2 text-[11px] font-mono space-y-1">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>+{formatTaxRate(activeTax.rate)} tax</span>
                  <span>
                    {previewTaxDelta >= 0 ? '+' : ''}
                    {formatCurrency(previewTaxDelta, currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-border/50 pt-1 font-semibold text-foreground">
                  <span>New amount</span>
                  <span>{formatCurrency(previewTotal, currency)}</span>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                Enter a split amount first to apply tax.
              </p>
            )}

            <div className="flex items-center gap-1.5 pt-0.5">
              {appliedTax && onRevertTax && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    onRevertTax();
                    setOpen(false);
                  }}
                >
                  <Undo2 className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                  Undo
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                className="h-8 flex-1 text-xs"
                disabled={!activeTax || !hasAmount}
                onClick={handleApply}
              >
                Apply
              </Button>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
