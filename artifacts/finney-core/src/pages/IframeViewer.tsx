import { useParams } from 'wouter';
import { useAppSettings } from '@/hooks/useFinanceData';
import { DEFAULT_MENU_CONFIG } from '@/lib/defaultMenu';
import { Button } from '@/components/ui/button';
import { ExternalLink } from 'lucide-react';

export default function IframeViewer() {
  const { itemId } = useParams<{ itemId: string }>();
  const appSettings = useAppSettings();
  const menuConfig = appSettings.data?.menuConfig || DEFAULT_MENU_CONFIG;

  // find custom item in sections
  let customItem: any = null;
  if (Array.isArray(menuConfig)) {
    for (const section of menuConfig) {
      if (Array.isArray(section.items)) {
        customItem = section.items.find((item: any) => item.id === itemId && item.isCustom);
        if (customItem) break;
      }
    }
  }

  if (!customItem) {
    return (
      <div className="flex flex-col items-center justify-center h-[calc(100vh-6rem)] p-4">
        <h2 className="text-xl font-bold mb-2">Custom page not found</h2>
        <p className="text-muted-foreground text-sm">The requested custom menu item could not be loaded.</p>
      </div>
    );
  }

  const handleOpenNewTab = () => {
    if (customItem.url) {
      window.open(customItem.url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="w-full h-[calc(100vh-4.5rem)] md:h-[calc(100vh-0.5rem)] flex flex-col bg-background">
      {/* Title bar showing custom page name and URL */}
      <div className="border-b px-4 py-2.5 flex items-center justify-between bg-card text-card-foreground shrink-0 shadow-xs">
        <div className="flex flex-col min-w-0">
          <h1 className="font-semibold text-sm truncate">{customItem.label}</h1>
          <span className="text-[10px] text-muted-foreground font-mono truncate max-w-xs md:max-w-md">{customItem.url}</span>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleOpenNewTab}
          className="h-8 text-xs flex items-center gap-1.5 shrink-0"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>Open in New Tab</span>
        </Button>
      </div>
      
      {/* Sandbox/Best practice loaded iframe */}
      <div className="flex-1 w-full bg-white relative overflow-hidden">
        <iframe
          src={customItem.url}
          className="w-full h-full border-none absolute inset-0"
          title={customItem.label}
          sandbox="allow-same-origin allow-scripts allow-popups allow-forms allow-downloads"
        />
      </div>
    </div>
  );
}
