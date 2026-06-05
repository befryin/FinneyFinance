import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import * as schema from "./schema";
import path from "path";

// In a real production app, this path should be configurable via env
// For now, we store it in a data directory relative to the project root
const dbPath = process.env.DATABASE_URL || path.resolve(process.cwd(), "../../data/finney.db");

const sqlite = new Database(dbPath, { timeout: 10000 });
sqlite.pragma('journal_mode = WAL');
export const db = drizzle(sqlite, { schema });

export * from "./schema";
