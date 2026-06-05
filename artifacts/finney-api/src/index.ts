import app from "./app";
import { logger } from "./lib/logger";
import { seedTransactionTypes, seedSecuritiesAndSettings } from "./lib/seed";
import { runStartupProfileCaching } from "./routes/finance";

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

Promise.all([seedTransactionTypes(), seedSecuritiesAndSettings()]).then(() => {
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
