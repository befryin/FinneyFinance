import { Link, useLocation } from 'wouter';
import {
  LayoutDashboard, Briefcase, TrendingUp, List, Upload, Download,
  PieChart, BarChart3, Wallet, Settings, ChevronRight, ChevronLeft, Calculator,
  Landmark, ReceiptText, Tags, LogOut, LayoutGrid, DollarSign, ClipboardList, Home,
  Menu, X, FileUp, FileDown, Sliders
} from 'lucide-react';
import { useState, useEffect } from 'react';
import { cn } from '@/lib/utils';
import { APP_NAME } from '@/config';
import { useAuth } from '@/contexts/AuthContext';

const ImportExpensesIcon = (props: React.ComponentProps<'svg'>) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    {...props}
  >
    <path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" opacity="0.6" />
    <path d="M19 2v10m0 0l-4-4m4 4l4-4" strokeWidth="2.5" />
  </svg>
);

const ExportExpensesIcon = (props: React.ComponentProps<'svg'>) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    {...props}
  >
    <path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" opacity="0.6" />
    <path d="M19 12V2m0 0l-4 4m4-4l4 4" strokeWidth="2.5" />
  </svg>
);

const ImportInvestmentsIcon = (props: React.ComponentProps<'svg'>) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    {...props}
  >
    <path d="M3 3v18h10" opacity="0.6" />
    <path d="M12 17v-8" opacity="0.6" />
    <path d="M7 17v-4" opacity="0.6" />
    <path d="M19 2v10m0 0l-4-4m4 4l4-4" strokeWidth="2.5" />
  </svg>
);

const ExportInvestmentsIcon = (props: React.ComponentProps<'svg'>) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    {...props}
  >
    <path d="M3 3v18h10" opacity="0.6" />
    <path d="M12 17v-8" opacity="0.6" />
    <path d="M7 17v-4" opacity="0.6" />
    <path d="M19 12V2m0 0l-4 4m4-4l4 4" strokeWidth="2.5" />
  </svg>
);

const OVERVIEW_NAV_ITEMS = [
  { path: '/', label: 'Home', icon: Home },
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
  { path: '/target-allocation', label: 'Target Allocation', icon: Sliders },
];

const FINANCE_NAV_ITEMS = [
  { path: '/banking', label: 'Bank Accounts', icon: Landmark },
  { path: '/ledger', label: 'Ledger', icon: ReceiptText },
  { path: '/categories', label: 'Categories', icon: Tags },
  { path: '/expense-reports', label: 'Spending Reports', icon: PieChart },
];

const TOOLS_NAV_ITEMS = [
  { path: '/import-expenses', label: 'Import Expenses', icon: ImportExpensesIcon },
  { path: '/export-expenses', label: 'Export Expenses', icon: ExportExpensesIcon },
  { path: '/import', label: 'Import Investments', icon: ImportInvestmentsIcon },
  { path: '/export', label: 'Export Investments', icon: ExportInvestmentsIcon },
  { path: '/settings', label: 'Settings', icon: Settings },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const { logout, user } = useAuth();

  const toggleSection = (section: string) => {
    setCollapsedSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  const renderNavGroup = (
    title: string,
    sectionKey: string,
    items: Array<{ path: string; label: string; icon: React.ComponentType<any> }>,
    isCollapsed: boolean,
    onItemClick?: () => void
  ) => {
    return (
      <div>
        {!isCollapsed && (
          <button onClick={() => toggleSection(sectionKey)} className="w-full flex items-center justify-between px-3 mb-3 group">
            <span className="text-[11px] font-bold text-sidebar-foreground/40 uppercase tracking-widest whitespace-nowrap overflow-hidden group-hover:text-sidebar-foreground/70 transition-colors">{title}</span>
            <ChevronRight className={cn("h-3.5 w-3.5 text-sidebar-foreground/40 group-hover:text-sidebar-foreground/70 transition-transform", !collapsedSections[sectionKey] ? "rotate-90" : "")} />
          </button>
        )}
        <div className={cn("space-y-1 transition-all overflow-hidden", collapsedSections[sectionKey] && !isCollapsed ? "h-0 opacity-0" : "h-auto opacity-100")}>
          {items.map(({ path, label, icon: Icon }) => {
            const active = path === '/' ? location === '/' : location.startsWith(path);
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

            return (
              <Link
                key={path}
                href={path}
                onClick={onItemClick}
                data-testid={`nav-${label.toLowerCase().replace(/\s+/g, '-')}`}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-300 group relative overflow-hidden',
                  active
                    ? 'text-sidebar-foreground bg-sidebar-accent/50 shadow-sm'
                    : 'text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/30'
                )}
              >
                {active && <div className={cn("absolute left-0 top-0 bottom-0 w-1 rounded-r-md", accentColor)} />}
                <Icon className={cn("h-4 w-4 shrink-0 transition-colors", active ? activeIconColor : hoverIconColor)} />
                {!isCollapsed && <span className="flex-1 relative z-10 whitespace-nowrap overflow-hidden">{label}</span>}
              </Link>
            );
          })}
        </div>
      </div>
    );
  };

  return (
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
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg overflow-hidden border border-sidebar-border/50 bg-background flex items-center justify-center">
              <img src="/logo.png" alt="Finney" className="w-full h-full object-cover scale-[1.35]" />
            </div>
            <span className="text-sidebar-foreground font-extrabold text-xl tracking-tight">{APP_NAME}</span>
          </div>
        </div>
        <div className="text-xs font-medium text-sidebar-foreground/60">
          {user?.username}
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
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl overflow-hidden shadow bg-background flex items-center justify-center">
                  <img src="/logo.png" alt="Finney" className="w-full h-full object-cover scale-[1.35]" />
                </div>
                <span className="text-sidebar-foreground font-extrabold text-[22px] tracking-tight">{APP_NAME}</span>
              </div>
              <button
                onClick={() => setIsMobileOpen(false)}
                className="p-1.5 rounded-md hover:bg-sidebar-accent/55 text-sidebar-foreground/60 hover:text-sidebar-foreground transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-6 space-y-6 overflow-y-auto hover-scrollbar overflow-x-hidden">
              {renderNavGroup('Home', 'overview', OVERVIEW_NAV_ITEMS, false, () => setIsMobileOpen(false))}
              {renderNavGroup('Investments', 'investments', INVESTMENT_NAV_ITEMS, false, () => setIsMobileOpen(false))}
              {renderNavGroup('Everyday Finances', 'finances', FINANCE_NAV_ITEMS, false, () => setIsMobileOpen(false))}
              {renderNavGroup('Tools', 'tools', TOOLS_NAV_ITEMS, false, () => setIsMobileOpen(false))}
            </nav>
            <div className="px-4 py-4 border-t border-sidebar-border/50 bg-sidebar-accent/10 flex flex-col gap-3">
              <button 
                onClick={() => {
                  logout();
                  setIsMobileOpen(false);
                }}
                className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-300 text-sidebar-foreground/60 hover:text-rose-500 hover:bg-rose-500/10"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                <span>Log Out</span>
              </button>
              <div className="flex flex-col items-center justify-center px-2 gap-0.5">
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
              className="ml-auto flex items-center justify-center w-6 h-6 rounded-md hover:bg-sidebar-accent/50 text-sidebar-foreground/60 hover:text-sidebar-foreground transition-colors"
            >
              {isSidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <nav className="flex-1 px-3 py-6 space-y-8 overflow-y-auto hover-scrollbar overflow-x-hidden">
          {renderNavGroup('Home', 'overview', OVERVIEW_NAV_ITEMS, isSidebarCollapsed)}
          {renderNavGroup('Investments', 'investments', INVESTMENT_NAV_ITEMS, isSidebarCollapsed)}
          {renderNavGroup('Everyday Finances', 'finances', FINANCE_NAV_ITEMS, isSidebarCollapsed)}
          {renderNavGroup('Tools', 'tools', TOOLS_NAV_ITEMS, isSidebarCollapsed)}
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

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto bg-background/50">
        {children}
      </main>
    </div>
  );
}
