const db = require('../db');
const mailService = require('../services/mailService');

// 用户登录
const { signSession } = require('../services/sessionToken');

exports.login = async (req, res) => {
  const { email, password } = req.body;
  
  if (!email || !password) {
    return res.status(400).json({ error: '请输入邮箱和密码' });
  }
  
  try {
    const [users] = await db.query(
      'SELECT * FROM kbit_users WHERE email = ? AND status = ?',
      [email, 1]
    );
    
    if (users.length === 0) {
      return res.status(401).json({ error: '邮箱或密码错误' });
    }
    
    const user = users[0];
    const bcrypt = require('bcrypt');
    const isValid = await bcrypt.compare(password, user.password_hash);
    
    if (!isValid) {
      return res.status(401).json({ error: '邮箱或密码错误' });
    }
    
    // 更新登录时间和IP
    await db.query(
      'UPDATE kbit_users SET last_login_at = NOW(), last_login_ip = ? WHERE id = ?',
      [req.ip || req.connection.remoteAddress, user.id]
    );
    
    res.json({
      success: true,
      // 签名令牌：导出等敏感接口凭此校验身份，旧会话不具无水印权限
      sessionToken: signSession({ user_id: user.id, email: user.email, tier: user.user_tier }),
      user: {
        userId: user.id,
        email: user.email,
        nickname: user.nickname,
        tier: user.user_tier,
        totalPoints: user.total_earned || user.total_points || 0
      }
    });
  } catch (err) {
    console.error(err);
    if (err.code === 'ENOTFOUND' || err.code === 'ECONNREFUSED') {
      return res.status(503).json({ error: '数据库连接失败，请检查后端服务状态' });
    }
    res.status(500).json({ error: '服务器错误' });
  }
};

// 用户注册（无需邀请码，权益与内测注册一致）
exports.register = async (req, res) => {
  const { email, password, nickname } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: '请填写邮箱和密码' });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: '请输入有效的邮箱地址' });
  }

  if (password.length < 8) {
    return res.status(400).json({ error: '密码长度至少8位' });
  }

  if (!/[0-9]/.test(password)) {
    return res.status(400).json({ error: '密码需要包含数字' });
  }

  if (!/[a-zA-Z]/.test(password)) {
    return res.status(400).json({ error: '密码需要包含字母' });
  }

  try {
    const [existing] = await db.query(
      'SELECT id FROM kbit_users WHERE email = ?',
      [email]
    );

    if (existing.length > 0) {
      return res.status(400).json({ error: '该邮箱已注册' });
    }

    const bcrypt = require('bcrypt');
    const passwordHash = await bcrypt.hash(password, 10);
    const displayName = nickname || email.split('@')[0];
    // 与内测注册权益一致：beta 等级、每日 200 积分、注册赠送 1000 积分、10 天有效期
    const bonusPoints = 1000;

    const [result] = await db.query(
      `INSERT INTO kbit_users
        (email, password_hash, nickname, user_tier, total_earned, total_points, daily_quota, daily_used, daily_reset_at, tier_expires_at, status, created_at, updated_at)
       VALUES (?, ?, ?, 'beta', ?, ?, 200, 0, CURDATE(), DATE_ADD(NOW(), INTERVAL 10 DAY), 1, NOW(), NOW())`,
      [email, passwordHash, displayName, bonusPoints, bonusPoints]
    );

    const userId = result.insertId;

    await db.query(
      'INSERT INTO point_logs (user_id, amount, type, description) VALUES (?, ?, ?, ?)',
      [userId, bonusPoints, 'bonus', '注册赠送']
    );

    console.log(`[注册] 新用户 ${userId}(${email}) 注册成功，赠送 ${bonusPoints} 积分`);

    res.json({
      success: true,
      message: '注册成功',
      user: {
        userId,
        email,
        nickname: displayName,
        tier: 'beta',
        totalPoints: bonusPoints
      }
    });
  } catch (err) {
    console.error('[注册] 失败:', err);
    if (err.code === 'ENOTFOUND' || err.code === 'ECONNREFUSED') {
      return res.status(503).json({ error: '数据库连接失败，请稍后重试' });
    }
    res.status(500).json({ error: '服务器错误' });
  }
};

// 请求密码重置
exports.forgotPassword = async (req, res) => {
  const { email } = req.body;
  
  if (!email) {
    return res.status(400).json({ error: '请输入邮箱地址' });
  }
  
  try {
    // 检查用户是否存在
    const [users] = await db.query(
      'SELECT * FROM kbit_users WHERE email = ? AND status = ?',
      [email, 1]
    );
    
    if (users.length === 0) {
      // 为了安全，即使用户不存在也返回成功
      return res.json({ success: true, message: '如果该邮箱已注册，我们将发送密码重置链接' });
    }
    
    // 生成重置令牌
    const crypto = require('crypto');
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 3600000); // 1小时后过期
    
    // 保存令牌到数据库
    await db.query(
      'INSERT INTO password_reset_tokens (email, token, expires_at) VALUES (?, ?, ?)',
      [email, token, expiresAt]
    );
    
    // 发送密码重置邮件
    const emailSent = await mailService.sendPasswordResetEmail(email, token);
    
    // [安全修复] 不再打印完整重置令牌到日志，仅记录前8位用于追踪
    console.log(`[密码重置] 用户 ${email} 的重置令牌已生成: ${token.substring(0, 8)}...`);
    console.log(`[密码重置] 邮件发送状态: ${emailSent ? '成功' : '失败'}`);
    
    res.json({ 
      success: true, 
      message: '重置链接已发送到您的邮箱，请查收' 
    });
  } catch (err) {
    console.error('[密码重置] 请求失败:', err);
    res.status(500).json({ error: '服务器错误' });
  }
};

// 验证重置令牌
exports.verifyResetToken = async (req, res) => {
  const { token } = req.query;
  
  if (!token) {
    return res.status(400).json({ error: '缺少令牌' });
  }
  
  try {
    const [tokens] = await db.query(
      'SELECT * FROM password_reset_tokens WHERE token = ? AND expires_at > NOW() AND used_at IS NULL',
      [token]
    );
    
    if (tokens.length === 0) {
      return res.status(400).json({ error: '令牌无效或已过期' });
    }
    
    res.json({ success: true, email: tokens[0].email });
  } catch (err) {
    console.error('[密码重置] 验证令牌失败:', err);
    res.status(500).json({ error: '服务器错误' });
  }
};

// 重置密码
exports.resetPassword = async (req, res) => {
  const { token, newPassword } = req.body;
  
  if (!token || !newPassword) {
    return res.status(400).json({ error: '缺少必要参数' });
  }
  
  if (newPassword.length < 8) {
    return res.status(400).json({ error: '密码长度至少8位' });
  }
  
  if (!/[0-9]/.test(newPassword)) {
    return res.status(400).json({ error: '密码需要包含数字' });
  }
  
  if (!/[a-zA-Z]/.test(newPassword)) {
    return res.status(400).json({ error: '密码需要包含字母' });
  }
  
  try {
    // 验证令牌
    const [tokens] = await db.query(
      'SELECT * FROM password_reset_tokens WHERE token = ? AND expires_at > NOW() AND used_at IS NULL',
      [token]
    );
    
    if (tokens.length === 0) {
      return res.status(400).json({ error: '令牌无效或已过期' });
    }
    
    const email = tokens[0].email;
    
    // 加密新密码
    const bcrypt = require('bcrypt');
    const passwordHash = await bcrypt.hash(newPassword, 10);
    
    // 更新用户密码
    await db.query(
      'UPDATE kbit_users SET password_hash = ? WHERE email = ?',
      [passwordHash, email]
    );
    
    // 标记令牌为已使用
    await db.query(
      'UPDATE password_reset_tokens SET used_at = NOW() WHERE token = ?',
      [token]
    );
    
    console.log(`[密码重置] 用户 ${email} 的密码已重置`);
    
    res.json({ success: true, message: '密码重置成功' });
  } catch (err) {
    console.error('[密码重置] 重置密码失败:', err);
    res.status(500).json({ error: '服务器错误' });
  }
};
