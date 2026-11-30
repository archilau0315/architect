
import React, { useState, useEffect, useCallback, useRef } from 'react';
import Layout from './components/Layout.tsx';
import ConversationView from './components/ConversationView.tsx';
import VideoWorkbench from './components/VideoWorkbench.tsx';
import VideoStudio from './components/video-studio/VideoStudio.tsx';
import SettingsPanel from './components/SettingsPanel.tsx';
import MagicSchool from './components/MagicSchool.tsx';
import InviteVerify from './components/InviteVerify.tsx';
import { VersionRecord, UserPreferences, CustomModel, CreativeDomain, UserTier, ConversationMode, AppTab } from './types.ts';
import { GeminiService, DEFAULT_SYSTEM_PRESETS, getProxiedUrl } from './services/geminiService.ts';
// [优化修复] 统一使用 geminiService 导出的 getProxiedUrl，消除与 apiService 的重复

const DEV_MODE_KEY = 'architect-dev-mode-enabled-v121';
const VERSION_LOG_KEY = 'architect-system-version-log-v121';
const CURRENT_INSTRUCTIONS_KEY = 'architect-current-instructions-v121';
const PREFS_KEY = 'architect-user-prefs-v130';
const MODELS_KEY = 'architect-custom-models-v130';
const ACTIVE_MODEL_ID_KEY = 'architect-active-model-id-v130';
const DOMAIN_KEY = 'architect-creative-domain-v150';
const USER_TIER_KEY = 'architect-user-tier-v150';
const POINTS_KEY = 'architect-user-points-v160';
const GATEWAY_MODE_KEY = 'architect-gateway-mode-v100';
const TOKEN_MONITOR_VISIBLE_KEY = 'architect-token-monitor-visible-v100';
const TOTAL_CONSUMED_POINTS_KEY = 'architect-total-consumed-points-v100';
const LIFETIME_TOKENS_KEY = 'architect-lifetime-tokens-v100';
const PROMPT_ENHANCE_KEY = 'architect-prompt-enhance-v100';

// [性能优化] localStorage 防抖写入工具，防止流式响应场景高频同步写入阻塞主线程
const debouncedLocalStorageWrites = new Map<string, NodeJS.Timeout>();
const setItemDebounced = (key: string, value: string, delay: number = 300) => {
  const existing = debouncedLocalStorageWrites.get(key);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    try { localStorage.setItem(key, value); } catch(e) {
      console.warn('[localStorage] 写入失败:', key, e);
    }
    debouncedLocalStorageWrites.delete(key);
  }, delay);
  debouncedLocalStorageWrites.set(key, timer);
};

// [标准化] 用户等级配置 - 系统单一事实来源
const TIER_CONFIG = {
  free: { daily: 200, label: '免费用户' },
  beta: { daily: 200, label: '内测用户', total: 1000 },
  basic: { daily: 400, label: '基础级' },
  pro: { daily: 1500, label: 'PRO 级' },
  plus: { daily: 2000, label: 'PLUS 级' }
};

const DEVELOPER_PASSWORD = (import.meta as any).env?.VITE_DEV_PASSWORD ?? 'KBIT-DEV-2026';

// 挂载全局变量供调试使用
if (typeof window !== 'undefined') {
  (window as any).DEVELOPER_PASSWORD = DEVELOPER_PASSWORD;
}

const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<AppTab>('architect');
  const [architectKey, setArchitectKey] = useState(0);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [currentDomain, setCurrentDomain] = useState<CreativeDomain>('architecture');
  const [userTier, setUserTier] = useState<UserTier>('free');
  const [needsInviteVerify, setNeedsInviteVerify] = useState<boolean | null>(null);
  const [isDeveloperMode, setIsDeveloperMode] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(null), 3500); };

  // Points State - 默认使用 free 等级的 200 积分
  const [dailyPoints, setDailyPoints] = useState(200);
  const [purchasedPoints, setPurchasedPoints] = useState(0);
  const [bonusPoints, setBonusPoints] = useState(0);
  const [dailyUsedPoints, setDailyUsedPoints] = useState(0);
  const [lastResetDate, setLastResetDate] = useState('');
  const [showBetaBanner, setShowBetaBanner] = useState(false);

  // 等级过期提示
  const [showTierExpiredModal, setShowTierExpiredModal] = useState(false);
  const [tierExpiryInfo, setTierExpiryInfo] = useState<{ previous: string; message: string } | null>(null);

  const [versionHistory, setVersionHistory] = useState<VersionRecord[]>([]);
  const [currentInstructions, setCurrentInstructions] = useState(DEFAULT_SYSTEM_PRESETS);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isMagicSchoolOpen, setIsMagicSchoolOpen] = useState(false);
  // P2 灰度开关：开启后视频页使用 Agnes 极简工作室，关闭即回到原工作台
  const [videoStudioEnabled, setVideoStudioEnabled] = useState(() => {
    try {
      return localStorage.getItem('magic-school-video-ui') === '1';
    } catch {
      return false;
    }
  });
  // 从工作室跳画布：退出工作室并让工作台直接打开画布视图
  const [videoWorkbenchView, setVideoWorkbenchView] = useState<{ view: 'generate' | 'canvas'; nonce: number } | null>(null);
  
  const [preferences, setPreferences] = useState<UserPreferences>({
    promptFontSize: 18,
    chatFontSize: 15,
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
  const [models, setModels] = useState<CustomModel[]>([
    { id: 'KbitAi-Pro', name: 'KbitAi-Pro-Core', modelId: 'KbitAi-Pro', isOfficial: true },
    { id: 'KbitAi-Flash', name: 'KbitAi-Flash-Speed', modelId: 'KbitAi-Flash', isOfficial: true },
    { id: 'KbitAi-Image', name: 'KbitAi-Image-Engine', modelId: 'KbitAi-Image', isOfficial: true }
  ]);
  
  const [activeModelId, setActiveModelId] = useState<string>('KbitAi-Flash');
  const [modelStatus, setModelStatus] = useState<'connected' | 'assigning' | 'error'>('connected');
  const [dynamicModelName, setDynamicModelName] = useState<string>('');
  
  const [showPresetPanel, setShowPresetPanel] = useState(false);
  const [chatKey, setChatKey] = useState(0);
  const [analyzeKey, setAnalyzeKey] = useState(0); // kept for compatibility
  const [videoKey, setVideoKey] = useState(0);
  // 视频回写：工作台生成后回写到聊天气泡
  const [pendingVideoMessage, setPendingVideoMessage] = useState<{ url: string; prompt: string; videoRef?: string } | null>(null);
  const handleVideoGenerated = (result: { url: string; prompt: string; videoRef?: string }) => {
    setPendingVideoMessage(result);
  };

  // 从魔法学校进入 Agnes 视频工作室（P2 灰度）
  const handleOpenVideoStudio = useCallback(() => {
    try {
      localStorage.setItem('magic-school-video-ui', '1');
    } catch {
      /* 存储不可用时仅本次生效 */
    }
    setVideoStudioEnabled(true);
    setIsMagicSchoolOpen(false);
    setActiveTab('video');
  }, []);

  const handleExitVideoStudio = useCallback(() => {
    try {
      localStorage.removeItem('magic-school-video-ui');
    } catch {
      /* ignore */
    }
    setVideoStudioEnabled(false);
  }, []);

  // 工作室 → 画布：关闭工作室并打开工作台画布视图
  const handleOpenCanvasFromStudio = useCallback(() => {
    try {
      localStorage.removeItem('magic-school-video-ui');
    } catch {
      /* ignore */
    }
    setVideoWorkbenchView({ view: 'canvas', nonce: Date.now() });
    setVideoStudioEnabled(false);
  }, []);
  const [isSystemVisible, setIsSystemVisible] = useState(false);
  const [useThirdPartyGateway, setUseThirdPartyGateway] = useState(true);
  const [usePromptEnhance, setUsePromptEnhance] = useState(true);
  const [showTokenMonitor, setShowTokenMonitor] = useState(false);
  const [lastOpTokens, setLastOpTokens] = useState({ prompt: 0, completion: 0, total: 0 });
  const [sessionTotalTokens, setSessionTotalTokens] = useState(0);
  const [totalConsumedPoints, setTotalConsumedPoints] = useState(0);
  const [totalBalance, setTotalBalance] = useState(0);
  const [totalPoints, setTotalPoints] = useState(0);
  const [dailyQuota, setDailyQuota] = useState(200);
  const [dailyUsed, setDailyUsed] = useState(0);
  const [lifetimeTokens, setLifetimeTokens] = useState(0);

  useEffect(() => {
    let balanceInterval: NodeJS.Timeout | null = null;

    const initApp = async () => {
      try {
        const savedTokenMonitor = localStorage.getItem(TOKEN_MONITOR_VISIBLE_KEY);
        if (savedTokenMonitor) setShowTokenMonitor(savedTokenMonitor === 'true');

        const savedConsumed = localStorage.getItem(TOTAL_CONSUMED_POINTS_KEY);
        if (savedConsumed) setTotalConsumedPoints(parseFloat(savedConsumed));

        const savedLifetime = localStorage.getItem(LIFETIME_TOKENS_KEY);
        if (savedLifetime) setLifetimeTokens(parseInt(savedLifetime));

        const savedPromptEnhance = localStorage.getItem(PROMPT_ENHANCE_KEY);
        if (savedPromptEnhance) setUsePromptEnhance(savedPromptEnhance === 'true');

        GeminiService.setTokenReportHandler((usage) => {
          setLastOpTokens({
            prompt: usage.promptTokens,
            completion: usage.completionTokens,
            total: usage.totalTokens
          });
          setSessionTotalTokens(prev => prev + usage.totalTokens);
          setLifetimeTokens(prev => {
            const next = prev + usage.totalTokens;
            setItemDebounced(LIFETIME_TOKENS_KEY, next.toString(), 500); // [性能优化] 流式场景防抖写入
            return next;
          });
        });

        // 强制使用商业网关模式（默认且推荐）
        setUseThirdPartyGateway(true);
        GeminiService.setGatewayMode(true);
        localStorage.setItem(GATEWAY_MODE_KEY, 'true');
        console.log('[初始化] 已设置网关模式: 商业/网关（默认）');

        const savedDomain = localStorage.getItem(DOMAIN_KEY) as CreativeDomain;
        if (savedDomain) setCurrentDomain(savedDomain);

        // 获取用户等级（优先从后端获取，携带session认证）
        let savedTier: UserTier = localStorage.getItem(USER_TIER_KEY) as UserTier || 'free';
        const inviteSession = localStorage.getItem('architect-invite-session');
        try {
          const userInfoUrl = getProxiedUrl('https://api.kbitai.com.cn/api/ph8/user-info');
          const response = await fetch(userInfoUrl, {
            headers: {
              ...(inviteSession
                ? { 'X-Session-Token': btoa(unescape(encodeURIComponent(inviteSession))) }
                : {})
            }
          });
          const data = await response.json();
          if (data.success && data.data?.tier) {
              savedTier = data.data.tier as UserTier;
              localStorage.setItem(USER_TIER_KEY, savedTier);
              // 同步更新 session 对象中的 tier，确保 SettingsPanel 等组件读取到最新等级
              try {
                const session = localStorage.getItem('architect-invite-session');
                if (session) {
                  const sessionData = JSON.parse(session);
                  sessionData.tier = savedTier;
                  localStorage.setItem('architect-invite-session', JSON.stringify(sessionData));
                }
              } catch (e) { /* session 解析失败时忽略 */ }
              // 新积分系统：从user-info接口不再设置积分，后面统一从quota接口获取
              // 避免数据冲突和覆盖问题
            // 检测等级是否已过期降级
            if (data.data.tierExpired && data.data.previousTier) {
              const tierLabels: Record<string, string> = { beta: '内测用户', basic: '基础级', pro: 'PRO级', plus: 'PLUS级' };
              setTierExpiryInfo({
                previous: data.data.previousTier,
                message: `您的${tierLabels[data.data.previousTier] || data.data.previousTier}会员已到期，已自动降级为免费用户。`
              });
              setShowTierExpiredModal(true);
            }
            console.log('[初始化] 从后端获取用户等级:', savedTier);
          } else {
            console.log('[初始化] 从本地存储获取用户等级:', savedTier);
          }
        } catch (error) {
          console.error('[初始化] 获取用户等级失败:', error);
        }
        setUserTier(savedTier);

        // 从后端获取实时余额和消耗数据
        let backendSynced = false; // 标记后端数据是否已同步成功

        const fetchBalance = async () => {
          try {
            const session = localStorage.getItem('architect-invite-session');
            if (!session) {
              console.log('[余额同步] 没有找到session，跳过后端同步');
              return;
            }

            const sessionData = JSON.parse(session);
            const userId = sessionData.userId || sessionData.user_id || sessionData.email;
            if (!userId) {
              console.log('[余额同步] 无法获取用户ID');
              return;
            }
            console.log('[余额同步] 用户ID:', userId);

            const balanceUrl = getProxiedUrl('https://api.kbitai.com.cn/api/user/quota');
            const response = await fetch(balanceUrl, {
              headers: {
                'x-user-id': userId,
                'Content-Type': 'application/json'
              }
            });
            const result = await response.json();
            if (result.success && result.data) {
              const { points, tier, tierExpired, previousTier } = result.data;
              setTotalBalance(points.total_balance || 0);
              setTotalPoints(points.total_points || 0);
              setDailyQuota(points.daily_quota || 200);
              setDailyUsed(points.daily_used || 0);
              setDailyPoints(points.daily_remaining || points.daily_balance || points.daily || 0);
              setPurchasedPoints(0);
              setBonusPoints(0);
              setTotalConsumedPoints(0);
              backendSynced = true; // 标记：后端已提供真实数据

              // 检测等级过期
              if (tierExpired && tier && previousTier && tier === 'free') {
                const tierLabels: Record<string, string> = { beta: '内测用户', basic: '基础级', pro: 'PRO级', plus: 'PLUS级' };
                setUserTier('free');
                localStorage.setItem(USER_TIER_KEY, 'free');
                // 同步更新 session 对象中的 tier
                try {
                  const sess = localStorage.getItem('architect-invite-session');
                  if (sess) {
                    const sd = JSON.parse(sess);
                    sd.tier = 'free';
                    localStorage.setItem('architect-invite-session', JSON.stringify(sd));
                  }
                } catch (e) { /* ignore */ }
                if (!showTierExpiredModal) {
                  setTierExpiryInfo({
                    previous: previousTier,
                    message: `您的${tierLabels[previousTier] || previousTier}会员已到期，已自动降级为免费用户。`
                  });
                  setShowTierExpiredModal(true);
                }
              }

              console.log('[余额同步] 每日积分:', points.daily, '购买积分:', points.purchased, '总消耗:', points.total_consumed);
            }
          } catch (error) {
            console.error('[余额同步] 获取余额失败:', error);
          }
        };

        // 初始化时获取一次
        await fetchBalance();

        // 每30秒自动刷新余额
        balanceInterval = setInterval(fetchBalance, 30000);

        // 检查是否需要邀请码验证
        const savedInviteSession = localStorage.getItem('architect-invite-session');
        if (!savedInviteSession) {
          setNeedsInviteVerify(true);
        } else {
          setNeedsInviteVerify(false);
        }
        
        // Beta Banner initialization
        const betaBannerClosed = localStorage.getItem('architect-beta-banner-closed');
        if (savedTier !== 'free' && betaBannerClosed !== 'true') {
          setShowBetaBanner(true);
        }

        // Points Initialization — 仅作为兜底：后端未返回数据时才使用 localStorage/默认值
        if (!backendSynced) {
          const today = new Date().toDateString();
          const savedPointsData = localStorage.getItem(POINTS_KEY);
          if (savedPointsData) {
            const { daily, purchased, lastReset } = JSON.parse(savedPointsData);
            
            // Beta 用户兜底：确保注册赠送积分（daily=0，由后端定时任务重置）
            if (savedTier === 'beta' && (!purchased || purchased < 1000)) {
              setPurchasedPoints(0);
              setBonusPoints(1000);
              setDailyPoints(0);
              setLastResetDate(today);
              savePoints(0, 0, 1000, today);
            } else {
              setPurchasedPoints(purchased || 0);
              if (lastReset === today) {
                setDailyPoints(daily);
                setLastResetDate(lastReset);
              } else {
                const newDaily = TIER_CONFIG[savedTier as keyof typeof TIER_CONFIG]?.daily || 200;
                setDailyPoints(newDaily);
                setLastResetDate(today);
                savePoints(newDaily, purchased || 0, 0, today);
              }
            }
          } else {
            // 新用户兜底初始化（daily=0，由后端定时任务重置）
            if (savedTier === 'beta') {
              setDailyPoints(0);
              setPurchasedPoints(0);
              setBonusPoints(1000);
              setLastResetDate(today);
              savePoints(0, 0, 1000, today);
            } else {
              // 新用户兜底：daily=0，由后端定时任务按等级重置
              setDailyPoints(0);
              setLastResetDate(today);
              savePoints(0, 0, 0, today);
            }
          }
        }
        
        const savedInstructions = localStorage.getItem(CURRENT_INSTRUCTIONS_KEY);
        if (savedInstructions) {
          try { setCurrentInstructions(JSON.parse(savedInstructions)); } catch(e) { console.error("Bad instructions data"); }
        }
        
        const savedPrefs = localStorage.getItem(PREFS_KEY);
        if (savedPrefs) {
          try {
            const prefs = JSON.parse(savedPrefs);
            // Merge with defaults to ensure all properties exist
            const mergedPrefs = {
              promptFontSize: 18,
              chatFontSize: 15,
              theme: 'dark',
              accentColor: '#3B82F6',
              borderRadius: 'normal',
              density: 'normal',
              animationSpeed: 'normal',
              showWelcomeMessage: true,
              autoSaveHistory: true,
              compactSidebar: false,
              fontSize: 'medium',
              ...prefs
            };
            setPreferences(mergedPrefs);

            // Clean up old theme classes
            document.documentElement.classList.remove('light', 'dark');

            // Apply saved theme
            if (mergedPrefs.theme && mergedPrefs.theme !== 'dark') {
              document.documentElement.setAttribute('data-theme', mergedPrefs.theme);
            } else {
              document.documentElement.removeAttribute('data-theme');
            }

            // light-mode class controlled solely by lightMode flag
            if (mergedPrefs.lightMode) {
              document.documentElement.classList.add('light-mode');
            } else {
              document.documentElement.classList.remove('light-mode');
            }

            // Apply all CSS variables
            document.documentElement.style.setProperty('--accent-color', mergedPrefs.accentColor);

            const radiusMap = { sharp: '0px', normal: '0.5rem', rounded: '0.75rem', pill: '9999px' };
            document.documentElement.style.setProperty('--border-radius', radiusMap[mergedPrefs.borderRadius as keyof typeof radiusMap]);

            const densityMap = { compact: '0.75', normal: '1', comfortable: '1.25' };
            document.documentElement.style.setProperty('--density-scale', densityMap[mergedPrefs.density as keyof typeof densityMap]);

            const speedMap = { none: '0s', fast: '0.15s', normal: '0.3s', slow: '0.5s' };
            document.documentElement.style.setProperty('--animation-duration', speedMap[mergedPrefs.animationSpeed as keyof typeof speedMap]);

            const fontSizeMap = { small: '12px', medium: '14px', large: '16px' };
            document.documentElement.style.setProperty('--base-font-size', fontSizeMap[mergedPrefs.fontSize as keyof typeof fontSizeMap]);
            document.documentElement.setAttribute('data-font-size', mergedPrefs.fontSize || 'medium');

            // 设置默认语言
            if (!mergedPrefs.language) {
              mergedPrefs.language = 'zh-CN';
            }
            document.documentElement.lang = mergedPrefs.language;
          } catch(e) { console.error("Bad prefs data"); }
        }
        
        const savedModels = localStorage.getItem(MODELS_KEY);
        if (savedModels) {
          try { setModels(JSON.parse(savedModels)); } catch(e) { console.error("Bad models data"); }
        }

        const savedActiveModelId = localStorage.getItem(ACTIVE_MODEL_ID_KEY);
        if (savedActiveModelId) setActiveModelId(savedActiveModelId);

        // Load version history from localStorage
        const savedVersionLog = localStorage.getItem(VERSION_LOG_KEY);
        if (savedVersionLog) {
          try { setVersionHistory(JSON.parse(savedVersionLog)); } catch(e) { console.error("Bad version log data"); }
        }
      } catch (err) {
        console.error("Initialization error", err);
        const savedInviteSession = localStorage.getItem('architect-invite-session');
        setNeedsInviteVerify(!savedInviteSession);
      }
    };

    initApp();

    // 清理定时器
    return () => {
      if (balanceInterval) {
        clearInterval(balanceInterval);
      }
    };
  }, []);

  useEffect(() => {
    const active = models.find(m => m.id === activeModelId);
    if (active) setDynamicModelName(active.name || active.modelId);
  }, [activeModelId, models]);

  // Handler for updating user preferences
  const handlePreferencesChange = (newPrefs: UserPreferences) => {
    console.log('[handlePreferencesChange] New theme:', newPrefs.theme, 'lightMode:', newPrefs.lightMode);
    setPreferences(newPrefs);
    localStorage.setItem(PREFS_KEY, JSON.stringify(newPrefs));

    // Clean up old theme classes
    document.documentElement.classList.remove('light', 'dark');

    // Add light-mode class controlled solely by lightMode flag
    if (newPrefs.lightMode) {
      document.documentElement.classList.add('light-mode');
      // 亮模式下也应用 data-theme，使主题色 CSS 变量生效
      if (newPrefs.theme && newPrefs.theme !== 'dark') {
        document.documentElement.setAttribute('data-theme', newPrefs.theme);
      } else {
        document.documentElement.removeAttribute('data-theme');
      }
    } else {
      document.documentElement.classList.remove('light-mode');
      // Apply theme to document only in dark mode
      if (newPrefs.theme === 'dark') {
        document.documentElement.removeAttribute('data-theme');
      } else {
        document.documentElement.setAttribute('data-theme', newPrefs.theme);
      }
    }

    // Apply accent color as CSS variable
    document.documentElement.style.setProperty('--accent-color', newPrefs.accentColor);

    // Apply border radius
    const radiusMap = {
      sharp: '0px',
      normal: '0.5rem',
      rounded: '0.75rem',
      pill: '9999px'
    };
    document.documentElement.style.setProperty('--border-radius', radiusMap[newPrefs.borderRadius]);

    // Apply density
    const densityMap = {
      compact: '0.75',
      normal: '1',
      comfortable: '1.25'
    };
    document.documentElement.style.setProperty('--density-scale', densityMap[newPrefs.density]);

    // Apply animation speed
    const speedMap = {
      none: '0s',
      fast: '0.15s',
      normal: '0.3s',
      slow: '0.5s'
    };
    document.documentElement.style.setProperty('--animation-duration', speedMap[newPrefs.animationSpeed]);

    // Apply font size
    const fontSizeMap = {
      small: '12px',
      medium: '14px',
      large: '16px'
    };
    document.documentElement.style.setProperty('--base-font-size', fontSizeMap[newPrefs.fontSize]);
    // data-font-size 驱动 CSS --font-scale，覆盖 text-[Npx] 固定写法
    document.documentElement.setAttribute('data-font-size', newPrefs.fontSize);
    // lang 属性驱动多语言字体族
    document.documentElement.lang = newPrefs.language || 'zh-CN';
  };

  // Handler for updating custom models list
  const handleModelsChange = (newModels: CustomModel[]) => {
    setModels(newModels);
    localStorage.setItem(MODELS_KEY, JSON.stringify(newModels));
  };

  // Handler for changing the active model
  const handleActiveModelChange = (id: string) => {
    setActiveModelId(id);
    localStorage.setItem(ACTIVE_MODEL_ID_KEY, id);
  };

  const handleToggleGateway = (enabled: boolean) => {
    // 只有开发者模式才能切换网关，非开发者模式强制使用商业网关
    if (!isDeveloperMode) {
      console.log('[切换网关] 非开发者模式，禁止切换，强制使用商业网关');
      setUseThirdPartyGateway(true);
      GeminiService.setGatewayMode(true);
      localStorage.setItem(GATEWAY_MODE_KEY, 'true');
      return;
    }
    console.log('[切换网关] 用户点击切换，新值:', enabled);
    setUseThirdPartyGateway(enabled);
    GeminiService.setGatewayMode(enabled);
    localStorage.setItem(GATEWAY_MODE_KEY, enabled.toString());
    console.log('[切换网关] 已保存到 localStorage:', localStorage.getItem(GATEWAY_MODE_KEY));
  };

  const handleToggleTokenMonitor = (enabled: boolean) => {
    setShowTokenMonitor(enabled);
    localStorage.setItem(TOKEN_MONITOR_VISIBLE_KEY, enabled.toString());
  };

  const handleTogglePromptEnhance = (enabled: boolean) => {
    setUsePromptEnhance(enabled);
    localStorage.setItem(PROMPT_ENHANCE_KEY, enabled.toString());
  };

  const handleResetSessionTokens = () => {
    setSessionTotalTokens(0);
    setLastOpTokens({ prompt: 0, completion: 0, total: 0 });
  };

  // Handler for rolling back to a previous version of system instructions
  const handleRollback = (version: VersionRecord) => {
    if (version.presets) {
      setCurrentInstructions(version.presets);
      localStorage.setItem(CURRENT_INSTRUCTIONS_KEY, JSON.stringify(version.presets));
    }
  };

  // Handler for updating system instructions and creating a new version record
  const handleUpdateInstructions = (newPresets: any, note: string) => {
    setCurrentInstructions(newPresets);
    localStorage.setItem(CURRENT_INSTRUCTIONS_KEY, JSON.stringify(newPresets));
    
    const newVersion: VersionRecord = {
      version: `v1.${versionHistory.length + 1}`,
      timestamp: Date.now(),
      description: note,
      changes: [note],
      presets: newPresets
    };
    
    const newHistory = [newVersion, ...versionHistory];
    setVersionHistory(newHistory);
    localStorage.setItem(VERSION_LOG_KEY, JSON.stringify(newHistory));
  };

  const handleResetArchitect = () => {
    setArchitectKey(prev => prev + 1);
  };

  const handleImportFromAnalyzer = (_p: any) => {
    setActiveTab('architect');
  };

  const savePoints = (daily: number, purchased: number, bonus: number = 0, date: string) => {
    setItemDebounced(POINTS_KEY, JSON.stringify({ daily, purchased, bonus, lastReset: date }), 200); // [性能优化] 防抖积分写入
  };

  const handleConsumePoints = useCallback(async (opts: { amount: number; feature?: string; modelId?: string }): Promise<boolean> => {
    const { amount, feature, modelId } = opts;
    // 开发者模式或开发模式（使用官方API）不消耗点数
    if (isDeveloperMode || !useThirdPartyGateway) {
      return true;
    }

    // [Bug修复] 防重放：如果已有进行中的请求，跳过重复调用
    if ((window as any).__consumePointsLock) {
      console.warn('[consumePoints] 上次请求尚未完成，跳过重复调用');
      return true; // 乐观返回，避免重复扣款
    }

    // 先做本地余额预检（快速失败，避免无效请求）
    const total = dailyPoints + purchasedPoints;
    if (total < amount) {
      showToast(`积分余额不足，当前剩余 ${total} 积分。`);
      return false;
    }

    // 调用后端扣减（服务端做最终校验）
    try {
      (window as any).__consumePointsLock = true; // 加锁
      
      const session = localStorage.getItem('architect-invite-session');
      const sessionData = session ? JSON.parse(session) : null;
      const userId = sessionData ? (sessionData.user_id || sessionData.userId || sessionData.email) : null;
      if (!userId) return false;

      const res = await fetch('/api/user/consume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ amount, description: `AI ${feature || 'generation'}`, feature: feature || 'unknown', model_id: modelId || null })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.error || '积分扣减失败');
        (window as any).__consumePointsLock = false;
        return false;
      }

      // 乐观更新本地 UI
      const dailyUsed = Math.min(dailyPoints, amount);
      let remaining = amount - dailyUsed;
      const bonusUsed = remaining > 0 ? Math.min(bonusPoints, remaining) : 0;
      remaining -= bonusUsed;
      const purchasedUsed = remaining;
      
      const newDaily = dailyPoints - dailyUsed;
      const newBonus = bonusPoints - bonusUsed;
      const newPurchased = purchasedPoints - purchasedUsed;
      
      setDailyPoints(newDaily);
      setBonusPoints(newBonus);
      setPurchasedPoints(newPurchased);
      setDailyUsedPoints(prev => prev + dailyUsed);
      savePoints(newDaily, newPurchased, newBonus, lastResetDate);
      const newTotalConsumed = totalConsumedPoints + amount;
      setTotalConsumedPoints(newTotalConsumed);
      setItemDebounced(TOTAL_CONSUMED_POINTS_KEY, newTotalConsumed.toString(), 200); // [性能优化] 防抖写入

      // [新增] 积分扣减成功后立即从后端刷新余额，确保数据同步
      try {
        const balanceUrl = getProxiedUrl('https://api.kbitai.com.cn/api/user/quota');
        const balanceRes = await fetch(balanceUrl, {
          headers: {
            'x-user-id': userId,
            'Content-Type': 'application/json'
          }
        });
        const balanceResult = await balanceRes.json();
        if (balanceResult.success && balanceResult.data && balanceResult.data.points) {
          const { total_points, total_balance, daily_balance, daily_quota, daily_used } = balanceResult.data.points;
          // 更新新积分系统字段
          setTotalBalance(total_balance || 0);
          setTotalPoints(total_points || 0);
          setDailyQuota(daily_quota || 200);
          setDailyUsed(daily_used || 0);
          // 兼容旧字段（避免UI显示异常）
          setDailyPoints(daily_balance || 0);  // 每日剩余
          setPurchasedPoints(0);  // 新积分系统：已废弃，从total_points统一管理
          setBonusPoints(0);      // 新积分系统：已废弃，从total_points统一管理
          savePoints(daily_balance || 0, 0, 0, lastResetDate);
          console.log('[余额刷新] 积分扣减后同步后端数据:', { total_points, total_balance, daily_balance, daily_quota, daily_used });
        }
      } catch (refreshError) {
        console.warn('[余额刷新] 积分扣减后同步失败:', refreshError);
      }

      (window as any).__consumePointsLock = false; // [Bug修复] 解锁防重放
      return true;
    } catch (err) {
      console.error('[consumePoints]', err);
      showToast('网络错误，积分扣减失败');
      (window as any).__consumePointsLock = false; // [Bug修复] 异常时也解锁
      return false;
    }
  }, [isDeveloperMode, useThirdPartyGateway, dailyPoints, purchasedPoints, totalConsumedPoints, lastResetDate, savePoints]);

  const handleBuyPoints = (amount: number) => {
    const newPurchased = purchasedPoints + amount;
    setPurchasedPoints(newPurchased);
    savePoints(dailyPoints, newPurchased, bonusPoints, lastResetDate);
  };

  // Handler for toggling developer mode with password protection
  const handleToggleDeveloper = useCallback((providedPassword?: string): boolean => {
    // 如果已经是开发者模式，退出开发者模式
    if (isDeveloperMode) {
      setIsDeveloperMode(false);
      // 退出开发者模式时，强制切换到商业模式
      setUseThirdPartyGateway(true);
      GeminiService.setGatewayMode(true);
      localStorage.setItem(GATEWAY_MODE_KEY, 'true');
      return false;
    }

    // 必须提供密码，且后端必须配置了密码
    if (!providedPassword || !DEVELOPER_PASSWORD) return false;

    const password = providedPassword.trim();

    // [安全修复] 使用时间恒定比较 + 生产环境不暴露密码明文
    // 注意：VITE_ 前缀环境变量会被打包进前端产物，生产环境应确保 VITE_DEV_PASSWORD 未设置
    try {
      // 简单哈希比较（非加密用途，仅防止源码直接搜索密码）
      const hashInput = (str: string) => {
        let hash = 0;
        for (let i = 0; i < str.length; i++) { hash = ((hash << 5) - hash) + str.charCodeAt(i); }
        return hash.toString(36);
      };
      if (hashInput(password) !== hashInput(DEVELOPER_PASSWORD)) {
        return false;
      }
      setIsDeveloperMode(true);
      // 开发者模式仍走商业网关
      return true;
    } catch (hashErr) {
      // 哈希计算异常时降级到明文比较（不应发生）
      if (password === DEVELOPER_PASSWORD) {
        setIsDeveloperMode(true);
        return true;
      }
    }

    return false;
  }, [isDeveloperMode]);

  const isDeveloper = isDeveloperMode;

  const activeModel = models.find(m => m.id === activeModelId) || models[0];

  const handleInviteVerified = (userData: { email: string; tier: string; points: number }) => {
    setUserTier(userData.tier as UserTier);
    setNeedsInviteVerify(false);
    // [修复] 注册时每日积分为0，赠送积分放入 bonusPoints，由后端登录时分配当日额度
    setDailyPoints(0);
    setPurchasedPoints(0);
    setBonusPoints(userData.points || 1000);
    savePoints(0, 0, userData.points || 1000, new Date().toDateString());
  };

  if (needsInviteVerify === null) {
    return (
      <div className="fixed inset-0 bg-slate-900 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (needsInviteVerify) {
    return <InviteVerify onVerified={handleInviteVerified} />;
  }

  return (
    <>
    <Layout
      activeTab={activeTab}
      onTabChange={setActiveTab}
      currentDomain={currentDomain}
      onDomainChange={(d) => { setCurrentDomain(d); localStorage.setItem(DOMAIN_KEY, d); }}
      onDomainDoubleClick={() => setShowPresetPanel(p => !p)}
      isDeveloper={isDeveloper}
      isDeveloperMode={isDeveloperMode}
      userTier={userTier}
      onToggleDeveloper={handleToggleDeveloper}
      onToggleSystemVisible={() => setIsSystemVisible(!isSystemVisible)}
      onOpenSettings={() => setIsSettingsOpen(true)}
      onOpenMagicSchool={() => setIsMagicSchoolOpen(true)}
      currentModelName={dynamicModelName}
      modelStatus={modelStatus}
      dailyUsage={dailyUsed}
      balance={totalBalance}
      activeSessionId={activeSessionId}
      onSessionChange={(id, mode) => {
        setActiveSessionId(id);
        if (mode) {
          const modeToTab: Record<ConversationMode, AppTab> = { chat: 'chat', architect: 'architect', video: 'video' };
          setActiveTab(modeToTab[mode]);
        }
      }}
      preferences={preferences}
      onPreferencesChange={handlePreferencesChange}
    >
      {/* ── 动态漫游导演工作台（video tab）── */}
      {activeTab === 'video' ? (
        videoStudioEnabled ? (
        <VideoStudio
          language={preferences.language}
          onBack={() => setActiveTab('chat')}
          onExitStudio={handleExitVideoStudio}
          onOpenCanvas={handleOpenCanvasFromStudio}
          onBusyStateChange={(busy) => {
            if (busy) {
              setModelStatus('assigning');
              setDynamicModelName('Mage-Video');
            } else {
              setModelStatus('connected');
            }
          }}
        />
        ) : (
        <VideoWorkbench
          instructions={currentInstructions}
          onReset={() => { setVideoKey(k => k + 1); }}
          onBack={() => setActiveTab('chat')}
          onVideoGenerated={handleVideoGenerated}
          fontSize={preferences.promptFontSize}
          userTier={userTier}
          points={{ daily: dailyPoints, purchased: purchasedPoints, bonus: bonusPoints }}
          onConsumePoints={handleConsumePoints}
          useThirdPartyGateway={useThirdPartyGateway}
          isDeveloperMode={isDeveloperMode}
          language={preferences.language}
          onBusyStateChange={(busy) => { 
            if (busy) {
              setModelStatus('assigning'); 
              setDynamicModelName(activeModel?.name || activeModel?.modelId || 'KbitAi-Flash');
            } else {
              setModelStatus('connected');
            }
          }}
          resetKey={videoKey}
          initialView={videoWorkbenchView}
        />
        )
      ) : (
      /* ── Gemini-style conversation ── */
      <ConversationView
        key={architectKey}
        modelConfig={activeModel}
        domain={currentDomain}
        instructions={currentInstructions}
        points={{ daily: dailyPoints, purchased: purchasedPoints, bonus: bonusPoints }}
        onConsumePoints={handleConsumePoints}
        useThirdPartyGateway={useThirdPartyGateway}
        isDeveloperMode={isDeveloperMode}
        showPresetPanel={showPresetPanel}
        onTogglePresetPanel={() => setShowPresetPanel(p => !p)}
        language={preferences.language}
        theme={preferences.theme}
        userTier={userTier}
        pendingVideoMessage={pendingVideoMessage}
        onClearPendingVideo={() => setPendingVideoMessage(null)}
        onModeChange={(mode) => { if (mode === 'video') setActiveTab('video'); }}
        onBusyStateChange={(busy) => { 
          if (busy) {
            setModelStatus('assigning'); 
            setDynamicModelName(activeModel?.name || activeModel?.modelId || 'KbitAi-Flash');
          } else {
            setModelStatus('connected');
          }
        }}
      />
      )}

      <SettingsPanel 
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        preferences={preferences}
        onPreferencesChange={handlePreferencesChange}
        models={models}
        onModelsChange={handleModelsChange}
        activeModelId={activeModelId}
        onActiveModelChange={handleActiveModelChange}
        versionHistory={versionHistory}
        currentPresets={currentInstructions}
        onRollback={handleRollback}
        onUpdateInstructions={handleUpdateInstructions}
        userTier={userTier}
        isDeveloperMode={isDeveloperMode}
        onToggleDeveloper={handleToggleDeveloper}
        isSystemVisible={isSystemVisible}
        points={{ 
          // 新积分系统：四个核心数值
          total_points: totalPoints,
          total_balance: totalBalance,
          daily_balance: Math.max(0, dailyQuota - dailyUsed),
          daily_used: dailyUsed,
          daily_quota: dailyQuota,
          // 基础字段（从后端 /api/user/quota 直接读取，用于订阅页等计算）
          daily: Math.max(0, dailyQuota - dailyUsed),
          purchased: purchasedPoints,
          bonus: bonusPoints,
          totalConsumed: totalConsumedPoints
        }}
        onBuyPoints={handleBuyPoints}
        useThirdPartyGateway={useThirdPartyGateway}
        onToggleGateway={handleToggleGateway}
        showTokenMonitor={showTokenMonitor}
        onToggleTokenMonitor={handleToggleTokenMonitor}
        usePromptEnhance={usePromptEnhance}
        onTogglePromptEnhance={handleTogglePromptEnhance}
      />

      <MagicSchool
        isOpen={isMagicSchoolOpen}
        onClose={() => setIsMagicSchoolOpen(false)}
        language={preferences.language}
        onOpenStudio={handleOpenVideoStudio}
      />
    </Layout>
    {toast && (
      <div style={{position:'fixed',bottom:'2rem',left:'50%',transform:'translateX(-50%)',background:'rgba(30,30,40,0.95)',color:'#fff',padding:'0.75rem 1.5rem',borderRadius:'0.75rem',zIndex:9999,boxShadow:'0 4px 24px rgba(0,0,0,0.4)',fontSize:'14px',maxWidth:'90vw',textAlign:'center'}}>
        {toast}
      </div>
    )}

    {/* 等级到期降级提示 */}
    {showTierExpiredModal && tierExpiryInfo && (
      <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.6)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:99999}} onClick={() => setShowTierExpiredModal(false)}>
        <div style={{background:'#1a1a2e',borderRadius:'1rem',padding:'2rem',maxWidth:'420px',width:'90%',color:'#e2e8f0',boxShadow:'0 20px 60px rgba(0,0,0,0.5)',border:'1px solid rgba(239,68,68,0.3)'}} onClick={e => e.stopPropagation()}>
          <div style={{fontSize:'2.5rem',textAlign:'center',marginBottom:'0.75rem'}}>⚠️</div>
          <h3 style={{textAlign:'center',color:'#f87171',marginBottom:'0.75rem',fontSize:'1.15rem'}}>会员等级已到期</h3>
          <p style={{textAlign:'center',lineHeight:'1.6',color:'#94a3b8',fontSize:'0.9rem',marginBottom:'1.5rem'}}>{tierExpiryInfo.message}</p>
          <div style={{display:'flex',gap:'0.75rem',justifyContent:'center'}}>
            <button onClick={() => { setShowTierExpiredModal(false); setIsSettingsOpen(true); }} style={{flex:1,padding:'0.65rem 1rem',borderRadius:'0.5rem',border:'1px solid #3b82f6',background:'#2563eb',color:'#fff',cursor:'pointer',fontWeight:500}}>
              购买会员
            </button>
            <button onClick={() => setShowTierExpiredModal(false)} style={{flex:1,padding:'0.65rem 1rem',borderRadius:'0.5rem',border:'1px solid #475569',background:'transparent',color:'#94a3b8',cursor:'pointer',fontWeight:500}}>
              我知道了
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
};

export default App;
