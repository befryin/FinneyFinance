CREATE TABLE `account_permissions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`permission_level` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`institution` text NOT NULL,
	`currency` text NOT NULL,
	`is_multi_currency` integer DEFAULT false,
	`secondary_currency` text,
	`ownership` text DEFAULT 'Individual'
);
--> statement-breakpoint
CREATE TABLE `app_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`home_currency` text DEFAULT 'CAD' NOT NULL,
	`yahoo_finance_url` text DEFAULT 'https://query2.finance.yahoo.com/v8/finance/chart/' NOT NULL,
	`stooq_url` text DEFAULT 'https://stooq.com/q/l/' NOT NULL,
	`trading_view_widget_url` text DEFAULT 'https://s.tradingview.com/widgetembed/' NOT NULL,
	`trading_view_chart_url` text DEFAULT 'https://www.tradingview.com/chart/' NOT NULL,
	`google_finance_url` text DEFAULT 'https://www.google.com/finance/beta/quote/' NOT NULL,
	`fmp_base_url` text DEFAULT 'https://financialmodelingprep.com' NOT NULL,
	`fmp_api_key` text,
	`rss_feeds` text,
	`default_expense_account_id` text,
	`menu_config` text,
	`allowed_domains` text
);
--> statement-breakpoint
CREATE TABLE `asset_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`color` text DEFAULT '#3b82f6' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `audit_trail` (
	`id` text PRIMARY KEY NOT NULL,
	`timestamp` text NOT NULL,
	`user_id` text,
	`username` text,
	`action` text NOT NULL,
	`table_name` text NOT NULL,
	`record_id` text NOT NULL,
	`old_data` text,
	`new_data` text
);
--> statement-breakpoint
CREATE TABLE `auto_category_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`match_field` text NOT NULL,
	`match_type` text NOT NULL,
	`match_value` text NOT NULL,
	`assign_category_id` text NOT NULL,
	`priority` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `cds_tax_breakdowns` (
	`id` text PRIMARY KEY NOT NULL,
	`ticker` text NOT NULL,
	`year` integer NOT NULL,
	`method` text NOT NULL,
	`total_distribution` real NOT NULL,
	`box_21` real DEFAULT 0,
	`box_23` real DEFAULT 0,
	`box_24` real DEFAULT 0,
	`box_25` real DEFAULT 0,
	`box_26` real DEFAULT 0,
	`box_29` real DEFAULT 0,
	`box_30` real DEFAULT 0,
	`box_31` real DEFAULT 0,
	`box_33` real DEFAULT 0,
	`box_34` real DEFAULT 0,
	`box_37` real DEFAULT 0,
	`box_38` real DEFAULT 0,
	`box_39` real DEFAULT 0,
	`box_42` real DEFAULT 0,
	`box_49` real DEFAULT 0,
	`box_50` real DEFAULT 0,
	`box_51` real DEFAULT 0,
	`filename` text NOT NULL,
	`pdf_path` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `contribution_records` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`year` integer NOT NULL,
	`amount` real NOT NULL
);
--> statement-breakpoint
CREATE TABLE `distribution_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`year` integer NOT NULL,
	`month` integer NOT NULL,
	`amount` real NOT NULL
);
--> statement-breakpoint
CREATE TABLE `expense_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`group_name` text NOT NULL,
	`type` text NOT NULL,
	`is_system` integer DEFAULT false,
	`exclude_from_expenses` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `holdings` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`security_id` text NOT NULL,
	`shares` real NOT NULL,
	`average_cost` real NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ledger_recurring_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`payee` text NOT NULL,
	`amount` real NOT NULL,
	`category_id` text,
	`is_split` integer DEFAULT false NOT NULL,
	`memo` text,
	`tags` text,
	`transfer_account_id` text,
	`frequency` text NOT NULL,
	`start_date` text NOT NULL,
	`next_due_date` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`splits` text
);
--> statement-breakpoint
CREATE TABLE `ledger_splits` (
	`id` text PRIMARY KEY NOT NULL,
	`transaction_id` text NOT NULL,
	`account_id` text,
	`category_id` text NOT NULL,
	`amount` real NOT NULL,
	`memo` text,
	`notes` text
);
--> statement-breakpoint
CREATE TABLE `ledger_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`date` text NOT NULL,
	`payee` text NOT NULL,
	`amount` real NOT NULL,
	`category_id` text,
	`is_split` integer DEFAULT false NOT NULL,
	`memo` text,
	`tags` text,
	`status` text NOT NULL,
	`transfer_account_id` text,
	`import_id` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `portfolio_permissions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`portfolio_id` text NOT NULL,
	`permission_level` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `portfolios` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`base_currency` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `price_cache` (
	`id` text PRIMARY KEY NOT NULL,
	`symbol` text NOT NULL,
	`date` text NOT NULL,
	`price` real NOT NULL,
	`change` real DEFAULT 0 NOT NULL,
	`change_pct` real DEFAULT 0 NOT NULL,
	`currency` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `securities` (
	`id` text PRIMARY KEY NOT NULL,
	`symbol` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`currency` text NOT NULL,
	`exchange` text,
	`asset_allocations` text,
	`portfolio_info_url` text,
	`homepage_url` text,
	`mer` real,
	`yield` real,
	`summary` text,
	`sector_weightings` text,
	`geographic_weightings` text
);
--> statement-breakpoint
CREATE TABLE `transaction_types` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`cash_impact` text DEFAULT 'none' NOT NULL,
	`cost_basis_impact` text DEFAULT 'none' NOT NULL,
	`shares_impact` text DEFAULT 'none' NOT NULL,
	`is_system` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transaction_types_name_unique` ON `transaction_types` (`name`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`date` text NOT NULL,
	`type` text NOT NULL,
	`amount` real NOT NULL,
	`currency` text NOT NULL,
	`target_currency` text,
	`target_amount` real,
	`security_id` text,
	`shares` real,
	`price_per_share` real,
	`commission` real,
	`exchange_rate` real DEFAULT 1,
	`category_id` text,
	`description` text,
	`is_manual` integer DEFAULT false NOT NULL,
	`split_ratio` real,
	`transfer_account_id` text,
	`transfer_transaction_id` text,
	`status` text DEFAULT 'cleared' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);