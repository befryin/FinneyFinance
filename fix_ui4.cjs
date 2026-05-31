const fs = require('fs');

function replaceAll(file, regex, replaceStr) {
  let c = fs.readFileSync(file, 'utf8');
  c = c.replace(regex, replaceStr);
  fs.writeFileSync(file, c);
}

// 1. Import.tsx
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /\bsecBySymbol\.has\(ticker\)/g, 'secBySymbol.has(symbol)');
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /\(ticker\)/g, '(symbol)');
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /\$\{ticker\}/g, '${symbol}');
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /secBySymbol\.get\(ticker\)/g, 'secBySymbol.get(symbol)');
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /const \[ticker,/g, 'const [symbol,');
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /key=\{ticker\}/g, 'key={symbol}');
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /\{ticker\}/g, '{symbol}');
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /update-\$\{ticker\}/g, 'update-${symbol}');
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /\[ticker\]:/g, '[symbol]:');
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /prev\[ticker\]/g, 'prev[symbol]');
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /handleSort\('ticker'\)/g, "handleSort('symbol')");
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /column="ticker"/g, 'column="symbol"');
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /missingSymbols\.entries\(\)\) \{/g, 'missingSymbols.entries()) {\n');
replaceAll('artifacts/finance-tracker/src/pages/Import.tsx', /symbol: symbol,\r?\n\s*symbol: symbol,/g, 'symbol,');

// Also catch the specific ticker references
let imp = fs.readFileSync('artifacts/finance-tracker/src/pages/Import.tsx', 'utf8');
imp = imp.replace(/symbol: ticker,/g, 'symbol,'); // duplicate key
imp = imp.replace(/\bconst ticker /g, 'const symbol ');
imp = imp.replace(/\blet ticker /g, 'let symbol ');
imp = imp.replace(/\bticker \?/g, 'symbol ?');
imp = imp.replace(/\!ticker\b/g, '!symbol');
imp = imp.replace(/\bticker \|\|/g, 'symbol ||');
imp = imp.replace(/secBySymbol\.set\(ticker,/g, 'secBySymbol.set(symbol,');
imp = imp.replace(/secBySymbol\.get\(ticker\)/g, 'secBySymbol.get(symbol)');
fs.writeFileSync('artifacts/finance-tracker/src/pages/Import.tsx', imp);

// 2. Dashboard, Reports, Transactions (Typecasts)
// Format currency arguments:
// value, homeCurrency -> value, homeCurrency as 'CAD' | 'USD'
let db = fs.readFileSync('artifacts/finance-tracker/src/pages/Dashboard.tsx', 'utf8');
db = db.replace(/formatCurrency\(([^,]+), homeCurrency\)/g, 'formatCurrency($1, homeCurrency as "CAD" | "USD")');
fs.writeFileSync('artifacts/finance-tracker/src/pages/Dashboard.tsx', db);

let rp = fs.readFileSync('artifacts/finance-tracker/src/pages/Reports.tsx', 'utf8');
rp = rp.replace(/formatCurrency\(([^,]+), h\.acct\?\.currency\)/g, 'formatCurrency($1, h.acct?.currency as "CAD" | "USD" | undefined)');
fs.writeFileSync('artifacts/finance-tracker/src/pages/Reports.tsx', rp);

let tx = fs.readFileSync('artifacts/finance-tracker/src/pages/Transactions.tsx', 'utf8');
tx = tx.replace(/formatCurrency\(([^,]+), t\.account\.currency\)/g, 'formatCurrency($1, t.account.currency as "CAD" | "USD" | undefined)');
tx = tx.replace(/formatCurrency\(([^,]+), t\.targetCurrency\)/g, 'formatCurrency($1, t.targetCurrency as "CAD" | "USD" | undefined)');
fs.writeFileSync('artifacts/finance-tracker/src/pages/Transactions.tsx', tx);

console.log('Fixed UI 4');
