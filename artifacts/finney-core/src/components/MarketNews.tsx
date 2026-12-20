import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Newspaper, ArrowLeft, ExternalLink, RefreshCw, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { defaultRssFeeds } from './RssFeedSettings';
import { useAppSettings } from '../hooks/useFinanceData';
import { apiFetch } from '@/lib/api';
import { toSafeHttpUrl } from '@/lib/urlUtils';
import DOMPurify from 'dompurify';

export type NewsItem = {
  uuid: string;
  title: string;
  publisher: string;
  link: string;
  providerPublishTime: number;
  snippet?: string;
};

function normalizePublisher(p: string) {
  if (!p) return "Unknown";
  const lower = p.toLowerCase();
  if (lower.includes("wsj") || lower.includes("wall street journal")) return "WSJ";
  if (lower === "ft" || lower === "ft.com" || lower.includes("financial times")) return "FT";
  if (lower.includes("nyt") || lower.includes("new york times")) return "NYT";
  if (lower.includes("economist")) return "Economist";
  if (lower.includes("globe and mail")) return "The Globe and Mail";
  if (lower.includes("scmp") || lower.includes("south china morning post")) return "South China Morning Post";
  return p;
}

export function MarketNews({ 
  refreshTrigger = 0,
  onRefresh,
  isRefreshing,
  isCollapsed = false,
  onToggleCollapse,
}: { 
  refreshTrigger?: number;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  const [news, setNews] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastFetched, setLastFetched] = useState<Date | null>(null);
  const [activeLink, setActiveLink] = useState<string | null>(null);
  const [filterPublisher, setFilterPublisher] = useState<string>('All');
  const [sortBy, setSortBy] = useState<string>('Default');

  const appSettingsQuery = useAppSettings();
  const appSettings = appSettingsQuery.data;

  useEffect(() => {
    if (!appSettings) return;

    let cancelled = false;
    async function fetchNews(forceRefresh: boolean) {
      try {
        const url = forceRefresh ? '/markets/news?refresh=true' : '/markets/news';
        const data = await apiFetch<{ news?: NewsItem[] }>(url);
        if (!cancelled) {
          setNews(data.news || []);
          setLastFetched(new Date());
        }
      } catch (err) {
        console.error('Failed to fetch market news', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchNews(refreshTrigger > 0);
    // Auto-refresh every 30 minutes without busting the server cache
    const interval = setInterval(() => fetchNews(false), 30 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [refreshTrigger, appSettings]);

  const customFeeds = appSettings?.rssFeeds || defaultRssFeeds;
  const uniquePublishers = Array.from(
    new Set(customFeeds.map((f: any) => f.publisher))
  ).filter(Boolean).sort() as string[];

  const handlePublisherChange = async (value: string) => {
    setFilterPublisher(value);
  };

  let filteredNews = [...news];
  if (filterPublisher !== 'All') {
    filteredNews = filteredNews.filter(n => n.publisher === filterPublisher);
  }
  
  if (sortBy === 'Newest') {
    filteredNews.sort((a, b) => b.providerPublishTime - a.providerPublishTime);
  } else if (sortBy === 'Oldest') {
    filteredNews.sort((a, b) => a.providerPublishTime - b.providerPublishTime);
  }

  if (isCollapsed) {
    return (
      <Card
        onClick={onToggleCollapse}
        className="border-muted cursor-pointer transition-all duration-300 group select-none shadow-sm hover:border-primary/40 hover:bg-muted/30
          w-full flex flex-row items-center justify-between p-3.5
          xl:flex xl:flex-col xl:items-center xl:justify-between xl:py-4 xl:px-1.5 xl:h-[calc(100vh-14rem)] xl:min-h-[400px] xl:w-12"
        title="Expand Market News"
      >
        {/* Top / Left section */}
        <div className="flex items-center xl:flex-col gap-2.5">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-lg hover:bg-muted text-muted-foreground group-hover:text-foreground transition-colors shrink-0"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCollapse?.();
            }}
            title="Expand Market News"
          >
            <PanelRightOpen className="h-4 w-4" />
          </Button>
          <div className="p-1.5 rounded-md bg-primary/10 text-primary shrink-0">
            <Newspaper className="h-4 w-4" />
          </div>
          <span className="text-xs font-semibold text-foreground xl:hidden">
            Market News
          </span>
        </div>

        {/* Middle section: vertical text on desktop, hidden on mobile */}
        <div className="hidden xl:flex flex-1 items-center justify-center my-4 overflow-hidden">
          <span className="text-[11px] font-bold text-muted-foreground group-hover:text-foreground tracking-widest uppercase whitespace-nowrap [writing-mode:vertical-rl] rotate-180 transition-colors">
            Market News
          </span>
        </div>

        {/* Bottom / Right section */}
        <div className="flex items-center xl:flex-col gap-2">
          {onRefresh && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-foreground shrink-0"
              onClick={(e) => {
                e.stopPropagation();
                onRefresh();
              }}
              title="Refresh News"
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  isRefreshing && "animate-spin",
                )}
              />
            </Button>
          )}
        </div>
      </Card>
    );
  }

  return (
    <Card className="flex flex-col border-muted h-[calc(100vh-14rem)] min-h-[400px]">
      <CardHeader className="border-b py-3 flex flex-col gap-3">
        <div className="flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Newspaper className="h-4 w-4" />
            Market News
            {lastFetched && !activeLink && (
              <span className="text-[10px] text-muted-foreground font-normal ml-1">
                · updated {lastFetched.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </CardTitle>
          <div className="flex items-center gap-1.5">
            {onRefresh && !activeLink && (
              <Button 
                variant="ghost" 
                size="icon" 
                className="h-7 w-7 text-muted-foreground hover:text-foreground cursor-pointer"
                onClick={onRefresh}
                title="Refresh Markets"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")} />
              </Button>
            )}
            {onToggleCollapse && !activeLink && (
              <Button 
                variant="ghost" 
                size="icon" 
                className="h-7 w-7 text-muted-foreground hover:text-foreground cursor-pointer"
                onClick={onToggleCollapse}
                title="Collapse Market News"
              >
                <PanelRightClose className="h-4 w-4" />
              </Button>
            )}
            {activeLink && (
              <>
                <Button variant="outline" size="sm" onClick={() => { const safe = toSafeHttpUrl(activeLink); if (safe) window.open(safe, '_blank', 'noopener,noreferrer'); }} className="h-7 px-2 text-xs" title="Open in new tab">
                  <ExternalLink className="h-3 w-3" />
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setActiveLink(null)} className="h-7 px-2 text-xs">
                  <ArrowLeft className="h-3 w-3 mr-1" /> Close
                </Button>
              </>
            )}
          </div>
        </div>
        {!activeLink && (
          <div className="flex items-center gap-2">
            <Select value={filterPublisher} onValueChange={handlePublisherChange}>
               <SelectTrigger className="h-7 text-xs flex-1">
                 <SelectValue placeholder="Publisher" />
               </SelectTrigger>
               <SelectContent>
                 <SelectItem value="All">All Publishers</SelectItem>
                 {uniquePublishers.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
               </SelectContent>
            </Select>
            <Select value={sortBy} onValueChange={setSortBy}>
               <SelectTrigger className="h-7 text-xs w-[110px]">
                 <SelectValue placeholder="Sort" />
               </SelectTrigger>
               <SelectContent>
                 <SelectItem value="Default">Top Sources</SelectItem>
                 <SelectItem value="Newest">Newest First</SelectItem>
                 <SelectItem value="Oldest">Oldest First</SelectItem>
               </SelectContent>
            </Select>
          </div>
        )}
      </CardHeader>
      <CardContent className="p-0 flex-1 relative h-full min-h-[400px]">
        {activeLink ? (
          <div className="w-full h-full flex flex-col absolute inset-0 bg-background rounded-b-lg">
            <div className="p-3 bg-muted/40 border-b flex flex-col md:flex-row items-center justify-between gap-2 shrink-0">
              <span className="text-[11px] text-muted-foreground text-center md:text-left leading-normal">
                If the article below does not load, the publisher restricts display in frames.
              </span>
              <Button 
                size="sm" 
                onClick={() => window.open(activeLink, '_blank', 'noopener,noreferrer')}
                className="h-7 px-2.5 text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open in New Tab</span>
              </Button>
            </div>
            <iframe 
              src={toSafeHttpUrl(activeLink) || 'about:blank'} 
              className="w-full flex-1 border-none bg-white"
              title="News Article"
              sandbox="allow-scripts allow-popups allow-forms"
            />
          </div>
        ) : loading && news.length === 0 ? (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
            Loading news...
          </div>
        ) : (
          <ScrollArea className="h-full absolute inset-0">
            <div className="divide-y">
              {filteredNews.map((item) => {
                const date = new Date(item.providerPublishTime * 1000);
                const isToday = date.toDateString() === new Date().toDateString();
                const timeString = isToday 
                  ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                  : date.toLocaleDateString([], { month: 'short', day: 'numeric' });

                const safeLink = toSafeHttpUrl(item.link);
                return (
                  <button
                    key={item.uuid}
                    onClick={() => { if (safeLink) setActiveLink(safeLink); }}
                    className="w-full text-left block p-4 hover:bg-muted/50 transition-colors group"
                  >
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground font-medium uppercase tracking-wider mb-1.5">
                      <span className="text-primary/80 font-bold">{item.publisher}</span>
                      <div className="flex items-center gap-2">
                        <span>{timeString}</span>
                        {safeLink && (
                          <a 
                            href={safeLink} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="hover:text-primary transition-colors p-0.5 rounded hover:bg-muted"
                            title="Open directly in new tab"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="text-sm font-semibold leading-snug mb-1.5 line-clamp-2 group-hover:text-primary transition-colors">
                      {item.title}
                    </div>
                    {item.snippet && (
                      <div className="text-xs text-muted-foreground line-clamp-2 leading-relaxed" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(item.snippet.substring(0, 150) + (item.snippet.length > 150 ? '...' : '')) }} />
                    )}
                  </button>
                );
              })}
              {filteredNews.length === 0 && !loading && (
                <div className="p-4 text-center text-sm text-muted-foreground">
                  No news available.
                </div>
              )}
            </div>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  );
}
