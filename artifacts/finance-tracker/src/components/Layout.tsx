import { Link, useLocation } from 'wouter';
import {
  LayoutDashboard, Briefcase, TrendingUp, List, Upload, Download,
  PieChart, BarChart3, Wallet, Settings, ChevronRight, Calculator,
  Landmark, ReceiptText, Tags
} from 'lucide-react';
import { cn } from '@/lib/utils';

const OVERVIEW_NAV_ITEMS = [
  { path: '/', label: 'Overview', icon: LayoutDashboard },
];

const INVESTMENT_NAV_ITEMS = [
  { path: '/investments', label: 'Dashboard', icon: TrendingUp },
  { path: '/portfolios', label: 'Portfolios', icon: Briefcase },
  { path: '/holdings', label: 'Holdings', icon: TrendingUp },
  { path: '/transactions', label: 'Transactions', icon: List },
  { path: '/distributions', label: 'Distributions', icon: PieChart },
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

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <aside className="w-64 flex-shrink-0 flex flex-col bg-sidebar border-r border-sidebar-border shadow-[4px_0_24px_-12px_rgba(0,0,0,0.1)] z-10">
        <div className="px-6 py-5 border-b border-sidebar-border/50">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/20">
              <span className="text-white text-sm font-bold">W</span>
            </div>
            <div>
              <span className="text-sidebar-foreground font-bold text-lg tracking-tight leading-none block">WealthHub</span>
              <span className="text-sidebar-foreground/50 text-[10px] uppercase tracking-wider font-semibold">Pro Edition</span>
            </div>
          </div>
        </div>
        <nav className="flex-1 px-4 py-6 space-y-8 overflow-y-auto custom-scrollbar">
          <div>
            <div className="px-2 mb-3 text-[11px] font-bold text-sidebar-foreground/40 uppercase tracking-widest">Overview</div>
            <div className="space-y-1">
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
                    <Icon className={cn("h-4 w-4 flex-shrink-0 transition-colors", active ? "text-blue-500" : "group-hover:text-blue-400")} />
                    <span className="flex-1 relative z-10">{label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
          
          <div>
            <div className="px-2 mb-3 text-[11px] font-bold text-sidebar-foreground/40 uppercase tracking-widest">Investments</div>
            <div className="space-y-1">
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
                    <Icon className={cn("h-4 w-4 flex-shrink-0 transition-colors", active ? "text-emerald-500" : "group-hover:text-emerald-400")} />
                    <span className="flex-1 relative z-10">{label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
          
          <div>
            <div className="px-2 mb-3 text-[11px] font-bold text-sidebar-foreground/40 uppercase tracking-widest">Everyday Finances</div>
            <div className="space-y-1">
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
                    <Icon className={cn("h-4 w-4 flex-shrink-0 transition-colors", active ? "text-purple-500" : "group-hover:text-purple-400")} />
                    <span className="flex-1 relative z-10">{label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div>
            <div className="px-2 mb-3 text-[11px] font-bold text-sidebar-foreground/40 uppercase tracking-widest">Tools</div>
            <div className="space-y-1">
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
                    <Icon className={cn("h-4 w-4 flex-shrink-0 transition-colors", active ? "text-amber-500" : "group-hover:text-amber-400")} />
                    <span className="flex-1 relative z-10">{label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </nav>
        <div className="px-6 py-4 border-t border-sidebar-border/50 bg-sidebar-accent/10">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
            <p className="text-sidebar-foreground/60 text-xs font-medium">All data stored locally</p>
          </div>
        </div>
      </aside>
      <main className="flex-1 overflow-y-auto bg-background/50">
        {children}
      </main>
    </div>
  );
}
