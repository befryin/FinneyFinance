import { PORT } from "./lib/config";
import app from "./app";
import { logger } from "./lib/logger";
import { seedTransactionTypes, seedSecuritiesAndSettings } from "./lib/seed";
import { runStartupProfileCaching } from "./routes/finance";
import { runMigrations } from "@workspace/db";
import { syncAllowedDomainsInDb } from "./lib/domains";

// Run database migrations and seeding sequentially to avoid race conditions
async function initializeDatabase() {
  try {
    runMigrations();
    logger.info("Database migrations completed successfully.");
  } catch (err: any) {
    logger.error({ err }, "Error running database migrations");
    throw err;
  }

  logger.info("Running database seeding...");
  await seedTransactionTypes();
  await seedSecuritiesAndSettings();
  logger.info("Database seeding completed successfully.");
}

initializeDatabase()
  .then(async () => {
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
  })
  .catch(err => {
    logger.error({ err }, "Error initializing database");
    process.exit(1);
  });


