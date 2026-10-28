import * as React from "react";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Input } from "@/components/ui/input";

interface MultiSelectProps {
  options: { value: string; label: string }[];
  value: string[];
  onValueChange: (value: string[]) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  className?: string;
  dataTestId?: string;
}

export function MultiSelect({
  options,
  value,
  onValueChange,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  className,
  dataTestId,
}: MultiSelectProps) {
  const [open, setOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");

  const handleToggle = (optValue: string) => {
    if (value.includes(optValue)) {
      onValueChange(value.filter((v) => v !== optValue));
    } else {
      onValueChange([...value, optValue]);
    }
  };

  const handleSelectAll = () => {
    onValueChange(options.map((o) => o.value));
  };

  const handleClear = () => {
    onValueChange([]);
  };

  const filteredOptions = React.useMemo(() => {
    return options.filter((opt) =>
      opt.label.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [options, searchQuery]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          data-testid={dataTestId}
          className={cn("w-full justify-between text-left font-normal min-h-10 h-auto py-1.5", className)}
        >
          <div className="flex flex-wrap gap-1 items-center max-w-[90%]">
            {value.length === 0 ? (
              <span className="text-muted-foreground">{placeholder}</span>
            ) : value.length <= 2 ? (
              value.map((v) => {
                const opt = options.find((o) => o.value === v);
                return (
                  <Badge key={v} variant="secondary" className="px-1.5 py-0.5 text-xs font-normal max-w-[140px] truncate inline-block align-middle">
                    {opt ? opt.label : v}
                  </Badge>
                );
              })
            ) : (
              <Badge variant="secondary" className="px-1.5 py-0.5 text-xs font-normal">
                {value.length} selected
              </Badge>
            )}
          </div>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[280px] p-2 resize overflow-hidden min-h-[180px] h-[300px] max-h-[80vh] flex flex-col" align="start">
        <div className="space-y-2 flex-1 flex flex-col overflow-hidden h-full">
          <Input
            placeholder={searchPlaceholder}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-8 text-xs shrink-0"
          />
          <div className="flex items-center justify-between border-b pb-1.5 text-xs shrink-0">
            <button
              onClick={handleSelectAll}
              className="text-blue-500 hover:underline font-medium"
            >
              Select All
            </button>
            <button
              onClick={handleClear}
              className="text-muted-foreground hover:underline font-medium"
            >
              Clear
            </button>
          </div>
          <div className="flex-1 overflow-y-auto space-y-1">
            {filteredOptions.length === 0 ? (
              <div className="text-center py-4 text-xs text-muted-foreground">
                No items found
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isChecked = value.includes(opt.value);
                return (
                  <div
                    key={opt.value}
                    onClick={() => handleToggle(opt.value)}
                    className="flex items-center space-x-2 rounded-sm px-2 py-1.5 text-sm cursor-pointer hover:bg-accent hover:text-accent-foreground select-none"
                  >
                    <Checkbox checked={isChecked} onCheckedChange={() => {}} className="pointer-events-none" />
                    <span className="text-xs truncate flex-1">{opt.label}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
