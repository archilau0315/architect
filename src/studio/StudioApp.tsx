/**
 * Studio 入口（v4 应用壳）
 * 布局：统一 AppShell（Rail 64 / Topbar 56 / 内容 / Inspector 360 / Dock 40）。
 * 访问：#/studio；中英双语，暗色默认，可切亮色 / 跟随系统。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ClipboardList, FolderKanban, Frame, Gauge, Image as ImageIcon, Moon, PackageCheck, Store, Sun, Users, Workflow, X } from 'lucide-react';
import {
  Project,
  StudioProvider,
  fetchProviders,
  getDocument,
  listDocuments
} from './api/studioClient';
import ModelMarketPanel from './panels/ModelMarketPanel';
import CardInspector from './panels/CardInspector';
import StudioCanvas from './canvas/StudioCanvas';
import ConsentGate from './panels/ConsentGate';
import AppShell from '../shell/AppShell';
import Button from '../ui/Button';
import Tabs from '../ui/Tabs';
import { StudioCardData } from './cards/types';
import KnowledgeScreen from './screens/KnowledgeScreen';
import AgentsScreen from './screens/AgentsScreen';
import ProjectsScreen from './screens/ProjectsScreen';
import TasksScreen from './screens/TasksScreen';
import DeliverablesScreen from './screens/DeliverablesScreen';
import GalleryScreen from './screens/GalleryScreen';
import UsageScreen from './screens/UsageScreen';
import FlowScreen from './flow/FlowScreen';
import { STUDIO_FONT, StudioUiProvider, useStudioUi } from './ui/theme';
import RailBrand from '../shell/RailBrand';
// 未登录时在工作室内部直接弹出登录窗，避免跳 #/classic 后页面无反应（桌面版尤其明显）
import InviteVerify from '../../components/InviteVerify';
import UpdateNotice from '../desktop/UpdateNotice';

const LAST_DOC_KEY = 'studio-last-document-id';

const StudioShell: React.FC = () => {
  const { t, p, lang, setLang, setThemeMode, isDark } = useStudioUi();
  const [providers, setProviders] = useState<StudioProvider[]>([]);
  const [providerKey, setProviderKey] = useState('');
  const [modelId, setModelId] = useState('');
  const [initialDoc, setInitialDoc] = useState<{ id: number | null; snapshot: any } | null>(null);
  const [canvasReady, setCanvasReady] = useState(false);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [needLogin, setNeedLogin] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);

  // 检测到未登录就直接弹登录窗，用户不用再找入口
  useEffect(() => {
    if (needLogin) setLoginOpen(true);
  }, [needLogin]);
  const [showMarket, setShowMarket] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<'props' | 'market'>('market');
  const [selectedCard, setSelectedCard] = useState<StudioCardData | null>(null);
  const [view, setView] = useState<'projects' | 'canvas' | 'flow' | 'knowledge' | 'agents' | 'tasks' | 'deliverables' | 'gallery' | 'usage'>('canvas');
  const [taskFocus, setTaskFocus] = useState<{ briefId?: number; taskId?: number; nonce: number } | null>(null);
  const [skillFocus, setSkillFocus] = useState<{ skillId?: number; nonce: number } | null>(null);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [railExpanded, setRailExpanded] = useState(() => {
    try {
      return localStorage.getItem('studio-rail-expanded') === '1';
    } catch {
      return false;
    }
  });
  const toggleRail = () =>
    setRailExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('studio-rail-expanded', next ? '1' : '0');
      } catch {
        /* 记不住也不影响展开 */
      }
      return next;
    });
  useEffect(() => {
    const onOpenTask = (event: Event) => {
      const detail = (event as CustomEvent).detail || {};
      setView('tasks');
      setTaskFocus({ briefId: detail.briefId, taskId: detail.taskId, nonce: Date.now() });
    };
    const onOpenSkill = (event: Event) => {
      const detail = (event as CustomEvent).detail || {};
      setView('knowledge');
      setSkillFocus({ skillId: detail.skillId, nonce: Date.now() });
    };
    window.addEventListener('studio:open-task', onOpenTask);
    window.addEventListener('studio:open-skill', onOpenSkill);
    return () => {
      window.removeEventListener('studio:open-task', onOpenTask);
      window.removeEventListener('studio:open-skill', onOpenSkill);
    };
  }, []);
  const saveRef = useRef<(() => void | Promise<void>) | null>(null);
  const canvasActionsRef = useRef<{
    rerunSelected: () => Promise<boolean>;
    deleteSelected: () => boolean;
    rerunAllImages: () => Promise<number>;
    rerunFailedImages: () => Promise<number>;
    attachSelectedRef: (ref: { type: 'job' | 'task' | 'deliverable' | 'task_run'; id: string } | null) => boolean;
  } | null>(null);
  const [batchRerun, setBatchRerun] = useState(false);

  const handleSelectionChange = useCallback((card: StudioCardData | null) => {
    setSelectedCard(card);
    if (card) {
      setShowMarket(true);
      setInspectorTab('props');
    }
  }, []);

  const rerunAllImages = async (onlyFailed = false) => {
    const actions = canvasActionsRef.current;
    if (batchRerun || !actions) return;
    const runner = onlyFailed ? actions.rerunFailedImages : actions.rerunAllImages;
    if (!runner) return;
    setBatchRerun(true);
    try {
      const count = await runner();
      setStatus(
        lang === 'zh'
          ? `${onlyFailed ? '失败图片重跑完成' : '批量重跑完成'}：${count} 张图片`
          : `${onlyFailed ? 'Failed images rerun' : 'Batch rerun finished'}: ${count} image(s)`
      );
    } catch (err: any) {
      setStatus(err?.message || (lang === 'zh' ? '批量重跑失败' : 'Batch rerun failed'));
    } finally {
      setBatchRerun(false);
    }
  };

  const currentProvider = useMemo(
    () => providers.find((item) => item.key === providerKey) || null,
    [providers, providerKey]
  );
  const currentModel = useMemo(
    () => currentProvider?.models.find((item) => item.id === modelId) || null,
    [currentProvider, modelId]
  );

  const loadProviders = async () => {
    try {
      const list = await fetchProviders();
      setProviders(list);
      setNeedLogin(false);
      const preferred = list.find((item) => item.key === providerKey) || list[0];
      if (preferred) {
        setProviderKey(preferred.key);
        setModelId((prev) =>
          prev && preferred.models.some((item) => item.id === prev) ? prev : preferred.models[0]?.id || ''
        );
      }
    } catch (err: any) {
      if (err?.code === 'UNAUTHORIZED') setNeedLogin(true);
      else setStatus(err?.message || (lang === 'zh' ? '加载失败' : 'Failed to load'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProviders();
  }, []);

  // 画布文档按项目隔离：切换项目时重新加载该项目最近一次画布
  useEffect(() => {
    let cancelled = false;
    setCanvasReady(false);
    (async () => {
      try {
        const storageKey = activeProject ? `studio-last-document-${activeProject.id}` : LAST_DOC_KEY;
        const savedId = Number(localStorage.getItem(storageKey) || 0);
        const docs = await listDocuments(activeProject?.id || undefined);
        const targetId = docs.some((doc) => doc.id === savedId) ? savedId : docs[0]?.id;
        if (!targetId) {
          if (!cancelled) setInitialDoc({ id: null, snapshot: null });
          return;
        }
        const doc = await getDocument(targetId);
        if (!cancelled) setInitialDoc({ id: doc.id, snapshot: doc.snapshot });
      } catch {
        if (!cancelled) setInitialDoc({ id: null, snapshot: null });
      } finally {
        if (!cancelled) setCanvasReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id]);

  useEffect(() => {
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  }, [isDark]);

  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(''), 6000);
    return () => clearTimeout(timer);
  }, [status]);

  // 只有亮/暗两态：旧的「跟随系统」存档值按当前实际明暗归入其中一态
  const themeIcon = isDark ? <Moon size={17} /> : <Sun size={17} />;
  const themeTitle = t(isDark ? 'themeDark' : 'themeLight');
  const nextTheme = isDark ? 'light' : 'dark';

  const nav = [
    {
      id: 'projects',
      label: lang === 'zh' ? '项目' : 'Projects',
      icon: <FolderKanban size={18} />,
      onClick: () => {
        setView('projects');
        setShowMarket(false);
      }
    },
    {
      id: 'canvas',
      label: t('navCanvas'),
      icon: <Frame size={18} />,
      onClick: () => {
        setView('canvas');
        setShowMarket(false);
      }
    },
    {
      id: 'flow',
      label: lang === 'zh' ? '视频流程' : 'Video flow',
      icon: <Workflow size={18} />,
      onClick: () => {
        setView('flow');
        setShowMarket(false);
      }
    },
    {
      id: 'knowledge',
      label: lang === 'zh' ? '知识库' : 'Knowledge',
      icon: <BookOpen size={18} />,
      onClick: () => {
        setView('knowledge');
        setShowMarket(false);
      }
    },
    {
      id: 'agents',
      label: lang === 'zh' ? '数字员工' : 'Team',
      icon: <Users size={18} />,
      onClick: () => {
        setView('agents');
        setShowMarket(false);
      }
    },
    {
      id: 'tasks',
      label: lang === 'zh' ? '任务单' : 'Tasks',
      icon: <ClipboardList size={18} />,
      onClick: () => {
        setView('tasks');
        setShowMarket(false);
      }
    },
    {
      id: 'deliverables',
      label: lang === 'zh' ? '交付物' : 'Deliverables',
      icon: <PackageCheck size={18} />,
      onClick: () => {
        setView('deliverables');
        setShowMarket(false);
      }
    },
    {
      id: 'gallery',
      label: lang === 'zh' ? '作品' : 'Gallery',
      icon: <ImageIcon size={18} />,
      onClick: () => {
        setView('gallery');
        setShowMarket(false);
      }
    },
    {
      id: 'usage',
      label: lang === 'zh' ? '用量' : 'Usage',
      icon: <Gauge size={18} />,
      onClick: () => {
        setView('usage');
        setShowMarket(false);
      }
    },
    {
      id: 'market',
      label: t('navMarket'),
      icon: <Store size={18} />,
      onClick: () => {
        setView('canvas');
        setShowMarket(true);
        setInspectorTab('market');
      }
    }
  ];

  const railFooter = (
    <>
      <button className="app-rail__item" title={themeTitle} aria-label={themeTitle} onClick={() => setThemeMode(nextTheme)}>
        {themeIcon}
      </button>
      <button
        className="app-rail__item"
        title={t('theme')}
        aria-label={t('theme')}
        onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
      >
        <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: 0.4 }}>{lang === 'zh' ? 'EN' : '中'}</span>
      </button>
    </>
  );

  const statusText = needLogin
    ? t('loginBannerShort')
    : status || (currentModel ? `${currentProvider?.name} · ${currentModel.label}` : t('notSelected'));

  // 切换项目前先保存当前画布，避免未保存改动丢失
  const switchProject = async (project: Project | null) => {
    if (view === 'canvas' && canvasReady && saveRef.current) {
      try {
        await saveRef.current();
      } catch {
        /* 保存失败也继续切换 */
      }
    }
    setActiveProject(project);
  };

  const handleSetProject = async (project: Project | null) => {
    const next = project && activeProject?.id === project.id ? null : project;
    await switchProject(next);
  };

  const viewTitle =
    view === 'projects'
      ? (lang === 'zh' ? '项目' : 'Projects')
      : view === 'canvas'
      ? t('studioTitle')
      : view === 'flow'
      ? (lang === 'zh' ? '视频流程' : 'Video flow')
      : view === 'knowledge'
      ? (lang === 'zh' ? '知识库' : 'Knowledge')
      : view === 'agents'
      ? (lang === 'zh' ? '数字员工' : 'Digital team')
      : view === 'tasks'
      ? (lang === 'zh' ? '任务单' : 'Task board')
      : view === 'deliverables'
      ? (lang === 'zh' ? '交付物' : 'Deliverables')
      : view === 'gallery'
      ? (lang === 'zh' ? '作品' : 'Gallery')
      : (lang === 'zh' ? 'API 用量' : 'API usage');

  return (
    <>
    <AppShell
      theme={isDark ? 'dark' : 'light'}
      className="studio-root"
      nav={nav}
      activeNav={view === 'canvas' ? (showMarket ? 'market' : 'canvas') : view}
      railFooter={railFooter}
      railBrand={<RailBrand lang={lang === 'zh' ? 'zh' : 'en'} />}
      railExpanded={railExpanded}
      onToggleRail={toggleRail}
      title={viewTitle}
      subtitle={
        view === 'canvas' ? (
          <span
            style={{
              border: '1px solid var(--kb-line)',
              borderRadius: 999,
              padding: '1px 8px',
              fontSize: 10,
              letterSpacing: 0.4
            }}
          >
            {activeProject ? `${activeProject.name} · ` : ''}BYOK
          </span>
        ) : activeProject ? (
          <span
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              border: '1px solid var(--kb-line)', borderRadius: 999,
              padding: '2px 8px', fontSize: 10.5, color: 'var(--kb-text-2)'
            }}
          >
            <FolderKanban size={11} /> {activeProject.name}
            <button
              aria-label={lang === 'zh' ? '退出项目' : 'Leave project'}
              onClick={() => { void switchProject(null); }}
              style={{ border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', display: 'grid', placeItems: 'center', padding: 0 }}
            >
              <X size={11} />
            </button>
          </span>
        ) : undefined
      }
      actions={
        <>
          {view === 'canvas' && (
            <>
              <Button size="sm" variant="ghost" disabled={batchRerun} onClick={() => { void rerunAllImages(); }}>
                {batchRerun ? (lang === 'zh' ? '重跑中…' : 'Rerunning…') : lang === 'zh' ? '重跑全部图片' : 'Rerun all images'}
              </Button>
              <Button size="sm" variant="ghost" disabled={batchRerun} onClick={() => { void rerunAllImages(true); }}>
                {lang === 'zh' ? '重跑失败图片' : 'Rerun failed'}
              </Button>
              <Button size="sm" onClick={() => saveRef.current?.()}>
                {t('saveCanvas')}
              </Button>
            </>
          )}
        </>
      }
      inspector={
        <div style={{ display: 'grid', gap: 14 }}>
          <Tabs
            items={[
              { id: 'props', label: lang === 'zh' ? '属性' : 'Properties' },
              { id: 'market', label: t('modelMarket') }
            ]}
            value={inspectorTab}
            onChange={(v) => setInspectorTab(v as 'props' | 'market')}
          />
          {inspectorTab === 'props' ? (
            <CardInspector
            card={selectedCard}
            projectId={activeProject?.id || null}
            onRerun={() => { void canvasActionsRef.current?.rerunSelected(); }}
            onDelete={() => { canvasActionsRef.current?.deleteSelected(); }}
            onAttachRef={(ref) => canvasActionsRef.current?.attachSelectedRef(ref) || false}
            onOpenSource={(target) => setView(target)}
          />
          ) : loading ? (
            <div className={`kb-fs-12 ${p.textTertiary}`}>{t('loadingStudio')}</div>
          ) : (
            <ModelMarketPanel
              providers={providers}
              selectedProviderKey={providerKey}
              selectedModelId={modelId}
              onSelect={(nextProviderKey, nextModelId) => {
                setProviderKey(nextProviderKey);
                setModelId(nextModelId);
              }}
              onRefresh={loadProviders}
            />
          )}
        </div>
      }
      inspectorOpen={showMarket && view === 'canvas'}
      inspectorTitle={lang === 'zh' ? '检查器' : 'Inspector'}
      onCloseInspector={() => setShowMarket(false)}
      dock={
        <>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span
              className={`h-1.5 w-1.5 rounded-full ${needLogin ? 's-status-err' : 's-status-ok'}`}
              style={{ display: 'inline-block' }}
            />
            {statusText}
          </span>
          <span style={{ opacity: 0.8 }}>{t('byokNote')}</span>
          <span className="app-dock__right">
            {providers.length} {lang === 'zh' ? '个厂商' : 'providers'}
          </span>
        </>
      }
    >
      {view === 'canvas' ? (
        <div className="flex h-full flex-col gap-2 p-3" style={{ fontFamily: STUDIO_FONT }}>
          {needLogin && (
            <div
              style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '8px 12px', borderRadius: 10,
                border: '1px solid color-mix(in srgb, var(--kb-warn) 35%, transparent)',
                background: 'color-mix(in srgb, var(--kb-warn) 8%, transparent)',
                color: 'var(--kb-warn)', fontSize: 12
              }}
            >
              <span>{t('loginBanner')}</span>
              <button
                type="button"
                onClick={() => setLoginOpen(true)}
                style={{
                  border: 0, background: 'transparent', padding: 0,
                  color: 'var(--kb-accent)', marginLeft: 4, cursor: 'pointer', font: 'inherit'
                }}
              >
                {t('goLogin')}
              </button>
            </div>
          )}
          <div className="min-h-0 flex-1">
            {canvasReady ? (
              <StudioCanvas
                key={`canvas-${activeProject?.id || 0}-${initialDoc?.id ?? 'new'}`}
                providerKey={providerKey}
                model={currentModel}
                projectId={activeProject?.id || null}
                initialDoc={initialDoc}
                onNeedLogin={() => setNeedLogin(true)}
                onStatus={setStatus}
                onSaveReady={(save) => {
                  saveRef.current = save;
                }}
                onActionsReady={(actions) => {
                  canvasActionsRef.current = actions;
                }}
                onSelectionChange={handleSelectionChange}
              />
            ) : (
              <div className={`px-1 kb-fs-12 ${p.textTertiary}`}>{t('loadingStudio')}</div>
            )}
          </div>
        </div>
      ) : view === 'flow' ? (
        <FlowScreen
          projectId={activeProject?.id || null}
          providerKey={providerKey}
          model={currentModel}
          onNotify={setStatus}
        />
      ) : view === 'projects' ? (
        <ProjectsScreen
          activeProjectId={activeProject?.id || null}
          onSetActiveProject={handleSetProject}
          onNavigate={(target) => setView(target)}
          onNotify={setStatus}
        />
      ) : view === 'knowledge' ? (
        <KnowledgeScreen projectId={activeProject?.id || null} onNotify={setStatus} focusSkillId={skillFocus?.skillId ?? null} focusNonce={skillFocus?.nonce} />
      ) : view === 'agents' ? (
        <AgentsScreen onNotify={setStatus} />
      ) : view === 'tasks' ? (
        <TasksScreen projectId={activeProject?.id || null} onNotify={setStatus} focusBriefId={taskFocus?.briefId ?? null} focusTaskId={taskFocus?.taskId ?? null} focusNonce={taskFocus?.nonce} />
      ) : view === 'deliverables' ? (
        <DeliverablesScreen onNotify={setStatus} />
      ) : view === 'gallery' ? (
        <GalleryScreen onNotify={setStatus} />
      ) : (
        <UsageScreen onNotify={setStatus} />
      )}
      <ConsentGate />
    </AppShell>
    <UpdateNotice />
    {loginOpen && (
      <InviteVerify
        initialMode="login"
        onVerified={() => {
          // 会话已写入 localStorage，刷新一次让各页面带上身份重新加载
          setLoginOpen(false);
          window.location.reload();
        }}
      />
    )}
    </>
  );
};

const StudioApp: React.FC = () => (
  <StudioUiProvider>
    <StudioShell />
  </StudioUiProvider>
);

export default StudioApp;
