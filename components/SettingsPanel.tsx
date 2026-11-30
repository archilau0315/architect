
import React, { useState, useMemo, useEffect } from 'react';
import { UserPreferences, CustomModel, VersionRecord, UserTier, AppTheme, Language } from '../types.ts';
import SystemSpec from './SystemSpec.tsx';
import { TERMS_OF_SERVICE } from '../legal/termsOfService.ts';
import { PRIVACY_POLICY } from '../legal/privacyPolicy.ts';
import { Ph8UsageService } from '../services/ph8UsageService.ts';
import { getTranslation } from '../i18n/locales.ts';
import { UserAvatar } from './UserAvatar';

interface SettingsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  preferences: UserPreferences;
  onPreferencesChange: (prefs: UserPreferences) => void;
  models: CustomModel[];
  onModelsChange: (models: CustomModel[]) => void;
  activeModelId: string;
  onActiveModelChange: (id: string) => void;
  versionHistory: VersionRecord[];
  currentPresets: any;
  onRollback: (version: VersionRecord) => void;
  onUpdateInstructions: (newPresets: any, note: string) => void;
  userTier: UserTier;
  isDeveloperMode?: boolean;
  onToggleDeveloper: (pass?: string) => boolean;
  isSystemVisible: boolean;
  points: { 
    daily: number; 
    purchased: number; 
    bonus?: number; 
    totalConsumed?: number;
    // 四个核心数值（从后端 /api/user/quota 获取）
    total_points?: number;      // 总积分 = 赠送 + 购买
    total_balance?: number;     // 余额 = 总积分 - 累计消耗
    daily_balance?: number;     // 每日余额 = 当日剩余
    daily_remaining?: number;   // 每日剩余（备用）
    daily_quota?: number;       // 每日限额（按等级）
    daily_used?: number;        // 每日消耗
  };
  onBuyPoints: (amount: number) => void;
  useThirdPartyGateway: boolean;
  onToggleGateway: (enabled: boolean) => void;
  showTokenMonitor: boolean;
  onToggleTokenMonitor: (enabled: boolean) => void;
  usePromptEnhance?: boolean;
  onTogglePromptEnhance?: (enabled: boolean) => void;
  onLogout?: () => void;
  userInfo?: {
    email?: string;
    name?: string;
    avatar?: string;
  };
}

const SettingsPanel: React.FC<SettingsPanelProps> = ({ 
  isOpen, onClose, preferences, onPreferencesChange, models, onModelsChange, 
  activeModelId, onActiveModelChange,
  versionHistory, currentPresets, onRollback, onUpdateInstructions,
  userTier, isDeveloperMode = false, onToggleDeveloper, isSystemVisible,
  points, onBuyPoints,
  useThirdPartyGateway, onToggleGateway,
  showTokenMonitor, onToggleTokenMonitor,
  onLogout
}) => {
  const isDeveloper = isDeveloperMode;
  const [activeTab, setActiveTab] = useState<'prefs' | 'account' | 'sub' | 'agreement' | 'about' | 'system'>('prefs');
  const [isLoginView, setIsLoginView] = useState(true);
  const [authType, setAuthType] = useState<'email' | 'mobile'>('email');

  const [userType, setUserType] = useState<'individual' | 'enterprise'>('individual');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [selectedPlan, setSelectedPlan] = useState<any>(null);
  const [selectedTopup, setSelectedTopup] = useState<{amount: number, price: string} | null>(null);
  const [isCheckout, setIsCheckout] = useState(false);
  const [hoveredPlan, setHoveredPlan] = useState<string | null>(null);
  const [customTopup, setCustomTopup] = useState<string>('');
  const [showAuthInput, setShowAuthInput] = useState(false);
  const [langDropdownOpen, setLangDropdownOpen] = useState(false);
  const [inputPassword, setInputPassword] = useState('');
  const [isPassVisible, setIsPassVisible] = useState(false);

  // 支付相关状态
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentSubmitted, setPaymentSubmitted] = useState(false);
  const [paymentOrderNo, setPaymentOrderNo] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'wechat' | 'alipay'>('wechat');
  const [paymentQrCode, setPaymentQrCode] = useState<string>('');
  const [paymentVerified, setPaymentVerified] = useState(false);
  const [paymentPolling, setPaymentPolling] = useState(false);
  const [paymentSimulated, setPaymentSimulated] = useState(false);
  const [paymentUserConfirmed, setPaymentUserConfirmed] = useState(false);

  const [loggedInUserState, setLoggedInUserState] = useState<any>(null);
  const loggedInUser = loggedInUserState;

  useEffect(() => {
    try {
      const session = localStorage.getItem('architect-invite-session');
      setLoggedInUserState(session ? JSON.parse(session) : null);
    } catch (e) {
      setLoggedInUserState(null);
    }
  }, []);
  const isLoggedIn = !!loggedInUser;

  // 获取当前语言的翻译
  const t = getTranslation(preferences.language || 'zh-CN');

  if (!isOpen) return null;

  const handleLogout = () => {
    localStorage.removeItem('architect-invite-session');
    localStorage.removeItem('architect-user-tier-v150');
    localStorage.removeItem('architect-user-points-v160');
    localStorage.removeItem('architect-beta-application-submitted');
    if (onLogout) {
      onLogout();
    } else {
      window.location.reload();
    }
  };

  const getTierLabel = (tier: string) => {
    const labels: Record<string, string> = {
      'beta': '内测用户',
      'pro': '专业版',
      'plus': '高级版',
      'dev': '开发者',
      'free': '免费版'
    };
    return labels[tier] || '免费版';
  };

  // [标准化] 用户等级权益 - 系统单一事实来源
  const getTierBenefits = (tier: string) => {
    const benefits: Record<string, string[]> = {
      'free': ['每日 200 积分额度', '基础图像生成', '基础对话功能'],
      'beta': ['注册赠送1000积分体验金', '每日 200 积分额度', '图像生成、图像分析、对话等功能全开放', '图片带水印下载', '视频生成可体验（不支持下载）', '优先体验新功能'],
      'basic': ['每日 400 积分额度', '图像生成增强', '视频生成功能', '图片无水印下载（10次/日）', '优先体验新功能'],
      'pro': ['每日 1,500 积分额度', '图片无水印下载（50次/日）', '视频无水印下载（5次/日）', '优先体验新功能'],
      'plus': ['每日 2,000 积分额度', '图片无水印下载（无限）', '视频无水印下载（无限）', '专属客服支持'],
      'dev': ['无限积分额度', '图片无水印下载（无限）', '视频无水印下载（无限）', '开发者API访问', '优先技术支持', '内测功能抢先体验']
    };
    return benefits[tier] || benefits['free'];
  };

  // [标准化] 用户等级配额 - 系统单一事实来源
  const getTierLimits = (tier: string) => {
    const limits: Record<string, { daily: number; monthly: number }> = {
      'free': { daily: 200, monthly: 6000 },
      'beta': { daily: 200, monthly: 6000 },
      'basic': { daily: 400, monthly: 12000 },
      'pro': { daily: 1500, monthly: 45000 },
      'plus': { daily: 2000, monthly: 60000 },
      'dev': { daily: 999999999, monthly: 999999999 }
    };
    return limits[tier] || limits['free'];
  };

  // [标准化] 数值格式化 - 不使用K/M后缀，直接显示完整数字
  const formatNumber = (num: number) => {
    return num.toLocaleString();
  };

  const renderAccount = () => {
    if (isLoggedIn && loggedInUser) {
      const tierLimits = getTierLimits(loggedInUser.tier || userTier);
      
      return (
        <div className="max-w-md mx-auto space-y-6 py-4 animate-in slide-in-from-bottom-4 duration-500">
          <div className="text-center space-y-4 mb-6">
            <UserAvatar size="lg" editable nickname={loggedInUser.nickname || undefined} />
            <div>
              <h3 
                className="text-lg font-semibold text-white/90 cursor-pointer hover:text-theme transition-colors"
                onClick={async () => {
                  const newNickname = prompt('请输入昵称（2-20个字符）:', loggedInUser.nickname || '');
                  if (newNickname !== null && newNickname !== loggedInUser.nickname) {
                    if (newNickname.length < 2 || newNickname.length > 20) {
                      alert('昵称长度必须在2-20个字符之间');
                      return;
                    }
                    try {
                      const userId = loggedInUser.userId || loggedInUser.email;
                      const res = await fetch('/api/user/nickname', {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
                        body: JSON.stringify({ nickname: newNickname })
                      });
                      const data = await res.json();
                      if (!res.ok || !data.success) {
                        alert(data.error || '昵称更新失败');
                        return;
                      }
                    } catch (err) {
                      console.error('更新昵称失败:', err);
                      alert('网络错误，请重试');
                      return;
                    }
                    loggedInUser.nickname = newNickname;
                    localStorage.setItem('architect-invite-session', JSON.stringify(loggedInUser));
                    window.dispatchEvent(new CustomEvent('sessionUpdated', { detail: loggedInUser }));
                    window.location.reload();
                  }
                }}
              >
                {loggedInUser.nickname || '未设置'}
              </h3>
              <p className="text-xs text-white/30 font-mono">{loggedInUser.email}</p>
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-blue-500/10 rounded-full border border-blue-500/20">
              <span className="text-[10px] font-medium text-blue-400 uppercase tracking-widest">
                {getTierLabel(loggedInUser.tier || userTier)}
              </span>
              <span className="w-1.5 h-1.5 bg-green-400 rounded-full animate-pulse" />
            </div>
          </div>

          {(loggedInUser.tier || userTier) === 'beta' ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4 text-center">
                <p className="text-[9px] font-medium text-white/30 uppercase tracking-wider mb-2">总积分</p>
                <p className="text-xl font-semibold text-blue-400">{(points.total_points || ((points.bonus || 0) + (points.purchased || 0))).toLocaleString()}</p>
                <div className="mt-2 pt-2 border-t border-white/[0.06]">
                  <p className="text-[8px] text-white/20">赠送+购买</p>
                </div>
              </div>
              <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4 text-center">
                <p className="text-[9px] font-medium text-white/30 uppercase tracking-wider mb-2">余额</p>
                <p className="text-xl font-semibold text-purple-400">{(points.total_balance || (points.total_points || Math.max(0, (points.bonus || 0) + (points.purchased || 0) - (points.totalConsumed || 0)))).toLocaleString()}</p>
                <div className="mt-2 pt-2 border-t border-white/[0.06]">
                  <p className="text-[8px] text-white/20">总积分-已消耗</p>
                </div>
              </div>
              <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4 text-center">
                <p className="text-[9px] font-medium text-white/30 uppercase tracking-wider mb-2">每日余额</p>
                <p className="text-xl font-semibold text-amber-400">{(points.daily_balance || points.daily_remaining || Math.max(0, (points.daily_quota || 200) - (points.daily_used || 0))).toLocaleString()}</p>
                <div className="mt-2 pt-2 border-t border-white/[0.06]">
                  <p className="text-[8px] text-white/20">{(points.daily_quota || 200)}-{points.daily_used || 0}</p>
                </div>
              </div>
              <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4 text-center">
                <p className="text-[9px] font-medium text-white/30 uppercase tracking-wider mb-2">每日消耗</p>
                <p className="text-xl font-semibold text-rose-400">{(points.daily_used || 0).toLocaleString()}</p>
                <div className="mt-2 pt-2 border-t border-white/[0.06]">
                  <p className="text-[8px] text-white/20">当日已消耗</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4 text-center">
                <p className="text-[9px] font-medium text-white/30 uppercase tracking-wider mb-2">总积分</p>
                <p className="text-xl font-semibold text-blue-400">{(points.total_points || ((points.bonus || 0) + (points.purchased || 0))).toLocaleString()}</p>
                <div className="mt-2 pt-2 border-t border-white/[0.06]">
                  <p className="text-[8px] text-white/20">赠送+购买</p>
                </div>
              </div>
              <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4 text-center">
                <p className="text-[9px] font-medium text-white/30 uppercase tracking-wider mb-2">余额</p>
                <p className="text-xl font-semibold text-purple-400">{(points.total_balance || (points.total_points || Math.max(0, (points.bonus || 0) + (points.purchased || 0) - (points.totalConsumed || 0)))).toLocaleString()}</p>
                <div className="mt-2 pt-2 border-t border-white/[0.06]">
                  <p className="text-[8px] text-white/20">总积分-已消耗</p>
                </div>
              </div>
              <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4 text-center">
                <p className="text-[9px] font-medium text-white/30 uppercase tracking-wider mb-2">每日余额</p>
                <p className="text-xl font-semibold text-amber-400">{(points.daily_balance || points.daily_remaining || Math.max(0, (points.daily_quota || 200) - (points.daily_used || 0))).toLocaleString()}</p>
                <div className="mt-2 pt-2 border-t border-white/[0.06]">
                  <p className="text-[8px] text-white/20">{(points.daily_quota || 200)}-{points.daily_used || 0}</p>
                </div>
              </div>
              <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4 text-center">
                <p className="text-[9px] font-medium text-white/30 uppercase tracking-wider mb-2">每日消耗</p>
                <p className="text-xl font-semibold text-rose-400">{(points.daily_used || 0).toLocaleString()}</p>
                <div className="mt-2 pt-2 border-t border-white/[0.06]">
                  <p className="text-[8px] text-white/20">当日已消耗</p>
                </div>
              </div>
            </div>
          )}

          <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-5 space-y-3">
            <h4 className="text-xs font-medium text-white/30 uppercase tracking-wider mb-3">内测专属权益</h4>
            {getTierBenefits(loggedInUser.tier || userTier).map((benefit, index) => (
              <div key={index} className="flex items-center gap-3">
                <div className="w-5 h-5 bg-blue-500/10 rounded-full flex items-center justify-center flex-shrink-0">
                  <svg className="w-3 h-3 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                </div>
                <span className="text-sm text-white/60">{benefit}</span>
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-white/[0.06]">
            <button
              onClick={handleLogout}
              className="w-full py-3 bg-white/[0.04] border border-white/[0.06] text-white/40 rounded-xl font-medium text-sm hover:bg-red-500/10 hover:border-red-500/30 hover:text-red-400 transition-all active:scale-[0.99]"
            >
              退出登录
            </button>
          </div>

          <p className="text-center text-[10px] text-white/20">
            注册即可免费试用魔法学校模型，充值后升级为正式用户
          </p>
        </div>
      );
    }

    return (
    <div className="max-w-md mx-auto space-y-6 py-4 animate-in slide-in-from-bottom-4 duration-500">
      <div className="text-center space-y-2 mb-6">
        <h3 className="text-xl font-semibold text-white/90">{isLoginView ? '欢迎回归架构师' : '创建您的数字工坊'}</h3>
        <p className="text-xs text-white/60 uppercase tracking-widest">{isLoginView ? 'Member Login' : 'Join the Collective'}</p>
      </div>

      <div className="flex bg-white/[0.04] p-1 rounded-xl border border-white/[0.06]">
        <button
          onClick={() => setAuthType('email')}
          className={`flex-1 py-2 text-[11px] font-medium rounded-lg transition-all ${authType === 'email' ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30' : 'text-white/50 hover:text-white/80'}`}
        >
          邮箱验证
        </button>
        <button
          onClick={() => setAuthType('mobile')}
          className={`flex-1 py-2 text-[11px] font-medium rounded-lg transition-all ${authType === 'mobile' ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30' : 'text-white/50 hover:text-white/80'}`}
        >
          手机快捷
        </button>
      </div>

      <div className="space-y-4">
        {authType === 'email' ? (
          <>
            <div className="space-y-1.5">
              <label className="text-[10px] font-medium text-white/60 uppercase tracking-widest ml-1">Email Address</label>
              <input type="email" placeholder="name@kbit-ai.com" className="w-full bg-white/[0.04] border border-white/[0.08] rounded-xl px-4 py-3 text-white/90 placeholder-white/40 text-sm outline-none focus:border-white/30 transition-all" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-medium text-white/60 uppercase tracking-widest ml-1">Security Key</label>
              <input type="password" placeholder="••••••••" className="w-full bg-white/[0.04] border border-white/[0.08] rounded-xl px-4 py-3 text-white/90 placeholder-white/40 text-sm outline-none focus:border-white/30 transition-all" />
            </div>
            {!isLoginView && (
              <div className="space-y-1.5">
                <label className="text-[10px] font-medium text-white/60 uppercase tracking-widest ml-1">邀请码 <span className="text-red-400">*</span></label>
                <input type="text" placeholder="KBXXXXXXXX" className="w-full bg-white/[0.04] border border-white/[0.08] rounded-xl px-4 py-3 text-white/90 placeholder-white/40 text-sm outline-none focus:border-white/30 transition-all font-mono uppercase tracking-wider" />
                <p className="text-[9px] text-white/50 ml-1">内测期间需邀请码注册，可获得 1000 积分体验金</p>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="space-y-1.5">
              <label className="text-[10px] font-medium text-white/60 uppercase tracking-widest ml-1">Mobile Number</label>
              <input type="tel" placeholder="+86 1XX XXXX XXXX" className="w-full bg-white/[0.04] border border-white/[0.08] rounded-xl px-4 py-3 text-white/90 placeholder-white/40 text-sm outline-none focus:border-white/30 transition-all font-mono" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-medium text-white/60 uppercase tracking-widest ml-1">Verification Code</label>
              <div className="flex gap-2">
                <input type="text" placeholder="6-digit code" className="flex-1 bg-white/[0.04] border border-white/[0.08] rounded-xl px-4 py-3 text-white/90 placeholder-white/40 text-sm outline-none focus:border-white/30 transition-all font-mono text-center tracking-[0.5em]" />
                <button className="px-4 bg-white/[0.04] border border-white/[0.08] text-[11px] font-medium text-white/60 rounded-xl hover:bg-white/8 hover:text-white/80 transition-all whitespace-nowrap">获取验证码</button>
              </div>
            </div>
          </>
        )}

        {!isLoginView && (
          <div className="flex items-center gap-3 px-1">
            <input type="checkbox" id="agree" className="w-4 h-4 rounded accent-blue-500" />
            <label htmlFor="agree" className="text-[11px] text-white/60">我已阅读并同意《隐私政策》与《用户服务协议》</label>
          </div>
        )}
      </div>

      <button className="w-full py-3 bg-blue-500/80 text-white rounded-xl font-medium text-sm hover:bg-blue-500 transition-all active:scale-[0.99]">
        {isLoginView ? '立即登录工坊' : '开启架构权限'}
      </button>

      <div className="pt-6 border-t border-white/[0.06] space-y-4">
        <div className="flex items-center justify-center gap-4">
          <div className="h-px flex-1 bg-white/[0.06]" />
          <span className="text-[9px] font-medium text-white/50 uppercase tracking-[0.3em]">第三方快捷登录</span>
          <div className="h-px flex-1 bg-white/[0.06]" />
        </div>
        <div className="flex justify-center gap-6">
          <button className="w-11 h-11 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-center text-white/30 hover:text-green-400 hover:border-green-500/30 hover:bg-green-500/10 transition-all active:scale-90" title="微信登录">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M8.383 14.502c-.22 0-.442-.018-.66-.056-1.14-.19-2.046-.893-2.618-1.74-.555-.83-.827-1.802-.827-2.887 0-1.285.45-2.422 1.34-3.37.89-.95 2.112-1.47 3.633-1.47 1.522 0 2.744.52 3.634 1.47.89.948 1.34 2.085 1.34 3.37 0 1.284-.45 2.42-1.34 3.37-.89.947-2.112 1.467-3.634 1.467h-.868zm6.545-2.583c-.22.01-.44-.003-.655-.04-1.127-.19-2.023-.883-2.588-1.72-.547-.82-.816-1.782-.816-2.854 0-1.27.444-2.395 1.326-3.332.88-.937 2.087-1.453 3.593-1.453 1.503 0 2.712.516 3.593 1.453.88.937 1.326 2.062 1.326 3.332 0 1.272-.445 2.397-1.326 3.333-.88.936-2.09 1.454-3.593 1.454h-.86zm-1.896 1.103a8.95 8.95 0 011.896-.202c1.787 0 3.25.594 4.385 1.765 1.135 1.17 1.71 2.593 1.71 4.234 0 1.64-.575 3.064-1.71 4.234-1.135 1.17-2.6 1.765-4.385 1.765a8.773 8.773 0 01-1.896-.205l-2.637 1.343.64-2.59c-1.637-.812-2.842-2.03-3.614-3.655-.772-1.624-1.157-3.256-1.157-4.896 0-1.64.385-3.27 1.157-4.895.428-.895 1.028-1.7 1.802-2.41z" /></svg>
          </button>
          <button className="w-11 h-11 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-center text-white/30 hover:text-blue-400 hover:border-blue-500/30 hover:bg-blue-500/10 transition-all active:scale-90" title="支付宝登录">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M12.001 2.002c-5.522 0-9.999 4.477-9.999 9.999 0 5.522 4.477 10 9.999 10s10-4.478 10-10c0-5.522-4.478-9.999-10-9.999zm4.615 14.536c-.16.035-.325.045-.485.045h-8.258c-.16 0-.325-.01-.485-.045a1.2 1.2 0 01-.84-.738c-.125-.33-.035-.7.225-.94l.435-.4a.5.5 0 00-.01-.715 1.2 1.2 0 01-.225-.94c.125-.33.45-.55.8-.55h8.258c.35 0 .675.22.8.55.125.33.05.695-.225.94a.5.5 0 00-.01.715l.435.4c.26.24.35.61.225.94a1.2 1.2 0 01-.84.738zm1.385-4.536h-12c-.552 0-1-.448-1-1s.448-1 1-1h12c.552 0 1 .448 1 1s-.448 1-1 1zm0-3h-12c-.552 0-1-.448-1-1s.448-1 1-1h12c.552 0 1 .448 1 1s-.448 1-1 1z" /></svg>
          </button>
        </div>
      </div>

      <div className="text-center">
        <button onClick={() => setIsLoginView(!isLoginView)} className="text-[11px] font-medium text-white/50 hover:text-white/80 transition-all">
          {isLoginView ? '没有账号？立即加入' : '已有账号？返回登录'}
        </button>
      </div>
    </div>
  );
  };

  const startPollingPaymentStatus = (orderNo: string) => {
    setPaymentPolling(true);
    // [修复] 增加端口 3000 判定；dev 统一走 vite 代理相对路径（局域网 IP 亦可访问）
    const apiBase = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' || window.location.port === '3000' ? '/aitools/architect' : 'https://api.kbitai.com.cn';
    let attempts = 0;
    const maxAttempts = 120;
    const interval = setInterval(async () => {
      attempts++;
      if (attempts > maxAttempts) {
        clearInterval(interval);
        setPaymentPolling(false);
        return;
      }
      try {
        const res = await fetch(`${apiBase}/api/payment/order-status/${orderNo}`);
        const data = await res.json();
        if (data.success && data.data.status === 'verified') {
          clearInterval(interval);
          setPaymentPolling(false);
          setPaymentVerified(true);
          if (onBuyPoints) {
            onBuyPoints(data.data.points);
          }
        }
      } catch (e) {}
    }, 3000);
  };

  const renderCheckout = () => {
    const isTopup = !!selectedTopup;
    const itemName = isTopup ? `积分加油包 (+${selectedTopup.amount} Points)` : selectedPlan?.name;
    const itemPrice = isTopup ? selectedTopup.price : selectedPlan?.prices[billingCycle];
    const amountCny = isTopup ? parseFloat(selectedTopup.price.replace('¥', '')) : parseFloat((selectedPlan?.prices[billingCycle] || '¥0').replace('¥', ''));
    const pointsAmount = isTopup ? selectedTopup.amount : 0;

    const handleSubmitPayment = async () => {
      if (paymentSubmitting || paymentSubmitted) return;

      let user: any = null;
      try {
        const session = localStorage.getItem('architect-invite-session');
        user = session ? JSON.parse(session) : null;
      } catch { /* ignore */ }
      if (!user || !user.userId) {
        window.alert('请先登录后再充值');
        return;
      }

      setPaymentSubmitting(true);
      try {
        // [修复] 增加端口 3000 判定；dev 统一走 vite 代理相对路径（局域网 IP 亦可访问）
        const apiBase = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' || window.location.port === '3000' ? '/aitools/architect' : 'https://api.kbitai.com.cn';
        const res = await fetch(`${apiBase}/api/payment/create-order`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: user.userId,
            userEmail: user.email || '',
            type: isTopup ? 'topup' : 'subscription',
            amountCny,
            points: pointsAmount,
            tierCode: !isTopup ? selectedPlan?.id : null,
            billingCycle: !isTopup ? billingCycle : null,
            paymentMethod,
            userNote: '',
          }),
        });
        const data = await res.json();
        if (data.success) {
          setPaymentOrderNo(data.data.orderNo);
          setPaymentQrCode(data.data.qrCode || '');
          setPaymentSimulated(data.data.simulatedMode || false);
          setPaymentSubmitted(true);
          if (!data.data.simulatedMode) {
            startPollingPaymentStatus(data.data.orderNo);
          }
        } else {
          window.alert(data.error || '创建订单失败，请重试');
        }
      } catch (err) {
        window.alert('网络错误，请检查网络后重试');
      } finally {
        setPaymentSubmitting(false);
      }
    };

    const handleBackFromCheckout = () => {
      setIsCheckout(false);
      setSelectedPlan(null);
      setSelectedTopup(null);
      setPaymentSubmitted(false);
      setPaymentOrderNo('');
      setPaymentQrCode('');
      setPaymentVerified(false);
      setPaymentPolling(false);
      setPaymentSimulated(false);
      setPaymentUserConfirmed(false);
    };

    return (
      <div className="max-w-4xl mx-auto space-y-10 py-4 animate-in zoom-in-95 duration-500">
        <div className="flex items-center gap-4 border-b border-white/[0.06] pb-6">
          <button onClick={handleBackFromCheckout} className="w-9 h-9 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-center text-white/40 hover:text-white/70 transition-all">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2.5} d="M15 19l-7-7 7-7" /></svg>
          </button>
          <div>
            <h3 className="text-lg font-semibold text-white/90">资产结算中心</h3>
            <p className="text-[10px] font-medium text-white/30 uppercase tracking-[0.2em]">Checkout & Asset Verification</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
          <div className="space-y-8">
            <div className="bg-white/[0.03] border border-white/[0.06] p-6 rounded-xl space-y-4">
              <h4 className="text-[11px] font-medium text-white/30 uppercase tracking-widest">订单明细 / Order Details</h4>
              <div className="space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-white/40">用户身份:</span>
                  <span className="text-[10px] font-medium text-blue-400 border border-blue-500/30 bg-blue-500/10 px-3 py-1 rounded-lg uppercase">
                    {userType === 'individual' ? '个人用户 / Individual' : '企业用户 / Enterprise'}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-sm text-white/40">项目名称:</span>
                  <span className="text-sm font-medium text-white/80">{itemName}</span>
                </div>
                {!isTopup && (
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-white/40">计费周期:</span>
                    <span className="text-[10px] font-medium bg-blue-500/20 text-blue-400 border border-blue-500/30 px-3 py-1 rounded-lg uppercase">
                      {billingCycle === 'monthly' ? '月付' : billingCycle === 'quarterly' ? '季付' : '年付'}
                    </span>
                  </div>
                )}
                <div className="pt-3 border-t border-white/[0.06] flex justify-between items-end">
                  <span className="text-sm text-white/40">应付总额:</span>
                  <span className="text-2xl font-semibold text-blue-400">{itemPrice}</span>
                </div>
              </div>
            </div>

            {paymentVerified && (
              <div className="bg-green-500/[0.06] border border-green-500/20 p-5 rounded-xl space-y-2">
                <div className="flex items-center gap-2">
                  <svg className="w-5 h-5 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span className="text-sm font-medium text-green-400">支付成功！积分已到账</span>
                </div>
                <p className="text-[11px] text-white/40">订单号: {paymentOrderNo}</p>
                <button
                  onClick={handleBackFromCheckout}
                  className="mt-2 w-full px-4 py-2 bg-green-500/20 text-green-400 rounded-lg text-xs font-medium hover:bg-green-500/30 transition-all"
                >
                  完成
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col items-center justify-center space-y-6 bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8">
            {paymentVerified ? (
              <div className="text-center space-y-4">
                <div className="w-20 h-20 mx-auto rounded-full bg-green-500/10 border border-green-500/20 flex items-center justify-center">
                  <svg className="w-10 h-10 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <p className="text-lg font-semibold text-green-400">支付成功</p>
                <p className="text-sm text-white/40">积分已自动到账</p>
              </div>
            ) : paymentSubmitted ? (
              <>
                <div className="w-52 h-52 bg-white rounded-xl overflow-hidden flex items-center justify-center p-2">
                  {paymentSimulated ? (
                    <img
                      src={`/public/payment_${paymentMethod}_qrcode.png`}
                      alt={`${paymentMethod === 'wechat' ? '微信' : '支付宝'}收款码`}
                      className="w-full h-full object-contain"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none';
                        (e.target as HTMLImageElement).parentElement!.innerHTML = '<div style="text-align:center;padding:20px;color:#999;font-size:12px;">收款码加载失败<br/>请联系客服获取</div>';
                      }}
                    />
                  ) : paymentQrCode ? (
                    <img src={paymentQrCode} alt="支付二维码" className="w-full h-full object-contain" />
                  ) : (
                    <div className="text-center text-gray-400 text-xs">二维码加载中...</div>
                  )}
                </div>
                <div className="text-center space-y-2">
                  <p className="text-[11px] font-medium uppercase tracking-widest text-white/30">
                    使用{paymentMethod === 'wechat' ? '微信' : '支付宝'}扫码支付
                  </p>
                  <p className="text-[10px] text-white/20">请支付 <span className="text-blue-400 font-semibold">{itemPrice}</span></p>
                </div>
                {paymentSimulated ? (
                  !paymentUserConfirmed ? (
                    <button
                      onClick={() => {
                        setPaymentUserConfirmed(true);
                        startPollingPaymentStatus(paymentOrderNo);
                      }}
                      className="w-full px-8 py-3 bg-blue-500/80 text-white rounded-xl font-medium text-sm hover:bg-blue-500 transition-all active:scale-[0.99]"
                    >
                      我已完成支付
                    </button>
                  ) : (
                    <div className="flex flex-col items-center gap-3">
                      <div className="flex items-center gap-2 text-amber-400">
                        <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                        </svg>
                        <span className="text-[11px]">等待管理员确认收款...</span>
                      </div>
                      <p className="text-[9px] text-white/15 text-center">管理员确认收款后积分将自动到账</p>
                    </div>
                  )
                ) : (
                  <div className="flex items-center gap-2 text-white/30">
                    <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    <span className="text-[11px]">等待支付确认中...</span>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flex gap-3 w-full">
                  <button
                    onClick={() => setPaymentMethod('wechat')}
                    className={`flex-1 py-3 rounded-xl text-sm font-medium transition-all flex items-center justify-center gap-2 ${paymentMethod === 'wechat' ? 'bg-green-600/20 text-green-400 border border-green-500/30' : 'bg-white/[0.04] text-white/40 border border-white/[0.06] hover:bg-white/[0.06]'}`}
                  >
                    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor"><path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 01.213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 00.167-.054l1.903-1.114a.864.864 0 01.717-.098 10.16 10.16 0 002.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 01-1.162 1.178A1.17 1.17 0 014.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 01-1.162 1.178 1.17 1.17 0 01-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 01.598.082l1.584.926a.272.272 0 00.14.045c.134 0 .24-.11.24-.245 0-.06-.024-.12-.04-.178l-.325-1.233a.492.492 0 01.177-.554C23.025 18.265 24 16.573 24 14.71c0-3.382-3.126-5.852-7.062-5.852zm-2.89 2.76c.535 0 .969.44.969.982a.976.976 0 01-.969.983.976.976 0 01-.969-.983c0-.542.434-.983.97-.983zm4.844 0c.535 0 .969.44.969.982a.976.976 0 01-.969.983.976.976 0 01-.969-.983c0-.542.434-.983.97-.983z"/></svg>
                    微信支付
                  </button>
                  <button
                    onClick={() => setPaymentMethod('alipay')}
                    className={`flex-1 py-3 rounded-xl text-sm font-medium transition-all flex items-center justify-center gap-2 ${paymentMethod === 'alipay' ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30' : 'bg-white/[0.04] text-white/40 border border-white/[0.06] hover:bg-white/[0.06]'}`}
                  >
                    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor"><path d="M21.422 15.358c-3.32-1.326-6.092-2.786-6.092-2.786s1.348-3.284 1.348-5.688c0-1.642-1.282-2.884-2.806-2.884-1.524 0-2.806 1.242-2.806 2.884 0 1.524.744 3.296 1.534 4.692-1.264 2.416-3.476 5.574-5.866 7.398C4.834 20.4 2.906 20.824 2 20.824v2.176h20v-2.176c-1.524 0-3.796-.614-5.958-1.876 1.364-1.752 2.636-3.868 3.496-5.964 1.578.722 3.634 1.546 5.884 2.374v2.076c0 .556-.448 1.004-1.004 1.004h-.42v2.186h.42c1.764 0 3.19-1.428 3.19-3.19v-2.522l.398-.146v-2.528z"/></svg>
                    支付宝
                  </button>
                </div>

                <button
                  onClick={handleSubmitPayment}
                  disabled={paymentSubmitting}
                  className="w-full px-8 py-3 bg-blue-500/80 text-white rounded-xl font-medium text-sm hover:bg-blue-500 transition-all active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {paymentSubmitting ? '创建订单中...' : `确认支付 ${itemPrice}`}
                </button>

                <p className="text-[9px] text-white/15 text-center">点击后将生成支付二维码，扫码完成支付后积分自动到账</p>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderSubscription = () => {
    if (isCheckout) return renderCheckout();

    const tierInfo: Record<UserTier, { name: string; color: string; icon: string }> = {
      free: { name: '免费用户', color: 'text-slate-500', icon: '🌱' },
      beta: { name: 'Beta 用户', color: 'text-purple-500', icon: '🎯' },
      basic: { name: '基础级', color: 'text-sky-600', icon: '⭐' },
      pro: { name: 'PRO 级', color: 'text-theme', icon: '💎' },
      plus: { name: 'PLUS 级', color: 'text-emerald-600', icon: '👑' },
      dev: { name: '开发人员', color: 'text-orange-500', icon: '🛠️' }
    };

    const currentTier = tierInfo[userTier];

    const individualPlans = [
      { id: 'free', name: '免费用户 (Free)', prices: { monthly: '¥0', quarterly: '¥0', yearly: '¥0' }, features: ['200 赠送积分/日', '视频生成：禁止', '仅限带水印下载', '历史保留 1 天'], badge: 'Trial' },
      { id: 'basic', name: '基础级 (Basic)', prices: { monthly: '¥39', quarterly: '¥99', yearly: '¥399' }, features: ['400 赠送积分/日', '视频：5 次/日 (快速)', '图像 10 次/日无水印', '保留 7 天'], badge: 'Stable' },
      { id: 'pro', name: 'PRO 级 (PRO)', prices: { monthly: '¥89', quarterly: '¥229', yearly: '¥899' }, features: ['1500 赠送积分/日', '视频：16 次/日 (全引擎)', '图像无限/视频 5 次无水印', '保留 30 天'], badge: 'Pro' },
      { id: 'plus', name: 'PLUS 级 (PLUS)', prices: { monthly: '¥199', quarterly: '¥499', yearly: '¥1999' }, features: ['2000 赠送积分/日', '视频：50 次/日 (全引擎)', '全功能无限无水印', '永久云端存储'], badge: 'Elite' }
    ];

    const topupOptions = [
      { amount: 100, price: '¥1' },
      { amount: 200, price: '¥2' },
      { amount: 500, price: '¥5' },
      { amount: 1000, price: '¥10' },
      { amount: 2000, price: '¥20' },
      { amount: 5000, price: '¥50' },
    ];

    const handleTopupClick = (amount: number, price: string) => {
      setSelectedTopup({ amount, price });
      setSelectedPlan(null);
      setIsCheckout(true);
    };

    return (
      <div className="space-y-12 animate-in fade-in duration-500">
        {/* Current Status Header */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-slate-50 dark:bg-slate-950/40 p-8 rounded-[2.5rem] border border-slate-200 dark:border-white/5 flex items-center gap-6 md:col-span-1">
            <div className="w-16 h-16 rounded-3xl bg-white dark:bg-slate-900 shadow-xl flex items-center justify-center text-3xl">
              {currentTier.icon}
            </div>
            <div className="space-y-1">
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">当前账户等级</p>
              <h4 className={`text-xl font-black italic ${currentTier.color}`}>{currentTier.name}</h4>
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-950/40 p-8 rounded-[2.5rem] border border-slate-200 dark:border-white/5 flex flex-col justify-center md:col-span-2">
            <div className="flex justify-between items-end">
              <div className="space-y-1">
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">可用积分余额 / Points Balance</p>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-black text-theme">{points.total_balance ?? Math.max(0, (points.bonus || 0) + (points.purchased || 0) - (points.totalConsumed || 0))}</span>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Points</span>
                </div>
              </div>
              <div className="flex gap-4 text-right">
                <div className="space-y-0.5">
                  <p className="text-[9px] font-black text-slate-400 uppercase">赠送积分</p>
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">{points.bonus || 0}</p>
                </div>
                <div className="w-px h-8 bg-slate-200 dark:bg-slate-800" />
                <div className="space-y-0.5">
                  <p className="text-[9px] font-black text-slate-400 uppercase">购买积分</p>
                  <p className="text-xs font-bold text-theme">{points.purchased}</p>
                </div>
                <div className="w-px h-8 bg-slate-200 dark:bg-slate-800" />
                <div className="space-y-0.5">
                  <p className="text-[9px] font-black text-slate-400 uppercase">已消耗</p>
                  <p className="text-xs font-bold text-rose-500">{points.totalConsumed || 0}</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="flex items-center gap-4">
            <div className="h-px flex-1 bg-slate-100 dark:bg-slate-800" />
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-[0.3em]">订阅方案选择 / Subscription Plans</span>
            <div className="h-px flex-1 bg-slate-100 dark:bg-slate-800" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            {individualPlans.map(plan => (
              <div 
                key={plan.id}
                onMouseEnter={() => setHoveredPlan(plan.id)}
                onMouseLeave={() => setHoveredPlan(null)}
                className={`p-8 rounded-[2.5rem] border-2 flex flex-col transition-all hover:shadow-xl ${
                  userTier === plan.id 
                    ? 'bg-theme text-white border-theme-light shadow-2xl scale-105 z-10'
                    : hoveredPlan === plan.id || (hoveredPlan === null && plan.id === 'basic')
                      ? 'bg-theme text-white border-theme shadow-2xl scale-105 z-10'
                      : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-white/5'
                }`}
              >
                <div className="flex justify-between items-start mb-6">
                  <span className="px-3 py-1 rounded-full text-[8px] font-black uppercase tracking-widest bg-white text-theme">{plan.badge}</span>
                </div>
                <h4 className="text-lg font-black italic mb-2">{plan.name}</h4>
                <div className="flex items-baseline gap-1 mb-8">
                  <span className="text-3xl font-black">{plan.prices[billingCycle]}</span>
                  <span className="text-xs opacity-60 uppercase">/ {billingCycle === 'monthly' ? '月' : billingCycle === 'quarterly' ? '季' : '年'}</span>
                </div>
                <ul className="space-y-4 mb-10 flex-1">
                  {plan.features.map(f => (
                    <li key={f} className="flex items-start gap-3 text-[11px] font-medium leading-tight">
                      <svg className="w-3.5 h-3.5 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
                      {f}
                    </li>
                  ))}
                </ul>
                <button 
                  onClick={() => { setSelectedPlan(plan); setIsCheckout(true); }}
                  className="w-full py-4 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all active:scale-95 bg-white text-theme hover:bg-slate-50"
                >
                  立即订阅
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          <div className="flex items-center gap-4">
            <div className="h-px flex-1 bg-slate-100 dark:bg-slate-800" />
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-[0.3em]">积分加油包 / Top-up Points</span>
            <div className="h-px flex-1 bg-slate-100 dark:bg-slate-800" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {topupOptions.map(opt => (
              <button 
                key={opt.amount}
                onClick={() => handleTopupClick(opt.amount, opt.price)}
                className="p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] flex items-center justify-between hover:border-theme hover:shadow-xl transition-all group"
              >
                <div className="text-left">
                  <h5 className="text-xl font-black text-slate-900 dark:text-white italic">+{opt.amount} <span className="text-xs font-bold text-slate-400 uppercase not-italic">Points</span></h5>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">永久有效 / Never Expires</p>
                </div>
                <div className="px-6 py-2 bg-slate-100 dark:bg-slate-800 group-hover:bg-theme group-hover:text-white rounded-xl text-sm font-black transition-all">
                  {opt.price}
                </div>
              </button>
            ))}
            
            {/* Custom Top-up */}
            <div className="p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] flex items-center justify-between hover:border-theme transition-all">
              <div className="text-left flex-1 mr-4">
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">自定义金额 / Custom Amount</p>
                <div className="flex items-center gap-2">
                  <span className="text-xl font-black text-slate-900 dark:text-white">¥</span>
                  <input 
                    type="number" 
                    value={customTopup}
                    onChange={(e) => setCustomTopup(e.target.value)}
                    placeholder="输入金额"
                    className="w-full bg-transparent text-xl font-black outline-none border-b border-slate-200 dark:border-slate-800 focus:border-theme transition-colors"
                  />
                </div>
                {customTopup && (
                  <p className="text-[10px] font-bold text-theme-light uppercase mt-2">预计获得: {parseInt(customTopup) * 100 || 0} Points</p>
                )}
              </div>
              <button 
                disabled={!customTopup || parseInt(customTopup) <= 0}
                onClick={() => { 
                  const price = `¥${customTopup}`;
                  const amount = parseInt(customTopup) * 100;
                  handleTopupClick(amount, price);
                  setCustomTopup('');
                }}
                className="px-6 py-4 bg-theme text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-theme-light transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-theme"
              >
                充值
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderAbout = () => (
    <div className="space-y-8 animate-in slide-in-from-left-4 duration-500">
      <div className="flex flex-col md:flex-row gap-8 items-start">
        <div className="w-24 h-24 rounded-full shrink-0 overflow-hidden border" style={{ borderColor: 'var(--border-color)' }}>
          <img src="/public/archi01.png" alt="KBITAI" className="w-full h-full object-cover" />
        </div>
        <div className="space-y-5 flex-1">
          <h3 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>关于我们 <span className="font-normal text-base" style={{ color: 'var(--text-tertiary)' }}>About Us</span></h3>
          <div className="space-y-4 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            <p>由 <span className="font-medium" style={{ color: 'var(--text-primary)' }}>匡形无界智能科技开发团队（KBITAI）</span> 研发。</p>
            <p>作为新一代专业级 AI 图像架构中枢，我们通过底层逻辑内核，为建筑空间、工业设计、视觉艺术及角色概念提供高保真全域渲染与动态演化支持。</p>
            <p className="border-l-2 border-blue-500/30 pl-4" style={{ color: 'var(--theme-primary)' }}>核心价值观：设计有形，科技无界。</p>
          </div>
          <div className="pt-4 border-t" style={{ borderColor: 'var(--border-color)' }}>
            <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>官方联系邮箱：<span className="font-mono" style={{ color: 'var(--text-secondary)' }}>kbit_ai@126.com</span></p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 md:p-10 animate-in fade-in duration-300">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-xl" onClick={onClose} />
      <div className="relative w-full max-w-6xl h-full max-h-[90vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden" style={{ 
        backgroundColor: 'var(--bg-primary)',
        borderColor: 'var(--border-color)',
        borderWidth: '1px',
        borderStyle: 'solid'
      }}>
        <div className="px-6 py-4 flex items-center justify-between" style={{ 
          borderBottomWidth: '1px', 
          borderBottomStyle: 'solid', 
          borderBottomColor: 'var(--border-color)'
        }}>
          <div className="flex items-center gap-4">
             <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ 
               backgroundColor: 'var(--bg-secondary)',
               borderColor: 'var(--border-color)',
               borderWidth: '1px',
               borderStyle: 'solid',
               color: 'var(--text-secondary)'
             }}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924-1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <circle cx="12" cy="12" r="3" strokeWidth={2} />
                </svg>
             </div>
             <h2 className="text-xl font-semibold tracking-tight" style={{ 
               color: 'var(--text-primary)'
             }}>{t.settings.title} <span style={{ 
               color: 'var(--text-tertiary)'
             }} className="font-normal text-base">{t.settings.subtitle}</span></h2>
          </div>
          <button onClick={onClose} className="w-10 h-10 rounded-xl flex items-center justify-center transition-all hover:bg-white/5" style={{ color: 'var(--text-tertiary)' }}>
             <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={3} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="flex-1 flex min-h-0">
          <div className="w-56 p-4 flex flex-col gap-1 shrink-0" style={{ borderRight: '1px solid var(--border-color)' }}>
            {[
              { id: 'prefs',     label: t.settings.tabs.preferences, icon: <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M4.098 19.902a3.75 3.75 0 005.304 0l6.401-6.402M6.75 21A3.75 3.75 0 013 17.25V4.125C3 3.504 3.504 3 4.125 3h5.25c.621 0 1.125.504 1.125 1.125v4.072M6.75 21a3.75 3.75 0 003.75-3.75V8.197M6.75 21h13.125c.621 0 1.125-.504 1.125-1.125v-5.25c0-.621-.504-1.125-1.125-1.125h-4.072M10.5 8.197l2.88-2.88c.438-.439 1.15-.439 1.59 0l3.712 3.713c.44.44.44 1.152 0 1.59l-2.879 2.88M6.75 17.25h.008v.008H6.75v-.008z" /></svg> },
              { id: 'account',   label: t.settings.tabs.account, icon: <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" /></svg> },
              { id: 'sub',       label: t.settings.tabs.subscription, icon: <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" /></svg> },
              { id: 'agreement', label: t.settings.tabs.agreement, icon: <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" /></svg> },
              { id: 'about',     label: t.settings.tabs.about, icon: <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" /></svg> },
              { id: 'system',    label: '核心指令', icon: <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M17.25 6.75L22.5 12l-5.25 5.25m-10.5 0L1.5 12l5.25-5.25m7.5-3l-4.5 16.5" /></svg>, hidden: !isSystemVisible }
            ].filter(tabItem => !tabItem.hidden).map(tab => (
              <button key={tab.id} onClick={() => { setActiveTab(tab.id as any); setIsCheckout(false); }}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all hover:bg-white/5 ${activeTab === tab.id ? 'bg-theme/10 ring-1 ring-theme/30' : ''}`}
                style={{ color: activeTab === tab.id ? 'var(--theme-primary)' : 'var(--text-secondary)' }}>
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-8 custom-scrollbar">
            {activeTab === 'prefs' && (
              <div className="space-y-8">
                <div>
                  <h3 className="text-base font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>{t.settings.preferences.title}</h3>
                  <p className="text-[10px] uppercase tracking-widest" style={{ color: 'var(--text-tertiary)' }}>{t.settings.preferences.subtitle}</p>
                </div>

                {/* 主题效果演示区 */}
                <div className="p-6 rounded-xl space-y-4" style={{ 
                  border: '2px solid var(--border-color)',
                  backgroundColor: 'var(--bg-secondary)'
                }}>
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{t.settings.preferences.themePreview}</h4>
                      <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>{t.settings.preferences.themePreviewDesc}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-12 h-12 rounded-lg" style={{ backgroundColor: 'var(--theme-primary)', boxShadow: '0 4px 12px var(--theme-shadow)' }}></div>
                      <div className="w-12 h-12 rounded-lg" style={{ backgroundColor: 'var(--theme-primary-light)', boxShadow: '0 4px 12px var(--theme-shadow)' }}></div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button className="px-4 py-2 rounded-lg transition-all" style={{ backgroundColor: 'var(--theme-primary)', color: '#ffffff' }}>
                      {t.buttons.themeButton}
                    </button>
                    <button className="px-4 py-2 border-2 rounded-lg transition-all" style={{ borderColor: 'var(--theme-primary)', color: 'var(--theme-primary)' }}>
                      {t.buttons.borderButton}
                    </button>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-tertiary)' }}>
                    <div className="h-full rounded-full" style={{ width: '66%', backgroundColor: 'var(--theme-primary)', boxShadow: '0 0 8px var(--theme-shadow)' }}></div>
                  </div>
                </div>

                {/* 主题风格 */}
                <div className="space-y-4">
                  <div>
                    <label className="text-[10px] font-medium uppercase tracking-widest" style={{ color: 'var(--text-tertiary)' }}>{t.settings.preferences.theme}</label>
                    <p className="text-[9px] mt-1" style={{ color: 'var(--text-tertiary)' }}>{t.settings.preferences.themeDesc}</p>
                  </div>
                  <div className="grid grid-cols-6 gap-3">
                    {[
                      { id: 'dark', name: t.settings.themes.dark, color: '#3B82F6', lightColor: '#60A5FA', icon: '✦' },
                      { id: 'indigo', name: t.settings.themes.indigo, color: '#8B5CF6', lightColor: '#A78BFA', icon: '💜' },
                      { id: 'ocean', name: t.settings.themes.ocean, color: '#06B6D4', lightColor: '#22D3EE', icon: '🌊' },
                      { id: 'forest', name: t.settings.themes.forest, color: '#10B981', lightColor: '#34D399', icon: '🌲' },
                      { id: 'sunset', name: t.settings.themes.sunset, color: '#F59E0B', lightColor: '#FBBF24', icon: '🌅' },
                      { id: 'minimal', name: t.settings.themes.minimal, color: '#6B7280', lightColor: '#9CA3AF', icon: '⚪' }
                    ].map(theme => (
                      <button
                        key={theme.id}
                        onClick={() => onPreferencesChange({...preferences, theme: theme.id as AppTheme})}
                        className={`relative p-3 rounded-xl border-2 transition-all duration-300 hover:scale-110 hover:shadow-xl group ${
                          preferences.theme === theme.id
                            ? 'shadow-lg shadow-blue-500/30 scale-105'
                            : 'hover:border-border-hover'
                        }`}
                        style={preferences.theme === theme.id ? {
                          borderColor: theme.color,
                          backgroundColor: `${theme.color}20`,
                          boxShadow: `0 0 20px ${theme.color}40`
                        } : {
                          borderColor: 'var(--border-color)',
                          backgroundColor: 'var(--bg-secondary)'
                        }}
                      >
                        <div className="relative">
                          <div
                            className="w-10 h-10 rounded-lg mx-auto mb-2 shadow-lg transition-transform group-hover:scale-110"
                            style={{
                              background: `linear-gradient(135deg, ${theme.color}, ${theme.lightColor})`,
                              boxShadow: `0 4px 12px ${theme.color}60`
                            }}
                          />
                          <div className="absolute inset-0 flex items-center justify-center text-xl opacity-0 group-hover:opacity-100 transition-opacity">
                            {theme.icon}
                          </div>
                        </div>
                        <p className="text-[9px] font-medium text-center transition-colors" style={{ color: 'var(--text-secondary)' }}>{theme.name}</p>
                        {preferences.theme === theme.id && (
                          <div className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center animate-pulse"
                            style={{ backgroundColor: theme.color }}>
                            <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 亮/暗模式切换 */}
                <div className="flex items-center justify-between p-3 rounded-xl" style={{ 
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-secondary)'
                }}>
                  <div>
                    <p className="text-[10px] font-medium" style={{ color: 'var(--text-secondary)' }}>{preferences.lightMode ? '☀️ 亮色模式' : '🌙 暗色模式'}</p>
                    <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>当前主题的背景亮度</p>
                  </div>
                  <button
                    onClick={() => onPreferencesChange({...preferences, lightMode: !preferences.lightMode})}
                    className="relative w-11 h-6 rounded-full transition-colors duration-300"
                    style={{ 
                      backgroundColor: preferences.lightMode ? 'var(--theme-primary)' : 'var(--bg-tertiary)',
                      boxShadow: preferences.lightMode ? '0 0 8px var(--theme-shadow)' : 'none'
                    }}
                  >
                    <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-300" style={{ 
                      left: preferences.lightMode ? '20px' : '2px'
                    }} />
                  </button>
                </div>

                {/* 字号调整 */}
                <div className="space-y-3">
                  <div>
                    <label className="text-[10px] font-medium uppercase tracking-widest" style={{ color: 'var(--text-tertiary)' }}>{t.settings.preferences.fontSize}</label>
                    <p className="text-[9px] mt-1" style={{ color: 'var(--text-tertiary)' }}>{t.settings.preferences.fontSizeDesc}</p>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { id: 'small', name: t.settings.fontSizes.small, size: '12px', demo: '小号文字 Aa' },
                      { id: 'medium', name: t.settings.fontSizes.medium, size: '14px', demo: '标准文字 Aa' },
                      { id: 'large', name: t.settings.fontSizes.large, size: '16px', demo: '大号文字 Aa' }
                    ].map(size => (
                      <button
                        key={size.id}
                        onClick={() => onPreferencesChange({...preferences, fontSize: size.id as any})}
                        className={`p-4 border-2 rounded-xl transition-all duration-300 hover:scale-105 ${
                          preferences.fontSize === size.id
                            ? 'shadow-lg shadow-blue-500/30'
                            : 'hover:border-border-hover'
                        }`}
                        style={preferences.fontSize === size.id ? {
                          borderColor: 'var(--theme-primary)',
                          backgroundColor: 'color-mix(in srgb, var(--theme-primary) 20%, transparent)'
                        } : {
                          borderColor: 'var(--border-color)',
                          backgroundColor: 'var(--bg-secondary)'
                        }}
                      >
                        <p className="text-sm font-medium mb-2" style={{ color: 'var(--text-primary)' }}>{size.name}</p>
                        <p className="mb-1" style={{ fontSize: size.size, color: 'var(--text-secondary)' }}>{size.demo}</p>
                        <p className="text-[9px]" style={{ color: 'var(--text-tertiary)' }}>{size.size}</p>
                      </button>
                    ))}
                  </div>
                  <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg flex items-start gap-2">
                    <svg className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                    <p className="text-xs text-amber-400">{t.settings.preferences.fontSizeTip}</p>
                  </div>
                </div>

                {/* 语言选择 */}
                <div className="space-y-3">
                  <div>
                    <label className="text-[10px] font-medium uppercase tracking-widest" style={{ color: 'var(--text-tertiary)' }}>{t.settings.preferences.language}</label>
                    <p className="text-[9px] mt-1" style={{ color: 'var(--text-tertiary)' }}>{t.settings.preferences.languageDesc}</p>
                  </div>
                  {(() => {
                    const langs = [
                      { id: 'zh-CN', label: 'CN 简体中文' },
                      { id: 'en-US', label: 'EN English' },
                      { id: 'ja-JP', label: 'JP 日本語' },
                      { id: 'ko-KR', label: '🇰🇷 한국어' },
                      { id: 'es-ES', label: 'ES Español' },
                      { id: 'fr-FR', label: 'FR Français' },
                      { id: 'de-DE', label: 'DE Deutsch' },
                      { id: 'ru-RU', label: 'RU Русский' },
                    ];
                    const current = langs.find(l => l.id === (preferences.language || 'zh-CN'));
                    return (
                      <div className="relative">
                        <button
                          onClick={() => setLangDropdownOpen(o => !o)}
                          className="w-full px-3 py-2 rounded-xl text-sm border-2 outline-none flex items-center justify-between"
                          style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
                        >
                          <span>{current?.label}</span>
                          <span style={{ color: 'var(--text-tertiary)' }}>▾</span>
                        </button>
                        {langDropdownOpen && (
                          <div className="absolute z-50 w-full mt-1 rounded-xl border overflow-hidden shadow-lg"
                            style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-secondary)' }}>
                            {langs.map(lang => (
                              <button key={lang.id}
                                onClick={() => { onPreferencesChange({...preferences, language: lang.id as Language}); setLangDropdownOpen(false); }}
                                className="w-full px-3 py-2 text-sm text-left hover:opacity-80 transition-opacity"
                                style={{
                                  backgroundColor: preferences.language === lang.id ? 'color-mix(in srgb, var(--theme-primary) 20%, transparent)' : 'transparent',
                                  color: 'var(--text-primary)'
                                }}
                              >{lang.label}</button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* 重置按钮 */}
                <div className="pt-4" style={{ borderTop: '1px solid var(--border-color)' }}>
                  <button
                    onClick={() => {
                      if (window.confirm(t.settings.preferences.resetConfirm)) {
                        onPreferencesChange({
                          promptFontSize: 16,
                          chatFontSize: 14,
                          theme: 'dark',
                          language: 'zh-CN',
                          accentColor: '#3B82F6',
                          borderRadius: 'normal',
                          density: 'normal',
                          animationSpeed: 'normal',
                          showWelcomeMessage: true,
                          autoSaveHistory: true,
                          compactSidebar: false,
                          fontSize: 'medium',
                          lightMode: false
                        });
                      }
                    }}
                    className="w-full py-3 rounded-xl font-medium text-sm hover:bg-red-500/10 hover:border-red-500/30 hover:text-red-400 transition-all"
                    style={{
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-secondary)'
                    }}
                  >
                    {t.settings.preferences.resetToDefault}
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'account' && renderAccount()}
            {activeTab === 'sub' && renderSubscription()}
            {activeTab === 'about' && renderAbout()}
            {activeTab === 'agreement' && (
              <div className="space-y-6 animate-in slide-in-from-left-4 duration-500">
                <div>
                  <h3 className="text-base font-semibold text-white/80 mb-3">用户服务协议</h3>
                  <pre className="text-sm text-white/40 whitespace-pre-wrap bg-white/[0.02] border border-white/[0.06] p-5 rounded-xl max-h-[60vh] overflow-y-auto custom-scrollbar">{TERMS_OF_SERVICE}</pre>
                </div>
                <div>
                  <h3 className="text-base font-semibold text-white/80 mb-3">隐私保护政策</h3>
                  <pre className="text-sm text-white/40 whitespace-pre-wrap bg-white/[0.02] border border-white/[0.06] p-5 rounded-xl max-h-[60vh] overflow-y-auto custom-scrollbar">{PRIVACY_POLICY}</pre>
                </div>
              </div>
            )}
            {activeTab === 'system' && (
              <div className="space-y-6 animate-in fade-in duration-500">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[
                    { label: '内核版本', value: 'KBIT-CORE-V4.2.5-PRO' },
                    { label: '语义解析', value: 'Precision: 0.998' },
                    { label: '材质协议', value: 'PBR-Standard-v2.1' },
                    { label: '张量加速', value: 'ACTIVE / MULTI-THREAD' },
                    { label: '安全审计', value: 'REAL-TIME / COMPLIANT' },
                    { label: '缓存策略', value: 'LRU-OPTIMIZED' }
                  ].map(stat => (
                    <div key={stat.label} className="p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl space-y-1">
                      <p className="text-[9px] font-medium text-white/30 uppercase tracking-widest">{stat.label}</p>
                      <p className="text-xs font-medium text-white/70">{stat.value}</p>
                    </div>
                  ))}
                </div>

                <div className="pt-4 border-t border-white/[0.06] space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-0.5 min-w-0">
                      <h4 className="text-sm font-medium text-white/80">开发者模式</h4>
                      <p className="text-[10px] text-white/30 uppercase tracking-widest">
                        {isDeveloperMode ? '已开启开发者权限（无限）' : '当前为普通模式'}
                      </p>
                    </div>
                    <button onClick={() => isDeveloperMode ? onToggleDeveloper() : setShowAuthInput(!showAuthInput)}
                      className={`w-12 h-6 rounded-full transition-all duration-300 relative active:scale-95 shrink-0 ${isDeveloperMode ? 'bg-blue-500' : 'bg-slate-300 dark:bg-white/25'}`}>
                      <div className="absolute top-1 left-1 w-4 h-4 rounded-full bg-white shadow transition-transform duration-300 pointer-events-none"
                        style={{ transform: isDeveloperMode ? 'translateX(24px)' : 'translateX(0)' }} />
                    </button>
                  </div>

                  {showAuthInput && !isDeveloperMode && (
                    <div className="p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl space-y-3 animate-in slide-in-from-top-2 duration-300">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-medium text-white/30 uppercase tracking-widest">请输入授权口令</span>
                        <button onClick={() => setShowAuthInput(false)} className="text-white/30 hover:text-white/60 transition-colors">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                        </button>
                      </div>
                      <div className="flex gap-2">
                        <div className="flex-1 relative">
                          <input type={isPassVisible ? "text" : "password"} value={inputPassword}
                            onChange={(e) => setInputPassword(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const success = onToggleDeveloper(inputPassword);
                                if (success) { setInputPassword(''); setShowAuthInput(false); }
                              }
                            }}
                            placeholder="••••••••••••"
                            className="w-full bg-white/[0.04] border border-white/[0.08] rounded-xl px-4 py-2 text-sm outline-none focus:border-white/20 text-white/70 pr-10"
                            autoFocus />
                          <button onClick={() => setIsPassVisible(!isPassVisible)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60 transition-colors">
                            {isPassVisible ? (
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                            ) : (
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88L1 1m11 11l11 11" /></svg>
                            )}
                          </button>
                        </div>
                        <button
                          onClick={() => { 
                            const success = onToggleDeveloper(inputPassword); 
                            if (success) {
                              setInputPassword(''); 
                              setShowAuthInput(false); 
                            }
                          }}
                          className="px-4 py-2 bg-blue-500/80 text-white rounded-xl text-[10px] font-medium hover:bg-blue-500 transition-all"
                        >
                          确认
                        </button>
                      </div>
                    </div>
                  )}

                  {isDeveloperMode && (
                    <div className="p-3 bg-blue-500/5 border border-blue-500/20 rounded-xl animate-in fade-in">
                      <div className="flex items-center gap-2 text-[11px] text-blue-400 font-medium">
                        <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z" /></svg>
                        开发者模式已开启：无限权限。
                      </div>
                    </div>
                  )}

                  <div className="pt-4 border-t border-white/[0.06] space-y-4">
                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-0.5 min-w-0">
                        <h4 className="text-sm font-medium text-white/80">第三方网关分流 {isDeveloperMode ? '' : '(需开发者权限)'}</h4>
                        <p className="text-[10px] text-white/30 uppercase tracking-widest">
                          {useThirdPartyGateway ? '已开启商业矩阵 + 第三方网关' : '已开启开发模式 + 官方通道'}
                        </p>
                      </div>
                      <button onClick={() => isDeveloperMode && onToggleGateway(!useThirdPartyGateway)} disabled={!isDeveloperMode}
                        className={`w-12 h-6 rounded-full transition-all duration-300 relative active:scale-95 shrink-0 ${!isDeveloperMode ? 'opacity-30 cursor-not-allowed' : ''} ${useThirdPartyGateway ? 'bg-blue-500' : 'bg-slate-300 dark:bg-white/25'}`}>
                        <div className="absolute top-1 left-1 w-4 h-4 rounded-full bg-white shadow transition-transform duration-300 pointer-events-none"
                          style={{ transform: useThirdPartyGateway ? 'translateX(24px)' : 'translateX(0)' }} />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-0.5 min-w-0">
                        <h4 className="text-sm font-medium text-white/80">显示开发监控窗口</h4>
                        <p className="text-[10px] text-white/30 uppercase tracking-widest">
                          {showTokenMonitor ? '已开启实时 Token 流量监控' : '已关闭开发监控窗口'}
                        </p>
                      </div>
                      <button onClick={() => onToggleTokenMonitor(!showTokenMonitor)}
                        className={`w-12 h-6 rounded-full transition-all duration-300 relative active:scale-95 shrink-0 ${showTokenMonitor ? 'bg-blue-500' : 'bg-slate-300 dark:bg-white/25'}`}>
                        <div className="absolute top-1 left-1 w-4 h-4 rounded-full bg-white shadow transition-transform duration-300 pointer-events-none"
                          style={{ transform: showTokenMonitor ? 'translateX(24px)' : 'translateX(0)' }} />
                      </button>
                    </div>

                    <div className="pt-6 border-t border-slate-100 dark:border-slate-800/60">
                      <div className="flex items-center justify-between">
                        <div className="space-y-1">
                          <h4 className="text-sm font-black italic">用量统计与限流</h4>
                          <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
                            从后端获取实时用量数据，                          </p>
                        </div>
                        <button 
                          onClick={async () => {
                            const testUserId = 'test_user_' + Date.now();
                            const stats = await Ph8UsageService.fetchUsageFromBackend(testUserId);
                            if (stats && stats.quota) {
                              const q = stats.quota;
                              window.alert(`✅ 后端连接成功！\n\n等级: ${q.tier}\n今日已用: ${Ph8UsageService.formatUsageDisplay(q.daily_tokens_used)}\n今日限额: ${Ph8UsageService.formatUsageDisplay(q.daily_token_limit)}\n本月已用: ${Ph8UsageService.formatUsageDisplay(q.monthly_tokens_used)}\n本月限额: ${Ph8UsageService.formatUsageDisplay(q.monthly_token_limit)}\n累计用量: ${Ph8UsageService.formatUsageDisplay(q.total_tokens_used)}`);
                            } else {
                              window.alert('❌ 后端连接失败\n\n请确保：\n1. 后端服务已启动\n2. 数据库已配置\n3. 网络连接正常');
                            }
                          }}
                          className="px-4 py-2 bg-blue-500/80 text-white rounded-xl text-[10px] font-medium hover:bg-blue-500 transition-all"
                        >
                          测试后端
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <SystemSpec 
                  versionHistory={versionHistory}
                  currentPresets={currentPresets}
                  onRollback={onRollback}
                  onUpdate={onUpdateInstructions}
                  models={models}
                  onModelsChange={onModelsChange}
                  activeModelId={activeModelId}
                  onActiveModelChange={onActiveModelChange}
                />
              </div>
            )}
          </div>
        </div>
      </div>

    </div>
  );
};

export default SettingsPanel;
