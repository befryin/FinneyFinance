import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { RefreshCw, History, ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface AuditTrailModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filterTable?: string;
}

export function AuditTrailModal({ open, onOpenChange, filterTable }: AuditTrailModalProps) {
  const { data: rawLogs = [], isLoading, refetch, isFetching } = useQuery({
    queryKey: ['auditTrail'],
    queryFn: () => apiFetch('/db/auditTrail?sort=-timestamp'),
    enabled: open
  });

  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [tableFilter, setTableFilter] = useState(filterTable || 'all');
  const [selectedLog, setSelectedLog] = useState<any>(null);

  const filteredLogs = useMemo(() => {
    return rawLogs.filter((log: any) => {
      if (actionFilter !== 'all' && log.action !== actionFilter) return false;
      if (tableFilter !== 'all' && log.tableName !== tableFilter) return false;

      const q = search.toLowerCase().trim();
      if (q) {
        const usernameMatch = log.username ? log.username.toLowerCase().includes(q) : false;
        const tableMatch = log.tableName ? log.tableName.toLowerCase().includes(q) : false;
        const actionMatch = log.action ? log.action.toLowerCase().includes(q) : false;
        const idMatch = log.recordId ? log.recordId.toLowerCase().includes(q) : false;
        const oldMatch = log.oldData ? log.oldData.toLowerCase().includes(q) : false;
        const newMatch = log.newData ? log.newData.toLowerCase().includes(q) : false;

        return usernameMatch || tableMatch || actionMatch || idMatch || oldMatch || newMatch;
      }

      return true;
    });
  }, [rawLogs, search, actionFilter, tableFilter]);

  const uniqueTables = useMemo(() => {
    return Array.from(new Set(rawLogs.map((l: any) => l.tableName))).sort() as string[];
  }, [rawLogs]);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-[95vw] md:max-w-[85vw] lg:max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center justify-between">
              <div>
                <DialogTitle className="text-xl font-bold flex items-center gap-2">
                  <History className="h-5 w-5 text-primary" /> Database Audit Trail & Activity
                </DialogTitle>
                <CardDescription className="text-xs mt-1">
                  Immutable historical log of all database insertions, updates, and atomic batch deletions.
                </CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => refetch()}
                disabled={isFetching}
                className="h-8 gap-1.5 text-xs mr-6"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
                Refresh
              </Button>
            </div>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Filters */}
            <div className="flex flex-wrap items-center gap-3">
              <Input
                placeholder="Search user, table, record details..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="h-8 text-xs w-64 bg-background"
              />
              <Select value={actionFilter} onValueChange={setActionFilter}>
                <SelectTrigger className="h-8 text-xs w-36">
                  <SelectValue placeholder="All Actions" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Actions</SelectItem>
                  <SelectItem value="insert">Insert</SelectItem>
                  <SelectItem value="update">Update</SelectItem>
                  <SelectItem value="delete">Delete</SelectItem>
                  <SelectItem value="bulk_insert">Bulk Insert</SelectItem>
                  <SelectItem value="bulk_update">Bulk Update</SelectItem>
                  <SelectItem value="bulk_delete">Bulk Delete</SelectItem>
                </SelectContent>
              </Select>
              <Select value={tableFilter} onValueChange={setTableFilter}>
                <SelectTrigger className="h-8 text-xs w-44">
                  <SelectValue placeholder="All Tables" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Tables</SelectItem>
                  {uniqueTables.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
              <span className="text-xs text-muted-foreground ml-auto">
                Showing {filteredLogs.length} of {rawLogs.length} events
              </span>
            </div>

            {/* Table */}
            <div className="rounded-lg border border-border/80 overflow-x-auto max-h-[55vh] custom-scrollbar bg-card">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/80 text-muted-foreground sticky top-0 backdrop-blur-xs font-semibold">
                  <tr>
                    <th className="px-3.5 py-2.5">Timestamp</th>
                    <th className="px-3.5 py-2.5">User</th>
                    <th className="px-3.5 py-2.5">Action</th>
                    <th className="px-3.5 py-2.5">Table</th>
                    <th className="px-3.5 py-2.5">Record ID</th>
                    <th className="px-3.5 py-2.5 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50 text-foreground/90">
                  {isLoading ? (
                    <tr><td colSpan={6} className="text-center py-12 text-muted-foreground">Loading audit records...</td></tr>
                  ) : filteredLogs.length === 0 ? (
                    <tr><td colSpan={6} className="text-center py-12 text-muted-foreground">No audit entries match the current filter criteria.</td></tr>
                  ) : (
                    filteredLogs.map((log: any) => (
                      <tr key={log.id} className="hover:bg-muted/40 transition-colors">
                        <td className="px-3.5 py-2 font-mono whitespace-nowrap text-muted-foreground">
                          {new Date(log.timestamp).toLocaleString()}
                        </td>
                        <td className="px-3.5 py-2 font-medium">{log.username || 'System / Admin'}</td>
                        <td className="px-3.5 py-2">
                          <Badge variant="outline" className={cn(
                            "text-[10px] px-2 py-0.5 border font-semibold uppercase tracking-wider",
                            log.action === 'insert' || log.action === 'bulk_insert'
                              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                              : log.action === 'update' || log.action === 'bulk_update'
                              ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                              : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                          )}>
                            {log.action}
                          </Badge>
                        </td>
                        <td className="px-3.5 py-2 font-mono font-semibold text-primary">{log.tableName}</td>
                        <td className="px-3.5 py-2 font-mono text-[11px] text-muted-foreground truncate max-w-[140px]" title={log.recordId}>
                          {log.recordId}
                        </td>
                        <td className="px-3.5 py-2 text-right">
                          {(log.oldData || log.newData) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 px-2 text-[11px] text-primary hover:text-primary font-semibold"
                              onClick={() => setSelectedLog(log)}
                            >
                              Diff <ArrowRight className="h-3 w-3 ml-1" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Diffs Dialog */}
      <Dialog open={!!selectedLog} onOpenChange={open => !open && setSelectedLog(null)}>
        <DialogContent className="max-w-[75vw] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              State Comparison: <span className="font-mono text-primary text-base">{selectedLog?.tableName}</span>
            </DialogTitle>
            <CardDescription className="font-mono text-xs">
              Action: <span className="font-bold uppercase text-foreground">{selectedLog?.action}</span> | Record: <span className="text-foreground">{selectedLog?.recordId}</span>
            </CardDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-3">
            <div className="space-y-1.5 font-medium">
              <Label className="text-xs font-bold text-rose-600 dark:text-rose-400">Previous State (Before)</Label>
              <pre className="bg-rose-500/5 border border-rose-500/20 text-rose-700 dark:text-rose-300 p-3.5 rounded-lg text-[11px] font-mono overflow-auto max-h-[450px]">
                {selectedLog?.oldData ? (
                  typeof selectedLog.oldData === 'string' && selectedLog.oldData.startsWith('{')
                    ? JSON.stringify(JSON.parse(selectedLog.oldData), null, 2)
                    : selectedLog.oldData
                ) : '— No Previous Data (Created) —'}
              </pre>
            </div>
            <div className="space-y-1.5 font-medium">
              <Label className="text-xs font-bold text-emerald-600 dark:text-emerald-400">Resulting State (After)</Label>
              <pre className="bg-emerald-500/5 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 p-3.5 rounded-lg text-[11px] font-mono overflow-auto max-h-[450px]">
                {selectedLog?.newData ? (
                  typeof selectedLog.newData === 'string' && selectedLog.newData.startsWith('{')
                    ? JSON.stringify(JSON.parse(selectedLog.newData), null, 2)
                    : selectedLog.newData
                ) : '— No New Data (Deleted) —'}
              </pre>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedLog(null)}>Back to Activity Log</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
