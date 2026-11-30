-- ============================================
-- P2 轻量分镜画布：卡片坐标
-- 说明：只给分镜表补两个可空坐标列，空值表示按 order_index 自动排布。
-- 兼容：MySQL 5.7+；重复执行会报列已存在，可忽略。
-- ============================================

ALTER TABLE `kbit_video_scenes`
  ADD COLUMN `canvas_x` INT DEFAULT NULL COMMENT '画布X坐标，空表示自动排布' AFTER `cover_url`,
  ADD COLUMN `canvas_y` INT DEFAULT NULL COMMENT '画布Y坐标，空表示自动排布' AFTER `canvas_x`;
