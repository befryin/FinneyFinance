const Database = require('better-sqlite3');
const path = require('path');

const dbPath = path.resolve(process.cwd(), 'data/finney.db');
console.log('Opening database at:', dbPath);
const sqlite = new Database(dbPath);

try {
  sqlite.transaction(() => {
    // 1. Add ownership column to accounts
    const accountInfo = sqlite.pragma('table_info(accounts)');
    const hasOwnership = accountInfo.some(col => col.name === 'ownership');
    if (!hasOwnership) {
      sqlite.prepare("ALTER TABLE accounts ADD COLUMN ownership TEXT DEFAULT 'Individual'").run();
      console.log('Added ownership column to accounts table.');
    } else {
      console.log('ownership column already exists in accounts.');
    }

    // 2. Add transfer_account_id to transactions
    const txInfo = sqlite.pragma('table_info(transactions)');
    const hasTransferAccountId = txInfo.some(col => col.name === 'transfer_account_id');
    if (!hasTransferAccountId) {
      sqlite.prepare("ALTER TABLE transactions ADD COLUMN transfer_account_id TEXT").run();
      console.log('Added transfer_account_id column to transactions table.');
    } else {
      console.log('transfer_account_id column already exists in transactions.');
    }

    // 3. Add transfer_transaction_id to transactions
    const hasTransferTxId = txInfo.some(col => col.name === 'transfer_transaction_id');
    if (!hasTransferTxId) {
      sqlite.prepare("ALTER TABLE transactions ADD COLUMN transfer_transaction_id TEXT").run();
      console.log('Added transfer_transaction_id column to transactions table.');
    } else {
      console.log('transfer_transaction_id column already exists in transactions.');
    }

    // 4. Create audit_trail table
    sqlite.prepare(`
      CREATE TABLE IF NOT EXISTS audit_trail (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        user_id TEXT,
        username TEXT,
        action TEXT NOT NULL,
        table_name TEXT NOT NULL,
        record_id TEXT NOT NULL,
        old_data TEXT,
        new_data TEXT
      )
    `).run();
    console.log('Created audit_trail table (if not exists).');
  })();
  console.log('Migration completed successfully.');
} catch (err) {
  console.error('Migration failed:', err);
  process.exit(1);
}
sqlite.close();
