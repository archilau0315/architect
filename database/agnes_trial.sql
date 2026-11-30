-- Agnes 试用通道每日额度表
-- 执行环境：MySQL 5.7+
CREATE TABLE IF NOT EXISTS `kbit_trial_quotas` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NOT NULL COMMENT '用户ID或邮箱',
  `quota_date` DATE NOT NULL COMMENT '额度日期',
  `image_count` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '当日已用图片张数',
  `video_seconds` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '当日已用视频秒数',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_user_date` (`user_id`, `quota_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 用量日志新增试用特征值（保留试用与正式生成的可区分性）
ALTER TABLE `kbit_usage_logs`
  MODIFY COLUMN `feature` ENUM('image_gen','video_gen','chat','image_analyze','prompt_enhance','trial_image','trial_video')
  NOT NULL COMMENT '使用功能';
