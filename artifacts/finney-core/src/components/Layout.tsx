import { Link, useLocation } from 'wouter';
import {
  LayoutDashboard, Briefcase, TrendingUp, List, Upload, Download,
  PieChart, BarChart3, Wallet, Settings, ChevronRight, ChevronLeft, Calculator,
  Landmark, ReceiptText, Tags, LogOut, LayoutGrid, DollarSign, ClipboardList
} from 'lucide-react';
// Version is injected via Vite define
import { useState, useEffect } from 'react';
import { cn } from '@/lib/utils';
import { APP_NAME } from '@/config';
import { useAuth } from '@/contexts/AuthContext';

const OVERVIEW_NAV_ITEMS = [
  { path: '/', label: 'Overview', icon: LayoutDashboard },
];

const INVESTMENT_NAV_ITEMS = [
  { path: '/investments', label: 'Dashboard', icon: DollarSign },
  { path: '/portfolios', label: 'Portfolios', icon: Briefcase },
  { path: '/holdings', label: 'Holdings', icon: ClipboardList },
  { path: '/transactions', label: 'Transactions', icon: List },
  { path: '/tax-breakdown', label: 'Tax Breakdown', icon: PieChart },
  { path: '/reports', label: 'Reports', icon: BarChart3 },
  { path: '/contributions', label: 'Contributions', icon: Wallet },
  { path: '/sell-calculator', label: 'Sell Calculator', icon: Calculator },
];

const FINANCE_NAV_ITEMS = [
  { path: '/banking', label: 'Bank Accounts', icon: Landmark },
  { path: '/ledger', label: 'Ledger', icon: ReceiptText },
  { path: '/categories', label: 'Categories', icon: Tags },
  { path: '/expense-reports', label: 'Spending Reports', icon: PieChart },
];

const TOOLS_NAV_ITEMS = [
  { path: '/import-expenses', label: 'Import Expenses', icon: Upload },
  { path: '/export-expenses', label: 'Export Expenses', icon: Download },
  { path: '/import', label: 'Import Investments', icon: Upload },
  { path: '/export', label: 'Export Investments', icon: Download },
  { path: '/settings', label: 'Settings', icon: Settings },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const { logout, user } = useAuth();

  const toggleSection = (section: string) => {
    setCollapsedSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <aside className={cn("flex-shrink-0 flex flex-col bg-sidebar border-r border-sidebar-border shadow-[4px_0_24px_-12px_rgba(0,0,0,0.1)] z-10 transition-all duration-300", isSidebarCollapsed ? "w-20" : "w-64")}>
        <div className={cn("py-5 border-b border-sidebar-border/50 h-[72px] flex items-center transition-all duration-300", isSidebarCollapsed ? "px-4" : "px-6")}>
          <div className="flex items-center gap-2">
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
              className="ml-auto flex items-center justify-center w-6 h-6 rounded-md hover:bg-sidebar-accent/50 text-sidebar-foreground/60 hover:text-sidebar-foreground transition-colors"
            >
              {isSidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <nav className="flex-1 px-3 py-6 space-y-8 overflow-y-auto hover-scrollbar overflow-x-hidden">
          <div>
            {!isSidebarCollapsed && (
              <button onClick={() => toggleSection('overview')} className="w-full flex items-center justify-between px-3 mb-3 group">
                <span className="text-[11px] font-bold text-sidebar-foreground/40 uppercase tracking-widest whitespace-nowrap overflow-hidden group-hover:text-sidebar-foreground/70 transition-colors">Overview</span>
                <ChevronRight className={cn("h-3.5 w-3.5 text-sidebar-foreground/40 group-hover:text-sidebar-foreground/70 transition-transform", !collapsedSections['overview'] ? "rotate-90" : "")} />
              </button>
            )}
            <div className={cn("space-y-1 transition-all overflow-hidden", collapsedSections['overview'] && !isSidebarCollapsed ? "h-0 opacity-0" : "h-auto opacity-100")}>
              {OVERVIEW_NAV_ITEMS.map(({ path, label, icon: Icon }) => {
                const active = location === '/';
                return (
                  <Link
                    key={path}
                    href={path}
                    data-testid={`nav-${label.toLowerCase().replace(/\s+/g, '-')}`}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-300 group relative overflow-hidden',
                      active
                        ? 'text-sidebar-foreground bg-sidebar-accent/50 shadow-sm'
                        : 'text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/30'
                    )}
                  >
                    {active && <div className="absolute left-0 top-0 bottom-0 w-1 bg-blue-500 rounded-r-md" />}
                    <Icon className={cn("h-4 w-4 shrink-0 transition-colors", active ? "text-blue-500" : "group-hover:text-blue-400")} />
                    {!isSidebarCollapsed && <span className="flex-1 relative z-10 whitespace-nowrap overflow-hidden">{label}</span>}
                  </Link>
                );
              })}
            </div>
          </div>
          
          <div>
            {!isSidebarCollapsed && (
              <button onClick={() => toggleSection('investments')} className="w-full flex items-center justify-between px-3 mb-3 group">
                <span className="text-[11px] font-bold text-sidebar-foreground/40 uppercase tracking-widest whitespace-nowrap overflow-hidden group-hover:text-sidebar-foreground/70 transition-colors">Investments</span>
                <ChevronRight className={cn("h-3.5 w-3.5 text-sidebar-foreground/40 group-hover:text-sidebar-foreground/70 transition-transform", !collapsedSections['investments'] ? "rotate-90" : "")} />
              </button>
            )}
            <div className={cn("space-y-1 transition-all overflow-hidden", collapsedSections['investments'] && !isSidebarCollapsed ? "h-0 opacity-0" : "h-auto opacity-100")}>
              {INVESTMENT_NAV_ITEMS.map(({ path, label, icon: Icon }) => {
                const active = location.startsWith(path);
                return (
                  <Link
                    key={path}
                    href={path}
                    data-testid={`nav-${label.toLowerCase().replace(/\s+/g, '-')}`}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-300 group relative overflow-hidden',
                      active
                        ? 'text-sidebar-foreground bg-sidebar-accent/50 shadow-sm'
                        : 'text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/30'
                    )}
                  >
                    {active && <div className="absolute left-0 top-0 bottom-0 w-1 bg-emerald-500 rounded-r-md" />}
                    <Icon className={cn("h-4 w-4 shrink-0 transition-colors", active ? "text-emerald-500" : "group-hover:text-emerald-400")} />
                    {!isSidebarCollapsed && <span className="flex-1 relative z-10 whitespace-nowrap overflow-hidden">{label}</span>}
                  </Link>
                );
              })}
            </div>
          </div>
          
          <div>
            {!isSidebarCollapsed && (
              <button onClick={() => toggleSection('finances')} className="w-full flex items-center justify-between px-3 mb-3 group">
                <span className="text-[11px] font-bold text-sidebar-foreground/40 uppercase tracking-widest whitespace-nowrap overflow-hidden group-hover:text-sidebar-foreground/70 transition-colors">Everyday Finances</span>
                <ChevronRight className={cn("h-3.5 w-3.5 text-sidebar-foreground/40 group-hover:text-sidebar-foreground/70 transition-transform", !collapsedSections['finances'] ? "rotate-90" : "")} />
              </button>
            )}
            <div className={cn("space-y-1 transition-all overflow-hidden", collapsedSections['finances'] && !isSidebarCollapsed ? "h-0 opacity-0" : "h-auto opacity-100")}>
              {FINANCE_NAV_ITEMS.map(({ path, label, icon: Icon }) => {
                const active = location.startsWith(path);
                return (
                  <Link
                    key={path}
                    href={path}
                    data-testid={`nav-${label.toLowerCase().replace(/\s+/g, '-')}`}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-300 group relative overflow-hidden',
                      active
                        ? 'text-sidebar-foreground bg-sidebar-accent/50 shadow-sm'
                        : 'text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/30'
                    )}
                  >
                    {active && <div className="absolute left-0 top-0 bottom-0 w-1 bg-purple-500 rounded-r-md" />}
                    <Icon className={cn("h-4 w-4 shrink-0 transition-colors", active ? "text-purple-500" : "group-hover:text-purple-400")} />
                    {!isSidebarCollapsed && <span className="flex-1 relative z-10 whitespace-nowrap overflow-hidden">{label}</span>}
                  </Link>
                );
              })}
            </div>
          </div>

          <div>
            {!isSidebarCollapsed && (
              <button onClick={() => toggleSection('tools')} className="w-full flex items-center justify-between px-3 mb-3 group">
                <span className="text-[11px] font-bold text-sidebar-foreground/40 uppercase tracking-widest whitespace-nowrap overflow-hidden group-hover:text-sidebar-foreground/70 transition-colors">Tools</span>
                <ChevronRight className={cn("h-3.5 w-3.5 text-sidebar-foreground/40 group-hover:text-sidebar-foreground/70 transition-transform", !collapsedSections['tools'] ? "rotate-90" : "")} />
              </button>
            )}
            <div className={cn("space-y-1 transition-all overflow-hidden", collapsedSections['tools'] && !isSidebarCollapsed ? "h-0 opacity-0" : "h-auto opacity-100")}>
              {TOOLS_NAV_ITEMS.map(({ path, label, icon: Icon }) => {
                const active = location.startsWith(path);
                return (
                  <Link
                    key={path}
                    href={path}
                    data-testid={`nav-${label.toLowerCase().replace(/\s+/g, '-')}`}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-300 group relative overflow-hidden',
                      active
                        ? 'text-sidebar-foreground bg-sidebar-accent/50 shadow-sm'
                        : 'text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/30'
                    )}
                  >
                    {active && <div className="absolute left-0 top-0 bottom-0 w-1 bg-amber-500 rounded-r-md" />}
                    <Icon className={cn("h-4 w-4 shrink-0 transition-colors", active ? "text-amber-500" : "group-hover:text-amber-400")} />
                    {!isSidebarCollapsed && <span className="flex-1 relative z-10 whitespace-nowrap overflow-hidden">{label}</span>}
                  </Link>
                );
              })}
            </div>
          </div>
        </nav>
        <div className="px-4 py-4 border-t border-sidebar-border/50 bg-sidebar-accent/10 flex flex-col gap-4">
          <button 
            onClick={() => logout()}
            className={cn("flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-rose-500 hover:bg-rose-500/10", isSidebarCollapsed && "justify-center")}
            title="Log Out"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!isSidebarCollapsed && <span>Log Out</span>}
          </button>
          {!isSidebarCollapsed && (
            <div className="flex flex-col items-center justify-center px-2 gap-1">
              <span className="text-sidebar-foreground/60 text-xs font-medium">{user?.username}</span>
              <span className="text-sidebar-foreground/40 text-[10px] font-mono">v{__APP_VERSION__}</span>
            </div>
          )}
        </div>
      </aside>
      <main className="flex-1 overflow-y-auto bg-background/50">
        {children}
      </main>
    </div>
  );
}
