// Version is injected via Vite define
import { useState, useEffect, useMemo, useRef } from 'react';
import { db } from '@/lib/db';
import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useAssetCategories, useAppSettings } from '../hooks/useFinanceData';
import { useAuth } from '../contexts/AuthContext';
import { AlertTriangle, Download, Upload, Trash2, Globe, Link2, RefreshCw, Edit, Plus, X, Eye, EyeOff, ChevronDown, ArrowUp, ArrowDown, ChevronUp, Home, Search, PieChart, Landmark, Tag, Briefcase, ClipboardList, TrendingUp, BarChart, Cog, CheckCircle2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { Separator } from '@/components/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_MENU_CONFIG, type MenuItem, type MenuSection } from '../lib/defaultMenu';
import { getMdiIconPath } from '@/lib/mdiIcons';
import { RssFeedSettings } from '@/components/RssFeedSettings';
import { TaxRatesSettings } from '@/components/TaxRatesSettings';
import { getUserTaxRatesStorageKey, resolveTaxRates, type TaxRate } from '@/lib/taxRates';
import { UserAdminSettings } from '@/components/UserAdminSettings';
import { TransactionTypesSettings } from '@/components/TransactionTypesSettings';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EditSecurityDialog } from '@/components/EditSecurityDialog';
import { apiFetch } from '@/lib/api';
import { toSafeHttpUrl } from '@/lib/urlUtils';
import { normalizeAssetAllocations } from '@workspace/finance-logic';
import { Badge } from '@/components/ui/badge';
import { SearchableSelect } from '@/components/SearchableSelect';
import { AuditTrailModal } from '@/components/AuditTrailModal';
import { useUserLocalStorage } from '../hooks/useUserLocalStorage';
import { useMobileNavPreferences } from '@/hooks/useMobileNavPreferences';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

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
    const parsed = normalizeAssetAllocations(sec.assetAllocations);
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
                        {toSafeHttpUrl(sec.homepageUrl) && (
                          <a href={toSafeHttpUrl(sec.homepageUrl)!} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-primary">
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
                        {toSafeHttpUrl(sec.portfolioInfoUrl) && (
                          <a href={toSafeHttpUrl(sec.portfolioInfoUrl)!} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-primary">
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
            const data = await apiFetch(`/finance/securities/${updatedSec.id}/update-security-info`, {
              method: 'POST',
              body: JSON.stringify(updatedSec)
            });
            queryClient.invalidateQueries({ queryKey: ['securities'] });
            queryClient.invalidateQueries({ queryKey: ['transactions'] });
            queryClient.invalidateQueries({ queryKey: ['holdings'] });
            setSelectedSec(null);
            toast({
              title: data?.merged
                ? `Merged security into ${data.security?.symbol || updatedSec.symbol}`
                : `Saved security info & allocations for ${updatedSec.symbol}`
            });
          }}
        />
      </CardContent>
    </Card>
  );
}

function ChangePasswordForm() {
  const { toast } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword || !confirmPassword) {
      toast({ title: 'All fields are required', variant: 'destructive' });
      return;
    }
    if (newPassword !== confirmPassword) {
      toast({ title: 'New passwords do not match', variant: 'destructive' });
      return;
    }
    setIsSaving(true);
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword })
      });
      toast({ title: 'Password updated successfully' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      toast({ title: 'Error updating password', description: err.message || 'Action failed', variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="current-password">Current Password</Label>
        <Input 
          id="current-password" 
          type="password" 
          value={currentPassword} 
          onChange={e => setCurrentPassword(e.target.value)} 
          required 
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="new-password">New Password</Label>
        <Input 
          id="new-password" 
          type="password" 
          value={newPassword} 
          onChange={e => setNewPassword(e.target.value)} 
          required 
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="confirm-password">Confirm New Password</Label>
        <Input 
          id="confirm-password" 
          type="password" 
          value={confirmPassword} 
          onChange={e => setConfirmPassword(e.target.value)} 
          required 
        />
      </div>
      <Button type="submit" disabled={isSaving} className="w-full">
        {isSaving ? 'Updating...' : 'Update Password'}
      </Button>
    </form>
  );
}

export default function SettingsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  
  

  const queryClient = useQueryClient();
  const [clearDialog, setClearDialog] = useState(false);
  const [clearScope, setClearScope] = useState<{type: '' | 'all' | 'portfolio' | 'account', id?: string}>({type: ''});
  const [clearing, setClearing] = useState(false);
  const [showDangerZone, setShowDangerZone] = useState(false);
  const [showFmpApiKey, setShowFmpApiKey] = useState(false);
  const [testingFmp, setTestingFmp] = useState(false);
  const [fmpTestResult, setFmpTestResult] = useState<{ success: boolean; message: string; details?: string } | null>(null);

  const handleTestFmp = async () => {
    if (!appSettingsState.fmpApiKey?.trim()) {
      toast({ title: "FMP API Key is required to test", variant: "destructive" });
      return;
    }
    setTestingFmp(true);
    setFmpTestResult(null);
    try {
      const res = await apiFetch("/finance/test-fmp-connection", {
        method: "POST",
        body: JSON.stringify({
          baseUrl: appSettingsState.fmpBaseUrl,
          apiKey: appSettingsState.fmpApiKey,
          symbol: "AAPL"
        })
      });
      setFmpTestResult({
        success: true,
        message: res.message || "FMP API connection successful!"
      });
      toast({ title: "FMP Connection Successful", description: res.message });
    } catch (e: any) {
      setFmpTestResult({
        success: false,
        message: e.message || "Failed to connect to FMP API"
      });
      toast({
        title: "FMP Connection Test Failed",
        description: e.message,
        variant: "destructive"
      });
    } finally {
      setTestingFmp(false);
    }
  };
  
  const [confirmText, setConfirmText] = useState('');
  const [wipeStep, setWipeStep] = useState(1);
  const [showAuditModal, setShowAuditModal] = useState(false);

  useEffect(() => {
    if (!clearDialog) {
      setConfirmText('');
      setWipeStep(1);
    }
  }, [clearDialog]);

  const portfolios = usePortfolios().data || [];
  const accounts = useAccounts().data || [];
  const appSettings = useAppSettings();

  const [appSettingsState, setAppSettingsState] = useState<any>({});
  useEffect(() => {
    if (appSettings.data && user) {
      const localDefault = localStorage.getItem(`finney_${user.id}_default_expense_account_id`) || localStorage.getItem('finney_default_expense_account_id');
      setAppSettingsState({
        ...appSettings.data,
        defaultExpenseAccountId: localDefault !== null ? (localDefault || null) : appSettings.data.defaultExpenseAccountId
      });
    }
  }, [appSettings.data, user]);

  // Sidebar Menu Customization states
  const [localMenuLayout, setLocalMenuLayout] = useState<MenuSection[]>([]);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [newMenuItem, setNewMenuItem] = useState({ label: '', icon: 'web', url: '', openInNewTab: false, sectionId: '' });

  // Mobile Bottom Bar Customization states
  const { hideLabels } = useMobileNavPreferences();
  const [selectedShortcuts, setSelectedShortcuts] = useState<string[]>([]);

  useEffect(() => {
    if (user) {
      const saved = localStorage.getItem(`finney_${user.id}_bottom_bar_shortcuts`);
      if (saved) {
        try {
          setSelectedShortcuts(JSON.parse(saved));
        } catch (e) {
          setSelectedShortcuts(['home', 'ledger-add', 'ledger-search', 'expense-reports']);
        }
      } else if (appSettings.data?.bottomBarShortcuts) {
        try {
          const parsed = typeof appSettings.data.bottomBarShortcuts === 'string' 
            ? JSON.parse(appSettings.data.bottomBarShortcuts) 
            : appSettings.data.bottomBarShortcuts;
          setSelectedShortcuts(parsed);
        } catch (e) {
          setSelectedShortcuts(['home', 'ledger-add', 'ledger-search', 'expense-reports']);
        }
      } else {
        setSelectedShortcuts(['home', 'ledger-add', 'ledger-search', 'expense-reports']);
      }
    }
  }, [appSettings.data, user]);

  const handleToggleShortcut = async (id: string) => {
    let updated: string[];
    if (selectedShortcuts.includes(id)) {
      if (selectedShortcuts.length <= 3) {
        toast({
          title: "Minimum limit reached",
          description: "You must select at least 3 shortcuts for a proper mobile layout.",
          variant: "destructive"
        });
        return;
      }
      updated = selectedShortcuts.filter(s => s !== id);
    } else {
      if (selectedShortcuts.length >= 5) {
        toast({
          title: "Maximum limit reached",
          description: "A maximum of 5 shortcuts is allowed on mobile to ensure readable spacing.",
          variant: "destructive"
        });
        return;
      }
      updated = [...selectedShortcuts, id];
    }

    setSelectedShortcuts(updated);
    
    // Save to local storage for all users
    if (user) {
      localStorage.setItem(`finney_${user.id}_bottom_bar_shortcuts`, JSON.stringify(updated));
    }

    // Save to database if admin
    if (user?.role === 'admin') {
      const newSettings = { ...appSettingsState, bottomBarShortcuts: updated };
      setAppSettingsState(newSettings);
      try {
        await apiFetch(`/db/appSettings/default`, {
          method: 'PATCH',
          body: JSON.stringify(newSettings)
        });
        const { fmpApiKey: _redacted1, ...safeShortcutsSettings } = newSettings;
        localStorage.setItem('finney_app_settings', JSON.stringify(safeShortcutsSettings));
        queryClient.invalidateQueries({ queryKey: ['appSettings'] });
      } catch (e: any) {
        console.error("Failed to save bottom bar shortcuts to DB:", e);
      }
    }
    toast({ title: 'Shortcuts updated' });
  };

  useEffect(() => {
    if (appSettings.data) {
      setLocalMenuLayout(appSettings.data.menuConfig || DEFAULT_MENU_CONFIG);
    }
  }, [appSettings.data]);

  const handleSaveMenuLayout = async (newLayout: MenuSection[]) => {
    setLocalMenuLayout(newLayout);
    const newSettings = { ...appSettingsState, menuConfig: newLayout };
    setAppSettingsState(newSettings);
    try {
      await apiFetch(`/db/appSettings/default`, {
        method: 'PATCH',
        body: JSON.stringify(newSettings)
      });
      const { fmpApiKey: _redacted2, ...safeMenuSettings } = newSettings;
      localStorage.setItem('finney_app_settings', JSON.stringify(safeMenuSettings));
      queryClient.invalidateQueries({ queryKey: ['appSettings'] });
      toast({ title: 'Menu layout saved' });
    } catch (e: any) {
      toast({ title: 'Error saving menu layout', description: e.message, variant: 'destructive' });
    }
  };

  const handleMoveSection = (index: number, direction: 'up' | 'down') => {
    const newLayout = [...localMenuLayout];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newLayout.length) return;
    
    const temp = newLayout[index];
    newLayout[index] = newLayout[targetIndex];
    newLayout[targetIndex] = temp;
    
    handleSaveMenuLayout(newLayout);
  };

  const handleUpdateSectionTitle = (sectionIndex: number, newTitle: string) => {
    const newLayout = JSON.parse(JSON.stringify(localMenuLayout));
    newLayout[sectionIndex].title = newTitle;
    setLocalMenuLayout(newLayout);
  };

  const handleMoveItem = (sectionIndex: number, itemIndex: number, direction: 'up' | 'down') => {
    const newLayout = JSON.parse(JSON.stringify(localMenuLayout));
    const section = newLayout[sectionIndex];
    const targetIndex = direction === 'up' ? itemIndex - 1 : itemIndex + 1;
    if (targetIndex < 0 || targetIndex >= section.items.length) return;
    
    const temp = section.items[itemIndex];
    section.items[itemIndex] = section.items[targetIndex];
    section.items[targetIndex] = temp;
    
    handleSaveMenuLayout(newLayout);
  };

  const handleUpdateItem = (sectionIndex: number, itemIndex: number, updates: Partial<MenuItem>) => {
    const newLayout = JSON.parse(JSON.stringify(localMenuLayout));
    const item = newLayout[sectionIndex].items[itemIndex];
    Object.assign(item, updates);
    setLocalMenuLayout(newLayout);
  };

  const handleSaveLayout = () => {
    handleSaveMenuLayout(localMenuLayout);
  };

  const handleDeleteItem = (sectionIndex: number, itemIndex: number) => {
    const newLayout = JSON.parse(JSON.stringify(localMenuLayout));
    newLayout[sectionIndex].items.splice(itemIndex, 1);
    handleSaveMenuLayout(newLayout);
  };

  const handleRestoreDefaults = async () => {
    setLocalMenuLayout(DEFAULT_MENU_CONFIG);
    const newSettings = { ...appSettingsState, menuConfig: null };
    setAppSettingsState(newSettings);
    try {
      await apiFetch(`/db/appSettings/default`, {
        method: 'PATCH',
        body: JSON.stringify(newSettings)
      });
      const { fmpApiKey: _redacted3, ...safeDefaultSettings } = newSettings;
      localStorage.setItem('finney_app_settings', JSON.stringify(safeDefaultSettings));
      queryClient.invalidateQueries({ queryKey: ['appSettings'] });
      toast({ title: 'Menu layout restored to defaults' });
    } catch (e: any) {
      toast({ title: 'Error restoring menu defaults', description: e.message, variant: 'destructive' });
    }
  };

  const handleAddMenuItem = () => {
    if (!newMenuItem.label || !newMenuItem.url || !newMenuItem.sectionId) {
      toast({ title: 'Error', description: 'Label, URL, and Section are required', variant: 'destructive' });
      return;
    }
    const safeMenuUrl = toSafeHttpUrl(newMenuItem.url);
    if (!safeMenuUrl) {
      toast({ title: 'Invalid URL', description: 'Custom menu URLs must start with http:// or https://', variant: 'destructive' });
      return;
    }

    const newLayout = JSON.parse(JSON.stringify(localMenuLayout));
    const section = newLayout.find((s: any) => s.id === newMenuItem.sectionId);
    if (!section) return;

    const cleanIcon = newMenuItem.icon.trim().replace(/^mdi-/, '');
    const newItemId = 'custom-' + crypto.randomUUID().substring(0, 8);

    section.items.push({
      id: newItemId,
      label: newMenuItem.label,
      path: newMenuItem.openInNewTab ? safeMenuUrl : `/iframe/${newItemId}`,
      icon: cleanIcon || 'web',
      isCustom: true,
      url: safeMenuUrl,
      openInNewTab: newMenuItem.openInNewTab
    });

    handleSaveMenuLayout(newLayout);
    setAddMenuOpen(false);
    setNewMenuItem({ label: '', icon: 'web', url: '', openInNewTab: false, sectionId: '' });
  };

  function MdiIcon({ name, className }: { name: string; className?: string }) {
    const path = getMdiIconPath(name);
    return (
      <svg viewBox="0 0 24 24" className={cn("h-4 w-4 shrink-0 fill-current", className)}>
        <path d={path} />
      </svg>
    );
  }

  const targetName = useMemo(() => {
    if (clearScope.type === 'portfolio' && clearScope.id) {
      return portfolios.find(p => p.id === clearScope.id)?.name || '';
    }
    if (clearScope.type === 'account' && clearScope.id) {
      return accounts.find(a => a.id === clearScope.id)?.name || '';
    }
    return '';
  }, [clearScope, portfolios, accounts]);

  const isDeleteDisabled = useMemo(() => {
    if (clearScope.type === 'all') {
      return wipeStep !== 2 || confirmText !== 'WIPE ENTIRE DATABASE';
    }
    if (clearScope.type === 'portfolio' || clearScope.type === 'account') {
      return !clearScope.id || confirmText !== targetName;
    }
    return true;
  }, [clearScope, wipeStep, confirmText, targetName]);

  const saveSettings = async (updates: any) => {
    const newSettings = { ...appSettingsState, ...updates };
    setAppSettingsState(newSettings);

    if (user && user.role !== 'admin') {
      let savedLocal = false;
      if ('defaultExpenseAccountId' in updates) {
        const val = updates.defaultExpenseAccountId;
        if (val === null) {
          localStorage.removeItem(`finney_${user.id}_default_expense_account_id`);
        } else {
          localStorage.setItem(`finney_${user.id}_default_expense_account_id`, val);
        }
        savedLocal = true;
      }
      if ('taxRates' in updates) {
        localStorage.setItem(
          getUserTaxRatesStorageKey(user.id),
          JSON.stringify(updates.taxRates)
        );
        savedLocal = true;
      }
      if (savedLocal) {
        toast({ title: 'Settings saved' });
      }
      return;
    }

    // Put settings in DB for admin
    try {
      await apiFetch(`/db/appSettings/default`, {
        method: 'PATCH',
        body: JSON.stringify(newSettings)
      });
      const { fmpApiKey: _redacted4, ...safeSavedSettings } = newSettings;
      localStorage.setItem('finney_app_settings', JSON.stringify(safeSavedSettings));
      if (user) {
        localStorage.removeItem(`finney_${user.id}_default_expense_account_id`);
        if ('taxRates' in updates) {
          localStorage.removeItem(getUserTaxRatesStorageKey(user.id));
        }
      }
      queryClient.invalidateQueries({ queryKey: ['appSettings'] });
      toast({ title: 'Settings saved' });
    } catch (e: any) {
      toast({ title: 'Error saving settings', description: e.message, variant: 'destructive' });
    }
  };

  const configuredTaxRates = useMemo<TaxRate[]>(
    () => resolveTaxRates(appSettingsState.taxRates, user?.id),
    [appSettingsState.taxRates, user?.id]
  );
  
  const { getSetting, getJsonSetting, setSetting, setJsonSetting, removeSetting } = useUserLocalStorage();

  const [incomeAccounts, setIncomeAccounts] = useState<string[]>([]);
  const [netWorthExcludedAccounts, setNetWorthExcludedAccounts] = useState<string[]>([]);
  const [rememberBlurState, setRememberBlurState] = useState(false);
  const [rooms, setRooms] = useState<Record<string, string>>({ rrsp: '', tfsa: '', resp: '' });

  useEffect(() => {
    if (!user) return;

    // Load income accounts
    const storedIncome = getJsonSetting('income_accounts');
    if (storedIncome) {
      setIncomeAccounts(storedIncome);
    } else if (accounts && accounts.length > 0) {
      const nonReg = accounts.filter(a => a.type === 'Non-Registered').map(a => a.id);
      setIncomeAccounts(nonReg);
    }

    // Load net worth excluded accounts
    const storedNW = getJsonSetting('net_worth_excluded_accounts');
    if (storedNW) {
      setNetWorthExcludedAccounts(storedNW);
    } else if (accounts && accounts.length > 0) {
      const hasExcludedKey = localStorage.getItem(`finney_${user.id}_net_worth_excluded_accounts`) !== null || localStorage.getItem('finney_net_worth_excluded_accounts') !== null;
      const hasIncludedKey = localStorage.getItem(`finney_${user.id}_net_worth_accounts`) !== null || localStorage.getItem('finney_net_worth_accounts') !== null;

      if (!hasExcludedKey && hasIncludedKey) {
        try {
          const storedIncluded = localStorage.getItem(`finney_${user.id}_net_worth_accounts`) || localStorage.getItem('finney_net_worth_accounts');
          if (storedIncluded) {
            const includedList: string[] = JSON.parse(storedIncluded);
            const excludedList = accounts
              .map(a => a.id)
              .filter(id => !includedList.includes(id));

            setNetWorthExcludedAccounts(excludedList);
            setJsonSetting('net_worth_excluded_accounts', excludedList);
            localStorage.removeItem(`finney_${user.id}_net_worth_accounts`);
            localStorage.removeItem('finney_net_worth_accounts');
          }
        } catch (e) {
          console.error("Failed to migrate net worth settings in Settings:", e);
        }
      } else {
        setNetWorthExcludedAccounts([]);
      }
    }

    // Load remember blur state
    setRememberBlurState(getSetting('remember_blur_state') === 'true');

    // Load registered room settings
    setRooms({
      rrsp: getSetting('room_rrsp') || getSetting('folio_room_rrsp') || '',
      tfsa: getSetting('room_tfsa') || getSetting('folio_room_tfsa') || '',
      resp: getSetting('room_resp') || getSetting('folio_room_resp') || '',
    });
  }, [user, accounts, getSetting, getJsonSetting, setJsonSetting]);

  const toggleIncomeAccount = (id: string) => {
    const newAccounts = incomeAccounts.includes(id) 
      ? incomeAccounts.filter(a => a !== id)
      : [...incomeAccounts, id];
    setIncomeAccounts(newAccounts);
    setJsonSetting('income_accounts', newAccounts);
  };

  const isNetWorthChecked = (accId: string) => {
    return !netWorthExcludedAccounts.includes(accId);
  };

  const toggleNetWorthAccount = (id: string) => {
    const newExcluded = netWorthExcludedAccounts.includes(id)
      ? netWorthExcludedAccounts.filter(a => a !== id)
      : [...netWorthExcludedAccounts, id];
    
    setNetWorthExcludedAccounts(newExcluded);
    setJsonSetting('net_worth_excluded_accounts', newExcluded);
  };

  const toggleRememberBlurState = () => {
    const nextVal = !rememberBlurState;
    setRememberBlurState(nextVal);
    setSetting('remember_blur_state', String(nextVal));
    if (!nextVal) {
      removeSetting('hide_net_worth');
      removeSetting('hide_portfolio_values');
      removeSetting('hide_holdings_values');
      removeSetting('hide_portfolios_values');
    }
  };

  async function exportBackup() {
    const data = {
      portfolios: await db.portfolios.toArray(),
      accounts: await db.accounts.toArray(),
      assetCategories: await db.assetCategories.toArray(),
      securities: await db.securities.toArray(),
      transactions: await db.transactions.toArray(),
      holdings: await db.holdings.toArray(),
      contributionRecords: await db.contributionRecords.toArray(),
      distributionImports: await db.distributionImports.toArray(),
      cdsTaxBreakdowns: await db.cdsTaxBreakdowns.toArray(),
      expenseCategories: await db.expenseCategories.toArray(),
      ledgerTransactions: await db.ledgerTransactions.toArray(),
      ledgerSplits: await db.ledgerSplits.toArray(),
      ledgerRecurringTransactions: await db.ledgerRecurringTransactions.toArray(),
      autoCategoryRules: await db.autoCategoryRules.toArray(),
      exportedAt: new Date().toISOString(),
      version: 2,
    };
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `finney-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ title: 'Full JSON backup exported (investments & banking ledger)' });
  }

  async function importBackup(file: File) {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data.portfolios || !data.accounts || !data.transactions) {
        toast({ title: 'Invalid backup file', variant: 'destructive' });
        return;
      }
      if (data.portfolios?.length) await db.portfolios.bulkPut(data.portfolios);
      if (data.accounts?.length) await db.accounts.bulkPut(data.accounts);
      if (data.assetCategories?.length) await db.assetCategories.bulkPut(data.assetCategories);
      if (data.securities?.length) await db.securities.bulkPut(data.securities);
      if (data.transactions?.length) await db.transactions.bulkPut(data.transactions);
      if (data.holdings?.length) await db.holdings.bulkPut(data.holdings);
      if (data.contributionRecords?.length) await db.contributionRecords.bulkPut(data.contributionRecords);
      if (data.distributionImports?.length) await db.distributionImports.bulkPut(data.distributionImports);
      if (data.cdsTaxBreakdowns?.length) await db.cdsTaxBreakdowns.bulkPut(data.cdsTaxBreakdowns);
      if (data.expenseCategories?.length) await db.expenseCategories.bulkPut(data.expenseCategories);
      if (data.ledgerTransactions?.length) await db.ledgerTransactions.bulkPut(data.ledgerTransactions);
      if (data.ledgerSplits?.length) await db.ledgerSplits.bulkPut(data.ledgerSplits);
      if (data.ledgerRecurringTransactions?.length) await db.ledgerRecurringTransactions.bulkPut(data.ledgerRecurringTransactions);
      if (data.autoCategoryRules?.length) await db.autoCategoryRules.bulkPut(data.autoCategoryRules);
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
        await apiFetch(`/finance/accounts/${clearScope.id}/clear-transactions`, { method: 'POST' });
        if (isBanking) {
          toast({ title: 'Banking transactions cleared' });
        } else {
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
        <TabsList className="flex flex-wrap items-center gap-1.5 h-auto p-1.5 bg-muted/60 rounded-xl w-full border border-border/40">
          <TabsTrigger value="general" className="px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap">General</TabsTrigger>
          <TabsTrigger value="bottombar" className="px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap">Mobile Nav</TabsTrigger>
          {user?.role === 'admin' && (
            <>
              <TabsTrigger value="menu" className="px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap">Sidebar Menu</TabsTrigger>
              <TabsTrigger value="holdings" className="px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap">Holdings & Assets</TabsTrigger>
              <TabsTrigger value="investments" className="px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap">Investments</TabsTrigger>
              <TabsTrigger value="securities" className="px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap">Manage Securities</TabsTrigger>
              <TabsTrigger value="data" className="px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap">Data Management</TabsTrigger>
              <TabsTrigger value="user" className="px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap">User Management</TabsTrigger>
            </>
          )}
          <TabsTrigger value="profile" className="px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap">Profile</TabsTrigger>
        </TabsList>

        {/* GENERAL SETTINGS */}
        <TabsContent value="general" className="mt-4 space-y-5">
          <div className="grid md:grid-cols-2 gap-5">
            {user?.role === 'admin' ? (
              <>
                <div className="space-y-5">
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
                            <p className="text-[11px] text-muted-foreground">
                              Note: FMP free accounts return HTTP 402 for certain ETF and international endpoints. Finney automatically uses Yahoo Finance as a free, full-coverage source for ETF breakdowns and live quotes.
                            </p>

                            <div className="pt-1 flex flex-col gap-2">
                              <div className="flex items-center gap-2">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-8 text-xs"
                                  onClick={handleTestFmp}
                                  disabled={testingFmp || !appSettingsState.fmpApiKey?.trim()}
                                >
                                  {testingFmp ? (
                                    <>
                                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                                      Testing FMP Key...
                                    </>
                                  ) : (
                                    <>
                                      <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                                      Test FMP Connection
                                    </>
                                  )}
                                </Button>
                              </div>

                              {fmpTestResult && (
                                <div
                                  className={cn(
                                    "p-2.5 rounded-md text-xs flex items-start gap-2 border",
                                    fmpTestResult.success
                                      ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                                      : "bg-destructive/10 border-destructive/20 text-destructive"
                                  )}
                                >
                                  {fmpTestResult.success ? (
                                    <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
                                  ) : (
                                    <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                                  )}
                                  <div className="space-y-0.5 leading-relaxed">
                                    <div className="font-semibold">
                                      {fmpTestResult.success ? "Connection Succeeded" : "Connection Failed"}
                                    </div>
                                    <div>{fmpTestResult.message}</div>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                      
                      <div className="space-y-1.5 border-t border-border/50 pt-3">
                        <h4 className="text-xs font-semibold text-primary mb-1">Proxy Security Allowlist</h4>
                        <div className="space-y-1.5">
                          <Label className="text-xs">Allowed Domains (comma or newline separated)</Label>
                          <textarea
                            value={appSettingsState.allowedDomains || ''}
                            onChange={e => setAppSettingsState({ ...appSettingsState, allowedDomains: e.target.value })}
                            placeholder="e.g. fund-docs.vanguard.com, www.bmo.com, www.blackrock.com"
                            className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-xs ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 text-foreground font-mono"
                          />
                          <p className="text-[10px] text-muted-foreground leading-normal">
                            Only authenticated proxy requests to domains listed here or automatically allowed domains (like configured RSS feeds, Yahoo Finance, Google Finance, Stooq, and FMP) are permitted for security.
                          </p>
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
                          fmpApiKey: "",
                          allowedDomains: ""
                        })}>
                          Reset Defaults
                        </Button>
                        <Button variant="default" size="sm" onClick={() => saveSettings(appSettingsState)}>
                          Save Integrations
                        </Button>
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

                <div className="space-y-5">
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">Registered Account Room</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <p className="text-xs text-muted-foreground">Enter your known contribution room from CRA MyAccount for accurate tracking.</p>
                      <div className="grid grid-cols-3 gap-3">
                        {(['RRSP', 'TFSA', 'RESP'] as const).map(type => {
                          const key = type.toLowerCase() as 'rrsp' | 'tfsa' | 'resp';
                          const val = rooms[key] || '';
                          return (
                            <div key={type} className="space-y-1.5">
                              <Label className="text-xs">{type} Room ($)</Label>
                              <Input
                                type="number"
                                data-testid={`input-room-${key}`}
                                value={val}
                                onChange={e => {
                                  const newVal = e.target.value;
                                  setRooms(prev => ({ ...prev, [key]: newVal }));
                                  setSetting(`room_${key}`, newVal);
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
                        <div className="space-y-1.5 max-h-48 overflow-y-auto border rounded p-2 bg-muted/20">
                          {(() => {
                            const BANKING_TYPES = ["Checking", "Savings", "Credit Card", "Cash", "Line of Credit", "Expenses"];
                            const investmentAccs = (accounts || []).filter(a => !BANKING_TYPES.includes(a.type));
                            const bankingAccs = (accounts || []).filter(a => BANKING_TYPES.includes(a.type));
                            
                            return (
                              <div className="space-y-3">
                                {investmentAccs.length > 0 && (
                                  <div className="space-y-1.5">
                                    <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider sticky top-0 bg-background py-0.5 z-10">Investment Accounts</div>
                                    {investmentAccs.map(acc => (
                                      <div key={acc.id} className="flex items-center gap-2 pl-1">
                                        <input
                                          type="checkbox"
                                          id={`acc-${acc.id}`}
                                          checked={incomeAccounts.includes(acc.id)}
                                          onChange={() => toggleIncomeAccount(acc.id)}
                                          className="h-3.5 w-3.5 rounded border-gray-300 cursor-pointer"
                                        />
                                        <Label htmlFor={`acc-${acc.id}`} className="text-xs cursor-pointer">{acc.name} ({acc.type})</Label>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {bankingAccs.length > 0 && (
                                  <div className="space-y-1.5 pt-1">
                                    <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider sticky top-0 bg-background py-0.5 z-10 border-t border-border/30 pt-1.5">Banking Accounts</div>
                                    {bankingAccs.map(acc => (
                                      <div key={acc.id} className="flex items-center gap-2 pl-1">
                                        <input
                                          type="checkbox"
                                          id={`acc-${acc.id}`}
                                          checked={incomeAccounts.includes(acc.id)}
                                          onChange={() => toggleIncomeAccount(acc.id)}
                                          className="h-3.5 w-3.5 rounded border-gray-300 cursor-pointer"
                                        />
                                        <Label htmlFor={`acc-${acc.id}`} className="text-xs cursor-pointer">{acc.name} ({acc.type})</Label>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      <div>
                        <p className="text-xs font-semibold text-foreground mb-1">Net Worth Accounts</p>
                        <p className="text-[11px] text-muted-foreground mb-2">Select which accounts to include in the Overview Dashboard "Total Net Worth" calculations.</p>
                        <div className="space-y-1.5 max-h-48 overflow-y-auto border rounded p-2 bg-muted/20">
                          {(() => {
                            const BANKING_TYPES = ["Checking", "Savings", "Credit Card", "Cash", "Line of Credit", "Expenses"];
                            const investmentAccs = (accounts || []).filter(a => !BANKING_TYPES.includes(a.type));
                            const bankingAccs = (accounts || []).filter(a => BANKING_TYPES.includes(a.type));
                            
                            return (
                              <div className="space-y-3">
                                {investmentAccs.length > 0 && (
                                  <div className="space-y-1.5">
                                    <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider sticky top-0 bg-background py-0.5 z-10">Investment Accounts</div>
                                    {investmentAccs.map(acc => (
                                      <div key={acc.id} className="flex items-center gap-2 pl-1">
                                        <input
                                          type="checkbox"
                                          id={`nw-acc-${acc.id}`}
                                          checked={isNetWorthChecked(acc.id)}
                                          onChange={() => toggleNetWorthAccount(acc.id)}
                                          className="h-3.5 w-3.5 rounded border-gray-300 cursor-pointer"
                                        />
                                        <Label htmlFor={`nw-acc-${acc.id}`} className="text-xs cursor-pointer">{acc.name} ({acc.type})</Label>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {bankingAccs.length > 0 && (
                                  <div className="space-y-1.5 pt-1">
                                    <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider sticky top-0 bg-background py-0.5 z-10 border-t border-border/30 pt-1.5">Banking Accounts</div>
                                    {bankingAccs.map(acc => (
                                      <div key={acc.id} className="flex items-center gap-2 pl-1">
                                        <input
                                          type="checkbox"
                                          id={`nw-acc-${acc.id}`}
                                          checked={isNetWorthChecked(acc.id)}
                                          onChange={() => toggleNetWorthAccount(acc.id)}
                                          className="h-3.5 w-3.5 rounded border-gray-300 cursor-pointer"
                                        />
                                        <Label htmlFor={`nw-acc-${acc.id}`} className="text-xs cursor-pointer">{acc.name} ({acc.type})</Label>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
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

                      <div className="border-t border-border/50 pt-3">
                        <Label className="text-xs font-semibold text-foreground mb-1 block">Default Expense Account</Label>
                        <p className="text-[11px] text-muted-foreground mb-2">Used as the default account filter for expense summary cards and spending reports.</p>
                        <Select 
                          value={appSettingsState.defaultExpenseAccountId || 'all'} 
                          onValueChange={v => {
                            saveSettings({ defaultExpenseAccountId: v === 'all' ? null : v });
                          }}
                        >
                          <SelectTrigger className="w-full text-xs h-9">
                            <SelectValue placeholder="All Accounts (None)" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">All Accounts (None)</SelectItem>
                            {accounts
                              .filter(a => ['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'].includes(a.type))
                              .map(acc => (
                                <SelectItem key={acc.id} value={acc.id}>{acc.name} ({acc.type})</SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </CardContent>
                  </Card>

                  <TaxRatesSettings
                    taxRates={configuredTaxRates}
                    onSave={(rates) => saveSettings({ taxRates: rates })}
                  />
                </div>
              </>
            ) : (
              // Standard user view: show only settings they can control (Registered Account Room, Dashboard Settings)
              <>
                <div className="space-y-5">
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">Registered Account Room</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <p className="text-xs text-muted-foreground">Enter your known contribution room from CRA MyAccount for accurate tracking.</p>
                      <div className="grid grid-cols-3 gap-3">
                        {(['RRSP', 'TFSA', 'RESP'] as const).map(type => {
                          const key = type.toLowerCase() as 'rrsp' | 'tfsa' | 'resp';
                          const val = rooms[key] || '';
                          return (
                            <div key={type} className="space-y-1.5">
                              <Label className="text-xs">{type} Room ($)</Label>
                              <Input
                                type="number"
                                data-testid={`input-room-${key}`}
                                value={val}
                                onChange={e => {
                                  const newVal = e.target.value;
                                  setRooms(prev => ({ ...prev, [key]: newVal }));
                                  setSetting(`room_${key}`, newVal);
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
                        <div className="space-y-1.5 max-h-48 overflow-y-auto border rounded p-2 bg-muted/20">
                          {(() => {
                            const BANKING_TYPES = ["Checking", "Savings", "Credit Card", "Cash", "Line of Credit", "Expenses"];
                            const investmentAccs = (accounts || []).filter(a => !BANKING_TYPES.includes(a.type));
                            const bankingAccs = (accounts || []).filter(a => BANKING_TYPES.includes(a.type));
                            
                            return (
                              <div className="space-y-3">
                                {investmentAccs.length > 0 && (
                                  <div className="space-y-1.5">
                                    <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider sticky top-0 bg-background py-0.5 z-10">Investment Accounts</div>
                                    {investmentAccs.map(acc => (
                                      <div key={acc.id} className="flex items-center gap-2 pl-1">
                                        <input
                                          type="checkbox"
                                          id={`acc-${acc.id}`}
                                          checked={incomeAccounts.includes(acc.id)}
                                          onChange={() => toggleIncomeAccount(acc.id)}
                                          className="h-3.5 w-3.5 rounded border-gray-300 cursor-pointer"
                                        />
                                        <Label htmlFor={`acc-${acc.id}`} className="text-xs cursor-pointer">{acc.name} ({acc.type})</Label>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {bankingAccs.length > 0 && (
                                  <div className="space-y-1.5 pt-1">
                                    <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider sticky top-0 bg-background py-0.5 z-10 border-t border-border/30 pt-1.5">Banking Accounts</div>
                                    {bankingAccs.map(acc => (
                                      <div key={acc.id} className="flex items-center gap-2 pl-1">
                                        <input
                                          type="checkbox"
                                          id={`acc-${acc.id}`}
                                          checked={incomeAccounts.includes(acc.id)}
                                          onChange={() => toggleIncomeAccount(acc.id)}
                                          className="h-3.5 w-3.5 rounded border-gray-300 cursor-pointer"
                                        />
                                        <Label htmlFor={`acc-${acc.id}`} className="text-xs cursor-pointer">{acc.name} ({acc.type})</Label>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      <div>
                        <p className="text-xs font-semibold text-foreground mb-1">Net Worth Accounts</p>
                        <p className="text-[11px] text-muted-foreground mb-2">Select which accounts to include in the Overview Dashboard "Total Net Worth" calculations.</p>
                        <div className="space-y-1.5 max-h-48 overflow-y-auto border rounded p-2 bg-muted/20">
                          {(() => {
                            const BANKING_TYPES = ["Checking", "Savings", "Credit Card", "Cash", "Line of Credit", "Expenses"];
                            const investmentAccs = (accounts || []).filter(a => !BANKING_TYPES.includes(a.type));
                            const bankingAccs = (accounts || []).filter(a => BANKING_TYPES.includes(a.type));
                            
                            return (
                              <div className="space-y-3">
                                {investmentAccs.length > 0 && (
                                  <div className="space-y-1.5">
                                    <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider sticky top-0 bg-background py-0.5 z-10">Investment Accounts</div>
                                    {investmentAccs.map(acc => (
                                      <div key={acc.id} className="flex items-center gap-2 pl-1">
                                        <input
                                          type="checkbox"
                                          id={`nw-acc-${acc.id}`}
                                          checked={isNetWorthChecked(acc.id)}
                                          onChange={() => toggleNetWorthAccount(acc.id)}
                                          className="h-3.5 w-3.5 rounded border-gray-300 cursor-pointer"
                                        />
                                        <Label htmlFor={`nw-acc-${acc.id}`} className="text-xs cursor-pointer">{acc.name} ({acc.type})</Label>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {bankingAccs.length > 0 && (
                                  <div className="space-y-1.5 pt-1">
                                    <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider sticky top-0 bg-background py-0.5 z-10 border-t border-border/30 pt-1.5">Banking Accounts</div>
                                    {bankingAccs.map(acc => (
                                      <div key={acc.id} className="flex items-center gap-2 pl-1">
                                        <input
                                          type="checkbox"
                                          id={`nw-acc-${acc.id}`}
                                          checked={isNetWorthChecked(acc.id)}
                                          onChange={() => toggleNetWorthAccount(acc.id)}
                                          className="h-3.5 w-3.5 rounded border-gray-300 cursor-pointer"
                                        />
                                        <Label htmlFor={`nw-acc-${acc.id}`} className="text-xs cursor-pointer">{acc.name} ({acc.type})</Label>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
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

                      <div className="border-t border-border/50 pt-3">
                        <Label className="text-xs font-semibold text-foreground mb-1 block">Default Expense Account</Label>
                        <p className="text-[11px] text-muted-foreground mb-2">Used as the default account filter for expense summary cards and spending reports.</p>
                        <Select 
                          value={appSettingsState.defaultExpenseAccountId || 'all'} 
                          onValueChange={v => {
                            saveSettings({ defaultExpenseAccountId: v === 'all' ? null : v });
                          }}
                        >
                          <SelectTrigger className="w-full text-xs h-9">
                            <SelectValue placeholder="All Accounts (None)" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">All Accounts (None)</SelectItem>
                            {accounts
                              .filter(a => ['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'].includes(a.type))
                              .map(acc => (
                                <SelectItem key={acc.id} value={acc.id}>{acc.name} ({acc.type})</SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                <div className="space-y-5">
                  <TaxRatesSettings
                    taxRates={configuredTaxRates}
                    onSave={(rates) => saveSettings({ taxRates: rates })}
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
              </>
            )}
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

        {/* MOBILE BOTTOM BAR NAVIGATION CUSTOMIZATION */}
        <TabsContent value="bottombar" className="mt-4 space-y-5">
          <div className="grid md:grid-cols-12 gap-5">
            {/* Configuration Checklist */}
            <div className="md:col-span-7 space-y-5">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-lg">Mobile Navigation Shortcuts</CardTitle>
                  <CardDescription>
                    Customize the buttons shown in the floating bottom navigation bar on mobile devices.
                    Select between <strong>3 and 5</strong> shortcuts.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex justify-between items-center bg-muted/40 p-2.5 rounded-lg border text-xs font-semibold">
                    <span className="text-muted-foreground">Shortcuts Selected:</span>
                    <span className={cn(
                      "px-2 py-0.5 rounded-full text-white",
                      selectedShortcuts.length >= 3 && selectedShortcuts.length <= 5 
                        ? "bg-emerald-500" 
                        : "bg-rose-500"
                    )}>
                      {selectedShortcuts.length} / 5
                    </span>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 pt-2">
                    {(() => {
                      const AVAILABLE_OPTIONS = [
                        { id: 'home', label: 'Home', desc: 'Main overview dashboard', icon: Home },
                        { id: 'ledger-search', label: 'Search Expenses', desc: 'Expense search & filter list', icon: Search },
                        { id: 'ledger-add', label: 'Add Expense Tx', desc: 'Record a new expense/transfer', icon: Plus },
                        { id: 'expense-reports', label: 'Spending Reports', desc: 'Everyday spending analysis charts', icon: PieChart },
                        { id: 'banking', label: 'Bank Accounts', desc: 'List of accounts and balances', icon: Landmark },
                        { id: 'categories', label: 'Categories', desc: 'Everyday transaction categories', icon: Tag },
                        { id: 'portfolios', label: 'Portfolios', desc: 'Investment portfolios list', icon: Briefcase },
                        { id: 'holdings', label: 'Holdings', desc: 'Detailed asset holdings table', icon: ClipboardList },
                        { id: 'inv-dashboard', label: 'Investment Dash', desc: 'Performance statistics overview', icon: TrendingUp },
                        { id: 'inv-reports', label: 'Investment Reports', desc: 'Investment analysis charts', icon: BarChart },
                        { id: 'settings', label: 'Settings', desc: 'Application settings & profile', icon: Cog },
                      ];

                      return AVAILABLE_OPTIONS.map((opt) => {
                        const Icon = opt.icon;
                        const isChecked = selectedShortcuts.includes(opt.id);
                        return (
                          <div 
                            key={opt.id} 
                            onClick={() => handleToggleShortcut(opt.id)}
                            className={cn(
                              "flex items-start gap-3 p-3 rounded-xl border cursor-pointer hover:bg-accent/40 active:bg-accent/70 transition-all select-none",
                              isChecked ? "bg-accent/30 border-primary/45 shadow-xs" : "bg-card border-border/70"
                            )}
                          >
                            <div className="mt-1 flex items-center justify-center shrink-0">
                              <input 
                                type="checkbox" 
                                checked={isChecked} 
                                onChange={() => {}} // Handled by div onClick
                                className="h-4 w-4 rounded-sm border-gray-300 text-primary focus:ring-primary cursor-pointer"
                              />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 font-semibold text-sm">
                                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                                <span>{opt.label}</span>
                              </div>
                              <p className="text-xs text-muted-foreground mt-0.5 truncate">{opt.desc}</p>
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Live Preview Screen */}
            <div className="md:col-span-5 flex flex-col items-center">
              <Card className="w-full max-w-[320px] overflow-hidden border shadow-xl relative bg-[#090D16]">
                <CardHeader className="py-3 border-b border-border/30 bg-[#0c1424] flex items-center justify-center">
                  <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">Live Mobile Preview</span>
                </CardHeader>
                <CardContent className="p-4 h-[380px] flex flex-col justify-between relative select-none">
                  {/* Mock Phone Status Bar */}
                  <div className="flex items-center justify-between text-[10px] text-gray-500 px-1">
                    <span>9:41 AM</span>
                    <div className="flex items-center gap-1.5">
                      <span>5G</span>
                      <span className="w-4 h-2 border rounded-xs bg-gray-500" />
                    </div>
                  </div>

                  {/* Mock Content Area */}
                  <div className="flex-1 flex flex-col justify-center items-center text-center p-4 space-y-3">
                    <div className="w-12 h-12 rounded-xl bg-blue-500/10 border border-blue-500/25 flex items-center justify-center text-blue-500">
                      <Home className="h-6 w-6" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-white">Everyday Overview</h3>
                      <p className="text-[11px] text-gray-400 mt-1 max-w-[200px] mx-auto">
                        This preview updates in real-time as you customize shortcuts and toolbar density.
                      </p>
                    </div>
                    <div className="w-full max-w-[180px] h-1.5 bg-gray-800 rounded-full overflow-hidden">
                      <div className="w-3/4 h-full bg-blue-500 rounded-full" />
                    </div>
                  </div>

                  {/* Mock Floating Bottom Bar */}
                  <div className={cn(
                    "w-full rounded-xl bg-[#0F172A]/90 border border-gray-800 flex items-center justify-around px-2 relative shadow-lg transition-all duration-200",
                    hideLabels ? "h-12 py-1" : "h-16"
                  )}>
                    {(() => {
                      const SHORTCUT_METADATA_PREVIEW: Record<string, { label: string; icon: any; color: string }> = {
                        'home': { label: 'Home', icon: Home, color: 'text-blue-500' },
                        'ledger-add': { label: 'Add Tx', icon: Plus, color: 'text-emerald-500' },
                        'ledger-search': { label: 'Search', icon: Search, color: 'text-purple-500' },
                        'expense-reports': { label: 'Reports', icon: PieChart, color: 'text-purple-500' },
                        'banking': { label: 'Accounts', icon: Landmark, color: 'text-purple-500' },
                        'categories': { label: 'Categories', icon: Tag, color: 'text-purple-500' },
                        'portfolios': { label: 'Portfolios', icon: Briefcase, color: 'text-emerald-500' },
                        'holdings': { label: 'Holdings', icon: ClipboardList, color: 'text-emerald-500' },
                        'inv-dashboard': { label: 'Investments', icon: TrendingUp, color: 'text-emerald-500' },
                        'inv-reports': { label: 'Inv Reports', icon: BarChart, color: 'text-emerald-500' },
                        'settings': { label: 'Settings', icon: Cog, color: 'text-amber-500' },
                      };

                      return selectedShortcuts.map((id, index) => {
                        const item = SHORTCUT_METADATA_PREVIEW[id];
                        if (!item) return null;

                        const Icon = item.icon;
                        const isAddTx = id === 'ledger-add';
                        const active = index === 0;

                        if (isAddTx) {
                          return (
                            <div key={id} className={cn("flex flex-col items-center justify-center relative", hideLabels ? "-top-2" : "-top-3.5")}>
                              <div className={cn(
                                "rounded-full flex items-center justify-center text-white border-2 animate-pulse transition-all",
                                hideLabels ? "w-9 h-9" : "w-10 h-10",
                                active 
                                  ? "bg-gradient-to-tr from-emerald-500 to-teal-600 border-emerald-400 shadow-lg shadow-emerald-500/20" 
                                  : "bg-gradient-to-tr from-blue-600 to-indigo-600 border-[#0F172A] shadow-md shadow-blue-500/10"
                              )}>
                                <Plus className={hideLabels ? "h-4 w-4" : "h-5 w-5"} />
                              </div>
                              {!hideLabels && (
                                <span className="text-[8px] font-bold text-gray-400 mt-0.5">{item.label}</span>
                              )}
                            </div>
                          );
                        }

                        return (
                          <div 
                            key={id} 
                            className={cn(
                              "flex flex-col items-center justify-center flex-1 transition-all",
                              hideLabels ? "py-1 gap-0" : "py-1 gap-0.5",
                              active ? cn(item.color, "font-bold scale-105") : "text-gray-400"
                            )}
                          >
                            <Icon className={hideLabels ? "h-5 w-5" : "h-4.5 w-4.5"} />
                            {!hideLabels && (
                              <span className="text-[8px] tracking-tight">{item.label}</span>
                            )}
                            {hideLabels && active && (
                              <span className="w-1 h-1 rounded-full bg-current mt-0.5" />
                            )}
                          </div>
                        );
                      });
                    })()}
                  </div>

                  {/* Mock Phone Home Indicator */}
                  <div className="w-24 h-1 bg-gray-700 rounded-full mx-auto mt-2" />
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* SIDEBAR MENU CONFIGURATION */}
        <TabsContent value="menu" className="mt-4 space-y-5">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between flex-wrap gap-4">
              <div>
                <CardTitle className="text-lg">Sidebar Navigation Menu Configuration</CardTitle>
                <CardDescription className="text-xs">Edit item labels, configure MDI icons, reorder sections/items, and add custom iframe links.</CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleRestoreDefaults}
                className="text-rose-500 hover:text-rose-600 hover:bg-rose-50/10 flex items-center gap-1.5"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Restore Defaults</span>
              </Button>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Add custom item modal */}
              <Dialog open={addMenuOpen} onOpenChange={setAddMenuOpen}>
                <DialogContent className="max-w-[420px]">
                  <DialogHeader>
                    <DialogTitle>Add Custom Menu Item</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-4 py-2 text-xs">
                    <div className="space-y-1.5">
                      <Label>Item Name / Label</Label>
                      <Input
                        placeholder="e.g. My Website"
                        value={newMenuItem.label}
                        onChange={(e) => setNewMenuItem({ ...newMenuItem, label: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>MDI Icon (e.g. mdi-web or web)</Label>
                      <Input
                        placeholder="e.g. web, account, bank"
                        value={newMenuItem.icon}
                        onChange={(e) => setNewMenuItem({ ...newMenuItem, icon: e.target.value })}
                      />
                      <p className="text-[10px] text-muted-foreground">Type any valid Material Design Icon name. You can prefix with mdi- or omit it.</p>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Target URL</Label>
                      <Input
                        placeholder="e.g. https://react.dev"
                        value={newMenuItem.url}
                        onChange={(e) => setNewMenuItem({ ...newMenuItem, url: e.target.value })}
                      />
                      <p className="text-[10px] text-muted-foreground">Note: Websites that restrict framing (X-Frame-Options) might fail to render inside the iframe. Use the "Open in New Tab" toggle below to open directly in a new tab.</p>
                    </div>
                    <div className="flex items-center justify-between border-t pt-3 mt-3">
                      <div className="flex flex-col gap-0.5">
                        <Label htmlFor="openInNewTabToggle" className="cursor-pointer font-semibold">Open in New Tab</Label>
                        <span className="text-[10px] text-muted-foreground">Load directly in a new browser window instead of iframe.</span>
                      </div>
                      <Switch
                        id="openInNewTabToggle"
                        checked={newMenuItem.openInNewTab}
                        onCheckedChange={(val) => setNewMenuItem({ ...newMenuItem, openInNewTab: val })}
                      />
                    </div>
                  </div>
                  <DialogFooter className="pt-3">
                    <Button variant="outline" size="sm" onClick={() => setAddMenuOpen(false)}>Cancel</Button>
                    <Button size="sm" onClick={handleAddMenuItem}>Add Menu Item</Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <div className="space-y-6">
                {localMenuLayout.map((section, sIdx) => (
                  <div key={section.id} className="border border-border rounded-xl p-4 bg-card/30 space-y-4">
                    <div className="flex items-center justify-between border-b pb-2 gap-4">
                      <div className="flex items-center gap-2 flex-1 max-w-[200px]">
                        <Input
                          value={section.title}
                          className="h-7 text-xs font-bold uppercase tracking-widest bg-transparent border-none focus:bg-background focus:ring-1 focus:ring-border p-1"
                          onChange={(e) => handleUpdateSectionTitle(sIdx, e.target.value)}
                          onBlur={() => handleSaveLayout()}
                        />
                        <span className="text-[10px] text-muted-foreground font-mono bg-muted/60 px-1.5 py-0.5 rounded shrink-0">ID: {section.id}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          disabled={sIdx === 0}
                          title="Move Section Up"
                          onClick={() => handleMoveSection(sIdx, 'up')}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          disabled={sIdx === localMenuLayout.length - 1}
                          title="Move Section Down"
                          onClick={() => handleMoveSection(sIdx, 'down')}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {section.items && section.items.map((item, iIdx) => (
                        <div key={item.id} className="flex items-center gap-3 p-3 rounded-lg border border-border/50 bg-background/50 text-xs">
                          {/* Icon Preview */}
                          <div className="w-8 h-8 rounded-md bg-muted/80 flex items-center justify-center text-muted-foreground shrink-0 border">
                            <MdiIcon name={item.icon} className="h-4 w-4 fill-current" />
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 flex-1 min-w-0">
                            <div className="space-y-1">
                              <Label className="text-[10px] text-muted-foreground">Item Name</Label>
                              <Input
                                value={item.label}
                                className="h-8 text-xs"
                                onChange={(e) => handleUpdateItem(sIdx, iIdx, { label: e.target.value })}
                                onBlur={() => handleSaveLayout()}
                              />
                            </div>

                            <div className="space-y-1">
                              <Label className="text-[10px] text-muted-foreground">MDI Icon</Label>
                              <Input
                                value={item.icon}
                                placeholder="e.g. home, cog"
                                className="h-8 text-xs font-mono"
                                onChange={(e) => handleUpdateItem(sIdx, iIdx, { icon: e.target.value })}
                                onBlur={() => handleSaveLayout()}
                              />
                            </div>

                            <div className="space-y-1 md:col-span-2">
                              <Label className="text-[10px] text-muted-foreground">Path / Configured URL</Label>
                              <Input
                                value={item.isCustom ? item.url : item.path}
                                disabled={!item.isCustom}
                                className="h-8 text-xs font-mono"
                                onChange={(e) => handleUpdateItem(sIdx, iIdx, item.isCustom ? { url: e.target.value } : {})}
                                onBlur={() => handleSaveLayout()}
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 border-l pl-2">
                            {item.isCustom && (
                              <div className="flex items-center gap-1.5 mr-2">
                                <Switch
                                  checked={!!item.openInNewTab}
                                  onCheckedChange={(val) => {
                                    handleUpdateItem(sIdx, iIdx, {
                                      openInNewTab: val,
                                      path: val ? (item.url || '') : `/iframe/${item.id}`
                                    });
                                    // Save instantly for switches
                                    const newLayout = JSON.parse(JSON.stringify(localMenuLayout));
                                    newLayout[sIdx].items[iIdx].openInNewTab = val;
                                    newLayout[sIdx].items[iIdx].path = val ? (item.url || '') : `/iframe/${item.id}`;
                                    handleSaveMenuLayout(newLayout);
                                  }}
                                  id={`tab-${item.id}`}
                                />
                                <Label htmlFor={`tab-${item.id}`} className="text-[10px] whitespace-nowrap cursor-pointer">New Tab</Label>
                              </div>
                            )}

                            <div className="flex flex-col gap-0.5">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6"
                                disabled={iIdx === 0}
                                title="Move Item Up"
                                onClick={() => handleMoveItem(sIdx, iIdx, 'up')}
                              >
                                <ChevronUp className="h-3 w-3" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6"
                                disabled={iIdx === section.items.length - 1}
                                title="Move Item Down"
                                onClick={() => handleMoveItem(sIdx, iIdx, 'down')}
                              >
                                <ChevronDown className="h-3 w-3" />
                              </Button>
                            </div>

                            {item.isCustom && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-rose-500 hover:text-rose-600 hover:bg-rose-50/10"
                                title="Delete Custom Item"
                                onClick={() => handleDeleteItem(sIdx, iIdx)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="border-t border-dashed border-border/80 pt-3 flex items-center justify-between">
                      <span className="text-[11px] font-medium text-muted-foreground">Add custom links or pages to this section:</span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setNewMenuItem({ ...newMenuItem, sectionId: section.id });
                          setAddMenuOpen(true);
                        }}
                        className="h-8 text-xs flex items-center gap-1.5"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Custom Link</span>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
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

        {/* MANAGE SECURITIES */}
        <TabsContent value="securities" className="mt-4 space-y-5">
          <ManageSecuritiesTab />
        </TabsContent>

        {/* DATA MANAGEMENT */}
        <TabsContent value="data" className="mt-4 space-y-5">
          <div className="grid md:grid-cols-2 gap-5">
            <div className="space-y-5">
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

              {user?.role === 'admin' && (
                <Card className="h-fit">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base flex items-center gap-2">
                      <RefreshCw className="h-4 w-4 text-primary" /> Audit Trail Log
                    </CardTitle>
                    <CardDescription className="text-xs">Track edits, creations, and deletions made to transaction data.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Button variant="outline" size="sm" onClick={() => setShowAuditModal(true)} className="w-full">
                      Open Audit Trail Viewer
                    </Button>
                  </CardContent>
                </Card>
              )}
            </div>

            <div className="space-y-5">
              <div className="border border-destructive/20 rounded-lg p-5 bg-destructive/5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-semibold text-destructive flex items-center gap-1.5">
                      <AlertTriangle className="h-4.5 w-4.5 text-destructive" /> Transaction history clearing
                    </h4>
                    <p className="text-xs text-muted-foreground">Wipe records of transactions from a specific account or portfolio.</p>
                  </div>
                </div>

                <div className="space-y-4 pt-3 border-t border-destructive/15">
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground font-semibold">Select Scope to Clear:</p>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <Select value={clearScope.type || 'none'} onValueChange={(v: any) => setClearScope({type: v === 'none' ? '' : v, id: ''})}>
                        <SelectTrigger className="w-[180px]">
                          <SelectValue placeholder="Select Option" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Select Option</SelectItem>
                          <SelectItem value="account">Specific Account</SelectItem>
                          <SelectItem value="portfolio">Specific Portfolio</SelectItem>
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

                      <Button variant="destructive" onClick={() => setClearDialog(true)} disabled={!clearScope.type || !clearScope.id}>
                        <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Clear...
                      </Button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Advanced settings with details element to collapse/segregate Wipe Entire Database */}
              <details className="group border border-destructive/20 rounded-lg bg-destructive/5 overflow-hidden">
                <summary className="flex items-center justify-between p-4 cursor-pointer select-none">
                  <div className="flex items-center gap-1.5">
                    <AlertTriangle className="h-4.5 w-4.5 text-destructive" />
                    <span className="text-sm font-semibold text-destructive font-medium">Advanced settings (Danger Zone)</span>
                  </div>
                  <ChevronDown className="h-4 w-4 text-destructive transition-transform group-open:rotate-180" />
                </summary>
                <div className="p-4 pt-0 border-t border-destructive/15 space-y-4">
                  <div className="flex items-center justify-between py-2">
                    <div>
                      <p className="text-sm font-semibold text-destructive">Wipe Entire Database</p>
                      <p className="text-xs text-muted-foreground">Clear all portfolios, accounts, securities, transactions, holdings, and records.</p>
                    </div>
                    <Button variant="destructive" size="sm" onClick={() => { setClearScope({type: 'all'}); setClearDialog(true); }}>
                      Wipe Database...
                    </Button>
                  </div>
                </div>
              </details>
            </div>
          </div>
        </TabsContent>

        {/* USER MANAGEMENT */}
        <TabsContent value="user" className="mt-4 space-y-5">
          <UserAdminSettings />
        </TabsContent>

        {/* PROFILE/PASSWORD SETTINGS */}
        <TabsContent value="profile" className="mt-4 space-y-5">
          <div className="max-w-md mx-auto">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Change Password</CardTitle>
                <CardDescription className="text-xs">Update your password below</CardDescription>
              </CardHeader>
              <CardContent>
                <ChangePasswordForm />
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={clearDialog} onOpenChange={setClearDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" /> Confirm Clear Action
            </DialogTitle>
          </DialogHeader>

          {clearScope.type === 'all' ? (
            wipeStep === 1 ? (
              <div className="py-2 space-y-4">
                <p className="text-sm text-destructive font-semibold">
                  ⚠️ WARNING: You are about to permanently WIPE the entire database.
                </p>
                <p className="text-xs text-muted-foreground">
                  This will delete all portfolios, accounts, securities, transactions, holdings, and contribution records. This action cannot be undone. Export a backup first if you want to save your data.
                </p>
                <DialogFooter className="pt-2">
                  <Button variant="outline" onClick={() => setClearDialog(false)}>Cancel</Button>
                  <Button variant="destructive" onClick={() => setWipeStep(2)}>
                    Proceed to Confirmation
                  </Button>
                </DialogFooter>
              </div>
            ) : (
              <div className="py-2 space-y-4">
                <p className="text-sm text-destructive font-semibold">
                  ⚠️ FINAL CONFIRMATION:
                </p>
                <p className="text-xs text-muted-foreground">
                  Please type <b>WIPE ENTIRE DATABASE</b> exactly as shown in the box below to execute.
                </p>
                <Input 
                  value={confirmText} 
                  onChange={e => setConfirmText(e.target.value)} 
                  placeholder="WIPE ENTIRE DATABASE" 
                  className="border-destructive/30"
                  autoFocus
                />
                <DialogFooter className="pt-2">
                  <Button variant="outline" onClick={() => setClearDialog(false)}>Cancel</Button>
                  <Button variant="destructive" onClick={clearData} disabled={clearing || isDeleteDisabled}>
                    {clearing ? 'Wiping...' : 'WIPE DATABASE NOW'}
                  </Button>
                </DialogFooter>
              </div>
            )
          ) : (
            <div className="py-2 space-y-4">
              <p className="text-sm text-destructive font-semibold">
                Confirm clearing transaction history for {clearScope.type} <b>{targetName}</b>.
              </p>
              <p className="text-xs text-muted-foreground">
                The {clearScope.type} will remain in your database, but its entire transaction history will be permanently wiped.
              </p>
              <p className="text-xs text-muted-foreground">
                Please type the exact name <b>{targetName}</b> in the box below to confirm:
              </p>
              <Input 
                value={confirmText} 
                onChange={e => setConfirmText(e.target.value)} 
                placeholder={targetName} 
                className="border-destructive/30"
                autoFocus
              />
              <DialogFooter className="pt-2">
                <Button variant="outline" onClick={() => setClearDialog(false)}>Cancel</Button>
                <Button variant="destructive" onClick={clearData} disabled={clearing || isDeleteDisabled}>
                  {clearing ? 'Clearing...' : 'Yes, Clear Transaction History'}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AuditTrailModal open={showAuditModal} onOpenChange={setShowAuditModal} />
    </div>
  );
}

// -------------------------------------------------------------
// SECURITIES DIRECTORY & MERGING SECTION
// -------------------------------------------------------------
const MANAGE_SECURITY_TYPES = ['ETF', 'Stock', 'Mutual Fund', 'Bond', 'GIC', 'Cash', 'Other'];
const MANAGE_CURRENCIES = ['CAD', 'USD', 'EUR', 'GBP', 'AUD'];

function ManageSecuritiesTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const securities = useSecurities().data || [];
  const assetCategories = useAssetCategories().data || [];
  
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 15;
  
  const [selectedSec, setSelectedSec] = useState<any>(null);
  const [refreshingSecId, setRefreshingSecId] = useState<string | null>(null);
  const [mergeDialogOpen, setMergeDialogOpen] = useState(false);
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [mergeDestId, setMergeDestId] = useState('');
  const [mergeNameOption, setMergeNameOption] = useState<'destination' | 'source' | 'new'>('destination');
  const [mergeNewName, setMergeNewName] = useState('');
  const [mergeNewSymbol, setMergeNewSymbol] = useState('');
  const [mergeConfirmText, setMergeConfirmText] = useState('');

  const filteredSec = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return securities;
    return securities.filter(s => 
      s.symbol.toLowerCase().includes(q) || 
      s.name.toLowerCase().includes(q) || 
      (s.type || '').toLowerCase().includes(q)
    );
  }, [securities, search]);

  const totalPages = Math.ceil(filteredSec.length / PAGE_SIZE);
  const pagedSec = useMemo(() => {
    return filteredSec.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  }, [filteredSec, page]);

  useEffect(() => {
    setPage(0);
  }, [search]);

  const sourceSec = useMemo(() => securities.find(s => s.id === mergeSourceId), [securities, mergeSourceId]);
  const destSec = useMemo(() => securities.find(s => s.id === mergeDestId), [securities, mergeDestId]);

  async function handleRefreshFromYahoo(sec: any) {
    setRefreshingSecId(sec.id);
    try {
      await apiFetch(`/finance/securities/${sec.id}/refresh-yahoo-data`, {
        method: 'POST'
      });
      await queryClient.invalidateQueries({ queryKey: ['securities'] });
      await queryClient.invalidateQueries({ queryKey: ['holdings'] });
      await queryClient.invalidateQueries({ queryKey: ['prices'] });
      toast({
        title: "Yahoo info updated",
        description: `Refetched details for ${sec.symbol}`
      });
    } catch (err: any) {
      toast({
        title: `Failed to re-fetch Yahoo info for ${sec.symbol}`,
        description: err.message || "Failed to retrieve Yahoo Finance data.",
        variant: 'destructive'
      });
    } finally {
      setRefreshingSecId(null);
    }
  }

  async function handleMerge() {
    if (!mergeSourceId || !mergeDestId) return;
    try {
      await apiFetch(`/finance/securities/merge`, {
        method: 'POST',
        body: JSON.stringify({
          sourceId: mergeSourceId,
          destinationId: mergeDestId,
          nameOption: mergeNameOption,
          newName: mergeNewName,
          newSymbol: mergeNewSymbol
        })
      });
      toast({ title: 'Securities merged successfully' });
      setMergeDialogOpen(false);
      setMergeSourceId('');
      setMergeDestId('');
      setMergeConfirmText('');
      queryClient.invalidateQueries({ queryKey: ['securities'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['holdings'] });
    } catch (err: any) {
      toast({ title: 'Failed to merge securities', description: err.message, variant: 'destructive' });
    }
  }

  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle className="text-base">Securities Directory</CardTitle>
          <CardDescription className="text-xs">Manage names, symbols, types, and merge duplicate security entries.</CardDescription>
        </div>
        <Button size="sm" onClick={() => setMergeDialogOpen(true)} className="h-8 text-xs">
          Merge Securities...
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-2">
          <Input 
            placeholder="Search securities by symbol, name..." 
            value={search} 
            onChange={e => setSearch(e.target.value)} 
            className="h-9 text-xs w-72"
          />
        </div>
        
        <div className="rounded-md border overflow-x-auto">
          <table className="w-full text-xs min-w-[650px]">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2.5 font-semibold w-[18%]">Ticker</th>
                <th className="text-left px-3 py-2.5 font-semibold w-[32%]">Security Name</th>
                <th className="text-left px-3 py-2.5 font-semibold w-[18%]">Type</th>
                <th className="text-left px-3 py-2.5 font-semibold w-[14%]">Currency</th>
                <th className="text-right px-3 py-2.5 font-semibold w-[18%]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {pagedSec.map(sec => (
                <tr key={sec.id} className="hover:bg-muted/30">
                  <td className="px-3 py-2 font-mono font-bold">{sec.symbol}</td>
                  <td className="px-3 py-2 font-medium">{sec.name}</td>
                  <td className="px-3 py-2">
                    <Select
                      value={sec.type || 'Other'}
                      onValueChange={async (newType) => {
                        try {
                          await apiFetch(`/db/securities/${sec.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ type: newType })
                          });
                          queryClient.invalidateQueries({ queryKey: ['securities'] });
                          toast({ title: `Updated ${sec.symbol} type to ${newType}` });
                        } catch (err: any) {
                          toast({ title: 'Failed to update type', description: err.message, variant: 'destructive' });
                        }
                      }}
                    >
                      <SelectTrigger className="h-7 text-xs w-[120px] bg-transparent border-muted hover:border-input">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MANAGE_SECURITY_TYPES.includes(sec.type) ? null : (
                          sec.type ? <SelectItem value={sec.type} className="text-xs">{sec.type}</SelectItem> : null
                        )}
                        {MANAGE_SECURITY_TYPES.map(t => (
                          <SelectItem key={t} value={t} className="text-xs">{t}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-3 py-2 font-mono">
                    <Select
                      value={sec.currency || 'CAD'}
                      onValueChange={async (newCcy) => {
                        try {
                          await apiFetch(`/db/securities/${sec.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ currency: newCcy })
                          });
                          queryClient.invalidateQueries({ queryKey: ['securities'] });
                          queryClient.invalidateQueries({ queryKey: ['holdings'] });
                          queryClient.invalidateQueries({ queryKey: ['prices'] });
                          toast({ title: `Updated ${sec.symbol} currency to ${newCcy}` });
                        } catch (err: any) {
                          toast({ title: 'Failed to update currency', description: err.message, variant: 'destructive' });
                        }
                      }}
                    >
                      <SelectTrigger className="h-7 text-xs font-mono w-[90px] bg-transparent border-muted hover:border-input">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MANAGE_CURRENCIES.includes(sec.currency) ? null : (
                          sec.currency ? <SelectItem value={sec.currency} className="text-xs font-mono">{sec.currency}</SelectItem> : null
                        )}
                        {MANAGE_CURRENCIES.map(c => (
                          <SelectItem key={c} value={c} className="text-xs font-mono">{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex justify-end items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[10px] px-2 text-muted-foreground hover:text-foreground gap-1"
                        title="Re-fetch security info from Yahoo Finance"
                        disabled={refreshingSecId === sec.id}
                        onClick={() => handleRefreshFromYahoo(sec)}
                      >
                        <RefreshCw className={cn("h-3 w-3", refreshingSecId === sec.id && "animate-spin")} />
                        <span>Yahoo</span>
                      </Button>
                      <Button size="sm" variant="secondary" className="h-7 text-[10px] px-2" onClick={() => setSelectedSec(sec)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="outline" className="h-7 text-[10px] px-2 text-amber-600 hover:text-amber-700" onClick={() => { setMergeSourceId(sec.id); setMergeDialogOpen(true); }}>
                        Merge...
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {pagedSec.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-center py-6 text-muted-foreground text-xs">No securities found matching search criteria.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-border pt-3">
            <span className="text-xs text-muted-foreground">Showing {page * PAGE_SIZE + 1}–{Math.min(filteredSec.length, (page + 1) * PAGE_SIZE)} of {filteredSec.length}</span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}>Previous</Button>
              <span className="text-xs">Page {page + 1} of {totalPages}</span>
              <Button size="sm" variant="outline" onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page === totalPages - 1}>Next</Button>
            </div>
          </div>
        )}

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
            queryClient.invalidateQueries({ queryKey: ['holdings'] });
            queryClient.invalidateQueries({ queryKey: ['prices'] });
            setSelectedSec(null);
            toast({ title: `Saved security details for ${updatedSec.symbol}` });
          }}
        />

        <Dialog open={mergeDialogOpen} onOpenChange={setMergeDialogOpen}>
          <DialogContent className="max-w-[480px]">
            <DialogHeader>
              <DialogTitle>Merge Securities</DialogTitle>
              <CardDescription>Merge transactions and price caches of a duplicate security entry into another.</CardDescription>
            </DialogHeader>
            <div className="py-2 space-y-4">
              <div className="space-y-1">
                <Label className="text-xs">Source Security (will be DELETED)</Label>
                <SearchableSelect 
                  options={securities.map(s => ({ value: s.id, label: `${s.symbol} — ${s.name}` }))}
                  value={mergeSourceId}
                  onValueChange={setMergeSourceId}
                  placeholder="Select source..."
                  searchPlaceholder="Search ticker/name..."
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Destination Security (will REMAIN)</Label>
                <SearchableSelect 
                  options={securities.filter(s => s.id !== mergeSourceId).map(s => ({ value: s.id, label: `${s.symbol} — ${s.name}` }))}
                  value={mergeDestId}
                  onValueChange={setMergeDestId}
                  placeholder="Select destination..."
                  searchPlaceholder="Search ticker/name..."
                />
              </div>

              {sourceSec && destSec && (
                <div className="space-y-2 border-t pt-3">
                  <Label className="text-xs font-semibold">Merge Naming Option</Label>
                  <div className="space-y-2 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input 
                        type="radio" 
                        name="nameOption" 
                        checked={mergeNameOption === 'destination'} 
                        onChange={() => setMergeNameOption('destination')}
                        className="h-4 w-4"
                      />
                      <span>Keep Destination details: <b>{destSec.name} ({destSec.symbol})</b></span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input 
                        type="radio" 
                        name="nameOption" 
                        checked={mergeNameOption === 'source'} 
                        onChange={() => setMergeNameOption('source')}
                        className="h-4 w-4"
                      />
                      <span>Keep Source details: <b>{sourceSec.name} ({sourceSec.symbol})</b></span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input 
                        type="radio" 
                        name="nameOption" 
                        checked={mergeNameOption === 'new'} 
                        onChange={() => setMergeNameOption('new')}
                        className="h-4 w-4"
                      />
                      <span>Use brand new name and symbol</span>
                    </label>
                  </div>

                  {mergeNameOption === 'new' && (
                    <div className="grid grid-cols-2 gap-3 pl-6 pt-1">
                      <div className="space-y-1">
                        <Label className="text-[10px]">New Ticker</Label>
                        <Input value={mergeNewSymbol} onChange={e => setMergeNewSymbol(e.target.value.toUpperCase())} placeholder="e.g. VBAL.TO" className="h-8 text-xs" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px]">New Name</Label>
                        <Input value={mergeNewName} onChange={e => setMergeNewName(e.target.value)} placeholder="e.g. Vanguard Balanced ETF" className="h-8 text-xs" />
                      </div>
                    </div>
                  )}
                  
                  <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 p-3 rounded text-[11px] text-amber-800 dark:text-amber-300">
                    <p className="font-semibold mb-1">⚠️ Warning on merge:</p>
                    All historical transactions referencing <b>{sourceSec.symbol}</b> will be updated to point to <b>{destSec.symbol}</b>. The security <b>{sourceSec.symbol}</b> will be deleted from the database.
                  </div>

                  <div className="space-y-1 pt-2">
                    <Label className="text-[10px] text-destructive font-semibold">Type "MERGE" in all caps to confirm:</Label>
                    <Input value={mergeConfirmText} onChange={e => setMergeConfirmText(e.target.value)} placeholder="MERGE" className="h-8 text-xs border-destructive/30" />
                  </div>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => { setMergeDialogOpen(false); setMergeConfirmText(''); }}>Cancel</Button>
              <Button 
                variant="destructive" 
                onClick={handleMerge} 
                disabled={!mergeSourceId || !mergeDestId || mergeConfirmText !== 'MERGE' || (mergeNameOption === 'new' && (!mergeNewName.trim() || !mergeNewSymbol.trim()))}
              >
                Merge Securities
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
