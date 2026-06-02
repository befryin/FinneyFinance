import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports, useAppSettings, useAssetCategories } from '../hooks/useFinanceData';
import { useState, useEffect } from 'react';
import { useRefreshTimer } from '../hooks/useRefreshTimer';
import { useQueryClient } from '@tanstack/react-query';
import { db } from '@/lib/db';
import { formatCurrency, formatPercent, formatNumber } from '@/lib/csvUtils';
import { refreshAllPrices } from '@/lib/marketData';
import { RefreshCw, TrendingUp, TrendingDown, Link2, Info, Globe } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { ExternalLink, Newspaper, LineChart, Edit } from 'lucide-react';
import { cn } from '@/lib/utils';
import { format, formatDistanceToNow } from 'date-fns';
import { EditSecurityDialog } from '@/components/EditSecurityDialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

function mapExchangeToGoogle(yahooExch: string | undefined): string {
  if (!yahooExch || yahooExch === 'Unknown' || yahooExch === 'None') return '';
  const exch = yahooExch.toUpperCase();
  if (exch === 'NYSEARCA' || exch === 'ARCA' || exch === 'PCX') return 'NYSEARCA';
  if (exch === 'NASDAQ' || exch === 'NMS' || exch === 'NASDAQGS' || exch === 'NCM' || exch === 'NGM') return 'NASDAQ';
  if (exch === 'NYSE' || exch === 'NYQ') return 'NYSE';
  if (exch === 'TORONTO' || exch === 'TOR' || exch === 'TSX' || exch === 'TSE') return 'TSE';
  if (exch === 'TORONTO VENTURE' || exch === 'VAN' || exch === 'TSXV' || exch === 'CVE') return 'CVE';
  if (exch === 'NEO') return 'NEO';
  if (exch === 'CNSX' || exch === 'CSE') return 'CNSX';
  return exch;
}

export default function Holdings() {
  const { timeAgo, updateRefreshTime } = useRefreshTimer();
const [refreshing, setRefreshing] = useState(false);
  const [portfolioFilter, setPortfolioFilter] = useState<string>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [consolidated, setConsolidated] = useState(false);
  
  const [selectedSecurity, setSelectedSecurity] = useState<{ symbol: string, name: string } | null>(null);
  const [editSecurityOpen, setEditSecurityOpen] = useState(false);
  const [panelWidth, setPanelWidth] = useState(600);
  const [googleExchange, setGoogleExchange] = useState('');
  const [symbolNews, setSymbolNews] = useState<any[]>([]);
  const [loadingNews, setLoadingNews] = useState(false);
  const queryClient = useQueryClient();

  const portfoliosQuery = usePortfolios();
  const accountsQuery = useAccounts();
  const holdingsQuery = useHoldings();
  const securitiesQuery = useSecurities();
  const pricesQuery = usePrices();
  const appSettingsQuery = useAppSettings();
  const assetCategoriesQuery = useAssetCategories();

  const portfolios = portfoliosQuery.data || [];
  const accounts = accountsQuery.data || [];
  const holdings = holdingsQuery.data || [];
  const securities = securitiesQuery.data || [];
  const prices = pricesQuery.data || [];
  const appSettings = appSettingsQuery.data || {} as any;
  const assetCategories = assetCategoriesQuery.data || [];
  const homeCurrency = appSettings.homeCurrency || 'CAD';

  const isLoading = portfoliosQuery.isLoading || accountsQuery.isLoading || holdingsQuery.isLoading || securitiesQuery.isLoading || pricesQuery.isLoading || appSettingsQuery.isLoading || assetCategoriesQuery.isLoading;

  const priceMap = new Map((prices || []).map(p => [p.symbol, p]));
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
    const price = sec ? priceMap.get(sec.symbol) : null;
    const rate = usdCadRate || 1;
    
    const shares = Number(h.shares) || 0;
    const avgCost = Number(h.averageCost) || 0;
    let bookValue = (h.bookValue != null && !isNaN(Number(h.bookValue))) ? Number(h.bookValue) : shares * avgCost;

    // bookValue is in account's native currency — convert to home currency
    let homeBookValue = bookValue;
    if (acct) {
      if (homeCurrency === 'CAD' && acct.currency === 'USD') homeBookValue *= rate;
      else if (homeCurrency === 'USD' && acct.currency === 'CAD') homeBookValue /= rate;
    }

    let marketValue = bookValue;
    let homeMarketValue = homeBookValue;
    
    if (price && sec && acct) {
      const priceCcy = price.currency || sec.currency;
      let rawMV = shares * price.price;
      marketValue = rawMV; // Native currency

      homeMarketValue = rawMV;
      if (homeCurrency === 'CAD' && priceCcy === 'USD') homeMarketValue *= rate;
      else if (homeCurrency === 'USD' && priceCcy === 'CAD') homeMarketValue /= rate;
    }
    
    const gain = homeMarketValue - homeBookValue;
    const gainPct = homeBookValue > 0 ? (gain / homeBookValue) * 100 : 0;
    return { ...h, bookValue, homeBookValue, sec, acct, portfolio, price, marketValue, homeMarketValue, gain, gainPct };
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
        existing.homeBookValue += h.homeBookValue;
        existing.marketValue += h.marketValue;
        existing.homeMarketValue += h.homeMarketValue;
        existing.gain += h.gain;
        existing.gainPct = existing.homeBookValue > 0 ? (existing.gain / existing.homeBookValue) * 100 : 0;
      } else {
        map.set(key, { ...h });
      }
    }
    rows = Array.from(map.values());
  }

  const totalMarket = rows.reduce((s, r) => s + r.homeMarketValue, 0);
  const totalBook = rows.reduce((s, r) => s + r.homeBookValue, 0);
  const totalGain = totalMarket - totalBook;

  async function handleRefresh() {
    updateRefreshTime();
    setRefreshing(true);
    try {
      const quotes = await refreshAllPrices(holdings, Array.from(securityMap.values()));
      if (quotes && quotes.length > 0) {
        const currentPrices = queryClient.getQueryData<any[]>(["prices"]) || [];
        const updatedPrices = [...currentPrices];
        
        for (const q of quotes) {
          const idx = updatedPrices.findIndex(p => p.symbol === q.symbol);
          const cacheEntry = {
            symbol: q.symbol,
            price: q.price,
            currency: q.currency || 'USD',
            change: q.change,
            changePct: q.changePct * 100,
            fetchedAt: new Date().toISOString()
          };
          if (idx >= 0) {
            updatedPrices[idx] = cacheEntry;
          } else {
            updatedPrices.push(cacheEntry);
          }
        }
        
        // Optimistically update UI
        queryClient.setQueryData(["prices"], updatedPrices);
        
        // Also persist to backend so it survives reload
        try {
          await fetch('/api/db/priceCache/bulk', {
            method: 'PUT',
            headers: { 
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
            },
            body: JSON.stringify(updatedPrices.map(p => ({
              id: p.symbol,
              symbol: p.symbol,
              date: new Date().toISOString().substring(0, 10),
              price: p.price,
              currency: p.currency,
              fetchedAt: p.fetchedAt
            })))
          });
        } catch (e) {
          console.error("Failed to persist prices to backend", e);
        }
      }
    } finally {
      setRefreshing(false);
    }
  }

  // Auto-refresh prices if there are holdings but no prices loaded yet
  useEffect(() => {
    if (holdings.length > 0 && prices.length === 0 && !refreshing) {
      handleRefresh();
    }
  }, [holdings.length, prices.length]);

  async function openSecurityPanel(symbol: string, name: string, defaultExchange?: string) {
    setSelectedSecurity({ symbol, name });
    if (defaultExchange) {
      setGoogleExchange(defaultExchange);
    } else {
      setGoogleExchange('');
    }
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

  if (isLoading) {
    return <div className="p-8 flex justify-center"><RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Holdings</h1>
          <p className="text-muted-foreground text-sm">Book value vs. market value across all accounts</p>
        </div>
        <div className="flex items-center gap-3">
          {timeAgo && <span className="text-xs text-muted-foreground whitespace-nowrap">Refreshed {timeAgo}</span>}
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing} data-testid="button-refresh-holdings">
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
            Refresh Prices
          </Button>
        </div>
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
      <div className="flex gap-6 px-4 py-4 mb-4 glass-card rounded-lg items-end justify-between">
        <div className="flex gap-6">
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Market Value</p>
            <p className="text-xl font-extrabold tracking-tight num">{formatCurrency(totalMarket, homeCurrency)}</p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Book Value</p>
            <p className="text-xl font-extrabold tracking-tight num">{formatCurrency(totalBook, homeCurrency)}</p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold mb-1">Unrealized Gain</p>
            <p className={cn('text-xl font-extrabold tracking-tight num', totalGain >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
              {totalGain >= 0 ? '+' : ''}{formatCurrency(totalGain, homeCurrency)}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-[10px] text-muted-foreground">All values in <span className="font-semibold text-foreground">{homeCurrency}</span></p>
          {usdCadRate && <p className="text-[10px] text-muted-foreground">1 USD = {usdCadRate.toFixed(4)} CAD</p>}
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
                    onClick={() => {
                      const sec = securityMap.get(h.securityId);
                      openSecurityPanel(h.sec?.symbol || '', h.sec?.name || '', sec ? mapExchangeToGoogle(sec.exchange) : undefined);
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs max-w-[160px] truncate group-hover:text-primary font-medium transition-colors">{h.sec?.name || 'Unknown'}</p>
                        <p className="text-xs text-muted-foreground">{h.sec?.type}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2 cursor-pointer" onClick={() => {
                    const sec = securityMap.get(h.securityId);
                    openSecurityPanel(h.sec?.symbol || '', h.sec?.name || '', sec ? mapExchangeToGoogle(sec.exchange) : undefined);
                  }}>
                    {h.sec?.homepageUrl ? (
                      <a 
                        href={h.sec.homepageUrl} 
                        target="_blank" 
                        rel="noopener noreferrer" 
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 font-mono text-xs font-semibold bg-muted px-1.5 py-0.5 rounded hover:bg-primary hover:text-primary-foreground transition-colors"
                      >
                        {h.sec?.symbol}
                        <Link2 className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="font-mono text-xs font-semibold bg-muted px-1.5 py-0.5 rounded hover:bg-primary hover:text-primary-foreground transition-colors">{h.sec?.symbol}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-xs">{formatNumber(h.shares, 4)}</td>
                  <td className="px-3 py-2 text-right font-mono text-xs">{formatCurrency(h.averageCost, h.acct?.currency as 'CAD' | 'USD')}</td>
                  <td className="px-3 py-2 text-right font-mono text-xs">
                    <div>{formatCurrency(h.bookValue, h.acct?.currency as 'CAD' | 'USD')}</div>
                    {(h.acct?.currency !== homeCurrency) && (
                      <div className="text-[9px] text-muted-foreground font-normal">{formatCurrency(h.homeBookValue, homeCurrency)}</div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-xs">
                    {h.price ? formatCurrency(h.price.price, h.price.currency) : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-xs font-medium">
                    <div>{formatCurrency(h.marketValue, h.price?.currency || h.sec?.currency)}</div>
                    {((h.price?.currency || h.sec?.currency) !== homeCurrency) && (
                      <div className="text-[9px] text-muted-foreground font-normal">{formatCurrency(h.homeMarketValue, homeCurrency)}</div>
                    )}
                  </td>
                  <td className={cn('px-3 py-2 text-right font-mono text-xs font-semibold', h.gain >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                    {h.gain >= 0 ? '+' : ''}{formatCurrency(h.gain, homeCurrency)}
                  </td>
                  <td className={cn('px-3 py-2 text-right text-xs font-semibold flex items-center justify-end gap-1', h.gainPct >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                    {h.gainPct >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                    {formatPercent(h.gainPct)}
                  </td>
                  <td className={cn('px-3 py-2 text-right font-mono text-xs', (h.price?.change || 0) >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                    {h.price ? `${(h.price.change || 0) >= 0 ? '+' : ''}${formatPercent(h.price.changePct || 0)}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Sheet open={!!selectedSecurity} onOpenChange={(open) => !open && setSelectedSecurity(null)}>
        <SheetContent style={{ maxWidth: "100vw", width: `${panelWidth}px` }} className="w-full sm:max-w-none sm: overflow-y-auto border-l border-border p-0 flex flex-col transition-all duration-300">
          <div className="p-6 pb-2 border-b">
            <SheetHeader>
              <SheetTitle className="text-2xl font-bold tracking-tight flex items-center justify-between">
                <div>
                  {selectedSecurity?.name}
                  <Badge variant="outline" className="ml-3 font-mono align-middle bg-primary/5 text-primary">
                    {selectedSecurity?.symbol}
                  </Badge>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setPanelWidth(600)}>Normal</Button>
                  <Button variant="outline" size="sm" onClick={() => setPanelWidth(900)}>Wide</Button>
                  <Button variant="outline" size="sm" onClick={() => setEditSecurityOpen(true)}>
                    <Edit className="h-4 w-4 mr-1" /> Edit
                  </Button>
                </div>
              </SheetTitle>
              <SheetDescription>
                Company research, latest news, and charting
              </SheetDescription>
            </SheetHeader>
          </div>
          
          <div className="flex-1 overflow-y-auto p-6 space-y-8 bg-muted/20">
            <Tabs defaultValue="chart" className="w-full space-y-6">
              <TabsList className="grid grid-cols-2 w-full max-w-[280px] mx-auto">
                <TabsTrigger value="chart" className="text-xs">Chart View</TabsTrigger>
                <TabsTrigger value="info" className="text-xs">Security Info</TabsTrigger>
              </TabsList>

              <TabsContent value="chart" className="space-y-4 mt-0">
                {/* Iframe section */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold flex items-center gap-2">
                      <LineChart className="h-4 w-4 text-primary" /> Charting
                    </h3>
                    <div className="flex items-center gap-2">
                        <a 
                          href={`${appSettings.tradingViewChartUrl || 'https://www.tradingview.com/chart/'}?symbol=${selectedSecurity?.symbol?.split('.')[0]}`} 
                          target="_blank" 
                          rel="noreferrer"
                          title="Right-click and select 'Open in split screen' if your browser supports it"
                          className="text-[11px] bg-muted hover:bg-muted/80 text-muted-foreground px-2 py-1 rounded-md transition-colors"
                        >
                          TradingView <ExternalLink className="inline h-2.5 w-2.5 ml-0.5" />
                        </a>
                        <a 
                          href={`${appSettings.yahooFinanceUrl?.replace('/chart/', '/quote/') || 'https://finance.yahoo.com/quote/'}${selectedSecurity?.symbol}`} 
                          target="_blank" 
                          rel="noreferrer"
                          title="Right-click and select 'Open in split screen' if your browser supports it"
                          className="text-[11px] bg-muted hover:bg-muted/80 text-muted-foreground px-2 py-1 rounded-md transition-colors"
                        >
                          Yahoo <ExternalLink className="inline h-2.5 w-2.5 ml-0.5" />
                        </a>
                        <a 
                          href={`${appSettings.googleFinanceUrl || 'https://www.google.com/finance/quote/'}${selectedSecurity?.symbol?.split('.')[0]}:NASDAQ`} 
                          target="_blank" 
                          rel="noreferrer"
                          title="Right-click and select 'Open in split screen' if your browser supports it"
                          className="text-[11px] bg-muted hover:bg-muted/80 text-muted-foreground px-2 py-1 rounded-md transition-colors"
                        >
                          Google <ExternalLink className="inline h-2.5 w-2.5 ml-0.5" />
                        </a>
                    </div>
                  </div>
                  <div className="h-[450px] w-full rounded-xl border shadow-sm bg-card overflow-hidden">
                    {selectedSecurity?.symbol && (
                      <iframe 
                        src={`${appSettings.tradingViewWidgetUrl || 'https://s.tradingview.com/widgetembed/'}?symbol=${selectedSecurity.symbol.split('.')[0]}&interval=D&hidesidetoolbar=1&symboledit=1&saveimage=1&toolbarbg=f1f3f6&studies=%5B%5D&theme=light&style=1&timezone=Etc%2FUTC`}
                        className="w-full h-full border-0"
                        title={`${selectedSecurity.symbol} Chart`}
                      />
                    )}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="info" className="space-y-5 mt-0">
                {(() => {
                  const selectedSec = securities.find(s => s.symbol === selectedSecurity?.symbol);
                  if (!selectedSec) return <div className="text-xs text-muted-foreground">Security not found.</div>;
                  return (
                    <>
                      {/* Metadata Card */}
                      <div className="bg-card rounded-xl border p-5 shadow-sm space-y-4">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Security Metadata</h4>
                        <div className="grid grid-cols-2 gap-4 text-xs">
                          <div>
                            <p className="text-xs text-muted-foreground">Ticker Symbol</p>
                            <p className="font-semibold font-mono">{selectedSec.symbol}</p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">Security Name</p>
                            <p className="font-semibold">{selectedSec.name}</p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">Exchange</p>
                            <p className="font-semibold">{selectedSec.exchange || 'Unknown'}</p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">Currency</p>
                            <p className="font-semibold">{selectedSec.currency || 'USD'}</p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">Asset Class / Type</p>
                            <p className="font-semibold">{selectedSec.type || 'Stock/ETF'}</p>
                          </div>
                        </div>
                      </div>

                      {/* Links Card */}
                      <div className="bg-card rounded-xl border p-5 shadow-sm space-y-4">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Resources & External Links</h4>
                        <div className="space-y-3">
                          {selectedSec.homepageUrl ? (
                            <div className="flex items-center justify-between p-2.5 rounded-lg border bg-muted/20">
                              <span className="text-xs font-medium flex items-center gap-1.5">
                                <Globe className="h-3.5 w-3.5 text-primary" /> Homepage
                              </span>
                              <a
                                href={selectedSec.homepageUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                              >
                                Visit Site <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between p-2.5 rounded-lg border bg-muted/10 text-muted-foreground text-xs">
                              <span className="flex items-center gap-1.5"><Globe className="h-3.5 w-3.5" /> Homepage URL</span>
                              <span className="italic text-muted-foreground/60">Not Set</span>
                            </div>
                          )}

                          {selectedSec.portfolioInfoUrl ? (
                            <div className="flex items-center justify-between p-2.5 rounded-lg border bg-muted/20">
                              <span className="text-xs font-medium flex items-center gap-1.5">
                                <Info className="h-3.5 w-3.5 text-primary" /> Portfolio / Fund Info
                              </span>
                              <a
                                href={selectedSec.portfolioInfoUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                              >
                                View Portfolio <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between p-2.5 rounded-lg border bg-muted/10 text-muted-foreground text-xs">
                              <span className="flex items-center gap-1.5"><Info className="h-3.5 w-3.5" /> Portfolio Info URL</span>
                              <span className="italic text-muted-foreground/60">Not Set</span>
                            </div>
                          )}
                          
                          {(!selectedSec.homepageUrl && !selectedSec.portfolioInfoUrl) && (
                            <p className="text-[11px] text-muted-foreground italic text-center pt-1">
                              Configure URLs in Settings &gt; Holdings &amp; Assets to enable direct links.
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Asset Allocation Card */}
                      <div className="bg-card rounded-xl border p-5 shadow-sm space-y-4">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Asset Allocation Breakdown</h4>
                        {(() => {
                          if (!selectedSec.assetAllocations) {
                            return (
                              <div className="text-center py-6 text-muted-foreground text-xs space-y-1">
                                <p className="font-medium">Unallocated</p>
                                <p className="text-[11px] text-muted-foreground/80">Configure asset type allocations for this security in Settings.</p>
                              </div>
                            );
                          }
                          try {
                            const parsed = JSON.parse(selectedSec.assetAllocations) as { categoryId: string, weight: number }[];
                            if (parsed.length === 0) {
                              return (
                                <div className="text-center py-6 text-muted-foreground text-xs space-y-1">
                                  <p className="font-medium">Unallocated</p>
                                  <p className="text-[11px] text-muted-foreground/80">Configure asset type allocations for this security in Settings.</p>
                                </div>
                              );
                            }
                            const catColorMap = new Map(assetCategories.map(c => [c.id, c.color]));
                            const catNameMap = new Map(assetCategories.map(c => [c.id, c.name]));
                            
                            const mappedAllocations = parsed.map(p => ({
                              categoryId: p.categoryId,
                              name: catNameMap.get(p.categoryId) || p.categoryId,
                              color: catColorMap.get(p.categoryId) || '#6b7280',
                              weight: p.weight
                            })).sort((a, b) => b.weight - a.weight);

                            return (
                              <div className="space-y-4">
                                {/* Horizontal Stacked Bar */}
                                <div className="h-4 w-full bg-muted rounded-full overflow-hidden flex shadow-inner">
                                  {mappedAllocations.map((alloc) => (
                                    <div
                                      key={alloc.categoryId}
                                      style={{
                                        width: `${alloc.weight * 100}%`,
                                        backgroundColor: alloc.color,
                                      }}
                                      title={`${alloc.name}: ${(alloc.weight * 100).toFixed(0)}%`}
                                    />
                                  ))}
                                </div>

                                {/* Badges and Percentages list */}
                                <div className="grid grid-cols-2 gap-2">
                                  {mappedAllocations.map((alloc) => (
                                    <div key={alloc.categoryId} className="flex items-center justify-between p-2 rounded-lg border bg-muted/10 hover:bg-muted/20 transition-colors">
                                      <div className="flex items-center gap-2 truncate">
                                        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: alloc.color }} />
                                        <span className="text-xs font-medium truncate">{alloc.name}</span>
                                      </div>
                                      <span className="text-xs font-bold font-mono pl-1">{(alloc.weight * 100).toFixed(0)}%</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          } catch {
                            return <div className="text-xs text-destructive text-center py-4">Error parsing allocations</div>;
                          }
                        })()}
                      </div>
                    </>
                  );
                })()}
              </TabsContent>
            </Tabs>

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
      <EditSecurityDialog 
        open={editSecurityOpen} 
        onOpenChange={setEditSecurityOpen} 
        security={selectedSecurity ? securities.find(s => s.symbol === selectedSecurity.symbol) : null}
        onSave={async (updatedSec) => {
          await fetch(`/api/db/securities/${updatedSec.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(updatedSec)
          });
          queryClient.invalidateQueries({ queryKey: ['securities'] });
        }}
      />
    </div>
  );
}
