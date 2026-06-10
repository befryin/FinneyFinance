import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports } from '../hooks/useFinanceData';
import { useState, useMemo } from 'react';
import { db, type LedgerTransaction, type LedgerSplit } from '@/lib/db';
import { formatCurrency } from '@/lib/csvUtils';
import { PieChart, Pie, Cell, Tooltip as RechartsTooltip, ResponsiveContainer, Legend, BarChart, Bar, XAxis, YAxis, CartesianGrid, AreaChart, Area } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { BarChart3, TrendingDown, ArrowRightLeft, Target, LineChart } from 'lucide-react';
import { cn } from '@/lib/utils';

const CHART_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4', '#ec4899', '#84cc16'];

export default function ExpenseReports() {
  const [timeFilter, setTimeFilter] = useState<'thisMonth' | 'lastMonth' | 'thisYear' | 'lastYear' | 'ytd' | 'all'>('thisMonth');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [activeIncomeGroup, setActiveIncomeGroup] = useState<string | null>(null);
  const [expandedIncomeGroups, setExpandedIncomeGroups] = useState<Set<string>>(new Set());

  const allAccounts = useAccounts().data || [];
  const categories = useCategories().data || [];
  const transactions = useLedgerTransactions().data || [];
  const splits = useLedgerSplits().data || [];
  const investmentTxs = useTransactions('all').data || [];

  const catMap = new Map((categories || []).map(c => [c.id, c]));

  const incomeAccountIds = useMemo(() => {
    try {
      const stored = localStorage.getItem('finney_income_accounts');
      if (stored) return JSON.parse(stored) as string[];
    } catch {}
    return allAccounts.filter(a => a.type === 'Non-Registered').map(a => a.id);
  }, [allAccounts]);

  const { expenses, incomeGroups, incSubcatMap, transfers } = useMemo(() => {
    let txs = transactions || [];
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
    }

    const expMap = new Map<string, number>();
    const incGroupMap = new Map<string, number>();
    const incSubcatMap = new Map<string, Map<string, number>>();
    let totalTransfers = 0;

    // 1. Process ledger transactions
    for (const t of txs) {
      if (t.transferAccountId) {
        totalTransfers += Math.abs(t.amount);
        continue;
      }

      if (t.isSplit && splits) {
        const txSplits = splits.filter(s => s.transactionId === t.id);
        for (const s of txSplits) {
          const cat = catMap.get(s.categoryId);
          if (cat?.type === 'Transfer') {
            totalTransfers += Math.abs(s.amount);
          } else if (s.amount < 0) {
            if (categoryFilter === 'all' || s.categoryId === categoryFilter) {
              const key = cat?.name || 'Uncategorized';
              expMap.set(key, (expMap.get(key) || 0) + Math.abs(s.amount));
            }
          } else {
            if (incomeAccountIds.includes(t.accountId)) {
              const group = cat?.group || 'Uncategorized';
              const name = cat?.name || 'Uncategorized';
              incGroupMap.set(group, (incGroupMap.get(group) || 0) + s.amount);
              if (!incSubcatMap.has(group)) incSubcatMap.set(group, new Map());
              const sub = incSubcatMap.get(group)!;
              sub.set(name, (sub.get(name) || 0) + s.amount);
            }
          }
        }
      } else {
        const cat = t.categoryId ? catMap.get(t.categoryId) : undefined;
        if (cat?.type === 'Transfer') {
          totalTransfers += Math.abs(t.amount);
        } else if (t.amount < 0) {
          if (categoryFilter === 'all' || t.categoryId === categoryFilter) {
            const key = cat?.name || 'Uncategorized';
            expMap.set(key, (expMap.get(key) || 0) + Math.abs(t.amount));
          }
        } else {
          if (incomeAccountIds.includes(t.accountId)) {
            const group = cat?.group || 'Uncategorized';
            const name = cat?.name || 'Uncategorized';
            incGroupMap.set(group, (incGroupMap.get(group) || 0) + t.amount);
            if (!incSubcatMap.has(group)) incSubcatMap.set(group, new Map());
            const sub = incSubcatMap.get(group)!;
            sub.set(name, (sub.get(name) || 0) + t.amount);
          }
        }
      }
    }

    // 2. Process investment transactions for income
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
    }

    const validInvTypes = ['Dividend', 'Interest', 'Distribution', 'Other Income', 'Foreign Income', 'Capital Gain Distribution'];
    for (const t of invTxs) {
      if (incomeAccountIds.includes(t.accountId) && validInvTypes.includes(t.type)) {
        const group = 'Investment Income';
        const name = t.type;
        incGroupMap.set(group, (incGroupMap.get(group) || 0) + t.amount);
        if (!incSubcatMap.has(group)) incSubcatMap.set(group, new Map());
        const sub = incSubcatMap.get(group)!;
        sub.set(name, (sub.get(name) || 0) + t.amount);
      }
    }

    return {
      expenses: Array.from(expMap.entries()).map(([name, value]) => ({ name, value })).sort((a,b) => b.value - a.value),
      incomeGroups: Array.from(incGroupMap.entries()).map(([name, value]) => ({ name, value })).sort((a,b) => b.value - a.value),
      incSubcatMap,
      transfers: totalTransfers
    };
  }, [transactions, splits, categories, investmentTxs, incomeAccountIds, timeFilter, categoryFilter]);

  const expenseCategories = useMemo(() => {
    return categories.filter(c => c.type === 'Expense');
  }, [categories]);

  const spendingTrendsData = useMemo(() => {
    let txs = transactions || [];
    
    txs = txs.filter(t => {
      if (t.transferAccountId) return false;
      const cat = t.categoryId ? catMap.get(t.categoryId) : null;
      if (cat?.type === 'Transfer') return false;
      if (categoryFilter !== 'all' && t.categoryId !== categoryFilter) return false;
      return t.amount < 0;
    });

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    let startDate: Date | null = null;
    let endDate: Date | null = null;
    let groupByFormat: 'day' | 'month' = 'month';

    if (timeFilter === 'thisMonth') {
      startDate = new Date(currentYear, currentMonth, 1);
      groupByFormat = 'day';
    } else if (timeFilter === 'lastMonth') {
      startDate = new Date(currentYear, currentMonth - 1, 1);
      endDate = new Date(currentYear, currentMonth, 0);
      groupByFormat = 'day';
    } else if (timeFilter === 'thisYear' || timeFilter === 'ytd') {
      startDate = new Date(currentYear, 0, 1);
      groupByFormat = 'month';
    } else if (timeFilter === 'lastYear') {
      startDate = new Date(currentYear - 1, 0, 1);
      endDate = new Date(currentYear - 1, 11, 31);
      groupByFormat = 'month';
    }

    const trendMap = new Map<string, number>();

    if (groupByFormat === 'day') {
      const daysInMonth = endDate ? endDate.getDate() : new Date(currentYear, currentMonth + 1, 0).getDate();
      const monthPrefix = startDate!.toISOString().substring(0, 7);
      for (let d = 1; d <= daysInMonth; d++) {
        const dayStr = `${monthPrefix}-${String(d).padStart(2, '0')}`;
        trendMap.set(dayStr, 0);
      }
    } else {
      const yearStr = startDate ? startDate.getFullYear() : currentYear;
      for (let m = 0; m < 12; m++) {
        const monthStr = `${yearStr}-${String(m + 1).padStart(2, '0')}`;
        trendMap.set(monthStr, 0);
      }
    }

    for (const t of txs) {
      const dateStr = t.date.split('T')[0];
      const key = groupByFormat === 'day' ? dateStr : dateStr.substring(0, 7);
      if (trendMap.has(key) || groupByFormat === 'month') {
        trendMap.set(key, (trendMap.get(key) || 0) + Math.abs(t.amount));
      }
    }

    return Array.from(trendMap.entries())
      .map(([date, amount]) => ({
        date: groupByFormat === 'day' ? date.substring(8) : new Date(date + '-02').toLocaleString('default', { month: 'short' }),
        amount,
        rawDate: date
      }))
      .sort((a, b) => a.rawDate.localeCompare(b.rawDate));
  }, [transactions, categories, timeFilter, categoryFilter, catMap]);

  const chartIncomeData = useMemo(() => {
    if (activeIncomeGroup === null) {
      return incomeGroups;
    }
    const subcats = incSubcatMap.get(activeIncomeGroup);
    if (!subcats) return [];
    return Array.from(subcats.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [activeIncomeGroup, incomeGroups, incSubcatMap]);

  const totalExpense = expenses.reduce((s, e) => s + e.value, 0);
  const totalIncome = incomeGroups.reduce((s, i) => s + i.value, 0);
  const netSavings = totalIncome - totalExpense;

  return (
    <div className="p-6 space-y-6 ">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Spending Reports</h1>
          <p className="text-muted-foreground text-sm">Analyze your cash flow and categories</p>
        </div>
        <div className="flex items-center gap-3">
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="w-40"><SelectValue placeholder="All Categories" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {expenseCategories.map(c => (
                <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={timeFilter} onValueChange={(v: any) => setTimeFilter(v)}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="thisMonth">This Month</SelectItem>
              <SelectItem value="lastMonth">Last Month</SelectItem>
              <SelectItem value="thisYear">This Year</SelectItem>
              <SelectItem value="lastYear">Last Year</SelectItem>
              <SelectItem value="ytd">YTD</SelectItem>
              <SelectItem value="all">All Time</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="bg-emerald-50 border-emerald-100 dark:bg-emerald-950/20 dark:border-emerald-900/50">
          <CardContent className="p-5">
            <p className="text-xs text-emerald-600 dark:text-emerald-400 uppercase font-semibold">Total Income</p>
            <p className="text-3xl font-bold mt-1 text-emerald-700 dark:text-emerald-300">{formatCurrency(totalIncome)}</p>
          </CardContent>
        </Card>
        <Card className="bg-rose-50 border-rose-100 dark:bg-rose-950/20 dark:border-rose-900/50">
          <CardContent className="p-5">
            <p className="text-xs text-rose-600 dark:text-rose-400 uppercase font-semibold">Total Expenses</p>
            <p className="text-3xl font-bold mt-1 text-rose-700 dark:text-rose-300">{formatCurrency(totalExpense)}</p>
          </CardContent>
        </Card>
        <Card className={cn(netSavings >= 0 ? 'bg-blue-50 border-blue-100 dark:bg-blue-950/20 dark:border-blue-900/50' : 'bg-orange-50 border-orange-100 dark:bg-orange-950/20 dark:border-orange-900/50')}>
          <CardContent className="p-5">
            <p className={cn("text-xs uppercase font-semibold", netSavings >= 0 ? "text-blue-600 dark:text-blue-400" : "text-orange-600 dark:text-orange-400")}>Net Savings</p>
            <p className={cn("text-3xl font-bold mt-1", netSavings >= 0 ? "text-blue-700 dark:text-blue-300" : "text-orange-700 dark:text-orange-300")}>{formatCurrency(netSavings)}</p>
          </CardContent>
        </Card>
        <Card className="bg-muted/50 border-border">
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground uppercase font-semibold flex items-center gap-1">
              <ArrowRightLeft className="h-3 w-3" /> Excluded Transfers
            </p>
            <p className="text-3xl font-bold mt-1 text-muted-foreground">{formatCurrency(transfers)}</p>
            <p className="text-xs text-muted-foreground mt-1">Not counted in expenses</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-rose-500" />
              Expenses by Category
            </CardTitle>
          </CardHeader>
          <CardContent>
            {expenses.length > 0 ? (
              <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie 
                      data={expenses} 
                      cx="50%" cy="50%" 
                      innerRadius={70} outerRadius={90} 
                      dataKey="value" stroke="none"
                      label={({ percent }) => percent > 0.03 ? `${(percent * 100).toFixed(0)}%` : ''}
                    >
                      {expenses.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <RechartsTooltip 
                      formatter={(value: number, name: string) => {
                        const pct = totalExpense > 0 ? (value / totalExpense) * 100 : 0;
                        return [`${formatCurrency(value)} (${pct.toFixed(1)}%)`, name];
                      }} 
                      contentStyle={{ borderRadius: 8 }} 
                    />
                    <Legend iconType="circle" iconSize={8} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-[300px] flex items-center justify-center text-muted-foreground">
                No expense data for this period
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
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
                  <BarChart data={chartIncomeData} layout="vertical" margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} opacity={0.3} />
                    <XAxis type="number" hide />
                    <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} width={100} fontSize={12} />
                    <RechartsTooltip formatter={(v: number) => formatCurrency(v)} cursor={{ fill: 'transparent' }} />
                    <Bar 
                      dataKey="value" 
                      fill="#10b981" 
                      radius={[0, 4, 4, 0]}
                      onClick={(state) => {
                        if (activeIncomeGroup === null && state && state.name) {
                          setActiveIncomeGroup(state.name);
                        }
                      }}
                      className={cn(activeIncomeGroup === null && "cursor-pointer")}
                    >
                      {chartIncomeData.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                      ))}
                    </Bar>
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
                {expenses.map((e, i) => (
                  <div key={i} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }} />
                      <span className="text-sm">{e.name}</span>
                    </div>
                    <span className="text-sm font-medium">{formatCurrency(e.value)}</span>
                  </div>
                ))}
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
                              next.has(g.name) ? next.delete(g.name) : next.add(g.name);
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
        <CardHeader>
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <LineChart className="h-5 w-5 text-blue-500" />
            Spending Trends
          </CardTitle>
        </CardHeader>
        <CardContent>
          {spendingTrendsData.length > 0 ? (
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={spendingTrendsData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorAmount" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.2}/>
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                  <XAxis dataKey="date" tickLine={false} axisLine={false} fontSize={11} />
                  <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v) => `$${v}`} />
                  <RechartsTooltip formatter={(v: number) => [formatCurrency(v), 'Spending']} contentStyle={{ borderRadius: 8 }} />
                  <Area type="monotone" dataKey="amount" stroke="#3b82f6" strokeWidth={2} fillOpacity={1} fill="url(#colorAmount)" />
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
