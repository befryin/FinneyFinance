const Database = require('better-sqlite3');
const path = require('path');

const dbPath = path.resolve(process.cwd(), 'data/finney.db');
const sqlite = new Database(dbPath);

try {
  // Check if status exists on transactions table
  const info = sqlite.pragma('table_info(transactions)');
  const hasStatus = info.some(col => col.name === 'status');
  if (!hasStatus) {
    sqlite.prepare("ALTER TABLE transactions ADD COLUMN status TEXT NOT NULL DEFAULT 'cleared'").run();
    console.log('Added status column to transactions table.');
  } else {
    console.log('Column status already exists on transactions table.');
  }
} catch (err) {
  console.error('Database migration failed:', err.message);
} finally {
  sqlite.close();
}
