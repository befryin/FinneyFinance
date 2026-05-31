const fs = require('fs');

let r = fs.readFileSync('artifacts/finance-tracker/src/pages/Reports.tsx', 'utf8');
r = r.replace(/\[ticker, lots\]/g, '[symbol, lots]');
r = r.replace(/key=\{ticker\}/g, 'key={symbol}');
r = r.replace(/\{ticker\}<\/span>/g, '{symbol}</span>');
r = r.replace(/formatCurrency\(l\.amount, h\.acct\?\.currency\)/g, "formatCurrency(l.amount, h.acct?.currency as 'CAD' | 'USD')");
fs.writeFileSync('artifacts/finance-tracker/src/pages/Reports.tsx', r);

let d = fs.readFileSync('artifacts/finance-tracker/src/pages/Dashboard.tsx', 'utf8');
d = d.replace(/formatCurrency\(metric\.value, homeCurrency\)/g, "formatCurrency(metric.value, homeCurrency as 'CAD' | 'USD')");
d = d.replace(/formatCurrency\(value, homeCurrency\)/g, "formatCurrency(value, homeCurrency as 'CAD' | 'USD')");
fs.writeFileSync('artifacts/finance-tracker/src/pages/Dashboard.tsx', d);

let tx = fs.readFileSync('artifacts/finance-tracker/src/pages/Transactions.tsx', 'utf8');
tx = tx.replace(/formatCurrency\(t\.amount, t\.account\.currency\)/g, "formatCurrency(t.amount, t.account.currency as 'CAD' | 'USD')");
tx = tx.replace(/formatCurrency\(t\.targetAmount, t\.targetCurrency\)/g, "formatCurrency(t.targetAmount, t.targetCurrency as 'CAD' | 'USD')");
tx = tx.replace(/formatCurrency\(t\.commission, t\.account\.currency\)/g, "formatCurrency(t.commission, t.account.currency as 'CAD' | 'USD')");
tx = tx.replace(/formatCurrency\(form\.amount, acct\?\.currency \|\| 'CAD'\)/g, "formatCurrency(form.amount, (acct?.currency as 'CAD' | 'USD') || 'CAD')");
tx = tx.replace(/formatCurrency\(form\.targetAmount, form\.targetCurrency \|\| 'CAD'\)/g, "formatCurrency(form.targetAmount, (form.targetCurrency as 'CAD' | 'USD') || 'CAD')");
fs.writeFileSync('artifacts/finance-tracker/src/pages/Transactions.tsx', tx);

console.log('Fixed Reports, Dashboard, Transactions');
