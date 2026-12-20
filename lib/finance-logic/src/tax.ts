import type { Transaction, TransactionTypeDef } from './types';
import { sortTransactionsChronologically, normalizeDateKey } from './sorting';

export const TAX_EXEMPT_ACCOUNT_TYPES = new Set<string>([
  'TFSA',
  'RRSP',
  'RESP',
  'FHSA',
  'LIRA',
  'RRIF',
  'LIF',
  'RDSP',
]);

const TAXABLE_INVESTMENT_ACCOUNT_TYPES = new Set<string>([
  'Non-Registered',
  'Margin',
  'Taxable',
  'Corporate',
]);

export function isTaxableAccountType(accountType: string | null | undefined): boolean {
  if (!accountType) return false;
  const trimmed = accountType.trim();
  if (TAX_EXEMPT_ACCOUNT_TYPES.has(trimmed.toUpperCase()) || TAX_EXEMPT_ACCOUNT_TYPES.has(trimmed)) {
    return false;
  }
  if (TAXABLE_INVESTMENT_ACCOUNT_TYPES.has(trimmed)) return true;
  const lower = trimmed.toLowerCase();
  return (
    lower.includes('non-reg') ||
    lower.includes('taxable') ||
    lower.includes('margin') ||
    lower.includes('corp')
  );
}

export interface TaxPoolAccount {
  id: string;
  type: string;
  ownership?: string | null;
}

/**
 * Partitions investment transactions into CRA-compliant ACB tax pools:
 * - Excludes tax-sheltered registered accounts (TFSA, RRSP, RESP, FHSA, LIRA, RRIF, LIF)
 * - Pools identical securities across all personal Non-Registered accounts of the same taxpayer/ownership
 * - Isolates Corporate accounts into their own separate tax pool (separate legal taxpayer under ITA s. 47)
 */
export function partitionTransactionsByTaxPool(
  transactions: Transaction[],
  accounts: TaxPoolAccount[],
): Map<string, { poolKey: string; label: string; isCorporate: boolean; transactions: Transaction[] }> {
  const acctMap = new Map(accounts.map((a) => [a.id, a]));
  const pools = new Map<string, { poolKey: string; label: string; isCorporate: boolean; transactions: Transaction[] }>();

  for (const tx of transactions) {
    const acct = acctMap.get(tx.accountId);
    if (acct && !isTaxableAccountType(acct.type)) {
      continue; // Registered accounts do not realize taxable capital gains or pool ACB with non-registered
    }
    const ownership = (acct?.ownership || 'Individual').trim();
    const isCorporate = ownership.toLowerCase().includes('corp') || (acct?.type || '').toLowerCase().includes('corp');
    const poolKey = isCorporate ? `corp:${ownership.toLowerCase()}` : `personal:${ownership.toLowerCase()}`;
    const label = isCorporate ? `${ownership} (Corporate)` : `${ownership} (Non-Registered)`;

    let pool = pools.get(poolKey);
    if (!pool) {
      pool = { poolKey, label, isCorporate, transactions: [] };
      pools.set(poolKey, pool);
    }
    pool.transactions.push(tx);
  }

  return pools;
}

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

function parseUtcDayMs(dateStr: string): number {
  const key = normalizeDateKey(dateStr);
  const [y, m, d] = key.split('-').map(Number);
  if (!y || !m || !d) return NaN;
  return Date.UTC(y, m - 1, d);
}

function getNormalizedTxAmount(t: Transaction, type: string): number {
  const hasSharesAndPrice = t.shares && (t.pricePerShare != null || t.price != null);
  if (hasSharesAndPrice && (type === 'buy' || type === 'sell')) {
    return Math.abs(t.shares! * (t.pricePerShare != null ? t.pricePerShare : t.price!)!);
  }
  return Math.abs(t.amount || 0);
}

function isAcquisitionTx(type: string, typeDef?: TransactionTypeDef): boolean {
  return (
    ['buy', 'reinvested dividend'].includes(type) ||
    Boolean(typeDef && typeDef.sharesImpact === 'increase' && typeDef.costBasisImpact === 'increase')
  );
}

function isDisposalTx(type: string, typeDef?: TransactionTypeDef): boolean {
  return (
    type === 'sell' ||
    Boolean(typeDef && typeDef.sharesImpact === 'decrease' && typeDef.costBasisImpact === 'decrease')
  );
}

export function computeLots(
  transactions: Transaction[],
  securityId: string,
  symbol: string,
  typeMap: Map<string, TransactionTypeDef>,
): LotSummary {
  const todayMs = Date.now();

  const sorted = sortTransactionsChronologically(
    transactions.filter((t) => t.securityId === securityId),
    typeMap,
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

  for (const tx of sorted) {
    const type = (tx.type || '').toLowerCase();
    const typeDef = typeMap.get(type);
    const shares = Math.abs(tx.shares ?? 0);
    const commission = Math.abs(tx.commission ?? 0);
    const txAmount = getNormalizedTxAmount(tx, type);

    // Handle in-kind transfers without realizing a gain
    if ((type === 'transfer in' || type === 'transfer out') && shares > 0) {
      if (type === 'transfer in') {
        const rawCost = txAmount + commission;
        const costPerShare = rawCost / shares;
        queue.push({
          lotId: `${securityId}-${tx.date}-${lotIndex++}`,
          purchaseDate: normalizeDateKey(tx.date),
          purchaseTransactionId: tx.id,
          accountId: tx.accountId,
          sharesOriginal: shares,
          sharesRemaining: shares,
          costPerShare,
          currency: tx.currency,
        });
        totalSharesHeld += shares;
      } else {
        let toRemove = Math.min(shares, totalSharesHeld);
        while (toRemove > 1e-9 && queue.length > 0) {
          const lot = queue[0]!;
          const take = Math.min(lot.sharesRemaining, toRemove);
          lot.sharesRemaining -= take;
          toRemove -= take;
          totalSharesHeld -= take;
          if (lot.sharesRemaining < 1e-9) queue.shift();
        }
      }
      continue;
    }

    if (isAcquisitionTx(type, typeDef)) {
      if (shares <= 0) continue;
      const rawCost = txAmount + commission;
      const costPerShare = rawCost / shares;
      queue.push({
        lotId: `${securityId}-${tx.date}-${lotIndex++}`,
        purchaseDate: normalizeDateKey(tx.date),
        purchaseTransactionId: tx.id,
        accountId: tx.accountId,
        sharesOriginal: shares,
        sharesRemaining: shares,
        costPerShare,
        currency: tx.currency,
      });
      totalSharesHeld += shares;
    } else if (isDisposalTx(type, typeDef)) {
      if (shares <= 0) continue;
      let sharesToSell = Math.min(shares, totalSharesHeld);
      if (sharesToSell <= 1e-9) continue;
      const saleDate = normalizeDateKey(tx.date);
      const saleYear = Number(saleDate.substring(0, 4));
      const salePricePerShare = (txAmount - commission) / shares;

      while (sharesToSell > 1e-9 && queue.length > 0) {
        const lot = queue[0]!;
        const fromLot = Math.min(lot.sharesRemaining, sharesToSell);

        const purchaseDate = lot.purchaseDate;
        const purchaseMs = parseUtcDayMs(purchaseDate);
        const saleMs = parseUtcDayMs(saleDate);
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
        const rocPerShare = Math.abs(tx.amount || 0) / totalSharesHeld;
        for (const lot of queue) {
          lot.costPerShare = Math.max(0, lot.costPerShare - rocPerShare);
        }
      }
    } else if (type === 'reinvested capital gain' || (typeDef && typeDef.costBasisImpact === 'increase' && typeDef.sharesImpact === 'none')) {
      if (totalSharesHeld > 0) {
        const cgPerShare = (Math.abs(tx.amount || 0) + commission) / totalSharesHeld;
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
          const delta = typeDef?.sharesImpact === 'decrease' ? -Math.abs(tx.shares) : tx.shares;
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
    .filter((lot) => lot.sharesRemaining > 1e-9)
    .map((lot) => {
      const purchaseMs = parseUtcDayMs(lot.purchaseDate);
      const holdingDays = Math.max(0, Math.round((todayMs - purchaseMs) / 86400000));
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
  typeMap: Map<string, TransactionTypeDef>,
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
  /** Raw gain/loss prior to any CRA superficial loss denial */
  rawGain?: number;
  /** Positive dollar amount of loss denied under CRA ITA s. 54 (61-day superficial loss rule) and added back to ACB */
  superficialLossDenied?: number;
  /** True when Return of Capital exceeded ACB and triggered a deemed capital gain under CRA ITA s. 40(3) */
  isDeemedRocGain?: boolean;
  /** Transaction currency (or home currency when convertToHome is provided) */
  currency?: string;
};

export interface RealizedGainOptions {
  /** Apply CRA 61-day superficial loss rule (ITA s. 54 / s. 40(2)(g)(i)). Defaults to true. */
  applySuperficialLoss?: boolean;
  /** Optional historical FX converter: converts a transaction's native amount into reporting currency using tx.exchangeRate / date. */
  convertToHome?: (amount: number, tx: Transaction) => number;
  /** Optional reporting currency code attached to output rows when convertToHome is supplied. */
  reportingCurrency?: string;
}

const DAY_MS = 86_400_000;

/**
 * Computes CRA-compliant Adjusted Cost Base (weighted average cost) realized capital gains/losses.
 * Features:
 * - Same-day Split -> Buy -> ROC -> Sell chronological ordering
 * - Return of Capital ACB flooring at $0 + ITA s. 40(3) deemed capital gain when ROC exceeds ACB
 * - CRA 61-day Superficial Loss Rule (ITA s. 54): proportional denial + ACB add-back when identical
 *   property is acquired within +/-30 days of a loss sale and held at the end of the 30-day period
 * - Oversell capping & sign normalization
 * - Optional transaction-date historical FX conversion
 */
export function calculateRealizedGainsPerSell(
  transactions: Transaction[],
  securityId: string,
  symbol: string,
  typeMap: Map<string, TransactionTypeDef>,
  options: RealizedGainOptions = {},
): RealizedGainRow[] {
  const applySuperficialLoss = options.applySuperficialLoss ?? true;
  const convert = options.convertToHome
    ? (amt: number, tx: Transaction) => options.convertToHome!(amt, tx)
    : (amt: number, _tx: Transaction) => amt;

  const sorted = sortTransactionsChronologically(
    transactions.filter((t) => t.securityId === securityId),
    typeMap,
  );

  // Precompute share timeline snapshots so superficial-loss end-of-window (+30d) share balance
  // and acquisitions within [saleDate - 30d, saleDate + 30d] can be queried accurately.
  const timelineSharesAfterIndex: number[] = new Array(sorted.length).fill(0);
  const timelineDateMs: number[] = sorted.map((t) => parseUtcDayMs(t.date));
  const timelineAcquiredShares: number[] = new Array(sorted.length).fill(0);

  {
    let simShares = 0;
    for (let i = 0; i < sorted.length; i++) {
      const t = sorted[i]!;
      const type = (t.type || '').toLowerCase();
      const typeDef = typeMap.get(type);
      const s = Math.abs(t.shares || 0);

      if ((type === 'transfer in' || type === 'transfer out') && s > 0) {
        if (type === 'transfer in') {
          simShares += s;
        } else {
          simShares = Math.max(0, simShares - s);
        }
      } else if (isAcquisitionTx(type, typeDef) && s > 0) {
        simShares += s;
        timelineAcquiredShares[i] = s;
      } else if (isDisposalTx(type, typeDef) && s > 0) {
        simShares = Math.max(0, simShares - s);
      } else if (type === 'stock split' || type === 'split') {
        if (t.splitRatio && t.splitRatio > 0 && t.splitRatio !== 1) {
          simShares *= t.splitRatio;
        } else if (t.shares && t.shares !== 0) {
          const delta = typeDef?.sharesImpact === 'decrease' ? -Math.abs(t.shares) : t.shares;
          simShares = Math.max(0, simShares + delta);
        }
      }
      if (simShares < 1e-9) simShares = 0;
      timelineSharesAfterIndex[i] = simShares;
    }
  }

  function getSharesAtEndOfWindow(saleIdx: number, windowEndMs: number): number {
    let endShares = timelineSharesAfterIndex[saleIdx] ?? 0;
    for (let j = saleIdx + 1; j < sorted.length; j++) {
      const tMs = timelineDateMs[j]!;
      if (!Number.isFinite(tMs) || tMs > windowEndMs) break;
      endShares = timelineSharesAfterIndex[j]!;
    }
    return endShares;
  }

  function getAcquiredSharesInWindow(windowStartMs: number, windowEndMs: number): number {
    let acquired = 0;
    for (let j = 0; j < sorted.length; j++) {
      const tMs = timelineDateMs[j]!;
      if (Number.isFinite(tMs) && tMs >= windowStartMs && tMs <= windowEndMs) {
        acquired += timelineAcquiredShares[j]!;
      }
    }
    return acquired;
  }

  let shares = 0;
  let bookValue = 0;
  const rows: RealizedGainRow[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i]!;
    const type = (t.type || '').toLowerCase();
    const typeDef = typeMap.get(type);
    const s = Math.abs(t.shares || 0);
    const commission = convert(Math.abs(t.commission || 0), t);
    const txAmount = convert(getNormalizedTxAmount(t, type), t);
    const dateKey = normalizeDateKey(t.date);
    const rowCurrency = options.reportingCurrency || t.currency;

    // Handle in-kind transfers without realizing a gain/loss
    if ((type === 'transfer in' || type === 'transfer out') && s > 0) {
      if (type === 'transfer in') {
        shares += s;
        bookValue += txAmount + commission;
      } else if (shares > 0) {
        const effectiveOut = Math.min(s, shares);
        const avg = bookValue / shares;
        bookValue = Math.max(0, bookValue - avg * effectiveOut);
        shares = Math.max(0, shares - effectiveOut);
        if (shares < 1e-9) {
          shares = 0;
          bookValue = 0;
        }
      }
      continue;
    }

    if (isAcquisitionTx(type, typeDef)) {
      if (s <= 0) continue;
      shares += s;
      bookValue += txAmount + commission;
    } else if (isDisposalTx(type, typeDef)) {
      if (shares > 0 && s > 0) {
        const effectiveSold = Math.min(s, shares);
        const avg = bookValue / shares;
        const acbRemoved = avg * effectiveSold;
        // Scale proceeds proportionally if oversold beyond tracked shares
        const proceedsRatio = effectiveSold / s;
        const proceeds = (txAmount - commission) * proceedsRatio;
        const rawGain = proceeds - acbRemoved;

        bookValue = Math.max(0, bookValue - acbRemoved);
        shares = Math.max(0, shares - effectiveSold);
        if (shares < 1e-9) {
          shares = 0;
          bookValue = 0;
        }

        let gain = rawGain;
        let superficialLossDenied = 0;

        // CRA ITA s. 54 / s. 40(2)(g)(i) 61-day Superficial Loss Rule
        if (applySuperficialLoss && rawGain < -1e-6) {
          const saleMs = timelineDateMs[i]!;
          if (Number.isFinite(saleMs)) {
            const windowStartMs = saleMs - 30 * DAY_MS;
            const windowEndMs = saleMs + 30 * DAY_MS;
            const endWindowShares = getSharesAtEndOfWindow(i, windowEndMs);
            if (endWindowShares > 1e-9) {
              const acquiredInWindow = getAcquiredSharesInWindow(windowStartMs, windowEndMs);
              if (acquiredInWindow > 1e-9) {
                const deniedShares = Math.min(effectiveSold, acquiredInWindow, endWindowShares);
                const deniedFraction = Math.min(1, Math.max(0, deniedShares / effectiveSold));
                superficialLossDenied = Math.abs(rawGain) * deniedFraction;
                gain = rawGain + superficialLossDenied;
                // Add denied superficial loss back to the ACB of remaining/reacquired shares
                bookValue += superficialLossDenied;
              }
            }
          }
        }

        rows.push({
          securityId,
          symbol,
          date: dateKey,
          year: Number(dateKey.substring(0, 4)),
          proceeds,
          acbRemoved,
          gain,
          ...(superficialLossDenied > 1e-6
            ? { rawGain, superficialLossDenied }
            : {}),
          currency: rowCurrency,
        });
      }
    } else if (type === 'return of capital' || (typeDef && typeDef.costBasisImpact === 'decrease' && typeDef.sharesImpact === 'none')) {
      const rocAmt = txAmount;
      if (rocAmt > bookValue + 1e-6) {
        // CRA ITA s. 40(3): Excess Return of Capital below $0 ACB is an immediate deemed capital gain
        const deemedGain = rocAmt - bookValue;
        rows.push({
          securityId,
          symbol,
          date: dateKey,
          year: Number(dateKey.substring(0, 4)),
          proceeds: deemedGain,
          acbRemoved: 0,
          gain: deemedGain,
          isDeemedRocGain: true,
          currency: rowCurrency,
        });
        bookValue = 0;
      } else {
        bookValue = Math.max(0, bookValue - rocAmt);
      }
    } else if (type === 'reinvested capital gain' || (typeDef && typeDef.costBasisImpact === 'increase' && typeDef.sharesImpact === 'none')) {
      bookValue += txAmount + commission;
    } else if (
      type === 'stock split' ||
      type === 'split' ||
      (typeDef && typeDef.sharesImpact !== 'none' && typeDef.costBasisImpact === 'none')
    ) {
      if (t.splitRatio && t.splitRatio > 0 && t.splitRatio !== 1) {
        shares *= t.splitRatio;
      } else if (t.shares && t.shares !== 0) {
        const delta = typeDef?.sharesImpact === 'decrease' ? -Math.abs(t.shares) : t.shares;
        shares = Math.max(0, shares + delta);
      }
    }
  }

  return rows;
}
