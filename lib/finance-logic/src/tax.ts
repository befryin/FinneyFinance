import { Transaction, TransactionTypeDef } from './types';
import { sortTransactionsChronologically } from './sorting';

export interface TaxLot {
  lotId: string;
  securityId: string;
  symbol: string;
  accountId: string;
  purchaseDate: string;
  purchaseTransactionId: string;
  sharesOriginal: number;
  sharesRemaining: number;
  costPerShare: number;
  totalCost: number;
  currency: string;
  holdingDays: number;
}

export interface LotDisposal {
  lotId: string;
  symbol: string;
  securityId: string;
  accountId: string;
  purchaseDate: string;
  saleDate: string;
  holdingDays: number;
  isLongTerm: boolean;
  sharesSold: number;
  costPerShare: number;
  salePricePerShare: number;
  proceeds: number;
  acbRemoved: number;
  gainLoss: number;
  saleTransactionId: string;
  currency: string;
  year: number;
}

export interface LotSummary {
  openLots: TaxLot[];
  disposals: LotDisposal[];
}

export function computeLots(
  transactions: Transaction[],
  securityId: string,
  symbol: string,
  typeMap: Map<string, TransactionTypeDef>
): LotSummary {
  const today = new Date();

  // Only this security's transactions, sorted chronologically
  const sorted = sortTransactionsChronologically(
    transactions.filter(t => t.securityId === securityId),
    typeMap
  );

  type Lot = {
    lotId: string;
    purchaseDate: string;
    purchaseTransactionId: string;
    accountId: string;
    sharesOriginal: number;
    sharesRemaining: number;
    costPerShare: number;
    currency: string;
  };
  const queue: Lot[] = [];
  let lotIndex = 0;
  const disposals: LotDisposal[] = [];

  let totalSharesHeld = 0;
  let totalRocPending = 0;

  for (const tx of sorted) {
    const type = tx.type.toLowerCase();
    const typeDef = typeMap.get(type);

    if (['buy', 'reinvested dividend'].includes(type) || (typeDef && typeDef.sharesImpact === 'increase' && typeDef.costBasisImpact === 'increase')) {
      const shares = tx.shares ?? 0;
      if (shares <= 0) continue;
      const txType = tx.type.toLowerCase();
      const hasSharesAndPrice = tx.shares && (tx.pricePerShare != null || tx.price != null);
      const txAmount = (hasSharesAndPrice && (txType === 'buy' || txType === 'sell'))
        ? (tx.shares! * (tx.pricePerShare != null ? tx.pricePerShare : tx.price!)!)
        : tx.amount;
      const rawCost = txAmount + (tx.commission ?? 0);
      const costPerShare = shares > 0 ? rawCost / shares : 0;
      queue.push({
        lotId: `${securityId}-${tx.date}-${lotIndex++}`,
        purchaseDate: tx.date.split('T')[0]!,
        purchaseTransactionId: tx.id,
        accountId: tx.accountId,
        sharesOriginal: shares,
        sharesRemaining: shares,
        costPerShare,
        currency: tx.currency,
      });
      totalSharesHeld += shares;

    } else if (type === 'sell' || (typeDef && typeDef.sharesImpact === 'decrease' && typeDef.costBasisImpact === 'decrease')) {
      let sharesToSell = tx.shares ?? 0;
      if (sharesToSell <= 0) continue;
      const saleDate = tx.date.split('T')[0]!;
      const saleYear = Number(tx.date.substring(0, 4));
      const commission = tx.commission ?? 0;
      const txType = tx.type.toLowerCase();
      const hasSharesAndPrice = tx.shares && (tx.pricePerShare != null || tx.price != null);
      const txAmount = (hasSharesAndPrice && (txType === 'buy' || txType === 'sell'))
        ? (tx.shares! * (tx.pricePerShare != null ? tx.pricePerShare : tx.price!)!)
        : tx.amount;
      const grossProceeds = txAmount;
      const salePricePerShare = sharesToSell > 0 ? (grossProceeds - commission) / sharesToSell : 0;

      while (sharesToSell > 1e-9 && queue.length > 0) {
        const lot = queue[0]!;
        const fromLot = Math.min(lot.sharesRemaining, sharesToSell);

        const purchaseDate = lot.purchaseDate;
        const purchaseMs = new Date(purchaseDate).getTime();
        const saleMs = new Date(saleDate).getTime();
        const holdingDays = Math.max(0, Math.round((saleMs - purchaseMs) / 86400000));

        const proceeds = fromLot * salePricePerShare;
        const acbRemoved = fromLot * lot.costPerShare;
        const gainLoss = proceeds - acbRemoved;

        disposals.push({
          lotId: lot.lotId,
          symbol,
          securityId,
          accountId: lot.accountId,
          purchaseDate,
          saleDate,
          holdingDays,
          isLongTerm: holdingDays > 365,
          sharesSold: fromLot,
          costPerShare: lot.costPerShare,
          salePricePerShare,
          proceeds,
          acbRemoved,
          gainLoss,
          saleTransactionId: tx.id,
          currency: lot.currency,
          year: saleYear,
        });

        lot.sharesRemaining -= fromLot;
        sharesToSell -= fromLot;
        totalSharesHeld -= fromLot;

        if (lot.sharesRemaining < 1e-9) {
          queue.shift();
        }
      }

    } else if (type === 'return of capital' || (typeDef && typeDef.costBasisImpact === 'decrease' && typeDef.sharesImpact === 'none')) {
      if (totalSharesHeld > 0) {
        totalRocPending += tx.amount;
        const rocPerShare = tx.amount / totalSharesHeld;
        for (const lot of queue) {
          const newCost = Math.max(0, lot.costPerShare - rocPerShare);
          lot.costPerShare = newCost;
        }
      }
    } else if (type === 'reinvested capital gain' || (typeDef && typeDef.costBasisImpact === 'increase' && typeDef.sharesImpact === 'none')) {
      if (totalSharesHeld > 0) {
        const cgPerShare = (Math.abs(tx.amount || 0) + Math.abs(tx.commission ?? 0)) / totalSharesHeld;
        for (const lot of queue) {
          lot.costPerShare += cgPerShare;
        }
      }
    } else if (
      type === 'stock split' ||
      type === 'split' ||
      (typeDef && typeDef.sharesImpact !== 'none' && typeDef.costBasisImpact === 'none')
    ) {
      if (totalSharesHeld > 0) {
        let ratio = 1;
        if (tx.splitRatio && tx.splitRatio > 0) {
          ratio = tx.splitRatio;
        } else if (tx.shares && tx.shares !== 0) {
          const delta = typeDef?.sharesImpact === 'decrease' ? -Math.abs(tx.shares) : Math.abs(tx.shares);
          ratio = (totalSharesHeld + delta) / totalSharesHeld;
        }
        if (ratio > 0 && ratio !== 1) {
          for (const lot of queue) {
            lot.sharesOriginal *= ratio;
            lot.sharesRemaining *= ratio;
            lot.costPerShare /= ratio;
          }
          totalSharesHeld *= ratio;
        }
      }
    }
  }

  const openLots: TaxLot[] = queue
    .filter(lot => lot.sharesRemaining > 1e-9)
    .map(lot => {
      const purchaseMs = new Date(lot.purchaseDate).getTime();
      const holdingDays = Math.max(0, Math.round((today.getTime() - purchaseMs) / 86400000));
      return {
        lotId: lot.lotId,
        securityId,
        symbol,
        accountId: lot.accountId,
        purchaseDate: lot.purchaseDate,
        purchaseTransactionId: lot.purchaseTransactionId,
        sharesOriginal: lot.sharesOriginal,
        sharesRemaining: lot.sharesRemaining,
        costPerShare: lot.costPerShare,
        totalCost: lot.sharesRemaining * lot.costPerShare,
        currency: lot.currency,
        holdingDays,
      };
    });

  return { openLots, disposals };
}

export function computeAllLots(
  transactions: Transaction[],
  securities: { id: string; symbol: string }[],
  typeMap: Map<string, TransactionTypeDef>
): LotSummary {
  const allOpenLots: TaxLot[] = [];
  const allDisposals: LotDisposal[] = [];

  for (const sec of securities) {
    const { openLots, disposals } = computeLots(transactions, sec.id, sec.symbol, typeMap);
    allOpenLots.push(...openLots);
    allDisposals.push(...disposals);
  }

  return { openLots: allOpenLots, disposals: allDisposals };
}

export function formatHoldingPeriod(days: number): string {
  if (days < 30) return `${days}d`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  const y = Math.floor(days / 365);
  const m = Math.floor((days % 365) / 30);
  return m > 0 ? `${y}y ${m}m` : `${y}y`;
}

export type RealizedGainRow = {
  securityId: string;
  symbol: string;
  date: string;
  year: number;
  proceeds: number;
  acbRemoved: number;
  gain: number;
};

export function calculateRealizedGainsPerSell(
  transactions: Transaction[],
  securityId: string,
  symbol: string,
  typeMap: Map<string, TransactionTypeDef>
): RealizedGainRow[] {
  const sorted = sortTransactionsChronologically(
    transactions.filter(t => t.securityId === securityId),
    typeMap
  );

  let shares = 0;
  let bookValue = 0;
  const rows: RealizedGainRow[] = [];

  for (const t of sorted) {
    const type = t.type.toLowerCase();
    const typeDef = typeMap.get(type);

    const hasSharesAndPrice = t.shares && (t.pricePerShare != null || t.price != null);
    const txAmount = (hasSharesAndPrice && (type === 'buy' || type === 'sell'))
      ? (t.shares! * (t.pricePerShare != null ? t.pricePerShare : t.price!)!)
      : t.amount;

    if (['buy', 'reinvested dividend'].includes(type) || (typeDef && typeDef.sharesImpact === 'increase' && typeDef.costBasisImpact === 'increase')) {
      shares += (t.shares || 0);
      bookValue += txAmount + (t.commission || 0);
    } else if (type === 'sell' || (typeDef && typeDef.sharesImpact === 'decrease' && typeDef.costBasisImpact === 'decrease')) {
      const s = t.shares || 0;
      if (shares > 0 && s > 0) {
        const avg = bookValue / shares;
        const acbRemoved = avg * s;
        const proceeds = txAmount - (t.commission || 0);
        const gain = proceeds - acbRemoved;
        rows.push({
          securityId,
          symbol,
          date: t.date.split('T')[0]!,
          year: Number(t.date.substring(0, 4)),
          proceeds,
          acbRemoved,
          gain,
        });
        bookValue -= acbRemoved;
        shares -= s;
        if (shares < 1e-9) { shares = 0; bookValue = 0; }
      }
    } else if (type === 'return of capital' || (typeDef && typeDef.costBasisImpact === 'decrease' && typeDef.sharesImpact === 'none')) {
      bookValue = Math.max(0, bookValue - t.amount);
    } else if (type === 'reinvested capital gain' || (typeDef && typeDef.costBasisImpact === 'increase' && typeDef.sharesImpact === 'none')) {
      bookValue += Math.abs(t.amount || 0) + Math.abs(t.commission || 0);
    } else if (
      type === 'stock split' ||
      type === 'split' ||
      (typeDef && typeDef.sharesImpact !== 'none' && typeDef.costBasisImpact === 'none')
    ) {
      if (t.splitRatio && t.splitRatio > 0 && t.splitRatio !== 1) {
        shares *= t.splitRatio;
      } else if (t.shares && t.shares !== 0) {
        const delta = typeDef?.sharesImpact === 'decrease' ? -Math.abs(t.shares) : Math.abs(t.shares);
        shares = Math.max(0, shares + delta);
      }
    }
  }

  return rows;
}
