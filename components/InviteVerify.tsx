import React, { useState, useEffect, useCallback } from 'react';
import PasswordReset from './PasswordReset.tsx';
import InputField from './InputField.tsx';
import { apiErrorMessage } from '../services/errorService.ts';

interface InviteVerifyProps {
  onVerified: (data: { email: string; tier: string; points: number }) => void;
  /** 默认显示哪个页签；工作室内部弹出登录窗时传 login */
  initialMode?: 'register' | 'login';
}

const SESSION_KEY = 'architect-invite-session';
const TIER_KEY = 'architect-user-tier-v150';
const POINTS_KEY = 'architect-user-points-v160';

const InviteVerify: React.FC<InviteVerifyProps> = ({ onVerified, initialMode = 'register' }) => {
  const [mode, setMode] = useState<'register' | 'login'>(initialMode);
  const [form, setForm] = useState({ email: '', password: '', nickname: '' });
  const [promoCode, setPromoCode] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordStrength, setPasswordStrength] = useState<0 | 1 | 2 | 3>(0);
  const [showPasswordReset, setShowPasswordReset] = useState(false);
  const [isDark, setIsDark] = useState(true);

  useEffect(() => {
    const savedUser = localStorage.getItem(SESSION_KEY);
    if (savedUser) {
      try {
        onVerified(JSON.parse(savedUser));
        return;
      } catch (e) {
        localStorage.removeItem(SESSION_KEY);
      }
    }

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('reset')) setShowPasswordReset(true);

    // 促销活动仍可通过 ?invite=CODE 或 ?code=CODE 带入邀请码
    const codeParam = urlParams.get('invite') || urlParams.get('code') || '';
    const cleanCode = codeParam.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanCode) setPromoCode(cleanCode);

    const savedTheme = localStorage.getItem('architect-theme-mode');
    setIsDark(savedTheme !== 'light');
  }, [onVerified]);

  const isDev = () =>
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.port === '3000';

  const apiBase = () => (isDev() ? '/aitools/architect' : 'https://api.kbitai.com.cn');

  const saveSession = (
    user: { userId: string | number; email: string; nickname?: string; tier: string; totalPoints?: number },
    exportToken?: string
  ) => {
    const sessionData: {
      email: string; nickname: string; tier: string; points: number; userId: string | number; exportToken?: string;
    } = {
      email: user.email,
      nickname: user.nickname || user.email.split('@')[0],
      tier: user.tier,
      points: user.totalPoints || 1000,
      userId: user.userId
    };
    // 签名令牌随会话保存，导出等敏感接口据此校验无水印权限
    if (exportToken) sessionData.exportToken = exportToken;
    localStorage.setItem(SESSION_KEY, JSON.stringify(sessionData));
    localStorage.setItem(TIER_KEY, user.tier);
    localStorage.setItem(POINTS_KEY, JSON.stringify({
      daily: 200,
      purchased: user.totalPoints || 1000,
      lastReset: new Date().toDateString()
    }));
    onVerified(sessionData);
  };

  const handleFocus = useCallback((id: string) => setFocusedField(id), []);
  const handleBlur = useCallback(() => setFocusedField(null), []);

  const validateEmail = (email: string) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email) {
      setEmailError('');
      return false;
    }
    if (!emailRegex.test(email)) {
      setEmailError('请输入有效的邮箱格式');
      return false;
    }
    setEmailError('');
    return true;
  };

  const validatePassword = (password: string) => {
    if (!password) {
      setPasswordError('');
      setPasswordStrength(0);
      return false;
    }

    let strength = 0;
    if (password.length >= 8) strength++;
    if (password.length >= 12) strength++;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password)) strength++;
    if (/[0-9]/.test(password)) strength++;
    if (/[^A-Za-z0-9]/.test(password)) strength++;

    setPasswordStrength(Math.min(strength, 3) as 0 | 1 | 2 | 3);

    if (password.length < 8) {
      setPasswordError('密码长度至少需要8位');
      return false;
    }
    if (!/[0-9]/.test(password)) {
      setPasswordError('密码需要包含数字');
      return false;
    }
    if (!/[a-zA-Z]/.test(password)) {
      setPasswordError('密码需要包含字母');
      return false;
    }
    setPasswordError('');
    return true;
  };

  const handleRegister = async () => {
    if (!form.email || !form.password) {
      setError('请填写邮箱和密码');
      return;
    }
    if (!validateEmail(form.email)) return;
    if (!validatePassword(form.password)) return;

    setIsSubmitting(true);
    setError('');

    try {
      // 有促销邀请码走邀请注册，否则走普通注册
      const endpoint = promoCode ? `${apiBase()}/api/invite/register` : `${apiBase()}/api/auth/register`;
      const body: Record<string, string> = {
        email: form.email,
        password: form.password,
        nickname: form.nickname || form.email.split('@')[0]
      };
      if (promoCode) body.code = promoCode;

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await response.json();

      if (data.success) {
        saveSession(data.user, data.sessionToken);
      } else {
        setError(apiErrorMessage(data.error ?? data, '注册失败'));
      }
    } catch (err) {
      console.error('注册失败:', err);
      setError('网络错误，请稍后重试');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogin = async () => {
    if (!form.email || !form.password) {
      setError('请填写邮箱和密码');
      return;
    }
    if (!validateEmail(form.email)) return;

    setIsSubmitting(true);
    setError('');

    try {
      const response = await fetch(`${apiBase()}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.email, password: form.password })
      });
      const data = await response.json();

      if (data.success) {
        saveSession(data.user, data.sessionToken);
      } else {
        setError(apiErrorMessage(data.error ?? data, '登录失败'));
      }
    } catch (err) {
      console.error('登录失败:', err);
      setError('网络错误，请稍后重试');
    } finally {
      setIsSubmitting(false);
    }
  };

  const switchMode = (next: 'register' | 'login') => {
    setMode(next);
    setError('');
    setEmailError('');
    setPasswordError('');
    setPasswordStrength(0);
  };

  return (
    <div
      data-kb-theme="dark"
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900"
    >
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: isDark
            ? `
              radial-gradient(ellipse 100% 80% at 30% 30%, rgba(99, 102, 241, 0.18) 0%, transparent 55%),
              radial-gradient(ellipse 80% 60% at 70% 70%, rgba(59, 130, 246, 0.12) 0%, transparent 50%)
            `
            : `
              radial-gradient(ellipse 120% 100% at 50% 40%, rgba(59, 130, 246, 0.15) 0%, transparent 65%),
              radial-gradient(ellipse 80% 60% at 30% 60%, rgba(99, 102, 241, 0.1) 0%, transparent 50%)
            `
        }}
      />

      <div className="relative w-full max-w-md">
        <div className="text-center mb-10 animate-[fadeInUp_0.6s_ease-out]">
          <div className="inline-flex items-center justify-center w-24 h-24 bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full shadow-2xl shadow-indigo-500/30 mb-6 overflow-hidden transition-transform duration-300 hover:scale-105">
            <img src="/public/archi01.png" alt="KBITAI" className="w-full h-full object-cover" />
          </div>
          <h1 className="text-3xl font-black text-white italic tracking-wide mb-2 px-1">
            KBITAI <span className="text-indigo-400">Architect</span>
          </h1>
          <p className="text-indigo-300/60 text-sm font-medium tracking-widest uppercase">
            首席图像架构师
          </p>
        </div>

        <div
          className="bg-white/5 backdrop-blur-xl rounded-[3rem] p-10 border border-white/10 shadow-2xl transition-all duration-500 hover:shadow-indigo-500/10 hover:border-white/15"
          style={{
            background: 'linear-gradient(135deg, rgba(255,255,255,0.05) 0%, rgba(255,255,255,0.02) 100%)'
          }}
        >
          {mode === 'login' ? (
            <>
              <div className="text-center mb-8">
                <h2 className="text-xl font-black text-white mb-2">用户登录</h2>
                <p className="text-slate-400 text-sm">请使用您的账号密码登录</p>
              </div>

              <div className="space-y-4">
                <InputField
                  label="邮箱地址"
                  type="email"
                  value={form.email}
                  onChange={(value) => {
                    setForm({ ...form, email: value });
                    setError('');
                  }}
                  placeholder="xxx@email.com"
                  id="login-email"
                  isFocused={focusedField === 'login-email'}
                  hasError={!!emailError}
                  hasSuccess={/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)}
                  errorMessage={emailError}
                  onFocus={() => handleFocus('login-email')}
                  onBlur={() => {
                    handleBlur();
                    validateEmail(form.email);
                  }}
                />

                <button
                  type="button"
                  onClick={() => setShowPasswordReset(true)}
                  className="kb-fs-10 transition-colors text-right w-full text-indigo-400 hover:text-indigo-300"
                >
                  忘记密码？
                </button>
                <InputField
                  label="登录密码"
                  type="password"
                  value={form.password}
                  onChange={(value) => setForm({ ...form, password: value })}
                  placeholder="请输入密码"
                  id="login-password"
                  showToggle={true}
                  toggleState={showPassword}
                  onToggle={() => setShowPassword(p => !p)}
                  isFocused={focusedField === 'login-password'}
                  onFocus={() => handleFocus('login-password')}
                  onBlur={handleBlur}
                />

                {error && (
                  <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-2xl animate-[fadeIn_0.3s_ease-out]">
                    <p className="text-red-400 text-sm text-center">{error}</p>
                  </div>
                )}

                <button
                  onClick={handleLogin}
                  disabled={isSubmitting}
                  className="w-full py-4 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 text-white rounded-2xl font-bold text-base uppercase tracking-wide transition-all duration-300 disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none shadow-xl shadow-indigo-500/40 hover:shadow-indigo-500/60 hover:scale-[1.02] active:scale-[0.98] hover:brightness-110 active:brightness-95 border border-white/10"
                >
                  {isSubmitting ? '登录中...' : '登录账号'}
                </button>
              </div>

              <div className="mt-4">
                <button
                  onClick={() => switchMode('register')}
                  className="w-full py-3 bg-white/5 border border-white/10 rounded-xl text-slate-400 font-medium text-sm hover:text-white hover:bg-white/10 hover:border-white/20 transition-all duration-300"
                >
                  没有账号？立即注册
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="text-center space-y-2 mb-8">
                <h3 className="text-xl font-black text-white">创建您的数字工坊</h3>
                <p className="text-xs text-indigo-400/60 uppercase tracking-widest">Join the Collective</p>
              </div>

              <div className="space-y-5">
                <InputField
                  label="邮箱地址"
                  type="email"
                  value={form.email}
                  onChange={(value) => {
                    setForm({ ...form, email: value });
                    setError('');
                  }}
                  placeholder="xxx@email.com"
                  id="register-email"
                  isFocused={focusedField === 'register-email'}
                  hasError={!!emailError}
                  hasSuccess={/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)}
                  errorMessage={emailError}
                  onFocus={() => handleFocus('register-email')}
                  onBlur={() => {
                    handleBlur();
                    validateEmail(form.email);
                  }}
                />

                <InputField
                  label="登录密码"
                  type="password"
                  value={form.password}
                  onChange={(value) => {
                    setForm({ ...form, password: value });
                    validatePassword(value);
                    setError('');
                  }}
                  placeholder="请设置登录密码"
                  id="register-password"
                  showToggle={true}
                  toggleState={showPassword}
                  onToggle={() => setShowPassword(p => !p)}
                  isFocused={focusedField === 'register-password'}
                  hasError={!!passwordError}
                  errorMessage={passwordError}
                  onFocus={() => handleFocus('register-password')}
                  onBlur={handleBlur}
                />

                {form.password && (
                  <div className="space-y-1.5 px-1">
                    <div className="flex items-center justify-between">
                      <span className="kb-fs-10 font-medium text-white/50 uppercase tracking-widest">密码强度</span>
                      <span className={`kb-fs-10 font-medium ${
                        passwordStrength === 1 ? 'text-red-400' :
                        passwordStrength === 2 ? 'text-amber-400' :
                        passwordStrength === 3 ? 'text-green-400' : 'text-slate-500'
                      }`}>
                        {passwordStrength === 1 ? '弱' : passwordStrength === 2 ? '中等' : passwordStrength === 3 ? '强' : '-'}
                      </span>
                    </div>
                    <div className="flex gap-1.5">
                      {[1, 2, 3].map((level) => (
                        <div
                          key={level}
                          className={`h-1.5 flex-1 rounded-full transition-all duration-300 ${
                            level <= passwordStrength
                              ? passwordStrength === 1 ? 'bg-red-500' :
                                passwordStrength === 2 ? 'bg-amber-500' : 'bg-green-500'
                              : 'bg-white/10'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                )}

                <InputField
                  label="昵称 (可选)"
                  type="text"
                  value={form.nickname}
                  onChange={(value) => setForm({ ...form, nickname: value })}
                  placeholder="为自己取个昵称"
                  id="register-nickname"
                  isFocused={focusedField === 'register-nickname'}
                  onFocus={() => handleFocus('register-nickname')}
                  onBlur={handleBlur}
                />

                {promoCode && (
                  <div className="flex items-center justify-between px-4 py-3 bg-indigo-500/10 border border-indigo-500/30 rounded-2xl">
                    <span className="text-indigo-300 text-xs">已识别促销邀请码</span>
                    <span className="text-indigo-400 text-xs font-bold tracking-widest">{promoCode}</span>
                  </div>
                )}

                {error && (
                  <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-2xl animate-[fadeIn_0.3s_ease-out]">
                    <p className="text-red-400 text-sm text-center">{error}</p>
                  </div>
                )}

                <div className="flex items-start gap-3 p-4 bg-gradient-to-r from-green-500/10 via-emerald-500/5 to-teal-500/10 border border-green-500/20 rounded-2xl">
                  <div className="w-8 h-8 flex-shrink-0 bg-gradient-to-br from-green-400 to-emerald-500 rounded-xl flex items-center justify-center shadow-lg shadow-green-500/30">
                    <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <div>
                    <p className="text-green-400 text-sm font-bold">新用户福利</p>
                    <p className="text-white/60 text-xs">注册即送 <span className="text-green-400 font-bold">1000 积分</span> 体验金，可先试用魔法学校模型</p>
                  </div>
                </div>
              </div>

              <button
                onClick={handleRegister}
                disabled={isSubmitting}
                className="w-full py-4 mt-6 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 text-white rounded-2xl font-bold text-base uppercase tracking-wide transition-all duration-300 disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none shadow-xl shadow-indigo-500/40 hover:shadow-indigo-500/60 hover:scale-[1.02] active:scale-[0.98] hover:brightness-110 active:brightness-95 border border-white/10"
              >
                {isSubmitting ? '注册中...' : '立即注册'}
              </button>

              <div className="mt-4">
                <button
                  onClick={() => switchMode('login')}
                  className="w-full py-3 bg-white/8 border border-white/20 rounded-2xl text-white font-bold text-sm hover:bg-white/15 transition-all duration-300 hover:border-white/40 hover:scale-[1.01] active:scale-[0.99] shadow-lg shadow-black/20 hover:shadow-black/30"
                >
                  已有账号？直接登录
                </button>
              </div>
            </>
          )}
        </div>

        <p className="text-center text-slate-600 text-xs mt-6">
          注册即可免费试用魔法学校模型，充值后升级为正式用户
        </p>
      </div>

      {showPasswordReset && (
        <PasswordReset onBack={() => setShowPasswordReset(false)} />
      )}
    </div>
  );
};

export default InviteVerify;
