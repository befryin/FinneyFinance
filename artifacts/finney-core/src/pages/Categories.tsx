import {
  usePortfolios,
  useAccounts,
  useHoldings,
  useSecurities,
  usePrices,
  useLedgerRecurringTransactions,
  useContributions,
  useCategories,
  useLedgerTransactions,
  useLedgerSplits,
  useRules,
  useDistributionImports,
} from "../hooks/useFinanceData";
import { useFormDraft } from "../hooks/useFormDraft";
import { useState, Fragment, useMemo } from "react";
import { db, type ExpenseCategory } from "@/lib/db";
import { apiFetch } from "@/lib/api";
import {
  findDuplicateCategories,
  parseCategoryPath,
  type CategoryDuplicateSuggestion,
} from "@workspace/finance-logic";
import {
  Plus,
  Pencil,
  Trash2,
  Tags,
  ChevronRight,
  ChevronDown,
  Search,
  Sparkles,
  GitMerge,
  Check,
  X,
  ArrowRight,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { useQueryClient } from "@tanstack/react-query";

type CategoryForm = {
  name: string;
  group: string;
  type: "Expense" | "Income" | "Transfer";
  excludeFromExpenses: boolean;
};

const defaultCategoryForm: CategoryForm = {
  name: "",
  group: "General",
  type: "Expense",
  excludeFromExpenses: false,
};

export default function Categories() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<{
    open: boolean;
    editing?: ExpenseCategory;
  }>({ open: false });
  const [form, setForm, clearDraft] = useFormDraft<
    CategoryForm & { id?: string }
  >("finney_category_draft", defaultCategoryForm);

  // Group renaming state
  const [renameGroupDialog, setRenameGroupDialog] = useState<{
    open: boolean;
    type?: string;
    oldName?: string;
    newName?: string;
  }>({ open: false });

  // Collapse/Expand state for category groups
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    new Set(),
  );

  // Bulk Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState<{
    group?: string;
    type?: CategoryForm["type"] | "";
    excludeFromExpenses?: "Include" | "Exclude" | "";
  }>({});
  const [searchTerm, setSearchTerm] = useState("");

  const categories = useCategories().data || [];
  const ledgerTransactions = useLedgerTransactions().data || [];
  const ledgerSplits = useLedgerSplits().data || [];
  const recurringTxs = useLedgerRecurringTransactions().data || [];
  const rules = useRules().data || [];

  // Compute category usage counts across ledger txs, splits, recurring txs, and rules
  const categoryUsageMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of ledgerTransactions) {
      if (t.categoryId) map[t.categoryId] = (map[t.categoryId] || 0) + 1;
    }
    for (const s of ledgerSplits) {
      if (s.categoryId) map[s.categoryId] = (map[s.categoryId] || 0) + 1;
    }
    for (const r of recurringTxs) {
      if (r.categoryId) map[r.categoryId] = (map[r.categoryId] || 0) + 1;
    }
    for (const rl of rules) {
      if (rl.assignCategoryId)
        map[rl.assignCategoryId] = (map[rl.assignCategoryId] || 0) + 1;
    }
    return map;
  }, [ledgerTransactions, ledgerSplits, recurringTxs, rules]);

  // Deduplication & Merger state
  const [dedupDialogOpen, setDedupDialogOpen] = useState(false);
  const [dismissedPairIds, setDismissedPairIds] = useState<Set<string>>(
    new Set(),
  );
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({});
  const [mergingPairId, setMergingPairId] = useState<string | null>(null);
  const [batchMerging, setBatchMerging] = useState(false);
  const [subcatFilter, setSubcatFilter] = useState<
    "all" | "same_parent" | "cross_parent"
  >("all");

  // Compute potential duplicate suggestions using fuzzy logic at category:subcategory level
  const allSuggestions = useMemo(() => {
    return findDuplicateCategories(categories, {
      threshold: 0.72,
      sameTypeOnly: true,
      categoryUsageMap,
    });
  }, [categories, categoryUsageMap]);

  // Active suggestions (excluding dismissed and already deleted categories)
  const activeSuggestions = useMemo(() => {
    const catMap = new Map(categories.map((c) => [c.id, c]));
    return allSuggestions.filter(
      (s) =>
        !dismissedPairIds.has(s.id) &&
        catMap.has(s.categoryA.id) &&
        catMap.has(s.categoryB.id),
    );
  }, [allSuggestions, dismissedPairIds, categories]);

  const displayedSuggestions = useMemo(() => {
    if (subcatFilter === "same_parent") {
      return activeSuggestions.filter((s) => s.isSameParentCategory);
    }
    if (subcatFilter === "cross_parent") {
      return activeSuggestions.filter((s) => !s.isSameParentCategory);
    }
    return activeSuggestions;
  }, [activeSuggestions, subcatFilter]);

  async function mergeCategories(pair: CategoryDuplicateSuggestion) {
    const targetId = mergeTargets[pair.id] || pair.suggestedTargetId;
    const sourceId =
      targetId === pair.categoryA.id ? pair.categoryB.id : pair.categoryA.id;
    const targetCat =
      targetId === pair.categoryA.id ? pair.categoryA : pair.categoryB;
    const sourceCat =
      targetId === pair.categoryA.id ? pair.categoryB : pair.categoryA;

    setMergingPairId(pair.id);
    try {
      const res = await apiFetch("/finance/categories/merge", {
        method: "POST",
        body: JSON.stringify({ sourceId, destinationId: targetId }),
      });

      toast({
        title: "Categories merged successfully",
        description: `Merged "${sourceCat.name}" into "${targetCat.name}". Reassigned ${res.affectedCounts?.total || 0} record(s).`,
      });

      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      await queryClient.invalidateQueries({ queryKey: ["ledgerTransactions"] });
      await queryClient.invalidateQueries({ queryKey: ["ledgerSplits"] });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      await queryClient.invalidateQueries({ queryKey: ["rules"] });
    } catch (err: any) {
      console.error("Category merge failed:", err);
      toast({
        title: "Failed to merge categories",
        description: err.message || "An error occurred during merge.",
        variant: "destructive",
      });
    } finally {
      setMergingPairId(null);
    }
  }

  async function handleMergeAllHighConfidence() {
    const highConf = activeSuggestions.filter((s) => s.similarity >= 0.88);
    if (highConf.length === 0) return;
    if (
      !confirm(
        `Merge ${highConf.length} high-confidence duplicate category pairs? All associated transactions will be reassigned to the primary categories.`,
      )
    ) {
      return;
    }

    setBatchMerging(true);
    let successCount = 0;
    try {
      for (const pair of highConf) {
        const catMap = new Map(
          (
            queryClient.getQueryData<ExpenseCategory[]>(["categories"]) ||
            categories
          ).map((c) => [c.id, c]),
        );
        if (!catMap.has(pair.categoryA.id) || !catMap.has(pair.categoryB.id)) {
          continue;
        }

        const targetId = mergeTargets[pair.id] || pair.suggestedTargetId;
        const sourceId =
          targetId === pair.categoryA.id
            ? pair.categoryB.id
            : pair.categoryA.id;

        await apiFetch("/finance/categories/merge", {
          method: "POST",
          body: JSON.stringify({ sourceId, destinationId: targetId }),
        });
        successCount++;
      }

      toast({
        title: "Batch merge complete",
        description: `Successfully merged ${successCount} category pair(s).`,
      });

      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      await queryClient.invalidateQueries({ queryKey: ["ledgerTransactions"] });
      await queryClient.invalidateQueries({ queryKey: ["ledgerSplits"] });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      await queryClient.invalidateQueries({ queryKey: ["rules"] });
    } catch (err: any) {
      toast({
        title: "Batch merge encountered an error",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setBatchMerging(false);
    }
  }

  function openNew() {
    setForm(defaultCategoryForm);
    setDialog({ open: true });
  }

  function openEdit(c: ExpenseCategory) {
    if (c.isSystem) return;
    setForm({
      id: c.id,
      name: c.name,
      group: c.group,
      type: c.type,
      excludeFromExpenses: !!c.excludeFromExpenses,
    });
    setDialog({ open: true, editing: c });
  }

  async function save() {
    if (!form.name.trim() || !form.group.trim()) return;

    const dataToSave = {
      name: form.name.trim(),
      group: form.group.trim(),
      type: form.type,
      excludeFromExpenses:
        form.type === "Expense" ? form.excludeFromExpenses : false,
    };

    if (dialog.editing) {
      await db.expenseCategories.update(dialog.editing.id, dataToSave);
      toast({ title: "Category updated" });
    } else {
      await db.expenseCategories.add({
        id: crypto.randomUUID(),
        ...dataToSave,
      });
      toast({ title: "Category created" });
    }
    await queryClient.invalidateQueries({ queryKey: ["categories"] });
    clearDraft();
    setDialog({ open: false });
  }

  async function remove(id: string, isSystem?: boolean) {
    if (isSystem) return;
    if (
      !confirm(
        "Delete category? Transactions using this category will be uncategorized.",
      )
    )
      return;
    await db.expenseCategories.delete(id);
    await queryClient.invalidateQueries({ queryKey: ["categories"] });
    toast({ title: "Category deleted" });
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function renameGroup() {
    if (
      !renameGroupDialog.newName?.trim() ||
      !renameGroupDialog.oldName ||
      !renameGroupDialog.type
    )
      return;
    const oldName = renameGroupDialog.oldName;
    const newName = renameGroupDialog.newName.trim();
    const type = renameGroupDialog.type;

    const itemsToUpdate = categories
      .filter((c) => c.type === type && c.group === oldName && !c.isSystem)
      .map((item) => ({ ...item, group: newName }));
    if (itemsToUpdate.length > 0) {
      await db.expenseCategories.bulkPut(itemsToUpdate);
    }
    await queryClient.invalidateQueries({ queryKey: ["categories"] });

    toast({ title: `Category group renamed to "${newName}"` });
    setRenameGroupDialog({ open: false });
  }

  async function removeGroup(groupName: string, type: string) {
    const itemsToDelete = categories.filter(
      (c) => c.type === type && c.group === groupName,
    );
    const nonSystemItems = itemsToDelete.filter((c) => !c.isSystem);

    if (nonSystemItems.length === 0) {
      toast({
        title: "No editable categories in this group",
        variant: "destructive",
      });
      return;
    }

    if (
      !confirm(
        `Delete category group "${groupName}"? This will delete ${nonSystemItems.length} sub-categories. Transactions using them will become uncategorized.`,
      )
    )
      return;

    const idsToDelete = nonSystemItems.map((item) => item.id);
    if (idsToDelete.length > 0) {
      await db.expenseCategories.where("id").anyOf(idsToDelete).delete();
    }
    await queryClient.invalidateQueries({ queryKey: ["categories"] });

    toast({ title: `Category group "${groupName}" deleted` });
  }

  function toggleSelectGroup(groupName: string, type: string) {
    const groupItems = categories.filter(
      (c) => c.type === type && c.group === groupName && !c.isSystem,
    );
    const itemIds = groupItems.map((c) => c.id);
    const allSelected =
      itemIds.length > 0 && itemIds.every((id) => selectedIds.has(id));

    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        itemIds.forEach((id) => next.delete(id));
      } else {
        itemIds.forEach((id) => next.add(id));
      }
      return next;
    });
  }

  async function bulkDelete() {
    if (
      !confirm(
        `Delete ${selectedIds.size} categories? Transactions using them will become uncategorized.`,
      )
    )
      return;
    const idsToDelete = categories
      .filter((c) => selectedIds.has(c.id) && !c.isSystem)
      .map((c) => c.id);
    if (idsToDelete.length > 0) {
      await db.expenseCategories.where("id").anyOf(idsToDelete).delete();
    }
    await queryClient.invalidateQueries({ queryKey: ["categories"] });
    setSelectedIds(new Set());
    toast({ title: "Categories deleted" });
  }

  async function bulkSave() {
    const updates: any = {};
    if (bulkForm.group) updates.group = bulkForm.group;
    if (bulkForm.type) updates.type = bulkForm.type;

    if (bulkForm.excludeFromExpenses === "Exclude") {
      updates.excludeFromExpenses = true;
    } else if (bulkForm.excludeFromExpenses === "Include") {
      updates.excludeFromExpenses = false;
    }

    if (Object.keys(updates).length === 0) {
      setBulkEditOpen(false);
      return;
    }

    const updatedItems = categories
      .filter((c) => selectedIds.has(c.id) && !c.isSystem)
      .map((c) => {
        const nextType = updates.type || c.type;
        const nextExclude =
          nextType === "Expense"
            ? updates.excludeFromExpenses !== undefined
              ? updates.excludeFromExpenses
              : c.excludeFromExpenses
            : false;
        return {
          ...c,
          ...updates,
          excludeFromExpenses: nextExclude,
        };
      });
    if (updatedItems.length > 0) {
      await db.expenseCategories.bulkPut(updatedItems);
    }
    await queryClient.invalidateQueries({ queryKey: ["categories"] });
    setBulkEditOpen(false);
    setSelectedIds(new Set());
    setBulkForm({});
    toast({ title: "Categories updated" });
  }

  async function handleToggleExclude(id: string, exclude: boolean) {
    await db.expenseCategories.update(id, { excludeFromExpenses: exclude });
    await queryClient.invalidateQueries({ queryKey: ["categories"] });
    toast({
      title: exclude
        ? "Category excluded from expense totals"
        : "Category included in expense totals",
    });
  }

  async function handleToggleExcludeGroup(groupName: string, exclude: boolean) {
    const groupItems = categories.filter(
      (c) => c.type === "Expense" && c.group === groupName,
    );
    for (const item of groupItems) {
      await db.expenseCategories.update(item.id, {
        excludeFromExpenses: exclude,
      });
    }
    await queryClient.invalidateQueries({ queryKey: ["categories"] });
    toast({
      title: exclude
        ? `Group "${groupName}" excluded from expense totals`
        : `Group "${groupName}" included in expense totals`,
    });
  }

  const filteredCategories = useMemo(() => {
    if (!searchTerm.trim()) return categories;
    const term = searchTerm.toLowerCase();
    return categories.filter(
      (c) =>
        c.name.toLowerCase().includes(term) ||
        c.group.toLowerCase().includes(term),
    );
  }, [categories, searchTerm]);

  // Group categories by Type, then by Group
  const grouped = (filteredCategories || []).reduce(
    (acc, cat) => {
      if (!acc[cat.type]) acc[cat.type] = {};
      if (!acc[cat.type][cat.group]) acc[cat.type][cat.group] = [];
      acc[cat.type][cat.group].push(cat);
      return acc;
    },
    {} as Record<string, Record<string, ExpenseCategory[]>>,
  );

  return (
    <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold">Categories</h1>
          <p className="text-muted-foreground text-xs sm:text-sm">
            Manage income and expense categories
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            onClick={() => setDedupDialogOpen(true)}
            variant="outline"
            size="sm"
            className="h-8 px-2.5 text-xs font-semibold shrink-0 gap-1.5 border-amber-300 dark:border-amber-700/60 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            <span>Deduplicate</span>
            {activeSuggestions.length > 0 && (
              <Badge
                variant="secondary"
                className="ml-1 px-1.5 py-0 text-[10px] bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 border-none"
              >
                {activeSuggestions.length}
              </Badge>
            )}
          </Button>
          <Button
            onClick={openNew}
            size="sm"
            className="h-8 px-2.5 text-xs font-semibold shrink-0"
          >
            <Plus className="h-4 w-4 mr-1" /> Add Category
          </Button>
        </div>
      </div>

      {categories.length > 0 && (
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search categories or groups..."
            className="pl-8 h-9 text-sm"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      )}

      {selectedIds.size > 0 && (
        <div className="bg-muted/50 border rounded-lg p-3 flex items-center justify-between">
          <span className="text-sm font-medium">
            {selectedIds.size} selected
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setBulkEditOpen(true)}
            >
              Edit Selected
            </Button>
            <Button size="sm" variant="destructive" onClick={bulkDelete}>
              Delete Selected
            </Button>
          </div>
        </div>
      )}

      {(categories || []).length === 0 && (
        <div className="text-center py-16 text-muted-foreground border rounded-lg border-dashed mt-4">
          <Tags className="h-8 w-8 mx-auto mb-3 opacity-40" />
          <p>No categories yet. Add some to organize your transactions.</p>
        </div>
      )}

      {filteredCategories.length === 0 && categories.length > 0 && (
        <div className="text-center py-12 text-muted-foreground border rounded-lg border-dashed mt-4">
          <p>No matching categories found for "{searchTerm}"</p>
        </div>
      )}

      <div className="space-y-6 mt-4">
        {["Expense", "Income", "Transfer"].map((type) => {
          if (!grouped[type]) return null;
          return (
            <div
              key={type}
              className="space-y-3 bg-card p-4 rounded-lg border shadow-sm"
            >
              <h2 className="text-lg font-bold border-b pb-2 text-foreground">
                {type} Categories
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm text-left">
                  <thead>
                    <tr className="border-b border-border/60 text-xs font-semibold text-muted-foreground uppercase bg-muted/30">
                      <th className="px-4 py-2 w-12 text-center">Select</th>
                      <th className="px-4 py-2 w-16 text-center">Edit</th>
                      <th className="px-4 py-2">Category / Sub-category</th>
                      {type === "Expense" && (
                        <th className="px-4 py-2 w-24 text-center">
                          Exclude Total
                        </th>
                      )}
                      <th className="px-4 py-2 w-16 text-center">Delete</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.keys(grouped[type])
                      .sort()
                      .map((groupName) => {
                        const groupKey = `${type}:${groupName}`;
                        const isCollapsed = collapsedGroups.has(groupKey);
                        const groupItems = grouped[type][groupName].sort(
                          (a, b) => a.name.localeCompare(b.name),
                        );
                        const editableItems = groupItems.filter(
                          (c) => !c.isSystem,
                        );
                        const allSelected =
                          editableItems.length > 0 &&
                          editableItems.every((id) => selectedIds.has(id.id));
                        const isSomeSelected =
                          editableItems.some((id) => selectedIds.has(id.id)) &&
                          !allSelected;

                        return (
                          <Fragment key={groupName}>
                            {/* Parent Row (Group) */}
                            <tr className="border-b border-border/40 bg-muted/10 hover:bg-muted/20 transition-colors font-medium">
                              <td className="px-4 py-3 text-center">
                                {editableItems.length > 0 && (
                                  <Checkbox
                                    checked={allSelected}
                                    onCheckedChange={() =>
                                      toggleSelectGroup(groupName, type)
                                    }
                                    className={
                                      isSomeSelected ? "opacity-50" : ""
                                    }
                                  />
                                )}
                              </td>
                              <td className="px-4 py-3 text-center">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setRenameGroupDialog({
                                      open: true,
                                      type,
                                      oldName: groupName,
                                      newName: groupName,
                                    });
                                  }}
                                  title="Rename Category Group"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                              </td>
                              <td
                                className="px-4 py-3 flex items-center gap-2 cursor-pointer select-none"
                                onClick={() => {
                                  setCollapsedGroups((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(groupKey))
                                      next.delete(groupKey);
                                    else next.add(groupKey);
                                    return next;
                                  });
                                }}
                              >
                                <span className="text-muted-foreground shrink-0">
                                  {isCollapsed ? (
                                    <ChevronRight className="h-4 w-4" />
                                  ) : (
                                    <ChevronDown className="h-4 w-4" />
                                  )}
                                </span>
                                <span className="font-bold text-foreground">
                                  {groupName}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                  ({groupItems.length} items)
                                </span>
                              </td>
                              {type === "Expense" && (
                                <td
                                  className="px-4 py-3 text-center"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Checkbox
                                    checked={
                                      groupItems.length > 0 &&
                                      groupItems.every(
                                        (c) => c.excludeFromExpenses,
                                      )
                                        ? true
                                        : groupItems.some(
                                              (c) => c.excludeFromExpenses,
                                            )
                                          ? "indeterminate"
                                          : false
                                    }
                                    onCheckedChange={(checked) =>
                                      handleToggleExcludeGroup(
                                        groupName,
                                        checked === "indeterminate"
                                          ? true
                                          : !!checked,
                                      )
                                    }
                                  />
                                </td>
                              )}
                              <td className="px-4 py-3 text-center">
                                {editableItems.length > 0 && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 text-destructive hover:bg-destructive/10"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      removeGroup(groupName, type);
                                    }}
                                    title="Delete Category Group"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </td>
                            </tr>

                            {/* Sub-category Rows */}
                            {!isCollapsed &&
                              groupItems.map((cat) => (
                                <tr
                                  key={cat.id}
                                  className="border-b border-border/20 hover:bg-muted/10 transition-colors"
                                >
                                  <td className="px-4 py-2.5 text-center">
                                    {!cat.isSystem && (
                                      <Checkbox
                                        checked={selectedIds.has(cat.id)}
                                        onCheckedChange={() =>
                                          toggleSelect(cat.id)
                                        }
                                      />
                                    )}
                                  </td>
                                  <td className="px-4 py-2.5 text-center">
                                    {!cat.isSystem && (
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                        onClick={() => openEdit(cat)}
                                        title="Edit Sub-category"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </Button>
                                    )}
                                  </td>
                                  <td className="px-8 py-2.5 flex items-center gap-2 text-muted-foreground">
                                    <span className="text-xs">└─</span>
                                    <span className="text-foreground">
                                      {cat.name}
                                    </span>
                                    {cat.isSystem && (
                                      <Badge
                                        variant="secondary"
                                        className="text-[9px] scale-90 px-1 py-0 bg-muted text-muted-foreground font-mono"
                                      >
                                        System
                                      </Badge>
                                    )}
                                  </td>
                                  {type === "Expense" && (
                                    <td className="px-4 py-2.5 text-center">
                                      <Checkbox
                                        checked={!!cat.excludeFromExpenses}
                                        onCheckedChange={(checked) =>
                                          handleToggleExclude(cat.id, !!checked)
                                        }
                                      />
                                    </td>
                                  )}
                                  <td className="px-4 py-2.5 text-center">
                                    {!cat.isSystem && (
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-7 w-7 text-destructive hover:bg-destructive/10"
                                        onClick={() => remove(cat.id)}
                                        title="Delete Sub-category"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                          </Fragment>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>

      <Dialog open={dialog.open} onOpenChange={(o) => setDialog({ open: o })}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog.editing ? "Edit Category" : "New Category"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Category Name</Label>
              <Input
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                placeholder="e.g. Groceries"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Type</Label>
                <Select
                  value={form.type}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, type: v as any }))
                  }
                  disabled={!!dialog.editing}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Expense">Expense</SelectItem>
                    <SelectItem value="Income">Income</SelectItem>
                    <SelectItem value="Transfer">Transfer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Group</Label>
                <Input
                  value={form.group}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, group: e.target.value }))
                  }
                  placeholder="e.g. Food"
                />
              </div>
            </div>
            {form.type === "Expense" && (
              <div className="flex items-center space-x-2 pt-2">
                <Checkbox
                  id="excludeFromExpenses"
                  checked={form.excludeFromExpenses}
                  onCheckedChange={(checked) =>
                    setForm((f) => ({ ...f, excludeFromExpenses: !!checked }))
                  }
                />
                <Label
                  htmlFor="excludeFromExpenses"
                  className="text-sm font-medium leading-none cursor-pointer"
                >
                  Exclude from total expenses
                </Label>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDialog({ open: false })}
            >
              Cancel
            </Button>
            <Button onClick={save}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkEditOpen} onOpenChange={setBulkEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Bulk Edit Categories</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select
                value={bulkForm.type}
                onValueChange={(v) =>
                  setBulkForm((f) => ({ ...f, type: v as any }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Leave unchanged" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Expense">Expense</SelectItem>
                  <SelectItem value="Income">Income</SelectItem>
                  <SelectItem value="Transfer">Transfer</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Group</Label>
              <Input
                value={bulkForm.group || ""}
                onChange={(e) =>
                  setBulkForm((f) => ({ ...f, group: e.target.value }))
                }
                placeholder="Leave empty to keep existing group"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Expense Total Exclusion</Label>
              <Select
                value={bulkForm.excludeFromExpenses || ""}
                onValueChange={(v) =>
                  setBulkForm((f) => ({ ...f, excludeFromExpenses: v as any }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Leave unchanged" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Include">
                    Include in Expense Totals (Default)
                  </SelectItem>
                  <SelectItem value="Exclude">
                    Exclude from Expense Totals
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkEditOpen(false)}>
              Cancel
            </Button>
            <Button onClick={bulkSave}>
              Apply to {selectedIds.size} items
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename Group Dialog */}
      <Dialog
        open={renameGroupDialog.open}
        onOpenChange={(o) => setRenameGroupDialog((d) => ({ ...d, open: o }))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename Category Group</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Group Name</Label>
              <Input
                value={renameGroupDialog.newName || ""}
                onChange={(e) =>
                  setRenameGroupDialog((d) => ({
                    ...d,
                    newName: e.target.value,
                  }))
                }
                placeholder="e.g. Food & Dining"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() =>
                setRenameGroupDialog((d) => ({ ...d, open: false }))
              }
            >
              Cancel
            </Button>
            <Button onClick={renameGroup}>Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Category Deduplication & Merger Dialog */}
      <Dialog open={dedupDialogOpen} onOpenChange={setDedupDialogOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[88vh] flex flex-col p-6">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-amber-500" />
              <DialogTitle>Category & Sub-category Deduplication</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Finney evaluates categories in{" "}
              <strong>category:subcategory</strong> format. Deduplication
              detects duplicate sub-categories within the same parent category
              (e.g., <em>Food:Groceries</em> ↔ <em>Food:Grocery</em>) and across
              equivalent categories. Review suggestions and merge them with a
              single click.
            </DialogDescription>
          </DialogHeader>

          {/* Level Filter Controls */}
          {activeSuggestions.length > 0 && (
            <div className="flex items-center justify-between gap-2 border-b pb-2.5 pt-1 text-xs">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Button
                  size="sm"
                  variant={subcatFilter === "all" ? "default" : "outline"}
                  className="h-7 text-xs px-2.5"
                  onClick={() => setSubcatFilter("all")}
                >
                  All Duplicates ({activeSuggestions.length})
                </Button>
                <Button
                  size="sm"
                  variant={
                    subcatFilter === "same_parent" ? "default" : "outline"
                  }
                  className="h-7 text-xs px-2.5"
                  onClick={() => setSubcatFilter("same_parent")}
                >
                  Within Same Category (
                  {
                    activeSuggestions.filter((s) => s.isSameParentCategory)
                      .length
                  }
                  )
                </Button>
                <Button
                  size="sm"
                  variant={
                    subcatFilter === "cross_parent" ? "default" : "outline"
                  }
                  className="h-7 text-xs px-2.5"
                  onClick={() => setSubcatFilter("cross_parent")}
                >
                  Cross-Category (
                  {
                    activeSuggestions.filter((s) => !s.isSameParentCategory)
                      .length
                  }
                  )
                </Button>
              </div>

              {activeSuggestions.some((s) => s.similarity >= 0.88) && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs border-amber-300 dark:border-amber-700 bg-amber-100/60 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200 hover:bg-amber-200 shrink-0"
                  onClick={handleMergeAllHighConfidence}
                  disabled={batchMerging}
                >
                  <GitMerge className="h-3.5 w-3.5 mr-1" />
                  {batchMerging ? "Merging..." : `Merge High Confidence (≥88%)`}
                </Button>
              )}
            </div>
          )}

          <div className="flex-1 overflow-y-auto pr-1 my-3 space-y-4">
            {displayedSuggestions.length === 0 ? (
              <div className="text-center py-12 border border-dashed rounded-lg space-y-3 bg-muted/10">
                <div className="h-10 w-10 rounded-full bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                  <Check className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-sm">
                    No Duplicate Categories Detected
                  </h3>
                  <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                    {subcatFilter === "all"
                      ? "All your categories and sub-categories appear unique and distinct."
                      : "No duplicates match the selected filter."}
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {displayedSuggestions.map((pair) => {
                  const chosenTargetId =
                    mergeTargets[pair.id] || pair.suggestedTargetId;
                  const isMerging = mergingPairId === pair.id;

                  const catA = pair.categoryA;
                  const catB = pair.categoryB;
                  const isTargetA = chosenTargetId === catA.id;
                  const isTargetB = chosenTargetId === catB.id;

                  return (
                    <div
                      key={pair.id}
                      className="border border-border/80 rounded-lg p-3.5 bg-card/60 hover:bg-card transition-colors space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge
                            variant="outline"
                            className={`text-xs font-semibold px-2 py-0.5 ${
                              pair.similarity >= 0.9
                                ? "border-rose-300 bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                                : pair.similarity >= 0.8
                                  ? "border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                                  : "border-blue-300 bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300"
                            }`}
                          >
                            {Math.round(pair.similarity * 100)}% Match
                          </Badge>

                          {pair.isSameParentCategory ? (
                            <Badge
                              variant="outline"
                              className="text-[10px] py-0 px-1.5 font-medium border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                            >
                              Sub-category level in "{pair.parsedA.category}"
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-[10px] py-0 px-1.5 font-medium border-purple-300 bg-purple-50 text-purple-800 dark:bg-purple-950/40 dark:text-purple-300"
                            >
                              Cross-Category ({pair.parsedA.category} ↔{" "}
                              {pair.parsedB.category})
                            </Badge>
                          )}

                          <div className="flex items-center gap-1.5 flex-wrap">
                            {pair.reasons.map((r, i) => (
                              <span
                                key={i}
                                className="text-[10px] bg-muted px-1.5 py-0.5 rounded text-muted-foreground font-medium"
                              >
                                {r}
                              </span>
                            ))}
                          </div>
                        </div>

                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                          onClick={() =>
                            setDismissedPairIds((prev) =>
                              new Set(prev).add(pair.id),
                            )
                          }
                        >
                          <X className="h-3 w-3 mr-1" /> Dismiss
                        </Button>
                      </div>

                      {/* Interactive Side-by-Side Comparison */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {/* Option A */}
                        <div
                          onClick={() => {
                            if (!catA.isSystem && catB.isSystem) return;
                            setMergeTargets((prev) => ({
                              ...prev,
                              [pair.id]: catA.id,
                            }));
                          }}
                          className={`p-3 rounded-lg border cursor-pointer transition-all ${
                            isTargetA
                              ? "border-primary/60 bg-primary/5 ring-1 ring-primary/40"
                              : "border-border/60 bg-muted/20 hover:border-border hover:bg-muted/40"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-sm font-mono text-foreground">
                                  {pair.parsedA.fullPath}
                                </span>
                                {catA.isSystem && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] py-0 px-1 text-blue-600 bg-blue-50 border-blue-200"
                                  >
                                    System
                                  </Badge>
                                )}
                              </div>
                              <div className="text-xs text-muted-foreground mt-1 flex items-center gap-1 flex-wrap">
                                <span className="bg-muted/80 px-1.5 py-0.2 rounded text-[10px]">
                                  Category:{" "}
                                  <strong>{pair.parsedA.category}</strong>
                                </span>
                                <span>:</span>
                                <span className="bg-muted/80 px-1.5 py-0.2 rounded text-[10px]">
                                  Subcategory:{" "}
                                  <strong>{pair.parsedA.subcategory}</strong>
                                </span>
                                <span className="text-[10px]">
                                  • {catA.type}
                                </span>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <Badge
                                variant="secondary"
                                className={`text-[10px] ${
                                  isTargetA
                                    ? "bg-primary text-primary-foreground font-semibold"
                                    : "bg-muted text-muted-foreground"
                                }`}
                              >
                                {isTargetA
                                  ? "KEEP AS TARGET"
                                  : "MERGE & REMOVE"}
                              </Badge>
                            </div>
                          </div>
                          <div className="mt-2 text-[11px] text-muted-foreground flex items-center justify-between">
                            <span>
                              Usage: {pair.usageA || 0} transaction
                              {(pair.usageA || 0) === 1 ? "" : "s"}
                            </span>
                            <span className="text-primary font-medium text-[10px]">
                              {isTargetA
                                ? "✓ Primary destination"
                                : "Will be merged into target"}
                            </span>
                          </div>
                        </div>

                        {/* Option B */}
                        <div
                          onClick={() => {
                            if (!catB.isSystem && catA.isSystem) return;
                            setMergeTargets((prev) => ({
                              ...prev,
                              [pair.id]: catB.id,
                            }));
                          }}
                          className={`p-3 rounded-lg border cursor-pointer transition-all ${
                            isTargetB
                              ? "border-primary/60 bg-primary/5 ring-1 ring-primary/40"
                              : "border-border/60 bg-muted/20 hover:border-border hover:bg-muted/40"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-sm font-mono text-foreground">
                                  {pair.parsedB.fullPath}
                                </span>
                                {catB.isSystem && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] py-0 px-1 text-blue-600 bg-blue-50 border-blue-200"
                                  >
                                    System
                                  </Badge>
                                )}
                              </div>
                              <div className="text-xs text-muted-foreground mt-1 flex items-center gap-1 flex-wrap">
                                <span className="bg-muted/80 px-1.5 py-0.2 rounded text-[10px]">
                                  Category:{" "}
                                  <strong>{pair.parsedB.category}</strong>
                                </span>
                                <span>:</span>
                                <span className="bg-muted/80 px-1.5 py-0.2 rounded text-[10px]">
                                  Subcategory:{" "}
                                  <strong>{pair.parsedB.subcategory}</strong>
                                </span>
                                <span className="text-[10px]">
                                  • {catB.type}
                                </span>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <Badge
                                variant="secondary"
                                className={`text-[10px] ${
                                  isTargetB
                                    ? "bg-primary text-primary-foreground font-semibold"
                                    : "bg-muted text-muted-foreground"
                                }`}
                              >
                                {isTargetB
                                  ? "KEEP AS TARGET"
                                  : "MERGE & REMOVE"}
                              </Badge>
                            </div>
                          </div>
                          <div className="mt-2 text-[11px] text-muted-foreground flex items-center justify-between">
                            <span>
                              Usage: {pair.usageB || 0} transaction
                              {(pair.usageB || 0) === 1 ? "" : "s"}
                            </span>
                            <span className="text-primary font-medium text-[10px]">
                              {isTargetB
                                ? "✓ Primary destination"
                                : "Will be merged into target"}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Merge Action bar for this pair */}
                      <div className="flex items-center justify-between pt-1 text-xs">
                        <span className="text-muted-foreground text-[11px]">
                          Clicking merge will reassign all records from{" "}
                          <strong>
                            {isTargetA
                              ? pair.parsedB.fullPath
                              : pair.parsedA.fullPath}
                          </strong>{" "}
                          to{" "}
                          <strong>
                            {isTargetA
                              ? pair.parsedA.fullPath
                              : pair.parsedB.fullPath}
                          </strong>{" "}
                          and delete the source sub-category.
                        </span>
                        <Button
                          size="sm"
                          className="h-7 text-xs font-semibold gap-1.5"
                          onClick={() => mergeCategories(pair)}
                          disabled={isMerging || batchMerging}
                        >
                          <GitMerge className="h-3.5 w-3.5" />
                          {isMerging ? "Merging..." : "Merge Sub-category"}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <DialogFooter className="flex justify-between items-center sm:justify-between border-t pt-3">
            <span className="text-xs text-muted-foreground">
              {displayedSuggestions.length} of {activeSuggestions.length}{" "}
              suggestion{activeSuggestions.length === 1 ? "" : "s"} shown
            </span>
            <Button variant="outline" onClick={() => setDedupDialogOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
