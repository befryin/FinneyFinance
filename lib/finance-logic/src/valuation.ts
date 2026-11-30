export interface ValuationAccount {
  id: string;
  currency?: string | null;
  balances?: Record<string, number> | null;
}

export interface ValuationSecurity {
  id: string;
  symbol: string;
  currency?: string | null;
}

export interface ValuationPrice {
  symbol: string;
  price: number;
  currency?: string | null;
  change?: number | null;
  changePct?: number | null;
}

export interface ValuationHolding {
  accountId: string;
  securityId: string;
  shares: number | string;
  averageCost: number | string;
  bookValue?: number | string | null;
}

export interface HoldingValuation {
  shares: number;
  averageCost: number;
  bookValue: number;
  homeBookValue: number;
  bookCurrency: string;
  marketValue: number;
  homeMarketValue: number;
  priceCurrency: string;
  gain: number;
  gainPct: number;
  dayChange: number;
  homeDayChange: number;
  dayChangePct: number;
}

export function convertCurrency(
  amount: number,
  fromCurrency: string | null | undefined,
  toCurrency: string | null | undefined,
  usdCadRate: number,
): number {
  if (!isFinite(amount)) return 0;
  const from = (fromCurrency || 'CAD').toUpperCase();
  const to = (toCurrency || 'CAD').toUpperCase();
  if (from === to) return amount;
  const rate = isFinite(usdCadRate) && usdCadRate > 0 ? usdCadRate : 1;
  if (to === 'CAD' && from === 'USD') return amount * rate;
  if (to === 'USD' && from === 'CAD') return amount / rate;
  return amount;
}

export function calculateAccountCash(
  balances: Record<string, number> | null | undefined,
  homeCurrency: string,
  usdCadRate: number,
): { totalHome: number; totalCAD: number; totalUSD: number } {
  let totalHome = 0;
  let totalCAD = 0;
  let totalUSD = 0;

  if (balances) {
    for (const [rawCcy, rawAmt] of Object.entries(balances)) {
      const amt = Number(rawAmt) || 0;
      const ccy = rawCcy.toUpperCase();
      if (ccy === 'CAD') totalCAD += amt;
      else if (ccy === 'USD') totalUSD += amt;
      totalHome += convertCurrency(amt, ccy, homeCurrency, usdCadRate);
    }
  }

  return { totalHome, totalCAD, totalUSD };
}

export function valueHolding(
  holding: ValuationHolding,
  security: ValuationSecurity | null | undefined,
  account: ValuationAccount | null | undefined,
  price: ValuationPrice | null | undefined,
  homeCurrency: string,
  usdCadRate: number,
): HoldingValuation {
  const shares = Number(holding.shares) || 0;
  const averageCost = Number(holding.averageCost) || 0;
  const bookValue =
    holding.bookValue !== null &&
    holding.bookValue !== undefined &&
    !isNaN(Number(holding.bookValue))
      ? Number(holding.bookValue)
      : shares * averageCost;

  const bookCurrency = (security?.currency || account?.currency || 'CAD').toUpperCase();
  const homeBookValue = convertCurrency(bookValue, bookCurrency, homeCurrency, usdCadRate);

  let priceCurrency = bookCurrency;
  let marketValue = bookValue;
  let homeMarketValue = homeBookValue;
  let dayChange = 0;
  let homeDayChange = 0;
  let dayChangePct = 0;

  if (price && security && isFinite(price.price) && price.price > 0) {
    priceCurrency = (price.currency || security.currency || account?.currency || 'CAD').toUpperCase();
    marketValue = shares * price.price;
    homeMarketValue = convertCurrency(marketValue, priceCurrency, homeCurrency, usdCadRate);

    if (price.change != null && !isNaN(price.change)) {
      dayChange = shares * price.change;
      homeDayChange = convertCurrency(dayChange, priceCurrency, homeCurrency, usdCadRate);
      const prevPrice = price.price - price.change;
      if (prevPrice > 0) {
        dayChangePct = (price.change / prevPrice) * 100;
      }
    } else if (price.changePct != null && !isNaN(price.changePct)) {
      dayChangePct =
        Math.abs(price.changePct) <= 1 && price.changePct !== 0
          ? price.changePct * 100
          : price.changePct;
    }
  }

  const gain = homeMarketValue - homeBookValue;
  const gainPct = homeBookValue > 0 ? (gain / homeBookValue) * 100 : 0;

  return {
    shares,
    averageCost,
    bookValue,
    homeBookValue,
    bookCurrency,
    marketValue,
    homeMarketValue,
    priceCurrency,
    gain,
    gainPct,
    dayChange,
    homeDayChange,
    dayChangePct,
  };
}
