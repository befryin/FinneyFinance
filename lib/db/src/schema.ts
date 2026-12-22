import { sqliteTable, text, real, integer, index } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull(), // 'admin' or 'standard'
  tokenVersion: integer("token_version").notNull().default(0),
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
  isMultiCurrency: integer("is_multi_currency", { mode: "boolean" }).default(false),
  secondaryCurrency: text("secondary_currency"),
  ownership: text("ownership").default("Individual"),
});

export const accountPermissions = sqliteTable("account_permissions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  accountId: text("account_id").notNull(),
  permissionLevel: text("permission_level").notNull(), // 'view' or 'edit'
}, (table) => [
  index("idx_account_permissions_user_id").on(table.userId),
  index("idx_account_permissions_account_id").on(table.accountId),
]);

export const portfolioPermissions = sqliteTable("portfolio_permissions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  portfolioId: text("portfolio_id").notNull(),
  permissionLevel: text("permission_level").notNull(), // 'view' or 'edit'
}, (table) => [
  index("idx_portfolio_permissions_user_id").on(table.userId),
  index("idx_portfolio_permissions_portfolio_id").on(table.portfolioId),
]);

export const assetCategories = sqliteTable("asset_categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  color: text("color").notNull().default("#3b82f6"),
});

export const securities = sqliteTable("securities", {
  id: text("id").primaryKey(),
  symbol: text("symbol").notNull(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  currency: text("currency").notNull(),
  exchange: text("exchange"), // e.g. NYQ, NMS, TSE
  assetAllocations: text("asset_allocations"), // JSON array of { categoryId: string, weight: number }
  portfolioInfoUrl: text("portfolio_info_url"),
  homepageUrl: text("homepage_url"),
  mer: real("mer"),
  yield: real("yield"),
  summary: text("summary"),
  sectorWeightings: text("sector_weightings"), // JSON array of { sector: string, weight: number }
  geographicWeightings: text("geographic_weightings"), // JSON array of { country: string, weight: number }
});

export const transactions = sqliteTable("transactions", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  date: text("date").notNull(),
  type: text("type").notNull(), // 'buy', 'sell', 'dividend', 'deposit', 'withdrawal', 'interest', 'fee', 'Stock Split', 'currency_conversion'
  amount: real("amount").notNull(),
  currency: text("currency").notNull(),
  targetCurrency: text("target_currency"), // For currency conversions
  targetAmount: real("target_amount"), // For currency conversions
  securityId: text("security_id"),
  shares: real("shares"),
  pricePerShare: real("price_per_share"),
  commission: real("commission"),
  exchangeRate: real("exchange_rate").default(1.0),
  categoryId: text("category_id"),
  description: text("description"),
  isManual: integer("is_manual", { mode: "boolean" }).notNull().default(false),
  splitRatio: real("split_ratio"),
  transferAccountId: text("transfer_account_id"),
  transferTransactionId: text("transfer_transaction_id"),
  status: text("status").notNull().default("cleared"),
}, (table) => [
  index("idx_transactions_account_id").on(table.accountId),
  index("idx_transactions_date").on(table.date),
  index("idx_transactions_security_id").on(table.securityId),
  index("idx_transactions_transfer_account_id").on(table.transferAccountId),
]);

export const holdings = sqliteTable("holdings", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  securityId: text("security_id").notNull(),
  shares: real("shares").notNull(),
  averageCost: real("average_cost").notNull(),
}, (table) => [
  index("idx_holdings_account_id").on(table.accountId),
  index("idx_holdings_security_id").on(table.securityId),
]);

export const contributionRecords = sqliteTable("contribution_records", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  year: integer("year").notNull(),
  type: text("type").notNull().default("RRSP"),
  amount: real("amount").notNull(),
  date: text("date").notNull().default(""),
  beneficiary: text("beneficiary"),
});

export const distributionImports = sqliteTable("distribution_imports", {
  id: text("id").primaryKey(),
  symbol: text("symbol").notNull().default(""),
  exDate: text("ex_date").notNull().default(""),
  payDate: text("pay_date"),
  totalAmount: real("total_amount").notNull().default(0),
  breakdown: text("breakdown"), // JSON string of { dividend, capitalGain, returnOfCapital, foreignIncome, otherIncome }
  status: text("status").notNull().default("pending"),
  importedAt: text("imported_at").notNull().default(""),
  portfolioId: text("portfolio_id"),
  year: integer("year"),
  month: integer("month"),
  amount: real("amount"),
});

export const expenseCategories = sqliteTable("expense_categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  group: text("group_name").notNull(),
  type: text("type").notNull(),
  isSystem: integer("is_system", { mode: "boolean" }).default(false),
  excludeFromExpenses: integer("exclude_from_expenses", { mode: "boolean" }).notNull().default(false),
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
}, (table) => [
  index("idx_ledger_transactions_account_id").on(table.accountId),
  index("idx_ledger_transactions_date").on(table.date),
  index("idx_ledger_transactions_transfer_account_id").on(table.transferAccountId),
]);

export const ledgerSplits = sqliteTable("ledger_splits", {
  id: text("id").primaryKey(),
  transactionId: text("transaction_id").notNull(),
  accountId: text("account_id"),
  categoryId: text("category_id").notNull(),
  amount: real("amount").notNull(),
  memo: text("memo"),
  notes: text("notes"),
}, (table) => [
  index("idx_ledger_splits_transaction_id").on(table.transactionId),
  index("idx_ledger_splits_account_id").on(table.accountId),
]);

export const ledgerRecurringTransactions = sqliteTable("ledger_recurring_transactions", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  payee: text("payee").notNull(),
  amount: real("amount").notNull(),
  categoryId: text("category_id"),
  isSplit: integer("is_split", { mode: "boolean" }).notNull().default(false),
  memo: text("memo"),
  tags: text("tags"),
  transferAccountId: text("transfer_account_id"),
  frequency: text("frequency").notNull(),
  startDate: text("start_date").notNull(),
  nextDueDate: text("next_due_date").notNull(),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
  splits: text("splits"),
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
  id: text("id").primaryKey(), // symbol + date
  symbol: text("symbol").notNull(),
  date: text("date").notNull(),
  price: real("price").notNull(),
  change: real("change").notNull().default(0),
  changePct: real("change_pct").notNull().default(0),
  currency: text("currency").notNull(),
  fetchedAt: text("fetched_at").notNull(),
}, (table) => [
  index("idx_price_cache_symbol").on(table.symbol),
  index("idx_price_cache_date").on(table.date),
]);

export const appSettings = sqliteTable("app_settings", {
  id: text("id").primaryKey(), // We will use a single row with id 'default'
  homeCurrency: text("home_currency").notNull().default("CAD"), // CAD or USD
  yahooFinanceUrl: text("yahoo_finance_url").notNull().default("https://query2.finance.yahoo.com/v8/finance/chart/"),
  stooqUrl: text("stooq_url").notNull().default("https://stooq.com/q/l/"),
  tradingViewWidgetUrl: text("trading_view_widget_url").notNull().default("https://s.tradingview.com/widgetembed/"),
  tradingViewChartUrl: text("trading_view_chart_url").notNull().default("https://www.tradingview.com/chart/"),
  googleFinanceUrl: text("google_finance_url").notNull().default("https://www.google.com/finance/beta/quote/"),
  fmpBaseUrl: text("fmp_base_url").notNull().default("https://financialmodelingprep.com"),
  fmpApiKey: text("fmp_api_key"),
  rssFeeds: text("rss_feeds"), // JSON array of RSS feeds { url, publisher }
  defaultExpenseAccountId: text("default_expense_account_id"),
  menuConfig: text("menu_config"),
  allowedDomains: text("allowed_domains"), // Comma or space separated allowed domains
  bottomBarShortcuts: text("bottom_bar_shortcuts"),
  taxRates: text("tax_rates"), // JSON array of { id, name, rate }
});

export const transactionTypes = sqliteTable("transaction_types", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  cashImpact: text("cash_impact").notNull().default("none"), // 'increase', 'decrease', 'none'
  costBasisImpact: text("cost_basis_impact").notNull().default("none"), // 'increase', 'decrease', 'none'
  sharesImpact: text("shares_impact").notNull().default("none"), // 'increase', 'decrease', 'none'
  isSystem: integer("is_system", { mode: "boolean" }).notNull().default(false),
});

export const cdsTaxBreakdowns = sqliteTable("cds_tax_breakdowns", {
  id: text("id").primaryKey(),
  ticker: text("ticker").notNull(),
  year: integer("year").notNull(),
  method: text("method").notNull(),
  totalDistribution: real("total_distribution").notNull(),
  box21: real("box_21").default(0.0),
  box23: real("box_23").default(0.0),
  box24: real("box_24").default(0.0),
  box25: real("box_25").default(0.0),
  box26: real("box_26").default(0.0),
  box29: real("box_29").default(0.0),
  box30: real("box_30").default(0.0),
  box31: real("box_31").default(0.0),
  box33: real("box_33").default(0.0),
  box34: real("box_34").default(0.0),
  box37: real("box_37").default(0.0),
  box38: real("box_38").default(0.0),
  box39: real("box_39").default(0.0),
  box42: real("box_42").default(0.0),
  box49: real("box_49").default(0.0),
  box50: real("box_50").default(0.0),
  box51: real("box_51").default(0.0),
  filename: text("filename").notNull(),
  pdfPath: text("pdf_path").notNull(),
  fetchedAt: text("fetched_at").notNull(),
});

export const auditTrail = sqliteTable("audit_trail", {
  id: text("id").primaryKey(),
  timestamp: text("timestamp").notNull(),
  userId: text("user_id"),
  username: text("username"),
  action: text("action").notNull(), // 'insert', 'update', 'delete', 'bulk_insert', 'bulk_update', 'bulk_delete'
  tableName: text("table_name").notNull(),
  recordId: text("record_id").notNull(),
  oldData: text("old_data"), // JSON
  newData: text("new_data"), // JSON
}, (table) => [
  index("idx_audit_trail_timestamp").on(table.timestamp),
  index("idx_audit_trail_record_id").on(table.recordId),
  index("idx_audit_trail_table_name").on(table.tableName),
]);

