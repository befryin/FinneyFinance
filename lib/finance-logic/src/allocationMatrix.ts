import {
  calculateAccountCash,
  convertCurrency,
  valueHolding,
  type ValuationPrice,
} from "./valuation";
import { isTaxableAccountType } from "./tax";

export interface MatrixPortfolio {
  id: string;
  name: string;
}

export interface MatrixAccount {
  id: string;
  portfolioId: string;
  name: string;
  type: string;
  currency: string;
  balances?: Record<string, number> | null;
}

export interface MatrixSecurity {
  id: string;
  symbol: string;
  name: string;
  type?: string | null;
  currency?: string | null;
  assetClass?: string | null;
  assetAllocations?: string | null;
}

export interface MatrixHolding {
  id: string;
  accountId: string;
  securityId: string;
  shares: number | string;
  averageCost: number | string;
  bookValue?: number | string | null;
}

export interface MatrixAssetCategory {
  id: string;
  name: string;
  color: string;
}

export interface SellModelInput {
  enabled: boolean;
  /** Number of shares to sell (clamped to [0, holding.shares]) */
  sharesToSell: number;
  /** Optional custom sale price in the holding's price currency */
  salePrice?: number | null;
}

export interface BuyModelInput {
  id: string;
  /** Account ID where this modeled buy will live (empty = first filtered account or unassigned) */
  accountId: string;
  /** Existing Finney security ID if linked to DB */
  securityId?: string | null;
  symbol: string;
  name: string;
  currency: string;
  price: number;
  shares: number;
  /** Purchase amount in security currency (if > 0, or shares * price) */
  amount: number;
  included: boolean;
  /** Optional model-only allocation weights in percent (0-100) keyed by categoryId */
  customWeights?: Record<string, number> | null;
}

export interface AllocationMatrixInput {
  portfolios: MatrixPortfolio[];
  accounts: MatrixAccount[];
  holdings: MatrixHolding[];
  securities: MatrixSecurity[];
  prices: ValuationPrice[];
  assetCategories: MatrixAssetCategory[];
  homeCurrency: string;
  usdCadRate: number;
  /** Portfolio IDs to include. Empty or omitted = all portfolios. */
  filterPortfolioIds?: string[];
  /** Account IDs to include (intersected with filtered portfolios). Empty or omitted = all accounts in filtered portfolios. */
  filterAccountIds?: string[];
  /** Keyed by holding.id */
  sellModels?: Record<string, SellModelInput>;
  /** Modeled buy rows (may include blank entries) */
  buyModels?: BuyModelInput[];
  /** Optional model-only allocation overrides for existing securities: securityId -> { categoryId: pct (0..100) } */
  securityWeightOverrides?: Record<string, Record<string, number>>;
  /** When true, includes account cash balances and routes net sale proceeds into the Cash category */
  includeCash?: boolean;
  /** Optional target percentages (0..100) per categoryId for drift comparison */
  targets?: Record<string, number>;
}

export interface ParsedAllocationWeights {
  /** Normalized decimal weights (0..1) per categoryId summing to 1.0 */
  decimalWeights: Record<string, number>;
  /** Normalized percentage weights (0..100) per categoryId summing to 100.0 */
  percentWeights: Record<string, number>;
  /** Raw unnormalized percentage sum before remainder/normalization */
  rawSumPct: number;
  /** True if raw input did not sum cleanly to 100% (within 0.05%) */
  hasWeightWarning: boolean;
}

export interface HoldingMatrixRow {
  holdingId: string;
  accountId: string;
  accountName: string;
  accountType: string;
  accountCurrency: string;
  portfolioId: string;
  portfolioName: string;
  isTaxable: boolean;
  securityId: string;
  symbol: string;
  name: string;
  securityCurrency: string;
  currentShares: number;
  unitPrice: number;
  priceCurrency: string;
  averageCost: number;
  currentMarketValueHome: number;
  sellEnabled: boolean;
  sharesToSell: number;
  effectiveSalePrice: number;
  sellStatus: "none" | "partial" | "full";
  sellProceedsHome: number;
  /** Estimated realized capital gain/loss in home currency (only populated when sellStatus !== 'none') */
  estimatedGainLossHome: number;
  remainingShares: number;
  modeledMarketValueHome: number;
  currentWeightOfPortfolioPct: number;
  modeledWeightOfPortfolioPct: number;
  /** % of this holding allocated to each categoryId (0..100) */
  categoryWeights: Record<string, number>;
  /** Current dollar exposure in home currency per categoryId */
  currentCategoryValuesHome: Record<string, number>;
  /** Modeled dollar exposure in home currency per categoryId */
  modeledCategoryValuesHome: Record<string, number>;
  hasWeightWarning: boolean;
  hasModelOverride: boolean;
}

export interface BuyMatrixRow {
  id: string;
  isBlank: boolean;
  isActive: boolean;
  included: boolean;
  accountId: string;
  accountName: string;
  accountType: string;
  portfolioId: string;
  portfolioName: string;
  securityId: string | null;
  symbol: string;
  name: string;
  currency: string;
  price: number;
  shares: number;
  amount: number;
  amountHome: number;
  modeledWeightOfPortfolioPct: number;
  /** % of this buy allocated to each categoryId (0..100) */
  categoryWeights: Record<string, number>;
  /** Raw sum of user-edited weights before normalization */
  rawWeightSumPct: number;
  hasWeightWarning: boolean;
  modeledCategoryValuesHome: Record<string, number>;
}

export interface CashMatrixRow {
  accountId: string;
  accountName: string;
  accountType: string;
  portfolioId: string;
  portfolioName: string;
  startingCashHome: number;
  sellProceedsHome: number;
  buyCostHome: number;
  endingCashHome: number;
  newCashRequiredHome: number;
  cashDeltaHome: number;
}

export interface CategoryTotalRow {
  categoryId: string;
  name: string;
  color: string;
  currentValueHome: number;
  currentPct: number;
  /** Negative (or 0) dollar impact from modeled sells */
  sellImpactHome: number;
  /** Positive (or 0) dollar impact from modeled buys */
  buyImpactHome: number;
  /** Net cash balance change in Cash category when includeCash is true */
  cashImpactHome: number;
  modeledValueHome: number;
  modeledPct: number;
  deltaValueHome: number;
  /** Percentage point shift (modeledPct - currentPct) */
  deltaPct: number;
  targetPct: number | null;
  currentDriftPct: number | null;
  modeledDriftPct: number | null;
}

export interface AccountTotalRow {
  accountId: string;
  accountName: string;
  accountType: string;
  portfolioId: string;
  portfolioName: string;
  isUnassigned: boolean;
  holdingCount: number;
  buyCount: number;
  currentHoldingsHome: number;
  startingCashHome: number;
  currentValueHome: number;
  currentPortfolioPct: number;
  sellProceedsHome: number;
  buyCostHome: number;
  endingCashHome: number;
  newCashRequiredHome: number;
  modeledHoldingsHome: number;
  modeledValueHome: number;
  modeledPortfolioPct: number;
  deltaValueHome: number;
  currentCategoryValuesHome: Record<string, number>;
  currentCategoryPctOfAccount: Record<string, number>;
  modeledCategoryValuesHome: Record<string, number>;
  modeledCategoryPctOfAccount: Record<string, number>;
}

export interface HoldingTotalRow {
  key: string;
  securityId: string | null;
  symbol: string;
  name: string;
  securityCurrency: string;
  accountIds: string[];
  accountNames: string[];
  accountCount: number;
  isModeledOnly: boolean;
  currentShares: number;
  sharesSold: number;
  sharesBought: number;
  modeledShares: number;
  currentValueHome: number;
  currentPortfolioPct: number;
  modeledValueHome: number;
  modeledPortfolioPct: number;
  deltaValueHome: number;
  deltaPortfolioPct: number;
  /** Effective % of this holding allocated to each categoryId (0..100) */
  categoryWeights: Record<string, number>;
  currentCategoryValuesHome: Record<string, number>;
  modeledCategoryValuesHome: Record<string, number>;
}

export interface MatrixSummary {
  currentHoldingsTotalHome: number;
  currentCashTotalHome: number;
  currentTotalHome: number;
  totalSellProceedsHome: number;
  totalSoldMarketValueHome: number;
  fullSellCount: number;
  partialSellCount: number;
  totalBuyCostHome: number;
  activeBuyCount: number;
  /** totalSellProceedsHome - totalBuyCostHome */
  netCashFlowHome: number;
  endingCashHome: number;
  newCashRequiredHome: number;
  uninvestedProceedsHome: number;
  modeledHoldingsTotalHome: number;
  modeledTotalHome: number;
  deltaTotalHome: number;
  deltaTotalPct: number;
  hasActiveTrades: boolean;
  totalEstimatedTaxableGainHome: number;
}

export interface AllocationMatrixResult {
  investmentAccounts: MatrixAccount[];
  filteredAccounts: MatrixAccount[];
  applicableCategories: MatrixAssetCategory[];
  allCategories: MatrixAssetCategory[];
  cashCategoryId: string;
  otherCategoryId: string;
  holdingRows: HoldingMatrixRow[];
  buyRows: BuyMatrixRow[];
  cashRows: CashMatrixRow[];
  categoryTotals: CategoryTotalRow[];
  accountTotals: AccountTotalRow[];
  holdingTotals: HoldingTotalRow[];
  summary: MatrixSummary;
}

const NON_INVESTMENT_ACCOUNT_TYPES = new Set([
  "Checking",
  "Savings",
  "Credit Card",
  "Cash",
  "Line of Credit",
  "Expenses",
]);

/**
 * Normalizes a security's `assetAllocations` JSON string or array into canonical 0..1 decimal weights.
 * Automatically handles both legacy 0..100 percent weights (e.g. from older seeds) and 0..1 decimal weights.
 */
export function normalizeAssetAllocations(
  raw: string | Array<{ categoryId: string; weight: number }> | null | undefined,
): Array<{ categoryId: string; weight: number }> {
  if (!raw) return [];
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return [];

  const valid: Array<{ categoryId: string; weight: number }> = [];
  let sum = 0;
  let anyAboveOne = false;
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const catId = String((item as any).categoryId ?? "").trim();
    const w = Number((item as any).weight);
    if (!catId || !Number.isFinite(w) || w <= 0) continue;
    if (w > 1.0001) anyAboveOne = true;
    valid.push({ categoryId: catId, weight: w });
    sum += w;
  }

  if (valid.length === 0 || sum <= 0) return [];

  // If weights are on a 0..100 scale (any weight > 1 or sum > 1.5), divide by 100
  const isPercentScale = anyAboveOne || sum > 1.5;
  return valid.map((e) => ({
    categoryId: e.categoryId,
    weight: isPercentScale ? e.weight / 100 : e.weight,
  }));
}

function resolveCategoryId(
  rawIdOrName: string | null | undefined,
  assetCategories: MatrixAssetCategory[],
  otherCatId: string,
): string {
  if (!rawIdOrName) return otherCatId;
  const byId = assetCategories.find((c) => c.id === rawIdOrName);
  if (byId) return byId.id;
  const lower = rawIdOrName.trim().toLowerCase();
  const byName = assetCategories.find((c) => c.name.toLowerCase() === lower);
  if (byName) return byName.id;
  return otherCatId;
}

function normalizePercentMap(
  rawPercentWeights: Record<string, number>,
  assetCategories: MatrixAssetCategory[],
  otherCatId: string,
): ParsedAllocationWeights {
  const cleaned: Record<string, number> = {};
  for (const cat of assetCategories) {
    cleaned[cat.id] = 0;
  }
  if (!(otherCatId in cleaned)) {
    cleaned[otherCatId] = 0;
  }

  let rawSumPct = 0;
  for (const [rawKey, rawVal] of Object.entries(rawPercentWeights)) {
    const val = Number(rawVal);
    if (!isFinite(val) || val <= 0) continue;
    const catId = resolveCategoryId(rawKey, assetCategories, otherCatId);
    cleaned[catId] = (cleaned[catId] || 0) + val;
    rawSumPct += val;
  }

  const decimalWeights: Record<string, number> = {};
  const percentWeights: Record<string, number> = {};

  if (rawSumPct <= 0) {
    for (const key of Object.keys(cleaned)) {
      decimalWeights[key] = key === otherCatId ? 1 : 0;
      percentWeights[key] = key === otherCatId ? 100 : 0;
    }
    return {
      decimalWeights,
      percentWeights,
      rawSumPct: 0,
      hasWeightWarning: true,
    };
  }

  const hasWeightWarning = Math.abs(rawSumPct - 100) > 0.05;

  if (rawSumPct < 99.99) {
    const remainder = 100 - rawSumPct;
    cleaned[otherCatId] = (cleaned[otherCatId] || 0) + remainder;
    for (const [key, pct] of Object.entries(cleaned)) {
      percentWeights[key] = pct;
      decimalWeights[key] = pct / 100;
    }
  } else {
    // Normalize proportionally if sum is ~100 or > 100 so weights sum strictly to 100%
    for (const [key, pct] of Object.entries(cleaned)) {
      const normPct = (pct / rawSumPct) * 100;
      percentWeights[key] = normPct;
      decimalWeights[key] = normPct / 100;
    }
  }

  return {
    decimalWeights,
    percentWeights,
    rawSumPct,
    hasWeightWarning,
  };
}

/**
 * Parses a security's assetAllocations JSON (handling both 0..1 decimal weights
 * and legacy 0..100 percentage weights), optional model-only overrides, and
 * assetClass fallback. Always returns normalized weights summing to 100%.
 */
export function parseSecurityAllocations(
  security: MatrixSecurity | null | undefined,
  assetCategories: MatrixAssetCategory[],
  otherCatId: string,
  overrideWeightsPct?: Record<string, number> | null,
): ParsedAllocationWeights {
  if (overrideWeightsPct && Object.keys(overrideWeightsPct).length > 0) {
    // Check if override was accidentally passed in 0..1 scale
    const values = Object.values(overrideWeightsPct).filter((v) => isFinite(v) && v > 0);
    const rawSum = values.reduce((a, b) => a + b, 0);
    const scale = rawSum > 0 && rawSum <= 1.0001 && values.every((v) => v <= 1.0001) ? 100 : 1;
    const scaled: Record<string, number> = {};
    for (const [k, v] of Object.entries(overrideWeightsPct)) {
      if (isFinite(v) && v > 0) scaled[k] = v * scale;
    }
    return normalizePercentMap(scaled, assetCategories, otherCatId);
  }

  if (security?.assetAllocations) {
    try {
      const parsed = JSON.parse(security.assetAllocations);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const entries = parsed
          .map((item: any) => ({
            categoryId: String(item?.categoryId ?? ""),
            weight: Number(item?.weight) || 0,
          }))
          .filter((e) => e.weight > 0);

        if (entries.length > 0) {
          const sumRaw = entries.reduce((acc, e) => acc + e.weight, 0);
          // Detect whether stored weights are on 0..100 scale (e.g. seed.ts) or 0..1 scale
          const isPercentScale =
            sumRaw > 1.5 || entries.some((e) => e.weight > 1.0001);
          const pctMap: Record<string, number> = {};
          for (const e of entries) {
            const catId = resolveCategoryId(e.categoryId, assetCategories, otherCatId);
            const pct = isPercentScale ? e.weight : e.weight * 100;
            pctMap[catId] = (pctMap[catId] || 0) + pct;
          }
          return normalizePercentMap(pctMap, assetCategories, otherCatId);
        }
      }
    } catch {
      // Fall through to assetClass fallback
    }
  }

  const fallbackCatId = resolveCategoryId(security?.assetClass, assetCategories, otherCatId);
  return normalizePercentMap({ [fallbackCatId]: 100 }, assetCategories, otherCatId);
}

/**
 * Pure, deterministic look-through asset allocation matrix & trade modeling engine.
 * Lists every (Account, Holding) separately, supports full/partial sell modeling,
 * blank/populated buy modeling with custom allocations, portfolio & account filtering,
 * and computes fully reconciled totals by Asset Category, Account, and Holding.
 */
export function computeAllocationMatrix(
  input: AllocationMatrixInput,
): AllocationMatrixResult {
  const {
    portfolios,
    accounts,
    holdings,
    securities,
    prices,
    assetCategories,
    homeCurrency,
    usdCadRate,
    filterPortfolioIds = [],
    filterAccountIds = [],
    sellModels = {},
    buyModels = [],
    securityWeightOverrides = {},
    includeCash = false,
    targets = {},
  } = input;

  const safeRate = isFinite(usdCadRate) && usdCadRate > 0 ? usdCadRate : 1;
  const normHome = (homeCurrency || "CAD").toUpperCase();

  const otherCatId =
    assetCategories.find((c) => c.name.toLowerCase() === "other")?.id || "other";
  const cashCatId =
    assetCategories.find((c) => c.name.toLowerCase() === "cash")?.id || otherCatId;

  const allCategories: MatrixAssetCategory[] = [...assetCategories];
  if (!allCategories.some((c) => c.id === otherCatId)) {
    allCategories.push({ id: otherCatId, name: "Other", color: "#94a3b8" });
  }

  const portfolioMap = new Map(portfolios.map((p) => [p.id, p]));
  const securityMap = new Map(securities.map((s) => [s.id, s]));
  const priceMap = new Map(prices.map((p) => [p.symbol, p]));

  // Accounts that hold at least one positive holding are always eligible alongside investment accounts
  const accountsWithHoldings = new Set(
    holdings.filter((h) => (Number(h.shares) || 0) > 0).map((h) => h.accountId),
  );

  const investmentAccounts = accounts.filter(
    (a) => !NON_INVESTMENT_ACCOUNT_TYPES.has(a.type) || accountsWithHoldings.has(a.id),
  );

  // Apply portfolio filter
  const portfolioFilterSet =
    filterPortfolioIds.length > 0 ? new Set(filterPortfolioIds) : null;
  const portfolioFilteredAccounts = portfolioFilterSet
    ? investmentAccounts.filter((a) => portfolioFilterSet.has(a.portfolioId))
    : investmentAccounts;

  // Apply account filter (intersected with portfolio filter)
  const accountFilterSet =
    filterAccountIds.length > 0 ? new Set(filterAccountIds) : null;
  const filteredAccounts = accountFilterSet
    ? portfolioFilteredAccounts.filter((a) => accountFilterSet.has(a.id))
    : portfolioFilteredAccounts;

  const filteredAccountMap = new Map(filteredAccounts.map((a) => [a.id, a]));
  const filteredAccountIdSet = new Set(filteredAccounts.map((a) => a.id));

  // 1. Build HoldingMatrixRow per (Account, Holding) — same holding in multiple accounts listed separately
  const activeHoldings = holdings.filter(
    (h) => filteredAccountIdSet.has(h.accountId) && (Number(h.shares) || 0) > 0,
  );

  let currentHoldingsTotalHome = 0;
  let modeledHoldingsRemainingHome = 0;
  let totalSellProceedsHome = 0;
  let totalSoldMarketValueHome = 0;
  let fullSellCount = 0;
  let partialSellCount = 0;
  let totalEstimatedTaxableGainHome = 0;

  const holdingRows: HoldingMatrixRow[] = [];

  for (const h of activeHoldings) {
    const acct = filteredAccountMap.get(h.accountId);
    if (!acct) continue;
    const sec = securityMap.get(h.securityId);
    const priceEntry = sec ? priceMap.get(sec.symbol) : null;
    const port = portfolioMap.get(acct.portfolioId);

    const val = valueHolding(h, sec, acct, priceEntry, normHome, safeRate);
    const currentShares = val.shares;
    if (currentShares <= 0) continue;

    const unitPrice =
      currentShares > 0 ? val.marketValue / currentShares : val.averageCost;
    const priceCurrency = val.priceCurrency;
    const currentMarketValueHome = val.homeMarketValue;

    const overrideMap = sec ? securityWeightOverrides[sec.id] : undefined;
    const parsedAllocs = parseSecurityAllocations(
      sec,
      allCategories,
      otherCatId,
      overrideMap,
    );

    // Evaluate modeled sell for this specific holding (account + security)
    const sellInput = sellModels[h.id];
    const sellEnabled = Boolean(sellInput?.enabled);
    const rawSellShares = sellEnabled ? Number(sellInput?.sharesToSell) || 0 : 0;
    const sharesToSell = Math.min(currentShares, Math.max(0, rawSellShares));
    const hasCustomSalePrice =
      sellEnabled &&
      sellInput?.salePrice !== null &&
      sellInput?.salePrice !== undefined &&
      isFinite(Number(sellInput.salePrice)) &&
      Number(sellInput.salePrice) >= 0;
    const effectiveSalePrice = hasCustomSalePrice
      ? Number(sellInput!.salePrice)
      : unitPrice;

    let sellStatus: "none" | "partial" | "full" = "none";
    if (sellEnabled && sharesToSell > 1e-9) {
      sellStatus = Math.abs(sharesToSell - currentShares) <= 1e-6 ? "full" : "partial";
    }

    const remainingShares = sellStatus === "full" ? 0 : Math.max(0, currentShares - sharesToSell);

    const sellProceedsNative = sharesToSell * effectiveSalePrice;
    const sellProceedsHome = convertCurrency(
      sellProceedsNative,
      priceCurrency,
      normHome,
      safeRate,
    );

    // Remaining shares are valued at current market price; if untouched, keep exact currentMarketValueHome
    const modeledMarketValueHome =
      sellStatus === "none"
        ? currentMarketValueHome
        : sellStatus === "full"
          ? 0
          : convertCurrency(remainingShares * unitPrice, priceCurrency, normHome, safeRate);

    const soldMarketValueHome = currentMarketValueHome - modeledMarketValueHome;

    // Estimated realized capital gain/loss on modeled sale (converted to home currency)
    const isTaxable = isTaxableAccountType(acct.type);
    const costOfSoldHome =
      currentShares > 0 ? val.homeBookValue * (sharesToSell / currentShares) : 0;
    const estimatedGainLossHome =
      sellStatus !== "none" ? sellProceedsHome - costOfSoldHome : 0;

    if (sellStatus === "full") fullSellCount++;
    else if (sellStatus === "partial") partialSellCount++;

    if (sellStatus !== "none" && isTaxable) {
      totalEstimatedTaxableGainHome += estimatedGainLossHome;
    }

    currentHoldingsTotalHome += currentMarketValueHome;
    modeledHoldingsRemainingHome += modeledMarketValueHome;
    totalSellProceedsHome += sellProceedsHome;
    totalSoldMarketValueHome += soldMarketValueHome;

    const currentCategoryValuesHome: Record<string, number> = {};
    const modeledCategoryValuesHome: Record<string, number> = {};
    for (const cat of allCategories) {
      const w = parsedAllocs.decimalWeights[cat.id] || 0;
      currentCategoryValuesHome[cat.id] = currentMarketValueHome * w;
      modeledCategoryValuesHome[cat.id] = modeledMarketValueHome * w;
    }

    holdingRows.push({
      holdingId: h.id,
      accountId: acct.id,
      accountName: acct.name,
      accountType: acct.type,
      accountCurrency: acct.currency,
      portfolioId: acct.portfolioId,
      portfolioName: port?.name || "Default",
      isTaxable,
      securityId: h.securityId,
      symbol: sec?.symbol || "UNKNOWN",
      name: sec?.name || sec?.symbol || "Unknown Security",
      securityCurrency: (sec?.currency || acct.currency || "CAD").toUpperCase(),
      currentShares,
      unitPrice,
      priceCurrency,
      averageCost: val.averageCost,
      currentMarketValueHome,
      sellEnabled,
      sharesToSell,
      effectiveSalePrice,
      sellStatus,
      sellProceedsHome,
      estimatedGainLossHome,
      remainingShares,
      modeledMarketValueHome,
      currentWeightOfPortfolioPct: 0, // Backfilled once totals are known
      modeledWeightOfPortfolioPct: 0,
      categoryWeights: parsedAllocs.percentWeights,
      currentCategoryValuesHome,
      modeledCategoryValuesHome,
      hasWeightWarning: parsedAllocs.hasWeightWarning,
      hasModelOverride: Boolean(overrideMap && Object.keys(overrideMap).length > 0),
    });
  }

  // 2. Build BuyMatrixRow for modeled buys (including blank entries)
  let totalBuyCostHome = 0;
  let activeBuyCount = 0;
  const buyRows: BuyMatrixRow[] = [];

  for (const bm of buyModels) {
    const cleanSymbol = (bm.symbol || "").trim().toUpperCase();
    const isBlank = cleanSymbol.length === 0;

    // Resolve account (must be in filteredAccounts to count if scoped; fallback to first filtered or unassigned)
    let resolvedAcct = bm.accountId ? filteredAccountMap.get(bm.accountId) : undefined;
    if (!resolvedAcct && !bm.accountId && filteredAccounts.length > 0) {
      resolvedAcct = filteredAccounts[0];
    }
    const accountId = resolvedAcct ? resolvedAcct.id : "__unassigned__";
    const accountName = resolvedAcct
      ? resolvedAcct.name
      : bm.accountId && accounts.some((a) => a.id === bm.accountId)
        ? `${accounts.find((a) => a.id === bm.accountId)!.name} (Filtered Out)`
        : "Unassigned";
    const accountType = resolvedAcct?.type || "Modeled";
    const portfolioId = resolvedAcct?.portfolioId || "";
    const portfolioName = resolvedAcct
      ? portfolioMap.get(resolvedAcct.portfolioId)?.name || "Default"
      : "Modeled";

    // If user explicitly assigned buy to an account that is currently filtered out, exclude from filtered impact
    const isAccountFilteredOut =
      Boolean(bm.accountId) &&
      !filteredAccountMap.has(bm.accountId) &&
      accounts.some((a) => a.id === bm.accountId);

    const linkedSec = bm.securityId
      ? securityMap.get(bm.securityId)
      : cleanSymbol
        ? securities.find((s) => s.symbol.toUpperCase() === cleanSymbol)
        : undefined;

    const currency = (
      bm.currency ||
      linkedSec?.currency ||
      resolvedAcct?.currency ||
      normHome
    ).toUpperCase();

    const price = Math.max(0, Number(bm.price) || 0);
    const shares = Math.max(0, Number(bm.shares) || 0);
    const rawAmount = Math.max(0, Number(bm.amount) || 0);
    const effectiveAmount = rawAmount > 0 ? rawAmount : shares * price;
    const effectiveShares = shares > 0 ? shares : price > 0 ? effectiveAmount / price : 0;

    const amountHome = convertCurrency(effectiveAmount, currency, normHome, safeRate);
    const isActive =
      !isBlank && Boolean(bm.included) && amountHome > 0 && !isAccountFilteredOut;

    const parsedAllocs = isBlank
      ? {
          decimalWeights: Object.fromEntries(allCategories.map((c) => [c.id, 0])),
          percentWeights: Object.fromEntries(allCategories.map((c) => [c.id, 0])),
          rawSumPct: 0,
          hasWeightWarning: false,
        }
      : parseSecurityAllocations(
          linkedSec,
          allCategories,
          otherCatId,
          bm.customWeights && Object.keys(bm.customWeights).length > 0
            ? bm.customWeights
            : linkedSec
              ? securityWeightOverrides[linkedSec.id]
              : undefined,
        );

    const modeledCategoryValuesHome: Record<string, number> = {};
    for (const cat of allCategories) {
      const w = parsedAllocs.decimalWeights[cat.id] || 0;
      modeledCategoryValuesHome[cat.id] = isActive ? amountHome * w : 0;
    }

    if (isActive) {
      totalBuyCostHome += amountHome;
      activeBuyCount++;
    }

    buyRows.push({
      id: bm.id,
      isBlank,
      isActive,
      included: Boolean(bm.included),
      accountId,
      accountName,
      accountType,
      portfolioId,
      portfolioName,
      securityId: linkedSec?.id || bm.securityId || null,
      symbol: cleanSymbol,
      name: bm.name || linkedSec?.name || cleanSymbol,
      currency,
      price,
      shares: effectiveShares,
      amount: effectiveAmount,
      amountHome: isActive ? amountHome : 0,
      modeledWeightOfPortfolioPct: 0,
      categoryWeights: parsedAllocs.percentWeights,
      rawWeightSumPct: parsedAllocs.rawSumPct,
      hasWeightWarning: !isBlank && parsedAllocs.hasWeightWarning,
      modeledCategoryValuesHome,
    });
  }

  // 3. Account-level Cash & Proceeds accounting (ensures exact reconciliation across accounts & categories)
  const sellProceedsByAcct = new Map<string, number>();
  const buyCostByAcct = new Map<string, number>();

  for (const r of holdingRows) {
    sellProceedsByAcct.set(
      r.accountId,
      (sellProceedsByAcct.get(r.accountId) || 0) + r.sellProceedsHome,
    );
  }
  for (const b of buyRows) {
    if (!b.isActive) continue;
    buyCostByAcct.set(b.accountId, (buyCostByAcct.get(b.accountId) || 0) + b.amountHome);
  }

  const cashRows: CashMatrixRow[] = [];
  let currentCashTotalHome = 0;
  let endingCashHome = 0;
  let newCashRequiredHome = 0;

  if (includeCash) {
    for (const acct of filteredAccounts) {
      const startingCashHome = Math.max(
        0,
        calculateAccountCash(acct.balances, normHome, safeRate).totalHome,
      );
      const sellProceeds = sellProceedsByAcct.get(acct.id) || 0;
      const buyCost = buyCostByAcct.get(acct.id) || 0;
      const available = startingCashHome + sellProceeds;
      const endingCash = Math.max(0, available - buyCost);
      const newCashReq = Math.max(0, buyCost - available);

      currentCashTotalHome += startingCashHome;
      endingCashHome += endingCash;
      newCashRequiredHome += newCashReq;

      cashRows.push({
        accountId: acct.id,
        accountName: acct.name,
        accountType: acct.type,
        portfolioId: acct.portfolioId,
        portfolioName: portfolioMap.get(acct.portfolioId)?.name || "Default",
        startingCashHome,
        sellProceedsHome: sellProceeds,
        buyCostHome: buyCost,
        endingCashHome: endingCash,
        newCashRequiredHome: newCashReq,
        cashDeltaHome: endingCash - startingCashHome,
      });
    }

    // Account for unassigned buys in new cash required
    const unassignedBuyCost = buyCostByAcct.get("__unassigned__") || 0;
    if (unassignedBuyCost > 0) {
      newCashRequiredHome += unassignedBuyCost;
    }
  } else {
    newCashRequiredHome = Math.max(0, totalBuyCostHome - totalSellProceedsHome);
  }

  const modeledHoldingsTotalHome = modeledHoldingsRemainingHome + totalBuyCostHome;
  const currentTotalHome = currentHoldingsTotalHome + (includeCash ? currentCashTotalHome : 0);
  const modeledTotalHome = modeledHoldingsTotalHome + (includeCash ? endingCashHome : 0);

  // Backfill portfolio % weights on holdingRows and buyRows
  for (const r of holdingRows) {
    r.currentWeightOfPortfolioPct =
      currentTotalHome > 0 ? (r.currentMarketValueHome / currentTotalHome) * 100 : 0;
    r.modeledWeightOfPortfolioPct =
      modeledTotalHome > 0 ? (r.modeledMarketValueHome / modeledTotalHome) * 100 : 0;
  }
  for (const b of buyRows) {
    b.modeledWeightOfPortfolioPct =
      b.isActive && modeledTotalHome > 0 ? (b.amountHome / modeledTotalHome) * 100 : 0;
  }

  // 4. Totals by Asset Category
  const targetSum = Object.values(targets).reduce((s, v) => s + (Number(v) || 0), 0);
  const hasValidTargets = Math.abs(targetSum - 100) < 0.01;

  const categoryTotalsAll: CategoryTotalRow[] = allCategories.map((cat) => {
    let curVal = 0;
    let sellImpact = 0;
    let buyImpact = 0;
    let cashImpact = 0;

    for (const r of holdingRows) {
      const cVal = r.currentCategoryValuesHome[cat.id] || 0;
      const mVal = r.modeledCategoryValuesHome[cat.id] || 0;
      curVal += cVal;
      sellImpact += mVal - cVal; // negative or 0
    }

    for (const b of buyRows) {
      if (!b.isActive) continue;
      buyImpact += b.modeledCategoryValuesHome[cat.id] || 0;
    }

    if (includeCash && cat.id === cashCatId) {
      curVal += currentCashTotalHome;
      cashImpact = endingCashHome - currentCashTotalHome;
    }

    const modVal = curVal + sellImpact + buyImpact + cashImpact;
    const curPct = currentTotalHome > 0 ? (curVal / currentTotalHome) * 100 : 0;
    const modPct = modeledTotalHome > 0 ? (modVal / modeledTotalHome) * 100 : 0;
    const tPct = hasValidTargets ? Number(targets[cat.id]) || 0 : null;

    return {
      categoryId: cat.id,
      name: cat.name,
      color: cat.color,
      currentValueHome: curVal,
      currentPct: curPct,
      sellImpactHome: sellImpact,
      buyImpactHome: buyImpact,
      cashImpactHome: cashImpact,
      modeledValueHome: modVal,
      modeledPct: modPct,
      deltaValueHome: modVal - curVal,
      deltaPct: modPct - curPct,
      targetPct: tPct,
      currentDriftPct: tPct !== null ? curPct - tPct : null,
      modeledDriftPct: tPct !== null ? modPct - tPct : null,
    };
  });

  // Determine applicable categories: any category with > 0 weight in any filtered holding or filled buy,
  // or non-zero current/modeled value (including Cash when includeCash is true and cash/proceeds > 0)
  const applicableCategoryIds = new Set<string>();
  for (const r of holdingRows) {
    for (const [catId, pct] of Object.entries(r.categoryWeights)) {
      if (pct > 0.0001) applicableCategoryIds.add(catId);
    }
  }
  for (const b of buyRows) {
    if (b.isBlank) continue;
    for (const [catId, pct] of Object.entries(b.categoryWeights)) {
      if (pct > 0.0001) applicableCategoryIds.add(catId);
    }
  }
  for (const ct of categoryTotalsAll) {
    if (ct.currentValueHome > 1e-6 || ct.modeledValueHome > 1e-6) {
      applicableCategoryIds.add(ct.categoryId);
    }
  }

  const applicableCategories =
    applicableCategoryIds.size > 0
      ? allCategories.filter((c) => applicableCategoryIds.has(c.id))
      : allCategories;

  const categoryTotals = categoryTotalsAll.filter((ct) =>
    applicableCategories.some((c) => c.id === ct.categoryId),
  );

  // 5. Totals by Account
  const cashRowMap = new Map(cashRows.map((cr) => [cr.accountId, cr]));
  const accountTotals: AccountTotalRow[] = [];

  for (const acct of filteredAccounts) {
    const acctHoldings = holdingRows.filter((r) => r.accountId === acct.id);
    const acctBuys = buyRows.filter((b) => b.isActive && b.accountId === acct.id);
    const cr = cashRowMap.get(acct.id);

    const currentHoldingsHome = acctHoldings.reduce(
      (sum, r) => sum + r.currentMarketValueHome,
      0,
    );
    const modeledRemainingHome = acctHoldings.reduce(
      (sum, r) => sum + r.modeledMarketValueHome,
      0,
    );
    const buyCostHome = acctBuys.reduce((sum, b) => sum + b.amountHome, 0);
    const sellProceedsHome = acctHoldings.reduce((sum, r) => sum + r.sellProceedsHome, 0);

    const startingCashHome = includeCash ? cr?.startingCashHome || 0 : 0;
    const endingCash = includeCash ? cr?.endingCashHome || 0 : 0;
    const newCashReq = includeCash
      ? cr?.newCashRequiredHome || 0
      : Math.max(0, buyCostHome - sellProceedsHome);

    const currentValueHome = currentHoldingsHome + startingCashHome;
    const modeledHoldingsHome = modeledRemainingHome + buyCostHome;
    const modeledValueHome = modeledHoldingsHome + endingCash;

    const currentCatVals: Record<string, number> = {};
    const modeledCatVals: Record<string, number> = {};
    const currentCatPct: Record<string, number> = {};
    const modeledCatPct: Record<string, number> = {};

    for (const cat of allCategories) {
      let cVal = acctHoldings.reduce(
        (s, r) => s + (r.currentCategoryValuesHome[cat.id] || 0),
        0,
      );
      let mVal =
        acctHoldings.reduce((s, r) => s + (r.modeledCategoryValuesHome[cat.id] || 0), 0) +
        acctBuys.reduce((s, b) => s + (b.modeledCategoryValuesHome[cat.id] || 0), 0);

      if (includeCash && cat.id === cashCatId) {
        cVal += startingCashHome;
        mVal += endingCash;
      }

      currentCatVals[cat.id] = cVal;
      modeledCatVals[cat.id] = mVal;
      currentCatPct[cat.id] = currentValueHome > 0 ? (cVal / currentValueHome) * 100 : 0;
      modeledCatPct[cat.id] = modeledValueHome > 0 ? (mVal / modeledValueHome) * 100 : 0;
    }

    accountTotals.push({
      accountId: acct.id,
      accountName: acct.name,
      accountType: acct.type,
      portfolioId: acct.portfolioId,
      portfolioName: portfolioMap.get(acct.portfolioId)?.name || "Default",
      isUnassigned: false,
      holdingCount: acctHoldings.length,
      buyCount: acctBuys.length,
      currentHoldingsHome,
      startingCashHome,
      currentValueHome,
      currentPortfolioPct:
        currentTotalHome > 0 ? (currentValueHome / currentTotalHome) * 100 : 0,
      sellProceedsHome,
      buyCostHome,
      endingCashHome: endingCash,
      newCashRequiredHome: newCashReq,
      modeledHoldingsHome,
      modeledValueHome,
      modeledPortfolioPct:
        modeledTotalHome > 0 ? (modeledValueHome / modeledTotalHome) * 100 : 0,
      deltaValueHome: modeledValueHome - currentValueHome,
      currentCategoryValuesHome: currentCatVals,
      currentCategoryPctOfAccount: currentCatPct,
      modeledCategoryValuesHome: modeledCatVals,
      modeledCategoryPctOfAccount: modeledCatPct,
    });
  }

  // Include unassigned buys bucket if any exist so account totals still sum to modeledTotalHome
  const unassignedBuys = buyRows.filter((b) => b.isActive && b.accountId === "__unassigned__");
  if (unassignedBuys.length > 0) {
    const buyCostHome = unassignedBuys.reduce((s, b) => s + b.amountHome, 0);
    const currentCatVals: Record<string, number> = {};
    const modeledCatVals: Record<string, number> = {};
    const currentCatPct: Record<string, number> = {};
    const modeledCatPct: Record<string, number> = {};

    for (const cat of allCategories) {
      const mVal = unassignedBuys.reduce(
        (s, b) => s + (b.modeledCategoryValuesHome[cat.id] || 0),
        0,
      );
      currentCatVals[cat.id] = 0;
      modeledCatVals[cat.id] = mVal;
      currentCatPct[cat.id] = 0;
      modeledCatPct[cat.id] = buyCostHome > 0 ? (mVal / buyCostHome) * 100 : 0;
    }

    accountTotals.push({
      accountId: "__unassigned__",
      accountName: "Unassigned (Modeled)",
      accountType: "Modeled",
      portfolioId: "",
      portfolioName: "Modeled",
      isUnassigned: true,
      holdingCount: 0,
      buyCount: unassignedBuys.length,
      currentHoldingsHome: 0,
      startingCashHome: 0,
      currentValueHome: 0,
      currentPortfolioPct: 0,
      sellProceedsHome: 0,
      buyCostHome,
      endingCashHome: 0,
      newCashRequiredHome: buyCostHome,
      modeledHoldingsHome: buyCostHome,
      modeledValueHome: buyCostHome,
      modeledPortfolioPct: modeledTotalHome > 0 ? (buyCostHome / modeledTotalHome) * 100 : 0,
      deltaValueHome: buyCostHome,
      currentCategoryValuesHome: currentCatVals,
      currentCategoryPctOfAccount: currentCatPct,
      modeledCategoryValuesHome: modeledCatVals,
      modeledCategoryPctOfAccount: modeledCatPct,
    });
  }

  // 6. Totals by Holding (aggregated across all filtered accounts by security)
  const holdingAggMap = new Map<
    string,
    {
      key: string;
      securityId: string | null;
      symbol: string;
      name: string;
      securityCurrency: string;
      accountIds: Set<string>;
      accountNames: string[];
      isModeledOnly: boolean;
      currentShares: number;
      sharesSold: number;
      sharesBought: number;
      currentValueHome: number;
      modeledValueHome: number;
      currentCatVals: Record<string, number>;
      modeledCatVals: Record<string, number>;
      fallbackWeights: Record<string, number>;
    }
  >();

  const ensureHoldingAgg = (
    key: string,
    securityId: string | null,
    symbol: string,
    name: string,
    securityCurrency: string,
    isModeledOnly: boolean,
    fallbackWeights: Record<string, number>,
  ) => {
    let agg = holdingAggMap.get(key);
    if (!agg) {
      agg = {
        key,
        securityId,
        symbol,
        name,
        securityCurrency,
        accountIds: new Set<string>(),
        accountNames: [],
        isModeledOnly,
        currentShares: 0,
        sharesSold: 0,
        sharesBought: 0,
        currentValueHome: 0,
        modeledValueHome: 0,
        currentCatVals: Object.fromEntries(allCategories.map((c) => [c.id, 0])),
        modeledCatVals: Object.fromEntries(allCategories.map((c) => [c.id, 0])),
        fallbackWeights,
      };
      holdingAggMap.set(key, agg);
    }
    if (!isModeledOnly) agg.isModeledOnly = false;
    return agg;
  };

  for (const r of holdingRows) {
    const key = r.securityId || `sym:${r.symbol.toUpperCase()}`;
    const agg = ensureHoldingAgg(
      key,
      r.securityId,
      r.symbol,
      r.name,
      r.securityCurrency,
      false,
      r.categoryWeights,
    );
    if (!agg.accountIds.has(r.accountId)) {
      agg.accountIds.add(r.accountId);
      agg.accountNames.push(r.accountName);
    }
    agg.currentShares += r.currentShares;
    agg.sharesSold += r.sharesToSell;
    agg.currentValueHome += r.currentMarketValueHome;
    agg.modeledValueHome += r.modeledMarketValueHome;
    for (const cat of allCategories) {
      agg.currentCatVals[cat.id] += r.currentCategoryValuesHome[cat.id] || 0;
      agg.modeledCatVals[cat.id] += r.modeledCategoryValuesHome[cat.id] || 0;
    }
  }

  for (const b of buyRows) {
    if (!b.isActive) continue;
    const key = b.securityId || `sym:${b.symbol.toUpperCase()}`;
    const agg = ensureHoldingAgg(
      key,
      b.securityId,
      b.symbol,
      b.name,
      b.currency,
      true,
      b.categoryWeights,
    );
    if (!agg.accountIds.has(b.accountId)) {
      agg.accountIds.add(b.accountId);
      agg.accountNames.push(b.accountName);
    }
    agg.sharesBought += b.shares;
    agg.modeledValueHome += b.amountHome;
    for (const cat of allCategories) {
      agg.modeledCatVals[cat.id] += b.modeledCategoryValuesHome[cat.id] || 0;
    }
  }

  const holdingTotals: HoldingTotalRow[] = Array.from(holdingAggMap.values()).map((agg) => {
    const curPct = currentTotalHome > 0 ? (agg.currentValueHome / currentTotalHome) * 100 : 0;
    const modPct = modeledTotalHome > 0 ? (agg.modeledValueHome / modeledTotalHome) * 100 : 0;

    // Effective category weights: based on modeled value if > 0, else current value if > 0, else fallbackWeights
    const effectiveWeights: Record<string, number> = {};
    if (agg.modeledValueHome > 1e-6) {
      for (const cat of allCategories) {
        effectiveWeights[cat.id] = (agg.modeledCatVals[cat.id] / agg.modeledValueHome) * 100;
      }
    } else if (agg.currentValueHome > 1e-6) {
      for (const cat of allCategories) {
        effectiveWeights[cat.id] = (agg.currentCatVals[cat.id] / agg.currentValueHome) * 100;
      }
    } else {
      for (const cat of allCategories) {
        effectiveWeights[cat.id] = agg.fallbackWeights[cat.id] || 0;
      }
    }

    return {
      key: agg.key,
      securityId: agg.securityId,
      symbol: agg.symbol,
      name: agg.name,
      securityCurrency: agg.securityCurrency,
      accountIds: Array.from(agg.accountIds),
      accountNames: agg.accountNames,
      accountCount: agg.accountIds.size,
      isModeledOnly: agg.isModeledOnly,
      currentShares: agg.currentShares,
      sharesSold: agg.sharesSold,
      sharesBought: agg.sharesBought,
      modeledShares: Math.max(0, agg.currentShares - agg.sharesSold + agg.sharesBought),
      currentValueHome: agg.currentValueHome,
      currentPortfolioPct: curPct,
      modeledValueHome: agg.modeledValueHome,
      modeledPortfolioPct: modPct,
      deltaValueHome: agg.modeledValueHome - agg.currentValueHome,
      deltaPortfolioPct: modPct - curPct,
      categoryWeights: effectiveWeights,
      currentCategoryValuesHome: agg.currentCatVals,
      modeledCategoryValuesHome: agg.modeledCatVals,
    };
  });

  const deltaTotalHome = modeledTotalHome - currentTotalHome;
  const deltaTotalPct =
    currentTotalHome > 0 ? (deltaTotalHome / currentTotalHome) * 100 : 0;

  const summary: MatrixSummary = {
    currentHoldingsTotalHome,
    currentCashTotalHome: includeCash ? currentCashTotalHome : 0,
    currentTotalHome,
    totalSellProceedsHome,
    totalSoldMarketValueHome,
    fullSellCount,
    partialSellCount,
    totalBuyCostHome,
    activeBuyCount,
    netCashFlowHome: totalSellProceedsHome - totalBuyCostHome,
    endingCashHome: includeCash ? endingCashHome : 0,
    newCashRequiredHome,
    uninvestedProceedsHome: Math.max(0, totalSellProceedsHome - totalBuyCostHome),
    modeledHoldingsTotalHome,
    modeledTotalHome,
    deltaTotalHome,
    deltaTotalPct,
    hasActiveTrades: fullSellCount > 0 || partialSellCount > 0 || activeBuyCount > 0,
    totalEstimatedTaxableGainHome,
  };

  return {
    investmentAccounts,
    filteredAccounts,
    applicableCategories,
    allCategories,
    cashCategoryId: cashCatId,
    otherCategoryId: otherCatId,
    holdingRows,
    buyRows,
    cashRows,
    categoryTotals,
    accountTotals,
    holdingTotals,
    summary,
  };
}
