import React from 'react';
import { Search, SlidersHorizontal, X, Tags, ChevronsUpDown, Check } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { SearchableSelect } from '@/components/SearchableSelect';
import Categories from '@/pages/Categories';
import { cn } from '@/lib/utils';
import type { Account, ExpenseCategory } from '@/lib/db';

export interface LedgerFiltersProps {
  searchTerm: string;
  setSearchTerm: (s: string) => void;
  accountFilter: string;
  setAccountFilter: (s: string) => void;
  bankingAccounts: Account[];
  filterAccountOptions: Array<{ value: string; label: string }>;
  ownershipFilter: string;
  setOwnershipFilter: (s: string) => void;
  uniqueOwnerships: string[];
  yearFilter: string;
  setYearFilter: (s: string) => void;
  uniqueYears: string[];
  categoryFilter: string;
  setCategoryFilter: (s: string) => void;
  categoryOpen: boolean;
  setCategoryOpen: (open: boolean) => void;
  categories: ExpenseCategory[];
  sortedCategoriesForDropdown: ExpenseCategory[];
  payeeFilter: string;
  setPayeeFilter: (s: string) => void;
  payeeOpen: boolean;
  setPayeeOpen: (open: boolean) => void;
  uniquePayees: string[];
  advancedSearchOpen: boolean;
  setAdvancedSearchOpen: (open: boolean) => void;
  startDate: string;
  setStartDate: (s: string) => void;
  endDate: string;
  setEndDate: (s: string) => void;
  minAmount: string;
  setMinAmount: (s: string) => void;
  maxAmount: string;
  setMaxAmount: (s: string) => void;
  statusFilter: string;
  setStatusFilter: (s: string) => void;
  memoSearch: string;
  setMemoSearch: (s: string) => void;
  useFuzzySearch: boolean;
  setUseFuzzySearch: (f: boolean) => void;
  isFiltered: boolean;
  onClearFilters: () => void;
  setPage: (p: number) => void;
  className?: string;
}

export function LedgerFilters({
  searchTerm,
  setSearchTerm,
  accountFilter,
  setAccountFilter,
  bankingAccounts,
  filterAccountOptions,
  ownershipFilter,
  setOwnershipFilter,
  uniqueOwnerships,
  yearFilter,
  setYearFilter,
  uniqueYears,
  categoryFilter,
  setCategoryFilter,
  categoryOpen,
  setCategoryOpen,
  categories,
  sortedCategoriesForDropdown,
  payeeFilter,
  setPayeeFilter,
  payeeOpen,
  setPayeeOpen,
  uniquePayees,
  advancedSearchOpen,
  setAdvancedSearchOpen,
  startDate,
  setStartDate,
  endDate,
  setEndDate,
  minAmount,
  setMinAmount,
  maxAmount,
  setMaxAmount,
  statusFilter,
  setStatusFilter,
  memoSearch,
  setMemoSearch,
  useFuzzySearch,
  setUseFuzzySearch,
  isFiltered,
  onClearFilters,
  setPage,
  className,
}: LedgerFiltersProps) {
  return (
    <div className={cn("space-y-3 bg-card p-3 rounded-lg border shadow-xs", className)}>
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input 
            id="ledger-search-input"
            placeholder="Search payee or memo..." 
            className="pl-8 h-9 text-sm" 
            value={searchTerm} 
            onChange={(e) => { setSearchTerm(e.target.value); setPage(0); }} 
          />
        </div>
        
        {bankingAccounts.length > 5 ? (
          <SearchableSelect
            options={filterAccountOptions}
            value={accountFilter}
            onValueChange={v => { setAccountFilter(v); setPage(0); }}
            placeholder="All Accounts"
            className="w-[180px] h-9 text-sm"
          />
        ) : (
          <Select value={accountFilter} onValueChange={v => { setAccountFilter(v); setPage(0); }}>
            <SelectTrigger className="w-[180px] h-9 text-sm">
              <SelectValue placeholder="All Accounts" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Accounts</SelectItem>
              {bankingAccounts.map(a => (
                <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {uniqueOwnerships.length > 0 && (
          <Select value={ownershipFilter} onValueChange={v => { setOwnershipFilter(v); setPage(0); }}>
            <SelectTrigger className="w-[140px] h-9 text-sm">
              <SelectValue placeholder="All Ownership" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Ownership</SelectItem>
              {uniqueOwnerships.map(o => (
                <SelectItem key={o} value={o}>{o}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <Select value={yearFilter} onValueChange={v => { setYearFilter(v); setPage(0); }}>
          <SelectTrigger className="w-[120px] h-9 text-sm">
            <SelectValue placeholder="All Years" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Years</SelectItem>
            {uniqueYears.map(y => (
              <SelectItem key={y} value={y}>{y}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        
        <div className="flex items-center gap-1">
          <Popover open={categoryOpen} onOpenChange={setCategoryOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                role="combobox"
                aria-expanded={categoryOpen}
                className="w-[180px] h-9 justify-between text-left font-normal text-sm"
              >
                <span className="truncate">
                  {categoryFilter === 'all'
                    ? 'All Categories'
                    : categoryFilter === 'uncategorized'
                      ? 'Uncategorized'
                      : categoryFilter === 'split'
                        ? 'Split'
                        : categoryFilter === 'transfer'
                          ? 'Transfer'
                          : categories.find(c => c.id === categoryFilter)
                            ? (() => {
                                const c = categories.find(c => c.id === categoryFilter)!;
                                return c.group === c.name ? c.name : `${c.group}:${c.name}`;
                              })()
                            : 'All Categories'}
                </span>
                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[200px] p-0 resize overflow-hidden min-h-[200px] h-[350px] max-h-[80vh] flex flex-col" align="start">
              <Command className="flex-1 flex flex-col h-full overflow-hidden">
                <CommandInput placeholder="Search categories..." />
                <CommandList className="max-h-none flex-1">
                  <CommandEmpty>No category found.</CommandEmpty>
                  <CommandGroup className="overflow-y-auto">
                    <CommandItem
                      value="all"
                      onSelect={() => {
                        setCategoryFilter('all');
                        setPage(0);
                        setCategoryOpen(false);
                      }}
                    >
                      <Check
                        className={cn(
                          "mr-2 h-4 w-4",
                          categoryFilter === 'all' ? "opacity-100" : "opacity-0"
                        )}
                      />
                      All Categories
                    </CommandItem>
                    <CommandItem
                      value="uncategorized"
                      onSelect={() => {
                        setCategoryFilter('uncategorized');
                        setPage(0);
                        setCategoryOpen(false);
                      }}
                    >
                      <Check
                        className={cn(
                          "mr-2 h-4 w-4",
                          categoryFilter === 'uncategorized' ? "opacity-100" : "opacity-0"
                        )}
                      />
                      Uncategorized
                    </CommandItem>
                    <CommandItem
                      value="split"
                      onSelect={() => {
                        setCategoryFilter('split');
                        setPage(0);
                        setCategoryOpen(false);
                      }}
                    >
                      <Check
                        className={cn(
                          "mr-2 h-4 w-4",
                          categoryFilter === 'split' ? "opacity-100" : "opacity-0"
                        )}
                      />
                      Split
                    </CommandItem>
                    <CommandItem
                      value="transfer"
                      onSelect={() => {
                        setCategoryFilter('transfer');
                        setPage(0);
                        setCategoryOpen(false);
                      }}
                    >
                      <Check
                        className={cn(
                          "mr-2 h-4 w-4",
                          categoryFilter === 'transfer' ? "opacity-100" : "opacity-0"
                        )}
                      />
                      Transfer
                    </CommandItem>
                    {sortedCategoriesForDropdown.map(c => (
                      <CommandItem
                        key={c.id}
                        value={`${c.group}:${c.name}`}
                        onSelect={() => {
                          setCategoryFilter(c.id);
                          setPage(0);
                          setCategoryOpen(false);
                        }}
                      >
                        <Check
                          className={cn(
                            "mr-2 h-4 w-4",
                            categoryFilter === c.id ? "opacity-100" : "opacity-0"
                          )}
                        />
                        <span className="truncate">
                          {c.group === c.name ? c.name : `${c.group}:${c.name}`}
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>

          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" title="Manage Categories">
                <Tags className="h-4 w-4 text-muted-foreground hover:text-foreground" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[90vw] sm:max-w-3xl overflow-y-auto p-0">
              <Categories />
            </SheetContent>
          </Sheet>
        </div>

        <Popover open={payeeOpen} onOpenChange={setPayeeOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              role="combobox"
              aria-expanded={payeeOpen}
              className="w-[180px] h-9 justify-between text-left font-normal text-sm"
            >
              <span className="truncate">
                {payeeFilter === 'all' ? 'All Payees' : payeeFilter}
              </span>
              <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[200px] p-0 resize overflow-hidden min-h-[200px] h-[350px] max-h-[80vh] flex flex-col" align="start">
            <Command className="flex-1 flex flex-col h-full overflow-hidden">
              <CommandInput placeholder="Search payees..." />
              <CommandList className="max-h-none flex-1">
                <CommandEmpty>No payee found.</CommandEmpty>
                <CommandGroup className="overflow-y-auto">
                  <CommandItem
                    value="all"
                    onSelect={() => {
                      setPayeeFilter('all');
                      setPage(0);
                      setPayeeOpen(false);
                    }}
                  >
                    <Check
                      className={cn(
                        "mr-2 h-4 w-4",
                        payeeFilter === 'all' ? "opacity-100" : "opacity-0"
                      )}
                    />
                    All Payees
                  </CommandItem>
                  {uniquePayees.map((p) => (
                    <CommandItem
                      key={p}
                      value={p}
                      onSelect={() => {
                        setPayeeFilter(p);
                        setPage(0);
                        setPayeeOpen(false);
                      }}
                    >
                      <Check
                        className={cn(
                          "mr-2 h-4 w-4",
                          payeeFilter === p ? "opacity-100" : "opacity-0"
                        )}
                      />
                      <span className="truncate">{p}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>

        <Button
          variant="outline"
          size="sm"
          className="h-9 text-xs"
          onClick={() => setAdvancedSearchOpen(!advancedSearchOpen)}
        >
          <SlidersHorizontal className="h-4 w-4 mr-2" />
          Advanced
          {(startDate || endDate || minAmount || maxAmount || statusFilter !== 'all' || memoSearch || useFuzzySearch) && (
            <Badge className="ml-2 px-1 text-[10px] h-4 leading-none bg-primary text-primary-foreground">Active</Badge>
          )}
        </Button>

        {isFiltered && (
          <Button
            variant="ghost"
            size="sm"
            className="h-9 text-xs text-muted-foreground"
            onClick={onClearFilters}
          >
            <X className="h-4 w-4 mr-1.5" /> Clear Filters
          </Button>
        )}
      </div>

      {advancedSearchOpen && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-3 border-t border-dashed animate-in fade-in slide-in-from-top-1 duration-200">
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase">Start Date</Label>
            <Input type="date" className="h-8 text-xs" value={startDate} onChange={e => { setStartDate(e.target.value); setPage(0); }} />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase">End Date</Label>
            <Input type="date" className="h-8 text-xs" value={endDate} onChange={e => { setEndDate(e.target.value); setPage(0); }} />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase">Min Amount</Label>
            <Input type="number" step="0.01" placeholder="0.00" className="h-8 text-xs" value={minAmount} onChange={e => { setMinAmount(e.target.value); setPage(0); }} />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase">Max Amount</Label>
            <Input type="number" step="0.01" placeholder="0.00" className="h-8 text-xs" value={maxAmount} onChange={e => { setMaxAmount(e.target.value); setPage(0); }} />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase">Memo Content</Label>
            <Input placeholder="Search memo text..." className="h-8 text-xs" value={memoSearch} onChange={e => { setMemoSearch(e.target.value); setPage(0); }} />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase">Status</Label>
            <Select value={statusFilter} onValueChange={v => { setStatusFilter(v); setPage(0); }}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="imported">Imported (Pending Approval)</SelectItem>
                <SelectItem value="cleared">Cleared</SelectItem>
                <SelectItem value="reconciled">Reconciled</SelectItem>
                <SelectItem value="pending">Not Cleared (Pending)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center space-x-2 pt-4">
            <Checkbox 
              id="ledger-fuzzy-search" 
              checked={useFuzzySearch} 
              onCheckedChange={(checked) => { setUseFuzzySearch(!!checked); setPage(0); }} 
            />
            <div className="grid gap-1 leading-none">
              <Label htmlFor="ledger-fuzzy-search" className="text-[10px] font-semibold text-muted-foreground cursor-pointer uppercase">
                Fuzzy Search
              </Label>
              <p className="text-[9px] text-muted-foreground font-normal">
                Includes category, amount, splits.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
