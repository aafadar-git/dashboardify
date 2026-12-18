ALTER TABLE `dashboards` ADD COLUMN `visibility` text DEFAULT 'private' NOT NULL;
--> statement-breakpoint
UPDATE `dashboards` SET `visibility` = 'sample' WHERE `id` IN (
  SELECT d.id FROM `dashboards` d
  LEFT JOIN `items` i ON i.dashboard_id = d.id
  LEFT JOIN `item_scores` s ON s.item_id = i.id
  GROUP BY d.id
  ORDER BY COUNT(DISTINCT i.id) DESC, COUNT(s.id) DESC, d.id ASC
  LIMIT 3
) AND EXISTS (SELECT 1 FROM `items` WHERE `items`.`dashboard_id` = `dashboards`.`id`);
