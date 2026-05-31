const fs = require('fs');
const Database = require('better-sqlite3');
const path = require('path');

// 1. Database Migration
const dbPath = path.resolve(process.cwd(), 'data/finney.db');
const sqlite = new Database(dbPath);

try {
  // Check if ticker exists
  const info = sqlite.pragma('table_info(price_cache)');
  const hasTicker = info.some(col => col.name === 'ticker');
  if (hasTicker) {
    sqlite.prepare('ALTER TABLE price_cache RENAME COLUMN ticker TO symbol').run();
    console.log('Renamed ticker to symbol in price_cache DB table.');
  } else {
    console.log('Column ticker not found, maybe already renamed.');
  }
} catch (err) {
  console.error('DB Migration failed:', err.message);
}

// 2. Fix backend schema.ts
let backendSchema = fs.readFileSync('lib/db/src/schema.ts', 'utf8');
backendSchema = backendSchema.replace(/ticker: text\("ticker"\)\.notNull\(\),/g, 'symbol: text("symbol").notNull(),');
backendSchema = backendSchema.replace(/\/\/ ticker \+ date/g, '// symbol + date');
fs.writeFileSync('lib/db/src/schema.ts', backendSchema);
console.log('Updated lib/db/src/schema.ts');

// 3. Fix frontend PriceCache interface in db.ts
let frontendDb = fs.readFileSync('artifacts/finance-tracker/src/lib/db.ts', 'utf8');
frontendDb = frontendDb.replace(/changePercent: number;/g, 'changePct: number;');
frontendDb = frontendDb.replace(/lastFetched: string;/g, 'fetchedAt: string;');
fs.writeFileSync('artifacts/finance-tracker/src/lib/db.ts', frontendDb);
console.log('Updated frontend PriceCache in db.ts');

// 4. Fix marketData.ts
let marketData = fs.readFileSync('artifacts/finance-tracker/src/lib/marketData.ts', 'utf8');
marketData = marketData.replace(/changePercent: /g, 'changePct: ');
marketData = marketData.replace(/lastFetched: /g, 'fetchedAt: ');
fs.writeFileSync('artifacts/finance-tracker/src/lib/marketData.ts', marketData);
console.log('Updated marketData.ts');

// 5. Fix Holdings.tsx
let holdings = fs.readFileSync('artifacts/finance-tracker/src/pages/Holdings.tsx', 'utf8');
holdings = holdings.replace(/changePercent: /g, 'changePct: ');
holdings = holdings.replace(/lastFetched: /g, 'fetchedAt: ');
holdings = holdings.replace(/fetchedAt: p\.lastFetched/g, 'fetchedAt: p.fetchedAt');
fs.writeFileSync('artifacts/finance-tracker/src/pages/Holdings.tsx', holdings);
console.log('Updated Holdings.tsx');
