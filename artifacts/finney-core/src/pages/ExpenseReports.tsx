import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useAppSettings } from '../hooks/useFinanceData';
import { SearchableSelect } from '@/components/SearchableSelect';
import { useState, useMemo, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { db, type LedgerTransaction, type LedgerSplit } from '@/lib/db';
import { formatCurrency } from '@/lib/csvUtils';
import { PieChart, Pie, Cell, Tooltip as RechartsTooltip, ResponsiveContainer, Legend, BarChart, Bar, XAxis, YAxis, CartesianGrid, AreaChart, Area } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from '@/components/ui/command';
import { BarChart3, TrendingDown, ArrowRightLeft, Target, LineChart, Check, ChevronsUpDown, Tags } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import Categories from '@/pages/Categories';
import { usePrivacy } from '@/contexts/PrivacyContext';

const CHART_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4', '#ec4899', '#84cc16'];

function CustomizedAxisTick(props: any) {
  const { x, y, payload } = props;
  if (!payload || !payload.value) return null;
  
  const valueStr = String(payload.value);
  if (valueStr.includes('\n')) {
    const [top, bottom] = valueStr.split('\n');
    return (
      <g transform={`translate(${x},${y})`}>
        <text x={0} y={0} dy={12} textAnchor="middle" className="fill-muted-foreground text-[10px] sm:text-[11px]">
          <tspan x="0" dy="0" fontWeight="500">{top}</tspan>
          <tspan x="0" dy="14" className="fill-muted-foreground/60 text-[9px] sm:text-[10px]">{bottom}</tspan>
        </text>
      </g>
    );
  }
  
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={0} dy={12} textAnchor="middle" className="fill-muted-foreground text-[10px] sm:text-[11px]">
        {valueStr}
      </text>
    </g>
  );
}

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    const spending = payload[0]?.payload?.amount || 0;
    const income = payload[0]?.payload?.income || 0;
    const gap = income - spending;
    const isPositive = gap >= 0;

    return (
      <div className="bg-background border border-border p-3 rounded-lg shadow-md space-y-1.5 text-xs">
        <p className="font-semibold text-foreground border-b pb-1 mb-1">{label.replace('\n', ' ')}</p>
        <div className="flex justify-between gap-8">
          <span className="text-muted-foreground">Spending:</span>
          <span className="font-mono font-medium text-rose-600 dark:text-rose-400">{formatCurrency(spending)}</span>
        </div>
        <div className="flex justify-between gap-8">
          <span className="text-muted-foreground">Income:</span>
          <span className="font-mono font-medium text-emerald-600 dark:text-emerald-400">{formatCurrency(income)}</span>
        </div>
        <div className="flex justify-between gap-8 border-t border-border/50 pt-1.5 mt-1.5 font-semibold">
          <span className="text-muted-foreground">Gap:</span>
          <span className={cn("font-mono", isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
            {isPositive ? '+' : ''}{formatCurrency(gap)}
          </span>
        </div>
      </div>
    );
  }
  return null;
};

function formatDonutTotal(val: number): string {
  if (val >= 1_000_000) {
    return `$${(val / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (val >= 10_000) {
    return `$${(val / 1000).toFixed(0)}k`;
  }
  if (val >= 1_000) {
    return `$${(val / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return formatCurrency(val);
}

export default function ExpenseReports() {
  const [timeFilter, setTimeFilter] = useState<'thisMonth' | 'lastMonth' | 'thisYear' | 'lastYear' | 'ytd' | 'all' | 'custom'>('ytd');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const [trendsTimeFilter, setTrendsTimeFilter] = useState<string>('ytd');
  const [trendsCustomStartDate, setTrendsCustomStartDate] = useState<string>('');
  const [trendsCustomEndDate, setTrendsCustomEndDate] = useState<string>('');
  const [trendsCategoryFilter, setTrendsCategoryFilter] = useState<string>('all');
  const [trendsCategoryOpen, setTrendsCategoryOpen] = useState(false);
  const [activeExpenseGroup, setActiveExpenseGroup] = useState<string | null>(null);
  const [activeExcludedGroup, setActiveExcludedGroup] = useState<string | null>(null);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [activeIncomeGroup, setActiveIncomeGroup] = useState<string | null>(null);
  const [expandedIncomeGroups, setExpandedIncomeGroups] = useState<Set<string>>(new Set());
  const [expandedExpenseGroups, setExpandedExpenseGroups] = useState<Set<string>>(new Set());

  const allAccounts = useAccounts().data || [];
  const categories = useCategories().data || [];
  const transactions = useLedgerTransactions().data || [];
  const splits = useLedgerSplits().data || [];
  const splitsByTxId = useMemo(() => {
    const map = new Map<string, typeof splits>();
    for (const s of splits) {
      const list = map.get(s.transactionId);
      if (list) list.push(s);
      else map.set(s.transactionId, [s]);
    }
    return map;
  }, [splits]);
  const investmentTxs = useTransactions('all').data || [];

  const { user } = useAuth();
  const appSettingsQuery = useAppSettings();
  const localDefault = user ? (localStorage.getItem(`finney_${user.id}_default_expense_account_id`) || localStorage.getItem('finney_default_expense_account_id')) : null;
  const defaultExpenseAccountId = localDefault || appSettingsQuery.data?.defaultExpenseAccountId;

  const [selectedAccountId, setSelectedAccountId] = useState<string>('all');
  const [trendsSelectedAccountId, setTrendsSelectedAccountId] = useState<string>('all');

  useEffect(() => {
    if (defaultExpenseAccountId) {
      setSelectedAccountId(defaultExpenseAccountId);
      setTrendsSelectedAccountId(defaultExpenseAccountId);
    }
  }, [defaultExpenseAccountId]);

  const bankingAccounts = useMemo(() => {
    const BANKING_TYPES = ['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'];
    return allAccounts.filter(a => BANKING_TYPES.includes(a.type));
  }, [allAccounts]);

  const catMap = new Map((categories || []).map(c => [c.id, c]));

  const incomeAccountIds = useMemo(() => {
    if (!user) return [];
    try {
      const stored = localStorage.getItem(`finney_${user.id}_income_accounts`) || localStorage.getItem('finney_income_accounts');
      if (stored) return JSON.parse(stored) as string[];
    } catch {}
    return allAccounts.filter(a => a.type === 'Non-Registered').map(a => a.id);
  }, [allAccounts, user]);

  const {
    expenseGroups,
    expenseSubcatsMap,
    excludedGroups,
    excludedSubcatsMap,
    incomeGroups,
    incSubcatMap,
    transfers
  } = useMemo(() => {
    const allTxs = transactions || [];
    // Expenses are filtered by selectedAccountId; income uses all transactions
    let txs = selectedAccountId !== 'all'
      ? allTxs.filter(t => t.accountId === selectedAccountId)
      : allTxs;
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    if (timeFilter === 'thisMonth') {
      const start = new Date(currentYear, currentMonth, 1).toISOString();
      txs = txs.filter(t => t.date >= start);
    } else if (timeFilter === 'lastMonth') {
      const start = new Date(currentYear, currentMonth - 1, 1).toISOString();
      const end = new Date(currentYear, currentMonth, 0, 23, 59, 59, 999).toISOString();
      txs = txs.filter(t => t.date >= start && t.date <= end);
    } else if (timeFilter === 'thisYear' || timeFilter === 'ytd') {
      const start = new Date(currentYear, 0, 1).toISOString();
      txs = txs.filter(t => t.date >= start);
    } else if (timeFilter === 'lastYear') {
      const start = new Date(currentYear - 1, 0, 1).toISOString();
      const end = new Date(currentYear - 1, 11, 31, 23, 59, 59, 999).toISOString();
      txs = txs.filter(t => t.date >= start && t.date <= end);
    } else if (timeFilter === 'custom') {
      if (customStartDate) {
        txs = txs.filter(t => t.date.substring(0, 10) >= customStartDate);
      }
      if (customEndDate) {
        txs = txs.filter(t => t.date.substring(0, 10) <= customEndDate);
      }
    }

    const expGroupMap = new Map<string, number>();
    const expSubcatsMap = new Map<string, Map<string, number>>();
    const excludedGroupMap = new Map<string, number>();
    const excludedSubcatsMap = new Map<string, Map<string, number>>();
    const incGroupMap = new Map<string, number>();
    const incSubcatMap = new Map<string, Map<string, number>>();
    let totalTransfers = 0;

    const isMatched = (tCategoryId: string | null | undefined) => {
      if (categoryFilter === 'all') return true;
      const cat = tCategoryId ? catMap.get(tCategoryId) : null;
      if (categoryFilter.startsWith('group:')) {
        const groupName = categoryFilter.substring(6);
        return cat?.group === groupName;
      }
      if (categoryFilter.startsWith('subcat:')) {
        const catId = categoryFilter.substring(7);
        return tCategoryId === catId;
      }
      return true;
    };

    const accountNameMap = new Map(allAccounts.map(a => [a.id, a.name]));
    const getAccountName = (id: string) => accountNameMap.get(id) || 'Unknown Account';

    // 1. Process ledger transactions for EXPENSES (uses account-filtered txs)
    for (const t of txs) {
      if (t.transferAccountId) {
        totalTransfers += Math.abs(t.amount);
        continue;
      }

      if (t.isSplit && splits) {
        const txSplits = splitsByTxId.get(t.id) || [];
        for (const s of txSplits) {
          const cat = catMap.get(s.categoryId);
          if (cat?.type === 'Transfer') {
            totalTransfers += Math.abs(s.amount);
          } else if (cat?.excludeFromExpenses) {
            if (s.amount < 0) {
              if (isMatched(s.categoryId)) {
                const group = cat?.group || 'Uncategorized';
                const name = cat?.name || 'Uncategorized';
                excludedGroupMap.set(group, (excludedGroupMap.get(group) || 0) + Math.abs(s.amount));

                if (!excludedSubcatsMap.has(group)) excludedSubcatsMap.set(group, new Map());
                const sub = excludedSubcatsMap.get(group)!;
                sub.set(name, (sub.get(name) || 0) + Math.abs(s.amount));
              }
            }
          } else if (s.amount < 0) {
            if (isMatched(s.categoryId)) {
              const group = cat?.group || 'Uncategorized';
              const name = cat?.name || 'Uncategorized';
              expGroupMap.set(group, (expGroupMap.get(group) || 0) + Math.abs(s.amount));

              if (!expSubcatsMap.has(group)) expSubcatsMap.set(group, new Map());
              const sub = expSubcatsMap.get(group)!;
              sub.set(name, (sub.get(name) || 0) + Math.abs(s.amount));
            }
          }
        }
      } else {
        const cat = t.categoryId ? catMap.get(t.categoryId) : undefined;
        if (cat?.type === 'Transfer') {
          totalTransfers += Math.abs(t.amount);
        } else if (cat?.excludeFromExpenses) {
          if (t.amount < 0) {
            if (isMatched(t.categoryId)) {
              const group = cat?.group || 'Uncategorized';
              const name = cat?.name || 'Uncategorized';
              excludedGroupMap.set(group, (excludedGroupMap.get(group) || 0) + Math.abs(t.amount));

              if (!excludedSubcatsMap.has(group)) excludedSubcatsMap.set(group, new Map());
              const sub = excludedSubcatsMap.get(group)!;
              sub.set(name, (sub.get(name) || 0) + Math.abs(t.amount));
            }
          }
        } else if (t.amount < 0) {
          if (isMatched(t.categoryId)) {
            const group = cat?.group || 'Uncategorized';
            const name = cat?.name || 'Uncategorized';
            expGroupMap.set(group, (expGroupMap.get(group) || 0) + Math.abs(t.amount));

            if (!expSubcatsMap.has(group)) expSubcatsMap.set(group, new Map());
            const sub = expSubcatsMap.get(group)!;
            sub.set(name, (sub.get(name) || 0) + Math.abs(t.amount));
          }
        }
      }
    }

    // 2. Process ledger transactions for INCOME (uses ALL transactions, independent of account filter)
    let incomeTxs = allTxs;
    // Apply same time filter to income transactions
    if (timeFilter === 'thisMonth') {
      const start = new Date(currentYear, currentMonth, 1).toISOString();
      incomeTxs = incomeTxs.filter(t => t.date >= start);
    } else if (timeFilter === 'lastMonth') {
      const start = new Date(currentYear, currentMonth - 1, 1).toISOString();
      const end = new Date(currentYear, currentMonth, 0, 23, 59, 59, 999).toISOString();
      incomeTxs = incomeTxs.filter(t => t.date >= start && t.date <= end);
    } else if (timeFilter === 'thisYear' || timeFilter === 'ytd') {
      const start = new Date(currentYear, 0, 1).toISOString();
      incomeTxs = incomeTxs.filter(t => t.date >= start);
    } else if (timeFilter === 'lastYear') {
      const start = new Date(currentYear - 1, 0, 1).toISOString();
      const end = new Date(currentYear - 1, 11, 31, 23, 59, 59, 999).toISOString();
      incomeTxs = incomeTxs.filter(t => t.date >= start && t.date <= end);
    } else if (timeFilter === 'custom') {
      if (customStartDate) {
        incomeTxs = incomeTxs.filter(t => t.date.substring(0, 10) >= customStartDate);
      }
      if (customEndDate) {
        incomeTxs = incomeTxs.filter(t => t.date.substring(0, 10) <= customEndDate);
      }
    }

    for (const t of incomeTxs) {
      if (t.transferAccountId) continue;

      if (t.isSplit && splits) {
        const txSplits = splitsByTxId.get(t.id) || [];
        for (const s of txSplits) {
          const cat = catMap.get(s.categoryId);
          if (cat?.type === 'Transfer') continue;
          if (cat?.excludeFromExpenses) continue;
          if (s.amount > 0 && incomeAccountIds.includes(t.accountId)) {
            const accName = getAccountName(t.accountId);
            const name = cat?.name || 'Uncategorized';
            incGroupMap.set(accName, (incGroupMap.get(accName) || 0) + s.amount);
            if (!incSubcatMap.has(accName)) incSubcatMap.set(accName, new Map());
            const sub = incSubcatMap.get(accName)!;
            sub.set(name, (sub.get(name) || 0) + s.amount);
          }
        }
      } else {
        const cat = t.categoryId ? catMap.get(t.categoryId) : undefined;
        if (cat?.type === 'Transfer') continue;
        if (cat?.excludeFromExpenses) continue;
        if (t.amount > 0 && incomeAccountIds.includes(t.accountId)) {
          const accName = getAccountName(t.accountId);
          const name = cat?.name || 'Uncategorized';
          incGroupMap.set(accName, (incGroupMap.get(accName) || 0) + t.amount);
          if (!incSubcatMap.has(accName)) incSubcatMap.set(accName, new Map());
          const sub = incSubcatMap.get(accName)!;
          sub.set(name, (sub.get(name) || 0) + t.amount);
        }
      }
    }

    // 3. Process investment transactions for income (independent of account filter)
    let invTxs = investmentTxs || [];
    if (timeFilter === 'thisMonth') {
      const start = new Date(currentYear, currentMonth, 1).toISOString();
      invTxs = invTxs.filter(t => t.date >= start);
    } else if (timeFilter === 'lastMonth') {
      const start = new Date(currentYear, currentMonth - 1, 1).toISOString();
      const end = new Date(currentYear, currentMonth, 0, 23, 59, 59, 999).toISOString();
      invTxs = invTxs.filter(t => t.date >= start && t.date <= end);
    } else if (timeFilter === 'thisYear' || timeFilter === 'ytd') {
      const start = new Date(currentYear, 0, 1).toISOString();
      invTxs = invTxs.filter(t => t.date >= start);
    } else if (timeFilter === 'lastYear') {
      const start = new Date(currentYear - 1, 0, 1).toISOString();
      const end = new Date(currentYear - 1, 11, 31, 23, 59, 59, 999).toISOString();
      invTxs = invTxs.filter(t => t.date >= start && t.date <= end);
    } else if (timeFilter === 'custom') {
      if (customStartDate) {
        invTxs = invTxs.filter(t => t.date.substring(0, 10) >= customStartDate);
      }
      if (customEndDate) {
        invTxs = invTxs.filter(t => t.date.substring(0, 10) <= customEndDate);
      }
    }

    const validInvTypes = ['Dividend', 'Interest', 'Distribution', 'Other Income', 'Foreign Income', 'Capital Gain Distribution'];
    for (const t of invTxs) {
      if (incomeAccountIds.includes(t.accountId) && validInvTypes.includes(t.type)) {
        const accName = getAccountName(t.accountId);
        const name = t.type;
        incGroupMap.set(accName, (incGroupMap.get(accName) || 0) + t.amount);
        if (!incSubcatMap.has(accName)) incSubcatMap.set(accName, new Map());
        const sub = incSubcatMap.get(accName)!;
        sub.set(name, (sub.get(name) || 0) + t.amount);
      }
    }

    return {
      expenseGroups: Array.from(expGroupMap.entries()).map(([name, value]) => ({ name, value })).sort((a,b) => b.value - a.value),
      expenseSubcatsMap: new Map(Array.from(expSubcatsMap.entries()).map(([group, subMap]) => {
        return [group, Array.from(subMap.entries()).map(([name, value]) => ({ name, value })).sort((a,b) => b.value - a.value)];
      })),
      excludedGroups: Array.from(excludedGroupMap.entries()).map(([name, value]) => ({ name, value })).sort((a,b) => b.value - a.value),
      excludedSubcatsMap: new Map(Array.from(excludedSubcatsMap.entries()).map(([group, subMap]) => {
        return [group, Array.from(subMap.entries()).map(([name, value]) => ({ name, value })).sort((a,b) => b.value - a.value)];
      })),
      incomeGroups: Array.from(incGroupMap.entries()).map(([name, value]) => ({ name, value })).sort((a,b) => b.value - a.value),
      incSubcatMap,
      transfers: totalTransfers
    };
  }, [transactions, splits, categories, investmentTxs, incomeAccountIds, timeFilter, customStartDate, customEndDate, categoryFilter, allAccounts, selectedAccountId]);

  const expenseCategories = useMemo(() => {
    return categories.filter(c => c.type === 'Expense');
  }, [categories]);

  const searchableCategoryOptions = useMemo(() => {
    const options: Array<{ value: string; label: string; type: 'group' | 'subcat' | 'all' }> = [
      { value: 'all', label: 'All Categories', type: 'all' }
    ];

    // Extract unique groups
    const groups = new Set<string>();
    expenseCategories.forEach(c => {
      if (c.group) groups.add(c.group);
    });

    // Add group options
    Array.from(groups).sort().forEach(g => {
      options.push({ value: `group:${g}`, label: `${g} (Group)`, type: 'group' });
    });

    // Add subcategory options
    const sortedSubcats = [...expenseCategories].sort((a, b) => {
      const groupCompare = a.group.localeCompare(b.group);
      if (groupCompare !== 0) return groupCompare;
      return a.name.localeCompare(b.name);
    });

    sortedSubcats.forEach(c => {
      options.push({ value: `subcat:${c.id}`, label: `${c.group}: ${c.name}`, type: 'subcat' });
    });

    return options;
  }, [expenseCategories]);

  const pastYearsList = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const years = new Set<number>();
    (transactions || []).forEach(t => {
      if (t.date) {
        const yr = new Date(t.date).getFullYear();
        if (!isNaN(yr) && yr < currentYear) {
          years.add(yr);
        }
      }
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [transactions]);

  const spendingTrendsData = useMemo(() => {
    let spendingTxs = transactions || [];
    if (trendsSelectedAccountId !== 'all') {
      spendingTxs = spendingTxs.filter(t => t.accountId === trendsSelectedAccountId);
    }
    
    const isMatched = (tCategoryId: string | null | undefined) => {
      if (trendsCategoryFilter === 'all') return true;
      const cat = tCategoryId ? catMap.get(tCategoryId) : null;
      if (trendsCategoryFilter.startsWith('group:')) {
        const groupName = trendsCategoryFilter.substring(6);
        return cat?.group === groupName;
      }
      if (trendsCategoryFilter.startsWith('subcat:')) {
        const catId = trendsCategoryFilter.substring(7);
        return tCategoryId === catId;
      }
      return true;
    };

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    let startDate: Date | null = null;
    let endDate: Date | null = null;
    let groupByFormat: 'day' | 'month' = 'month';

    if (trendsTimeFilter === 'thisMonth') {
      startDate = new Date(currentYear, currentMonth, 1);
      groupByFormat = 'day';
    } else if (trendsTimeFilter === 'lastMonth') {
      startDate = new Date(currentYear, currentMonth - 1, 1);
      endDate = new Date(currentYear, currentMonth, 0);
      groupByFormat = 'day';
    } else if (trendsTimeFilter === 'thisYear' || trendsTimeFilter === 'ytd') {
      startDate = new Date(currentYear, 0, 1);
      groupByFormat = 'month';
    } else if (trendsTimeFilter === 'lastYear') {
      startDate = new Date(currentYear - 1, 0, 1);
      endDate = new Date(currentYear - 1, 11, 31);
      groupByFormat = 'month';
    } else if (trendsTimeFilter === 'pastYearsAll') {
      let minYear = currentYear - 1;
      if (pastYearsList.length > 0) {
        minYear = pastYearsList[pastYearsList.length - 1];
      }
      startDate = new Date(minYear, 0, 1);
      endDate = new Date(currentYear - 1, 11, 31);
      groupByFormat = 'month';
    } else if (trendsTimeFilter.startsWith('year:')) {
      const targetYear = parseInt(trendsTimeFilter.substring(5), 10);
      startDate = new Date(targetYear, 0, 1);
      endDate = new Date(targetYear, 11, 31);
      groupByFormat = 'month';
    } else if (trendsTimeFilter === 'custom') {
      startDate = trendsCustomStartDate ? new Date(trendsCustomStartDate) : new Date(currentYear, 0, 1);
      endDate = trendsCustomEndDate ? new Date(trendsCustomEndDate) : new Date();
      const diffDays = Math.ceil(Math.abs(endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
      groupByFormat = diffDays <= 60 ? 'day' : 'month';
    }

    const trendMap = new Map<string, { spending: number; income: number }>();

    if (groupByFormat === 'day') {
      const start = startDate ? new Date(startDate) : new Date(currentYear, currentMonth, 1);
      const end = endDate ? new Date(endDate) : new Date(currentYear, currentMonth + 1, 0);
      
      const curr = new Date(start.getFullYear(), start.getMonth(), start.getDate());
      let iterations = 0;
      while (curr <= end && iterations < 366) {
        const yyyy = curr.getFullYear();
        const mm = String(curr.getMonth() + 1).padStart(2, '0');
        const dd = String(curr.getDate()).padStart(2, '0');
        const dayStr = `${yyyy}-${mm}-${dd}`;
        trendMap.set(dayStr, { spending: 0, income: 0 });
        curr.setDate(curr.getDate() + 1);
        iterations++;
      }
    } else {
      const start = startDate ? new Date(startDate) : new Date(currentYear, 0, 1);
      const end = endDate ? new Date(endDate) : new Date();
      
      const curr = new Date(start.getFullYear(), start.getMonth(), 1);
      const endLimit = new Date(end.getFullYear(), end.getMonth(), 1);
      let iterations = 0;
      while (curr <= endLimit && iterations < 240) {
        const yyyy = curr.getFullYear();
        const mm = String(curr.getMonth() + 1).padStart(2, '0');
        const monthStr = `${yyyy}-${mm}`;
        trendMap.set(monthStr, { spending: 0, income: 0 });
        curr.setMonth(curr.getMonth() + 1);
        iterations++;
      }
    }

    // 1. Process ledger transactions for SPENDING (uses account-filtered transactions)
    for (const t of spendingTxs) {
      if (t.transferAccountId) continue;
      const dateStr = t.date.split('T')[0];
      const key = groupByFormat === 'day' ? dateStr : dateStr.substring(0, 7);
      if (trendMap.has(key) || groupByFormat === 'month') {
        if (groupByFormat === 'month') {
          if (startDate && dateStr < startDate.toISOString().split('T')[0]) continue;
          if (endDate && dateStr > endDate.toISOString().split('T')[0]) continue;
          if (!trendMap.has(key)) {
            trendMap.set(key, { spending: 0, income: 0 });
          }
        }

        let txExpenseAmount = 0;
        if (t.isSplit && splits) {
          const txSplits = splitsByTxId.get(t.id) || [];
          for (const s of txSplits) {
            const cat = catMap.get(s.categoryId);
            if (cat?.type === 'Transfer') continue;
            if (cat?.excludeFromExpenses) continue;
            if (s.amount < 0 && isMatched(s.categoryId)) {
              txExpenseAmount += Math.abs(s.amount);
            }
          }
        } else {
          const cat = t.categoryId ? catMap.get(t.categoryId) : undefined;
          if (cat?.type === 'Transfer') continue;
          if (cat?.excludeFromExpenses) continue;
          if (t.amount < 0 && isMatched(t.categoryId)) {
            txExpenseAmount += Math.abs(t.amount);
          }
        }

        if (txExpenseAmount > 0) {
          const current = trendMap.get(key) || { spending: 0, income: 0 };
          trendMap.set(key, {
            spending: current.spending + txExpenseAmount,
            income: current.income
          });
        }
      }
    }

    // 2. Process ledger transactions for INCOME (uses ALL transactions, independent of trendsSelectedAccountId filter)
    const allLedgerTxs = transactions || [];
    for (const t of allLedgerTxs) {
      if (t.transferAccountId) continue;
      const dateStr = t.date.split('T')[0];
      const key = groupByFormat === 'day' ? dateStr : dateStr.substring(0, 7);
      if (trendMap.has(key) || groupByFormat === 'month') {
        if (groupByFormat === 'month') {
          if (startDate && dateStr < startDate.toISOString().split('T')[0]) continue;
          if (endDate && dateStr > endDate.toISOString().split('T')[0]) continue;
          if (!trendMap.has(key)) {
            trendMap.set(key, { spending: 0, income: 0 });
          }
        }

        let txIncomeAmount = 0;
        if (t.isSplit && splits) {
          const txSplits = splitsByTxId.get(t.id) || [];
          for (const s of txSplits) {
            const cat = catMap.get(s.categoryId);
            if (cat?.type === 'Transfer') continue;
            if (cat?.excludeFromExpenses) continue;
            if (s.amount > 0 && incomeAccountIds.includes(t.accountId)) {
              txIncomeAmount += s.amount;
            }
          }
        } else {
          const cat = t.categoryId ? catMap.get(t.categoryId) : undefined;
          if (cat?.type === 'Transfer') continue;
          if (cat?.excludeFromExpenses) continue;
          if (t.amount > 0 && incomeAccountIds.includes(t.accountId)) {
            txIncomeAmount += t.amount;
          }
        }

        if (txIncomeAmount > 0) {
          const current = trendMap.get(key) || { spending: 0, income: 0 };
          trendMap.set(key, {
            spending: current.spending,
            income: current.income + txIncomeAmount
          });
        }
      }
    }

    // 3. Process investment transactions for INCOME (uses ALL investment transactions, independent of trendsSelectedAccountId filter)
    const validInvTypes = ['Dividend', 'Interest', 'Distribution', 'Other Income', 'Foreign Income', 'Capital Gain Distribution'];
    const allInvTxs = investmentTxs || [];
    for (const t of allInvTxs) {
      const dateStr = t.date.split('T')[0];
      const key = groupByFormat === 'day' ? dateStr : dateStr.substring(0, 7);
      if (trendMap.has(key) || groupByFormat === 'month') {
        if (groupByFormat === 'month') {
          if (startDate && dateStr < startDate.toISOString().split('T')[0]) continue;
          if (endDate && dateStr > endDate.toISOString().split('T')[0]) continue;
          if (!trendMap.has(key)) {
            trendMap.set(key, { spending: 0, income: 0 });
          }
        }

        if (incomeAccountIds.includes(t.accountId) && validInvTypes.includes(t.type)) {
          const current = trendMap.get(key) || { spending: 0, income: 0 };
          trendMap.set(key, {
            spending: current.spending,
            income: current.income + t.amount
          });
        }
      }
    }

    return Array.from(trendMap.entries())
      .map(([date, data]) => {
        let label = date;
        if (groupByFormat === 'day') {
          try {
            const d = new Date(date + 'T12:00:00');
            const day = String(d.getDate()).padStart(2, '0');
            const month = d.toLocaleString('default', { month: 'short' });
            label = `${day}\n${month}`;
          } catch {
            label = date.substring(8);
          }
        } else {
          try {
            const d = new Date(date + '-02');
            const month = d.toLocaleString('default', { month: 'short' });
            const year = d.getFullYear();
            label = `${month}\n${year}`;
          } catch {
            label = date.substring(5);
          }
        }
        return {
          date: label,
          amount: data.spending,
          income: data.income,
          rawDate: date
        };
      })
      .sort((a, b) => a.rawDate.localeCompare(b.rawDate));
  }, [transactions, splits, categories, investmentTxs, incomeAccountIds, trendsTimeFilter, trendsCustomStartDate, trendsCustomEndDate, trendsCategoryFilter, catMap, pastYearsList, trendsSelectedAccountId]);

  const activeExpenses = useMemo(() => {
    if (activeExpenseGroup === null) {
      return expenseGroups;
    }
    return expenseSubcatsMap.get(activeExpenseGroup) || [];
  }, [activeExpenseGroup, expenseGroups, expenseSubcatsMap]);

  const activeExcludedExpenses = useMemo(() => {
    if (activeExcludedGroup === null) {
      return excludedGroups;
    }
    return excludedSubcatsMap.get(activeExcludedGroup) || [];
  }, [activeExcludedGroup, excludedGroups, excludedSubcatsMap]);

  const chartIncomeData = useMemo(() => {
    const validInvTypes = ['Dividend', 'Interest', 'Distribution', 'Other Income', 'Foreign Income', 'Capital Gain Distribution'];
    
    if (activeIncomeGroup === null) {
      const data: any[] = [];
      for (const [accName, subMap] of incSubcatMap.entries()) {
        const item: any = { name: accName, value: incomeGroups.find(g => g.name === accName)?.value || 0 };
        for (const type of validInvTypes) {
          item[type] = subMap.get(type) || 0;
        }
        data.push(item);
      }
      return data.sort((a, b) => b.value - a.value);
    } else {
      const subcats = incSubcatMap.get(activeIncomeGroup);
      if (!subcats) return [];
      return Array.from(subcats.entries())
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value);
    }
  }, [activeIncomeGroup, incomeGroups, incSubcatMap]);

  const totalExpense = useMemo(() => {
    return expenseGroups.reduce((s, e) => s + e.value, 0);
  }, [expenseGroups]);

  const totalExcludedExpense = useMemo(() => {
    return excludedGroups.reduce((s, e) => s + e.value, 0);
  }, [excludedGroups]);

  const totalIncome = useMemo(() => {
    return incomeGroups.reduce((s, i) => s + i.value, 0);
  }, [incomeGroups]);

  const netSavings = totalIncome - totalExpense;
  const { isMasked } = usePrivacy();

  return (
    <div className="p-6 space-y-6 ">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Spending Reports</h1>
          <p className="text-muted-foreground text-sm">Analyze your cash flow and categories</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="bg-emerald-50 border-emerald-100 dark:bg-emerald-950/20 dark:border-emerald-900/50">
          <CardContent className="p-5">
            <p className="text-xs text-emerald-600 dark:text-emerald-400 uppercase font-semibold">Total Income</p>
            <p className={cn("text-3xl font-bold mt-1 num text-emerald-700 dark:text-emerald-300 transition-all duration-300", isMasked && "filter blur-md select-none pointer-events-none")}>{formatCurrency(totalIncome)}</p>
          </CardContent>
        </Card>
        <Card className="bg-rose-50 border-rose-100 dark:bg-rose-950/20 dark:border-rose-900/50">
          <CardContent className="p-5">
            <p className="text-xs text-rose-600 dark:text-rose-400 uppercase font-semibold">Total Expenses</p>
            <p className={cn("text-3xl font-bold mt-1 num text-rose-700 dark:text-rose-300 transition-all duration-300", isMasked && "filter blur-md select-none pointer-events-none")}>{formatCurrency(totalExpense)}</p>
          </CardContent>
        </Card>
        <Card className={cn(netSavings >= 0 ? 'bg-blue-50 border-blue-100 dark:bg-blue-950/20 dark:border-blue-900/50' : 'bg-orange-50 border-orange-100 dark:bg-orange-950/20 dark:border-orange-900/50')}>
          <CardContent className="p-5">
            <p className={cn("text-xs uppercase font-semibold", netSavings >= 0 ? "text-blue-600 dark:text-blue-400" : "text-orange-600 dark:text-orange-400")}>Net Savings</p>
            <p className={cn("text-3xl font-bold mt-1 num transition-all duration-300", netSavings >= 0 ? "text-blue-700 dark:text-blue-300" : "text-orange-700 dark:text-orange-300", isMasked && "filter blur-md select-none pointer-events-none")}>{formatCurrency(netSavings)}</p>
          </CardContent>
        </Card>
        <Card className="bg-muted/50 border-border">
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground uppercase font-semibold flex items-center gap-1">
              <ArrowRightLeft className="h-3 w-3" /> Excluded Transfers
            </p>
            <p className={cn("text-3xl font-bold mt-1 num text-muted-foreground transition-all duration-300", isMasked && "filter blur-md select-none pointer-events-none")}>{formatCurrency(transfers)}</p>
            <p className="text-xs text-muted-foreground mt-1">Not counted in expenses</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-2 border-b">
            <CardTitle className="text-lg flex items-center gap-2 flex-wrap">
              <BarChart3 className="h-5 w-5 text-rose-500" />
              Expenses Overview
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Popover open={categoryOpen} onOpenChange={setCategoryOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    role="combobox"
                    aria-expanded={categoryOpen}
                    className="w-40 h-9 justify-between text-left font-normal text-xs"
                  >
                    <span className="truncate">
                      {categoryFilter === 'all'
                        ? 'All Categories'
                        : categoryFilter.startsWith('group:')
                          ? `${categoryFilter.substring(6)} (Group)`
                          : (() => {
                              const catId = categoryFilter.substring(7);
                              const c = categories.find(cat => cat.id === catId);
                              return c ? `${c.group}: ${c.name}` : 'All Categories';
                            })()}
                    </span>
                    <ChevronsUpDown className="ml-1 h-3 w-3 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[220px] p-0" align="end">
                  <Command>
                    <CommandInput placeholder="Search categories..." />
                    <CommandList>
                      <CommandEmpty>No category found.</CommandEmpty>
                      <CommandGroup className="max-h-[300px] overflow-y-auto">
                        {searchableCategoryOptions.map(opt => (
                          <CommandItem
                            key={opt.value}
                            value={opt.label}
                            onSelect={() => {
                              setCategoryFilter(opt.value);
                              setCategoryOpen(false);
                              setActiveExpenseGroup(null);
                              setActiveExcludedGroup(null);
                            }}
                          >
                            <Check
                              className={cn(
                                "mr-2 h-4 w-4",
                                categoryFilter === opt.value ? "opacity-100" : "opacity-0"
                              )}
                            />
                            <span className="truncate">{opt.label}</span>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>

              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" title="Manage Categories">
                    <Tags className="h-4 w-4" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-[90vw] sm:max-w-3xl overflow-y-auto p-0">
                  <Categories />
                </SheetContent>
              </Sheet>

              {bankingAccounts.length + 1 > 5 ? (
                <SearchableSelect
                  options={[{ value: 'all', label: 'All Accounts' }, ...bankingAccounts.map(a => ({ value: a.id, label: a.name }))]}
                  value={selectedAccountId}
                  onValueChange={setSelectedAccountId}
                  placeholder="All Accounts"
                  className="w-40 h-9 text-xs"
                />
              ) : (
                <Select value={selectedAccountId} onValueChange={setSelectedAccountId}>
                  <SelectTrigger className="w-40 h-9 text-xs">
                    <SelectValue placeholder="All Accounts" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Accounts</SelectItem>
                    {bankingAccounts.map(acc => (
                      <SelectItem key={acc.id} value={acc.id}>{acc.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <Select value={timeFilter} onValueChange={(v: any) => setTimeFilter(v)}>
                <SelectTrigger className="w-32 h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="thisMonth">This Month</SelectItem>
                  <SelectItem value="lastMonth">Last Month</SelectItem>
                  <SelectItem value="thisYear">This Year</SelectItem>
                  <SelectItem value="lastYear">Last Year</SelectItem>
                  <SelectItem value="ytd">YTD</SelectItem>
                  <SelectItem value="all">All Time</SelectItem>
                  <SelectItem value="custom">Custom Date</SelectItem>
                </SelectContent>
              </Select>

              {timeFilter === 'custom' && (
                <div className="flex items-center gap-1.5 animate-in fade-in slide-in-from-right-1 duration-200">
                  <Input 
                    type="date" 
                    value={customStartDate} 
                    onChange={e => setCustomStartDate(e.target.value)} 
                    className="w-28 h-9 text-xs px-2 py-1 bg-background" 
                  />
                  <span className="text-[10px] text-muted-foreground uppercase font-bold px-0.5">to</span>
                  <Input 
                    type="date" 
                    value={customEndDate} 
                    onChange={e => setCustomEndDate(e.target.value)} 
                    className="w-28 h-9 text-xs px-2 py-1 bg-background" 
                  />
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 divide-y md:divide-y-0 md:divide-x divide-border">
              {/* 1. Active Expenses Donut */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-foreground">
                    Active Expenses: {activeExpenseGroup || 'All Groups'}
                  </h3>
                  {activeExpenseGroup !== null && (
                    <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px]" onClick={() => setActiveExpenseGroup(null)}>
                      ← Back
                    </Button>
                  )}
                </div>

                {activeExpenses.length > 0 ? (
                  <div>
                    <div className="h-[240px] relative">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie 
                            data={activeExpenses} 
                            cx="50%" cy="50%" 
                            innerRadius={55} outerRadius={75} 
                            dataKey="value" stroke="none"
                            label={({ percent }) => percent > 0.04 ? `${(percent * 100).toFixed(0)}%` : ''}
                            onClick={(state) => {
                              if (activeExpenseGroup === null && state && state.name) {
                                setActiveExpenseGroup(state.name);
                              }
                            }}
                            className={cn(activeExpenseGroup === null && "cursor-pointer outline-hidden")}
                          >
                            {activeExpenses.map((_, i) => (
                              <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <RechartsTooltip 
                            formatter={(value: number, name: string) => {
                              const total = activeExpenses.reduce((s, e) => s + e.value, 0);
                              const pct = total > 0 ? (value / total) * 100 : 0;
                              return [`${formatCurrency(value)} (${pct.toFixed(1)}%)`, name];
                            }} 
                            contentStyle={{ borderRadius: 8 }} 
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      
                      {/* Center Donut text overlay */}
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider leading-none">Active Total</span>
                        <span className={cn("text-base font-extrabold text-foreground num leading-none mt-1 transition-all duration-300", isMasked && "filter blur-sm select-none")}>
                          {formatDonutTotal(activeExpenses.reduce((s, e) => s + e.value, 0))}
                        </span>
                      </div>
                    </div>
                    
                    {/* Custom compact scrollable legend */}
                    <div className="flex flex-wrap gap-x-2 gap-y-1 justify-center mt-2 px-1 max-h-[80px] overflow-y-auto hover-scrollbar text-xs pt-2 border-t">
                      {activeExpenses.map((e, idx) => {
                        const color = CHART_COLORS[idx % CHART_COLORS.length];
                        return (
                          <div
                            key={e.name}
                            className={cn(
                              "flex items-center gap-1 text-[11px] font-medium text-muted-foreground whitespace-nowrap cursor-pointer hover:text-foreground transition-colors",
                              activeExpenseGroup === null && "hover:underline"
                            )}
                            onClick={() => {
                              if (activeExpenseGroup === null) {
                                setActiveExpenseGroup(e.name);
                              }
                            }}
                          >
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                            <span>{e.name}</span>
                            <span className="text-muted-foreground/50 font-mono">({formatCurrency(e.value)})</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="h-[240px] flex items-center justify-center text-muted-foreground text-xs">
                    No active expenses for this period
                  </div>
                )}
              </div>

              {/* 2. Excluded Expenses Donut */}
              <div className="space-y-4 pt-6 md:pt-0 md:pl-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-foreground">
                    Excluded Expenses: {activeExcludedGroup || 'All Groups'}
                  </h3>
                  {activeExcludedGroup !== null && (
                    <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px]" onClick={() => setActiveExcludedGroup(null)}>
                      ← Back
                    </Button>
                  )}
                </div>

                {activeExcludedExpenses.length > 0 ? (
                  <div>
                    <div className="h-[240px] relative">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie 
                            data={activeExcludedExpenses} 
                            cx="50%" cy="50%" 
                            innerRadius={55} outerRadius={75} 
                            dataKey="value" stroke="none"
                            label={({ percent }) => percent > 0.04 ? `${(percent * 100).toFixed(0)}%` : ''}
                            onClick={(state) => {
                              if (activeExcludedGroup === null && state && state.name) {
                                setActiveExcludedGroup(state.name);
                              }
                            }}
                            className={cn(activeExcludedGroup === null && "cursor-pointer outline-hidden")}
                          >
                            {activeExcludedExpenses.map((_, i) => (
                              <Cell key={i} fill={CHART_COLORS[(i + 3) % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <RechartsTooltip 
                            formatter={(value: number, name: string) => {
                              const total = activeExcludedExpenses.reduce((s, e) => s + e.value, 0);
                              const pct = total > 0 ? (value / total) * 100 : 0;
                              return [`${formatCurrency(value)} (${pct.toFixed(1)}%)`, name];
                            }} 
                            contentStyle={{ borderRadius: 8 }} 
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      
                      {/* Center Donut text overlay */}
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider leading-none">Excluded Total</span>
                        <span className="text-base font-extrabold text-foreground num leading-none mt-1">
                          {formatDonutTotal(activeExcludedExpenses.reduce((s, e) => s + e.value, 0))}
                        </span>
                      </div>
                    </div>
                    
                    {/* Custom compact scrollable legend */}
                    <div className="flex flex-wrap gap-x-2 gap-y-1 justify-center mt-2 px-1 max-h-[80px] overflow-y-auto hover-scrollbar text-xs pt-2 border-t">
                      {activeExcludedExpenses.map((e, idx) => {
                        const color = CHART_COLORS[(idx + 3) % CHART_COLORS.length];
                        return (
                          <div
                            key={e.name}
                            className={cn(
                              "flex items-center gap-1 text-[11px] font-medium text-muted-foreground whitespace-nowrap cursor-pointer hover:text-foreground transition-colors",
                              activeExcludedGroup === null && "hover:underline"
                            )}
                            onClick={() => {
                              if (activeExcludedGroup === null) {
                                setActiveExcludedGroup(e.name);
                              }
                            }}
                          >
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                            <span>{e.name}</span>
                            <span className="text-muted-foreground/50 font-mono">({formatCurrency(e.value)})</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="h-[240px] flex items-center justify-center text-muted-foreground text-xs">
                    No excluded expenses for this period
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-lg flex items-center gap-2">
              <Target className="h-5 w-5 text-emerald-500" />
              {activeIncomeGroup ? `Income: ${activeIncomeGroup}` : 'Income Sources'}
            </CardTitle>
            {activeIncomeGroup !== null && (
              <Button variant="outline" size="sm" className="h-8 px-2 text-xs" onClick={() => setActiveIncomeGroup(null)}>
                ← Back
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {chartIncomeData.length > 0 ? (
              <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartIncomeData} layout="vertical" margin={{ top: 5, right: 30, left: 20, bottom: 25 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} opacity={0.3} />
                    <XAxis type="number" hide />
                    <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} width={100} fontSize={12} />
                    <RechartsTooltip formatter={(v: number) => formatCurrency(v)} cursor={{ fill: 'transparent' }} />
                    {activeIncomeGroup === null ? (
                      <>
                        <Legend verticalAlign="bottom" height={36} iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, paddingTop: 10 }} />
                        {['Dividend', 'Interest', 'Distribution', 'Other Income', 'Foreign Income', 'Capital Gain Distribution'].map((type, idx) => (
                          <Bar
                            key={type}
                            dataKey={type}
                            stackId="a"
                            fill={CHART_COLORS[idx % CHART_COLORS.length]}
                            onClick={(state) => {
                              if (state && state.name) {
                                setActiveIncomeGroup(state.name);
                              }
                            }}
                            className="cursor-pointer"
                          />
                        ))}
                      </>
                    ) : (
                      <Bar 
                        dataKey="value" 
                        fill="#10b981" 
                        radius={[0, 4, 4, 0]}
                      >
                        {chartIncomeData.map((_, index) => (
                          <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                        ))}
                      </Bar>
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-[300px] flex items-center justify-center text-muted-foreground">
                No income data for this period
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Detailed Breakdown</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div>
              <h3 className="font-semibold text-rose-600 mb-3 border-b pb-2">Expenses</h3>
              <div className="space-y-3">
                {expenseGroups.length === 0 ? (
                  <p className="text-xs text-muted-foreground/55 py-2 italic">No expense records</p>
                ) : (
                  expenseGroups.map((g, i) => {
                    const isExpanded = expandedExpenseGroups.has(g.name);
                    const subcats = expenseSubcatsMap.get(g.name);
                    const subcatList = subcats || [];

                    return (
                      <div key={i} className="border-b border-border/30 last:border-0 pb-2 mb-2 last:pb-0 last:mb-0">
                        <button
                          className="flex items-center justify-between w-full text-sm font-semibold py-1 hover:text-primary transition-colors text-left"
                          onClick={() => {
                            setExpandedExpenseGroups(prev => {
                              const next = new Set(prev);
                              if (next.has(g.name)) next.delete(g.name);
                              else next.add(g.name);
                              return next;
                            });
                          }}
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-muted-foreground text-xs">{isExpanded ? '▼' : '▶'}</span>
                            <span>{g.name}</span>
                          </div>
                          <span>{formatCurrency(g.value)}</span>
                        </button>
                        {isExpanded && (
                          <div className="pl-6 mt-1.5 space-y-1.5 animate-in fade-in slide-in-from-top-1 duration-200">
                            {subcatList.map((sub, idx) => (
                              <div key={idx} className="flex justify-between items-center text-xs text-muted-foreground">
                                <span>{sub.name}</span>
                                <span className="font-mono">{formatCurrency(sub.value)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
            <div>
              <h3 className="font-semibold text-emerald-600 mb-3 border-b pb-2">Income</h3>
              <div className="space-y-3">
                {incomeGroups.length === 0 ? (
                  <p className="text-xs text-muted-foreground/50 py-2 italic">No income records</p>
                ) : (
                  incomeGroups.map((g, i) => {
                    const isExpanded = expandedIncomeGroups.has(g.name);
                    const subcats = incSubcatMap.get(g.name);
                    const subcatList = subcats ? Array.from(subcats.entries()).map(([name, value]) => ({ name, value })).sort((a,b) => b.value - a.value) : [];

                    return (
                      <div key={i} className="border-b border-border/30 last:border-0 pb-2 mb-2 last:pb-0 last:mb-0">
                        <button
                          className="flex items-center justify-between w-full text-sm font-semibold py-1 hover:text-primary transition-colors text-left"
                          onClick={() => {
                            setExpandedIncomeGroups(prev => {
                              const next = new Set(prev);
                              if (next.has(g.name)) next.delete(g.name);
                              else next.add(g.name);
                              return next;
                            });
                          }}
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-muted-foreground text-xs">{isExpanded ? '▼' : '▶'}</span>
                            <span>{g.name}</span>
                          </div>
                          <span>{formatCurrency(g.value)}</span>
                        </button>
                        {isExpanded && (
                          <div className="pl-6 mt-1.5 space-y-1.5 animate-in fade-in slide-in-from-top-1 duration-200">
                            {subcatList.map((sub, idx) => (
                              <div key={idx} className="flex justify-between items-center text-xs text-muted-foreground">
                                <span>{sub.name}</span>
                                <span className="font-mono">{formatCurrency(sub.value)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Spending Trends Card */}
      <Card className="mt-6">
        <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-2 border-b">
          <CardTitle className="text-base font-semibold flex items-center gap-2 flex-wrap">
            <LineChart className="h-5 w-5 text-blue-500" />
            Spending Trends
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Popover open={trendsCategoryOpen} onOpenChange={setTrendsCategoryOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={trendsCategoryOpen}
                  className="w-40 h-9 justify-between text-left font-normal text-xs"
                >
                  <span className="truncate">
                    {trendsCategoryFilter === 'all'
                      ? 'All Categories'
                      : trendsCategoryFilter.startsWith('group:')
                        ? `${trendsCategoryFilter.substring(6)} (Group)`
                        : (() => {
                            const catId = trendsCategoryFilter.substring(7);
                            const c = categories.find(cat => cat.id === catId);
                            return c ? `${c.group}: ${c.name}` : 'All Categories';
                          })()}
                  </span>
                  <ChevronsUpDown className="ml-1 h-3 w-3 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[220px] p-0" align="end">
                <Command>
                  <CommandInput placeholder="Search categories..." />
                  <CommandList>
                    <CommandEmpty>No category found.</CommandEmpty>
                    <CommandGroup className="max-h-[300px] overflow-y-auto">
                      {searchableCategoryOptions.map(opt => (
                        <CommandItem
                          key={opt.value}
                          value={opt.label}
                          onSelect={() => {
                            setTrendsCategoryFilter(opt.value);
                            setTrendsCategoryOpen(false);
                          }}
                        >
                          <Check
                            className={cn(
                              "mr-2 h-4 w-4",
                              trendsCategoryFilter === opt.value ? "opacity-100" : "opacity-0"
                            )}
                          />
                          <span className="truncate">{opt.label}</span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>

            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" title="Manage Categories">
                  <Tags className="h-4 w-4" />
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-[90vw] sm:max-w-3xl overflow-y-auto p-0">
                <Categories />
              </SheetContent>
            </Sheet>

            {bankingAccounts.length + 1 > 5 ? (
              <SearchableSelect
                options={[{ value: 'all', label: 'All Accounts' }, ...bankingAccounts.map(a => ({ value: a.id, label: a.name }))]}
                value={trendsSelectedAccountId}
                onValueChange={setTrendsSelectedAccountId}
                placeholder="All Accounts"
                className="w-40 h-9 text-xs"
              />
            ) : (
              <Select value={trendsSelectedAccountId} onValueChange={setTrendsSelectedAccountId}>
                <SelectTrigger className="w-40 h-9 text-xs">
                  <SelectValue placeholder="All Accounts" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Accounts</SelectItem>
                  {bankingAccounts.map(acc => (
                    <SelectItem key={acc.id} value={acc.id}>{acc.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <Select value={trendsTimeFilter} onValueChange={(v: any) => setTrendsTimeFilter(v)}>
              <SelectTrigger className="w-32 h-9 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="thisMonth">This Month</SelectItem>
                <SelectItem value="lastMonth">Last Month</SelectItem>
                <SelectItem value="thisYear">This Year</SelectItem>
                <SelectItem value="lastYear">Last Year</SelectItem>
                <SelectItem value="ytd">YTD</SelectItem>
                <SelectItem value="pastYearsAll">All Past Years</SelectItem>
                {pastYearsList.map(yr => (
                  <SelectItem key={yr} value={`year:${yr}`}>{yr}</SelectItem>
                ))}
                <SelectItem value="custom">Custom Date</SelectItem>
              </SelectContent>
            </Select>

            {trendsTimeFilter === 'custom' && (
              <div className="flex items-center gap-1.5 animate-in fade-in slide-in-from-right-1 duration-200">
                <Input 
                  type="date" 
                  value={trendsCustomStartDate} 
                  onChange={e => setTrendsCustomStartDate(e.target.value)} 
                  className="w-28 h-9 text-xs px-2 py-1 bg-background" 
                />
                <span className="text-[10px] text-muted-foreground uppercase font-bold px-0.5">to</span>
                <Input 
                  type="date" 
                  value={trendsCustomEndDate} 
                  onChange={e => setTrendsCustomEndDate(e.target.value)} 
                  className="w-28 h-9 text-xs px-2 py-1 bg-background" 
                />
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {spendingTrendsData.length > 0 ? (
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={spendingTrendsData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                  <defs>
                    <linearGradient id="colorSpending" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#ef4444" stopOpacity={0.15}/>
                      <stop offset="95%" stopColor="#ef4444" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="colorIncome" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.15}/>
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                  <XAxis 
                    dataKey="date" 
                    tickLine={false} 
                    axisLine={false} 
                    fontSize={11} 
                    tick={<CustomizedAxisTick />}
                    height={45}
                  />
                  <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v) => `$${v}`} />
                  <RechartsTooltip content={<CustomTooltip />} />
                  <Legend verticalAlign="top" height={36} iconType="circle" />
                  <Area type="monotone" dataKey="amount" name="Spending" stroke="#ef4444" strokeWidth={2} fillOpacity={1} fill="url(#colorSpending)" />
                  <Area type="monotone" dataKey="income" name="Income" stroke="#10b981" strokeWidth={2} fillOpacity={1} fill="url(#colorIncome)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-[250px] flex items-center justify-center text-muted-foreground text-sm">
              No spending data for the selected period
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
