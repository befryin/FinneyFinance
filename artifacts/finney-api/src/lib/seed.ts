import { db, transactionTypes, appSettings, securities, assetCategories } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";

export async function seedTransactionTypes() {
  const typesCount = await db.select().from(transactionTypes);
  if (typesCount.length > 0) {
    return;
  }

  logger.info("Seeding default transaction types...");

  const defaultTypes = [
    // Standard outflows
    { id: crypto.randomUUID(), name: "Buy", cashImpact: "decrease", costBasisImpact: "increase", sharesImpact: "increase", isSystem: true },
    { id: crypto.randomUUID(), name: "Withdrawal", cashImpact: "decrease", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Transfer Out", cashImpact: "decrease", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Fee", cashImpact: "decrease", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Tax", cashImpact: "decrease", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    
    // Standard inflows
    { id: crypto.randomUUID(), name: "Sell", cashImpact: "increase", costBasisImpact: "decrease", sharesImpact: "decrease", isSystem: true },
    { id: crypto.randomUUID(), name: "Dividend", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Interest", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Deposit", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Contribution", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Transfer In", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Capital Gain Distribution", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Stock Lending", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true },
    
    // Neutral cash impacts or special handling
    { id: crypto.randomUUID(), name: "Return of Capital", cashImpact: "none", costBasisImpact: "decrease", sharesImpact: "none", isSystem: true },
    { id: crypto.randomUUID(), name: "Distribution", cashImpact: "none", costBasisImpact: "none", sharesImpact: "none", isSystem: true }, // Neutral or specific logic
    { id: crypto.randomUUID(), name: "Reinvested Dividend", cashImpact: "none", costBasisImpact: "increase", sharesImpact: "increase", isSystem: true },
    { id: crypto.randomUUID(), name: "Currency Conversion", cashImpact: "decrease", costBasisImpact: "none", sharesImpact: "none", isSystem: true }, // Decreases source cash, increases target
    { id: crypto.randomUUID(), name: "Cash", cashImpact: "increase", costBasisImpact: "none", sharesImpact: "none", isSystem: true }, // Cash adjustments
    { id: crypto.randomUUID(), name: "Stock Split", cashImpact: "none", costBasisImpact: "none", sharesImpact: "increase", isSystem: true },
  ];

  for (const type of defaultTypes) {
    try {
      await db.insert(transactionTypes).values(type);
    } catch (e) {
      // Ignore unique constraint errors if concurrent seeding
    }
  }
}

export async function seedSecuritiesAndSettings() {
  // Ensure default appSettings
  const settings = await db.select().from(appSettings);
  if (settings.length === 0) {
    logger.info("Seeding default app settings...");
    await db.insert(appSettings).values({
      id: "default",
      homeCurrency: "CAD",
      yahooFinanceUrl: "https://query2.finance.yahoo.com/v8/finance/chart/",
      stooqUrl: "https://stooq.com/q/l/",
      tradingViewWidgetUrl: "https://s.tradingview.com/widgetembed/",
      tradingViewChartUrl: "https://www.tradingview.com/chart/",
      googleFinanceUrl: "https://www.google.com/finance/beta/quote/",
      fmpBaseUrl: "https://financialmodelingprep.com",
      fmpApiKey: null,
    });
  }

  // Ensure default assetCategories
  const categories = await db.select().from(assetCategories);
  const catMap: Record<string, string> = {};
  for (const cat of categories) {
    catMap[cat.name.toLowerCase()] = cat.id;
  }

  // Map category names helpers
  const getCatId = (name: string) => {
    return catMap[name.toLowerCase()] || catMap['other'] || null;
  };

  const defaultSecurities = [
    {
      symbol: "VGRO.TO",
      name: "Vanguard Growth ETF Portfolio",
      type: "ETF",
      currency: "CAD",
      homepageUrl: "https://www.vanguard.ca/en/advisor/products/products-group/etfs/VGRO",
      portfolioInfoUrl: "https://www.vanguard.ca/en/advisor/products/products-group/etfs/VGRO",
      allocations: [
        { name: "US Equity", weight: 0.35 },
        { name: "International Equity", weight: 0.25 },
        { name: "Canadian Equity", weight: 0.20 },
        { name: "Fixed Income", weight: 0.20 },
      ],
    },
    {
      symbol: "XEQT.TO",
      name: "iShares Core Equity ETF Portfolio",
      type: "ETF",
      currency: "CAD",
      homepageUrl: "https://www.blackrock.com/ca/investors/en/products/309480/ishares-core-equity-etf-portfolio",
      portfolioInfoUrl: "https://www.blackrock.com/ca/investors/en/products/309480/ishares-core-equity-etf-portfolio",
      allocations: [
        { name: "US Equity", weight: 0.45 },
        { name: "International Equity", weight: 0.30 },
        { name: "Canadian Equity", weight: 0.25 },
      ],
    },
    {
      symbol: "VCN.TO",
      name: "Vanguard FTSE Canada All Cap Index ETF",
      type: "ETF",
      currency: "CAD",
      homepageUrl: "https://www.vanguard.ca/en/advisor/products/products-group/etfs/VCN",
      portfolioInfoUrl: "https://www.vanguard.ca/en/advisor/products/products-group/etfs/VCN",
      allocations: [{ name: "Canadian Equity", weight: 1.0 }],
    },
    {
      symbol: "XIU.TO",
      name: "iShares S&P/TSX 60 Index ETF",
      type: "ETF",
      currency: "CAD",
      homepageUrl: "https://www.blackrock.com/ca/investors/en/products/239832/ishares-sptsx-60-index-etf",
      portfolioInfoUrl: "https://www.blackrock.com/ca/investors/en/products/239832/ishares-sptsx-60-index-etf",
      allocations: [{ name: "Canadian Equity", weight: 1.0 }],
    },
    {
      symbol: "ZAG.TO",
      name: "BMO Aggregate Bond Index ETF",
      type: "ETF",
      currency: "CAD",
      homepageUrl: "https://www.bmoloam.com/global/products/zag",
      portfolioInfoUrl: "https://www.bmoloam.com/global/products/zag",
      allocations: [{ name: "Fixed Income", weight: 1.0 }],
    },
    {
      symbol: "VTI",
      name: "Vanguard Total Stock Market ETF",
      type: "ETF",
      currency: "USD",
      homepageUrl: "https://investor.vanguard.com/investment-products/etfs/profile/vti",
      portfolioInfoUrl: "https://investor.vanguard.com/investment-products/etfs/profile/vti",
      allocations: [{ name: "US Equity", weight: 1.0 }],
    },
    {
      symbol: "VXUS",
      name: "Vanguard Total International Stock ETF",
      type: "ETF",
      currency: "USD",
      homepageUrl: "https://investor.vanguard.com/investment-products/etfs/profile/vxus",
      portfolioInfoUrl: "https://investor.vanguard.com/investment-products/etfs/profile/vxus",
      allocations: [{ name: "International Equity", weight: 1.0 }],
    },
    {
      symbol: "XAW.TO",
      name: "iShares Core MSCI All Country World ex Canada Index ETF",
      type: "ETF",
      currency: "CAD",
      homepageUrl: "https://www.blackrock.com/ca/investors/en/products/272108/ishares-core-msci-all-country-world-ex-canada-index-etf",
      portfolioInfoUrl: "https://www.blackrock.com/ca/investors/en/products/272108/ishares-core-msci-all-country-world-ex-canada-index-etf",
      allocations: [
        { name: "US Equity", weight: 0.60 },
        { name: "International Equity", weight: 0.40 },
      ],
    },
    {
      symbol: "AAPL",
      name: "Apple Inc.",
      type: "Stock",
      currency: "USD",
      homepageUrl: "https://www.apple.com",
      portfolioInfoUrl: "https://finance.yahoo.com/quote/AAPL",
      allocations: [{ name: "US Equity", weight: 1.0 }],
    },
    {
      symbol: "RY.TO",
      name: "Royal Bank of Canada",
      type: "Stock",
      currency: "CAD",
      homepageUrl: "https://www.rbc.com",
      portfolioInfoUrl: "https://finance.yahoo.com/quote/RY.TO",
      allocations: [{ name: "Canadian Equity", weight: 1.0 }],
    },
    {
      symbol: "TD.TO",
      name: "Toronto-Dominion Bank",
      type: "Stock",
      currency: "CAD",
      homepageUrl: "https://www.td.com",
      portfolioInfoUrl: "https://finance.yahoo.com/quote/TD.TO",
      allocations: [{ name: "Canadian Equity", weight: 1.0 }],
    },
  ];

  for (const ds of defaultSecurities) {
    const allocString = JSON.stringify(
      ds.allocations
        .map(a => ({ categoryId: getCatId(a.name), weight: a.weight }))
        .filter(a => a.categoryId !== null)
    );

    const existing = await db
      .select()
      .from(securities)
      .where(eq(securities.symbol, ds.symbol));

    if (existing.length > 0) {
      const sec = existing[0];
      await db
        .update(securities)
        .set({
          homepageUrl: sec.homepageUrl || ds.homepageUrl,
          portfolioInfoUrl: sec.portfolioInfoUrl || ds.portfolioInfoUrl,
          assetAllocations: sec.assetAllocations || allocString,
        })
        .where(eq(securities.id, sec.id));
    } else {
      await db.insert(securities).values({
        id: crypto.randomUUID(),
        symbol: ds.symbol,
        name: ds.name,
        type: ds.type,
        currency: ds.currency,
        homepageUrl: ds.homepageUrl,
        portfolioInfoUrl: ds.portfolioInfoUrl,
        assetAllocations: allocString,
      });
    }
  }
}
