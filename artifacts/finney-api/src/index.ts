import "./lib/env";
import app from "./app";
import { logger } from "./lib/logger";
import { seedTransactionTypes, seedSecuritiesAndSettings } from "./lib/seed";
import { runStartupProfileCaching } from "./routes/finance";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { syncAllowedDomainsInDb } from "./lib/domains";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

if (!process.env["JWT_SECRET"]) {
  throw new Error(
    "JWT_SECRET environment variable is required but was not provided. " +
    "Please configure JWT_SECRET in your environment variable settings or .env file."
  );
}

// Run database migrations and seeding
Promise.all([
  seedTransactionTypes(),
  seedSecuritiesAndSettings(),
  (async () => {
    try {
      // Drizzle native raw SQL run to add allowed_domains to SQLite database if it doesn't exist
      await db.run(sql`ALTER TABLE app_settings ADD COLUMN allowed_domains TEXT`);
      logger.info("Successfully verified/added allowed_domains column in SQLite.");
    } catch (err: any) {
      // SQLite throws error if column already exists
      if (!err.message.includes("duplicate column name")) {
        logger.error({ err }, "Error running database migration for allowed_domains");
      }
    }
  })()
]).then(async () => {
  await syncAllowedDomainsInDb();
  app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }

    logger.info({ port }, "Server listening");
    
    // Trigger background startup profile caching check
    runStartupProfileCaching();
  });
}).catch(err => {
  logger.error({ err }, "Error seeding database");
  process.exit(1);
});

