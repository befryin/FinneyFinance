import Papa from 'papaparse';
import { numberPreferences } from './numberPreferences';

export interface ColumnMapping {
  date: string;
  type: string;
  amount: string;
  ticker?: string;
  shares?: string;
  price?: string;
  commission?: string;
  notes?: string;
  currency?: string;
  classification?: string;
}

export function parseCSV(file: File): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  return new Promise((resolve, reject) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const headers = results.meta.fields || [];
        resolve({ headers, rows: results.data as Record<string, string>[] });
      },
      error: (error) => reject(error),
    });
  });
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function formatDateYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDate(value: string): string | null {
  if (!value) return null;
  value = value.trim();

  const isoMatch = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }

  const slashOrDash = value.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (slashOrDash) {
    const p1 = Number(slashOrDash[1]);
    const p2 = Number(slashOrDash[2]);
    const y = Number(slashOrDash[3]);

    const mdyValid = isValidCalendarDate(y, p1, p2);
    const dmyValid = isValidCalendarDate(y, p2, p1);

    if (mdyValid && !dmyValid) {
      return `${y}-${String(p1).padStart(2, '0')}-${String(p2).padStart(2, '0')}`;
    }
    if (dmyValid && !mdyValid) {
      return `${y}-${String(p2).padStart(2, '0')}-${String(p1).padStart(2, '0')}`;
    }
    if (mdyValid && dmyValid) {
      // Default to MM/DD/YYYY when ambiguous
      return `${y}-${String(p1).padStart(2, '0')}-${String(p2).padStart(2, '0')}`;
    }
    return null;
  }

  const d = new Date(value);
  if (!isNaN(d.getTime())) {
    return formatDateYMD(d);
  }
  return null;
}

/**
 * Neutralizes CSV formula injection (OWASP CSV Injection) on untrusted string cells
 * while preserving numeric values (including negative numbers like -45.50).
 */
export function sanitizeCsvCell(value: unknown): unknown {
  if (typeof value !== 'string') return value ?? '';
  const trimmed = value.trim();
  if (!trimmed) return value;
  // Do not alter strings that are strictly numeric (e.g. "-45.50" or "+12.3")
  if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) return value;
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

export function exportToCSV(data: Record<string, unknown>[], columns: string[], filename: string): void {
  const rows = data.map(row => {
    const out: Record<string, unknown> = {};
    for (const col of columns) out[col] = sanitizeCsvCell(row[col]);
    return out;
  });
  const csv = Papa.unparse(rows, { columns });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function formatCurrency(amount: number, currency: string = 'CAD'): string {
  const cleanCurrency = (currency || 'CAD').toUpperCase();
  const validCurrencies = ['CAD', 'USD'];
  const formattedCcy = validCurrencies.includes(cleanCurrency) ? cleanCurrency : 'CAD';
  const cleanAmount = (typeof amount === 'number' && !isNaN(amount) && isFinite(amount)) ? amount : 0;
  try {
    if (!numberPreferences.getShowFullNumbers() && Math.abs(cleanAmount) >= 100000) {
      const isM = Math.abs(cleanAmount) >= 1000000;
      const divisor = isM ? 1000000 : 1000;
      const suffix = isM ? 'M' : 'k';
      const abbreviatedVal = cleanAmount / divisor;
      return new Intl.NumberFormat('en-CA', {
        style: 'currency',
        currency: formattedCcy,
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }).format(abbreviatedVal) + suffix;
    }

    return new Intl.NumberFormat('en-CA', {
      style: 'currency',
      currency: formattedCcy,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(cleanAmount);
  } catch (err) {
    if (!numberPreferences.getShowFullNumbers() && Math.abs(cleanAmount) >= 100000) {
      const isM = Math.abs(cleanAmount) >= 1000000;
      const divisor = isM ? 1000000 : 1000;
      const suffix = isM ? 'M' : 'k';
      const abbreviatedVal = cleanAmount / divisor;
      return `${formattedCcy} ${abbreviatedVal.toFixed(2)}${suffix}`;
    }
    return `${formattedCcy} ${cleanAmount.toFixed(2)}`;
  }
}

export function formatPercent(value: number, showSign = true): string {
  const sign = showSign && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

export function formatNumber(value: number, decimals = 2): string {
  const cleanValue = (typeof value === 'number' && !isNaN(value) && isFinite(value)) ? value : 0;
  
  if (!numberPreferences.getShowFullNumbers() && Math.abs(cleanValue) >= 100000) {
    const isM = Math.abs(cleanValue) >= 1000000;
    const divisor = isM ? 1000000 : 1000;
    const suffix = isM ? 'M' : 'k';
    const abbreviatedVal = cleanValue / divisor;
    
    return new Intl.NumberFormat('en-CA', {
      minimumFractionDigits: 0,
      maximumFractionDigits: decimals,
    }).format(abbreviatedVal) + suffix;
  }

  return new Intl.NumberFormat('en-CA', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(cleanValue);
}
