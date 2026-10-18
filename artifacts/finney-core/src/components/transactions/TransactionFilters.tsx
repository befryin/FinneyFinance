import React from 'react';
import { Search, Filter } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MultiSelect } from '@/components/MultiSelect';
import { cn } from '@/lib/utils';

export interface TransactionFiltersProps {
  search: string;
  onSearchChange: (v: string) => void;
  minAmount: string;
  onMinAmountChange: (v: string) => void;
  maxAmount: string;
  onMaxAmountChange: (v: string) => void;
  startDate: string;
  onStartDateChange: (v: string) => void;
  endDate: string;
  onEndDateChange: (v: string) => void;
  onClearAdvanced: () => void;
  accountFilter: string[];
  onAccountFilterChange: (v: string[]) => void;
  investmentAccounts: Array<{ id: string; name: string }>;
  ownershipFilter: string;
  onOwnershipFilterChange: (v: string) => void;
  uniqueOwnerships: string[];
  securityFilter: string[];
  onSecurityFilterChange: (v: string[]) => void;
  securityOptions: Array<{ value: string; label: string }>;
  typeFilter: string[];
  onTypeFilterChange: (v: string[]) => void;
  txTypeOptions: Array<{ value: string; label: string }>;
  yearFilter: string;
  onYearFilterChange: (v: string) => void;
  years: string[];
  statusFilter: 'all' | 'imported' | 'cleared';
  onStatusFilterChange: (v: 'all' | 'imported' | 'cleared') => void;
  isAnyFilterActive: boolean;
  onClearAllFilters: () => void;
  className?: string;
}

export function TransactionFilters({
  search,
  onSearchChange,
  minAmount,
  onMinAmountChange,
  maxAmount,
  onMaxAmountChange,
  startDate,
  onStartDateChange,
  endDate,
  onEndDateChange,
  onClearAdvanced,
  accountFilter,
  onAccountFilterChange,
  investmentAccounts,
  ownershipFilter,
  onOwnershipFilterChange,
  uniqueOwnerships,
  securityFilter,
  onSecurityFilterChange,
  securityOptions,
  typeFilter,
  onTypeFilterChange,
  txTypeOptions,
  yearFilter,
  onYearFilterChange,
  years,
  statusFilter,
  onStatusFilterChange,
  isAnyFilterActive,
  onClearAllFilters,
  className,
}: TransactionFiltersProps) {
  return (
    <div className={cn("flex flex-wrap gap-2.5 items-center animate-in fade-in duration-200", className)}>
      <div className="relative">
        <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-8 w-48 h-8 text-sm"
          placeholder="Search symbol, name..."
          data-testid="input-search-transactions"
          value={search}
          onChange={e => onSearchChange(e.target.value)}
        />
      </div>

      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="h-8 border-dashed">
            <Filter className="h-3.5 w-3.5 mr-2" />
            Advanced
            {(minAmount || maxAmount || startDate || endDate) && (
              <Badge variant="secondary" className="ml-2 px-1 text-[10px] h-4 leading-none">Active</Badge>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-4" align="start">
          <div className="space-y-4">
            <h4 className="font-medium text-sm">Advanced Filters</h4>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Min Amount</Label>
                <Input
                  type="number"
                  className="h-8 text-xs"
                  value={minAmount}
                  onChange={e => onMinAmountChange(e.target.value)}
                  placeholder="0.00"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Max Amount</Label>
                <Input
                  type="number"
                  className="h-8 text-xs"
                  value={maxAmount}
                  onChange={e => onMaxAmountChange(e.target.value)}
                  placeholder="0.00"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Start Date</Label>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={startDate}
                  onChange={e => onStartDateChange(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">End Date</Label>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={endDate}
                  onChange={e => onEndDateChange(e.target.value)}
                />
              </div>
            </div>
            <Button size="sm" variant="outline" className="w-full" onClick={onClearAdvanced}>
              Clear Advanced
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      <div className="w-44">
        <MultiSelect
          options={(investmentAccounts || []).map(a => ({ value: a.id, label: a.name }))}
          value={accountFilter}
          onValueChange={onAccountFilterChange}
          placeholder="All Accounts"
        />
      </div>

      {uniqueOwnerships.length > 0 && (
        <div className="w-36">
          <Select value={ownershipFilter} onValueChange={onOwnershipFilterChange}>
            <SelectTrigger className="h-8 text-sm">
              <SelectValue placeholder="All Ownership" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Ownership</SelectItem>
              {uniqueOwnerships.map(o => (
                <SelectItem key={o} value={o}>{o}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="w-48">
        <MultiSelect
          options={securityOptions}
          value={securityFilter}
          onValueChange={onSecurityFilterChange}
          placeholder="All Securities"
        />
      </div>

      <div className="w-40">
        <MultiSelect
          options={txTypeOptions}
          value={typeFilter}
          onValueChange={onTypeFilterChange}
          placeholder="All Types"
        />
      </div>

      <Select value={yearFilter} onValueChange={onYearFilterChange}>
        <SelectTrigger className="w-28 h-8 text-sm" data-testid="select-year-tx-filter">
          <SelectValue placeholder="All Years" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Years</SelectItem>
          {years.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
        </SelectContent>
      </Select>

      <Select value={statusFilter} onValueChange={v => onStatusFilterChange(v as any)}>
        <SelectTrigger className="w-40 h-8 text-sm">
          <SelectValue placeholder="All Statuses" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Statuses</SelectItem>
          <SelectItem value="imported">Imported (Pending Approval)</SelectItem>
          <SelectItem value="cleared">Approved / Cleared</SelectItem>
        </SelectContent>
      </Select>

      {isAnyFilterActive && (
        <Button
          variant="ghost"
          size="sm"
          onClick={onClearAllFilters}
          className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
        >
          Clear Filters
        </Button>
      )}
    </div>
  );
}
