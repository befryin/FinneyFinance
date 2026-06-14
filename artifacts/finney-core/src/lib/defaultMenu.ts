export interface MenuItem {
  id: string;
  label: string;
  path: string;
  icon: string; // MDI icon name (e.g. "home", "currency-usd")
  isCustom?: boolean;
  url?: string;
  openInNewTab?: boolean;
}

export interface MenuSection {
  id: string;
  title: string;
  items: MenuItem[];
}

export const DEFAULT_MENU_CONFIG: MenuSection[] = [
  {
    id: 'overview',
    title: 'Home',
    items: [
      { id: 'home', label: 'Home', path: '/', icon: 'home' }
    ]
  },
  {
    id: 'investments',
    title: 'Investments',
    items: [
      { id: 'inv-dashboard', label: 'Dashboard', path: '/investments', icon: 'currency-usd' },
      { id: 'inv-portfolios', label: 'Portfolios', path: '/portfolios', icon: 'briefcase' },
      { id: 'inv-holdings', label: 'Holdings', path: '/holdings', icon: 'clipboard-text' },
      { id: 'inv-transactions', label: 'Transactions', path: '/transactions', icon: 'format-list-bulleted' },
      { id: 'inv-tax', label: 'Tax Breakdown', path: '/tax-breakdown', icon: 'chart-pie' },
      { id: 'inv-reports', label: 'Reports', path: '/reports', icon: 'chart-bar' },
      { id: 'inv-contributions', label: 'Contributions', path: '/contributions', icon: 'wallet' },
      { id: 'inv-sell-calc', label: 'Sell Calculator', path: '/sell-calculator', icon: 'calculator' },
      { id: 'inv-target-alloc', label: 'Target Allocation', path: '/target-allocation', icon: 'tune' }
    ]
  },
  {
    id: 'finances',
    title: 'Everyday Finances',
    items: [
      { id: 'fin-banking', label: 'Bank Accounts', path: '/banking', icon: 'bank' },
      { id: 'fin-ledger', label: 'Ledger', path: '/ledger', icon: 'receipt' },
      { id: 'fin-categories', label: 'Categories', path: '/categories', icon: 'tag-multiple' },
      { id: 'fin-reports', label: 'Spending Reports', path: '/expense-reports', icon: 'chart-pie' }
    ]
  },
  {
    id: 'tools',
    title: 'Tools',
    items: [
      { id: 'tool-import-exp', label: 'Import Expenses', path: '/import-expenses', icon: 'cash-plus' },
      { id: 'tool-export-exp', label: 'Export Expenses', path: '/export-expenses', icon: 'cash-minus' },
      { id: 'tool-import-inv', label: 'Import Investments', path: '/import', icon: 'download' },
      { id: 'tool-export-inv', label: 'Export Investments', path: '/export', icon: 'upload' },
      { id: 'tool-settings', label: 'Settings', path: '/settings', icon: 'cog' }
    ]
  }
];
