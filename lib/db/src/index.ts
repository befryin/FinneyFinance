import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import * as schema from "./schema";
import path from "path";
import { existsSync } from "fs";
import { fileURLToPath } from "url";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

// In a real production app, this path should be configurable via env
// For now, we store it in a data directory relative to the project root
const dbPath = process.env.DATABASE_URL || path.resolve(process.cwd(), "../../data/finney.db");

export type SqliteDatabase = Database.Database;
const sqlite: SqliteDatabase = new Database(dbPath, { timeout: 10000 });
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('busy_timeout = 10000');
sqlite.pragma('synchronous = NORMAL');
export const db = drizzle(sqlite, { schema });

export function runMigrations() {
  const currentDir = typeof __dirname !== "undefined" ? __dirname : path.dirname(fileURLToPath(import.meta.url));
  const potentialPaths = [
    path.resolve(currentDir, "../drizzle"), // dev path (lib/db/drizzle)
    path.resolve(currentDir, "../../../lib/db/drizzle"), // bundled production path (artifacts/finney-api/dist -> lib/db/drizzle)
    path.resolve(process.cwd(), "lib/db/drizzle"),
    path.resolve(process.cwd(), "../lib/db/drizzle"),
    path.resolve(process.cwd(), "../../lib/db/drizzle"),
  ];

  let migrationsFolder = "";
  for (const p of potentialPaths) {
    if (existsSync(p)) {
      migrationsFolder = p;
      break;
    }
  }

  if (!migrationsFolder) {
    throw new Error(`Could not find migrations folder. Searched in: ${JSON.stringify(potentialPaths)}`);
  }

  // Pre-migration self-healing check:
  // If the database has already been initialized (e.g. 'users' table exists) but Drizzle's
  // migration metadata table is empty or doesn't exist, we manually populate it with the
  // baseline migration record so Drizzle doesn't try to run 'CREATE TABLE' statements on existing tables.
  try {
    const tableCheck = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get();
    if (tableCheck) {
      sqlite.prepare(`
        CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          hash text NOT NULL,
          created_at numeric
        )
      `).run();

      const migrationCount = sqlite.prepare('SELECT count(*) as count FROM "__drizzle_migrations"').get() as { count: number };
      if (migrationCount.count === 0) {
        sqlite.prepare(`
          INSERT INTO "__drizzle_migrations" (id, hash, created_at)
          VALUES (1, 'a2db99223bce215f3a57098a1babf62c73a799b5680917ab6e2068571e1652af', 1781874354665)
        `).run();
      }
    }
  } catch (err) {
    // If table inspection fails, allow standard migrate() to attempt running
  }

  migrate(db, { migrationsFolder });
  ensureDatabaseIndexes();
}

export function ensureDatabaseIndexes() {
  const indexSqls = [
    "CREATE INDEX IF NOT EXISTS idx_transactions_account_id ON transactions (account_id);",
    "CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions (date);",
    "CREATE INDEX IF NOT EXISTS idx_transactions_security_id ON transactions (security_id);",
    "CREATE INDEX IF NOT EXISTS idx_transactions_transfer_account_id ON transactions (transfer_account_id);",
    "CREATE INDEX IF NOT EXISTS idx_ledger_transactions_account_id ON ledger_transactions (account_id);",
    "CREATE INDEX IF NOT EXISTS idx_ledger_transactions_date ON ledger_transactions (date);",
    "CREATE INDEX IF NOT EXISTS idx_ledger_transactions_transfer_account_id ON ledger_transactions (transfer_account_id);",
    "CREATE INDEX IF NOT EXISTS idx_ledger_splits_transaction_id ON ledger_splits (transaction_id);",
    "CREATE INDEX IF NOT EXISTS idx_ledger_splits_account_id ON ledger_splits (account_id);",
    "CREATE INDEX IF NOT EXISTS idx_holdings_account_id ON holdings (account_id);",
    "CREATE INDEX IF NOT EXISTS idx_holdings_security_id ON holdings (security_id);",
    "CREATE INDEX IF NOT EXISTS idx_account_permissions_user_id ON account_permissions (user_id);",
    "CREATE INDEX IF NOT EXISTS idx_account_permissions_account_id ON account_permissions (account_id);",
    "CREATE INDEX IF NOT EXISTS idx_portfolio_permissions_user_id ON portfolio_permissions (user_id);",
    "CREATE INDEX IF NOT EXISTS idx_portfolio_permissions_portfolio_id ON portfolio_permissions (portfolio_id);",
    "CREATE INDEX IF NOT EXISTS idx_audit_trail_timestamp ON audit_trail (timestamp);",
    "CREATE INDEX IF NOT EXISTS idx_audit_trail_record_id ON audit_trail (record_id);",
    "CREATE INDEX IF NOT EXISTS idx_audit_trail_table_name ON audit_trail (table_name);",
    "CREATE INDEX IF NOT EXISTS idx_price_cache_symbol ON price_cache (symbol);",
    "CREATE INDEX IF NOT EXISTS idx_price_cache_date ON price_cache (date);",
  ];

  for (const sql of indexSqls) {
    try {
      sqlite.prepare(sql).run();
    } catch {
      // Ignore errors if table does not yet exist or index already exists
    }
  }
}

export { sqlite };
export * from "./schema";


