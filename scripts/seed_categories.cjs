const db = require('better-sqlite3')('data/finney.db');
const { randomUUID } = require('crypto');

try {
  db.exec(`
  CREATE TABLE IF NOT EXISTS asset_categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#3b82f6'
  );
  `);
} catch (e) {
  console.log(e);
}

try {
  // SQLite alter table if missing column
  db.exec(`ALTER TABLE securities ADD COLUMN asset_allocations TEXT;`);
  console.log("Added asset_allocations column");
} catch (e) {
  // Ignore if already exists
}

const categories = [
  { name: 'Canadian Equity', color: '#ef4444' },
  { name: 'US Equity', color: '#3b82f6' },
  { name: 'International Equity', color: '#10b981' },
  { name: 'Fixed Income', color: '#f59e0b' },
  { name: 'Cash', color: '#8b5cf6' },
  { name: 'Real Estate', color: '#ec4899' },
  { name: 'Crypto', color: '#f97316' },
  { name: 'Other', color: '#64748b' }
];

const insert = db.prepare('INSERT INTO asset_categories (id, name, color) VALUES (?, ?, ?)');
categories.forEach(c => {
  const existing = db.prepare('SELECT * FROM asset_categories WHERE name = ?').get(c.name);
  if (!existing) {
    insert.run(randomUUID(), c.name, c.color);
  }
});

console.log('Seeded asset_categories');
