ALTER TABLE `users` ADD `token_version` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `contribution_records` ADD `type` text DEFAULT 'RRSP' NOT NULL;
--> statement-breakpoint
ALTER TABLE `contribution_records` ADD `date` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `contribution_records` ADD `beneficiary` text;
--> statement-breakpoint
CREATE TABLE `distribution_imports_new` (
	`id` text PRIMARY KEY NOT NULL,
	`symbol` text DEFAULT '' NOT NULL,
	`ex_date` text DEFAULT '' NOT NULL,
	`pay_date` text,
	`total_amount` real DEFAULT 0 NOT NULL,
	`breakdown` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`imported_at` text DEFAULT '' NOT NULL,
	`portfolio_id` text,
	`year` integer,
	`month` integer,
	`amount` real
);
--> statement-breakpoint
INSERT INTO `distribution_imports_new` (`id`, `portfolio_id`, `year`, `month`, `amount`, `total_amount`)
SELECT `id`, `portfolio_id`, `year`, `month`, `amount`, COALESCE(`amount`, 0) FROM `distribution_imports`;
--> statement-breakpoint
DROP TABLE `distribution_imports`;
--> statement-breakpoint
ALTER TABLE `distribution_imports_new` RENAME TO `distribution_imports`;
