export interface TaxRate {
  id: string;
  name: string;
  rate: number; // Percentage, e.g. 13 for 13%, 14.975 for 14.975%
}

export const DEFAULT_TAX_RATES: TaxRate[] = [
  { id: 'hst-on', name: 'HST (ON)', rate: 13 },
  { id: 'gst', name: 'GST', rate: 5 },
  { id: 'gst-pst-bc', name: 'GST + PST (BC)', rate: 12 },
  { id: 'gst-qst-qc', name: 'GST + QST (QC)', rate: 14.975 },
];

export function parseTaxRates(raw: unknown): TaxRate[] | null {
  if (raw === undefined || raw === null) return null;
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed)) return null;
  return parsed
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item, idx) => {
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      const rate = Number(item.rate);
      const id =
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim()
          : `tax-${idx}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      return { id, name, rate };
    })
    .filter((item) => item.name.length > 0 && Number.isFinite(item.rate) && item.rate >= 0 && item.rate <= 100);
}

export function getUserTaxRatesStorageKey(userId: string): string {
  return `finney_${userId}_tax_rates`;
}

export function resolveTaxRates(appSettingsTaxRates: unknown, userId?: string): TaxRate[] {
  if (userId && typeof window !== 'undefined') {
    const localRaw = localStorage.getItem(getUserTaxRatesStorageKey(userId));
    if (localRaw !== null) {
      const parsedLocal = parseTaxRates(localRaw);
      if (parsedLocal !== null) return parsedLocal;
    }
  }
  const parsedGlobal = parseTaxRates(appSettingsTaxRates);
  if (parsedGlobal !== null) return parsedGlobal;
  return DEFAULT_TAX_RATES;
}

export function formatTaxRate(rate: number): string {
  if (!Number.isFinite(rate)) return '0%';
  const rounded = Math.round(rate * 10000) / 10000;
  return `${rounded}%`;
}

/**
 * Applies a percentage sales tax to a signed monetary amount,
 * preserving the sign and rounding half-away-from-zero to 2 decimal places.
 */
export function applyTaxRate(amount: number, ratePercent: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(ratePercent) || amount === 0) {
    return amount === 0 ? 0 : amount;
  }
  const sign = amount < 0 ? -1 : 1;
  const absResult = (Math.abs(amount) * (100 + ratePercent)) / 100;
  const rounded = Math.round(absResult * 100 + 1e-9) / 100;
  return rounded === 0 ? 0 : sign * rounded;
}
