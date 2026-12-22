import { useState, useEffect, useMemo, useId } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Percent, Plus, Trash2, RotateCcw, Check } from 'lucide-react';
import { DEFAULT_TAX_RATES, formatTaxRate, type TaxRate } from '@/lib/taxRates';

interface DraftTaxRate {
  id: string;
  name: string;
  rateStr: string;
}

interface TaxRatesSettingsProps {
  taxRates: TaxRate[];
  onSave: (rates: TaxRate[]) => Promise<void> | void;
}

function toDrafts(rates: TaxRate[]): DraftTaxRate[] {
  return rates.map((r) => ({
    id: r.id,
    name: r.name,
    rateStr: String(r.rate),
  }));
}

export function TaxRatesSettings({ taxRates, onSave }: TaxRatesSettingsProps) {
  const baseId = useId();
  const [drafts, setDrafts] = useState<DraftTaxRate[]>(() => toDrafts(taxRates));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setDrafts(toDrafts(taxRates));
    setErrorMsg(null);
  }, [taxRates]);

  const normalizedDrafts = useMemo(() => {
    return drafts.map((d) => ({
      id: d.id,
      name: d.name.trim(),
      rate: parseFloat(d.rateStr),
    }));
  }, [drafts]);

  const hasChanges = useMemo(() => {
    if (drafts.length !== taxRates.length) return true;
    return drafts.some((d, i) => {
      const saved = taxRates[i];
      if (!saved) return true;
      const parsed = parseFloat(d.rateStr);
      return d.id !== saved.id || d.name.trim() !== saved.name || parsed !== saved.rate;
    });
  }, [drafts, taxRates]);

  const handleUpdate = (index: number, field: 'name' | 'rateStr', value: string) => {
    setErrorMsg(null);
    setDrafts((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
  };

  const handleAdd = () => {
    setErrorMsg(null);
    setDrafts((prev) => [
      ...prev,
      { id: crypto.randomUUID(), name: '', rateStr: '' },
    ]);
  };

  const handleRemove = (index: number) => {
    setErrorMsg(null);
    setDrafts((prev) => prev.filter((_, i) => i !== index));
  };

  const handleReset = () => {
    setErrorMsg(null);
    setDrafts(toDrafts(DEFAULT_TAX_RATES));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i]!;
      const name = d.name.trim();
      const rate = parseFloat(d.rateStr);
      if (!name) {
        setErrorMsg(`Row ${i + 1}: Please enter a tax name.`);
        return;
      }
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
        setErrorMsg(`"${name}": Enter a valid percentage between 0 and 100.`);
        return;
      }
    }

    const cleaned: TaxRate[] = normalizedDrafts.map((d) => ({
      id: d.id || crypto.randomUUID(),
      name: d.name,
      rate: Math.round(d.rate * 10000) / 10000,
    }));

    setIsSaving(true);
    try {
      await onSave(cleaned);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card>
      <form onSubmit={handleSave} noValidate>
        <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2 space-y-0">
          <div className="space-y-0.5">
            <CardTitle className="text-base flex items-center gap-2">
              <Percent className="h-4 w-4 text-primary" aria-hidden="true" />
              Sales Tax Rates
            </CardTitle>
            <CardDescription className="text-xs">
              Configure tax names and rates for quick calculation on Ledger split lines.
            </CardDescription>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={handleReset}
              title="Reset to default tax rates"
            >
              <RotateCcw className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
              Defaults
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              onClick={handleAdd}
            >
              <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
              Add
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-2.5">
          {drafts.length > 0 ? (
            <div className="space-y-1.5">
              <div className="grid grid-cols-[1fr_104px_32px] gap-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span>Tax Name</span>
                <span className="text-right pr-2">Rate</span>
                <span className="sr-only">Remove</span>
              </div>
              {drafts.map((item, idx) => {
                const nameId = `${baseId}-tax-name-${idx}`;
                const rateId = `${baseId}-tax-rate-${idx}`;
                return (
                  <div
                    key={item.id}
                    className="grid grid-cols-[1fr_104px_32px] gap-2 items-center"
                  >
                    <div>
                      <label htmlFor={nameId} className="sr-only">
                        Tax name for row {idx + 1}
                      </label>
                      <Input
                        id={nameId}
                        value={item.name}
                        onChange={(e) => handleUpdate(idx, 'name', e.target.value)}
                        placeholder="e.g. HST (ON)"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="relative">
                      <label htmlFor={rateId} className="sr-only">
                        Tax rate percentage for {item.name || `row ${idx + 1}`}
                      </label>
                      <Input
                        id={rateId}
                        type="text"
                        inputMode="decimal"
                        value={item.rateStr}
                        onChange={(e) => handleUpdate(idx, 'rateStr', e.target.value)}
                        placeholder="13"
                        className="h-8 text-xs font-mono text-right pr-6"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-mono text-muted-foreground"
                      >
                        %
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      onClick={() => handleRemove(idx)}
                      aria-label={`Remove ${item.name || `tax rate ${idx + 1}`}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-md border border-dashed py-5 text-center text-xs text-muted-foreground">
              No tax rates configured. Click <span className="font-medium text-foreground">Add</span> to create one.
            </div>
          )}

          {errorMsg && (
            <p role="alert" className="text-xs text-destructive font-medium pt-1">
              {errorMsg}
            </p>
          )}
        </CardContent>

        <CardFooter className="flex items-center justify-between pt-3 border-t bg-muted/10">
          <span className="text-[11px] text-muted-foreground">
            {drafts.length > 0
              ? `${drafts.length} rate${drafts.length === 1 ? '' : 's'} · Preview: ${drafts
                  .slice(0, 2)
                  .filter((d) => d.name.trim() && Number.isFinite(parseFloat(d.rateStr)))
                  .map((d) => `${d.name.trim()} (${formatTaxRate(parseFloat(d.rateStr))})`)
                  .join(', ') || '—'}`
              : '0 rates configured'}
          </span>
          <Button
            type="submit"
            size="sm"
            variant={hasChanges ? 'default' : 'secondary'}
            disabled={!hasChanges || isSaving}
            className="h-8 text-xs px-3"
          >
            {!hasChanges ? (
              <>
                <Check className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                Saved
              </>
            ) : isSaving ? (
              'Saving...'
            ) : (
              'Save Rates'
            )}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
