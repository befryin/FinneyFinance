import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports } from '../hooks/useFinanceData';
import { useFormDraft } from '../hooks/useFormDraft';
import { useState, Fragment, useMemo } from 'react';
import { db, type ExpenseCategory } from '@/lib/db';
import { Plus, Pencil, Trash2, Tags, ChevronRight, ChevronDown, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { useQueryClient } from '@tanstack/react-query';

type CategoryForm = {
  name: string;
  group: string;
  type: 'Expense' | 'Income' | 'Transfer';
  excludeFromExpenses: boolean;
};

const defaultCategoryForm: CategoryForm = {
  name: '',
  group: 'General',
  type: 'Expense',
  excludeFromExpenses: false,
};

export default function Categories() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<{ open: boolean; editing?: ExpenseCategory }>({ open: false });
  const [form, setForm, clearDraft] = useFormDraft<CategoryForm & { id?: string }>('finney_category_draft', defaultCategoryForm);

  // Group renaming state
  const [renameGroupDialog, setRenameGroupDialog] = useState<{ open: boolean; type?: string; oldName?: string; newName?: string }>({ open: false });

  // Collapse/Expand state for category groups
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  // Bulk Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState<{ group?: string; type?: CategoryForm['type'] | ''; excludeFromExpenses?: 'Include' | 'Exclude' | '' }>({});
  const [searchTerm, setSearchTerm] = useState('');

  const categories = useCategories().data || [];

  function openNew() {
    setForm(defaultCategoryForm);
    setDialog({ open: true });
  }

  function openEdit(c: ExpenseCategory) {
    if (c.isSystem) return;
    setForm({ id: c.id, name: c.name, group: c.group, type: c.type, excludeFromExpenses: !!c.excludeFromExpenses });
    setDialog({ open: true, editing: c });
  }

  async function save() {
    if (!form.name.trim() || !form.group.trim()) return;
    
    const dataToSave = {
      name: form.name.trim(),
      group: form.group.trim(),
      type: form.type,
      excludeFromExpenses: form.type === 'Expense' ? form.excludeFromExpenses : false,
    };

    if (dialog.editing) {
      await db.expenseCategories.update(dialog.editing.id, dataToSave);
      toast({ title: 'Category updated' });
    } else {
      await db.expenseCategories.add({
        id: crypto.randomUUID(),
        ...dataToSave,
      });
      toast({ title: 'Category created' });
    }
    await queryClient.invalidateQueries({ queryKey: ['categories'] });
    clearDraft();
    setDialog({ open: false });
  }

  async function remove(id: string, isSystem?: boolean) {
    if (isSystem) return;
    if (!confirm('Delete category? Transactions using this category will be uncategorized.')) return;
    await db.expenseCategories.delete(id);
    await queryClient.invalidateQueries({ queryKey: ['categories'] });
    toast({ title: 'Category deleted' });
  }

  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function renameGroup() {
    if (!renameGroupDialog.newName?.trim() || !renameGroupDialog.oldName || !renameGroupDialog.type) return;
    const oldName = renameGroupDialog.oldName;
    const newName = renameGroupDialog.newName.trim();
    const type = renameGroupDialog.type;

    const itemsToUpdate = categories.filter(c => c.type === type && c.group === oldName);
    for (const item of itemsToUpdate) {
      await db.expenseCategories.update(item.id, { group: newName });
    }
    await queryClient.invalidateQueries({ queryKey: ['categories'] });

    toast({ title: `Category group renamed to "${newName}"` });
    setRenameGroupDialog({ open: false });
  }

  async function removeGroup(groupName: string, type: string) {
    const itemsToDelete = categories.filter(c => c.type === type && c.group === groupName);
    const nonSystemItems = itemsToDelete.filter(c => !c.isSystem);

    if (nonSystemItems.length === 0) {
      toast({ title: 'No editable categories in this group', variant: 'destructive' });
      return;
    }

    if (!confirm(`Delete category group "${groupName}"? This will delete ${nonSystemItems.length} sub-categories. Transactions using them will become uncategorized.`)) return;

    for (const item of nonSystemItems) {
      await db.expenseCategories.delete(item.id);
    }
    await queryClient.invalidateQueries({ queryKey: ['categories'] });

    toast({ title: `Category group "${groupName}" deleted` });
  }

  function toggleSelectGroup(groupName: string, type: string) {
    const groupItems = categories.filter(c => c.type === type && c.group === groupName && !c.isSystem);
    const itemIds = groupItems.map(c => c.id);
    const allSelected = itemIds.length > 0 && itemIds.every(id => selectedIds.has(id));

    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allSelected) {
        itemIds.forEach(id => next.delete(id));
      } else {
        itemIds.forEach(id => next.add(id));
      }
      return next;
    });
  }

  async function bulkDelete() {
    if (!confirm(`Delete ${selectedIds.size} categories? Transactions using them will become uncategorized.`)) return;
    for (const id of Array.from(selectedIds)) {
      const c = categories.find(x => x.id === id);
      if (c && !c.isSystem) {
        await db.expenseCategories.delete(id);
      }
    }
    await queryClient.invalidateQueries({ queryKey: ['categories'] });
    setSelectedIds(new Set());
    toast({ title: 'Categories deleted' });
  }

  async function bulkSave() {
    const updates: any = {};
    if (bulkForm.group) updates.group = bulkForm.group;
    if (bulkForm.type) updates.type = bulkForm.type;
    
    if (bulkForm.excludeFromExpenses === 'Exclude') {
      updates.excludeFromExpenses = true;
    } else if (bulkForm.excludeFromExpenses === 'Include') {
      updates.excludeFromExpenses = false;
    }

    if (Object.keys(updates).length === 0) {
      setBulkEditOpen(false);
      return;
    }

    for (const id of Array.from(selectedIds)) {
      const c = categories.find(x => x.id === id);
      if (c && !c.isSystem) {
        const nextType = updates.type || c.type;
        const nextExclude = nextType === 'Expense' ? (updates.excludeFromExpenses !== undefined ? updates.excludeFromExpenses : c.excludeFromExpenses) : false;
        await db.expenseCategories.update(id, {
          ...updates,
          excludeFromExpenses: nextExclude
        });
      }
    }
    await queryClient.invalidateQueries({ queryKey: ['categories'] });
    setBulkEditOpen(false);
    setSelectedIds(new Set());
    setBulkForm({});
    toast({ title: 'Categories updated' });
  }

  async function handleToggleExclude(id: string, exclude: boolean) {
    await db.expenseCategories.update(id, { excludeFromExpenses: exclude });
    await queryClient.invalidateQueries({ queryKey: ['categories'] });
    toast({ title: exclude ? 'Category excluded from expense totals' : 'Category included in expense totals' });
  }

  async function handleToggleExcludeGroup(groupName: string, exclude: boolean) {
    const groupItems = categories.filter(c => c.type === 'Expense' && c.group === groupName);
    for (const item of groupItems) {
      await db.expenseCategories.update(item.id, { excludeFromExpenses: exclude });
    }
    await queryClient.invalidateQueries({ queryKey: ['categories'] });
    toast({ title: exclude ? `Group "${groupName}" excluded from expense totals` : `Group "${groupName}" included in expense totals` });
  }

  const filteredCategories = useMemo(() => {
    if (!searchTerm.trim()) return categories;
    const term = searchTerm.toLowerCase();
    return categories.filter(c => 
      c.name.toLowerCase().includes(term) || 
      c.group.toLowerCase().includes(term)
    );
  }, [categories, searchTerm]);

  // Group categories by Type, then by Group
  const grouped = (filteredCategories || []).reduce((acc, cat) => {
    if (!acc[cat.type]) acc[cat.type] = {};
    if (!acc[cat.type][cat.group]) acc[cat.type][cat.group] = [];
    acc[cat.type][cat.group].push(cat);
    return acc;
  }, {} as Record<string, Record<string, ExpenseCategory[]>>);

  return (
    <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold">Categories</h1>
          <p className="text-muted-foreground text-xs sm:text-sm">Manage income and expense categories</p>
        </div>
        <Button onClick={openNew} size="sm" className="h-8 px-2.5 text-xs font-semibold shrink-0">
          <Plus className="h-4 w-4 mr-1" /> Add Category
        </Button>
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
          <span className="text-sm font-medium">{selectedIds.size} selected</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setBulkEditOpen(true)}>Edit Selected</Button>
            <Button size="sm" variant="destructive" onClick={bulkDelete}>Delete Selected</Button>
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
        {['Expense', 'Income', 'Transfer'].map(type => {
          if (!grouped[type]) return null;
          return (
            <div key={type} className="space-y-3 bg-card p-4 rounded-lg border shadow-sm">
              <h2 className="text-lg font-bold border-b pb-2 text-foreground">{type} Categories</h2>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm text-left">
                  <thead>
                    <tr className="border-b border-border/60 text-xs font-semibold text-muted-foreground uppercase bg-muted/30">
                      <th className="px-4 py-2 w-12 text-center">Select</th>
                      <th className="px-4 py-2 w-16 text-center">Edit</th>
                      <th className="px-4 py-2">Category / Sub-category</th>
                      {type === 'Expense' && <th className="px-4 py-2 w-24 text-center">Exclude Total</th>}
                      <th className="px-4 py-2 w-16 text-center">Delete</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.keys(grouped[type]).sort().map(groupName => {
                      const groupKey = `${type}:${groupName}`;
                      const isCollapsed = collapsedGroups.has(groupKey);
                      const groupItems = grouped[type][groupName].sort((a, b) => a.name.localeCompare(b.name));
                      const editableItems = groupItems.filter(c => !c.isSystem);
                      const allSelected = editableItems.length > 0 && editableItems.every(id => selectedIds.has(id.id));
                      const isSomeSelected = editableItems.some(id => selectedIds.has(id.id)) && !allSelected;

                      return (
                        <Fragment key={groupName}>
                          {/* Parent Row (Group) */}
                          <tr className="border-b border-border/40 bg-muted/10 hover:bg-muted/20 transition-colors font-medium">
                            <td className="px-4 py-3 text-center">
                              {editableItems.length > 0 && (
                                <Checkbox
                                  checked={allSelected}
                                  onCheckedChange={() => toggleSelectGroup(groupName, type)}
                                  className={isSomeSelected ? "opacity-50" : ""}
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
                                  setRenameGroupDialog({ open: true, type, oldName: groupName, newName: groupName });
                                }}
                                title="Rename Category Group"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            </td>
                            <td className="px-4 py-3 flex items-center gap-2 cursor-pointer select-none" onClick={() => {
                              setCollapsedGroups(prev => {
                                const next = new Set(prev);
                                if (next.has(groupKey)) next.delete(groupKey);
                                else next.add(groupKey);
                                return next;
                              });
                            }}>
                              <span className="text-muted-foreground shrink-0">
                                {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                              </span>
                              <span className="font-bold text-foreground">{groupName}</span>
                              <span className="text-xs text-muted-foreground">({groupItems.length} items)</span>
                            </td>
                            {type === 'Expense' && (
                              <td className="px-4 py-3 text-center" onClick={(e) => e.stopPropagation()}>
                                <Checkbox
                                  checked={
                                    groupItems.length > 0 && groupItems.every(c => c.excludeFromExpenses)
                                      ? true
                                      : groupItems.some(c => c.excludeFromExpenses)
                                      ? "indeterminate"
                                      : false
                                  }
                                  onCheckedChange={(checked) => handleToggleExcludeGroup(groupName, checked === 'indeterminate' ? true : !!checked)}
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
                          {!isCollapsed && groupItems.map(cat => (
                            <tr key={cat.id} className="border-b border-border/20 hover:bg-muted/10 transition-colors">
                              <td className="px-4 py-2.5 text-center">
                                {!cat.isSystem && (
                                  <Checkbox
                                    checked={selectedIds.has(cat.id)}
                                    onCheckedChange={() => toggleSelect(cat.id)}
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
                                <span className="text-foreground">{cat.name}</span>
                                {cat.isSystem && <Badge variant="secondary" className="text-[9px] scale-90 px-1 py-0 bg-muted text-muted-foreground font-mono">System</Badge>}
                              </td>
                              {type === 'Expense' && (
                                <td className="px-4 py-2.5 text-center">
                                  <Checkbox
                                    checked={!!cat.excludeFromExpenses}
                                    onCheckedChange={(checked) => handleToggleExclude(cat.id, !!checked)}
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

      <Dialog open={dialog.open} onOpenChange={o => setDialog({ open: o })}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialog.editing ? 'Edit Category' : 'New Category'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Category Name</Label>
              <Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Groceries" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Type</Label>
                <Select value={form.type} onValueChange={v => setForm(f => ({ ...f, type: v as any }))} disabled={!!dialog.editing}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Expense">Expense</SelectItem>
                    <SelectItem value="Income">Income</SelectItem>
                    <SelectItem value="Transfer">Transfer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Group</Label>
                <Input value={form.group} onChange={e => setForm(f => ({ ...f, group: e.target.value }))} placeholder="e.g. Food" />
              </div>
            </div>
            {form.type === 'Expense' && (
              <div className="flex items-center space-x-2 pt-2">
                <Checkbox
                  id="excludeFromExpenses"
                  checked={form.excludeFromExpenses}
                  onCheckedChange={checked => setForm(f => ({ ...f, excludeFromExpenses: !!checked }))}
                />
                <Label htmlFor="excludeFromExpenses" className="text-sm font-medium leading-none cursor-pointer">
                  Exclude from total expenses
                </Label>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog({ open: false })}>Cancel</Button>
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
              <Select value={bulkForm.type} onValueChange={v => setBulkForm(f => ({ ...f, type: v as any }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Expense">Expense</SelectItem>
                  <SelectItem value="Income">Income</SelectItem>
                  <SelectItem value="Transfer">Transfer</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Group</Label>
              <Input value={bulkForm.group || ''} onChange={e => setBulkForm(f => ({ ...f, group: e.target.value }))} placeholder="Leave empty to keep existing group" />
            </div>
            <div className="space-y-1.5">
              <Label>Expense Total Exclusion</Label>
              <Select value={bulkForm.excludeFromExpenses || ''} onValueChange={v => setBulkForm(f => ({ ...f, excludeFromExpenses: v as any }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Include">Include in Expense Totals (Default)</SelectItem>
                  <SelectItem value="Exclude">Exclude from Expense Totals</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkEditOpen(false)}>Cancel</Button>
            <Button onClick={bulkSave}>Apply to {selectedIds.size} items</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename Group Dialog */}
      <Dialog open={renameGroupDialog.open} onOpenChange={o => setRenameGroupDialog(d => ({ ...d, open: o }))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename Category Group</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Group Name</Label>
              <Input
                value={renameGroupDialog.newName || ''}
                onChange={e => setRenameGroupDialog(d => ({ ...d, newName: e.target.value }))}
                placeholder="e.g. Food & Dining"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameGroupDialog(d => ({ ...d, open: false }))}>Cancel</Button>
            <Button onClick={renameGroup}>Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
