-- P0 4.4 / 4.5 数据库增量脚本（可审查、可回滚）
-- 1) 为视频按任务幂等结算增加结算标记
-- 2) 使用日志新增 video_download 类型，让下载行为与生成次数分开统计
-- 适用：MySQL 5.7+ / 8.0
-- 回滚：
--   ALTER TABLE `kbit_usage_logs` DROP COLUMN `settlement_status`, DROP COLUMN `settled_at`;
--   UPDATE `kbit_usage_logs` SET `feature`='video_gen' WHERE `feature`='video_download';
--   ALTER TABLE `kbit_usage_logs` MODIFY COLUMN `feature`
--     ENUM('image_gen','video_gen','chat','image_analyze','prompt_enhance','trial_image','trial_video') NOT NULL COMMENT '使用功能';

ALTER TABLE `kbit_usage_logs`
  ADD COLUMN `settled_at` DATETIME DEFAULT NULL COMMENT '视频计费结算完成时间（幂等标记）' AFTER `actual_cost`,
  ADD COLUMN `settlement_status` VARCHAR(20) DEFAULT NULL COMMENT '视频计费结算状态' AFTER `settled_at`,
  MODIFY COLUMN `feature`
    ENUM('image_gen','video_gen','chat','image_analyze','prompt_enhance','trial_image','trial_video','video_download')
    NOT NULL COMMENT '使用功能';
