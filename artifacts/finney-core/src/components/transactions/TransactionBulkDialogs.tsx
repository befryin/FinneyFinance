import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/SearchableSelect';
import type { Account, Security } from '@/lib/db';

export interface BulkFormState {
  accountId?: string;
  type?: string;
  date?: string;
  securityId?: string;
  currency?: string;
}

export interface TransactionBulkDialogsProps {
  bulkDeleteConfirmOpen: boolean;
  setBulkDeleteConfirmOpen: (open: boolean) => void;
  selectedCount: number;
  onExecuteBulkDelete: () => void;
  bulkEditOpen: boolean;
  setBulkEditOpen: (open: boolean) => void;
  bulkForm: BulkFormState;
  setBulkForm: React.Dispatch<React.SetStateAction<BulkFormState>>;
  investmentAccounts: Account[];
  bulkInvestmentAccountOptions: Array<{ value: string; label: string }>;
  dynamicTxTypes: string[];
  securities: Security[];
  onBulkSave: () => void;
}

export function TransactionBulkDialogs({
  bulkDeleteConfirmOpen,
  setBulkDeleteConfirmOpen,
  selectedCount,
  onExecuteBulkDelete,
  bulkEditOpen,
  setBulkEditOpen,
  bulkForm,
  setBulkForm,
  investmentAccounts,
  bulkInvestmentAccountOptions,
  dynamicTxTypes,
  securities,
  onBulkSave,
}: TransactionBulkDialogsProps) {
  return (
    <>
      {/* Bulk Delete Confirm Dialog */}
      <Dialog open={bulkDeleteConfirmOpen} onOpenChange={setBulkDeleteConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Bulk Delete</DialogTitle>
          </DialogHeader>
          <div className="py-2 text-sm text-muted-foreground">
            Are you sure you want to delete the {selectedCount} selected transaction{selectedCount !== 1 ? 's' : ''}? This action cannot be undone.
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkDeleteConfirmOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={onExecuteBulkDelete}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Edit Dialog */}
      <Dialog open={bulkEditOpen} onOpenChange={setBulkEditOpen}>
        <DialogContent className="max-w-[450px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Bulk Edit Transactions</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Account</Label>
              {investmentAccounts.length > 5 ? (
                <SearchableSelect
                  options={bulkInvestmentAccountOptions}
                  value={bulkForm.accountId || ''}
                  onValueChange={v => setBulkForm(f => ({ ...f, accountId: v }))}
                  placeholder="Leave unchanged"
                />
              ) : (
                <Select value={bulkForm.accountId} onValueChange={v => setBulkForm(f => ({ ...f, accountId: v }))}>
                  <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unchanged">— No Change —</SelectItem>
                    {investmentAccounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={bulkForm.type} onValueChange={v => setBulkForm(f => ({ ...f, type: v }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="unchanged">— No Change —</SelectItem>
                  {dynamicTxTypes.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Date</Label>
              <Input
                type="date"
                value={bulkForm.date || ''}
                onChange={e => setBulkForm(f => ({ ...f, date: e.target.value }))}
              />
              <p className="text-[10px] text-muted-foreground">Leave empty to keep existing dates</p>
            </div>

            <div className="space-y-1.5">
              <Label>Security (Symbol / Name)</Label>
              <SearchableSelect
                options={[
                  { value: 'unchanged', label: '— No Change —' },
                  { value: 'none', label: 'None (clear security)' },
                  ...(securities || []).map(s => ({ value: s.id, label: `${s.symbol} — ${s.name}` }))
                ]}
                value={bulkForm.securityId || 'unchanged'}
                onValueChange={v => setBulkForm(f => ({ ...f, securityId: v }))}
                placeholder="Leave unchanged"
                searchPlaceholder="Search securities..."
              />
            </div>

            <div className="space-y-1.5">
              <Label>Currency</Label>
              <Select value={bulkForm.currency} onValueChange={v => setBulkForm(f => ({ ...f, currency: v }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="unchanged">— No Change —</SelectItem>
                  <SelectItem value="CAD">CAD</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkEditOpen(false)}>Cancel</Button>
            <Button onClick={onBulkSave}>Apply to {selectedCount} items</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
