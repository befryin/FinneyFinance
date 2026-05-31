const fs = require('fs');

// Fix 1: Transactions.tsx import
let tx = fs.readFileSync('src/pages/Transactions.tsx', 'utf8');
tx = tx.replace(/import {([^}]*)} from 'lucide-react';/, (match, p1) => {
  if (!p1.includes('RefreshCw')) {
    return 'import {' + p1 + ', RefreshCw } from "lucide-react";';
  }
  return match;
});
fs.writeFileSync('src/pages/Transactions.tsx', tx);

// Fix 2: Settings.tsx version
let setts = fs.readFileSync('src/pages/Settings.tsx', 'utf8');
if (!setts.includes('import pkg from')) {
  setts = 'import pkg from "../../package.json";\n' + setts;
}
setts = setts.replace(/<span className="font-medium">1\.0\.1<\/span>/, '<span className="font-medium">{pkg.version}</span>');
fs.writeFileSync('src/pages/Settings.tsx', setts);

// Fix 3: Holdings.tsx refresh button
let hold = fs.readFileSync('src/pages/Holdings.tsx', 'utf8');
if (!hold.includes('timeAgo')) {
  // Add hook if missing
  if (!hold.includes('useRefreshTimer')) {
    hold = 'import { useRefreshTimer } from "../hooks/useRefreshTimer";\n' + hold;
    hold = hold.replace(/export default function Holdings\(\) {/, 'export default function Holdings() {\n  const { timeAgo, updateRefreshTime } = useRefreshTimer();\n');
  }
  
  // Add updateRefreshTime to handleRefresh
  hold = hold.replace(/async function handleRefresh\(\) {/, 'async function handleRefresh() {\n    updateRefreshTime();');
  
  // Replace the button
  const oldBtn = `<Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing} data-testid="button-refresh-holdings">
          <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
          Refresh Prices
        </Button>`;
  const newBtn = `<div className="relative flex flex-col items-end">
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing} data-testid="button-refresh-holdings">
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
            Refresh Prices
          </Button>
          {timeAgo && <span className="text-[10px] text-muted-foreground absolute -bottom-5 whitespace-nowrap">Refreshed {timeAgo}</span>}
        </div>`;
  hold = hold.replace(oldBtn, newBtn);
  fs.writeFileSync('src/pages/Holdings.tsx', hold);
}

console.log('Fixes applied');
