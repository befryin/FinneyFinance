const Database = require('better-sqlite3');
const path = require('path');

const dbPath = path.resolve(process.cwd(), 'data/finney.db');
const sqlite = new Database(dbPath);

try {
  const info = sqlite.pragma('table_info(expense_categories)');
  const hasCol = info.some(col => col.name === 'exclude_from_expenses');
  if (!hasCol) {
    sqlite.prepare("ALTER TABLE expense_categories ADD COLUMN exclude_from_expenses INTEGER NOT NULL DEFAULT 0").run();
    console.log('Added exclude_from_expenses column to expense_categories table.');
  } else {
    console.log('Column exclude_from_expenses already exists on expense_categories table.');
  }
} catch (err) {
  console.error('Database migration failed:', err.message);
} finally {
  sqlite.close();
}
