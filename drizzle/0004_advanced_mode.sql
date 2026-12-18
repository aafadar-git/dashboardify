ALTER TABLE `dashboards` ADD COLUMN `advanced_enabled` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `contacts` ADD COLUMN `confidence` text DEFAULT 'medium' NOT NULL;
--> statement-breakpoint
ALTER TABLE `enrichments` ADD COLUMN `confidence` text DEFAULT 'medium' NOT NULL;
--> statement-breakpoint
CREATE TABLE `signal_weight_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`dashboard_id` integer NOT NULL,
	`signal_id` integer NOT NULL,
	`signal_name` text DEFAULT '' NOT NULL,
	`old_weight` integer DEFAULT 0 NOT NULL,
	`new_weight` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`dashboard_id`) REFERENCES `dashboards`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `review_queue` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`dashboard_id` integer NOT NULL,
	`item_id` integer NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`dashboard_id`) REFERENCES `dashboards`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
UPDATE `enrichments` SET `confidence` = CASE WHEN `verified` = 1 THEN 'high' ELSE 'medium' END;
--> statement-breakpoint
UPDATE `contacts` SET `confidence` = CASE WHEN `verified` = 1 THEN 'high' ELSE 'medium' END;
