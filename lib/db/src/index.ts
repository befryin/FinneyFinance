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

const sqlite = new Database(dbPath, { timeout: 10000 });
sqlite.pragma('journal_mode = WAL');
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
}

export * from "./schema";

