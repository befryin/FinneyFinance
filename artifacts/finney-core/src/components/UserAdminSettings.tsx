import { useState, useEffect } from "react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { usePortfolios, useAccounts } from "@/hooks/useFinanceData";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Trash2, UserPlus, KeyRound, ShieldAlert, Edit } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Checkbox } from "@/components/ui/checkbox";

export function UserAdminSettings() {
  const { user } = useAuth();
  const { toast } = useToast();
  const portfolios = usePortfolios().data || [];
  const accounts = useAccounts().data || [];

  const [users, setUsers] = useState<any[]>([]);
  const [accountPerms, setAccountPerms] = useState<any[]>([]);
  const [portfolioPerms, setPortfolioPerms] = useState<any[]>([]);

  const [loading, setLoading] = useState(false);
  const [userDialogOpen, setUserDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<any>(null); // null for new, obj for edit
  const [userForm, setUserForm] = useState({ username: '', password: '', role: 'standard' });

  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ id: '', password: '' });

  const [rightsDialogOpen, setRightsDialogOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string>("");

  const [selectedPortfolios, setSelectedPortfolios] = useState<Set<string>>(new Set());
  const [selectedAccounts, setSelectedAccounts] = useState<Set<string>>(new Set());

  useEffect(() => {
    setSelectedPortfolios(new Set());
    setSelectedAccounts(new Set());
  }, [selectedUserId, rightsDialogOpen]);

  const toggleSelectPortfolio = (pId: string) => {
    setSelectedPortfolios(prev => {
      const next = new Set(prev);
      if (next.has(pId)) next.delete(pId);
      else next.add(pId);
      return next;
    });
  };

  const toggleSelectAccount = (aId: string) => {
    setSelectedAccounts(prev => {
      const next = new Set(prev);
      if (next.has(aId)) next.delete(aId);
      else next.add(aId);
      return next;
    });
  };

  const investmentAccounts = accounts.filter(a => ['RRSP', 'TFSA', 'RESP', 'Non-Registered', 'LIRA', 'FHSA'].includes(a.type as string));
  const bankingAccounts = accounts.filter(a => ['Checking', 'Savings', 'Credit Card', 'Cash', 'Line of Credit', 'Expenses'].includes(a.type as string));

  const loadData = async () => {
    if (user?.role !== 'admin') return;
    try {
      const u = await apiFetch("/admin/users");
      const ap = await apiFetch("/admin/permissions");
      const pp = await apiFetch("/admin/permissions/portfolios");
      setUsers(u);
      setAccountPerms(ap);
      setPortfolioPerms(pp);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    loadData();
  }, [user]);

  if (user?.role !== 'admin') {
    return null; // hide for standard users
  }

  const handleSaveUser = async () => {
    setLoading(true);
    try {
      if (editingUser) {
        await apiFetch(`/admin/users/${editingUser.id}`, {
          method: 'PUT',
          body: JSON.stringify({ username: userForm.username, role: userForm.role })
        });
        toast({ title: 'User updated' });
      } else {
        await apiFetch(`/admin/users`, {
          method: 'POST',
          body: JSON.stringify(userForm)
        });
        toast({ title: 'User created' });
      }
      setUserDialogOpen(false);
      loadData();
    } catch (e: any) {
      toast({ title: 'Error', description: e.message || 'Action failed', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteUser = async (id: string) => {
    if (!confirm("Are you sure you want to delete this user?")) return;
    setLoading(true);
    try {
      await apiFetch(`/admin/users/${id}`, { method: 'DELETE' });
      toast({ title: 'User deleted' });
      loadData();
    } catch (e: any) {
      toast({ title: 'Error', description: e.message || 'Action failed', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    setLoading(true);
    try {
      await apiFetch(`/admin/users/${passwordForm.id}/password`, {
        method: 'PUT',
        body: JSON.stringify({ password: passwordForm.password })
      });
      toast({ title: 'Password reset' });
      setPasswordDialogOpen(false);
    } catch (e: any) {
      toast({ title: 'Error', description: e.message || 'Action failed', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleTogglePortfolioPerm = async (portfolioId: string, level: string | null) => {
    try {
      if (!level) {
        await apiFetch(`/admin/permissions/portfolios`, {
          method: 'DELETE',
          body: JSON.stringify({ userId: selectedUserId, portfolioId })
        });
      } else {
        await apiFetch(`/admin/permissions/portfolios`, {
          method: 'POST',
          body: JSON.stringify({ userId: selectedUserId, portfolioId, permissionLevel: level })
        });
      }
      const pp = await apiFetch("/admin/permissions/portfolios");
      setPortfolioPerms(pp);
    } catch (e: any) {
      toast({ title: 'Error setting permission', variant: 'destructive' });
    }
  };

  const handleToggleAccountPerm = async (accountId: string, level: string | null) => {
    try {
      if (!level) {
        await apiFetch(`/admin/permissions`, {
          method: 'DELETE',
          body: JSON.stringify({ userId: selectedUserId, accountId })
        });
      } else {
        await apiFetch(`/admin/permissions`, {
          method: 'POST',
          body: JSON.stringify({ userId: selectedUserId, accountId, permissionLevel: level })
        });
      }
      const ap = await apiFetch("/admin/permissions");
      setAccountPerms(ap);
    } catch (e: any) {
      toast({ title: 'Error setting permission', variant: 'destructive' });
    }
  };

  const handleBulkApplyPerms = async (level: string) => {
    try {
      if (selectedPortfolios.size > 0) {
        for (const pId of Array.from(selectedPortfolios)) {
          if (level === 'remove') {
            await apiFetch(`/admin/permissions/portfolios`, {
              method: 'DELETE',
              body: JSON.stringify({ userId: selectedUserId, portfolioId: pId })
            });
          } else {
            await apiFetch(`/admin/permissions/portfolios`, {
              method: 'POST',
              body: JSON.stringify({ userId: selectedUserId, portfolioId: pId, permissionLevel: level })
            });
          }
        }
      }
      if (selectedAccounts.size > 0) {
        for (const aId of Array.from(selectedAccounts)) {
          if (level === 'remove') {
            await apiFetch(`/admin/permissions`, {
              method: 'DELETE',
              body: JSON.stringify({ userId: selectedUserId, accountId: aId })
            });
          } else {
            await apiFetch(`/admin/permissions`, {
              method: 'POST',
              body: JSON.stringify({ userId: selectedUserId, accountId: aId, permissionLevel: level })
            });
          }
        }
      }
      
      // Refresh permissions
      const ap = await apiFetch("/admin/permissions");
      const pp = await apiFetch("/admin/permissions/portfolios");
      setAccountPerms(ap);
      setPortfolioPerms(pp);
      
      // Clear selections
      setSelectedPortfolios(new Set());
      setSelectedAccounts(new Set());
      toast({ title: 'Permissions updated successfully' });
    } catch (e: any) {
      toast({ title: 'Error updating permissions', description: e.message, variant: 'destructive' });
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-center justify-between">
        <CardTitle className="text-base flex items-center">
          <ShieldAlert className="mr-2 h-5 w-5" /> User Administration
        </CardTitle>
        <Button size="sm" onClick={() => {
          setEditingUser(null);
          setUserForm({ username: '', password: '', role: 'standard' });
          setUserDialogOpen(true);
        }}>
          <UserPlus className="mr-2 h-4 w-4" /> Add User
        </Button>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {users.map(u => (
            <div key={u.id} className="flex flex-col sm:flex-row items-center justify-between p-3 bg-muted/20 border rounded-md">
              <div className="mb-2 sm:mb-0 text-left w-full sm:w-auto">
                <div className="font-semibold text-sm">{u.username}</div>
                <div className="text-xs text-muted-foreground uppercase">{u.role}</div>
              </div>
              <div className="flex gap-2 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
                <Button variant="outline" size="sm" onClick={() => {
                  setEditingUser(u);
                  setUserForm({ username: u.username, password: '', role: u.role });
                  setUserDialogOpen(true);
                }}>
                  <Edit className="h-4 w-4 mr-1" /> Edit
                </Button>
                <Button variant="outline" size="sm" onClick={() => {
                  setPasswordForm({ id: u.id, password: '' });
                  setPasswordDialogOpen(true);
                }}>
                  <KeyRound className="h-4 w-4 mr-1" /> Password
                </Button>
                <Button variant="outline" size="sm" onClick={() => {
                  setSelectedUserId(u.id);
                  setRightsDialogOpen(true);
                }}>
                  <ShieldAlert className="h-4 w-4 mr-1" /> Rights
                </Button>
                <Button variant="ghost" size="icon" className="text-destructive" disabled={u.id === user.id} onClick={() => handleDeleteUser(u.id)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </CardContent>

      {/* User Form Dialog */}
      <Dialog open={userDialogOpen} onOpenChange={setUserDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editingUser ? 'Edit User' : 'Create User'}</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label>Username</Label>
              <Input value={userForm.username} onChange={e => setUserForm({...userForm, username: e.target.value})} />
            </div>
            {!editingUser && (
              <div>
                <Label>Password</Label>
                <Input type="password" value={userForm.password} onChange={e => setUserForm({...userForm, password: e.target.value})} />
              </div>
            )}
            <div>
              <Label>Role</Label>
              <Select value={userForm.role} onValueChange={v => setUserForm({...userForm, role: v})}>
                <SelectTrigger><SelectValue/></SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">Administrator</SelectItem>
                  <SelectItem value="standard">Standard User</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUserDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveUser} disabled={loading}>{loading ? 'Saving...' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Password Reset Dialog */}
      <Dialog open={passwordDialogOpen} onOpenChange={setPasswordDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reset Password</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label>New Password</Label>
              <Input type="password" value={passwordForm.password} onChange={e => setPasswordForm({...passwordForm, password: e.target.value})} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPasswordDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleResetPassword} disabled={loading || !passwordForm.password}>Reset</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rights Management Dialog */}
      <Dialog open={rightsDialogOpen} onOpenChange={setRightsDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Manage Access Rights</DialogTitle></DialogHeader>
          <div className="py-2 space-y-6">
            <p className="text-sm text-muted-foreground">Standard users only see data they have 'View' or 'Edit' access to. Admins automatically have access to everything.</p>
            
            <div className="space-y-4">
              <h3 className="font-semibold border-b pb-1 text-sm text-foreground flex items-center justify-between">
                <span>Portfolios</span>
                {portfolios.length > 0 && (
                  <Button
                    variant="link"
                    className="h-auto p-0 text-xs text-blue-500 font-normal"
                    onClick={() => {
                      const allIds = portfolios.map(p => p.id);
                      setSelectedPortfolios(prev => {
                        const allSelected = allIds.every(id => prev.has(id));
                        if (allSelected) {
                          const next = new Set(prev);
                          allIds.forEach(id => next.delete(id));
                          return next;
                        } else {
                          return new Set([...Array.from(prev), ...allIds]);
                        }
                      });
                    }}
                  >
                    Select All
                  </Button>
                )}
              </h3>
              {portfolios.map(p => {
                const currentPerm = portfolioPerms.find(x => x.userId === selectedUserId && x.portfolioId === p.id);
                return (
                  <div key={p.id} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Checkbox 
                        checked={selectedPortfolios.has(p.id)} 
                        onCheckedChange={() => toggleSelectPortfolio(p.id)}
                      />
                      <span className="text-sm font-medium">{p.name}</span>
                    </div>
                    <Select value={currentPerm?.permissionLevel || "none"} onValueChange={(v) => handleTogglePortfolioPerm(p.id, v === 'none' ? null : v)}>
                      <SelectTrigger className="w-[120px] h-8 text-xs"><SelectValue/></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No Access</SelectItem>
                        <SelectItem value="view">View Only</SelectItem>
                        <SelectItem value="edit">Can Edit</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )
              })}
              {portfolios.length === 0 && <p className="text-xs text-muted-foreground">No portfolios found.</p>}
            </div>

            <div className="space-y-4">
              <h3 className="font-semibold border-b pb-1 text-sm text-foreground flex items-center justify-between">
                <span>Investment Accounts</span>
                {investmentAccounts.length > 0 && (
                  <Button
                    variant="link"
                    className="h-auto p-0 text-xs text-blue-500 font-normal"
                    onClick={() => {
                      const allIds = investmentAccounts.map(a => a.id);
                      setSelectedAccounts(prev => {
                        const allSelected = allIds.every(id => prev.has(id));
                        if (allSelected) {
                          const next = new Set(prev);
                          allIds.forEach(id => next.delete(id));
                          return next;
                        } else {
                          return new Set([...Array.from(prev), ...allIds]);
                        }
                      });
                    }}
                  >
                    Select All
                  </Button>
                )}
              </h3>
              {investmentAccounts.map(a => {
                const currentPerm = accountPerms.find(x => x.userId === selectedUserId && x.accountId === a.id);
                return (
                  <div key={a.id} className="flex items-center justify-between pl-2">
                    <div className="flex items-center gap-2">
                      <Checkbox 
                        checked={selectedAccounts.has(a.id)} 
                        onCheckedChange={() => toggleSelectAccount(a.id)}
                      />
                      <span className="text-sm">{a.name} <span className="text-xs text-muted-foreground">({a.type})</span></span>
                    </div>
                    <Select value={currentPerm?.permissionLevel || "none"} onValueChange={(v) => handleToggleAccountPerm(a.id, v === 'none' ? null : v)}>
                      <SelectTrigger className="w-[120px] h-8 text-xs"><SelectValue/></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No Access</SelectItem>
                        <SelectItem value="view">View Only</SelectItem>
                        <SelectItem value="edit">Can Edit</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )
              })}
              {investmentAccounts.length === 0 && <p className="text-xs text-muted-foreground pl-2">No investment accounts found.</p>}
            </div>

            <div className="space-y-4">
              <h3 className="font-semibold border-b pb-1 text-sm text-foreground flex items-center justify-between">
                <span>Banking Accounts</span>
                {bankingAccounts.length > 0 && (
                  <Button
                    variant="link"
                    className="h-auto p-0 text-xs text-blue-500 font-normal"
                    onClick={() => {
                      const allIds = bankingAccounts.map(a => a.id);
                      setSelectedAccounts(prev => {
                        const allSelected = allIds.every(id => prev.has(id));
                        if (allSelected) {
                          const next = new Set(prev);
                          allIds.forEach(id => next.delete(id));
                          return next;
                        } else {
                          return new Set([...Array.from(prev), ...allIds]);
                        }
                      });
                    }}
                  >
                    Select All
                  </Button>
                )}
              </h3>
              {bankingAccounts.map(a => {
                const currentPerm = accountPerms.find(x => x.userId === selectedUserId && x.accountId === a.id);
                return (
                  <div key={a.id} className="flex items-center justify-between pl-2">
                    <div className="flex items-center gap-2">
                      <Checkbox 
                        checked={selectedAccounts.has(a.id)} 
                        onCheckedChange={() => toggleSelectAccount(a.id)}
                      />
                      <span className="text-sm">{a.name} <span className="text-xs text-muted-foreground">({a.type})</span></span>
                    </div>
                    <Select value={currentPerm?.permissionLevel || "none"} onValueChange={(v) => handleToggleAccountPerm(a.id, v === 'none' ? null : v)}>
                      <SelectTrigger className="w-[120px] h-8 text-xs"><SelectValue/></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No Access</SelectItem>
                        <SelectItem value="view">View Only</SelectItem>
                        <SelectItem value="edit">Can Edit</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )
              })}
              {bankingAccounts.length === 0 && <p className="text-xs text-muted-foreground pl-2">No banking accounts found.</p>}
            </div>

            {(selectedPortfolios.size > 0 || selectedAccounts.size > 0) && (
              <div className="bg-muted border rounded-lg p-3 flex items-center justify-between gap-3 sticky bottom-0 z-50 shadow-md">
                <span className="text-xs font-semibold">
                  {selectedPortfolios.size > 0 && `${selectedPortfolios.size} Portfolios `}
                  {selectedPortfolios.size > 0 && selectedAccounts.size > 0 && 'and '}
                  {selectedAccounts.size > 0 && `${selectedAccounts.size} Accounts `}
                  selected
                </span>
                <Select onValueChange={handleBulkApplyPerms} value="placeholder">
                  <SelectTrigger className="w-[140px] h-8 text-xs bg-background">
                    <SelectValue placeholder="Set access..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="placeholder" disabled>Set access...</SelectItem>
                    <SelectItem value="remove">No Access</SelectItem>
                    <SelectItem value="view">View Only</SelectItem>
                    <SelectItem value="edit">Can Edit</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
