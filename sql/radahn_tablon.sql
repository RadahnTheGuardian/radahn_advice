/*
radahn_tablon
Copyright (c) 2025 Radahan. All rights reserved.
Licensed under the Radahan Personal Use License. See LICENSE.
You may use/modify on your server, but you may NOT redistribute/sell/transfer.
*/

-- radahn_tablon schema
-- Ejecuta este SQL en tu base de datos (oxmysql).

CREATE TABLE IF NOT EXISTS `radahn_tablon_boards` (
  `id` VARCHAR(64) NOT NULL,
  `label` VARCHAR(96) NOT NULL DEFAULT '',
  `data` JSON NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `radahn_tablon_ads` (
  `board_id` VARCHAR(64) NOT NULL,
  `slot_index` INT NOT NULL,
  `owner_src` INT NOT NULL,
  `author` VARCHAR(128) NOT NULL DEFAULT '',
  `created_at` INT NOT NULL DEFAULT 0,
  `tags` JSON NULL,
  `image_url` VARCHAR(1024) NULL,
  `content_model` JSON NOT NULL,
  PRIMARY KEY (`board_id`, `slot_index`),
  KEY `idx_owner_src` (`owner_src`),
  KEY `idx_created_at` (`created_at`),
  CONSTRAINT `fk_tablon_ads_board` FOREIGN KEY (`board_id`) REFERENCES `radahn_tablon_boards`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Si ya tenías la tabla creada, ejecuta esto una vez:
-- ALTER TABLE `radahn_tablon_ads` MODIFY COLUMN `image_url` VARCHAR(1024) NULL;

CREATE TABLE IF NOT EXISTS `radahn_tablon_permissions` (
  `identifier` VARCHAR(64) NOT NULL,
  `permission` VARCHAR(16) NOT NULL DEFAULT 'allowed',
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`identifier`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
