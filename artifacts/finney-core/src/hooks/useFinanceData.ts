import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../lib/api";
import { fetchQuotes } from "../lib/marketData";
import { useAuth } from "../contexts/AuthContext";

import type { Portfolio, Account, Transaction, Holding, Security, PriceCache, ContributionRecord, ExpenseCategory, LedgerTransaction, LedgerSplit, AutoCategoryRule, DistributionImport, CdsTaxBreakdown, LedgerRecurringTransaction } from "../lib/db";

// Stale times: how long cached data is considered fresh before a background refetch
const STALE = {
  static: 10 * 60 * 1000,   // 10 min – rarely changing data (portfolios, accounts, securities, categories)
  prices: 2 * 60 * 1000,    // 2 min  – price cache (aligns with market overview server cache)
  transactions: 3 * 60 * 1000, // 3 min
  settings: 5 * 60 * 1000,  // 5 min
};

export function useAppSettings() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["appSettings"],
    queryFn: () => apiFetch("/db/appSettings").then(res => {
      const data = res[0] || {
        yahooFinanceUrl: "https://query2.finance.yahoo.com/v8/finance/chart/",
        stooqUrl: "https://stooq.com/q/l/",
        tradingViewWidgetUrl: "https://s.tradingview.com/widgetembed/",
        tradingViewChartUrl: "https://www.tradingview.com/chart/",
        googleFinanceUrl: "https://www.google.com/finance/beta/quote/"
      };
      if (data && typeof data.rssFeeds === 'string') {
        try {
          data.rssFeeds = JSON.parse(data.rssFeeds);
        } catch (e) {
          console.error("Failed to parse rssFeeds:", e);
        }
      }
      if (data && typeof data.menuConfig === 'string') {
        try {
          data.menuConfig = JSON.parse(data.menuConfig);
        } catch (e) {
          console.error("Failed to parse menuConfig:", e);
        }
      }
      if (data && typeof data.bottomBarShortcuts === 'string') {
        try {
          data.bottomBarShortcuts = JSON.parse(data.bottomBarShortcuts);
        } catch (e) {
          console.error("Failed to parse bottomBarShortcuts:", e);
        }
      }
      if (data && typeof data.taxRates === 'string') {
        try {
          data.taxRates = JSON.parse(data.taxRates);
        } catch (e) {
          console.error("Failed to parse taxRates:", e);
        }
      }
      return data;
    }),
    enabled: !!user,
    staleTime: STALE.settings,
  });
}

export function usePortfolios() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["portfolios"],
    queryFn: () => apiFetch("/finance/portfolios") as Promise<Portfolio[]>,
    enabled: !!user,
    staleTime: STALE.static,
  });
}

export function useAccounts() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["accounts"],
    queryFn: () => apiFetch("/finance/accounts") as Promise<Account[]>,
    enabled: !!user,
    staleTime: STALE.static,
  });
}

export function useAccountDataPresence() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["accountDataPresence"],
    queryFn: () => apiFetch("/finance/accounts/data-presence") as Promise<Record<string, boolean>>,
    enabled: !!user,
    staleTime: STALE.transactions,
  });
}

export function useTransactions(accountId: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["transactions", accountId],
    queryFn: () => apiFetch(`/finance/accounts/${accountId}/transactions`) as Promise<Transaction[]>,
    enabled: !!user && !!accountId,
    staleTime: STALE.transactions,
  });
}

export function useHoldings() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["holdings"],
    queryFn: () => apiFetch("/db/holdings") as Promise<Holding[]>,
    enabled: !!user,
    staleTime: STALE.transactions,
  });
}

export function useSecurities() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["securities"],
    queryFn: () => apiFetch("/db/securities") as Promise<Security[]>,
    enabled: !!user,
    staleTime: STALE.static,
  });
}

export function usePrices() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["prices"],
    queryFn: () => apiFetch("/prices/latest") as Promise<PriceCache[]>,
    enabled: !!user,
    staleTime: STALE.prices,
  });
}

/**
 * Unified USD/CAD FX rate hook shared across all pages.
 * Immediately returns the cached USDCAD=X rate from priceCache (so there is never
 * a 1.0 fallback flash or mismatch with Holdings), and refreshes in the background
 * via /api/quotes while keeping the cached value if the live fetch fails.
 */
export function useFxRate() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const pricesQuery = usePrices();

  const cachedRate = pricesQuery.data?.find(p => p.symbol === "USDCAD=X")?.price;

  const liveQuery = useQuery({
    queryKey: ["fxRate", "USDCAD=X"],
    queryFn: async () => {
      const qs = await fetchQuotes(["USDCAD=X"]);
      const q = qs.find(x => x.symbol === "USDCAD=X");
      if (q && isFinite(q.price) && q.price > 0) {
        // Sync updated FX rate into ["prices"] cache so all pages stay identical
        queryClient.setQueryData<PriceCache[]>(["prices"], (prev) => {
          if (!prev) return prev;
          const idx = prev.findIndex(p => p.symbol === "USDCAD=X");
          const updatedEntry: PriceCache = {
            symbol: "USDCAD=X",
            price: q.price,
            currency: "CAD",
            change: q.change || 0,
            changePct: q.changePct || 0,
            fetchedAt: new Date().toISOString(),
          };
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = { ...next[idx], ...updatedEntry };
            return next;
          }
          return [...prev, updatedEntry];
        });
        return q.price;
      }
      return null;
    },
    enabled: !!user,
    staleTime: 10 * 60 * 1000, // 10 min
    retry: 1,
  });

  const validLive = liveQuery.data && liveQuery.data > 0 ? liveQuery.data : null;
  const validCached = cachedRate && cachedRate > 0 ? cachedRate : null;
  const rate = validLive ?? validCached ?? 1;

  return {
    usdCadRate: rate,
    hasRate: validLive !== null || validCached !== null,
    isLoading: pricesQuery.isLoading && liveQuery.isLoading,
  };
}

export function useContributions() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["contributions"],
    queryFn: () => apiFetch("/db/contributionRecords") as Promise<ContributionRecord[]>,
    enabled: !!user,
    staleTime: STALE.static,
  });
}

export function useCategories() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch("/db/expenseCategories") as Promise<ExpenseCategory[]>,
    enabled: !!user,
    staleTime: STALE.static,
  });
}

export function useAssetCategories() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["assetCategories"],
    queryFn: () => apiFetch("/db/assetCategories") as Promise<{id: string, name: string, color: string}[]>,
    enabled: !!user,
    staleTime: STALE.static,
  });
}

export function useLedgerTransactions() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["ledgerTransactions"],
    queryFn: () => apiFetch("/db/ledgerTransactions") as Promise<LedgerTransaction[]>,
    enabled: !!user,
    staleTime: STALE.transactions,
  });
}

export function useLedgerRecurringTransactions() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["ledgerRecurringTransactions"],
    queryFn: () => apiFetch("/db/ledgerRecurringTransactions") as Promise<LedgerRecurringTransaction[]>,
    enabled: !!user,
    staleTime: STALE.transactions,
  });
}

export function useLedgerSplits() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["ledgerSplits"],
    queryFn: () => apiFetch("/db/ledgerSplits") as Promise<LedgerSplit[]>,
    enabled: !!user,
    staleTime: STALE.transactions,
  });
}

export function useRules() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["rules"],
    queryFn: () => apiFetch("/db/autoCategoryRules") as Promise<AutoCategoryRule[]>,
    enabled: !!user,
    staleTime: STALE.static,
  });
}

export function useDistributionImports(status?: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["distributionImports", status],
    queryFn: () => {
      let url = "/db/distributionImports";
      if (status) url += `?status=${status}`;
      return apiFetch(url) as Promise<DistributionImport[]>;
    },
    enabled: !!user,
    staleTime: STALE.transactions,
  });
}

export function useTransactionTypes() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["transactionTypes"],
    queryFn: () => apiFetch("/db/transactionTypes") as Promise<{id: string, name: string, cashImpact: string, costBasisImpact: string, sharesImpact: string, isSystem: boolean}[]>,
    enabled: !!user,
    staleTime: STALE.static,
  });
}

export function useCdsTaxBreakdowns() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["cdsTaxBreakdowns"],
    queryFn: () => apiFetch("/db/cdsTaxBreakdowns") as Promise<CdsTaxBreakdown[]>,
    enabled: !!user,
    staleTime: STALE.static,
  });
}

export function useAccountPermissions() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["accountPermissions", user?.id],
    queryFn: () => apiFetch("/db/accountPermissions") as Promise<{id: string, userId: string, accountId: string, permissionLevel: 'view' | 'edit'}[]>,
    enabled: !!user,
    staleTime: STALE.static,
  });
}

export function usePortfolioPermissions() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["portfolioPermissions", user?.id],
    queryFn: () => apiFetch("/db/portfolioPermissions") as Promise<{id: string, userId: string, portfolioId: string, permissionLevel: 'view' | 'edit'}[]>,
    enabled: !!user,
    staleTime: STALE.static,
  });
}
