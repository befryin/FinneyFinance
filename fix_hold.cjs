const fs = require('fs');
let hold = fs.readFileSync('artifacts/finance-tracker/src/pages/Holdings.tsx', 'utf8');
const oldBtn = `<div className="relative flex flex-col items-end">
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing} data-testid="button-refresh-holdings">
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
            Refresh Prices
          </Button>
          {timeAgo && <span className="text-[10px] text-muted-foreground absolute -bottom-5 whitespace-nowrap">Refreshed {timeAgo}</span>}
        </div>`;
const newBtn = `<div className="flex items-center gap-3">
          {timeAgo && <span className="text-xs text-muted-foreground whitespace-nowrap">Refreshed {timeAgo}</span>}
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing} data-testid="button-refresh-holdings">
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
            Refresh Prices
          </Button>
        </div>`;
hold = hold.replace(oldBtn, newBtn);
fs.writeFileSync('artifacts/finance-tracker/src/pages/Holdings.tsx', hold);
console.log('Fixed Holdings.tsx');
