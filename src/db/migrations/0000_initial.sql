CREATE TABLE `derived_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`pattern` text NOT NULL,
	`category` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `derived_rules_pattern_unique` ON `derived_rules` (`pattern`);--> statement-breakpoint
CREATE TABLE `exchange_rates` (
	`date` text PRIMARY KEY NOT NULL,
	`ars_per_usd` real NOT NULL
);
--> statement-breakpoint
CREATE TABLE `manual_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`description` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`currency` text NOT NULL,
	`amount_usd_cents` integer NOT NULL,
	`exchange_rate` real NOT NULL,
	`kind` text NOT NULL,
	`category` text,
	`expected_source` text,
	`reconciled_transaction_id` integer,
	FOREIGN KEY (`reconciled_transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `manual_entries_reconciled_transaction_unique` ON `manual_entries` (`reconciled_transaction_id`);--> statement-breakpoint
CREATE TABLE `reconciliation_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`manual_entry_id` integer NOT NULL,
	`transaction_id` integer NOT NULL,
	`action` text NOT NULL,
	`actor` text NOT NULL,
	`reason` text NOT NULL,
	`pair_fingerprint` text NOT NULL,
	`category_changed` integer DEFAULT false NOT NULL,
	`previous_category` text,
	`previous_category_source` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `reconciliation_events_pair` ON `reconciliation_events` (`manual_entry_id`,`transaction_id`,`id`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`purchase_date` text,
	`description` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`currency` text NOT NULL,
	`amount_usd_cents` integer NOT NULL,
	`exchange_rate` real NOT NULL,
	`source` text NOT NULL,
	`external_id` text NOT NULL,
	`kind` text NOT NULL,
	`category` text,
	`category_source` text,
	`cardholder` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transactions_source_external_id_unique` ON `transactions` (`source`,`external_id`);--> statement-breakpoint
CREATE INDEX `transactions_date` ON `transactions` (`date`);