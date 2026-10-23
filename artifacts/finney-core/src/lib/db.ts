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

class TableProxy {
  constructor(public tableName: string) {}
  
  async toArray() {
    return apiFetch(`/db/${this.tableName}`);
  }
  async add(item: any) {
    return apiFetch(`/db/${this.tableName}`, { method: 'POST', body: JSON.stringify(item) });
  }
  async update(id: string, changes: any) {
    return apiFetch(`/db/${this.tableName}/${id}`, { method: 'PATCH', body: JSON.stringify(changes) });
  }
  async delete(id: string) {
    return apiFetch(`/db/${this.tableName}/${id}`, { method: 'DELETE' });
  }
  async bulkPut(items: any[]) {
    return apiFetch(`/db/${this.tableName}/bulk`, { method: 'PUT', body: JSON.stringify(items) });
  }
  async bulkAdd(items: any[]) {
    return apiFetch(`/db/${this.tableName}/bulk`, { method: 'POST', body: JSON.stringify(items) });
  }
  async clear() {
    return apiFetch(`/db/${this.tableName}`, { method: 'DELETE' });
  }
  async count() {
    const data = await apiFetch(`/db/${this.tableName}`);
    return data.length;
  }
  where(field: string) {
    return {
      equals: (value: any) => ({
        toArray: () => apiFetch(`/db/${this.tableName}?${field}=${encodeURIComponent(value)}`),
        delete: () => apiFetch(`/db/${this.tableName}?${field}=${encodeURIComponent(value)}`, { method: 'DELETE' }),
        first: async () => {
          const res = await apiFetch(`/db/${this.tableName}?${field}=${encodeURIComponent(value)}`);
          return res[0] || null;
        }
      }),
      anyOf: (values: any[]) => ({
        toArray: () => apiFetch(`/db/${this.tableName}?${field}_in=${encodeURIComponent(values.join(','))}`),
        delete: () => apiFetch(`/db/${this.tableName}?${field}_in=${encodeURIComponent(values.join(','))}`, { method: 'DELETE' })
      }),
      noneOf: (values: any[]) => ({
        // Just mock this out as empty array for now since it's rarely used (distributionImports 'noneOf' was seen in db.ts mock)
        toArray: () => Promise.resolve([])
      })
    };
  }
  orderBy(field: string) {
    return {
      toArray: () => apiFetch(`/db/${this.tableName}?sort=${field}`),
      reverse: () => ({
        toArray: () => apiFetch(`/db/${this.tableName}?sort=-${field}`),
        limit: (n: number) => ({
          toArray: () => apiFetch(`/db/${this.tableName}?sort=-${field}&limit=${n}`)
        })
      })
    };
  }
  filter(predicate: (v: any) => boolean) {
    return {
      toArray: async () => {
        const data = await apiFetch(`/db/${this.tableName}`);
        return data.filter(predicate);
      }
    };
  }
}

export const db: any = new Proxy({}, {
  get(target, prop: string) {
    if (prop === 'transaction') {
      return (mode: string, ...args: any[]) => args[args.length - 1]();
    }
    if (prop === 'contributions') {
      return new TableProxy('contributionRecords');
    }
    return new TableProxy(prop);
  }
});
