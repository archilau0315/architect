-- ============================================
-- 异步视频导出任务表
-- 说明：任务状态/进度落库，前端轮询；导出文件保留 24 小时后自动清理。
-- 兼容：MySQL 5.7+，可重复执行。
-- ============================================

CREATE TABLE IF NOT EXISTS `kbit_video_export_jobs` (
  `job_id` VARCHAR(40) NOT NULL COMMENT '任务ID',
  `owner_key` VARCHAR(64) NOT NULL COMMENT '任务归属（账号或IP+UA摘要）',
  `status` VARCHAR(16) NOT NULL DEFAULT 'queued' COMMENT 'queued/processing/done/failed',
  `progress` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '进度百分比 0-100',
  `total_segments` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '总段数',
  `done_segments` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '已完成段数',
  `watermark` TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否加水印',
  `file_path` VARCHAR(512) DEFAULT NULL COMMENT '成片临时文件路径',
  `file_size` BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '成片大小（字节）',
  `error` VARCHAR(512) DEFAULT NULL COMMENT '失败原因',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`job_id`),
  KEY `idx_owner_created` (`owner_key`, `created_at`),
  KEY `idx_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='异步视频导出任务';
