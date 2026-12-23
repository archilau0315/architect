-- 密钥用量告警的投递记录表（keyAlertNotifier 写入，可重复执行）
-- 说明：代码里对 ER_NO_SUCH_TABLE 做了静默降级，缺表不会报错，只是投递日志不落库
CREATE TABLE IF NOT EXISTS `kbit_key_alert_deliveries` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `alert_id` BIGINT UNSIGNED NOT NULL COMMENT '告警记录 id（kbit_key_alerts.id）',
  `user_id` INT UNSIGNED NOT NULL COMMENT '用户 id',
  `channel` VARCHAR(32) NOT NULL COMMENT '投递渠道：inapp / email / webhook',
  `ok` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否投递成功',
  `status_code` INT DEFAULT NULL COMMENT '下游返回码',
  `error` VARCHAR(500) DEFAULT NULL COMMENT '失败原因（截断 500 字）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_alert` (`alert_id`),
  KEY `idx_user_time` (`user_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='密钥告警投递记录';
