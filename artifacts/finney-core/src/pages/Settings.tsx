// Version is injected via Vite define
import { useState, useEffect, useMemo, useRef } from 'react';
import { db } from '@/lib/db';
import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useAssetCategories, useAppSettings } from '../hooks/useFinanceData';
import { AlertTriangle, Download, Upload, Trash2, Globe, Link2, RefreshCw, Edit, Plus, X, Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { Separator } from '@/components/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useQueryClient } from '@tanstack/react-query';
import { RssFeedSettings } from '@/components/RssFeedSettings';
import { UserAdminSettings } from '@/components/UserAdminSettings';
import { TransactionTypesSettings } from '@/components/TransactionTypesSettings';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EditSecurityDialog } from '@/components/EditSecurityDialog';
import { apiFetch } from '@/lib/api';
import { Badge } from '@/components/ui/badge';

// Asset Categories settings editor
function AssetCategoriesSettings() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const categories = useAssetCategories().data || [];
  
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftColor, setDraftColor] = useState('#3b82f6');
  
  const [newCatOpen, setNewCatOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('#3b82f6');
  const [isSaving, setIsSaving] = useState(false);

  async function handleSaveNew() {
    if (!newName.trim()) return;
    setIsSaving(true);
    try {
      const id = newName.toLowerCase().replace(/[^a-z0-9]/g, '-');
      await apiFetch(`/db/assetCategories`, {
        method: 'POST',
        body: JSON.stringify({ id, name: newName, color: newColor })
      });
      toast({ title: 'Asset category created' });
      setNewName('');
      setNewColor('#3b82f6');
      setNewCatOpen(false);
      queryClient.invalidateQueries({ queryKey: ['assetCategories'] });
    } catch (e: any) {
      toast({ title: 'Error creating category', description: e.message, variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleUpdate(id: string) {
    if (!draftName.trim()) return;
    try {
      await apiFetch(`/db/assetCategories/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: draftName, color: draftColor })
      });
      toast({ title: 'Asset category updated' });
      setEditingId(null);
      queryClient.invalidateQueries({ queryKey: ['assetCategories'] });
    } catch (e: any) {
      toast({ title: 'Error updating category', description: e.message, variant: 'destructive' });
    }
  }

  async function handleDelete(id: string) {
    try {
      await apiFetch(`/db/assetCategories/${id}`, { method: 'DELETE' });
      toast({ title: 'Asset category deleted' });
      queryClient.invalidateQueries({ queryKey: ['assetCategories'] });
    } catch (e: any) {
      toast({ title: 'Error deleting category', description: e.message, variant: 'destructive' });
    }
  }

  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-base">Asset Categories (Asset Types)</CardTitle>
          <CardDescription className="text-xs">Manage asset classes used to group your portfolio holdings</CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={() => setNewCatOpen(true)}>
          <Plus className="h-4 w-4 mr-1" /> Add Category
        </Button>
      </CardHeader>
      <CardContent>
        <div className="rounded-md border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Name</th>
                <th className="text-left px-3 py-2 font-medium">Color Badge</th>
                <th className="text-right px-3 py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {categories.map(c => (
                <tr key={c.id} className="hover:bg-muted/50">
                  <td className="px-3 py-2 font-medium">
                    {editingId === c.id ? (
                      <Input value={draftName} onChange={e => setDraftName(e.target.value)} className="h-8 text-xs max-w-[200px]" />
                    ) : (
                      c.name
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {editingId === c.id ? (
                      <div className="flex items-center gap-2">
                        <Input type="color" value={draftColor} onChange={e => setDraftColor(e.target.value)} className="h-8 w-12 p-0.5 border cursor-pointer" />
                        <Input value={draftColor} onChange={e => setDraftColor(e.target.value)} className="h-8 text-xs w-24 font-mono" />
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: c.color }} />
                        <span className="text-xs font-mono text-muted-foreground">{c.color}</span>
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {editingId === c.id ? (
                      <div className="flex gap-1.5 justify-end">
                        <Button size="sm" className="h-7 text-xs px-2" onClick={() => handleUpdate(c.id)}>Save</Button>
                        <Button size="sm" variant="ghost" className="h-7 text-xs px-2" onClick={() => setEditingId(null)}>Cancel</Button>
                      </div>
                    ) : (
                      <div className="flex gap-1 justify-end">
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => {
                          setEditingId(c.id);
                          setDraftName(c.name);
                          setDraftColor(c.color);
                        }}>
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => handleDelete(c.id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {categories.length === 0 && (
                <tr>
                  <td colSpan={3} className="text-center py-4 text-muted-foreground">No asset categories defined</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <Dialog open={newCatOpen} onOpenChange={setNewCatOpen}>
          <DialogContent className="sm:max-w-[360px]">
            <DialogHeader>
              <DialogTitle>Add Asset Category</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label>Category Name</Label>
                <Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g. Emerging Markets" />
              </div>
              <div className="space-y-1.5">
                <Label>Badge Color</Label>
                <div className="flex items-center gap-3">
                  <Input type="color" value={newColor} onChange={e => setNewColor(e.target.value)} className="h-8 w-12 p-0.5 cursor-pointer border" />
                  <Input value={newColor} onChange={e => setNewColor(e.target.value)} className="h-8 text-sm font-mono w-28" />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setNewCatOpen(false)}>Cancel</Button>
              <Button onClick={handleSaveNew} disabled={isSaving || !newName.trim()}>Create</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

// Holdings Breakdown Settings Component
function HoldingsBreakdownSettings() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const holdings = useHoldings().data || [];
  const securities = useSecurities().data || [];
  const assetCategories = useAssetCategories().data || [];
  
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [selectedSec, setSelectedSec] = useState<any | null>(null);
  const [editedUrls, setEditedUrls] = useState<Record<string, { homepageUrl: string, portfolioInfoUrl: string }>>({});
  const lastDbUrlsRef = useRef<Record<string, { homepageUrl: string, portfolioInfoUrl: string }>>({});

  const activeSecurities = useMemo(() => {
    const activeIds = new Set(holdings.filter(h => Number(h.shares) > 0).map(h => h.securityId));
    return securities.filter(s => activeIds.has(s.id));
  }, [securities, holdings]);

  // Synchronize local edits map when activeSecurities are loaded, preserving user edits
  useEffect(() => {
    setEditedUrls(prev => {
      const updated = { ...prev };
      let changed = false;
      
      activeSecurities.forEach(s => {
        const dbHome = s.homepageUrl || '';
        const dbPort = s.portfolioInfoUrl || '';
        const lastDb = lastDbUrlsRef.current[s.id] || { homepageUrl: '', portfolioInfoUrl: '' };
        const current = prev[s.id];
        
        if (!current) {
          updated[s.id] = { homepageUrl: dbHome, portfolioInfoUrl: dbPort };
          changed = true;
        } else {
          // Compare current input with the last database value we saw.
          // If they are equal, the user hasn't edited this field, so we sync with the new database value.
          const homeEdited = current.homepageUrl !== lastDb.homepageUrl;
          const portEdited = current.portfolioInfoUrl !== lastDb.portfolioInfoUrl;
          
          let newHome = current.homepageUrl;
          let newPort = current.portfolioInfoUrl;
          
          if (!homeEdited) {
            newHome = dbHome;
          }
          if (!portEdited) {
            newPort = dbPort;
          }
          
          if (newHome !== current.homepageUrl || newPort !== current.portfolioInfoUrl) {
            updated[s.id] = { homepageUrl: newHome, portfolioInfoUrl: newPort };
            changed = true;
          }
        }
      });
      
      return changed ? updated : prev;
    });
    
    // Update ref
    const nextDbUrls: Record<string, { homepageUrl: string, portfolioInfoUrl: string }> = {};
    activeSecurities.forEach(s => {
      nextDbUrls[s.id] = {
        homepageUrl: s.homepageUrl || '',
        portfolioInfoUrl: s.portfolioInfoUrl || ''
      };
    });
    lastDbUrlsRef.current = nextDbUrls;
  }, [activeSecurities]);

  const handleUrlChange = (id: string, field: 'homepageUrl' | 'portfolioInfoUrl', value: string) => {
    setEditedUrls(prev => ({
      ...prev,
      [id]: {
        ...prev[id],
        [field]: value
      }
    }));
  };

  const handleSaveUrls = async (sec: any) => {
    const edits = editedUrls[sec.id] || { homepageUrl: '', portfolioInfoUrl: '' };
    try {
      await apiFetch(`/db/securities/${sec.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          homepageUrl: edits.homepageUrl.trim() || null,
          portfolioInfoUrl: edits.portfolioInfoUrl.trim() || null
        })
      });
      toast({ title: `Saved URLs for ${sec.symbol}` });
      queryClient.invalidateQueries({ queryKey: ['securities'] });
    } catch (e: any) {
      toast({ title: 'Error saving URLs', description: e.message, variant: 'destructive' });
    }
  };

  const dirtySecurities = useMemo(() => {
    return activeSecurities.filter(s => {
      const edits = editedUrls[s.id];
      if (!edits) return false;
      return edits.homepageUrl !== (s.homepageUrl || '') || edits.portfolioInfoUrl !== (s.portfolioInfoUrl || '');
    });
  }, [activeSecurities, editedUrls]);

  const hasAnyDirty = dirtySecurities.length > 0;

  const handleSaveAllUrls = async () => {
    try {
      await Promise.all(dirtySecurities.map(async (sec) => {
        const edits = editedUrls[sec.id];
        await apiFetch(`/db/securities/${sec.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            homepageUrl: edits.homepageUrl.trim() || null,
            portfolioInfoUrl: edits.portfolioInfoUrl.trim() || null
          })
        });
      }));
      toast({ title: `Saved URLs for ${dirtySecurities.length} securities` });
      queryClient.invalidateQueries({ queryKey: ['securities'] });
    } catch (e: any) {
      toast({ title: 'Error saving URLs', description: e.message, variant: 'destructive' });
    }
  };

  const handleFetchAllocation = async (sec: any) => {
    const edits = editedUrls[sec.id] || { homepageUrl: '', portfolioInfoUrl: '' };
    if (!edits.portfolioInfoUrl.trim()) {
      toast({ title: 'Portfolio Info URL is required to fetch allocations', variant: 'destructive' });
      return;
    }

    // Save local URL edits to database first
    await handleSaveUrls(sec);

    setUpdatingId(sec.id);
    try {
      const res = await apiFetch(`/finance/securities/${sec.id}/update-allocation`, {
        method: 'POST'
      });
      if (res.success) {
        toast({ title: `Successfully scraped allocations for ${sec.symbol}!` });
        queryClient.invalidateQueries({ queryKey: ['securities'] });
      }
    } catch (e: any) {
      toast({
        title: 'Fetch failed',
        description: `Error: ${e.message}. You can manually edit the weights using "Edit Allocations".`,
        variant: 'destructive'
      });
    } finally {
      setUpdatingId(null);
    }
  };

  // Helper to format allocations visually
  const renderAllocations = (sec: any) => {
    if (!sec.assetAllocations) return <span className="text-muted-foreground text-xs italic">Unallocated</span>;
    try {
      const parsed = JSON.parse(sec.assetAllocations) as { categoryId: string, weight: number }[];
      if (parsed.length === 0) return <span className="text-muted-foreground text-xs italic">Unallocated</span>;
      
      const catColorMap = new Map(assetCategories.map(c => [c.id, c.color]));
      const catNameMap = new Map(assetCategories.map(c => [c.id, c.name]));
      
      return (
        <div className="flex flex-wrap gap-1 max-w-[240px]">
          {parsed.map(p => {
            const color = catColorMap.get(p.categoryId) || '#6b7280';
            const name = catNameMap.get(p.categoryId) || p.categoryId;
            return (
              <Badge key={p.categoryId} variant="outline" className="text-[10px] px-1.5 py-0.5 border-0 flex items-center gap-1 font-medium bg-muted/40">
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
                <span>{name}: {(p.weight * 100).toFixed(0)}%</span>
              </Badge>
            );
          })}
        </div>
      );
    } catch {
      return <span className="text-destructive text-xs">Error parsing allocations</span>;
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle className="text-base flex items-center gap-2">
            <Globe className="h-4 w-4 text-primary" /> Current Holdings breakdown & URLs
          </CardTitle>
          <CardDescription className="text-xs">Configure homepage links, portfolios breakdown sources, and edit asset allocations for active holdings.</CardDescription>
        </div>
        {hasAnyDirty && (
          <Button 
            size="sm" 
            variant="default" 
            className="bg-blue-600 hover:bg-blue-700 h-8 px-3 text-xs" 
            onClick={handleSaveAllUrls}
          >
            Save All URLs
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <div className="rounded-md border overflow-x-auto">
          <table className="w-full text-xs min-w-[700px]">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2.5 font-semibold w-[15%]">Holding</th>
                <th className="text-left px-3 py-2.5 font-semibold w-[25%]">Homepage URL</th>
                <th className="text-left px-3 py-2.5 font-semibold w-[25%]">Portfolio Info URL</th>
                <th className="text-left px-3 py-2.5 font-semibold w-[20%]">Asset Allocation</th>
                <th className="text-right px-3 py-2.5 font-semibold w-[15%]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {activeSecurities.map(sec => {
                const edits = editedUrls[sec.id] || { homepageUrl: '', portfolioInfoUrl: '' };
                const isDirty = edits.homepageUrl !== (sec.homepageUrl || '') || edits.portfolioInfoUrl !== (sec.portfolioInfoUrl || '');
                return (
                  <tr key={sec.id} className="hover:bg-muted/30">
                    <td className="px-3 py-2">
                      <div className="font-semibold">{sec.symbol}</div>
                      <div className="text-[10px] text-muted-foreground truncate max-w-[120px]">{sec.name}</div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <Input
                          value={edits.homepageUrl}
                          onChange={e => handleUrlChange(sec.id, 'homepageUrl', e.target.value)}
                          placeholder="https://..."
                          className="h-7 text-xs px-2"
                        />
                        {sec.homepageUrl && (
                          <a href={sec.homepageUrl} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-primary">
                            <Link2 className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <Input
                          value={edits.portfolioInfoUrl}
                          onChange={e => handleUrlChange(sec.id, 'portfolioInfoUrl', e.target.value)}
                          placeholder="https://..."
                          className="h-7 text-xs px-2"
                        />
                        {sec.portfolioInfoUrl && (
                          <a href={sec.portfolioInfoUrl} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-primary">
                            <Globe className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {renderAllocations(sec)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="flex gap-1 justify-end">
                        {isDirty && (
                          <Button size="sm" variant="default" className="h-7 text-[10px] px-1.5 bg-blue-600 hover:bg-blue-700" onClick={() => handleSaveUrls(sec)}>
                            Save URL
                          </Button>
                        )}
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="h-7 text-[10px] px-1.5" 
                          onClick={() => handleFetchAllocation(sec)}
                          disabled={updatingId === sec.id || !edits.portfolioInfoUrl.trim()}
                        >
                          {updatingId === sec.id ? (
                            <RefreshCw className="h-3 w-3 animate-spin mr-1" />
                          ) : (
                            <RefreshCw className="h-3 w-3 mr-1" />
                          )}
                          Fetch
                        </Button>
                        <Button size="sm" variant="secondary" className="h-7 text-[10px] px-1.5" onClick={() => setSelectedSec(sec)}>
                          <Edit className="h-3 w-3 mr-1" /> Edit
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {activeSecurities.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-center py-6 text-muted-foreground text-xs">No active holdings to configure. Add buy transactions first.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Manual allocations editor dialog popup */}
        <EditSecurityDialog 
          open={!!selectedSec} 
          onOpenChange={(open) => !open && setSelectedSec(null)} 
          security={selectedSec}
          onSave={async (updatedSec) => {
            await apiFetch(`/db/securities/${updatedSec.id}`, {
              method: 'PATCH',
              body: JSON.stringify(updatedSec)
            });
            queryClient.invalidateQueries({ queryKey: ['securities'] });
            setSelectedSec(null);
            toast({ title: `Saved custom allocations for ${updatedSec.symbol}` });
          }}
        />
      </CardContent>
    </Card>
  );
}

export default function SettingsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [clearDialog, setClearDialog] = useState(false);
  const [clearScope, setClearScope] = useState<{type: '' | 'all' | 'portfolio' | 'account', id?: string}>({type: ''});
  const [clearing, setClearing] = useState(false);
  const [showDangerZone, setShowDangerZone] = useState(false);
  const [showFmpApiKey, setShowFmpApiKey] = useState(false);
  
  const portfolios = usePortfolios().data || [];
  const accounts = useAccounts().data || [];
  const appSettings = useAppSettings();

  const [appSettingsState, setAppSettingsState] = useState<any>({});
  useEffect(() => {
    if (appSettings.data) {
      setAppSettingsState(appSettings.data);
    }
  }, [appSettings.data]);

  const saveSettings = async (updates: any) => {
    const newSettings = { ...appSettingsState, ...updates };
    setAppSettingsState(newSettings);
    // Put settings in DB
    try {
      await apiFetch(`/db/appSettings/default`, {
        method: 'PATCH',
        body: JSON.stringify(newSettings)
      });
      localStorage.setItem('finney_app_settings', JSON.stringify(newSettings));
      queryClient.invalidateQueries({ queryKey: ['appSettings'] });
      toast({ title: 'Settings saved' });
    } catch (e: any) {
      toast({ title: 'Error saving settings', description: e.message, variant: 'destructive' });
    }
  };
  
  const [incomeAccounts, setIncomeAccounts] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem('finney_income_accounts');
      if (stored) return JSON.parse(stored);
    } catch {}
    return [];
  });

  useEffect(() => {
    if (accounts && !localStorage.getItem('finney_income_accounts')) {
      const nonReg = accounts.filter(a => a.type === 'Non-Registered').map(a => a.id);
      setIncomeAccounts(nonReg);
    }
  }, [accounts]);

  const toggleIncomeAccount = (id: string) => {
    const newAccounts = incomeAccounts.includes(id) 
      ? incomeAccounts.filter(a => a !== id)
      : [...incomeAccounts, id];
    setIncomeAccounts(newAccounts);
    localStorage.setItem('finney_income_accounts', JSON.stringify(newAccounts));
  };

  const [netWorthAccounts, setNetWorthAccounts] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem('finney_net_worth_accounts');
      if (stored) return JSON.parse(stored);
    } catch {}
    return [];
  });

  const isNetWorthChecked = (accId: string) => {
    const stored = localStorage.getItem('finney_net_worth_accounts');
    if (stored === null) return true;
    return netWorthAccounts.includes(accId);
  };

  const toggleNetWorthAccount = (id: string) => {
    const stored = localStorage.getItem('finney_net_worth_accounts');
    let currentList: string[];
    if (stored === null) {
      currentList = (accounts || []).map(a => a.id);
    } else {
      currentList = netWorthAccounts;
    }

    const newAccounts = currentList.includes(id)
      ? currentList.filter(a => a !== id)
      : [...currentList, id];
    
    setNetWorthAccounts(newAccounts);
    localStorage.setItem('finney_net_worth_accounts', JSON.stringify(newAccounts));
  };

  const [rememberBlurState, setRememberBlurState] = useState(() => {
    return localStorage.getItem('finney_remember_blur_state') === 'true';
  });

  const toggleRememberBlurState = () => {
    const nextVal = !rememberBlurState;
    setRememberBlurState(nextVal);
    localStorage.setItem('finney_remember_blur_state', String(nextVal));
    if (!nextVal) {
      localStorage.removeItem('finney_hide_net_worth');
      localStorage.removeItem('finney_hide_portfolio_values');
      localStorage.removeItem('finney_hide_holdings_values');
    }
  };

  async function exportBackup() {
    const data = {
      portfolios: await db.portfolios.toArray(),
      accounts: await db.accounts.toArray(),
      securities: await db.securities.toArray(),
      transactions: await db.transactions.toArray(),
      holdings: await db.holdings.toArray(),
      contributionRecords: await db.contributionRecords.toArray(),
      distributionImports: await db.distributionImports.toArray(),
      exportedAt: new Date().toISOString(),
      version: 1,
    };
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `finney-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ title: 'Backup exported' });
  }

  async function importBackup(file: File) {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data.portfolios || !data.accounts || !data.transactions) {
        toast({ title: 'Invalid backup file', variant: 'destructive' });
        return;
      }
      await db.portfolios.bulkPut(data.portfolios);
      await db.accounts.bulkPut(data.accounts);
      await db.securities.bulkPut(data.securities || []);
      await db.transactions.bulkPut(data.transactions);
      await db.holdings.bulkPut(data.holdings || []);
      await db.contributionRecords.bulkPut(data.contributionRecords || []);
      await db.distributionImports.bulkPut(data.distributionImports || []);
      await queryClient.invalidateQueries();
      toast({ title: 'Backup restored successfully' });
    } catch {
      toast({ title: 'Error importing backup', variant: 'destructive' });
    }
  }

  async function clearData() {
    setClearing(true);
    try {
      if (clearScope.type === 'all') {
        await db.portfolios.clear();
        await db.accounts.clear();
        await db.securities.clear();
        await db.transactions.clear();
        await db.holdings.clear();
        await db.contributionRecords.clear();
        await db.priceCache.clear();
        await db.distributionImports.clear();
        await db.ledgerTransactions.clear();
        await db.ledgerSplits.clear();
        await db.expenseCategories.clear();
        await db.autoCategoryRules.clear();
        toast({ title: 'All data cleared' });
      } else if (clearScope.type === 'portfolio' && clearScope.id) {
        const acctIds = accounts.filter(a => a.portfolioId === clearScope.id).map(a => a.id);
        await db.transactions.where('accountId').anyOf(acctIds).delete();
        await db.holdings.where('accountId').anyOf(acctIds).delete();
        toast({ title: 'Portfolio transactions cleared' });
      } else if (clearScope.type === 'account' && clearScope.id) {
        const acct = accounts.find(a => a.id === clearScope.id);
        const isBanking = acct && ['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'].includes(acct.type);
        if (isBanking) {
          const txs = await db.ledgerTransactions.where('accountId').equals(clearScope.id).toArray();
          const txIds = txs.map((t: any) => t.id);
          if (txIds.length > 0) {
            await db.ledgerSplits.where('transactionId').anyOf(txIds).delete();
          }
          await db.ledgerTransactions.where('accountId').equals(clearScope.id).delete();
          toast({ title: 'Banking transactions cleared' });
        } else {
          await db.transactions.where('accountId').equals(clearScope.id).delete();
          await db.holdings.where('accountId').equals(clearScope.id).delete();
          toast({ title: 'Account transactions cleared' });
        }
      }
      await queryClient.invalidateQueries();
      setClearDialog(false);
    } catch (e: any) {
      console.error("Failed to clear data:", e);
      toast({
        title: 'Error clearing data',
        description: e.message || 'An unexpected error occurred.',
        variant: 'destructive'
      });
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-muted-foreground text-sm">App configuration and data management</p>
      </div>

      <Tabs defaultValue="general">
        <TabsList className="grid grid-cols-5 max-w-[700px]">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="holdings">Holdings & Assets</TabsTrigger>
          <TabsTrigger value="investments">Investments</TabsTrigger>
          <TabsTrigger value="data">Data Management</TabsTrigger>
          <TabsTrigger value="user">User Management</TabsTrigger>
        </TabsList>

        {/* GENERAL SETTINGS */}
        <TabsContent value="general" className="mt-4 space-y-5">
          <div className="grid md:grid-cols-2 gap-5">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-lg">External Integrations</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="space-y-1.5">
                  <Label className="text-xs">Home Currency</Label>
                  <Select value={appSettingsState.homeCurrency || 'CAD'} onValueChange={v => {
                    setAppSettingsState({ ...appSettingsState, homeCurrency: v });
                  }}>
                    <SelectTrigger className="w-full text-xs h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CAD">CAD</SelectItem>
                      <SelectItem value="USD">USD</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Yahoo Finance URL</Label>
                  <Input 
                    value={appSettingsState.yahooFinanceUrl || ''} 
                    onChange={e => setAppSettingsState({ ...appSettingsState, yahooFinanceUrl: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Google Finance URL</Label>
                  <Input 
                    value={appSettingsState.googleFinanceUrl || ''} 
                    onChange={e => setAppSettingsState({ ...appSettingsState, googleFinanceUrl: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">TradingView Widget URL</Label>
                  <Input 
                    value={appSettingsState.tradingViewWidgetUrl || ''} 
                    onChange={e => setAppSettingsState({ ...appSettingsState, tradingViewWidgetUrl: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">TradingView Chart URL</Label>
                  <Input 
                    value={appSettingsState.tradingViewChartUrl || ''} 
                    onChange={e => setAppSettingsState({ ...appSettingsState, tradingViewChartUrl: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Stooq API URL</Label>
                  <Input 
                    value={appSettingsState.stooqUrl || ''} 
                    onChange={e => setAppSettingsState({ ...appSettingsState, stooqUrl: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5 border-t border-border/50 pt-3">
                  <h4 className="text-xs font-semibold text-primary mb-2">Financial Modeling Prep (FMP) API</h4>
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">FMP Base URL</Label>
                      <Input 
                        value={appSettingsState.fmpBaseUrl || ''} 
                        onChange={e => setAppSettingsState({ ...appSettingsState, fmpBaseUrl: e.target.value })}
                        placeholder="https://financialmodelingprep.com"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">FMP API Key</Label>
                      <div className="relative">
                        <Input 
                          type={showFmpApiKey ? "text" : "password"}
                          value={appSettingsState.fmpApiKey || ''} 
                          onChange={e => setAppSettingsState({ ...appSettingsState, fmpApiKey: e.target.value })}
                          placeholder="Enter your FMP API Key"
                          className="pr-10 font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setShowFmpApiKey(!showFmpApiKey)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus:outline-none flex items-center justify-center"
                        >
                          {showFmpApiKey ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="flex justify-between items-center pt-2">
                  <Button variant="outline" size="sm" onClick={() => saveSettings({
                    yahooFinanceUrl: "https://query2.finance.yahoo.com/v8/finance/chart/",
                    stooqUrl: "https://stooq.com/q/l/",
                    tradingViewWidgetUrl: "https://s.tradingview.com/widgetembed/",
                    tradingViewChartUrl: "https://www.tradingview.com/chart/",
                    googleFinanceUrl: "https://www.google.com/finance/beta/quote/",
                    fmpBaseUrl: "https://financialmodelingprep.com",
                    fmpApiKey: ""
                  })}>
                    Reset Defaults
                  </Button>
                  <Button variant="default" size="sm" onClick={() => saveSettings(appSettingsState)}>
                    Save Integrations
                  </Button>
                </div>
              </CardContent>
            </Card>

            <div className="space-y-5">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Registered Account Room</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-xs text-muted-foreground">Enter your known contribution room from CRA MyAccount for accurate tracking.</p>
                  <div className="grid grid-cols-3 gap-3">
                    {(['RRSP', 'TFSA', 'RESP'] as const).map(type => {
                      const storageKey = `folio_room_${type.toLowerCase()}`;
                      const [val, setVal] = useState(() => localStorage.getItem(storageKey) || '');
                      return (
                        <div key={type} className="space-y-1.5">
                          <Label className="text-xs">{type} Room ($)</Label>
                          <Input
                            type="number"
                            data-testid={`input-room-${type.toLowerCase()}`}
                            value={val}
                            onChange={e => {
                              setVal(e.target.value);
                              localStorage.setItem(storageKey, e.target.value);
                            }}
                            placeholder="0.00"
                            className="text-xs h-9"
                          />
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Dashboard Settings</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <p className="text-xs font-semibold text-foreground mb-1">Income Tracking Accounts</p>
                    <p className="text-[11px] text-muted-foreground mb-2">Select which accounts to include in the Overview Dashboard "Total Income" calculations.</p>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto border rounded p-2 bg-muted/20">
                      {(accounts || []).map(acc => (
                        <div key={acc.id} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            id={`acc-${acc.id}`}
                            checked={incomeAccounts.includes(acc.id)}
                            onChange={() => toggleIncomeAccount(acc.id)}
                            className="h-3.5 w-3.5 rounded border-gray-300"
                          />
                          <Label htmlFor={`acc-${acc.id}`} className="text-xs cursor-pointer">{acc.name} ({acc.type})</Label>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-foreground mb-1">Net Worth Accounts</p>
                    <p className="text-[11px] text-muted-foreground mb-2">Select which accounts to include in the Overview Dashboard "Total Net Worth" calculations.</p>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto border rounded p-2 bg-muted/20">
                      {(accounts || []).map(acc => (
                        <div key={acc.id} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            id={`nw-acc-${acc.id}`}
                            checked={isNetWorthChecked(acc.id)}
                            onChange={() => toggleNetWorthAccount(acc.id)}
                            className="h-3.5 w-3.5 rounded border-gray-300"
                          />
                          <Label htmlFor={`nw-acc-${acc.id}`} className="text-xs cursor-pointer">{acc.name} ({acc.type})</Label>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-border/50 pt-3 mt-3">
                    <div>
                      <p className="text-xs font-semibold text-foreground mb-0.5">Remember Hide/Reveal State</p>
                      <p className="text-[11px] text-muted-foreground">Keep dashboards revealed or blurred across sessions instead of defaulting to blurred.</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={rememberBlurState}
                      onChange={toggleRememberBlurState}
                      className="h-3.5 w-3.5 rounded border-gray-300 cursor-pointer"
                    />
                  </div>
                </CardContent>
              </Card>

              <RssFeedSettings 
                appSettingsState={appSettingsState} 
                setAppSettingsState={setAppSettingsState} 
                saveSettings={saveSettings} 
              />

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">About Finney</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between py-0.5">
                    <span className="text-muted-foreground">Storage</span>
                    <span className="font-medium">SQLite Database (local server)</span>
                  </div>
                  <div className="flex items-center justify-between py-0.5">
                    <span className="text-muted-foreground">Data Privacy</span>
                    <span className="font-medium">All data stays on your device</span>
                  </div>
                  <div className="flex items-center justify-between py-0.5">
                    <span className="text-muted-foreground">Market Data</span>
                    <span className="font-medium">Yahoo Finance (15-min delay)</span>
                  </div>
                  <div className="flex items-center justify-between py-0.5">
                    <span className="text-muted-foreground">Version</span>
                    <span className="font-medium">{appSettingsState.homeCurrency ? __APP_VERSION__ : '1.0.0'}</span>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Tax Information (Canada)</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground space-y-1.5">
              <p>Capital gains inclusion rate: 50% (verify with CRA).</p>
              <p>TFSA annual limit: $7,000 (2024). Cumulative room since 2009 for eligible Canadians: $95,000.</p>
              <p>RRSP limit: 18% of prior year earned income, up to $31,560 (2024).</p>
              <p>RESP lifetime contribution limit: $50,000 per beneficiary. CESG: 20% on first $2,500/yr = $500/yr, lifetime max $7,200.</p>
              <p className="text-[10px] italic">This app is for tracking purposes only. Consult a tax professional for official advice.</p>
            </CardContent>
          </Card>
        </TabsContent>

        {/* HOLDINGS & ASSETS CONFIGURATION */}
        <TabsContent value="holdings" className="mt-4 space-y-5">
          <AssetCategoriesSettings />
          <HoldingsBreakdownSettings />
        </TabsContent>

        {/* INVESTMENTS CONFIGURATION */}
        <TabsContent value="investments" className="mt-4 space-y-5">
          <TransactionTypesSettings />
        </TabsContent>

        {/* DATA MANAGEMENT */}
        <TabsContent value="data" className="mt-4 space-y-5">
          <div className="grid md:grid-cols-2 gap-5">
            <Card className="h-fit">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Data Backup & Recovery</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3.5">
                <div className="flex items-center justify-between py-1.5">
                  <div>
                    <p className="text-sm font-medium">Export Backup</p>
                    <p className="text-xs text-muted-foreground">Download all your data as a JSON file</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={exportBackup} data-testid="button-export-backup">
                    <Download className="h-3.5 w-3.5 mr-1.5" /> Export
                  </Button>
                </div>
                <Separator />
                <div className="flex items-center justify-between py-1.5">
                  <div>
                    <p className="text-sm font-medium">Import Backup</p>
                    <p className="text-xs text-muted-foreground">Restore from a previously exported JSON backup</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => document.getElementById('backup-import')?.click()} data-testid="button-import-backup">
                    <Upload className="h-3.5 w-3.5 mr-1.5" /> Import
                  </Button>
                </div>
                <input id="backup-import" type="file" accept=".json" className="hidden"
                  onChange={e => { if (e.target.files?.[0]) importBackup(e.target.files[0]); }} />
              </CardContent>
            </Card>

            <div className="space-y-5">
              <div className="border border-destructive/20 rounded-lg p-5 bg-destructive/5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-semibold text-destructive flex items-center gap-1.5">
                      <AlertTriangle className="h-4.5 w-4.5 text-destructive" /> Danger Zone
                    </h4>
                    <p className="text-xs text-muted-foreground">Wipe database tables or clear database records</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowDangerZone(!showDangerZone)}
                    className="border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                  >
                    {showDangerZone ? 'Hide Danger Zone' : 'Show Danger Zone'}
                  </Button>
                </div>

                {showDangerZone && (
                  <div className="space-y-4 pt-3 border-t border-destructive/15 animate-in fade-in slide-in-from-top-1 duration-200">
                    <div className="flex items-center justify-between py-1">
                      <div>
                        <p className="text-sm font-semibold text-destructive">Wipe Database</p>
                        <p className="text-xs text-muted-foreground">Clear transactions or reset the app database</p>
                      </div>
                      <Button variant="destructive" size="sm" onClick={() => { setClearScope({type: ''}); setClearDialog(true); }} data-testid="button-clear-data">
                        <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Reset Options...
                      </Button>
                    </div>
                    <Separator className="bg-destructive/15" />
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground font-semibold">Immediate Reset Dropdown:</p>
                      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                        <Select value={clearScope.type || 'none'} onValueChange={(v: any) => setClearScope({type: v === 'none' ? '' : v})}>
                          <SelectTrigger className="w-[180px]">
                            <SelectValue placeholder="Select Option" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">Select Option</SelectItem>
                            <SelectItem value="account">Specific Account</SelectItem>
                            <SelectItem value="portfolio">Specific Portfolio</SelectItem>
                            <SelectItem value="all">Entire Database</SelectItem>
                          </SelectContent>
                        </Select>
                        
                        {clearScope.type === 'portfolio' && (
                          <Select value={clearScope.id || ''} onValueChange={(v) => setClearScope({...clearScope, id: v})}>
                            <SelectTrigger className="w-[180px]">
                              <SelectValue placeholder="Select Portfolio" />
                            </SelectTrigger>
                            <SelectContent>
                              {portfolios.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        )}
                        {clearScope.type === 'account' && (
                          <Select value={clearScope.id || ''} onValueChange={(v) => setClearScope({...clearScope, id: v})}>
                            <SelectTrigger className="w-[180px]">
                              <SelectValue placeholder="Select Account" />
                            </SelectTrigger>
                            <SelectContent>
                              {accounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        )}

                        <Button variant="destructive" onClick={() => setClearDialog(true)} disabled={!clearScope.type || (clearScope.type !== 'all' && !clearScope.id)}>
                          <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Clear...
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </TabsContent>

        {/* USER MANAGEMENT */}
        <TabsContent value="user" className="mt-4 space-y-5">
          <UserAdminSettings />
        </TabsContent>
      </Tabs>

      <Dialog open={clearDialog} onOpenChange={setClearDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" /> Clear Data
            </DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-4">
            <div className="space-y-1.5">
              <Label>Scope Type</Label>
              <Select value={clearScope.type || 'none'} onValueChange={(v: any) => setClearScope({type: v === 'none' ? '' : v, id: ''})}>
                <SelectTrigger><SelectValue placeholder="Select Option" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Select Option</SelectItem>
                  <SelectItem value="account">Specific Account</SelectItem>
                  <SelectItem value="portfolio">Specific Portfolio</SelectItem>
                  <SelectItem value="all">Entire Database</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            {clearScope.type === 'all' && (
              <p className="text-sm text-destructive font-medium mt-4">
                This will permanently delete all portfolios, accounts, securities, transactions, holdings, and contribution records. This action cannot be undone. Export a backup first if you want to keep your data.
              </p>
            )}
            
            {(clearScope.type === 'portfolio' || clearScope.type === 'account') && (
              <div className="space-y-1.5 mt-4">
                <Label>Target</Label>
                <Select value={clearScope.id || ''} onValueChange={v => setClearScope(s => ({...s, id: v}))}>
                  <SelectTrigger><SelectValue placeholder={`Select ${clearScope.type}...`} /></SelectTrigger>
                  <SelectContent>
                    {clearScope.type === 'portfolio' 
                      ? portfolios.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)
                      : accounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)
                    }
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground mt-2">
                  The {clearScope.type} will remain, but its transaction history will be wiped.
                </p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setClearDialog(false)}>Cancel</Button>
            <Button variant="destructive" onClick={clearData} disabled={clearing || (clearScope.type !== 'all' && !clearScope.id)} data-testid="button-confirm-clear">
              {clearing ? 'Clearing...' : 'Yes, Delete Selected'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
