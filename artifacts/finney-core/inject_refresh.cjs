const fs = require('fs');

function processFile(file, buttonSearch, replacement) {
  let content = fs.readFileSync(file, 'utf8');
  
  if (!content.includes('useRefreshTimer')) {
    content = content.replace(/import {([^}]*)} from 'react';/, (match, p1) => {
      return match + '\nimport { useRefreshTimer } from \'../hooks/useRefreshTimer\';';
    });
    
    // Fallback if 'react' import not found
    if (!content.includes('useRefreshTimer')) {
      content = 'import { useRefreshTimer } from \'../hooks/useRefreshTimer\';\n' + content;
    }
  }

  const compMatch = content.match(/export default function ([A-Za-z0-9_]+)\(\) {/);
  if (compMatch) {
    const compName = compMatch[1];
    if (!content.includes('useRefreshTimer()')) {
      content = content.replace(
        new RegExp('export default function ' + compName + '\\(\\) {\\s*'),
        'export default function ' + compName + '() {\n  const { timeAgo, updateRefreshTime } = useRefreshTimer();\n'
      );
    }
  }

  // Add updateRefreshTime to refreshFn
  content = content.replace(/async function refreshPrices\(\) {/, 'async function refreshPrices() {\n    updateRefreshTime();');
  content = content.replace(/const refreshAll = async \(\) => {/, 'const refreshAll = async () => {\n    updateRefreshTime();');

  // Replace button HTML by string replacement instead of regex to avoid multiline hell
  content = content.replace(buttonSearch, replacement);
  fs.writeFileSync(file, content);
}

// OverviewDashboard
processFile(
  'src/pages/OverviewDashboard.tsx',
  `<Button variant="outline" size="icon" onClick={refreshPrices} disabled={isRefreshing}>
            <RefreshCw className={cn("h-4 w-4", isRefreshing && "animate-spin")} />
          </Button>`,
  `<div className="relative flex flex-col items-center">
            <Button variant="outline" size="icon" onClick={refreshPrices} disabled={isRefreshing}>
              <RefreshCw className={cn("h-4 w-4", isRefreshing && "animate-spin")} />
            </Button>
            {timeAgo && <span className="text-[10px] text-muted-foreground absolute -bottom-5 whitespace-nowrap">Refreshed {timeAgo}</span>}
          </div>`
);

// Dashboard
processFile(
  'src/pages/Dashboard.tsx',
  `<Button variant="outline" size="sm" onClick={refreshPrices} disabled={refreshing}>
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
            Refresh Prices
          </Button>`,
  `<div className="relative flex flex-col items-end">
            <Button variant="outline" size="sm" onClick={refreshPrices} disabled={refreshing}>
              <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
              Refresh Prices
            </Button>
            {timeAgo && <span className="text-[10px] text-muted-foreground absolute -bottom-5 whitespace-nowrap">Refreshed {timeAgo}</span>}
          </div>`
);

// Holdings
processFile(
  'src/pages/Holdings.tsx',
  `<Button variant="outline" size="sm" onClick={refreshPrices} disabled={refreshing}>
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
            Refresh
          </Button>`,
  `<div className="relative flex flex-col items-end">
            <Button variant="outline" size="sm" onClick={refreshPrices} disabled={refreshing}>
              <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
              Refresh
            </Button>
            {timeAgo && <span className="text-[10px] text-muted-foreground absolute -bottom-5 whitespace-nowrap">Refreshed {timeAgo}</span>}
          </div>`
);

console.log('Done refresh timer insertion');
