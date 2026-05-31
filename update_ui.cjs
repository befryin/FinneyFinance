const fs = require('fs');

// 1. Update Import.tsx
let importCode = fs.readFileSync('artifacts/finance-tracker/src/pages/Import.tsx', 'utf8');
importCode = importCode.replace(
  "{ key: 'ticker', label: 'Ticker / Symbol', required: false },",
  "{ key: 'symbol', label: 'Ticker / Symbol', required: false },"
);

// Preview table headers
importCode = importCode.replace(
  `<th className="text-right px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted" onClick={() => handleSort('amount')}>Amount <SortIcon column="amount"/></th>`,
  `<th className="text-right px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted" onClick={() => handleSort('amount')}>Amount <SortIcon column="amount"/></th>\n                    <th className="text-center px-3 py-2 font-medium text-muted-foreground cursor-pointer hover:bg-muted" onClick={() => handleSort('currency')}>Currency <SortIcon column="currency"/></th>`
);

// Preview table row
importCode = importCode.replace(
  `<td className="px-3 py-1.5 text-right font-mono">{r.amount}</td>\n                      <td className="px-3 py-1.5 text-right flex justify-end gap-1">`,
  `<td className="px-3 py-1.5 text-right font-mono">{r.amount}</td>\n                      <td className="px-3 py-1.5 text-center font-mono">{r.currency}</td>\n                      <td className="px-3 py-1.5 text-right flex justify-end gap-1">`
);

fs.writeFileSync('artifacts/finance-tracker/src/pages/Import.tsx', importCode);


// 2. Update Transactions.tsx
let txCode = fs.readFileSync('artifacts/finance-tracker/src/pages/Transactions.tsx', 'utf8');

// Add currency to bulkForm state
txCode = txCode.replace(
  `securityId?: string;\n  }>({});`,
  `securityId?: string;\n    currency?: string;\n  }>({});`
);

// Update bulkSave function
const oldBulkSave = `  async function bulkSave() {
    const updates: Partial<Transaction> = {};
    if (bulkForm.accountId) updates.accountId = bulkForm.accountId;
    if (bulkForm.type) updates.type = bulkForm.type;
    if (bulkForm.date) updates.date = bulkForm.date;
    if (bulkForm.securityId) updates.securityId = bulkForm.securityId === 'none' ? undefined : bulkForm.securityId;

    if (Object.keys(updates).length === 0) {
      setBulkEditOpen(false);
      return;
    }

    for (const id of Array.from(selectedIds)) {
      await db.transactions.update(id, updates);
    }`;

const newBulkSave = `  async function bulkSave() {
    const updates: Partial<Transaction> = {};
    if (bulkForm.accountId && bulkForm.accountId !== 'unchanged') updates.accountId = bulkForm.accountId;
    if (bulkForm.type && bulkForm.type !== 'unchanged') updates.type = bulkForm.type as any;
    if (bulkForm.date) updates.date = bulkForm.date;
    if (bulkForm.currency && bulkForm.currency !== 'unchanged') updates.currency = bulkForm.currency as any;
    
    if (bulkForm.securityId && bulkForm.securityId !== 'unchanged') {
      updates.securityId = bulkForm.securityId === 'none' ? undefined : bulkForm.securityId;
    }

    if (Object.keys(updates).length === 0) {
      setBulkEditOpen(false);
      return;
    }

    const ids = Array.from(selectedIds);
    const chunkSize = 20;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      await Promise.all(chunk.map(id => db.transactions.update(id, updates)));
    }`;
txCode = txCode.replace(oldBulkSave, newBulkSave);

// Update bulkDelete function
const oldBulkDelete = `  async function bulkDelete() {
    if (!confirm(\`Delete \${selectedIds.size} transactions?\`)) return;
    for (const id of Array.from(selectedIds)) {
      await db.transactions.delete(id);
    }`;

const newBulkDelete = `  async function bulkDelete() {
    if (!confirm(\`Delete \${selectedIds.size} transactions?\`)) return;
    const ids = Array.from(selectedIds);
    const chunkSize = 20;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      await Promise.all(chunk.map(id => db.transactions.delete(id)));
    }`;
txCode = txCode.replace(oldBulkDelete, newBulkDelete);

// Update Select options in Bulk Edit Dialog
txCode = txCode.replace(
  `<Select value={bulkForm.accountId} onValueChange={v => setBulkForm(f => ({ ...f, accountId: v }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  {(accounts || []).map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                </SelectContent>
              </Select>`,
  `<Select value={bulkForm.accountId} onValueChange={v => setBulkForm(f => ({ ...f, accountId: v }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="unchanged">— No Change —</SelectItem>
                  {(accounts || []).map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                </SelectContent>
              </Select>`
);

txCode = txCode.replace(
  `<Select value={bulkForm.type} onValueChange={v => setBulkForm(f => ({ ...f, type: v as any }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  {TX_TYPES.map(t => <SelectItem key={t} value={t}>{t === "currency_conversion" ? "Currency Conversion" : t}</SelectItem>)}
                </SelectContent>
              </Select>`,
  `<Select value={bulkForm.type} onValueChange={v => setBulkForm(f => ({ ...f, type: v as any }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="unchanged">— No Change —</SelectItem>
                  {TX_TYPES.map(t => <SelectItem key={t} value={t}>{t === "currency_conversion" ? "Currency Conversion" : t}</SelectItem>)}
                </SelectContent>
              </Select>`
);

txCode = txCode.replace(
  `<Select value={bulkForm.securityId} onValueChange={v => setBulkForm(f => ({ ...f, securityId: v }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None (cash)</SelectItem>
                  {(securities || []).map(s => <SelectItem key={s.id} value={s.id}>{s.symbol} — {s.name}</SelectItem>)}
                </SelectContent>
              </Select>`,
  `<Select value={bulkForm.securityId} onValueChange={v => setBulkForm(f => ({ ...f, securityId: v }))}>
                <SelectTrigger><SelectValue placeholder="Leave unchanged" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="unchanged">— No Change —</SelectItem>
                  <SelectItem value="none">None (clear security)</SelectItem>
                  {(securities || []).map(s => <SelectItem key={s.id} value={s.id}>{s.symbol} — {s.name}</SelectItem>)}
                </SelectContent>
              </Select>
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
              </Select>`
);

// Add Select All in Account button next to Bulk Edit
const selectAllBtn = `
          {isFilteredByAccount && filtered.length > 0 && (
            <Button size="sm" variant="outline" onClick={() => setSelectedIds(new Set(filtered.map(t => t.id)))}>
              Select All {filtered.length} in Account
            </Button>
          )}
          <span className="text-sm font-medium">{selectedIds.size} selected</span>`;
txCode = txCode.replace(`<span className="text-sm font-medium">{selectedIds.size} selected</span>`, selectAllBtn);

fs.writeFileSync('artifacts/finance-tracker/src/pages/Transactions.tsx', txCode);
