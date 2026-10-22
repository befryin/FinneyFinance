import { Link, useLocation } from 'wouter';
import { ChevronRight, ChevronLeft, LogOut, Menu, X, Home, Search, Plus, PieChart, Landmark, Tag, Briefcase, ClipboardList, TrendingUp, BarChart, Cog, History, Eye, EyeOff, Sun, Moon, Rows3, PanelBottom } from 'lucide-react';
import React, { useState, Fragment } from 'react';
import { cn } from '@/lib/utils';
import { APP_NAME } from '@/config';
import { useAuth } from '@/contexts/AuthContext';
import { useAppSettings } from '../hooks/useFinanceData';
import { DEFAULT_MENU_CONFIG, type MenuItem, type MenuSection } from '../lib/defaultMenu';
import { getMdiIconPath } from '@/lib/mdiIcons';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { AuditTrailModal } from '@/components/AuditTrailModal';
import { CommandPalette } from '@/components/CommandPalette';
import { usePrivacy } from '@/contexts/PrivacyContext';
import { useDensity } from '@/contexts/DensityContext';
import { useMobileNavPreferences } from '@/hooks/useMobileNavPreferences';
import { useTheme } from 'next-themes';
import { Button } from '@/components/ui/button';

function MdiIcon({ name, className }: { name: string; className?: string }) {
  const path = getMdiIconPath(name);
  return (
    <svg viewBox="0 0 24 24" className={cn("h-4 w-4 shrink-0 fill-current", className)}>
      <path d={path} />
    </svg>
  );
}

export default function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isAuditOpen, setIsAuditOpen] = useState(false);
  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const { logout, user } = useAuth();
  const { isMasked, toggleMasking } = usePrivacy();
  const { density, toggleDensity, isCompact } = useDensity();
  const { hideLabels, toggleHideLabels } = useMobileNavPreferences();
  const { theme, setTheme } = useTheme();

  const appSettings = useAppSettings();
  const menuConfig = appSettings.data?.menuConfig || DEFAULT_MENU_CONFIG;

  const toggleSection = (section: string) => {
    setCollapsedSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  const renderNavGroup = (
    title: string,
    sectionKey: string,
    items: MenuItem[],
    isCollapsed: boolean,
    onItemClick?: () => void
  ) => {
    if (!items || items.length === 0) return null;

    return (
      <div key={sectionKey}>
        {!isCollapsed && (
          <button onClick={() => toggleSection(sectionKey)} className="w-full flex items-center justify-between px-3 mb-3 group">
            <span className="text-[11px] font-bold text-sidebar-foreground/40 uppercase tracking-widest whitespace-nowrap overflow-hidden group-hover:text-sidebar-foreground/70 transition-colors">{title}</span>
            <ChevronRight className={cn("h-3.5 w-3.5 text-sidebar-foreground/40 group-hover:text-sidebar-foreground/70 transition-transform", !collapsedSections[sectionKey] ? "rotate-90" : "")} />
          </button>
        )}
        <div className={cn("space-y-1 transition-all overflow-hidden", collapsedSections[sectionKey] && !isCollapsed ? "h-0 opacity-0" : "h-auto opacity-100")}>
          {items.map((item) => {
            const isExternal = !!item.openInNewTab;
            const linkHref = item.isCustom && !item.openInNewTab ? `/iframe/${item.id}` : item.path;
            const active = linkHref === '/' ? location === '/' : location.startsWith(linkHref);

            let accentColor = "bg-blue-500";
            let activeIconColor = "text-blue-500";
            let hoverIconColor = "group-hover:text-blue-400";
            if (sectionKey === 'investments') {
              accentColor = "bg-emerald-500";
              activeIconColor = "text-emerald-500";
              hoverIconColor = "group-hover:text-emerald-400";
            } else if (sectionKey === 'finances') {
              accentColor = "bg-purple-500";
              activeIconColor = "text-purple-500";
              hoverIconColor = "group-hover:text-purple-400";
            } else if (sectionKey === 'tools') {
              accentColor = "bg-amber-500";
              activeIconColor = "text-amber-500";
              hoverIconColor = "group-hover:text-amber-400";
            }

            const renderItemWithTooltip = (node: React.ReactNode, label: string) => {
              if (isCollapsed) {
                return (
                  <Tooltip key={item.id} delayDuration={0}>
                    <TooltipTrigger asChild>
                      {node}
                    </TooltipTrigger>
                    <TooltipContent side="right" sideOffset={16} className="font-semibold">
                      {label}
                    </TooltipContent>
                  </Tooltip>
                );
              }
              return <Fragment key={item.id}>{node}</Fragment>;
            };

            if (isExternal) {
              const link = (
                <a
                  href={item.url || item.path}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onItemClick}
                  className={cn(
                    'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-300 group relative overflow-hidden',
                    'text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/30'
                  )}
                >
                  <MdiIcon name={item.icon} className={cn("transition-colors", hoverIconColor)} />
                  {!isCollapsed && <span className="flex-1 relative z-10 whitespace-nowrap overflow-hidden">{item.label}</span>}
                </a>
              );
              return renderItemWithTooltip(link, item.label);
            }

            const link = (
              <Link
                href={linkHref}
                onClick={onItemClick}
                data-testid={`nav-${item.label.toLowerCase().replace(/\s+/g, '-')}`}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-300 group relative overflow-hidden',
                  active
                    ? 'text-sidebar-foreground bg-sidebar-accent/50 shadow-sm'
                    : 'text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/30'
                )}
              >
                {active && <div className={cn("absolute left-0 top-0 bottom-0 w-1 rounded-r-md", accentColor)} />}
                <MdiIcon name={item.icon} className={cn("transition-colors", active ? activeIconColor : hoverIconColor)} />
                {!isCollapsed && <span className="flex-1 relative z-10 whitespace-nowrap overflow-hidden">{item.label}</span>}
              </Link>
            );
            return renderItemWithTooltip(link, item.label);
          })}
        </div>
      </div>
    );
  };

  return (
    <TooltipProvider>
      <div className="flex flex-col md:flex-row h-screen overflow-hidden bg-background">
      {/* Mobile Top Bar */}
      <header className="md:hidden flex items-center justify-between px-4 h-16 border-b bg-sidebar border-sidebar-border/50 shrink-0 z-20 shadow-sm">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setIsMobileOpen(true)}
            className="p-1 rounded-md text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 transition-colors"
          >
            <Menu className="h-6 w-6" />
          </button>
          <Link href="/" className="flex items-center gap-2 cursor-pointer hover:opacity-90 transition-opacity">
            <div className="w-8 h-8 rounded-lg overflow-hidden border border-sidebar-border/50 bg-background flex items-center justify-center">
              <img src="/logo.png" alt="Finney" className="w-full h-full object-cover scale-[1.35]" />
            </div>
            <span className="text-sidebar-foreground font-extrabold text-xl tracking-tight">{APP_NAME}</span>
          </Link>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setIsCommandOpen(true)}
            className="h-8 w-8 flex items-center justify-center rounded-lg text-sidebar-foreground/75 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 active:scale-95 transition-all"
            title="Search or jump to (⌘K)"
            aria-label="Search or jump to"
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            onClick={toggleMasking}
            className="h-8 w-8 flex items-center justify-center rounded-lg text-sidebar-foreground/75 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 active:scale-95 transition-all"
            title={isMasked ? "Show Balances (⌘⇧P)" : "Privacy Mode (⌘⇧P)"}
            aria-label={isMasked ? "Show Balances" : "Privacy Mode"}
          >
            {isMasked ? <EyeOff className="h-4 w-4 text-amber-500" /> : <Eye className="h-4 w-4" />}
          </button>
          <button
            onClick={toggleDensity}
            className={cn(
              "h-8 w-8 flex items-center justify-center rounded-lg active:scale-95 transition-all",
              isCompact
                ? "text-white bg-sidebar-accent border border-sidebar-border/80"
                : "text-sidebar-foreground/75 hover:text-sidebar-foreground hover:bg-sidebar-accent/50"
            )}
            title={`Row Density: ${density === 'compact' ? 'Compact' : 'Standard'} (⌘⇧D)`}
            aria-label={`Row Density: ${density}`}
          >
            <Rows3 className={cn("h-4 w-4", isCompact && "text-white")} />
          </button>
          <button
            onClick={toggleHideLabels}
            className={cn(
              "h-8 w-8 flex items-center justify-center rounded-lg active:scale-95 transition-all",
              hideLabels
                ? "text-white bg-sidebar-accent border border-sidebar-border/80"
                : "text-sidebar-foreground/75 hover:text-sidebar-foreground hover:bg-sidebar-accent/50"
            )}
            title={hideLabels ? "Toolbar Icon-Only Mode Active" : "Switch Toolbar to Icon-Only"}
            aria-label="Toggle Toolbar Icon-Only Mode"
          >
            <PanelBottom className={cn("h-4 w-4", hideLabels && "text-white")} />
          </button>
          <button
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="h-8 w-8 flex items-center justify-center rounded-lg text-sidebar-foreground/75 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 active:scale-95 transition-all"
            title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
            aria-label="Switch Theme"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-blue-400" />}
          </button>
          <span className="text-xs font-semibold text-sidebar-foreground/60 ml-0.5 truncate max-w-[80px]">
            {user?.username}
          </span>
        </div>
      </header>

      {/* Mobile Sidebar Slide-over Drawer */}
      {isMobileOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity duration-300"
            onClick={() => setIsMobileOpen(false)}
          />

          {/* Drawer Sidebar */}
          <aside className="relative flex flex-col w-64 max-w-[80vw] h-full bg-sidebar border-r border-sidebar-border shadow-2xl z-10 transition-transform duration-300">
            <div className="p-4 border-b border-sidebar-border/50 h-[72px] flex items-center justify-between">
              <Link href="/" onClick={() => setIsMobileOpen(false)} className="flex items-center gap-2 cursor-pointer hover:opacity-90 transition-opacity">
                <div className="w-9 h-9 rounded-xl overflow-hidden shadow bg-background flex items-center justify-center">
                  <img src="/logo.png" alt="Finney" className="w-full h-full object-cover scale-[1.35]" />
                </div>
                <span className="text-sidebar-foreground font-extrabold text-[22px] tracking-tight">{APP_NAME}</span>
              </Link>
              <button
                onClick={() => setIsMobileOpen(false)}
                className="p-1.5 rounded-md hover:bg-sidebar-accent/55 text-sidebar-foreground/60 hover:text-sidebar-foreground transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-6 space-y-6 overflow-y-auto hover-scrollbar overflow-x-hidden">
              {menuConfig.map((section: any) =>
                renderNavGroup(section.title, section.id, section.items || [], false, () => setIsMobileOpen(false))
              )}
            </nav>
            <div className="px-4 py-4 border-t border-sidebar-border/50 bg-sidebar-accent/10 flex flex-col gap-2">
              <button
                onClick={() => {
                  setIsCommandOpen(true);
                  setIsMobileOpen(false);
                }}
                className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/30"
              >
                <Search className="h-4 w-4 shrink-0" />
                <span>Search or jump to...</span>
              </button>
              <button
                onClick={() => toggleMasking()}
                className="flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/30"
              >
                <div className="flex items-center gap-3">
                  {isMasked ? <EyeOff className="h-4 w-4 text-amber-500 shrink-0" /> : <Eye className="h-4 w-4 shrink-0" />}
                  <span>{isMasked ? "Show Balances" : "Privacy Mode"}</span>
                </div>
                <span className="text-[10px] font-mono text-sidebar-foreground/50">⌘⇧P</span>
              </button>
              <button
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/30"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400 shrink-0" /> : <Moon className="h-4 w-4 text-blue-400 shrink-0" />}
                <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
              </button>
              <button
                onClick={() => {
                  setIsAuditOpen(true);
                  setIsMobileOpen(false);
                }}
                className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/30"
              >
                <History className="h-4 w-4 shrink-0" />
                <span>Activity & Audit</span>
              </button>
              <button
                onClick={() => {
                  logout();
                  setIsMobileOpen(false);
                }}
                className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-rose-500 hover:bg-rose-500/10"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                <span>Log Out</span>
              </button>
              <div className="flex flex-col items-center justify-center px-2 gap-0.5 pt-1">
                <span className="text-sidebar-foreground/60 text-xs font-medium">{user?.username}</span>
                <span className="text-sidebar-foreground/40 text-[10px] font-mono">v{__APP_VERSION__}</span>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className={cn("hidden md:flex flex-shrink-0 flex-col bg-sidebar border-r border-sidebar-border shadow-[4px_0_24px_-12px_rgba(0,0,0,0.1)] z-10 transition-all duration-300", isSidebarCollapsed ? "w-20" : "w-64")}>
        <div className={cn("py-5 border-b border-sidebar-border/50 h-[72px] flex items-center transition-all duration-300", isSidebarCollapsed ? "px-4" : "px-6")}>
          <div className="flex items-center gap-2 w-full">
            <Link href="/" className="flex items-center gap-2 cursor-pointer hover:opacity-90 transition-opacity">
              <div className="w-[52px] h-[52px] rounded-xl shrink-0 overflow-hidden shadow-lg border-2 border-sidebar-border/50 bg-background flex items-center justify-center">
                <img src="/logo.png" alt="Finney" className="w-full h-full object-cover scale-[1.35]" />
              </div>
              {!isSidebarCollapsed && (
                <div className="whitespace-nowrap overflow-hidden transition-all duration-300 ml-1">
                  <span className="text-sidebar-foreground font-extrabold text-[32px] tracking-tight leading-none block">{APP_NAME}</span>
                </div>
              )}
            </Link>
            <button
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              className="ml-auto flex items-center justify-center w-6 h-6 rounded-md hover:bg-sidebar-accent/50 text-sidebar-foreground/60 hover:text-sidebar-foreground transition-colors cursor-pointer"
            >
              {isSidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Desktop Omnibox / Search Trigger */}
        <div className={cn("pt-3 pb-2 border-b border-sidebar-border/30", isSidebarCollapsed ? "px-2 flex justify-center" : "px-3")}>
          {isSidebarCollapsed ? (
            <Tooltip delayDuration={0}>
              <TooltipTrigger asChild>
                <button
                  onClick={() => setIsCommandOpen(true)}
                  className="w-10 h-10 flex items-center justify-center rounded-lg bg-sidebar-accent/30 hover:bg-sidebar-accent/60 border border-sidebar-border/60 text-sidebar-foreground/70 transition-all cursor-pointer"
                >
                  <Search className="h-4 w-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={16} className="font-semibold">
                Search or jump to (⌘K)
              </TooltipContent>
            </Tooltip>
          ) : (
            <button
              onClick={() => setIsCommandOpen(true)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-sidebar-accent/30 hover:bg-sidebar-accent/60 border border-sidebar-border/60 text-xs text-sidebar-foreground/70 transition-all shadow-xs group cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Search className="h-3.5 w-3.5 group-hover:text-primary transition-colors" />
                <span>Search or jump to...</span>
              </span>
              <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-sidebar-border/60 text-sidebar-foreground/80">⌘K</kbd>
            </button>
          )}
        </div>

        <nav className="flex-1 px-3 py-6 space-y-8 overflow-y-auto hover-scrollbar overflow-x-hidden">
          {menuConfig.map((section: any) =>
            renderNavGroup(section.title, section.id, section.items || [], isSidebarCollapsed)
          )}
        </nav>
        <div className="px-3 py-3 border-t border-sidebar-border/50 bg-sidebar-accent/10 flex flex-col gap-1.5">
          {isSidebarCollapsed ? (
            <>
              <Tooltip delayDuration={0}>
                <TooltipTrigger asChild>
                  <button
                    onClick={toggleMasking}
                    className="flex items-center justify-center px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 cursor-pointer"
                  >
                    {isMasked ? <EyeOff className="h-4 w-4 text-amber-500 shrink-0" /> : <Eye className="h-4 w-4 shrink-0" />}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={16} className="font-semibold">
                  {isMasked ? "Show Balances (⌘⇧P)" : "Privacy Mode (⌘⇧P)"}
                </TooltipContent>
              </Tooltip>
              <Tooltip delayDuration={0}>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                    className="flex items-center justify-center px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 cursor-pointer"
                  >
                    {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400 shrink-0" /> : <Moon className="h-4 w-4 text-blue-400 shrink-0" />}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={16} className="font-semibold">
                  Toggle {theme === 'dark' ? 'Light' : 'Dark'} Mode
                </TooltipContent>
              </Tooltip>
              <Tooltip delayDuration={0}>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => setIsAuditOpen(true)}
                    className="flex items-center justify-center px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 cursor-pointer"
                  >
                    <History className="h-4 w-4 shrink-0" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={16} className="font-semibold">
                  Activity & Audit Trail
                </TooltipContent>
              </Tooltip>
              <Tooltip delayDuration={0}>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => logout()}
                    className="flex items-center justify-center px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <LogOut className="h-4 w-4 shrink-0" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={16} className="font-semibold">
                  Log Out
                </TooltipContent>
              </Tooltip>
            </>
          ) : (
            <>
              <button
                onClick={toggleMasking}
                className="flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  {isMasked ? <EyeOff className="h-4 w-4 text-amber-500 shrink-0" /> : <Eye className="h-4 w-4 shrink-0" />}
                  <span>{isMasked ? "Show Balances" : "Privacy Mode"}</span>
                </div>
                <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sidebar-border/40 text-sidebar-foreground/60">⌘⇧P</kbd>
              </button>
              <button
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                className="flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400 shrink-0" /> : <Moon className="h-4 w-4 text-blue-400 shrink-0" />}
                  <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
                </div>
              </button>
              <button
                onClick={() => setIsAuditOpen(true)}
                className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 cursor-pointer"
              >
                <History className="h-4 w-4 shrink-0" />
                <span>Activity & Audit</span>
              </button>
              <button
                onClick={() => logout()}
                className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                <span>Log Out</span>
              </button>
            </>
          )}
          {!isSidebarCollapsed && (
            <div className="flex flex-col items-center justify-center px-2 pt-1 gap-0.5">
              <span className="text-sidebar-foreground/60 text-xs font-medium">{user?.username}</span>
              <span className="text-sidebar-foreground/40 text-[10px] font-mono">v{__APP_VERSION__}</span>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Desktop Top Header Bar with Prominent Privacy & Omnibox */}
        <header className="hidden md:flex items-center justify-between px-6 h-14 border-b border-border/50 bg-background/95 backdrop-blur-md shrink-0 z-20">
          <div className="flex items-center gap-3">
            {/* Omnibox Command Palette Button */}
            <button
              onClick={() => setIsCommandOpen(true)}
              className="flex items-center gap-3 px-3 py-1.5 rounded-lg bg-muted/40 hover:bg-muted/70 border border-border/60 text-xs text-muted-foreground hover:text-foreground transition-all shadow-2xs group cursor-pointer w-64 lg:w-80"
            >
              <Search className="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
              <span className="flex-1 text-left">Search or jump to...</span>
              <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-background border border-border/70 text-foreground/80 shadow-2xs">⌘K</kbd>
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Prominent Privacy Mode Discretion Toggle */}
            <button
              onClick={toggleMasking}
              className={cn(
                "h-8 w-8 flex items-center justify-center rounded-lg transition-all cursor-pointer border shadow-2xs",
                isMasked
                  ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/25"
                  : "text-muted-foreground hover:text-foreground border-border/50 hover:bg-muted/50"
              )}
              title={isMasked ? "Show Balances (⌘⇧P)" : "Privacy Discretion Mode (⌘⇧P)"}
              aria-label="Toggle Privacy Mode"
            >
              {isMasked ? <EyeOff className="h-4 w-4 text-amber-500" /> : <Eye className="h-4 w-4" />}
            </button>

            {/* Global Table Density Toggle */}
            <button
              onClick={toggleDensity}
              className={cn(
                "h-8 w-8 flex items-center justify-center rounded-lg transition-all cursor-pointer border shadow-2xs",
                isCompact
                  ? "bg-primary/15 text-primary border-primary/30 hover:bg-primary/20"
                  : "text-muted-foreground hover:text-foreground border-border/50 hover:bg-muted/50"
              )}
              title={`Table Density: ${density === 'compact' ? 'Compact (28px)' : 'Standard (44px)'} (⌘⇧D)`}
              aria-label="Toggle Table Density"
            >
              <Rows3 className={cn("h-4 w-4", isCompact && "text-primary")} />
            </button>

            {/* Toolbar Icon-Only Mode Toggle */}
            <button
              onClick={toggleHideLabels}
              className={cn(
                "h-8 w-8 flex items-center justify-center rounded-lg transition-all cursor-pointer border shadow-2xs",
                hideLabels
                  ? "bg-primary/15 text-primary border-primary/30 hover:bg-primary/20"
                  : "text-muted-foreground hover:text-foreground border-border/50 hover:bg-muted/50"
              )}
              title={hideLabels ? "Toolbar Icon-Only Mode (Active)" : "Switch Toolbar to Icon-Only"}
              aria-label="Toggle Toolbar Icon-Only Mode"
            >
              <PanelBottom className={cn("h-4 w-4", hideLabels && "text-primary")} />
            </button>

            {/* Dark / Light Mode Toggle */}
            <button
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors border border-transparent hover:border-border/50 cursor-pointer"
              title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
              aria-label="Toggle Theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-blue-400" />}
            </button>

            {/* Audit Trail Modal Trigger */}
            <button
              onClick={() => setIsAuditOpen(true)}
              className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors border border-transparent hover:border-border/50 cursor-pointer"
              title="Activity & Audit Trail"
              aria-label="Open Audit Trail"
            >
              <History className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className={cn("flex-1 flex flex-col min-h-0 overflow-y-auto bg-background/50 md:pb-0", hideLabels ? "pb-20" : "pb-24")}>
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      {user && (
        <div className={cn(
          "md:hidden fixed bottom-4 left-4 right-4 rounded-2xl bg-sidebar/90 backdrop-blur-md border border-sidebar-border/50 shadow-lg flex items-center justify-around z-30 px-3 pb-safe transition-all duration-300",
          hideLabels ? "h-13.5 py-1" : "h-16"
        )}>
          {(() => {
            // Shortcut options metadata mapping
            const SHORTCUT_METADATA: Record<string, { label: string; path: string; icon: any; color: string }> = {
              'home': { label: 'Home', path: '/', icon: Home, color: 'text-blue-500' },
              'ledger-add': { label: 'Add Tx', path: '/ledger?add=true', icon: Plus, color: 'text-emerald-500' },
              'ledger-search': { label: 'Search', path: '/ledger?search=true', icon: Search, color: 'text-purple-500' },
              'expense-reports': { label: 'Reports', path: '/expense-reports', icon: PieChart, color: 'text-purple-500' },
              'banking': { label: 'Accounts', path: '/banking', icon: Landmark, color: 'text-purple-500' },
              'categories': { label: 'Categories', path: '/categories', icon: Tag, color: 'text-purple-500' },
              'portfolios': { label: 'Portfolios', path: '/portfolios', icon: Briefcase, color: 'text-emerald-500' },
              'holdings': { label: 'Holdings', path: '/holdings', icon: ClipboardList, color: 'text-emerald-500' },
              'inv-dashboard': { label: 'Investments', path: '/investments', icon: TrendingUp, color: 'text-emerald-500' },
              'inv-reports': { label: 'Inv Reports', path: '/reports', icon: BarChart, color: 'text-emerald-500' },
              'settings': { label: 'Settings', path: '/settings', icon: Cog, color: 'text-amber-500' },
            };

            const savedShortcuts = localStorage.getItem(`finney_${user?.id}_bottom_bar_shortcuts`);
            const shortcutsList: string[] = savedShortcuts 
              ? (() => { try { return JSON.parse(savedShortcuts); } catch(e) { return ['home', 'ledger-add', 'ledger-search', 'expense-reports']; } })()
              : (appSettings.data?.bottomBarShortcuts 
                  ? (() => { try { return typeof appSettings.data.bottomBarShortcuts === 'string' ? JSON.parse(appSettings.data.bottomBarShortcuts) : appSettings.data.bottomBarShortcuts; } catch(e) { return ['home', 'ledger-add', 'ledger-search', 'expense-reports']; } })()
                  : ['home', 'ledger-add', 'ledger-search', 'expense-reports']);

            const activeShortcuts = Array.isArray(shortcutsList) && shortcutsList.length >= 3 && shortcutsList.length <= 5 
              ? shortcutsList 
              : ['home', 'ledger-add', 'ledger-search', 'expense-reports'];

            const isShortcutActive = (id: string, path: string) => {
              const currentSearch = window.location.search;
              if (id === 'ledger-add') {
                return location === '/ledger' && currentSearch.includes('add');
              }
              if (id === 'ledger-search') {
                return location === '/ledger' && !currentSearch.includes('add');
              }
              return location === path;
            };

            return activeShortcuts.map((id) => {
              const item = SHORTCUT_METADATA[id];
              if (!item) return null;
              
              const active = isShortcutActive(id, item.path);
              const Icon = item.icon;
              
              const isAddTx = id === 'ledger-add';
              
              if (isAddTx) {
                return (
                  <Link
                    key={id}
                    href={item.path}
                    title={item.label}
                    aria-label={item.label}
                    className={cn(
                      "flex flex-col items-center justify-center relative transform active:scale-95 transition-all duration-200",
                      hideLabels ? "-top-2" : "-top-3.5"
                    )}
                  >
                    <div className={cn(
                      "rounded-full flex items-center justify-center text-white shadow-md border-2 transition-all duration-200",
                      hideLabels ? "w-11 h-11" : "w-12 h-12",
                      active 
                        ? "bg-gradient-to-tr from-emerald-500 to-teal-600 border-emerald-400 shadow-emerald-500/30 scale-105" 
                        : "bg-gradient-to-tr from-blue-600 to-indigo-600 border-sidebar shadow-blue-500/20"
                    )}>
                      <Plus className={cn("animate-pulse", hideLabels ? "h-5 w-5" : "h-6 w-6")} style={{ animationDuration: '3s' }} />
                    </div>
                    {!hideLabels && (
                      <span className="text-[9px] font-bold tracking-tight mt-0.5 text-sidebar-foreground/60">{item.label}</span>
                    )}
                  </Link>
                );
              }

              return (
                <Link
                  key={id}
                  href={item.path}
                  title={item.label}
                  aria-label={item.label}
                  className={cn(
                    "flex flex-col items-center justify-center flex-1 transition-all duration-200 active:scale-95",
                    hideLabels ? "py-1 gap-0" : "py-1 gap-1",
                    active 
                      ? cn(item.color, "font-semibold scale-105") 
                      : "text-sidebar-foreground/60 hover:text-sidebar-foreground"
                  )}
                >
                  <Icon className={cn("transition-transform", hideLabels ? "h-5.5 w-5.5" : "h-5 w-5")} />
                  {!hideLabels && (
                    <span className="text-[9px] font-medium tracking-tight truncate max-w-[64px] text-center">{item.label}</span>
                  )}
                  {hideLabels && active && (
                    <span className="w-1 h-1 rounded-full bg-current mt-0.5" />
                  )}
                </Link>
              );
            });
          })()}
        </div>
      )}

      <AuditTrailModal open={isAuditOpen} onOpenChange={setIsAuditOpen} />
      <CommandPalette open={isCommandOpen} onOpenChange={setIsCommandOpen} onOpenAuditTrail={() => setIsAuditOpen(true)} />
    </div>
    </TooltipProvider>
  );
}
