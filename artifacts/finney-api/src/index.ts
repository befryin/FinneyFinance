import { PORT } from "./lib/config";
import app from "./app";
import { logger } from "./lib/logger";
import { seedTransactionTypes, seedSecuritiesAndSettings } from "./lib/seed";
import { runStartupProfileCaching } from "./routes/finance";
import { runMigrations } from "@workspace/db";
import { syncAllowedDomainsInDb } from "./lib/domains";

// Run database migrations and seeding
Promise.all([
  seedTransactionTypes(),
  seedSecuritiesAndSettings(),
  (async () => {
    try {
      runMigrations();
      logger.info("Database migrations completed successfully.");
    } catch (err: any) {
      logger.error({ err }, "Error running database migrations");
      throw err;
    }
  })()
]).then(async () => {
  await syncAllowedDomainsInDb();
  app.listen(PORT, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }

    logger.info({ port: PORT }, "Server listening");
    
    // Trigger background startup profile caching check
    runStartupProfileCaching();
  });
}).catch(err => {
  logger.error({ err }, "Error seeding database");
  process.exit(1);
});


