import { defineConfig } from "drizzle-kit";
import path from "path";



export default defineConfig({
  out: "./drizzle",
  schema: "./src/schema.ts",
  dialect: "sqlite",
  dbCredentials: {
    url: process.env.DATABASE_URL || path.resolve(process.cwd(), "../../data/finney.db"),
  },
});
