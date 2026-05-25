import { sqliteTable, text, real, integer } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull(), // 'admin' or 'standard'
  createdAt: text("created_at").notNull(),
});

export const portfolios = sqliteTable("portfolios", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  baseCurrency: text("base_currency").notNull(),
  createdAt: text("created_at").notNull(),
});

export const accounts = sqliteTable("accounts", {
  id: text("id").primaryKey(),
  portfolioId: text("portfolio_id").notNull(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  institution: text("institution").notNull(),
  currency: text("currency").notNull(),
});

export const accountPermissions = sqliteTable("account_permissions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  accountId: text("account_id").notNull(),
  permissionLevel: text("permission_level").notNull(), // 'view' or 'edit'
});

export const securities = sqliteTable("securities", {
  id: text("id").primaryKey(),
  symbol: text("symbol").notNull(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  currency: text("currency").notNull(),
});

export const transactions = sqliteTable("transactions", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  date: text("date").notNull(),
  type: text("type").notNull(), // 'buy', 'sell', 'dividend', 'deposit', 'withdrawal', 'interest', 'fee', 'Stock Split'
  amount: real("amount").notNull(),
  currency: text("currency").notNull(),
  securityId: text("security_id"),
  shares: real("shares"),
  pricePerShare: real("price_per_share"),
  exchangeRate: real("exchange_rate").default(1.0),
  categoryId: text("category_id"),
  description: text("description"),
  isManual: integer("is_manual", { mode: "boolean" }).notNull().default(false),
  splitRatio: real("split_ratio"),
});

export const holdings = sqliteTable("holdings", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  securityId: text("security_id").notNull(),
  shares: real("shares").notNull(),
  averageCost: real("average_cost").notNull(),
});

export const contributionRecords = sqliteTable("contribution_records", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  year: integer("year").notNull(),
  amount: real("amount").notNull(),
});

export const distributionImports = sqliteTable("distribution_imports", {
  id: text("id").primaryKey(),
  portfolioId: text("portfolio_id").notNull(),
  year: integer("year").notNull(),
  month: integer("month").notNull(),
  amount: real("amount").notNull(),
});

export const expenseCategories = sqliteTable("expense_categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  group: text("group_name").notNull(),
  type: text("type").notNull(),
  isSystem: integer("is_system", { mode: "boolean" }).default(false),
});

export const ledgerTransactions = sqliteTable("ledger_transactions", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  date: text("date").notNull(),
  payee: text("payee").notNull(),
  amount: real("amount").notNull(),
  categoryId: text("category_id"),
  isSplit: integer("is_split", { mode: "boolean" }).notNull().default(false),
  memo: text("memo"),
  tags: text("tags"), // JSON array string
  status: text("status").notNull(),
  transferAccountId: text("transfer_account_id"),
  importId: text("import_id"),
  createdAt: text("created_at").notNull(),
});

export const ledgerSplits = sqliteTable("ledger_splits", {
  id: text("id").primaryKey(),
  transactionId: text("transaction_id").notNull(),
  categoryId: text("category_id").notNull(),
  amount: real("amount").notNull(),
  memo: text("memo"),
});

export const autoCategoryRules = sqliteTable("auto_category_rules", {
  id: text("id").primaryKey(),
  matchField: text("match_field").notNull(),
  matchType: text("match_type").notNull(),
  matchValue: text("match_value").notNull(),
  assignCategoryId: text("assign_category_id").notNull(),
  priority: integer("priority").notNull(),
});

export const priceCache = sqliteTable("price_cache", {
  id: text("id").primaryKey(), // ticker + date
  ticker: text("ticker").notNull(),
  date: text("date").notNull(),
  price: real("price").notNull(),
  currency: text("currency").notNull(),
  fetchedAt: text("fetched_at").notNull(),
});
