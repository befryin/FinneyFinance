import * as React from "react";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";

interface SearchableSelectProps {
  options: { value: string; label: string }[];
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  allowCustom?: boolean;
  /** Called when user wants to create a new item from the search query. Should return the new item's value (id), or null to cancel. */
  onCreateNew?: (query: string) => Promise<string | null>;
  disabled?: boolean;
  className?: string;
}

export function SearchableSelect({
  options,
  value,
  onValueChange,
  placeholder = "Select item...",
  searchPlaceholder = "Search...",
  allowCustom = false,
  onCreateNew,
  disabled = false,
  className,
}: SearchableSelectProps) {
  const [open, setOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  
  // Track if user explicitly selected an option to prevent onOpenChange auto-commit overwriting
  const selectedRef = React.useRef(false);

  // Prepend current selection value if not present in options list
  // so it renders as selected (with a checkmark) immediately.
  const resolvedOptions = React.useMemo(() => {
    if (value && !options.some((opt) => opt.value === value)) {
      return [{ value, label: value }, ...options];
    }
    return options;
  }, [options, value]);

  const selectedOption = resolvedOptions.find((opt) => opt.value === value);

  // Check if query exactly matches an existing option (case-insensitive)
  const hasExactMatch = React.useMemo(() => {
    if (!searchQuery) return true;
    const query = searchQuery.toLowerCase();
    return resolvedOptions.some(
      (opt) => opt.label.toLowerCase() === query || opt.value.toLowerCase() === query
    );
  }, [resolvedOptions, searchQuery]);

  // Pre-filter options in JS and limit to 100 to avoid rendering thousands of elements
  const filteredOptions = React.useMemo(() => {
    if (!searchQuery) {
      return resolvedOptions.slice(0, 100);
    }
    const query = searchQuery.toLowerCase();
    return resolvedOptions
      .filter(
        (opt) =>
          opt.label.toLowerCase().includes(query) ||
          opt.value.toLowerCase().includes(query)
      )
      .slice(0, 100);
  }, [resolvedOptions, searchQuery]);

  const handleCreateNew = async () => {
    if (!onCreateNew || !searchQuery || creating) return;
    setCreating(true);
    try {
      const newValue = await onCreateNew(searchQuery);
      if (newValue) {
        selectedRef.current = true;
        onValueChange(newValue);
        setOpen(false);
        setSearchQuery("");
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={(newOpen) => {
      setOpen(newOpen);
      if (!newOpen) {
        if (!selectedRef.current) {
          if (allowCustom && searchQuery && !hasExactMatch) {
            onValueChange(searchQuery);
          }
        }
        selectedRef.current = false;
        setSearchQuery("");
      }
    }}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn("w-full justify-between text-left font-normal", className)}
        >
          <span className="truncate">
            {selectedOption ? selectedOption.label : value || placeholder}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="min-w-[var(--radix-popover-trigger-width)] max-w-[500px] w-[var(--radix-popover-trigger-width)] resize overflow-hidden min-h-[200px] h-[350px] max-h-[80vh] p-0 flex flex-col" align="start">
        <Command className="flex-1 flex flex-col h-full overflow-hidden" shouldFilter={true}>
          <CommandInput
            placeholder={searchPlaceholder}
            value={searchQuery}
            onValueChange={setSearchQuery}
            onKeyDown={(e) => {
              if (e.key === "Enter" && searchQuery && !hasExactMatch) {
                if (onCreateNew) {
                  handleCreateNew();
                  e.preventDefault();
                } else if (allowCustom) {
                  selectedRef.current = true;
                  onValueChange(searchQuery);
                  setOpen(false);
                  setSearchQuery("");
                  e.preventDefault();
                }
              }
            }}
          />
          <CommandList className="max-h-none flex-1">
            <CommandEmpty className="py-2 text-center text-sm">
              {(allowCustom || onCreateNew) && searchQuery ? null : "No item found."}
            </CommandEmpty>
            <CommandGroup>
              {onCreateNew && searchQuery && !hasExactMatch && (
                <CommandItem
                  value={`__create__${searchQuery}`}
                  onSelect={() => handleCreateNew()}
                  className="text-blue-600 dark:text-blue-400 font-medium"
                  disabled={creating}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  {creating ? 'Creating...' : `Create "${searchQuery}"`}
                </CommandItem>
              )}
              {allowCustom && !onCreateNew && searchQuery && !hasExactMatch && (
                <CommandItem
                  value={searchQuery}
                  onSelect={() => {
                    selectedRef.current = true;
                    onValueChange(searchQuery);
                    setOpen(false);
                    setSearchQuery("");
                  }}
                  className="text-blue-600 dark:text-blue-400 font-medium"
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add "{searchQuery}"
                </CommandItem>
              )}
              {filteredOptions.map((opt) => (
                <CommandItem
                  key={opt.value}
                  value={opt.label}
                  onSelect={() => {
                    selectedRef.current = true;
                    onValueChange(opt.value);
                    setOpen(false);
                    setSearchQuery("");
                  }}
                >
                  <Check
                    className={cn(
                      "mr-2 h-4 w-4 shrink-0",
                      value === opt.value ? "opacity-100" : "opacity-0"
                    )}
                  />
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="truncate flex-1 text-left select-none cursor-default block w-full">{opt.label}</span>
                    </TooltipTrigger>
                    <TooltipContent side="right" align="center" className="max-w-[300px] z-50">
                      {opt.label}
                    </TooltipContent>
                  </Tooltip>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
