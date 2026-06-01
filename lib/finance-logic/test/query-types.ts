import { db, transactionTypes } from '../../db/src/index';

(async () => {
  const result = await db.select().from(transactionTypes);
  console.log(result);
  process.exit(0);
})();
