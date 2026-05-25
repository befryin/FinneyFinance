import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports } from '../hooks/useFinanceData';
import { useState } from 'react';
import { db } from '@/lib/db';
import { formatCurrency, formatPercent, formatNumber } from '@/lib/csvUtils';
import { refreshAllPrices } from '@/lib/marketData';
import { RefreshCw, TrendingUp, TrendingDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { ExternalLink, Newspaper, LineChart } from 'lucide-react';
import { cn } from '@/lib/utils';
import { format, formatDistanceToNow } from 'date-fns';

export default function Holdings() {
  const [refreshing, setRefreshing] = useState(false);
  const [portfolioFilter, setPortfolioFilter] = useState<string>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [consolidated, setConsolidated] = useState(false);
  
  const [selectedSecurity, setSelectedSecurity] = useState<{ symbol: string, name: string } | null>(null);
  const [symbolNews, setSymbolNews] = useState<any[]>([]);
  const [loadingNews, setLoadingNews] = useState(false);

  const portfolios = usePortfolios().data || [];
  const accounts = useAccounts().data || [];
  const holdings = useHoldings().data || [];
  const securities = useSecurities().data || [];
  const prices = usePrices().data || [];

  const priceMap = new Map((prices || []).map(p => [p.ticker, p]));
  const securityMap = new Map((securities || []).map(s => [s.id, s]));
  const accountMap = new Map((accounts || []).map(a => [a.id, a]));
  const portfolioMap = new Map((portfolios || []).map(p => [p.id, p]));

  const filteredAccounts = (accounts || []).filter(a => {
    if (portfolioFilter !== 'all' && a.portfolioId !== portfolioFilter) return false;
    return true;
  });
  const filteredAccountIds = new Set(filteredAccounts.map(a => a.id));

  const baseHoldings = (holdings || []).filter(h => {
    if (!filteredAccountIds.has(h.accountId)) return false;
    if (accountFilter !== 'all' && h.accountId !== accountFilter) return false;
    return true;
  });

  const usdCadRate = priceMap.get('USDCAD=X')?.price || 1;

  const enriched = baseHoldings.map(h => {
    const sec = securityMap.get(h.securityId);
    const acct = accountMap.get(h.accountId);
    const portfolio = acct ? portfolioMap.get(acct.portfolioId) : null;
    const price = sec ? priceMap.get(sec.ticker) : null;
    
    let bookValue = h.bookValue ?? (h.shares * h.averageCost);
    let marketValue = bookValue;
    if (price && sec && acct) {
      let rawMarketValue = h.shares * price.price;
      const priceCcy = price.currency || sec.currency;
      if (priceCcy === 'USD' && acct.currency === 'CAD') {
        rawMarketValue *= usdCadRate;
      } else if (priceCcy === 'CAD' && acct.currency === 'USD') {
        rawMarketValue /= usdCadRate;
      }
      marketValue = rawMarketValue;
    }
    
    const gain = marketValue - bookValue;
    const gainPct = bookValue > 0 ? (gain / bookValue) * 100 : 0;
    return { ...h, bookValue, sec, acct, portfolio, price, marketValue, gain, gainPct };
  });

  let rows = enriched;
  if (consolidated) {
    const map = new Map<string, typeof enriched[0]>();
    for (const h of enriched) {
      const key = h.securityId;
      const existing = map.get(key);
      if (existing) {
        existing.shares += h.shares;
        existing.bookValue += h.bookValue;
        existing.marketValue += h.marketValue;
        existing.gain += h.gain;
        existing.gainPct = existing.bookValue > 0 ? (existing.gain / existing.bookValue) * 100 : 0;
      } else {
        map.set(key, { ...h });
      }
    }
    rows = Array.from(map.values());
  }

  const totalMarket = rows.reduce((s, r) => s + (r.acct?.currency === 'USD' ? r.marketValue * usdCadRate : r.marketValue), 0);
  const totalBook = rows.reduce((s, r) => s + (r.acct?.currency === 'USD' ? r.bookValue * usdCadRate : r.bookValue), 0);
  const totalGain = totalMarket - totalBook;

  async function handleRefresh() {
    setRefreshing(true);
    try {
      const allH = await db.holdings.toArray();
      const allS = await db.securities.toArray();
      await refreshAllPrices(allH, allS);
    } finally {
      setRefreshing(false);
    }
  }

  async function openSecurityPanel(symbol: string, name: string) {
    setSelectedSecurity({ symbol, name });
    setLoadingNews(true);
    try {
      const cleanSymbol = symbol.split('.')[0]; // remove .TO or .V for Google News
      const res = await fetch(`/api/markets/news/${encodeURIComponent(cleanSymbol)}`);
      const data = await res.json();
      setSymbolNews(data.news || []);
    } catch (err) {
      console.error('Failed to fetch symbol news', err);
    } finally {
      setLoadingNews(false);
    }
  }

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Holdings</h1>
          <p className="text-muted-foreground text-sm">Book value vs. market value across all accounts</p>
        </div>
        <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing} data-testid="button-refresh-holdings">
          <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
          Refresh Prices
        </Button>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3">
        <Select value={portfolioFilter} onValueChange={setPortfolioFilter}>
          <SelectTrigger className="w-44" data-testid="select-portfolio-filter">
            <SelectValue placeholder="All Portfolios" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Portfolios</SelectItem>
            {(portfolios || []).map(p => (
              <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={accountFilter} onValueChange={setAccountFilter}>
          <SelectTrigger className="w-44" data-testid="select-account-filter">
            <SelectValue placeholder="All Accounts" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Accounts</SelectItem>
            {filteredAccounts.map(a => (
              <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <button
          onClick={() => setConsolidated(!consolidated)}
          data-testid="toggle-consolidated"
          className={cn(
            'px-3 py-1.5 rounded-md text-sm font-medium border transition-colors',
            consolidated ? 'bg-primary text-primary-foreground border-primary' : 'bg-background border-border text-foreground hover:bg-muted'
          )}
        >
          {consolidated ? 'Consolidated' : 'By Account'}
        </button>
      </div>

      {/* Summary row */}
      <div className="flex gap-6 px-4 py-4 mb-4 glass-card rounded-lg">
        <div>
          <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Market Value</p>
          <p className="text-xl font-extrabold tracking-tight num">{formatCurrency(totalMarket)}</p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Book Value</p>
          <p className="text-xl font-extrabold tracking-tight num">{formatCurrency(totalBook)}</p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Unrealized Gain</p>
          <p className={cn('text-xl font-extrabold tracking-tight num', totalGain >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
            {totalGain >= 0 ? '+' : ''}{formatCurrency(totalGain)}
          </p>
        </div>
      </div>

      {/* Table */}
      <div className="glass-card rounded-lg overflow-hidden">
        <div className="overflow-x-auto max-h-[600px] custom-scrollbar">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-background/95 backdrop-blur-sm z-10 shadow-sm border-b border-border/50">
              <tr>
                {!consolidated && <th className="text-left px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Account</th>}
                <th className="text-left px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Security</th>
                <th className="text-left px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Ticker</th>
                <th className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Shares</th>
                <th className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Avg Cost</th>
                <th className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Book Value</th>
                <th className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Mkt Price</th>
                <th className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Mkt Value</th>
                <th className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Gain/Loss $</th>
                <th className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Gain/Loss %</th>
                <th className="text-right px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Day Chg</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={11} className="text-center py-12 text-muted-foreground">No holdings found</td>
                </tr>
              )}
              {rows.map(h => (
                <tr key={h.id} data-testid={`row-holding-${h.id}`}
                  className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                  {!consolidated && (
                    <td className="px-3 py-2">
                      <div>
                        <p className="text-xs font-medium">{h.acct?.name}</p>
                        <p className="text-xs text-muted-foreground">{h.acct?.type}</p>
                      </div>
                    </td>
                  )}
                  <td 
                    className="px-3 py-2 cursor-pointer hover:bg-muted/50 group transition-colors"
                    onClick={() => openSecurityPanel(h.sec?.ticker || '', h.sec?.name || '')}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs max-w-[160px] truncate group-hover:text-primary font-medium transition-colors">{h.sec?.name || 'Unknown'}</p>
                        <p className="text-xs text-muted-foreground">{h.sec?.type}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2 cursor-pointer" onClick={() => openSecurityPanel(h.sec?.ticker || '', h.sec?.name || '')}>
                    <span className="font-mono text-xs font-semibold bg-muted px-1.5 py-0.5 rounded hover:bg-primary hover:text-primary-foreground transition-colors">{h.sec?.ticker}</span>
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-xs">{formatNumber(h.shares, 4)}</td>
                  <td className="px-3 py-2 text-right font-mono text-xs">{formatCurrency(h.averageCost, h.acct?.currency as 'CAD' | 'USD')}</td>
                  <td className="px-3 py-2 text-right font-mono text-xs">{formatCurrency(h.bookValue, h.acct?.currency as 'CAD' | 'USD')}</td>
                  <td className="px-3 py-2 text-right font-mono text-xs">
                    {h.price ? formatCurrency(h.price.price, h.price.currency) : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-xs font-medium">{formatCurrency(h.marketValue)}</td>
                  <td className={cn('px-3 py-2 text-right font-mono text-xs font-semibold', h.gain >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                    {h.gain >= 0 ? '+' : ''}{formatCurrency(h.gain)}
                  </td>
                  <td className={cn('px-3 py-2 text-right text-xs font-semibold flex items-center justify-end gap-1', h.gainPct >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                    {h.gainPct >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                    {formatPercent(h.gainPct)}
                  </td>
                  <td className={cn('px-3 py-2 text-right font-mono text-xs', (h.price?.change || 0) >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                    {h.price ? `${(h.price.change || 0) >= 0 ? '+' : ''}${formatPercent(h.price.changePercent || 0)}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Sheet open={!!selectedSecurity} onOpenChange={(open) => !open && setSelectedSecurity(null)}>
        <SheetContent className="w-full sm: overflow-y-auto sm:w-[600px] border-l border-border p-0 flex flex-col">
          <div className="p-6 pb-2 border-b">
            <SheetHeader>
              <SheetTitle className="text-2xl font-bold tracking-tight">
                {selectedSecurity?.name}
                <Badge variant="outline" className="ml-3 font-mono align-middle bg-primary/5 text-primary">
                  {selectedSecurity?.symbol}
                </Badge>
              </SheetTitle>
              <SheetDescription>
                Company research, latest news, and charting
              </SheetDescription>
            </SheetHeader>
          </div>
          
          <div className="flex-1 overflow-y-auto p-6 space-y-8 bg-muted/20">
            {/* Google Finance Iframe section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <LineChart className="h-4 w-4 text-primary" /> Google Finance Overview
                </h3>
                <a 
                  href={`https://www.google.com/finance/quote/${selectedSecurity?.symbol?.split('.')[0]}`} 
                  target="_blank" 
                  rel="noreferrer"
                  className="text-xs text-blue-600 hover:text-blue-800 dark:text-blue-400 flex items-center gap-1 font-medium"
                >
                  Open full page <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <div className="h-[450px] w-full rounded-xl border shadow-sm bg-card overflow-hidden">
                {selectedSecurity?.symbol && (
                  <iframe 
                    src={`https://www.google.com/finance/quote/${selectedSecurity.symbol.split('.')[0]}`}
                    className="w-full h-full border-0"
                    title={`${selectedSecurity.symbol} Google Finance`}
                  />
                )}
              </div>
            </div>

            {/* News section */}
            <div className="space-y-4">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Newspaper className="h-4 w-4 text-primary" /> Latest Company News
              </h3>
              
              {loadingNews ? (
                <div className="space-y-3">
                  {[1, 2, 3].map(i => (
                    <div key={i} className="animate-pulse bg-card border rounded-xl p-4">
                      <div className="h-4 bg-muted w-3/4 rounded mb-2"></div>
                      <div className="h-3 bg-muted w-1/4 rounded"></div>
                    </div>
                  ))}
                </div>
              ) : symbolNews.length > 0 ? (
                <div className="space-y-3">
                  {symbolNews.map((news, i) => (
                    <a 
                      key={i} 
                      href={news.link} 
                      target="_blank" 
                      rel="noreferrer"
                      className="block p-4 rounded-xl border bg-card hover:bg-muted/50 transition-colors group"
                    >
                      <h4 className="font-medium text-sm group-hover:text-primary transition-colors leading-tight mb-2">
                        {news.title}
                      </h4>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span className="font-semibold text-foreground/70">{news.publisher}</span>
                        <span>{formatDistanceToNow(news.providerPublishTime * 1000, { addSuffix: true })}</span>
                      </div>
                    </a>
                  ))}
                </div>
              ) : (
                <div className="p-8 text-center text-muted-foreground border rounded-xl bg-card">
                  No recent news found for {selectedSecurity?.symbol}
                </div>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
