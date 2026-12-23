require('dotenv').config();
const express = require('express');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const db = require('./db');
const { getPoolStatus, healthCheck } = require('./db');
const inviteRoutes = require('./routes/invite');
const watermarkRoutes = require('./routes/watermark');
const usageRoutes = require('./routes/usage');
const betaRoutes = require('./routes/beta');
const ph8Routes = require('./routes/ph8');
const planRoutes = require('./routes/plan');
const ph8BalanceRoutes = require('./routes/ph8Balance');
const gatewayRoutes = require('./routes/gateway');
const uploadRoutes = require('./routes/upload');
const agnesRoutes = require('./routes/agnes');
const ph8TokenService = require('./services/ph8TokenService');
const mailService = require('./services/mailService');
const cacheService = require('./services/cacheService');
const { logger, requestLogger, errorLogger, getLogFiles, readLogFile } = require('./services/loggerService');
const { legacyEgressGuard } = require('./middleware/legacyEgressGuard');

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
const { verifyAdminToken } = require('./middleware/adminAuth');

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
const paymentRoutes = require('./routes/payment');
app.use('/api/payment', paymentRoutes);
app.use('/api/watermark', watermarkRoutes);
app.use('/api/video-merge', require('./routes/videoMerge'));
app.use('/api/usage', usageRoutes);
app.use('/api/beta', betaRoutes);
app.use('/api/plan', planRoutes);
// PH8 余额路由必须在 ph8Routes 之前加载，避免被通配符路由捕获
app.use('/api/ph8', ph8BalanceRoutes);
// P1-A 视频任务查询路由必须先于通用 /api/ph8 路由，避免 /videos/:id 抢占路径
const videoTaskRoutes = require('./routes/videoTasks');
app.use('/api/ph8/video-tasks', legacyEgressGuard, videoTaskRoutes);
app.use('/api/ph8-openai/video-tasks', legacyEgressGuard, videoTaskRoutes);
// P1-B 项目/分镜/资产路由同样必须先于通用 /api/ph8 加载
const videoProjectRoutes = require('./routes/videoProjects');
const videoAssetRoutes = require('./routes/videoAssets');
app.use('/api/ph8/video-projects', legacyEgressGuard, videoProjectRoutes);
app.use('/api/ph8-openai/video-projects', legacyEgressGuard, videoProjectRoutes);
app.use('/api/ph8/video-assets', legacyEgressGuard, videoAssetRoutes);
app.use('/api/ph8-openai/video-assets', legacyEgressGuard, videoAssetRoutes);
// 收费视频模型付费门槛：非充值用户一律拒绝（魔法学校试用视频不受影响）
const videoPaidOnly = require('./middleware/videoPaidOnly');
app.use('/api/ph8/openai/v1', legacyEgressGuard, videoPaidOnly);
app.use('/api/ph8', legacyEgressGuard, videoPaidOnly);
app.use('/api/ph8-openai', legacyEgressGuard, videoPaidOnly);

// [修复] /api/ph8/openai/v1 专用挂载必须在通用 /api/ph8 之前，
// 确保 images/generations 等专用路由优先命中，而不是被通配符 /* 拦截
app.use('/api/ph8/openai/v1', legacyEgressGuard, ph8Routes);
app.use('/api/ph8', legacyEgressGuard, ph8Routes);
// [修复] 前端视频轮询请求可能使用以下路径格式：
// 格式: /api/ph8-openai/* (旧版前端代码或 vite.config.ts 代理配置)
app.use('/api/ph8-openai', legacyEgressGuard, ph8Routes);

// 通用网关路由（支持多网关）
// 新格式: /api/gateway/:gatewayKey/*
// 示例: /api/gateway/ph8/chat/completions
app.use('/api/gateway', legacyEgressGuard, gatewayRoutes);
app.use('/api/upload', uploadRoutes);

// 搜索路由
const searchRoutes = require('./routes/search');
app.use('/api/search', legacyEgressGuard, searchRoutes);

// 图像分析路由
const analyzeRoutes = require('./routes/analyze');
app.use('/api/analyze', legacyEgressGuard, analyzeRoutes);

// Agnes 学习试用通道（功能开关默认关闭）
app.use('/api/agnes', legacyEgressGuard, agnesRoutes);

// ==================== Studio 数字工作室（纯 BYOK，P0） ====================
// 厂商注册表 / 用户密钥 / 统一任务 / 项目与画布快照
app.use('/api/providers', require('./routes/providers'));
app.use('/api/keys', require('./routes/keys'));
app.use('/api', require('./middleware/rbacResourceGuard').resourceGuard);
app.use('/api/jobs', require('./routes/jobs'));
app.use('/api/studio', require('./routes/studio'));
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

// 用户登录
app.post('/api/auth/login', validateLoginRequest, authController.login);

// 用户注册（无需邀请码）
app.post('/api/auth/register', authController.register);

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
adminRoutes.put('/users/:id', adminController.updateUser);
adminRoutes.delete('/users/:id', adminController.deleteUser);
adminRoutes.get('/dashboard', adminController.getDashboard);
adminRoutes.get('/logs', adminController.getLogs);
adminRoutes.get('/logs/users', adminController.getLogUsers);
adminRoutes.get('/configs', adminController.getConfigs);
adminRoutes.post('/configs', adminController.createConfig);
adminRoutes.put('/configs/:key', adminController.updateConfig);
adminRoutes.delete('/configs/:key', adminController.deleteConfig);
adminRoutes.get('/beta-requests', adminController.getBetaRequests);
adminRoutes.post('/beta-requests/:id/approve', adminController.approveBetaRequest);
adminRoutes.post('/beta-requests/:id/reject', adminController.rejectBetaRequest);
adminRoutes.post('/change-password', adminController.changePassword);
adminRoutes.post('/manual-send-invite', adminController.manualSendInvite);

adminRoutes.get('/payment-orders', async (req, res) => {
  try {
    const status = req.query.status || 'pending';
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (page - 1) * limit;

    let whereClause = '1=1';
    const params = [];
    if (status !== 'all') {
      whereClause += ' AND status = ?';
      params.push(status);
    }

    const [orders] = await db.query(
      `SELECT * FROM kbit_payment_orders WHERE ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    const [countResult] = await db.query(
      `SELECT COUNT(*) AS total FROM kbit_payment_orders WHERE ${whereClause}`,
      params
    );

    res.json({ success: true, data: { orders, total: countResult[0].total, page, limit } });
  } catch (err) {
    console.error('[Admin] 查询支付订单失败:', err.message);
    res.status(500).json({ success: false, error: '查询失败' });
  }
});

adminRoutes.post('/payment-orders/:id/verify', async (req, res) => {
  try {
    const { id } = req.params;
    const { adminNote } = req.body;
    const adminId = req.admin.id;

    const [orders] = await db.query(
      `SELECT * FROM kbit_payment_orders WHERE id = ? AND status = 'pending'`,
      [id]
    );
    if (orders.length === 0) {
      return res.status(404).json({ success: false, error: '订单不存在或已处理' });
    }

    const order = orders[0];

    await db.query(
      `UPDATE kbit_payment_orders SET status = 'verified', verified_by = ?, verified_at = NOW(), admin_note = ? WHERE id = ?`,
      [adminId, adminNote || null, id]
    );

    const rechargeResult = await ph8TokenService.rechargeBalance(order.user_id, order.points);

    if (!rechargeResult) {
      await db.query(
        `UPDATE kbit_payment_orders SET admin_note = ? WHERE id = ?`,
        [`[警告] 积分充值失败，需手动处理。原备注: ${adminNote || ''}`, id]
      );
      return res.json({ success: false, error: '订单已审核但积分充值失败，请手动处理' });
    }

    res.json({ success: true, message: `已审核通过，${order.points} 积分已到账` });
  } catch (err) {
    console.error('[Admin] 审核支付订单失败:', err.message);
    res.status(500).json({ success: false, error: '审核失败' });
  }
});

adminRoutes.post('/payment-orders/:id/reject', async (req, res) => {
  try {
    const { id } = req.params;
    const { adminNote } = req.body;
    const adminId = req.admin.id;

    const [orders] = await db.query(
      `SELECT * FROM kbit_payment_orders WHERE id = ? AND status = 'pending'`,
      [id]
    );
    if (orders.length === 0) {
      return res.status(404).json({ success: false, error: '订单不存在或已处理' });
    }

    await db.query(
      `UPDATE kbit_payment_orders SET status = 'rejected', verified_by = ?, verified_at = NOW(), admin_note = ? WHERE id = ?`,
      [adminId, adminNote || '审核未通过', id]
    );

    res.json({ success: true, message: '已拒绝该订单' });
  } catch (err) {
    console.error('[Admin] 拒绝支付订单失败:', err.message);
    res.status(500).json({ success: false, error: '操作失败' });
  }
});

app.use('/api/admin', adminRoutes);

// ==================== 定时任务：每日重置 ====================
// 每天凌晨 0:00 重置每日使用计数
function scheduleDailyReset() {
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(0, 0, 0, 0);
  
  const msUntilMidnight = tomorrow - now;
  
  console.log(`[定时任务] 下次每日重置将在 ${Math.round(msUntilMidnight / 1000 / 60)} 分钟后执行`);
  
  setTimeout(async () => {
    try {
      console.log('[定时任务] 执行每日重置...');
      await ph8TokenService.resetDailyUsage();

      // 检查是否需要重置每月计数（每月1号）
      const today = new Date();
      if (today.getDate() === 1) {
        console.log('[定时任务] 执行每月重置...');
        await ph8TokenService.resetMonthlyUsage();
      }

      // 递归设置下一次重置
      scheduleDailyReset();
    } catch (err) {
      console.error('[定时任务] 执行失败:', err.message || err);
      console.error('[定时任务] 将在下一周期重试');
      // 即使出错也继续调度下一次，避免定时任务中断
      try { scheduleDailyReset(); } catch(schedErr) {
        console.error('[定时任务] 重调度也失败:', schedErr.message);
      }
    }
  }, msUntilMidnight);
}

// 启动定时任务
scheduleDailyReset();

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
