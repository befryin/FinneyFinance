// Types and mock db export

export interface Portfolio {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
}

export interface Account {
  id: string;
  portfolioId: string; // can be 'default' for everyday banking if portfolios are only for investments
  name: string;
  type: 'RRSP' | 'TFSA' | 'RESP' | 'Non-Registered' | 'LIRA' | 'FHSA' | 'Checking' | 'Savings' | 'Credit Card' | 'Cash' | 'Line of Credit' | 'Expenses';
  currency: 'CAD' | 'USD';
  institution?: string;
  beneficiary?: string; // for RESP — child name
  balances?: Record<string, number>; // calculated by backend
  isMultiCurrency?: boolean;
  secondaryCurrency?: 'CAD' | 'USD';
  ownership?: string;
  createdAt: string;
}

export interface Security {
  id: string;
  symbol: string;
  name: string;
  type: 'Stock' | 'ETF' | 'Mutual Fund' | 'Bond' | 'GIC' | 'Cash' | 'Other';
  currency: 'CAD' | 'USD';
  exchange?: string;
  sector?: string;
  assetClass?: string; // e.g. Canadian Equity, US Equity, Fixed Income, Real Estate
  assetAllocations?: string; // JSON array of { categoryId: string, weight: number }
  portfolioInfoUrl?: string;
  homepageUrl?: string;
  mer?: number;
  yield?: number;
  summary?: string;
  sectorWeightings?: string;
  geographicWeightings?: string;
}

export interface Transaction {
  id: string;
  accountId: string;
  securityId?: string; // null for cash transactions
  date: string; // ISO date
  type: 'Buy' | 'Sell' | 'Dividend' | 'Interest' | 'Contribution' | 'Withdrawal' | 'Transfer In' | 'Transfer Out' | 'Distribution' | 'Return of Capital' | 'Capital Gain Distribution' | 'Fee' | 'Reinvested Dividend' | 'Stock Split' | 'currency_conversion' | 'Currency Conversion' | 'Cash' | 'Stock Lending';
  shares?: number;
  price?: number; // per share
  pricePerShare?: number;
  amount: number; // total dollar amount (always positive)
  commission?: number;
  currency: 'CAD' | 'USD' | string;
  targetCurrency?: string;
  targetAmount?: number;
  notes?: string;
  distributionClassification?: 'Dividend' | 'Capital Gain' | 'Return of Capital' | 'Foreign Income' | 'Other Income';
  splitRatio?: number;
  taxYear?: number;
  approved: boolean; // for pending distribution imports
  importBatch?: string;
  transferAccountId?: string;
  transferTransactionId?: string;
  status?: 'cleared' | 'imported' | 'pending' | 'reconciled';
  createdAt: string;
}

export interface Holding {
  id: string;
  accountId: string;
  securityId: string;
  shares: number;
  bookValue: number; // ACB (Adjusted Cost Base) in account currency
  averageCost: number; // per share
  lastUpdated: string;
}

export interface ContributionRecord {
  id: string;
  accountId: string;
  year: number;
  type: 'RRSP' | 'TFSA' | 'RESP';
  amount: number;
  date: string;
  beneficiary?: string; // for RESP
}

export interface PriceCache {
  symbol: string;
  price: number;
  currency: 'CAD' | 'USD';
  change: number;
  changePct: number;
  fetchedAt: string;
}

export interface DistributionImport {
  id: string;
  symbol: string;
  exDate: string;
  payDate?: string;
  totalAmount: number;
  breakdown: {
    dividend?: number;
    capitalGain?: number;
    returnOfCapital?: number;
    foreignIncome?: number;
    otherIncome?: number;
  };
  status: 'pending' | 'approved' | 'rejected';
  importedAt: string;
}

export interface CdsTaxBreakdown {
  id: string;
  ticker: string;
  year: number;
  method: 'RATE' | 'PERCENT';
  totalDistribution: number;
  box21?: number;
  box23?: number;
  box24?: number;
  box25?: number;
  box26?: number;
  box29?: number;
  box30?: number;
  box31?: number;
  box33?: number;
  box34?: number;
  box37?: number;
  box38?: number;
  box39?: number;
  box42?: number;
  box49?: number;
  box50?: number;
  box51?: number;
  filename: string;
  pdfPath: string;
  fetchedAt: string;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  group: string; // e.g., "Housing", "Food", "Income"
  type: 'Expense' | 'Income' | 'Transfer';
  isSystem?: boolean; // system categories like "Transfer" cannot be deleted
  excludeFromExpenses?: boolean;
}

export interface LedgerTransaction {
  id: string;
  accountId: string; // references Account.id
  date: string; // ISO date
  payee: string;
  amount: number; // positive for income, negative for expenses
  categoryId?: string | null; // references ExpenseCategory.id (null if split)
  isSplit: boolean;
  memo?: string | null;
  tags: string[]; // Array of tag names
  status: 'cleared' | 'pending' | 'reconciled' | 'imported';
  transferAccountId?: string; // If it's a transfer to another account
  importId?: string; // To prevent duplicate imports
  createdAt: string;
}

export interface LedgerSplit {
  id: string;
  transactionId: string; // references LedgerTransaction.id
  accountId?: string | null; // optional specific account for this split
  categoryId: string; // references ExpenseCategory.id
  amount: number;
  memo?: string | null;
}

export interface LedgerRecurringTransaction {
  id: string;
  accountId: string;
  payee: string;
  amount: number;
  categoryId?: string | null;
  isSplit: boolean;
  memo?: string | null;
  tags?: string[] | null;
  transferAccountId?: string | null;
  frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'annually';
  startDate: string;
  nextDueDate: string;
  isActive: boolean;
  createdAt: string;
  splits?: string | null; // JSON string of SplitForm: { categoryId: string, amount: number, memo?: string }[]
}

export interface AutoCategoryRule {
  id: string;
  matchField: 'payee' | 'memo';
  matchType: 'contains' | 'exact' | 'regex';
  matchValue: string;
  assignCategoryId: string;
  priority: number;
}

import { apiFetch } from './api';

type WritePayload<T> = {
  [K in keyof T]?: T[K] extends string ? string | null : T[K] | null;
} & Record<string, any>;

class TableClient<T extends Record<string, any> = Record<string, any>> {
  constructor(public readonly tableName: string) {}

  async toArray(): Promise<T[]> {
    return apiFetch<T[]>(`/db/${this.tableName}`);
  }
  async add(item: WritePayload<T>) {
    return apiFetch(`/db/${this.tableName}`, { method: 'POST', body: JSON.stringify(item) });
  }
  async update(id: string, changes: WritePayload<T>) {
    return apiFetch(`/db/${this.tableName}/${id}`, { method: 'PATCH', body: JSON.stringify(changes) });
  }
  async delete(id: string) {
    return apiFetch(`/db/${this.tableName}/${id}`, { method: 'DELETE' });
  }
  async bulkPut(items: Array<WritePayload<T>>) {
    return apiFetch(`/db/${this.tableName}/bulk`, { method: 'PUT', body: JSON.stringify(items) });
  }
  async bulkAdd(items: Array<WritePayload<T>>) {
    return apiFetch(`/db/${this.tableName}/bulk`, { method: 'POST', body: JSON.stringify(items) });
  }
  async clear() {
    return apiFetch(`/db/${this.tableName}`, { method: 'DELETE' });
  }
  async count(): Promise<number> {
    const data = await apiFetch<T[]>(`/db/${this.tableName}`);
    return data.length;
  }
  where<K extends keyof T & string>(field: K) {
    return {
      equals: (value: string | number | boolean) => ({
        toArray: () => apiFetch<T[]>(`/db/${this.tableName}?${field}=${encodeURIComponent(String(value))}`),
        delete: () => apiFetch(`/db/${this.tableName}?${field}=${encodeURIComponent(String(value))}`, { method: 'DELETE' }),
        first: async (): Promise<T | null> => {
          const res = await apiFetch<T[]>(`/db/${this.tableName}?${field}=${encodeURIComponent(String(value))}`);
          return res[0] || null;
        },
      }),
      anyOf: (values: Array<string | number>) => ({
        toArray: () => apiFetch<T[]>(`/db/${this.tableName}?${field}_in=${encodeURIComponent(values.join(','))}`),
        delete: () => apiFetch(`/db/${this.tableName}?${field}_in=${encodeURIComponent(values.join(','))}`, { method: 'DELETE' }),
      }),
      noneOf: (_values: Array<string | number>) => ({
        toArray: async (): Promise<T[]> => [],
      }),
    };
  }
  orderBy<K extends keyof T & string>(field: K) {
    return {
      toArray: () => apiFetch<T[]>(`/db/${this.tableName}?sort=${field}`),
      reverse: () => ({
        toArray: () => apiFetch<T[]>(`/db/${this.tableName}?sort=-${field}`),
        limit: (n: number) => ({
          toArray: () => apiFetch<T[]>(`/db/${this.tableName}?sort=-${field}&limit=${n}`),
        }),
      }),
    };
  }
  filter(predicate: (v: T) => boolean) {
    return {
      toArray: async (): Promise<T[]> => {
        const data = await apiFetch<T[]>(`/db/${this.tableName}`);
        return data.filter(predicate);
      },
    };
  }
}

export interface AssetCategory {
  id: string;
  name: string;
  color: string;
}

export const db = {
  portfolios: new TableClient<Portfolio>('portfolios'),
  accounts: new TableClient<Account>('accounts'),
  assetCategories: new TableClient<AssetCategory>('assetCategories'),
  securities: new TableClient<Security>('securities'),
  transactions: new TableClient<Transaction>('transactions'),
  holdings: new TableClient<Holding>('holdings'),
  contributionRecords: new TableClient<ContributionRecord>('contributionRecords'),
  contributions: new TableClient<ContributionRecord>('contributionRecords'),
  priceCache: new TableClient<PriceCache>('priceCache'),
  distributionImports: new TableClient<DistributionImport>('distributionImports'),
  cdsTaxBreakdowns: new TableClient<CdsTaxBreakdown>('cdsTaxBreakdowns'),
  expenseCategories: new TableClient<ExpenseCategory>('expenseCategories'),
  ledgerTransactions: new TableClient<LedgerTransaction>('ledgerTransactions'),
  ledgerSplits: new TableClient<LedgerSplit>('ledgerSplits'),
  ledgerRecurringTransactions: new TableClient<LedgerRecurringTransaction>('ledgerRecurringTransactions'),
  autoCategoryRules: new TableClient<AutoCategoryRule>('autoCategoryRules'),
  appSettings: new TableClient<Record<string, any>>('appSettings'),
  transactionTypes: new TableClient<Record<string, any>>('transactionTypes'),
  transaction: (_mode: string, ...args: any[]) => args[args.length - 1](),
} as const;
