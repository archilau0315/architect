import React, { useState, useRef, useEffect, useCallback } from 'react';
import { AppTab, CreativeDomain, UserTier, ConversationNode, ConversationMode, UserPreferences } from '../types.ts';
import { getTranslation } from '../i18n/locales.ts';
import {
  Home, Package, Palette, User, MessageCircle, Image as ImageIcon, Video,
  ChevronRight, ChevronDown, Plus, X, Settings, Moon, Sun,
  Building2, Sparkles
} from 'lucide-react';
import { AVATAR_KEY } from '../constants.ts';
import { useMagicSchoolEnabled, setMagicSchoolEnabled } from '../services/magicSchoolChannel.ts';
import MagicSchoolPolicy from './MagicSchoolPolicy.tsx';

// ─── Types ────────────────────────────────────────────────────────────────────
interface LayoutProps {
  children: React.ReactNode;
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  currentDomain: CreativeDomain;
  onDomainChange: (domain: CreativeDomain) => void;
  onDomainDoubleClick?: () => void;
  isDeveloper: boolean;
  isDeveloperMode?: boolean;
  userTier?: UserTier;
  onToggleDeveloper: (pass?: string) => boolean;
  onToggleSystemVisible: () => void;
  isSystemVisible?: boolean;
  onOpenSettings: () => void;
  currentModelName: string;
  modelStatus: 'connected' | 'assigning' | 'error';
  dailyUsage?: number;
  balance?: number;
  // conversation tree
  activeSessionId?: string;
  onSessionChange?: (id: string, mode?: ConversationMode) => void;
  // theme toggle
  preferences?: UserPreferences;
  onPreferencesChange?: (prefs: UserPreferences) => void;
}

// ─── Constants ────────────────────────────────────────────────────────────────
const TREE_KEY = 'kbitai-conv-tree-v1';
const COMPANY_LOGO_KEY = 'kbit-company-logo-v120-locked';
const THEME_KEY = 'architect-theme-v120';

// ─── SVG Icons ────────────────────────────────────────────────────────────────
const IconArch = ({ className = "w-3.5 h-3.5" }) => <Building2 className={className} strokeWidth={1.5} />;
const IconProduct = ({ className = "w-3.5 h-3.5" }) => <Package className={className} strokeWidth={1.5} />;
const IconArt = ({ className = "w-3.5 h-3.5" }) => <Palette className={className} strokeWidth={1.5} />;
const IconChar = ({ className = "w-3.5 h-3.5" }) => <User className={className} strokeWidth={1.5} />;
const IconChat = ({ className = "w-4 h-4" }) => <MessageCircle className={className} strokeWidth={2} />;
const IconRender = ({ className = "w-4 h-4" }) => <ImageIcon className={className} strokeWidth={2} />;
const IconVideo = ({ className = "w-4 h-4" }) => <Video className={className} strokeWidth={2} />;

const DOMAIN_ICONS: Record<string, React.FC<{ className?: string }>> = {
  architecture: IconArch,
  product: IconProduct,
  art: IconArt,
  character: IconChar
};

const DOMAIN_CONFIG: Record<CreativeDomain, { label: string; icon: string; title: string; titleEn: string }> = {
  architecture: { label: '建筑空间', icon: 'architecture', title: '建筑空间设计师', titleEn: 'Architectural Space Designer' },
  product:      { label: '产品设计', icon: 'product',      title: '工业创意设计师', titleEn: 'Industrial Creative Designer' },
  art:          { label: '视觉艺术', icon: 'art',          title: '视觉艺术总监',   titleEn: 'Visual Art Director' },
  character:    { label: '角色概念', icon: 'character',    title: '角色概念原画师', titleEn: 'Character Concept Artist' },
};

const MODE_ICONS: Record<string, React.FC<{ className?: string }>> = {
  chat: IconChat,
  architect: IconRender,
  video: IconVideo
};
const MODE_META: Record<ConversationMode, { icon: string; label: string; tab: AppTab }> = {
  chat:      { icon: 'chat',      label: '对话', tab: 'chat' },
  architect: { icon: 'architect', label: '渲染', tab: 'architect' },
  video:     { icon: 'video',     label: '视频', tab: 'video' },
};

function genId() { return Math.random().toString(36).slice(2) + Date.now().toString(36); }

// ─── Editable label ───────────────────────────────────────────────────────────
const EditableLabel: React.FC<{ value: string; onChange: (v: string) => void; className?: string }> = ({ value, onChange, className }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing) ref.current?.select(); }, [editing]);
  const commit = () => { setEditing(false); if (draft.trim()) onChange(draft.trim()); else setDraft(value); };
  if (editing) return (
    <input ref={ref} value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setDraft(value); setEditing(false); } }}
      className="bg-transparent border-b border-indigo-400/60 outline-none text-xs w-full text-slate-200 py-0"
    />
  );
  return <span className={className} onDoubleClick={() => { setDraft(value); setEditing(true); }}>{value}</span>;
};

// System-generated names across all languages — used for dynamic re-translation
const SYS_TODAY = new Set(['今日对话',"Today's Conversations",'今日の会話','오늘의 대화','Conversaciones de Hoy',"Conversations d'Aujourd'hui",'Heutige Konversationen','Сегодняшние Беседы']);
const SYS_NEWCHAT = new Set(['新对话','New Chat','新しいチャット','새 채팅','Nuevo Chat','Nouveau Chat','Neuer Chat','Новый Чат']);

// ─── Tree node ────────────────────────────────────────────────────────────────
const TreeNode: React.FC<{
  node: ConversationNode;
  depth: number;
  activeId: string;
  onSelect: (id: string, mode?: ConversationMode) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onAddGroup: (parentId: string) => void;
  onAddSession: (parentId: string) => void;
  onToggle: (id: string) => void;
  t: any;
}> = ({ node, depth, activeId, onSelect, onRename, onDelete, onAddGroup, onAddSession, onToggle, t }) => {
  const [hover, setHover] = useState(false);
  const isGroup = node.type === 'group';
  const isActive = !isGroup && node.id === activeId;

  return (
    <div>
      <div
        style={{ 
          paddingLeft: 8 + depth * 14,
          color: isActive ? 'var(--theme-primary)' : 'var(--text-secondary)',
          transition: 'all 0.15s ease'
        }}
        className={`flex items-center gap-1.5 pr-2 py-2 rounded-lg cursor-pointer select-none min-h-[44px]
          ${isActive ? 'bg-theme/10' : ''}
          focus-within:ring-2 focus-within:ring-theme`}
        onMouseEnter={(event) => {
          setHover(true);
          // 添加悬停效果
          (event.currentTarget as HTMLElement).style.backgroundColor = 'var(--bg-tertiary)';
          (event.currentTarget as HTMLElement).style.color = 'var(--text-primary)';
        }}
        onMouseLeave={(event) => {
          setHover(false);
          // 恢复原始效果
          (event.currentTarget as HTMLElement).style.backgroundColor = isActive ? 'color-mix(in srgb, var(--theme-primary) 10%, transparent)' : '';
          (event.currentTarget as HTMLElement).style.color = isActive ? 'var(--theme-primary)' : 'var(--text-secondary)';
        }}
        onClick={() => isGroup ? onToggle(node.id) : onSelect(node.id, node.mode)}
      >
        {/* chevron / mode icon */}
        <span className="shrink-0 w-4 flex items-center justify-center text-slate-500">
          {isGroup
            ? (node.isExpanded ? <ChevronDown className="w-3 h-3" strokeWidth={2} /> : <ChevronRight className="w-3 h-3" strokeWidth={2} />)
            : node.mode ? (() => { const I = MODE_ICONS[node.mode]; return I ? <I className="w-4 h-4" /> : null; })() : <IconChat className="w-4 h-4" />
          }
        </span>

        <EditableLabel value={SYS_TODAY.has(node.name) ? t.sidebar.todayConversations : SYS_NEWCHAT.has(node.name) ? t.main.newChat : node.name} onChange={v => onRename(node.id, v)}
          className="flex-1 text-[11px] truncate leading-none" />

        {/* action buttons */}
        {hover && (
          <div className="flex items-center gap-0.5 shrink-0 ml-1" onClick={e => e.stopPropagation()}>
            {isGroup && <>
              <button onClick={() => onAddSession(node.id)} title={t.sidebar.newSession}
                className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-lg text-slate-500 hover:text-indigo-400 hover:bg-indigo-500/10 transition-all duration-150 active:scale-95">
                <Plus className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
              <button onClick={() => onAddGroup(node.id)} title={t.sidebar.newGroup}
                className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-lg text-slate-500 hover:text-indigo-400 hover:bg-indigo-500/10 transition-all duration-150 active:scale-95">
                <Plus className="w-3 h-3" strokeWidth={2} />
              </button>
            </>}
            <button onClick={() => onDelete(node.id)} title={t.common.delete}
              className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-all duration-150 active:scale-95">
              <X className="w-3.5 h-3.5" strokeWidth={2} />
            </button>
          </div>
        )}
      </div>

      {isGroup && node.isExpanded && node.children?.map(child => (
        <TreeNode key={child.id} node={child} depth={depth + 1} activeId={activeId}
          onSelect={onSelect} onRename={onRename} onDelete={onDelete}
          onAddGroup={onAddGroup} onAddSession={onAddSession} onToggle={onToggle} t={t} />
      ))}
    </div>
  );
};

// ─── Layout ───────────────────────────────────────────────────────────────────
const Layout: React.FC<LayoutProps> = ({
  children, activeTab, onTabChange, currentDomain, onDomainChange, onDomainDoubleClick,
  isDeveloper, isDeveloperMode = false, userTier = 'free',
  onToggleDeveloper, onToggleSystemVisible, isSystemVisible = false, onOpenSettings,
  currentModelName, modelStatus, dailyUsage = 0, balance = 0,
  activeSessionId = '', onSessionChange,
  preferences, onPreferencesChange,
}) => {
  const t = getTranslation(preferences?.language || 'zh-CN');
  const magicSchoolEnabled = useMagicSchoolEnabled();
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [companyLogoUrl, setCompanyLogoUrl] = useState<string | null>(null);
  const [logoLoadError, setLogoLoadError] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [versionClickCount, setVersionClickCount] = useState(0);
  const [lastVersionClickTime, setLastVersionClickTime] = useState(0);
  // 核心指令tab自动关闭计时器
  const coreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 清理定时器
  useEffect(() => { return () => { if (coreTimerRef.current) clearTimeout(coreTimerRef.current); }; }, []);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const companyLogoInputRef = useRef<HTMLInputElement>(null);

  // ── conversation tree state ──────────────────────────────────────────────
  const [tree, setTree] = useState<ConversationNode[]>(() => {
    return [{
      id: 'init-group', type: 'group', name: '今日会话', isExpanded: true, timestamp: 0,
      children: [{ id: 'init-session', type: 'session', name: '新对话', mode: 'chat', timestamp: 0 }]
    }];
  });

  useEffect(() => {
    try {
      const s = localStorage.getItem(TREE_KEY);
      if (s) setTree(JSON.parse(s));
    } catch {}
  }, []);

  const saveTree = useCallback((next: ConversationNode[]) => {
    setTree(next);
    localStorage.setItem(TREE_KEY, JSON.stringify(next));
  }, []);

  // ── init ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    try {
      const av = localStorage.getItem(AVATAR_KEY); if (av) setAvatarUrl(av);
      const cl = localStorage.getItem(COMPANY_LOGO_KEY); if (cl) setCompanyLogoUrl(cl);
      const th = localStorage.getItem(THEME_KEY);
      if (th === 'light') { 
        document.documentElement.classList.add('light-mode'); 
      } else { 
        document.documentElement.classList.remove('light-mode'); 
      }
    } catch {}
    const onStorage = (e: StorageEvent) => {
      if (e.key === AVATAR_KEY && e.newValue) setAvatarUrl(e.newValue);
      if (e.key === COMPANY_LOGO_KEY && e.newValue) setCompanyLogoUrl(e.newValue);
    };
    window.addEventListener('storage', onStorage);

    // 监听头像变更事件（管控中心/登录页更换头像时实时同步）
    const onAvatarChanged = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail) setAvatarUrl(detail);
    };
    window.addEventListener('avatarChanged', onAvatarChanged as EventListener);

    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('avatarChanged', onAvatarChanged as EventListener);
    };
  }, []);

  const toggleTheme = () => {
    if (!preferences || !onPreferencesChange) {
      // Fallback: do nothing if preferences not provided
      return;
    }

    // Toggle between light and dark themes
    onPreferencesChange({
      ...preferences,
      lightMode: !preferences.lightMode
    });
  };

  const handleVersionClick = () => {
    const now = Date.now();
    const count = now - lastVersionClickTime > 3000 ? 1 : versionClickCount + 1;
    if (count >= 5) {
      // 点击5次：切换核心指令tab的显示/隐藏
      onToggleSystemVisible();
      // 显示时启动10分钟自动关闭计时器
      if (!isSystemVisible) {
        // 即将显示，启动10分钟倒计时
        if (coreTimerRef.current) clearTimeout(coreTimerRef.current);
        coreTimerRef.current = setTimeout(() => {
          onToggleSystemVisible();
        }, 10 * 60 * 1000); // 10分钟
      } else {
        // 手动关闭时清除计时器
        if (coreTimerRef.current) { clearTimeout(coreTimerRef.current); coreTimerRef.current = null; }
      }
      setVersionClickCount(0);
    } else {
      setVersionClickCount(count);
    }
    setLastVersionClickTime(now);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>, setter: (v: string) => void, key: string) => {
    const file = e.target.files?.[0];
    if (file && file.size < 2 * 1024 * 1024) {
      const r = new FileReader();
      r.onloadend = () => { const b = r.result as string; setter(b); localStorage.setItem(key, b); };
      r.readAsDataURL(file);
    }
  };

  // ── tree mutations ────────────────────────────────────────────────────────
  const mutate = (nodes: ConversationNode[], id: string, fn: (n: ConversationNode) => ConversationNode | null): ConversationNode[] =>
    nodes.reduce<ConversationNode[]>((acc, n) => {
      if (n.id === id) { const r = fn(n); if (r) acc.push(r); }
      else acc.push(n.children ? { ...n, children: mutate(n.children, id, fn) } : n);
      return acc;
    }, []);

  const insertInto = (nodes: ConversationNode[], parentId: string, child: ConversationNode): ConversationNode[] =>
    nodes.map(n => n.id === parentId
      ? { ...n, isExpanded: true, children: [...(n.children ?? []), child] }
      : n.children ? { ...n, children: insertInto(n.children, parentId, child) } : n);

  const handleRename = (id: string, name: string) => saveTree(mutate(tree, id, n => ({ ...n, name })));
  const handleDelete = (id: string) => saveTree(mutate(tree, id, () => null));
  const handleToggle = (id: string) => saveTree(mutate(tree, id, n => ({ ...n, isExpanded: !n.isExpanded })));

  const handleAddSession = (parentId?: string) => {
    const s: ConversationNode = { id: genId(), type: 'session', name: t.sidebar.newSession, mode: 'chat', timestamp: Date.now() };
    saveTree(parentId ? insertInto(tree, parentId, s) : [...tree, s]);
    onSessionChange?.(s.id, 'chat');
    onTabChange('chat');
  };

  const handleAddGroup = (parentId?: string) => {
    const g: ConversationNode = { id: genId(), type: 'group', name: t.sidebar.newGroup, isExpanded: true, timestamp: Date.now(), children: [] };
    saveTree(parentId ? insertInto(tree, parentId, g) : [...tree, g]);
  };

  const handleSelectSession = (id: string, mode?: ConversationMode) => {
    onSessionChange?.(id, mode);
    if (mode) onTabChange(MODE_META[mode].tab);
  };

  // ── status dot ───────────────────────────────────────────────────────────
  const statusDot = { connected: 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)]', assigning: 'bg-amber-500 animate-pulse', error: 'bg-rose-500' }[modelStatus];

  const domain = DOMAIN_CONFIG[currentDomain];

  return (
    <div className="flex min-h-screen w-full font-sans" style={{ backgroundColor: 'var(--bg-primary)', color: 'var(--text-primary)' }}>

      {/* ════════════════════════════════ SIDEBAR ════════════════════════════ */}
      <aside className={`${collapsed ? 'w-14' : 'w-64'} shrink-0 h-screen sticky top-0 flex flex-col
          border-r
          transition-all duration-300 ease-in-out z-50 overflow-hidden`}
          style={{ 
            borderColor: 'var(--border-color)',
            backgroundColor: 'var(--bg-secondary)',
            boxShadow: '0 0 20px rgba(0, 0, 0, 0.08)',
            backdropFilter: 'blur(8px)'
          }}>

        {/* ── Brand header ── */}
        <div className="flex items-center gap-2.5 px-3 py-3 border-b shrink-0 min-h-[60px]" style={{ borderColor: 'var(--border-color)' }}>
          {!collapsed && (
            <>
              <div className="relative shrink-0">
                <div onClick={() => avatarInputRef.current?.click()}
                  className={`w-10 h-10 rounded-2xl border flex items-center justify-center cursor-pointer overflow-hidden transition-all duration-200 hover:scale-105
                    ${isDeveloperMode ? 'ring-2 ring-rose-500/70 shadow-[0_0_12px_rgba(225,29,72,0.3)]' : userTier === 'plus' ? 'ring-2 ring-amber-400/70 shadow-[0_0_12px_rgba(251,191,36,0.3)]' : userTier === 'pro' ? 'ring-2 ring-blue-500/70 shadow-[0_0_12px_rgba(59,130,246,0.3)]' : 'ring-1 ring-white/10'}`}
                  style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'transparent' }}>
                  {avatarUrl
                    ? <img src={avatarUrl} className="w-full h-full object-cover" />
                    : <span className="text-[12px] font-black tracking-tight text-gradient-theme">KB</span>}
                </div>
                {(isDeveloperMode || userTier === 'plus' || userTier === 'pro') && (
                  <div style={{
                    position: 'absolute', bottom: '-5px', right: '-6px',
                    background: isDeveloperMode
                      ? 'linear-gradient(135deg,#7f1d1d,#e11d48)'
                      : userTier === 'plus'
                      ? 'linear-gradient(135deg,#d97706,#f97316)'
                      : 'linear-gradient(135deg,#1d4ed8,#7c3aed)',
                    color: '#fff',
                    fontSize: '7px', fontWeight: 900, letterSpacing: '0.08em',
                    padding: '2px 5px', borderRadius: '5px',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.4)',
                    zIndex: 30, lineHeight: 1.4,
                    border: '1px solid rgba(255,255,255,0.25)'
                  }}>
                    {isDeveloperMode ? 'DEV' : userTier === 'plus' ? 'PLUS' : 'PRO'}
                  </div>
                )}
              </div>
              <input ref={avatarInputRef} type="file" accept="image/*" className="hidden"
                onChange={e => handleFileChange(e, setAvatarUrl, AVATAR_KEY)} />
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-black tracking-wide truncate leading-tight text-gradient-theme">首席图像架构师</p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-[9px] font-mono tracking-widest uppercase opacity-40" style={{ color: 'var(--text-secondary)' }}>Chief Image Architect</span>
                  <span onClick={handleVersionClick} className={`text-[9px] font-mono cursor-pointer px-1 py-0.5 rounded border leading-none ${isDeveloperMode ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' : 'border-white/10 bg-white/5'}`}
                    style={{ color: isDeveloperMode ? undefined : 'var(--text-tertiary)' }}>
                    v2.0
                  </span>
                </div>
              </div>
            </>
          )}

          {/* collapse toggle - always visible */}
          <button onClick={() => setCollapsed(p => !p)}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-white/5 transition-all duration-150 shrink-0 ml-auto active:scale-95 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            style={{ color: 'var(--text-secondary)' }}>
            {collapsed ? <ChevronRight className="w-4 h-4" strokeWidth={2.5} /> : <ChevronRight className="w-4 h-4 rotate-180" strokeWidth={2.5} />}
          </button>
        </div>

        {/* ── New conversation button ── */}
        {!collapsed && (
          <div className="px-3 pt-3 pb-1 shrink-0">
            <button onClick={() => handleAddSession()}
              className="w-full min-h-[40px] flex items-center justify-center gap-2 px-3 py-2 rounded-xl
                text-[12px] font-semibold tracking-widest uppercase
                transition-all duration-200 active:scale-[0.97] group"
              style={{ 
                border: '1px solid var(--border-color)',
                background: 'linear-gradient(135deg, color-mix(in srgb, var(--bg-tertiary) 50%, transparent), color-mix(in srgb, var(--bg-tertiary) 30%, transparent))',
                color: 'var(--text-secondary)'
              }}>
              <Plus className="w-3.5 h-3.5 transition-transform duration-200 group-hover:rotate-90" strokeWidth={2} />
              {t.main.newConversation}
            </button>
          </div>
        )}

        {/* ── Magic School switch ── */}
        {!collapsed && (
          <div className="px-3 pb-1 shrink-0">
            <div
              className="w-full min-h-[40px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl transition-all duration-200"
              style={{
                border: magicSchoolEnabled
                  ? '1px solid color-mix(in srgb, #a855f7 55%, transparent)'
                  : '1px solid var(--border-color)',
                background: magicSchoolEnabled
                  ? 'linear-gradient(135deg, rgba(168,85,247,0.18), rgba(99,102,241,0.10))'
                  : 'transparent'
              }}
            >
              <span
                className="flex items-center gap-2 text-[12px] font-semibold tracking-wider"
                style={{ color: magicSchoolEnabled ? '#c4b5fd' : 'var(--text-secondary)' }}
              >
                <Sparkles className="w-3.5 h-3.5" strokeWidth={2} />
                {preferences?.language === 'en' ? 'Magic School' : '魔法学校'}
                {magicSchoolEnabled && (
                  <span
                    className="px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wide"
                    style={{ background: 'rgba(168,85,247,0.28)', color: '#e9d5ff' }}
                  >
                    Magic
                  </span>
                )}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={magicSchoolEnabled}
                aria-label={preferences?.language === 'en' ? 'Magic School' : '魔法学校'}
                onClick={() => setMagicSchoolEnabled(!magicSchoolEnabled)}
                className="relative w-9 h-5 rounded-full shrink-0 transition-colors duration-200"
                style={{ background: magicSchoolEnabled ? '#a855f7' : 'rgba(255,255,255,0.16)' }}
              >
                <span
                  className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-200"
                  style={{ transform: magicSchoolEnabled ? 'translateX(16px)' : 'translateX(0)' }}
                />
              </button>
            </div>
            {magicSchoolEnabled && (
              <MagicSchoolPolicy language={preferences?.language} />
            )}
          </div>
        )}

        {/* ── Conversation tree ── */}
        {!collapsed && (
          <div className="flex-1 overflow-y-auto py-2 px-2 space-y-0.5 custom-scrollbar">
            {tree.map(node => (
              <TreeNode key={node.id} node={node} depth={0} activeId={activeSessionId}
                onSelect={handleSelectSession} onRename={handleRename} onDelete={handleDelete}
                onAddGroup={handleAddGroup} onAddSession={handleAddSession} onToggle={handleToggle} t={t} />
            ))}
            <button onClick={() => handleAddGroup()}
              className="w-full flex items-center gap-1.5 px-3 py-1.5 text-[10px] text-slate-600 hover:text-slate-400 transition-all">
              <Plus className="w-3 h-3" strokeWidth={2} /> {t.sidebar.newGroup}
            </button>
          </div>
        )}

        {/* ── Domain switcher (collapsed: hidden) ── */}
        {!collapsed && (
          <div className="px-3 py-2.5 border-t shrink-0" style={{ borderColor: 'var(--border-color)' }}>
            <p className="text-[8px] font-black uppercase tracking-[0.2em] mb-2 px-0.5" style={{ color: 'var(--text-tertiary)' }}>{preferences?.language === 'zh-CN' ? '创作领域' : 'Domains'}</p>
            <div className="grid grid-cols-4 gap-1">
              {(Object.keys(DOMAIN_CONFIG) as CreativeDomain[]).map(d => {
                const Icon = DOMAIN_ICONS[d];
                const domainLabel = t.domains[d] || DOMAIN_CONFIG[d].label;
                const isActive = currentDomain === d;
                return (
                  <button key={d}
                    onClick={() => onDomainChange(d)}
                    onDoubleClick={() => onDomainDoubleClick?.()}
                    className={`relative flex flex-col items-center gap-1 py-2 rounded-xl text-[9px] font-bold tracking-wide transition-all duration-200 active:scale-90
                      ${isActive
                        ? 'text-white'
                        : 'text-white/25 hover:text-white/50 hover:bg-white/[0.04]'}`}
                    style={isActive ? {
                      background: 'linear-gradient(135deg, var(--theme-gradient-from)/20, var(--theme-gradient-to)/10)',
                      backgroundColor: 'color-mix(in srgb, var(--theme-primary) 15%, transparent)',
                      boxShadow: '0 0 0 1px color-mix(in srgb, var(--theme-primary) 30%, transparent)'
                    } : {}}
                    title={preferences?.language === 'zh-CN' ? '单击切换领域，双击展开预设风格' : 'Click to switch, double-click for presets'}
                  >
                    {isActive && <span className="absolute inset-0 rounded-xl opacity-20 blur-sm" style={{ background: 'var(--theme-primary)' }} />}
                    <Icon className={`w-3.5 h-3.5 relative z-10 ${isActive ? 'text-theme' : ''}`} />
                    <span className="relative z-10">{domainLabel.slice(0, 2)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Company info ── */}
        {!collapsed && (
          <div className="px-3 py-3 border-t shrink-0 space-y-3" style={{ borderColor: 'var(--border-color)' }}>
            {/* 口号 */}
            <div className="space-y-1.5">
              <p className="text-[10px] text-blue-400/70 font-medium tracking-[0.2em] uppercase leading-none italic">Finite Form Infinite Tech</p>
              <div className="border-l-2 pl-2" style={{ borderColor: 'var(--border-hover)' }}>
                <p className="text-[13px] font-semibold tracking-[0.08em] uppercase leading-none" style={{ color: 'var(--text-primary)' }}>设计有形 科技无界</p>
              </div>
            </div>

            {/* 公司信息 */}
            <div className="flex items-center gap-2.5">
              <div onClick={() => companyLogoInputRef.current?.click()}
                className="w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 overflow-hidden cursor-pointer hover:border-white/20 transition-all p-1.5"
                style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-color)' }}>
                {companyLogoUrl
                  ? <img src={companyLogoUrl} onError={() => { setCompanyLogoUrl(null); localStorage.removeItem(COMPANY_LOGO_KEY); }} className="w-full h-full object-contain" />
                  : !logoLoadError
                    ? <img src="/public/Com_Logo.png" onError={() => setLogoLoadError(true)} className="w-full h-full object-contain" alt="Logo" />
                    : <span className="text-[11px] font-black text-indigo-400">KF</span>}
              </div>
              <input ref={companyLogoInputRef} type="file" accept="image/*" className="hidden"
                onChange={e => handleFileChange(e, setCompanyLogoUrl, COMPANY_LOGO_KEY)} />
              <div className="flex-1 min-w-0 space-y-0.5">
                <p className="text-[10px] font-medium leading-tight" style={{ color: 'var(--text-tertiary)' }}>Author: 刘珂（Archilau）</p>
                <p className="text-[12px] font-semibold tracking-tight leading-tight truncate" style={{ color: 'var(--text-secondary)' }}>匡形无界智能科技有限公司</p>
                <p className="text-[10px] font-medium leading-tight uppercase tracking-tighter" style={{ color: 'var(--text-tertiary)' }}>Kuanform Boundless Intelligent Technology Co., Ltd.</p>
              </div>
            </div>
          </div>
        )}

        {/* ── Bottom status bar ── */}
        <div className={`border-t shrink-0 ${collapsed ? 'px-2 py-3' : 'px-3 py-2'}`} style={{ borderColor: 'var(--border-color)' }}>
          {collapsed ? (
            <div className="flex flex-col items-center gap-2">
              <div className={`w-2 h-2 rounded-full ${statusDot}`} />
              <button onClick={onOpenSettings} className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/5 transition-all" style={{ color: 'var(--text-tertiary)' }}>
                <Settings className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              {/* 状态指示灯（仅图标，无文字） */}
              <div className="flex items-center justify-center w-6 h-6 rounded-lg shrink-0" style={{ backgroundColor: 'var(--bg-tertiary)' }}>
                <div className={`w-2 h-2 rounded-full shrink-0 ${statusDot}`} />
              </div>
              
              {/* 积分显示区（带标签文字，无钻石图标） */}
              <div className="flex-1 flex items-center justify-end gap-1.5 px-2.5 py-1.5 rounded-lg" style={{ backgroundColor: 'var(--bg-tertiary)' }}>
                <span className="text-[9px] opacity-50 whitespace-nowrap" style={{ color: 'var(--text-tertiary)' }}>{t.sidebar.balance}:</span>
                <span className={`text-[11px] font-black tabular-nums ${balance < 10 ? 'text-rose-400' : 'text-theme-light'}`}>
                  {balance.toLocaleString()}
                </span>
              </div>
              
              {/* 右侧按钮组（国际化 title） */}
              <div className="flex items-center gap-1 shrink-0">
                <button onClick={toggleTheme} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/10 transition-all duration-150 btn-scale" style={{ color: 'var(--text-tertiary)' }} title={preferences?.lightMode ? t.buttons.toggleDark : t.buttons.toggleLight}>
                  {preferences?.lightMode ? <Moon className="w-4 h-4" strokeWidth={1.5} /> : <Sun className="w-4 h-4" strokeWidth={1.5} />}
                </button>
                <button onClick={onOpenSettings} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/10 transition-all duration-150 btn-scale" style={{ color: 'var(--text-tertiary)' }} title={t.main.settings}>
                  <Settings className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ICP & 版权 */}
        {!collapsed && (
          <div className="px-3 pb-3 shrink-0 border-t pt-2" style={{ borderColor: 'var(--border-color)' }}>
            {/* 版权 */}
            <p className="text-center text-[10px] mb-1.5 opacity-70" style={{ color: 'var(--text-tertiary)' }}>
              © 天津匡形无界智能科技有限公司
            </p>
            {/* ICP + 公安备案 */}
            <div className="flex flex-col items-center gap-1 opacity-40 hover:opacity-70 transition-opacity">
              <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer"
                className="text-[9px] transition-opacity whitespace-nowrap"
                style={{ color: 'var(--text-tertiary)' }}>
                津ICP备2026002055号-1
              </a>
              <a href="https://beian.mps.gov.cn/#/query/webSearch?code=12010402002460" target="_blank" rel="noreferrer"
                className="flex items-center gap-0.5 transition-opacity whitespace-nowrap">
                <img src="/public/备案图标.png" className="w-2.5 h-2.5 shrink-0" alt="公安备案" />
                <span className="text-[9px]" style={{ color: 'var(--text-tertiary)' }}>津公网安备12010402002460号</span>
              </a>
            </div>
          </div>
        )}
      </aside>

      {/* ════════════════════════════════ MAIN ═══════════════════════════════ */}
      <main className="flex-1 min-w-0 h-screen overflow-y-auto custom-scrollbar relative" style={{ backgroundColor: 'var(--bg-primary)', color: 'var(--text-primary)' }}>
        {children}
      </main>
    </div>
  );
};

export default Layout;
