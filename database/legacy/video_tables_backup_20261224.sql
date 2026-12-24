-- 经典版视频工作台表备份（下线归档） 2026-12-24
SET FOREIGN_KEY_CHECKS = 0;

-- kbit_video_projects：1 行
DROP TABLE IF EXISTS `kbit_video_projects`;
CREATE TABLE `kbit_video_projects` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `user_id` varchar(191) NOT NULL COMMENT '用户ID或邮箱',
  `name` varchar(200) NOT NULL COMMENT '项目名称',
  `outline` text COMMENT '创作主题或脚本大纲',
  `style` varchar(200) DEFAULT NULL COMMENT '整体风格',
  `spec_json` longtext COMMENT '输出规格JSON（分辨率/比例/时长等）',
  `status` enum('active','archived') NOT NULL DEFAULT 'active',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_video_project_user` (`user_id`,`status`,`updated_at`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COMMENT='视频创作项目（P1-B）';
INSERT INTO `kbit_video_projects` (`id`, `user_id`, `name`, `outline`, `style`, `spec_json`, `status`, `created_at`, `updated_at`) VALUES (1, '13', 'trst', NULL, NULL, NULL, 'active', '2026-11-30 08:53:39', '2026-11-30 08:53:39');

-- kbit_video_scenes：6 行
DROP TABLE IF EXISTS `kbit_video_scenes`;
CREATE TABLE `kbit_video_scenes` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint(20) unsigned NOT NULL COMMENT '所属项目ID',
  `user_id` varchar(191) NOT NULL COMMENT '用户ID或邮箱',
  `order_index` int(11) NOT NULL DEFAULT '0' COMMENT '镜头顺序',
  `title` varchar(200) DEFAULT NULL COMMENT '镜头标题',
  `shot_note` text COMMENT '镜头说明',
  `prompt` text COMMENT '提示词',
  `model` varchar(128) DEFAULT NULL COMMENT '模型标识',
  `params_json` longtext COMMENT '模型与参数JSON',
  `estimated_cost` decimal(12,4) NOT NULL DEFAULT '0.0000' COMMENT '预计费用',
  `actual_cost` decimal(12,4) NOT NULL DEFAULT '0.0000' COMMENT '实际费用',
  `status` enum('draft','ready','queued','generating','succeeded','failed','cancelled') NOT NULL DEFAULT 'draft',
  `review_status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  `version` int(10) unsigned NOT NULL DEFAULT '1',
  `task_id` varchar(36) DEFAULT NULL COMMENT '关联视频任务ID',
  `cover_url` text,
  `canvas_x` int(11) DEFAULT NULL COMMENT '画布X坐标，空表示自动排布',
  `canvas_y` int(11) DEFAULT NULL COMMENT '画布Y坐标，空表示自动排布',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_video_scene_project` (`project_id`,`order_index`),
  KEY `idx_video_scene_user` (`user_id`,`status`),
  KEY `idx_video_scene_task` (`task_id`)
) ENGINE=InnoDB AUTO_INCREMENT=10 DEFAULT CHARSET=utf8mb4 COMMENT='视频分镜（P1-B）';
INSERT INTO `kbit_video_scenes` (`id`, `project_id`, `user_id`, `order_index`, `title`, `shot_note`, `prompt`, `model`, `params_json`, `estimated_cost`, `actual_cost`, `status`, `review_status`, `version`, `task_id`, `cover_url`, `canvas_x`, `canvas_y`, `created_at`, `updated_at`) VALUES (4, 1, '13', 0, '镜头 1', NULL, '', 'doubao-seedance-1-0-pro-fast-251015', '{"aspectRatio":"16:9","resolution":"720p","duration":-1,"camerafixed":false,"seed":null}', '0.0000', '0.0000', 'draft', 'pending', 2, NULL, NULL, 0, 50, '2026-11-30 09:10:44', '2026-12-02 03:31:28');
INSERT INTO `kbit_video_scenes` (`id`, `project_id`, `user_id`, `order_index`, `title`, `shot_note`, `prompt`, `model`, `params_json`, `estimated_cost`, `actual_cost`, `status`, `review_status`, `version`, `task_id`, `cover_url`, `canvas_x`, `canvas_y`, `created_at`, `updated_at`) VALUES (5, 1, '13', 2, '镜头 2', NULL, NULL, NULL, NULL, '0.0000', '0.0000', 'draft', 'pending', 1, NULL, NULL, 739, 0, '2026-11-30 09:10:45', '2026-11-30 09:13:05');
INSERT INTO `kbit_video_scenes` (`id`, `project_id`, `user_id`, `order_index`, `title`, `shot_note`, `prompt`, `model`, `params_json`, `estimated_cost`, `actual_cost`, `status`, `review_status`, `version`, `task_id`, `cover_url`, `canvas_x`, `canvas_y`, `created_at`, `updated_at`) VALUES (6, 1, '13', 1, '迷雾初现', '镜头从黑暗逐渐亮起，展示一片被薄雾笼罩的古老森林，缓慢推镜至一棵巨大的古老树木。', 'Cinematic establishing shot, dense fog rolling through an ancient misty forest at dawn, slow push-in towards a massive ancient oak tree, mystical atmosphere, volumetric lighting, high detail, 8k resolution', 'SeeDance-1.5', '{"engine":"SeeDance-1.5","ratio":"16:9","duration":6,"resolution":"1080p"}', '0.7500', '0.0000', 'draft', 'pending', 1, NULL, NULL, 449, 0, '2026-11-30 09:11:39', '2026-11-30 09:16:55');
INSERT INTO `kbit_video_scenes` (`id`, `project_id`, `user_id`, `order_index`, `title`, `shot_note`, `prompt`, `model`, `params_json`, `estimated_cost`, `actual_cost`, `status`, `review_status`, `version`, `task_id`, `cover_url`, `canvas_x`, `canvas_y`, `created_at`, `updated_at`) VALUES (7, 1, '13', 3, '神秘足迹', '低角度特写镜头，跟随一串深陷入泥土中的神秘动物足迹，缓慢横移展示足迹的细节。', 'Low angle close-up, tracking shot following mysterious large animal footprints deeply pressed into wet muddy forest floor, slow horizontal pan, wet texture details, morning light, nature documentary style', 'SeeDance-2.0', '{"engine":"SeeDance-2.0","ratio":"16:9","duration":8,"resolution":"1080p"}', '2.3000', '0.0000', 'draft', 'pending', 1, NULL, NULL, 372, 291, '2026-11-30 09:11:39', '2026-11-30 09:13:26');
INSERT INTO `kbit_video_scenes` (`id`, `project_id`, `user_id`, `order_index`, `title`, `shot_note`, `prompt`, `model`, `params_json`, `estimated_cost`, `actual_cost`, `status`, `review_status`, `version`, `task_id`, `cover_url`, `canvas_x`, `canvas_y`, `created_at`, `updated_at`) VALUES (8, 1, '13', 4, '守护者现身', '中景镜头，一只巨大的雪豹从树林深处缓缓走出，镜头缓慢拉远展示其全貌，背景是宏伟的山脉。', 'Medium shot, majestic snow leopard slowly emerging from the misty forest into a clearing, cinematic camera pull-back to reveal the full animal, grand mountain background, golden hour lighting, ultra realistic fur texture, epic scale', 'doubao-seedance-1-0-pro-fast-251015', '{"aspectRatio":"16:9","resolution":"720p","duration":-1,"camerafixed":false,"seed":null}', '2.3000', '0.0000', 'draft', 'pending', 2, NULL, NULL, 636, 297, '2026-11-30 09:11:39', '2026-11-30 09:15:18');
INSERT INTO `kbit_video_scenes` (`id`, `project_id`, `user_id`, `order_index`, `title`, `shot_note`, `prompt`, `model`, `params_json`, `estimated_cost`, `actual_cost`, `status`, `review_status`, `version`, `task_id`, `cover_url`, `canvas_x`, `canvas_y`, `created_at`, `updated_at`) VALUES (9, 1, '13', 5, '远山呼唤', '大远景镜头，从雪豹的视角望向远方壮丽的雪山，云雾在山脉间翻涌，画面逐渐变白过渡。', 'Extreme wide shot, POV from the snow leopard looking towards majestic snow-capped mountains, dramatic clouds swirling between peaks, epic cinematic scale, bright light flooding the screen, fade to white, breathtaking landscape', 'SeeDance-1.0PF', '{"engine":"SeeDance-1.0PF","ratio":"16:9","duration":10,"resolution":"1080p"}', '0.8000', '0.0000', 'draft', 'pending', 1, NULL, NULL, 913, 282, '2026-11-30 09:11:39', '2026-11-30 09:13:24');

-- kbit_video_scene_assets：0 行
DROP TABLE IF EXISTS `kbit_video_scene_assets`;
CREATE TABLE `kbit_video_scene_assets` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `scene_id` bigint(20) unsigned NOT NULL,
  `asset_id` bigint(20) unsigned NOT NULL,
  `user_id` varchar(191) NOT NULL,
  `role` varchar(50) NOT NULL DEFAULT 'reference' COMMENT '引用角色：reference/character/scene/style',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_video_scene_asset` (`scene_id`,`asset_id`,`role`),
  KEY `idx_video_scene_asset_asset` (`asset_id`),
  KEY `idx_video_scene_asset_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='分镜引用资产关系（P1-B）';

-- kbit_video_tasks：0 行
DROP TABLE IF EXISTS `kbit_video_tasks`;
CREATE TABLE `kbit_video_tasks` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `task_id` char(36) NOT NULL COMMENT '内部任务ID（UUID）',
  `user_id` varchar(191) DEFAULT NULL COMMENT '用户ID或邮箱',
  `client_request_id` varchar(64) DEFAULT NULL COMMENT '客户端请求ID，用于防重复提交',
  `upstream_task_id` varchar(128) DEFAULT NULL COMMENT '上游任务ID',
  `project_id` bigint(20) unsigned DEFAULT NULL COMMENT 'P1-B 项目ID，可为空',
  `storyboard_id` bigint(20) unsigned DEFAULT NULL COMMENT 'P1-B 分镜ID，可为空',
  `conversation_message_id` varchar(128) DEFAULT NULL COMMENT '对话消息关联ID',
  `model` varchar(128) NOT NULL COMMENT '模型标识',
  `prompt` text COMMENT '提示词',
  `params_json` longtext COMMENT '规范化参数JSON',
  `assets_json` longtext COMMENT '素材引用摘要JSON（不存Base64）',
  `status` enum('draft','submitting','queued','running','succeeded','failed','cancel_requested','cancelled') NOT NULL DEFAULT 'draft',
  `progress` tinyint(3) unsigned NOT NULL DEFAULT '0',
  `error_code` varchar(64) DEFAULT NULL,
  `error_message` varchar(512) DEFAULT NULL,
  `retry_count` int(10) unsigned NOT NULL DEFAULT '0',
  `video_ref` varchar(191) DEFAULT NULL,
  `result_url` text,
  `cover_url` text,
  `duration_seconds` int(11) DEFAULT NULL,
  `expires_at` datetime DEFAULT NULL,
  `estimated_cost` decimal(12,4) NOT NULL DEFAULT '0.0000',
  `actual_cost` decimal(12,4) NOT NULL DEFAULT '0.0000',
  `charged_cost` decimal(12,4) NOT NULL DEFAULT '0.0000',
  `settlement_status` enum('pending','settled','failed','skipped') NOT NULL DEFAULT 'pending',
  `usage_log_id` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `completed_at` datetime DEFAULT NULL,
  `state_version` int(10) unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_video_task_id` (`task_id`),
  UNIQUE KEY `uk_video_upstream_task` (`upstream_task_id`),
  UNIQUE KEY `uk_video_client_request` (`user_id`,`client_request_id`),
  KEY `idx_video_user_status` (`user_id`,`status`),
  KEY `idx_video_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='视频任务台账（P1-A）';

-- kbit_video_assets：0 行
DROP TABLE IF EXISTS `kbit_video_assets`;
CREATE TABLE `kbit_video_assets` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `user_id` varchar(191) NOT NULL COMMENT '用户ID或邮箱',
  `project_id` bigint(20) unsigned DEFAULT NULL COMMENT '归属项目ID，NULL 表示用户级资产',
  `asset_type` enum('scene','character','style','reference_image','logo') NOT NULL DEFAULT 'reference_image',
  `name` varchar(200) NOT NULL,
  `storage_ref` varchar(2048) NOT NULL COMMENT '文件或存储引用（禁止 Base64）',
  `mime_type` varchar(100) DEFAULT NULL,
  `size_bytes` bigint(20) unsigned DEFAULT NULL,
  `meta_json` longtext,
  `source` varchar(100) DEFAULT NULL COMMENT '来源',
  `deleted_at` datetime DEFAULT NULL COMMENT '软删除时间，保留引用可追踪性',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_video_asset_user` (`user_id`,`deleted_at`,`asset_type`),
  KEY `idx_video_asset_project` (`project_id`,`deleted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='可复用资产（P1-B）';

-- kbit_video_export_jobs：0 行
DROP TABLE IF EXISTS `kbit_video_export_jobs`;
CREATE TABLE `kbit_video_export_jobs` (
  `job_id` varchar(40) NOT NULL COMMENT '任务ID',
  `owner_key` varchar(64) NOT NULL COMMENT '任务归属（账号或IP+UA摘要）',
  `status` varchar(16) NOT NULL DEFAULT 'queued' COMMENT 'queued/processing/done/failed',
  `stage` varchar(24) NOT NULL DEFAULT 'queued' COMMENT '当前阶段',
  `progress` tinyint(3) unsigned NOT NULL DEFAULT '0' COMMENT '进度百分比 0-100',
  `total_segments` tinyint(3) unsigned NOT NULL DEFAULT '0' COMMENT '总段数',
  `done_segments` tinyint(3) unsigned NOT NULL DEFAULT '0' COMMENT '已完成段数',
  `watermark` tinyint(1) NOT NULL DEFAULT '1' COMMENT '是否加水印',
  `resolution` varchar(12) NOT NULL DEFAULT '720p' COMMENT '导出分辨率',
  `aspect` varchar(8) NOT NULL DEFAULT '16:9' COMMENT '画面比例',
  `bitrate_kbps` smallint(5) unsigned NOT NULL DEFAULT '2500' COMMENT '视频码率 kbps',
  `fps` tinyint(3) unsigned NOT NULL DEFAULT '30' COMMENT '帧率',
  `transition` varchar(12) NOT NULL DEFAULT 'none' COMMENT '转场类型',
  `duration_ms` int(10) unsigned NOT NULL DEFAULT '0' COMMENT '本次执行耗时毫秒',
  `failed_segment` tinyint(3) unsigned DEFAULT NULL COMMENT '失败段号(从1开始)',
  `error_stage` varchar(24) DEFAULT NULL COMMENT '失败阶段',
  `error_type` varchar(12) DEFAULT NULL COMMENT '失败类型 source/system',
  `bgm_path` varchar(512) DEFAULT NULL COMMENT '背景音乐文件路径',
  `bgm_name` varchar(128) DEFAULT NULL COMMENT '背景音乐显示名',
  `bgm_volume` tinyint(3) unsigned NOT NULL DEFAULT '0' COMMENT '背景音乐音量百分比',
  `urls_json` mediumtext COMMENT '源地址JSON',
  `retry_count` tinyint(3) unsigned NOT NULL DEFAULT '0' COMMENT '重启自动重试次数',
  `file_path` varchar(512) DEFAULT NULL COMMENT '成片临时文件路径',
  `file_size` bigint(20) unsigned NOT NULL DEFAULT '0' COMMENT '成片大小（字节）',
  `error` varchar(512) DEFAULT NULL COMMENT '失败原因',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `subtitle_path` varchar(512) DEFAULT NULL COMMENT '字幕文件路径',
  `subtitle_name` varchar(128) DEFAULT NULL COMMENT '字幕显示名',
  `cover_path` varchar(512) DEFAULT NULL COMMENT '封面图片路径',
  `cover_source` varchar(12) NOT NULL DEFAULT 'auto' COMMENT '封面来源 auto/upload',
  `intro_path` varchar(512) DEFAULT NULL COMMENT '片头视频路径',
  `intro_name` varchar(128) DEFAULT NULL COMMENT '片头显示名',
  `outro_path` varchar(512) DEFAULT NULL COMMENT '片尾视频路径',
  `outro_name` varchar(128) DEFAULT NULL COMMENT '片尾显示名',
  PRIMARY KEY (`job_id`),
  KEY `idx_owner_created` (`owner_key`,`created_at`),
  KEY `idx_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='异步视频导出任务';

SET FOREIGN_KEY_CHECKS = 1;
