const fs = require('fs');
const files = [
  'artifacts/finance-tracker/src/pages/Dashboard.tsx',
  'artifacts/finance-tracker/src/pages/Distributions.tsx',
  'artifacts/finance-tracker/src/pages/Export.tsx',
  'artifacts/finance-tracker/src/pages/Import.tsx',
  'artifacts/finance-tracker/src/pages/Reports.tsx',
  'artifacts/finance-tracker/src/pages/Transactions.tsx',
  'artifacts/finance-tracker/src/lib/csvUtils.ts',
];

for (const f of files) {
  let content = fs.readFileSync(f, 'utf8');
  
  // Dashboard
  content = content.replace(/tickerList/g, 'symbolList');
  content = content.replace(/tickers: string\[\]/g, 'symbols: string[]');
  content = content.replace(/tickers\.length/g, 'symbols.length');
  content = content.replace(/const tickers = /g, 'const symbols = ');
  content = content.replace(/loadHistoricalPrices\(tickers\)/g, 'loadHistoricalPrices(symbols)');
  content = content.replace(/fetchHistoricalPrices\(tickers/g, 'fetchHistoricalPrices(symbols');
  
  // Distributions
  content = content.replace(/ticker = /g, 'symbol = ');
  content = content.replace(/const ticker =/g, 'const symbol =');
  content = content.replace(/ticker,/g, 'symbol,');
  content = content.replace(/ticker \+ /g, 'symbol + ');
  content = content.replace(/\.ticker/g, '.symbol'); // wait, db query might use .symbol?
  
  // Import
  content = content.replace(/tickerResolutions/g, 'symbolResolutions');
  content = content.replace(/setTickerResolutions/g, 'setSymbolResolutions');
  content = content.replace(/tickerSuggestions/g, 'symbolSuggestions');
  content = content.replace(/setTickerSuggestions/g, 'setSymbolSuggestions');
  content = content.replace(/resolve-tickers/g, 'resolve-symbols');
  content = content.replace(/missingTickers/g, 'missingSymbols');
  content = content.replace(/const ticker /g, 'const symbol ');
  content = content.replace(/let ticker /g, 'let symbol ');
  content = content.replace(/ticker \?/g, 'symbol ?');
  content = content.replace(/!ticker/g, '!symbol');
  content = content.replace(/ticker \|\|/g, 'symbol ||');
  content = content.replace(/secByTicker/g, 'secBySymbol');
  
  // Reports
  content = content.replace(/lotsByTicker/g, 'lotsBySymbol');
  
  fs.writeFileSync(f, content);
}
console.log('Swept ticker to symbol in UI files');
