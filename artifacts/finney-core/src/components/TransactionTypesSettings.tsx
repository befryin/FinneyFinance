import { useState } from 'react';
import { useTransactionTypes } from '../hooks/useFinanceData';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Plus, Trash2, Edit2, AlertTriangle } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { apiFetch } from '@/lib/api';
import { useQueryClient } from '@tanstack/react-query';

export function TransactionTypesSettings() {
  const types = useTransactionTypes().data || [];
  const queryClient = useQueryClient();
  const { toast } = useToast();
  
  const [isEditing, setIsEditing] = useState(false);
  const [form, setForm] = useState<{id?: string, name: string, cashImpact: string, costBasisImpact: string, sharesImpact: string, isSystem: boolean}>({
    name: '', cashImpact: 'none', costBasisImpact: 'none', sharesImpact: 'none', isSystem: false
  });

  const [deleteDialog, setDeleteDialog] = useState<string | null>(null);
  const [reassignType, setReassignType] = useState<string>('');

  const typeToDelete = types.find(t => t.id === deleteDialog);

  async function handleSave() {
    try {
      if (form.id) {
        await apiFetch(`/db/transactionTypes/${form.id}`, { method: 'PATCH', body: JSON.stringify(form) });
        toast({ title: 'Transaction type updated' });
      } else {
        await apiFetch(`/db/transactionTypes`, { method: 'POST', body: JSON.stringify({ ...form, id: crypto.randomUUID() }) });
        toast({ title: 'Transaction type added' });
      }
      queryClient.invalidateQueries({ queryKey: ['transactionTypes'] });
      setIsEditing(false);
    } catch (e: any) {
      toast({ title: 'Error saving transaction type', description: e.message, variant: 'destructive' });
    }
  }

  async function handleDelete() {
    if (!typeToDelete) return;
    try {
      await apiFetch(`/finance/transaction-types/${typeToDelete.id}/reassign-and-delete`, {
        method: 'POST',
        body: JSON.stringify({ replacementTypeName: reassignType || undefined })
      });
      toast({ title: 'Transaction type deleted' });
      queryClient.invalidateQueries({ queryKey: ['transactionTypes'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      setDeleteDialog(null);
      setReassignType('');
    } catch (e: any) {
      toast({ title: 'Error deleting transaction type', description: e.message, variant: 'destructive' });
    }
  }

  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-center justify-between">
        <CardTitle className="text-base">Transaction Types</CardTitle>
        <Button variant="outline" size="sm" onClick={() => {
          setForm({ name: '', cashImpact: 'none', costBasisImpact: 'none', sharesImpact: 'none', isSystem: false });
          setIsEditing(true);
        }}>
          <Plus className="h-4 w-4 mr-1" /> Add Type
        </Button>
      </CardHeader>
      <CardContent>
        <div className="rounded-md border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Name</th>
                <th className="text-left px-3 py-2 font-medium">Cash Impact</th>
                <th className="text-left px-3 py-2 font-medium">Cost Base Impact</th>
                <th className="text-left px-3 py-2 font-medium">Shares Impact</th>
                <th className="text-left px-3 py-2 font-medium">System</th>
                <th className="text-right px-3 py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {types.map(t => (
                <tr key={t.id} className="hover:bg-muted/50">
                  <td className="px-3 py-2 font-medium">{t.name}</td>
                  <td className="px-3 py-2 capitalize">{t.cashImpact}</td>
                  <td className="px-3 py-2 capitalize">{t.costBasisImpact}</td>
                  <td className="px-3 py-2 capitalize">{t.sharesImpact}</td>
                  <td className="px-3 py-2">{t.isSystem ? 'Yes' : 'No'}</td>
                  <td className="px-3 py-2 text-right">
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => {
                      setForm(t);
                      setIsEditing(true);
                    }}>
                      <Edit2 className="h-3.5 w-3.5" />
                    </Button>
                    {!t.isSystem && (
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => {
                        setDeleteDialog(t.id);
                        setReassignType('');
                      }}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {types.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center py-4 text-muted-foreground">No transaction types defined</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <Dialog open={isEditing} onOpenChange={setIsEditing}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{form.id ? 'Edit' : 'Add'} Transaction Type</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label>Name</Label>
                <Input value={form.name} onChange={e => setForm({...form, name: e.target.value})} disabled={form.isSystem} />
                {form.isSystem && <p className="text-xs text-muted-foreground">System types cannot be renamed.</p>}
              </div>
              <div className="space-y-1.5">
                <Label>Cash Balance Impact</Label>
                <Select value={form.cashImpact} onValueChange={v => setForm({...form, cashImpact: v})}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="increase">Increase Cash (Inflow)</SelectItem>
                    <SelectItem value="decrease">Decrease Cash (Outflow)</SelectItem>
                    <SelectItem value="none">No Impact</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Cost Basis Impact</Label>
                <Select value={form.costBasisImpact} onValueChange={v => setForm({...form, costBasisImpact: v})}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="increase">Increase Cost Basis</SelectItem>
                    <SelectItem value="decrease">Decrease Cost Basis</SelectItem>
                    <SelectItem value="none">No Impact</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Share Holdings Impact</Label>
                <Select value={form.sharesImpact} onValueChange={v => setForm({...form, sharesImpact: v})}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="increase">Increase Shares</SelectItem>
                    <SelectItem value="decrease">Decrease Shares</SelectItem>
                    <SelectItem value="none">No Impact</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsEditing(false)}>Cancel</Button>
              <Button onClick={handleSave} disabled={!form.name.trim()}>Save</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={!!deleteDialog} onOpenChange={(o) => !o && setDeleteDialog(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="text-destructive flex items-center gap-2">
                <AlertTriangle className="h-5 w-5" /> Delete Transaction Type
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <p className="text-sm">
                You are about to delete the transaction type <strong>{typeToDelete?.name}</strong>.
              </p>
              <p className="text-sm text-muted-foreground">
                If there are existing transactions using this type, you MUST provide a replacement type to reassign them to. Otherwise, the deletion will fail.
              </p>
              <div className="space-y-1.5">
                <Label>Reassign existing transactions to (optional if none exist):</Label>
                <Select value={reassignType} onValueChange={setReassignType}>
                  <SelectTrigger><SelectValue placeholder="Select replacement type..." /></SelectTrigger>
                  <SelectContent>
                    {types.filter(t => t.id !== typeToDelete?.id).map(t => (
                      <SelectItem key={t.id} value={t.name}>{t.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeleteDialog(null)}>Cancel</Button>
              <Button variant="destructive" onClick={handleDelete}>Confirm Delete</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </CardContent>
    </Card>
  );
}
