import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";

export function usePortfolios() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["portfolios"],
    queryFn: () => apiFetch("/finance/portfolios"),
    enabled: !!user
  });
}

export function useAccounts() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["accounts"],
    queryFn: () => apiFetch("/finance/accounts"),
    enabled: !!user
  });
}

export function useTransactions(accountId: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["transactions", accountId],
    queryFn: () => apiFetch(`/finance/accounts/${accountId}/transactions`),
    enabled: !!user && !!accountId
  });
}

// Stubs for remaining entities (to be implemented on backend later if needed)
// For now, return empty arrays to prevent crashes
export function useHoldings() { return { data: [] }; }
export function useSecurities() { return { data: [] }; }
export function usePrices() { return { data: [] }; }
export function useContributions() { return { data: [] }; }
export function useCategories() { return { data: [] }; }
export function useLedgerTransactions() { return { data: [] }; }
export function useLedgerSplits() { return { data: [] }; }
export function useRules() { return { data: [] }; }
export function useDistributionImports(status?: string) { return { data: [] }; }
