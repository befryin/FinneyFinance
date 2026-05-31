import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports } from '../hooks/useFinanceData';
import { useFormDraft } from '../hooks/useFormDraft';
import { useState } from 'react';
import { db, type ExpenseCategory } from '@/lib/db';
import { Plus, Pencil, Trash2, Tags } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';

type CategoryForm = {
  name: string;
  group: string;
  type: 'Expense' | 'Income' | 'Transfer';
};

const defaultCategoryForm: CategoryForm = {
  name: '',
  group: 'General',
  type: 'Expense',
};

export default function Categories() {
  const { toast } = useToast();
  const [dialog, setDialog] = useState<{ open: boolean; editing?: ExpenseCategory }>({ open: false });
  const [form, setForm, clearDraft] = useFormDraft<CategoryForm & { id?: string }>('finney_category_draft', defaultCategoryForm);

  // Bulk Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState<{ group?: string; type?: CategoryForm['type'] | '' }>({});

  const categories = useCategories().data || [];

  function openNew() {
    if (dialog.editing) {
      setForm(defaultCategoryForm);
    }
    setDialog({ open: true });
  }

  function openEdit(c: ExpenseCategory) {
    if (c.isSystem) return;
    setForm({ id: c.id, name: c.name, group: c.group, type: c.type });
    setDialog({ open: true, editing: c });
  }

  async function save() {
    if (!form.name.trim() || !form.group.trim()) return;
    
    if (dialog.editing) {
      await db.expenseCategories.update(dialog.editing.id, form);
      toast({ title: 'Category updated' });
    } else {
      await db.expenseCategories.add({
        id: crypto.randomUUID(),
        ...form,
      });
      toast({ title: 'Category created' });
    }
    clearDraft();
    setDialog({ open: false });
  }

  async function remove(id: string, isSystem?: boolean) {
    if (isSystem) return;
    if (!confirm('Delete category? Transactions using this category will be uncategorized.')) return;
    await db.expenseCategories.delete(id);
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

  async function bulkDelete() {
    if (!confirm(`Delete ${selectedIds.size} categories? Transactions using them will become uncategorized.`)) return;
    for (const id of Array.from(selectedIds)) {
      const c = categories.find(x => x.id === id);
      if (c && !c.isSystem) {
        await db.expenseCategories.delete(id);
      }
    }
    setSelectedIds(new Set());
    toast({ title: 'Categories deleted' });
  }

  async function bulkSave() {
    const updates: any = {};
    if (bulkForm.group) updates.group = bulkForm.group;
    if (bulkForm.type) updates.type = bulkForm.type;

    if (Object.keys(updates).length === 0) {
      setBulkEditOpen(false);
      return;
    }

    for (const id of Array.from(selectedIds)) {
      const c = categories.find(x => x.id === id);
      if (c && !c.isSystem) {
        await db.expenseCategories.update(id, updates);
      }
    }
    setBulkEditOpen(false);
    setSelectedIds(new Set());
    setBulkForm({});
    toast({ title: 'Categories updated' });
  }

  // Group categories by Type, then by Group
  const grouped = (categories || []).reduce((acc, cat) => {
    if (!acc[cat.type]) acc[cat.type] = {};
    if (!acc[cat.type][cat.group]) acc[cat.type][cat.group] = [];
    acc[cat.type][cat.group].push(cat);
    return acc;
  }, {} as Record<string, Record<string, ExpenseCategory[]>>);

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Categories</h1>
          <p className="text-muted-foreground text-sm">Manage income and expense categories</p>
        </div>
        <Button onClick={openNew} size="sm">
          <Plus className="h-4 w-4 mr-1" /> Add Category
        </Button>
      </div>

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

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4">
        {['Expense', 'Income', 'Transfer'].map(type => {
          if (!grouped[type]) return null;
          return (
            <div key={type} className="space-y-4">
              <h2 className="text-lg font-semibold border-b pb-2">{type}</h2>
              {Object.keys(grouped[type]).sort().map(groupName => (
                <Card key={groupName} className="overflow-hidden">
                  <div className="bg-muted/50 px-4 py-2 font-medium text-sm text-muted-foreground border-b">
                    {groupName}
                  </div>
                  <CardContent className="p-0">
                    <div className="divide-y">
                      {grouped[type][groupName].sort((a,b) => a.name.localeCompare(b.name)).map(cat => (
                        <div key={cat.id} className="flex justify-between items-center px-4 py-3 hover:bg-muted/30 transition-colors">
                          <div className="flex items-center gap-3">
                            {!cat.isSystem && (
                              <Checkbox checked={selectedIds.has(cat.id)} onCheckedChange={() => toggleSelect(cat.id)} />
                            )}
                            <span className={cat.isSystem ? 'ml-7' : ''}>{cat.name}</span>
                            {cat.isSystem && <Badge variant="secondary" className="text-[10px]">System</Badge>}
                          </div>
                          {!cat.isSystem && (
                            <div className="flex gap-1 opacity-0 hover:opacity-100 focus-within:opacity-100 transition-opacity">
                              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(cat)}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => remove(cat.id)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              ))}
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
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkEditOpen(false)}>Cancel</Button>
            <Button onClick={bulkSave}>Apply to {selectedIds.size} items</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
