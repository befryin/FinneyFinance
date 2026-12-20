import { useState, useEffect, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { GripVertical, Trash2, Plus, Save } from 'lucide-react';

export const defaultRssFeeds = [
  { url: 'https://feeds.a.dj.com/rss/RSSMarketsMain.xml', publisher: 'WSJ' },
  { url: 'https://www.ft.com/markets?format=rss', publisher: 'FT' },
  { url: 'https://rss.nytimes.com/services/xml/rss/nyt/Business.xml', publisher: 'NYT' },
  { url: 'https://www.theglobeandmail.com/arc/outboundfeeds/rss/category/business/', publisher: 'The Globe and Mail' },
  { url: 'https://www.economist.com/finance-and-economics/rss.xml', publisher: 'Economist' },
  { url: 'https://www.scmp.com/rss/91/feed', publisher: 'South China Morning Post' }
];

type FeedWithKey = { _uid: string; url: string; publisher: string };

function withKeys(feeds: { url: string; publisher: string }[]): FeedWithKey[] {
  return feeds.map((f) => ({
    _uid: (f as any)._uid || crypto.randomUUID(),
    url: f.url || '',
    publisher: f.publisher || '',
  }));
}

function stripKeys(feeds: FeedWithKey[]): { url: string; publisher: string }[] {
  return feeds.map(({ url, publisher }) => ({ url, publisher }));
}

export function RssFeedSettings({ appSettingsState, setAppSettingsState, saveSettings }: any) {
  const initialFeeds = appSettingsState.rssFeeds || defaultRssFeeds;
  const [localFeeds, setLocalFeeds] = useState<FeedWithKey[]>(() => withKeys(initialFeeds));
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  useEffect(() => {
    if (appSettingsState.rssFeeds) {
      setLocalFeeds(withKeys(appSettingsState.rssFeeds));
    }
  }, [appSettingsState.rssFeeds]);

  const cleanLocalFeeds = useMemo(() => stripKeys(localFeeds), [localFeeds]);

  const saveToGlobal = () => {
    setAppSettingsState({ ...appSettingsState, rssFeeds: cleanLocalFeeds });
    saveSettings({ rssFeeds: cleanLocalFeeds });
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/html', e.currentTarget.parentNode?.toString() || '');
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;

    setLocalFeeds((prev) => {
      const next = [...prev];
      const [draggedItem] = next.splice(draggedIndex, 1);
      if (draggedItem) next.splice(index, 0, draggedItem);
      return next;
    });
    setDraggedIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
  };

  const updateFeed = (index: number, field: 'url' | 'publisher', value: string) => {
    setLocalFeeds((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
    );
  };

  const removeFeed = (index: number) => {
    setLocalFeeds((prev) => prev.filter((_, i) => i !== index));
  };

  const addFeed = () => {
    setLocalFeeds((prev) => [{ _uid: crypto.randomUUID(), url: '', publisher: 'New Feed' }, ...prev]);
  };

  const resetFeeds = () => {
    setLocalFeeds(withKeys(defaultRssFeeds));
  };

  const hasChanges = JSON.stringify(cleanLocalFeeds) !== JSON.stringify(appSettingsState.rssFeeds || defaultRssFeeds);

  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-center justify-between">
        <CardTitle className="text-base">Newsfeed Sources (RSS)</CardTitle>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={resetFeeds}>Reset Defaults</Button>
          <Button variant="outline" size="sm" onClick={addFeed}><Plus className="h-4 w-4 mr-1" /> Add Feed</Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground mb-4">
          Drag and drop to reorder. The news fetcher will try to load these feeds in parallel. Be sure to click "Update Newsfeed" when you are done.
        </p>
        <div className="space-y-2 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
          {localFeeds.map((feed, index) => (
            <div
              key={feed._uid}
              className={`flex items-center gap-3 p-3 bg-muted/30 border rounded-md transition-colors ${draggedIndex === index ? 'opacity-50' : 'opacity-100'}`}
              draggable
              onDragStart={(e) => handleDragStart(e, index)}
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, index)}
              onDragEnd={handleDragEnd}
            >
              <div className="cursor-grab hover:text-primary active:cursor-grabbing text-muted-foreground p-1 flex flex-col items-center">
                <GripVertical className="h-5 w-5 mb-1" />
                <div className="flex flex-col gap-1">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => {
                      setLocalFeeds((prev) => {
                        const next = [...prev];
                        [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
                        return next;
                      });
                    }}
                    className="text-muted-foreground hover:text-primary disabled:opacity-30"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    disabled={index === localFeeds.length - 1}
                    onClick={() => {
                      setLocalFeeds((prev) => {
                        const next = [...prev];
                        [next[index], next[index + 1]] = [next[index + 1]!, next[index]!];
                        return next;
                      });
                    }}
                    className="text-muted-foreground hover:text-primary disabled:opacity-30"
                  >
                    ▼
                  </button>
                </div>
              </div>
              <div className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Publisher</Label>
                  <Input
                    className="h-8 text-sm"
                    value={feed.publisher}
                    onChange={(e) => updateFeed(index, 'publisher', e.target.value)}
                  />
                </div>
                <div className="space-y-1 md:col-span-2">
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">RSS URL</Label>
                  <Input
                    className="h-8 text-sm font-mono"
                    value={feed.url}
                    onChange={(e) => updateFeed(index, 'url', e.target.value)}
                  />
                </div>
              </div>
              <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => removeFeed(index)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          {localFeeds.length === 0 && (
            <div className="text-center py-4 text-sm text-muted-foreground">No RSS feeds configured.</div>
          )}
        </div>
      </CardContent>
      <CardFooter className="flex justify-end pt-2 border-t mt-4 bg-muted/10">
        <Button variant={hasChanges ? "default" : "secondary"} disabled={!hasChanges} onClick={saveToGlobal} className="w-full sm:w-auto">
          <Save className="h-4 w-4 mr-2" /> {hasChanges ? 'Update Newsfeed' : 'Saved'}
        </Button>
      </CardFooter>
    </Card>
  );
}
