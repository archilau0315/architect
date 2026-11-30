-- ============================================
-- 异步视频导出任务表
-- 说明：任务状态/进度落库，前端轮询；导出文件保留 24 小时后自动清理。
-- 兼容：MySQL 5.7+，可重复执行。
-- ============================================

CREATE TABLE IF NOT EXISTS `kbit_video_export_jobs` (
  `job_id` VARCHAR(40) NOT NULL COMMENT '任务ID',
  `owner_key` VARCHAR(64) NOT NULL COMMENT '任务归属（账号或IP+UA摘要）',
  `status` VARCHAR(16) NOT NULL DEFAULT 'queued' COMMENT 'queued/processing/done/failed/cancelled',
  `stage` VARCHAR(24) NOT NULL DEFAULT 'queued' COMMENT 'queued/downloading/transcoding/merging/watermarking/done/failed/cancelled',
  `progress` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '进度百分比 0-100',
  `total_segments` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '总段数',
  `done_segments` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '已完成段数',
  `watermark` TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否加水印',
  `urls_json` MEDIUMTEXT DEFAULT NULL COMMENT '源地址JSON，用于重启恢复与重试',
  `retry_count` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '重启自动重试次数',
  `file_path` VARCHAR(512) DEFAULT NULL COMMENT '成片临时文件路径',
  `file_size` BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '成片大小（字节）',
  `error` VARCHAR(512) DEFAULT NULL COMMENT '失败原因',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`job_id`),
  KEY `idx_owner_created` (`owner_key`, `created_at`),
  KEY `idx_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='异步视频导出任务';

-- 已有表增量升级（可重复执行）
SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `stage` VARCHAR(24) NOT NULL DEFAULT ''queued'' COMMENT ''当前阶段'' AFTER `status`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'stage');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `urls_json` MEDIUMTEXT DEFAULT NULL COMMENT ''源地址JSON'' AFTER `watermark`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'urls_json');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `retry_count` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT ''重启自动重试次数'' AFTER `urls_json`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'retry_count');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 导出规格（P1）：分辨率 / 画面比例 / 码率 / 帧率
SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `resolution` VARCHAR(12) NOT NULL DEFAULT ''720p'' COMMENT ''导出分辨率'' AFTER `watermark`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'resolution');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `aspect` VARCHAR(8) NOT NULL DEFAULT ''16:9'' COMMENT ''画面比例'' AFTER `resolution`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'aspect');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `bitrate_kbps` SMALLINT UNSIGNED NOT NULL DEFAULT 2500 COMMENT ''视频码率 kbps'' AFTER `aspect`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'bitrate_kbps');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `fps` TINYINT UNSIGNED NOT NULL DEFAULT 30 COMMENT ''帧率'' AFTER `bitrate_kbps`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'fps');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 转场（P1-2）：none 直接拼接 / fade 淡入淡出 / dissolve 叠化
SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `transition` VARCHAR(12) NOT NULL DEFAULT ''none'' COMMENT ''转场类型'' AFTER `fps`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'transition');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 字幕（P1-2）：上传的 SRT 文件路径与显示名
SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `subtitle_path` VARCHAR(512) DEFAULT NULL COMMENT ''字幕文件路径''',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'subtitle_path');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `subtitle_name` VARCHAR(128) DEFAULT NULL COMMENT ''字幕显示名''',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'subtitle_name');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 监控与告警（P1-5）：任务耗时、失败段号、失败阶段
SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `duration_ms` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT ''本次执行耗时毫秒'' AFTER `fps`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'duration_ms');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `failed_segment` TINYINT UNSIGNED DEFAULT NULL COMMENT ''失败段号(从1开始)'' AFTER `duration_ms`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'failed_segment');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `error_stage` VARCHAR(24) DEFAULT NULL COMMENT ''失败阶段'' AFTER `failed_segment`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'error_stage');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `error_type` VARCHAR(12) DEFAULT NULL COMMENT ''失败类型 source/system'' AFTER `error_stage`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'error_type');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 背景音乐（P1-2）：用户上传的音乐文件、显示名与音量百分比
SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `bgm_path` VARCHAR(512) DEFAULT NULL COMMENT ''背景音乐文件路径'' AFTER `error_type`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'bgm_path');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `bgm_name` VARCHAR(128) DEFAULT NULL COMMENT ''背景音乐显示名'' AFTER `bgm_path`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'bgm_name');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `bgm_volume` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT ''背景音乐音量百分比'' AFTER `bgm_name`',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'bgm_volume');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 封面（P1-2）：生成后的封面路径与来源（auto 自动首帧 / upload 用户上传）
SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `cover_path` VARCHAR(512) DEFAULT NULL COMMENT ''封面图片路径''',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'cover_path');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `cover_source` VARCHAR(12) NOT NULL DEFAULT ''auto'' COMMENT ''封面来源 auto/upload''',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'cover_source');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 片头片尾（P1-2）：用户上传的视频路径与显示名
SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `intro_path` VARCHAR(512) DEFAULT NULL COMMENT ''片头视频路径''',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'intro_path');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `intro_name` VARCHAR(128) DEFAULT NULL COMMENT ''片头显示名''',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'intro_name');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `outro_path` VARCHAR(512) DEFAULT NULL COMMENT ''片尾视频路径''',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'outro_path');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `kbit_video_export_jobs` ADD COLUMN `outro_name` VARCHAR(128) DEFAULT NULL COMMENT ''片尾显示名''',
  'SELECT 1')
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_video_export_jobs' AND COLUMN_NAME = 'outro_name');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
