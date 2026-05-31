import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { useAssetCategories } from '@/hooks/useFinanceData';
import { Badge } from '@/components/ui/badge';
import { Plus, X } from 'lucide-react';

export function EditSecurityDialog({ security, open, onOpenChange, onSave }: { security: any, open: boolean, onOpenChange: (open: boolean) => void, onSave: (updatedSecurity: any) => Promise<void> }) {
  const assetCategories = useAssetCategories().data || [];
  const [allocations, setAllocations] = useState<{categoryId: string, weight: number}[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (open && security) {
      if (security.assetAllocations) {
        try {
          const parsed = JSON.parse(security.assetAllocations);
          setAllocations(parsed);
        } catch {
          setAllocations([{categoryId: assetCategories[0]?.id || 'Other', weight: 1.0}]);
        }
      } else {
        setAllocations([{categoryId: assetCategories[0]?.id || 'Other', weight: 1.0}]);
      }
    }
  }, [open, security, assetCategories]);

  const updateWeight = (index: number, val: number) => {
    const newAlloc = [...allocations];
    newAlloc[index].weight = val / 100.0;
    setAllocations(newAlloc);
  };

  const removeAlloc = (index: number) => {
    setAllocations(allocations.filter((_, i) => i !== index));
  };

  const addAlloc = () => {
    setAllocations([...allocations, {categoryId: assetCategories[0]?.id || 'Other', weight: 0}]);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const updated = {
        ...security,
        assetAllocations: JSON.stringify(allocations)
      };
      await onSave(updated);
      onOpenChange(false);
    } finally {
      setIsSaving(false);
    }
  };

  const totalWeight = allocations.reduce((sum, a) => sum + a.weight, 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Edit Asset Allocation</DialogTitle>
          <DialogDescription>
            Allocate {security?.symbol} across multiple asset classes. Must sum to 100%.
          </DialogDescription>
        </DialogHeader>
        <div className="py-4 space-y-4">
          <div className="flex justify-between items-center mb-2">
            <span className="font-semibold text-sm">Total Allocated:</span>
            <Badge variant={Math.abs(totalWeight - 1.0) < 0.01 ? "default" : "destructive"}>
              {(totalWeight * 100).toFixed(0)}%
            </Badge>
          </div>
          {allocations.map((alloc, idx) => (
            <div key={idx} className="space-y-2 bg-muted/20 p-3 rounded-lg border">
              <div className="flex justify-between items-center">
                <select 
                  className="text-sm bg-transparent border-none outline-none font-medium text-foreground w-full"
                  value={alloc.categoryId}
                  onChange={(e) => {
                    const newA = [...allocations];
                    newA[idx].categoryId = e.target.value;
                    setAllocations(newA);
                  }}
                >
                  {assetCategories.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <button onClick={() => removeAlloc(idx)} className="text-muted-foreground hover:text-destructive">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex items-center gap-3">
                <Slider 
                  value={[alloc.weight * 100]} 
                  max={100} 
                  step={1} 
                  onValueChange={(vals) => updateWeight(idx, vals[0])} 
                />
                <span className="text-xs font-mono w-10 text-right">{(alloc.weight * 100).toFixed(0)}%</span>
              </div>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={addAlloc} className="w-full mt-2">
            <Plus className="h-4 w-4 mr-1" /> Add Category
          </Button>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleSave} disabled={isSaving || Math.abs(totalWeight - 1.0) > 0.01}>
            Save Changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
