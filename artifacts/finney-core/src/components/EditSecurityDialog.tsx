import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { useAssetCategories, useSecurities } from '@/hooks/useFinanceData';
import { Badge } from '@/components/ui/badge';
import { Plus, X, AlertTriangle } from 'lucide-react';

export function EditSecurityDialog({ security, open, onOpenChange, onSave }: { security: any, open: boolean, onOpenChange: (open: boolean) => void, onSave: (updatedSecurity: any) => Promise<void> }) {
  const assetCategories = useAssetCategories().data || [];
  const securities = useSecurities().data || [];

  const [symbol, setSymbol] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [allocations, setAllocations] = useState<{categoryId: string, weight: number}[]>([]);
  const [mer, setMer] = useState<string | number>('');
  const [yld, setYld] = useState<string | number>('');
  const [summary, setSummary] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  const [showMergeConfirm, setShowMergeConfirm] = useState(false);
  const [conflictSec, setConflictSec] = useState<any>(null);

  useEffect(() => {
    if (open && security) {
      setSymbol(security.symbol || '');
      setName(security.name || '');
      setMer(security.mer !== undefined && security.mer !== null ? security.mer : '');
      setYld(security.yield !== undefined && security.yield !== null ? security.yield : '');
      setSummary(security.summary || '');
      setShowMergeConfirm(false);
      setConflictSec(null);
      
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

  const handleSave = async (force: boolean = false) => {
    const cleanSymbol = symbol.trim().toUpperCase();
    const cleanName = name.trim();

    if (!cleanSymbol) return;

    if (!force) {
      // Find if another security has same symbol or name (case-insensitive)
      const conflict = securities.find((s: any) => 
        s.id !== security.id && 
        (s.symbol.toUpperCase() === cleanSymbol || s.name.toLowerCase() === cleanName.toLowerCase())
      );
      if (conflict) {
        setConflictSec(conflict);
        setShowMergeConfirm(true);
        return;
      }
    }

    setIsSaving(true);
    try {
      const updated = {
        ...security,
        symbol: cleanSymbol,
        name: cleanName,
        assetAllocations: JSON.stringify(allocations),
        mer: mer !== '' ? parseFloat(mer as string) : null,
        yield: yld !== '' ? parseFloat(yld as string) : null,
        summary: summary || null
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
      {showMergeConfirm ? (
        <DialogContent className="sm:max-w-[450px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" /> Warning: Security Conflict
            </DialogTitle>
            <DialogDescription>
              Another security record already exists with the same symbol or name.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <div className="bg-destructive/10 p-4 rounded-xl border border-destructive/20 text-xs space-y-2 text-foreground/90">
              <p className="font-semibold">You are changing the security details to:</p>
              <ul className="list-disc pl-4 font-mono">
                <li>Symbol: {symbol.trim().toUpperCase()}</li>
                <li>Name: {name.trim()}</li>
              </ul>
              <p className="mt-2">An existing security already exists in the database:</p>
              <ul className="list-disc pl-4 font-mono text-muted-foreground">
                <li>Symbol: {conflictSec?.symbol}</li>
                <li>Name: {conflictSec?.name}</li>
              </ul>
              <p className="mt-4 font-bold text-destructive">
                PROCEEDING WILL MERGE ALL HISTORICAL TRANSACTIONS of {security?.symbol} into {conflictSec?.symbol || symbol.trim().toUpperCase()}, and permanently delete {security?.symbol}.
              </p>
              <p className="italic text-muted-foreground mt-1">This action cannot be undone.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowMergeConfirm(false); setConflictSec(null); }}>Go Back</Button>
            <Button variant="destructive" onClick={() => handleSave(true)} disabled={isSaving}>
              {isSaving ? "Merging..." : "Confirm & Merge"}
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : (
        <DialogContent className="sm:max-w-[450px]">
          <DialogHeader>
            <DialogTitle>Edit Security Info & Allocation</DialogTitle>
            <DialogDescription>
              Modify basic metadata, symbol, name, and allocate {security?.symbol} across asset classes.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="symbol" className="text-xs">Ticker Symbol</Label>
                <input
                  id="symbol"
                  type="text"
                  placeholder="e.g. MNU-U.TO"
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="name" className="text-xs">Security Name</Label>
                <input
                  id="name"
                  type="text"
                  placeholder="e.g. Manulife US REIT"
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="mer" className="text-xs">MER (%)</Label>
                <input
                  id="mer"
                  type="number"
                  step="0.01"
                  placeholder="e.g. 0.22"
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  value={mer}
                  onChange={(e) => setMer(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="yield" className="text-xs">Yield (%)</Label>
                <input
                  id="yield"
                  type="number"
                  step="0.01"
                  placeholder="e.g. 2.50"
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  value={yld}
                  onChange={(e) => setYld(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="summary" className="text-xs">Summary Description</Label>
              <textarea
                id="summary"
                placeholder="Security description summary..."
                className="flex min-h-[60px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </div>

            <div className="border-t pt-3">
              <div className="flex justify-between items-center mb-3">
                <span className="font-semibold text-sm">Asset Allocations:</span>
                <Badge variant={Math.abs(totalWeight - 1.0) < 0.01 ? "default" : "destructive"}>
                  Total: {(totalWeight * 100).toFixed(0)}% (Goal: 100%)
                </Badge>
              </div>
              <div className="space-y-3 max-h-[180px] overflow-y-auto pr-1">
                {allocations.map((alloc, idx) => (
                  <div key={idx} className="space-y-2 bg-muted/20 p-3 rounded-lg border">
                    <div className="flex justify-between items-center">
                      <select 
                        className="text-sm bg-transparent border-none outline-none font-medium text-foreground w-full cursor-pointer"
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
              </div>
              <Button variant="outline" size="sm" onClick={addAlloc} className="w-full mt-3">
                <Plus className="h-4 w-4 mr-1" /> Add Category
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={() => handleSave(false)} disabled={isSaving || (allocations.length > 0 && Math.abs(totalWeight - 1.0) > 0.01)}>
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
