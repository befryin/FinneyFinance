const fs = require('fs');

let tx = fs.readFileSync('artifacts/finance-tracker/src/pages/Transactions.tsx', 'utf8');
tx = tx.replace(/\{TX_TYPES\.map\(t => <SelectItem key=\{t\} value=\{t\}>\{t\}<\/SelectItem>\)\}/g, 
  '{TX_TYPES.map(t => <SelectItem key={t} value={t}>{t === "currency_conversion" ? "Currency Conversion" : t}</SelectItem>)}');
tx = tx.replace(/Target Amount \(Amount Received\)/g, 'Amount Received');
fs.writeFileSync('artifacts/finance-tracker/src/pages/Transactions.tsx', tx);

let hold = fs.readFileSync('artifacts/finance-tracker/src/pages/Holdings.tsx', 'utf8');
hold = hold.replace(/<div className="relative flex flex-col items-end">[\s\S]*?<\/div>/, 
  `<div className="flex items-center gap-3">
          {timeAgo && <span className="text-xs text-muted-foreground whitespace-nowrap">Refreshed {timeAgo}</span>}
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing} data-testid="button-refresh-holdings">
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
            Refresh Prices
          </Button>
        </div>`);
fs.writeFileSync('artifacts/finance-tracker/src/pages/Holdings.tsx', hold);
console.log('Fixed UI 2');
