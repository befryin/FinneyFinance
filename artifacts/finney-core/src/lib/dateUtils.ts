export type DateRangePreset = 
  | 'all' 
  | 'today' 
  | 'last_30_days' 
  | 'last_90_days' 
  | 'this_month' 
  | 'last_month' 
  | 'ytd' 
  | 'this_year' 
  | 'last_year' 
  | 'custom';

export interface DateRangePresetOption {
  value: DateRangePreset;
  label: string;
}

export const DATE_RANGE_PRESETS: DateRangePresetOption[] = [
  { value: 'all', label: 'All Time' },
  { value: 'today', label: 'Today' },
  { value: 'last_30_days', label: 'Last 30 Days' },
  { value: 'last_90_days', label: 'Last 90 Days' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'ytd', label: 'Year to Date' },
  { value: 'this_year', label: 'This Year' },
  { value: 'last_year', label: 'Last Year' },
  { value: 'custom', label: 'Custom' },
];

export function formatDateYMD(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDateRangeFromPreset(preset: DateRangePreset): { startDate: string; endDate: string } {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();

  switch (preset) {
    case 'today': {
      const todayStr = formatDateYMD(now);
      return { startDate: todayStr, endDate: todayStr };
    }
    case 'last_30_days': {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
      return { startDate: formatDateYMD(start), endDate: formatDateYMD(now) };
    }
    case 'last_90_days': {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 89);
      return { startDate: formatDateYMD(start), endDate: formatDateYMD(now) };
    }
    case 'this_month': {
      const start = new Date(currentYear, currentMonth, 1);
      const end = new Date(currentYear, currentMonth + 1, 0);
      return { startDate: formatDateYMD(start), endDate: formatDateYMD(end) };
    }
    case 'last_month': {
      const start = new Date(currentYear, currentMonth - 1, 1);
      const end = new Date(currentYear, currentMonth, 0);
      return { startDate: formatDateYMD(start), endDate: formatDateYMD(end) };
    }
    case 'ytd': {
      const start = new Date(currentYear, 0, 1);
      return { startDate: formatDateYMD(start), endDate: formatDateYMD(now) };
    }
    case 'this_year': {
      const start = new Date(currentYear, 0, 1);
      const end = new Date(currentYear, 11, 31);
      return { startDate: formatDateYMD(start), endDate: formatDateYMD(end) };
    }
    case 'last_year': {
      const start = new Date(currentYear - 1, 0, 1);
      const end = new Date(currentYear - 1, 11, 31);
      return { startDate: formatDateYMD(start), endDate: formatDateYMD(end) };
    }
    case 'all':
    default:
      return { startDate: '', endDate: '' };
  }
}
