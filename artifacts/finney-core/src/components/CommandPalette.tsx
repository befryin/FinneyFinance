import React, { useState, useEffect, useCallback } from 'react';
import { useLocation } from 'wouter';
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command';
import {
  LayoutDashboard,
  PieChart,
  Briefcase,
  ArrowRightLeft,
  BookOpen,
  FileText,
  Calculator,
  Percent,
  Upload,
  Settings,
  History,
  Sun,
  Moon,
  Eye,
  EyeOff,
  Wallet,
  TrendingUp,
  Tag,
  Building2,
  PlusCircle,
  Receipt,
  Scale,
  Rows3,
} from 'lucide-react';
import { useAccounts, useSecurities } from '@/hooks/useFinanceData';
import { useAuth } from '@/contexts/AuthContext';
import { usePrivacy } from '@/contexts/PrivacyContext';
import { useDensity } from '@/contexts/DensityContext';
import { useTheme } from 'next-themes';
import { formatCurrency } from '@/lib/csvUtils';
import { isBankingAccountType } from '@workspace/finance-logic';

interface CommandPaletteProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onOpenAuditTrail?: () => void;
}

export function CommandPalette({
  open: controlledOpen,
  onOpenChange: setControlledOpen,
  onOpenAuditTrail,
}: CommandPaletteProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { isMasked, toggleMasking } = usePrivacy();
  const { density, toggleDensity } = useDensity();
  const { theme, setTheme } = useTheme();

  const accountsQuery = useAccounts();
  const securitiesQuery = useSecurities();

  const accounts = accountsQuery.data || [];
  const securities = securitiesQuery.data || [];

  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = useCallback(
    (val: boolean) => {
      if (isControlled && setControlledOpen) {
        setControlledOpen(val);
      } else {
        setInternalOpen(val);
      }
    },
    [isControlled, setControlledOpen]
  );

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(!open);
      }
    };

    const handleCustomOpen = () => setOpen(true);

    document.addEventListener('keydown', down);
    window.addEventListener('finney-open-command-palette', handleCustomOpen);

    return () => {
      document.removeEventListener('keydown', down);
      window.removeEventListener('finney-open-command-palette', handleCustomOpen);
    };
  }, [open, setOpen]);

  const runCommand = useCallback((command: () => void) => {
    setOpen(false);
    command();
  }, [setOpen]);

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Search accounts, securities, actions, or pages... (⌘K)" />
      <CommandList className="max-h-[380px] overflow-y-auto">
        <CommandEmpty>No results found.</CommandEmpty>

        {/* Quick Actions */}
        <CommandGroup heading="⚡ Quick Actions">
          <CommandItem
            onSelect={() => runCommand(() => setLocation('/transactions?action=new'))}
          >
            <PlusCircle className="mr-2 h-4 w-4 text-emerald-500" />
            <span>Add Investment Transaction</span>
            <CommandShortcut>⌘N</CommandShortcut>
          </CommandItem>
          <CommandItem
            onSelect={() => runCommand(() => setLocation('/ledger?action=new'))}
          >
            <Receipt className="mr-2 h-4 w-4 text-purple-500" />
            <span>Add Banking Transaction</span>
          </CommandItem>
          <CommandItem
            onSelect={() => runCommand(() => setLocation('/ledger?action=reconcile'))}
          >
            <Scale className="mr-2 h-4 w-4 text-blue-500" />
            <span>Reconcile Account</span>
          </CommandItem>
          <CommandItem
            onSelect={() => runCommand(() => toggleMasking())}
          >
            {isMasked ? (
              <Eye className="mr-2 h-4 w-4 text-amber-500" />
            ) : (
              <EyeOff className="mr-2 h-4 w-4 text-muted-foreground" />
            )}
            <span>{isMasked ? 'Reveal Balances' : 'Mask Balances (Privacy Mode)'}</span>
            <CommandShortcut>⌘⇧P</CommandShortcut>
          </CommandItem>
          <CommandItem
            onSelect={() => runCommand(() => toggleDensity())}
          >
            <Rows3 className="mr-2 h-4 w-4 text-sky-500" />
            <span>Table Density: {density === 'compact' ? 'Switch to Standard (44px)' : 'Switch to Compact (28px)'}</span>
            <CommandShortcut>⌘⇧D</CommandShortcut>
          </CommandItem>
          {onOpenAuditTrail && user?.role === 'admin' && (
            <CommandItem
              onSelect={() => runCommand(() => onOpenAuditTrail())}
            >
              <History className="mr-2 h-4 w-4 text-cyan-500" />
              <span>Activity & Audit Trail</span>
            </CommandItem>
          )}
          <CommandItem
            onSelect={() => runCommand(() => setTheme(theme === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? (
              <Sun className="mr-2 h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="mr-2 h-4 w-4 text-indigo-400" />
            )}
            <span>Toggle Theme ({theme === 'dark' ? 'Light' : 'Dark'})</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        {/* Accounts Jump */}
        {accounts.length > 0 && (
          <CommandGroup heading="🏦 Accounts">
            {accounts.slice(0, 15).map(acc => {
              const isBanking = isBankingAccountType(acc.type);
              const path = isBanking ? `/ledger?account=${acc.id}` : `/transactions?account=${acc.id}`;
              return (
                <CommandItem
                  key={acc.id}
                  onSelect={() => runCommand(() => setLocation(path))}
                  className="flex items-center justify-between"
                >
                  <div className="flex items-center">
                    <Building2 className="mr-2 h-4 w-4 text-muted-foreground" />
                    <span className="font-medium">{acc.name}</span>
                    <span className="ml-2 text-xs text-muted-foreground">({acc.type})</span>
                  </div>
                  {acc.balances && Object.entries(acc.balances).length > 0 && (
                    <span className="text-xs font-mono text-muted-foreground">
                      {isMasked
                        ? '••••'
                        : Object.entries(acc.balances)
                            .map(([ccy, val]) => formatCurrency(val, ccy as 'CAD' | 'USD'))
                            .join(' / ')}
                    </span>
                  )}
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}

        <CommandSeparator />

        {/* Securities & Holdings Jump */}
        {securities.length > 0 && (
          <CommandGroup heading="📈 Securities & Tickers">
            {securities.slice(0, 15).map(sec => (
              <CommandItem
                key={sec.id}
                onSelect={() => runCommand(() => setLocation(`/transactions?security=${sec.id}`))}
                className="flex items-center justify-between"
              >
                <div className="flex items-center">
                  <TrendingUp className="mr-2 h-4 w-4 text-emerald-500" />
                  <span className="font-semibold">{sec.symbol}</span>
                  <span className="ml-2 text-xs text-muted-foreground truncate max-w-[200px]">{sec.name}</span>
                </div>
                <span className="text-xs text-muted-foreground uppercase">{sec.currency}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        <CommandSeparator />

        {/* Navigation Pages */}
        <CommandGroup heading="🧭 Navigation & Dashboards">
          <CommandItem onSelect={() => runCommand(() => setLocation('/'))}>
            <LayoutDashboard className="mr-2 h-4 w-4" />
            <span>Overview Dashboard</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/investments'))}>
            <PieChart className="mr-2 h-4 w-4" />
            <span>Investment Dashboard</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/holdings'))}>
            <Briefcase className="mr-2 h-4 w-4" />
            <span>Holdings</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/transactions'))}>
            <ArrowRightLeft className="mr-2 h-4 w-4" />
            <span>Investment Transactions</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/ledger'))}>
            <BookOpen className="mr-2 h-4 w-4" />
            <span>Banking Ledger</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/banking'))}>
            <Wallet className="mr-2 h-4 w-4" />
            <span>Banking Accounts</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/categories'))}>
            <Tag className="mr-2 h-4 w-4" />
            <span>Categories & Payees</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/reports'))}>
            <FileText className="mr-2 h-4 w-4" />
            <span>Investment Reports</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/expense-reports'))}>
            <FileText className="mr-2 h-4 w-4" />
            <span>Expense Reports</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/sell-calculator'))}>
            <Calculator className="mr-2 h-4 w-4" />
            <span>Sell / Rebalance Calculator</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/target-allocation'))}>
            <Percent className="mr-2 h-4 w-4" />
            <span>Target Allocation</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/import'))}>
            <Upload className="mr-2 h-4 w-4" />
            <span>Import Investment Transactions</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/import-expenses'))}>
            <Upload className="mr-2 h-4 w-4" />
            <span>Import Banking Expenses</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/settings'))}>
            <Settings className="mr-2 h-4 w-4" />
            <span>Settings</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
