import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Newspaper, ArrowLeft, ExternalLink } from 'lucide-react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export type NewsItem = {
  uuid: string;
  title: string;
  publisher: string;
  link: string;
  providerPublishTime: number;
  snippet?: string;
};

export function MarketNews({ refreshTrigger = 0 }: { refreshTrigger?: number }) {
  const [news, setNews] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastFetched, setLastFetched] = useState<Date | null>(null);
  const [activeLink, setActiveLink] = useState<string | null>(null);
  const [filterPublisher, setFilterPublisher] = useState<string>('All');
  const [sortBy, setSortBy] = useState<string>('Default');

  useEffect(() => {
    async function fetchNews() {
      try {
        const appSettingsString = localStorage.getItem('finney_app_settings');
        const appSettings = appSettingsString ? JSON.parse(appSettingsString) : {};
        const customFeeds = appSettings.rssFeeds;

        const query = new URLSearchParams();
        if (refreshTrigger > 0) query.append('refresh', 'true');
        if (customFeeds && Array.isArray(customFeeds)) {
          query.append('feeds', JSON.stringify(customFeeds));
        }

        const url = `/api/markets/news?${query.toString()}`;
        const res = await fetch(url);
        const data = await res.json();
        setNews(data.news || []);
        setLastFetched(new Date());
      } catch (err) {
        console.error('Failed to fetch market news', err);
      } finally {
        setLoading(false);
      }
    }
    fetchNews();
    // Auto-refresh every 30 minutes (aligns with server cache TTL)
    const interval = setInterval(fetchNews, 30 * 60 * 1000);
    return () => clearInterval(interval);
  }, [refreshTrigger]);

  const uniquePublishers = Array.from(new Set(news.map(n => n.publisher))).filter(Boolean).sort();

  let filteredNews = [...news];
  if (filterPublisher !== 'All') {
    filteredNews = filteredNews.filter(n => n.publisher === filterPublisher);
  }
  
  if (sortBy === 'Newest') {
    filteredNews.sort((a, b) => b.providerPublishTime - a.providerPublishTime);
  } else if (sortBy === 'Oldest') {
    filteredNews.sort((a, b) => a.providerPublishTime - b.providerPublishTime);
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
          {activeLink && (
            <div className="flex gap-1">
              <Button variant="outline" size="sm" onClick={() => window.open(activeLink, '_blank')} className="h-7 px-2 text-xs" title="Open in new tab">
                <ExternalLink className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setActiveLink(null)} className="h-7 px-2 text-xs">
                <ArrowLeft className="h-3 w-3 mr-1" /> Close
              </Button>
            </div>
          )}
        </div>
        {!activeLink && (
          <div className="flex items-center gap-2">
            <Select value={filterPublisher} onValueChange={setFilterPublisher}>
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
          <iframe 
            src={activeLink} 
            className="w-full h-full absolute inset-0 border-none bg-white rounded-b-lg"
            title="News Article"
            sandbox="allow-same-origin allow-scripts allow-popups allow-forms"
          />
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

                return (
                  <button
                    key={item.uuid}
                    onClick={() => setActiveLink(item.link)}
                    className="w-full text-left block p-4 hover:bg-muted/50 transition-colors group"
                  >
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground font-medium uppercase tracking-wider mb-1.5">
                      <span className="text-primary/80 font-bold">{item.publisher}</span>
                      <span>{timeString}</span>
                    </div>
                    <div className="text-sm font-semibold leading-snug mb-1.5 line-clamp-2 group-hover:text-primary transition-colors">
                      {item.title}
                    </div>
                    {item.snippet && (
                      <div className="text-xs text-muted-foreground line-clamp-2 leading-relaxed" dangerouslySetInnerHTML={{ __html: item.snippet.substring(0, 150) + (item.snippet.length > 150 ? '...' : '') }} />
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
