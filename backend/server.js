require('dotenv').config();
const express = require('express');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const db = require('./db');
const { getPoolStatus, healthCheck } = require('./db');
const inviteRoutes = require('./routes/invite');
const watermarkRoutes = require('./routes/watermark');
const usageRoutes = require('./routes/usage');
const planRoutes = require('./routes/plan');
const uploadRoutes = require('./routes/upload');
const mailService = require('./services/mailService');
const cacheService = require('./services/cacheService');
const { logger, requestLogger, errorLogger, getLogFiles, readLogFile } = require('./services/loggerService');

// 导入控制器
const authController = require('./controllers/authController');
const userController = require('./controllers/userController');
const contentController = require('./controllers/contentController');
const adminController = require('./controllers/adminController');

// 导入错误处理中间件
const { errorHandler, notFound } = require('./middleware/errorHandler');

// 导入监控中间件
const { monitoringMiddleware, setupMonitoringTasks } = require('./middleware/monitoring');

// 导入验证中间件
const {
  validateRequest,
  validateLoginRequest,
  validateConsumePointsRequest,
  validateUserIdParam,
  sqlInjectionProtection,
} = require('./middleware/validation');

// [安全修复] 导入管理员认证中间件
const { verifyAdminToken, requireRole } = require('./middleware/adminAuth');

const app = express();

// favicon.ico 处理（消除 404 警告）
app.get('/favicon.ico', (req, res) => res.status(204).end());

// [安全修复] 关键环境变量启动校验
const criticalEnvCheck = () => {
  const required = ['JWT_SECRET'];
  const missing = required.filter(k => !process.env[k]);
  if (missing.length > 0) {
    console.error(`[FATAL] 缺少关键环境变量: ${missing.join(', ')}`);
    console.error('[FATAL] 管理员登录功能将不可用！');
    // 不退出，但记录警告（允许非管理员功能正常运行）
  } else {
    console.log('[Security] 管理员认证配置校验通过');
  }
};
criticalEnvCheck();

// [安全修复] 管理员登录速率限制（防暴力破解）
const adminLoginAttempts = new Map(); // IP -> { count, lastAttempt }
const ADMIN_LOGIN_MAX_ATTEMPTS = 5;
const ADMIN_LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15分钟
app.use('/api/admin/login', (req, res, next) => {
  const clientIp = req.ip || req.connection.remoteAddress || 'unknown';
  const now = Date.now();
  const attempts = adminLoginAttempts.get(clientIp);
  
  if (attempts && now - attempts.lastAttempt < ADMIN_LOGIN_WINDOW_MS) {
    if (attempts.count >= ADMIN_LOGIN_MAX_ATTEMPTS) {
      const retryAfterSec = Math.ceil((ADMIN_LOGIN_WINDOW_MS - (now - attempts.lastAttempt)) / 1000);
      return res.status(429).json({
        error: 'TOO_MANY_ATTEMPTS',
        message: `登录尝试次数过多，请 ${retryAfterSec} 秒后重试`,
        retryAfter: retryAfterSec
      });
    }
  }
  
  // 记录本次尝试（在响应后更新计数）
  res.on('finish', () => {
    if (res.statusCode === 401 || res.statusCode === 400) {
      const current = adminLoginAttempts.get(clientIp) || { count: 0, lastAttempt: now };
      current.count++;
      current.lastAttempt = now;
      adminLoginAttempts.set(clientIp, current);
    }
  });
  
  next();
});

// [CORS] 由Nginx反向代理层统一处理，后端不再添加CORS头（避免重复）
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// 添加安全验证中间件（顺序很重要）
app.use(requestLogger);           // 首先记录请求日志
app.use(sqlInjectionProtection);  // 然后检查SQL注入
app.use(validateRequest);         // 清理和验证输入
app.use(monitoringMiddleware);    // 添加监控

app.use('/admin', express.static(path.join(__dirname, 'admin')));
app.get('/api/settings', (req, res) => {
  res.json({ success: true, data: {} });
});
app.get('/api/v1/settings', (req, res) => {
  res.json({ success: true, data: {} });
});

app.get('/favicon.ico', (req, res) => res.status(204).end());
app.get('/admin/favicon.ico', (req, res) => res.status(204).end());

app.use('/api/invite', inviteRoutes);
// [下线] 平台代付已取消，充值下单通道关闭（2026-12-28 纯 BYOK）
app.use('/api/payment', (req, res) => res.status(410).json({
  success: false,
  error: 'BYOK_ONLY',
  message: '平台已改为自备 API Key，充值下单通道已关闭'
}));
app.use('/api/watermark', watermarkRoutes);
// [下线] 经典版视频工作台已于 2026-12-24 整体下线，合并导出路由不再挂载
// 表已归档（database/legacy/video_tables_backup_20261224.sql），老请求统一回 410
app.use('/api/video-merge', (req, res) => res.status(410).json({
  success: false,
  error: 'VIDEO_RETIRED',
  message: '经典版视频合并已下线，请使用数字工作室'
}));
app.use('/api/usage', usageRoutes);
// [下线] 内测申请随邀请码审核一起移除（2026-12-28 开放注册）
app.use('/api/beta', (req, res) => res.status(410).json({
  success: false,
  error: 'BETA_RETIRED',
  message: '内测申请已取消，现在可以直接注册使用',
  message_en: 'Beta applications are closed. You can sign up directly now'
}));
app.use('/api/plan', planRoutes);
// ==================== 平台代付通道已下线（2026-12-28 全面 BYOK）====================
// 产品改为「用户自备 API Key」，平台不再代付模型费用：
// 旧的 /api/ph8、/api/ph8-openai（含视频任务）、/api/gateway 一律返回 410，
// 由前端引导用户到「数字工作室」配置自己的密钥。
app.use(['/api/ph8', '/api/ph8-openai', '/api/gateway'], (req, res) => res.status(410).json({
  success: false,
  error: 'BYOK_ONLY',
  message: '平台代付通道已下线，请在数字工作室配置自己的 API Key'
}));

app.use('/api/upload', uploadRoutes);

// 魔法学校（Agnes 试用通道）已于 2026-12-28 彻底下线
// 产品改为纯 BYOK，平台不再提供任何免费/代付模型通道
app.use('/api/agnes', (req, res) => res.status(410).json({
  success: false,
  error: 'MAGIC_SCHOOL_RETIRED',
  message: '魔法学校试用通道已下线，请在数字工作室配置自己的 API Key'
}));

// 搜索路由
const searchRoutes = require('./routes/search');
app.use('/api/search', searchRoutes);

// 图像分析路由
const analyzeRoutes = require('./routes/analyze');
app.use('/api/analyze', analyzeRoutes);

// ==================== Studio 数字工作室（纯 BYOK） ====================
app.use('/api/providers', require('./routes/providers'));
app.use('/api/keys', require('./routes/keys'));
app.use('/api', require('./middleware/rbacResourceGuard').resourceGuard);
app.use('/api/jobs', require('./routes/jobs'));
app.use('/api/studio', require('./routes/studio'));
app.use('/api/gallery', require('./routes/gallery'));
app.use('/api/knowledge', require('./routes/knowledge'));
app.use('/api/design-languages', require('./routes/designLanguage'));
app.use('/api/reference-assets', require('./routes/referenceAssets'));
app.use('/api/agents', require('./routes/agents'));
app.use('/api', require('./routes/runBatches'));
app.use('/api', require('./routes/metricsCheck'));
app.use('/api', require('./routes/deliveryMaintenance'));
app.use('/api/briefs', require('./routes/briefs'));
app.use('/api/deliverables', require('./routes/deliverables'));
app.use('/api/projects', require('./routes/projects'));
app.use('/api/media', require('./routes/media'));
app.use('/api/studio-api', require('./routes/studioApi'));
app.use('/api', require('./routes/consents'));
app.use('/api', require('./routes/designBrief'));
app.use('/api', require('./routes/directions'));
app.use('/api', require('./routes/taskRuns'));
app.use('/api', require('./routes/delivery'));
app.use('/api', require('./routes/sourceGrants'));
app.use('/api/employees', require('./routes/employees'));
app.use('/api/asset-tags', require('./routes/assetTags'));
app.use('/api/artifacts', require('./routes/artifacts'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/quality', require('./routes/quality'));
app.use('/api/review-queue', require('./routes/reviewQueue'));
app.use('/api', require('./routes/rbac'));
// P1 生成产物（图片 / 视频 / PPTX / HTML）静态访问
app.use('/api/upload/studio', express.static(path.join(__dirname, 'uploads', 'studio'), { maxAge: '7d' }));
// 服务重启后把悬挂任务标记为失败，避免长期 running
require('./services/jobRunner').recoverInterruptedJobs();

// 兼容旧路由：/api/ph8/* 仍然可用
// 后续可以逐步迁移到 /api/gateway/ph8/*

// ==================== 用户认证 API ====================

// 用户注册（开放注册：不再需要邀请码）
app.post('/api/auth/register', authController.register);

// 用户登录
app.post('/api/auth/login', validateLoginRequest, authController.login);

// 请求密码重置
app.post('/api/auth/forgot-password', authController.forgotPassword);

// 验证重置令牌
app.get('/api/auth/verify-reset-token', authController.verifyResetToken);

// 重置密码
app.post('/api/auth/reset-password', authController.resetPassword);

// 获取用户信息
app.get('/api/user/info', validateUserIdParam, userController.getUserInfo);

// 获取用户配额（供前端导航栏实时显示积分）
app.get('/api/user/quota', validateUserIdParam, userController.getQuota);

// 消耗积分
app.post('/api/user/consume', validateUserIdParam, validateConsumePointsRequest, userController.consumePoints);

// 更新用户昵称
app.put('/api/user/nickname', userController.updateNickname);

// ==================== 内容注册 API ====================

app.post('/api/content/register', contentController.registerContent);
app.get('/api/content/register', contentController.registerContent);

app.get('/api/content/verify/:contentId', contentController.verifyContent);

// ==================== 下载日志 API ====================

app.post('/api/logs/download', contentController.logDownload);

// ==================== 管理后台 API ====================

// 管理员登录（无需 token 验证）
app.post('/api/admin/login', adminController.login);

// 管理员找回密码（无需 token 验证）
app.post('/api/admin/forgot-password', adminController.forgotPassword);

// 管理员重置密码（无需 token 验证）
app.post('/api/admin/reset-password', adminController.resetPassword);

// [安全修复] 以下所有管理接口均需管理员 JWT 认证
const adminRoutes = express.Router();
adminRoutes.use(verifyAdminToken); // 全局中间件：验证每个请求的 Bearer token

adminRoutes.get('/users', adminController.getUsers);
adminRoutes.get('/users/:id', adminController.getUser);
// 用户自备密钥概览（BYOK 后后台最常看的信息）
adminRoutes.get('/users/:id/keys', adminController.getUserKeys);
// 写接口按角色放行：super 全权；admin 可管用户与审核；operator / viewer 只读
adminRoutes.put('/users/:id', requireRole('super', 'admin'), adminController.updateUser);
adminRoutes.delete('/users/:id', requireRole('super', 'admin'), adminController.deleteUser);
adminRoutes.get('/dashboard', adminController.getDashboard);
adminRoutes.get('/logs', adminController.getLogs);
adminRoutes.get('/logs/users', adminController.getLogUsers);
adminRoutes.get('/configs', adminController.getConfigs);
// 系统配置（含厂商密钥、模型开关）只允许超级管理员改动
adminRoutes.post('/configs', requireRole('super'), adminController.createConfig);
adminRoutes.put('/configs/:key', requireRole('super'), adminController.updateConfig);
adminRoutes.delete('/configs/:key', requireRole('super'), adminController.deleteConfig);
adminRoutes.post('/change-password', adminController.changePassword);
adminRoutes.post('/manual-send-invite', requireRole('super', 'admin'), adminController.manualSendInvite);

app.use('/api/admin', adminRoutes);

// ==================== 定时任务 ====================
// [下线] 每日积分重置任务随积分体系一起移除（2026-12-28 纯 BYOK，无平台额度可重置）

// 启动监控任务
setupMonitoringTasks();

// ==================== 数据库监控 API ====================

// 获取数据库连接池状态
app.get('/api/admin/db-status', async (req, res) => {
  try {
    const status = getPoolStatus();
    const health = await healthCheck();
    res.json({
      success: true,
      data: {
        ...status,
        health,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: '获取数据库状态失败',
      message: error.message,
    });
  }
});

// 数据库健康检查
app.get('/api/health', async (req, res) => {
  try {
    const health = await healthCheck();
    const cacheStats = await cacheService.getStats();
    
    if (health.healthy) {
      res.json({
        success: true,
        status: 'healthy',
        timestamp: new Date().toISOString(),
        cache: cacheStats,
      });
    } else {
      res.status(503).json({
        success: false,
        status: 'unhealthy',
        error: health.error,
        timestamp: new Date().toISOString(),
      });
    }
  } catch (error) {
    res.status(503).json({
      success: false,
      status: 'unhealthy',
      error: error.message,
      timestamp: new Date().toISOString(),
    });
  }
});

// 缓存管理 API
app.get('/api/admin/cache-stats', async (req, res) => {
  try {
    const stats = await cacheService.getStats();
    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: '获取缓存统计失败',
      message: error.message,
    });
  }
});

// 清空缓存
app.post('/api/admin/cache-flush', async (req, res) => {
  try {
    await cacheService.flush();
    res.json({
      success: true,
      message: '缓存已清空',
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: '清空缓存失败',
      message: error.message,
    });
  }
});

// 日志管理 API
app.get('/api/admin/logs', async (req, res) => {
  try {
    const files = getLogFiles();
    res.json({
      success: true,
      data: files,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: '获取日志列表失败',
      message: error.message,
    });
  }
});

// 读取日志内容
app.get('/api/admin/logs/:fileName', async (req, res) => {
  try {
    const { fileName } = req.params;
    const lines = parseInt(req.query.lines) || 100;
    const content = readLogFile(fileName, lines);
    res.json({
      success: true,
      data: content,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: '读取日志失败',
      message: error.message,
    });
  }
});

// 添加错误日志中间件（在错误处理之前）
app.use(errorLogger);

// 添加错误处理中间件
app.use(notFound);
app.use(errorHandler);

// 初始化 Redis 缓存
cacheService.initRedis().then((connected) => {
  if (connected) {
    logger.info('Redis cache initialized');
  } else {
    logger.warn('Redis cache not available, continuing without cache');
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  logger.info(`API Server running on port ${PORT}`);
});
