export interface Transaction {
  id: string;
  accountId: string;
  securityId?: string | null;
  date: string;
  type: string;
  shares?: number | null;
  price?: number | null;
  pricePerShare?: number | null;
  amount: number;
  commission?: number | null;
  currency: string;
  targetCurrency?: string | null;
  targetAmount?: number | null;
  notes?: string | null;
  distributionClassification?: string | null;
  splitRatio?: number | null;
  taxYear?: number | null;
  isManual?: boolean;
  exchangeRate?: number | null;
  transferAccountId?: string | null;
  transferTransactionId?: string | null;
}

export interface TransactionTypeDef {
  id: string;
  name: string;
  cashImpact: 'increase' | 'decrease' | 'none';
  costBasisImpact: 'increase' | 'decrease' | 'none';
  sharesImpact: 'increase' | 'decrease' | 'none';
  isSystem: boolean;
}

export interface Holding {
  id: string;
  accountId: string;
  securityId: string;
  shares: number;
  averageCost: number; // ACB per share
}
