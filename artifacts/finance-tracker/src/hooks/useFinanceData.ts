import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";

import type { Portfolio, Account, Transaction, Holding, Security, PriceCache, ContributionRecord, ExpenseCategory, LedgerTransaction, LedgerSplit, AutoCategoryRule, DistributionImport } from "../lib/db";

export function usePortfolios() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["portfolios"],
    queryFn: () => apiFetch("/finance/portfolios") as Promise<Portfolio[]>,
    enabled: !!user
  });
}

export function useAccounts() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["accounts"],
    queryFn: () => apiFetch("/finance/accounts") as Promise<Account[]>,
    enabled: !!user
  });
}

export function useTransactions(accountId: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["transactions", accountId],
    queryFn: () => apiFetch(`/finance/accounts/${accountId}/transactions`) as Promise<Transaction[]>,
    enabled: !!user && !!accountId
  });
}

export function useHoldings() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["holdings"],
    queryFn: () => apiFetch("/db/holdings") as Promise<Holding[]>,
    enabled: !!user
  });
}

export function useSecurities() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["securities"],
    queryFn: () => apiFetch("/db/securities") as Promise<Security[]>,
    enabled: !!user
  });
}

export function usePrices() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["prices"],
    queryFn: () => apiFetch("/db/priceCache") as Promise<PriceCache[]>,
    enabled: !!user
  });
}

export function useContributions() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["contributions"],
    queryFn: () => apiFetch("/db/contributionRecords") as Promise<ContributionRecord[]>,
    enabled: !!user
  });
}

export function useCategories() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch("/db/expenseCategories") as Promise<ExpenseCategory[]>,
    enabled: !!user
  });
}

export function useLedgerTransactions() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["ledgerTransactions"],
    queryFn: () => apiFetch("/db/ledgerTransactions") as Promise<LedgerTransaction[]>,
    enabled: !!user
  });
}

export function useLedgerSplits() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["ledgerSplits"],
    queryFn: () => apiFetch("/db/ledgerSplits") as Promise<LedgerSplit[]>,
    enabled: !!user
  });
}

export function useRules() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["rules"],
    queryFn: () => apiFetch("/db/autoCategoryRules") as Promise<AutoCategoryRule[]>,
    enabled: !!user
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
    enabled: !!user
  });
}
