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

  migrate(db, { migrationsFolder });
}

export * from "./schema";

