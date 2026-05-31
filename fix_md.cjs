const fs = require('fs');
let content = fs.readFileSync('artifacts/finance-tracker/src/lib/marketData.ts', 'utf8');

// Fix 1: fetchQuotes using 'tickers' instead of 'symbols'
content = content.replace(/encodeURIComponent\(tickers\.join/g, 'encodeURIComponent(symbols.join');

// Fix 2: fetchQuotesDirect loop variable and symbol mapping
content = content.replace(/symbols\.map\(async \(ticker\) => \{/g, 'symbols.map(async (symbol) => {');
content = content.replace(/encodeURIComponent\(ticker\)/g, 'encodeURIComponent(symbol)');
content = content.replace(/symbol: symbol,/g, 'symbol,');
content = content.replace(/ticker\.endsWith/g, 'symbol.endsWith');

// Fix 3: fetchPrice using 'ticker' instead of 'symbol'
content = content.replace(/fetchQuotes\(\[ticker\]\)/g, 'fetchQuotes([symbol])');
content = content.replace(/x\.symbol === ticker/g, 'x.symbol === symbol');
content = content.replace(/fetch price for \$\{ticker\}/g, 'fetch price for ${symbol}');

// Also replace any other 'ticker' references to 'symbol' inside this file, to be safe.
content = content.replace(/fetchHistoricalPrices\(tickers: string\[\]/g, 'fetchHistoricalPrices(symbols: string[]');
content = content.replace(/tickers\.length === 0/g, 'symbols.length === 0');
content = content.replace(/history\?symbols=\$\{encodeURIComponent\(tickers\.join/g, 'history?symbols=${encodeURIComponent(symbols.join');

fs.writeFileSync('artifacts/finance-tracker/src/lib/marketData.ts', content);
console.log('Fixed marketData.ts');
