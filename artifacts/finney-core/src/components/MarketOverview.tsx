import { useState, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { formatCurrency, formatPercent } from '@/lib/csvUtils';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export type MarketData = {
  symbol: string;
  shortName: string;
  price: number;
  change: number;
  changePct: number;
  marketState: string;
  regularMarketTime: number;
  tradingPeriod: {
    pre: { start: number; end: number };
    regular: { start: number; end: number };
    post: { start: number; end: number };
  };
  timezone: string;
  exchangeName: string;
};

const MARKET_PAIRS = [
  { name: 'S&P 500', index: '^GSPC', future: 'ES=F' },
  { name: 'NASDAQ', index: '^IXIC', future: 'NQ=F' },
  { name: 'TSX', index: '^GSPTSE', future: null },
  { name: 'FTSE 100', index: '^FTSE', future: null },
  { name: 'Nikkei', index: '^N225', future: 'NIY=F' },
  { name: 'Hang Seng', index: '^HSI', future: 'HSI=F' },
  { name: 'Gold', index: 'GC=F', future: null },
  { name: 'Crude Oil', index: 'CL=F', future: null }
];

export function MarketOverview({ refreshTrigger = 0 }: { refreshTrigger?: number }) {
  const [markets, setMarkets] = useState<MarketData[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchMarkets() {
      try {
        // Only force-bypass server cache when user manually triggers refresh
        const url = refreshTrigger > 0
          ? '/api/markets/overview?refresh=true'
          : '/api/markets/overview';
        const res = await fetch(url, {
          headers: {
            'Authorization': `Bearer ${localStorage.getItem('finney_token')}`
          }
        });
        const data = await res.json();
        setMarkets(data.markets || []);
      } catch (err) {
        console.error('Failed to fetch market overview', err);
      } finally {
        setLoading(false);
      }
    }
    fetchMarkets();
    // Auto-refresh every 2 minutes (aligns with server cache TTL)
    const interval = setInterval(fetchMarkets, 2 * 60 * 1000);
    return () => clearInterval(interval);
  }, [refreshTrigger]);

  if (loading && markets.length === 0) {
    return <div className="animate-pulse h-16 bg-muted/50 rounded-xl w-full mb-6" />;
  }

  const marketMap = new Map(markets.map(m => [m.symbol, m]));
  const now = Math.floor(Date.now() / 1000);

  return (
    <div className="flex flex-row overflow-x-auto pb-2 gap-3 hide-scrollbar">
      {MARKET_PAIRS.map(pair => {
        const idxData = marketMap.get(pair.index);
        const futData = pair.future ? marketMap.get(pair.future) : null;
        
        // Check if market is open
        if (!idxData && !futData) return null;
        let isOpen = true; // Default to true to prefer index
        const tp = idxData?.tradingPeriod;
        if (tp && tp.regular) {
          // Only trust tradingPeriod if it's from the last 24 hours
          const isFresh = (now - tp.regular.start) < 86400;
          if (isFresh) {
            isOpen = now >= tp.regular.start && now <= tp.regular.end;
          }
        }

        // If closed and futures exist, display futures data prominently
        const displayData = (!isOpen && futData) ? futData : idxData;
        if (!displayData) return null;

        const isFuture = displayData === futData;
        const isPositive = displayData.change >= 0;

        return (
          <Card key={pair.name} className="flex-shrink-0 min-w-[130px] border-muted bg-card/50 hover:bg-card transition-colors">
            <CardContent className="p-3 flex flex-col justify-between h-full">
              <div className="flex justify-between items-center mb-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-xs tracking-tight">{pair.name}</span>
                  <span className="text-[9px] uppercase text-muted-foreground/70 font-medium">
                    {isOpen ? 'Opn' : (isFuture ? 'Fut' : 'Cls')}
                  </span>
                </div>
                {isPositive ? (
                  <TrendingUp className="h-3 w-3 text-emerald-500" />
                ) : (
                  <TrendingDown className="h-3 w-3 text-rose-500" />
                )}
              </div>
              <div className="flex items-end justify-between gap-3">
                <span className="text-sm font-bold tracking-tight">
                  {displayData.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className={cn(
                  "text-[10px] font-semibold",
                  isPositive ? "text-emerald-500" : "text-rose-500"
                )}>
                  {isPositive ? '+' : ''}{displayData.changePct.toFixed(2)}%
                </span>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
