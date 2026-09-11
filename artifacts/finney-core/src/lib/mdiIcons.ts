import * as allMdiIcons from '@mdi/js';

export const mdiIconsMap: Record<string, string> = allMdiIcons as unknown as Record<string, string>;

// Case-insensitive lookup map built once
const lowerCaseIconMap = new Map<string, string>();
for (const [key, value] of Object.entries(mdiIconsMap)) {
  if (typeof value === 'string') {
    lowerCaseIconMap.set(key.toLowerCase(), value);
  }
}

// Common aliases for terms users often use
const COMMON_ALIASES: Record<string, string> = {
  'dashboard': 'mdiViewDashboard',
  'viewdashboard': 'mdiViewDashboard',
  'monitordashboard': 'mdiMonitorDashboard',
  'ledger': 'mdiFormatListBulletedType',
  'holdings': 'mdiFinance',
  'portfolio': 'mdiBriefcase',
  'portfolios': 'mdiBriefcase',
  'transactions': 'mdiFormatListBulleted',
  'banking': 'mdiBank',
  'tax': 'mdiChartPie',
  'taxes': 'mdiChartPie'
};

export function getMdiIconPath(name?: string | null): string {
  if (!name || typeof name !== 'string') {
    return mdiIconsMap.mdiHelpCircle || '';
  }

  const trimmed = name.trim();
  if (!trimmed) return mdiIconsMap.mdiHelpCircle || '';

  // 1. Direct check in mdiIconsMap (e.g. if passed 'mdiHome' or 'mdiMonitorDashboard')
  if (mdiIconsMap[trimmed]) return mdiIconsMap[trimmed];

  // 2. Normalized PascalCase with 'mdi' prefix
  const clean = trimmed.replace(/^mdi[-_:]?/i, '').replace(/[-_]([a-z0-9])/gi, (_, c) => c.toUpperCase());
  const pascalKey = 'mdi' + clean.charAt(0).toUpperCase() + clean.slice(1);
  if (mdiIconsMap[pascalKey]) return mdiIconsMap[pascalKey];

  // 3. Check common aliases
  const lowerClean = clean.toLowerCase();
  if (COMMON_ALIASES[lowerClean] && mdiIconsMap[COMMON_ALIASES[lowerClean]]) {
    return mdiIconsMap[COMMON_ALIASES[lowerClean]];
  }

  // 4. Case-insensitive search
  const lowerKey = pascalKey.toLowerCase();
  if (lowerCaseIconMap.has(lowerKey)) {
    return lowerCaseIconMap.get(lowerKey)!;
  }
  if (lowerCaseIconMap.has('mdi' + lowerClean)) {
    return lowerCaseIconMap.get('mdi' + lowerClean)!;
  }

  return mdiIconsMap.mdiHelpCircle || '';
}
