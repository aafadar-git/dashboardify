ALTER TABLE `dashboards` ADD COLUMN `auto_fill_enabled` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `dashboards` ADD COLUMN `has_auto_filled` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `dashboards` ADD COLUMN `dig_kind` text DEFAULT 'sources' NOT NULL;
--> statement-breakpoint
ALTER TABLE `dashboards` ADD COLUMN `dig_label` text DEFAULT 'Sources' NOT NULL;
--> statement-breakpoint
ALTER TABLE `items` ADD COLUMN `dig_status` text DEFAULT 'idle' NOT NULL;
--> statement-breakpoint
ALTER TABLE `items` ADD COLUMN `dig_checked_at` integer;
--> statement-breakpoint
ALTER TABLE `items` ADD COLUMN `dig_error` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `contacts` ADD COLUMN `verified` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `contacts` ADD COLUMN `source_url` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `contacts` ADD COLUMN `origin` text DEFAULT 'manual' NOT NULL;
--> statement-breakpoint
CREATE TABLE `enrichments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`kind` text DEFAULT 'sources' NOT NULL,
	`title` text NOT NULL,
	`subtitle` text DEFAULT '' NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`url` text DEFAULT '' NOT NULL,
	`meta` text DEFAULT '' NOT NULL,
	`verified` integer DEFAULT 0 NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
UPDATE `dashboards` SET `dig_kind` = CASE
  WHEN `category` IN ('Job search', 'Companies to watch', 'Clients & prospects') THEN 'contacts'
  WHEN `category` = 'Products & prices' THEN 'offers'
  WHEN `category` = 'Places to go' THEN 'practicals'
  WHEN `category` = 'Learning & courses' THEN 'provider'
  ELSE 'sources' END,
`dig_label` = CASE
  WHEN `category` IN ('Job search', 'Companies to watch', 'Clients & prospects') THEN 'Contacts'
  WHEN `category` = 'Products & prices' THEN 'Offers'
  WHEN `category` = 'Places to go' THEN 'Practicals'
  WHEN `category` = 'Learning & courses' THEN 'Provider detail'
  ELSE 'Sources' END,
`has_auto_filled` = 1 WHERE EXISTS (SELECT 1 FROM `items` WHERE `items`.`dashboard_id` = `dashboards`.`id`);
