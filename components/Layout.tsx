import React, { useState, useRef, useEffect, useCallback } from 'react';
import { AppTab, CreativeDomain, UserTier, ConversationNode, ConversationMode, UserPreferences } from '../types.ts';
import { getTranslation } from '../i18n/locales.ts';
import {
  Home, MessageCircle, Image as ImageIcon, Video,
  ChevronRight, ChevronDown, Plus, X, Settings, Moon, Sun,
  Sparkles
} from 'lucide-react';
import { AVATAR_KEY } from '../constants.ts';
import { useMagicSchoolEnabled, setMagicSchoolEnabled } from '../services/magicSchoolChannel.ts';
import MagicSchoolPolicy from './MagicSchoolPolicy.tsx';
import AppShell from '../src/shell/AppShell.tsx';
import Button from '../src/ui/Button';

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
const IconChat = ({ className = "w-4 h-4" }) => <MessageCircle className={className} strokeWidth={2} />;
const IconRender = ({ className = "w-4 h-4" }) => <ImageIcon className={className} strokeWidth={2} />;
const IconVideo = ({ className = "w-4 h-4" }) => <Video className={className} strokeWidth={2} />;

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
          className="flex-1 kb-fs-11 truncate leading-none" />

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

    // 亮 / 暗快速切换；当前是“随系统”时按实际显示切到相反一档
    const isLight = document.documentElement.classList.contains('light-mode');
    onPreferencesChange({
      ...preferences,
      theme: isLight ? 'dark' : 'light'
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
  // 当前实际显示是否为亮色（含“随系统”）
  const effectiveLight =
    preferences?.theme === 'light' ||
    (preferences?.theme === 'system' &&
      typeof window !== 'undefined' &&
      !window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <AppShell
      theme={effectiveLight ? 'light' : 'dark'}
      nav={[
        { id: 'chat', label: MODE_META.chat.label, icon: <IconChat className="w-[18px] h-[18px]" />, onClick: () => onTabChange('chat') },
        { id: 'architect', label: MODE_META.architect.label, icon: <IconRender className="w-[18px] h-[18px]" />, onClick: () => onTabChange('architect') },
        { id: 'video', label: MODE_META.video.label, icon: <IconVideo className="w-[18px] h-[18px]" />, onClick: () => onTabChange('video') }
      ]}
      activeNav={activeTab}
      railFooter={(
        <>
          <button
            className="app-rail__item"
            title={effectiveLight ? t.buttons.toggleDark : t.buttons.toggleLight}
            aria-label={t.buttons.toggleLight}
            onClick={toggleTheme}
          >
            {effectiveLight ? <Moon size={17} /> : <Sun size={17} />}
          </button>
          <button className="app-rail__item" title={t.main.settings} aria-label={t.main.settings} onClick={onOpenSettings}>
            <Settings size={17} />
          </button>
          <div className="app-rail__avatar" title={userTier || 'user'}>
            {(userTier || 'U').slice(0, 1).toUpperCase()}
          </div>
        </>
      )}
      title="首席图像架构师"
      subtitle={(
        <>
          <span className={`w-1.5 h-1.5 rounded-full ${statusDot}`} />
          <span>{currentModelName}</span>
        </>
      )}
      actions={(
        <span className="kb-chip kb-chip--accent kb-num">
          {t.sidebar.balance}: {balance.toLocaleString()}
        </span>
      )}
      sidebar={(
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 12px 10px' }}>
            <div
              onClick={() => avatarInputRef.current?.click()}
              style={{
                width: 30, height: 30, borderRadius: 9, flex: 'none',
                display: 'grid', placeItems: 'center', overflow: 'hidden', cursor: 'pointer',
                background: 'var(--kb-surface-2)', border: '1px solid var(--kb-line)'
              }}
            >
              {avatarUrl ? (
                <img src={avatarUrl} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--kb-accent)' }}>KB</span>
              )}
            </div>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => handleFileChange(e, setAvatarUrl, AVATAR_KEY)}
            />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--kb-text)', lineHeight: 1.2 }}>首席图像架构师</div>
              <div style={{ fontSize: 10, color: 'var(--kb-text-3)', marginTop: 2 }}>Chief Image Architect</div>
            </div>
          </div>

          <div style={{ padding: '0 12px 8px' }}>
            <Button variant="tonal" block onClick={() => handleAddSession()} icon={<Plus size={14} />}>
              {t.main.newConversation}
            </Button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px 8px' }}>
            <Sparkles size={14} style={{ color: magicSchoolEnabled ? 'var(--kb-accent)' : 'var(--kb-text-3)' }} />
            <span style={{ fontSize: 12, color: magicSchoolEnabled ? 'var(--kb-accent)' : 'var(--kb-text-2)' }}>
              {preferences?.language === 'en-US' ? 'Magic School' : '魔法学校'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={magicSchoolEnabled}
              aria-label={preferences?.language === 'en-US' ? 'Magic School' : '魔法学校'}
              onClick={() => setMagicSchoolEnabled(!magicSchoolEnabled)}
              style={{
                marginLeft: 'auto', width: 34, height: 18, borderRadius: 999, border: 0, cursor: 'pointer',
                background: magicSchoolEnabled ? 'var(--kb-accent)' : 'var(--kb-surface-3)', position: 'relative'
              }}
            >
              <span style={{
                position: 'absolute', top: 2, left: magicSchoolEnabled ? 18 : 2, width: 14, height: 14,
                borderRadius: '50%', background: '#fff', transition: 'left 160ms'
              }} />
            </button>
          </div>
          {magicSchoolEnabled && (
            <div style={{ padding: '0 12px 8px' }}>
              <MagicSchoolPolicy language={preferences?.language} />
            </div>
          )}

          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '2px 8px 8px' }}>
            {tree.map((node) => (
              <TreeNode
                key={node.id}
                node={node}
                depth={0}
                activeId={activeSessionId}
                onSelect={handleSelectSession}
                onRename={handleRename}
                onDelete={handleDelete}
                onAddGroup={handleAddGroup}
                onAddSession={handleAddSession}
                onToggle={handleToggle}
                t={t}
              />
            ))}
            <button
              onClick={() => handleAddGroup()}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px',
                border: 0, background: 'none', cursor: 'pointer', fontSize: 11, color: 'var(--kb-text-3)'
              }}
            >
              <Plus size={12} /> {t.sidebar.newGroup}
            </button>
          </div>
        </div>
      )}
    >
      {children}
    </AppShell>
  );
};

export default Layout;
