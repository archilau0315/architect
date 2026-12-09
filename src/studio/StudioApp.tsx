/**
 * Studio 入口（v3 · 深色专业工具风）
 * 布局：左侧 64px 图标栏 + 56px 应用栏 + 满高画布 + 340px 右检查器 + 30px 状态条。
 * 访问方式：#/studio（旧界面不受影响）；中英双语，暗色默认，可切亮色 / 跟随系统。
 * 视觉全部来自 ui/tokens.css 的语义变量，本文件不写死色值。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Frame, Sun, Moon, Monitor, Store, Check, X } from 'lucide-react';
import {
  StudioProvider,
  fetchProviders,
  getDocument,
  listDocuments
} from './api/studioClient';
import ModelMarketPanel from './panels/ModelMarketPanel';
import StudioCanvas from './canvas/StudioCanvas';
import { STUDIO_FONT, StudioUiProvider, ThemeMode, useStudioUi } from './ui/theme';

const LAST_DOC_KEY = 'studio-last-document-id';
const THEME_CYCLE: ThemeMode[] = ['dark', 'light', 'system'];

const RailButton: React.FC<{
  active?: boolean;
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ active, title, onClick, children }) => (
  <button
    onClick={onClick}
    title={title}
    aria-label={title}
    className={`s-focus flex h-10 w-10 items-center justify-center rounded-[11px] transition-colors ${
      active ? 's-container s-accent-text' : 's-text-3 hover:s-container'
    }`}
  >
    {children}
  </button>
);

const StudioShell: React.FC = () => {
  const { t, p, lang, setLang, themeMode, setThemeMode, isDark } = useStudioUi();
  const [providers, setProviders] = useState<StudioProvider[]>([]);
  const [providerKey, setProviderKey] = useState('');
  const [modelId, setModelId] = useState('');
  const [initialDoc, setInitialDoc] = useState<{ id: number | null; snapshot: any } | null>(null);
  const [canvasReady, setCanvasReady] = useState(false);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [needLogin, setNeedLogin] = useState(false);
  const [showMarket, setShowMarket] = useState(true);
  const saveRef = useRef<(() => void) | null>(null);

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
      else setStatus(err?.message || '加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProviders();
    (async () => {
      try {
        const savedId = Number(localStorage.getItem(LAST_DOC_KEY) || 0);
        const docs = await listDocuments();
        const targetId = savedId || docs[0]?.id;
        if (!targetId) {
          setInitialDoc({ id: null, snapshot: null });
          return;
        }
        const doc = await getDocument(targetId);
        setInitialDoc({ id: doc.id, snapshot: doc.snapshot });
      } catch {
        setInitialDoc({ id: null, snapshot: null });
      } finally {
        setCanvasReady(true);
      }
    })();
  }, []);

  useEffect(() => {
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  }, [isDark]);

  // 状态文案只做短暂反馈，6 秒后回到“厂商 · 模型”
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(''), 6000);
    return () => clearTimeout(timer);
  }, [status]);

  const themeIcon =
    themeMode === 'light' ? <Sun size={17} /> : themeMode === 'dark' ? <Moon size={17} /> : <Monitor size={17} />;
  const themeTitle = t(themeMode === 'light' ? 'themeLight' : themeMode === 'dark' ? 'themeDark' : 'themeSystem');
  const nextTheme = THEME_CYCLE[(THEME_CYCLE.indexOf(themeMode) + 1) % THEME_CYCLE.length];

  return (
    <div
      className="studio-root s-app flex h-screen w-full overflow-hidden"
      data-theme={isDark ? 'dark' : 'light'}
      style={{ fontFamily: STUDIO_FONT }}
    >
      {/* 左侧图标栏 */}
      <aside className={`flex w-16 shrink-0 flex-col items-center gap-1 border-r py-3 ${p.surface} ${p.outline}`}>
        <div className={`mb-4 grid h-8 w-8 place-items-center rounded-[9px] text-[13px] font-semibold ${p.primaryButton}`}>
          K
        </div>

        <RailButton active={!showMarket} title={t('navCanvas')} onClick={() => setShowMarket(false)}>
          <Frame size={18} />
        </RailButton>
        <RailButton active={showMarket} title={t('navMarket')} onClick={() => setShowMarket((prev) => !prev)}>
          <Store size={18} />
        </RailButton>

        <div className="mt-auto flex flex-col items-center gap-1">
          <RailButton title={themeTitle} onClick={() => setThemeMode(nextTheme)}>
            {themeIcon}
          </RailButton>
          <RailButton title={t('theme')} onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}>
            <span className="text-[11px] font-medium tracking-wide">{lang === 'zh' ? 'EN' : '中'}</span>
          </RailButton>
          <div
            className={`mt-1 grid h-7 w-7 place-items-center rounded-full border text-[11px] font-medium ${p.containerHigh} ${p.textSecondary} ${p.outline}`}
            title="Kbitai"
          >
            M
          </div>
        </div>
      </aside>

      {/* 主区域 */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className={`flex h-14 shrink-0 items-center gap-3 border-b px-4 ${p.surface} ${p.outline}`}>
          <div className="flex min-w-0 items-baseline gap-2.5">
            <span className={`truncate text-[14px] font-medium tracking-[-0.01em] ${p.text}`}>{t('studioTitle')}</span>
            <span
              className={`shrink-0 rounded-full border px-2 py-[2px] text-[10px] tracking-wide ${p.outline} ${p.textTertiary}`}
            >
              BYOK
            </span>
          </div>

          <div className="ml-2 hidden min-w-0 items-center gap-1.5 text-[11px] sm:flex">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${needLogin ? 's-status-err' : 's-status-ok'}`} />
            <span className={`truncate ${p.textTertiary}`}>
              {status || (currentModel ? `${currentProvider?.name} · ${currentModel.label}` : t('notSelected'))}
            </span>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <a
              href="./"
              className={`hidden rounded-full px-3 py-1.5 text-[11.5px] transition-colors sm:block ${p.textTertiary} ${p.hover}`}
            >
              {t('back')}
            </a>
            <button
              onClick={() => saveRef.current?.()}
              className={`s-focus flex h-9 items-center gap-1.5 rounded-full px-4 text-[12.5px] font-medium ${p.primaryButton}`}
            >
              <Check size={15} />
              {t('saveCanvas')}
            </button>
          </div>
        </header>

        {needLogin && (
          <div className={`flex items-center gap-2 border-b px-4 py-2 text-[11.5px] ${p.container} ${p.outline} ${p.textSecondary}`}>
            <span className="h-1.5 w-1.5 rounded-full s-status-run" />
            {t('loginBanner')}
            <a href="./" className={`ml-1 underline ${p.primary}`}>
              {t('goLogin')}
            </a>
          </div>
        )}

        <main className="min-h-0 flex-1 p-3">
          {canvasReady ? (
            <StudioCanvas
              providerKey={providerKey}
              model={currentModel}
              initialDoc={initialDoc}
              onNeedLogin={() => setNeedLogin(true)}
              onStatus={setStatus}
              onSaveReady={(save) => {
                saveRef.current = save;
              }}
            />
          ) : (
            <div className={`px-1 text-[12px] ${p.textTertiary}`}>{t('loadingStudio')}</div>
          )}
        </main>

        {/* 状态条 */}
        <footer className={`flex h-[30px] shrink-0 items-center gap-4 border-t px-4 text-[11px] ${p.surface} ${p.outline} ${p.textTertiary}`}>
          <span className="flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${needLogin ? 's-status-err' : 's-status-ok'}`} />
            {needLogin ? t('loginBannerShort') : currentModel ? `${currentProvider?.name} · ${currentModel.label}` : t('notSelected')}
          </span>
          <span className="hidden sm:inline">{t('byokNote')}</span>
          <span className={`ml-auto ${p.textTertiary}`}>{loading ? '…' : `${providers.length} ${lang === 'zh' ? '个厂商' : 'providers'}`}</span>
        </footer>
      </div>

      {/* 右侧检查器 */}
      {showMarket && (
        <aside className={`flex w-[340px] shrink-0 flex-col border-l ${p.surface} ${p.outline}`}>
          <div className={`flex h-14 shrink-0 items-center gap-2 border-b px-4 ${p.outline}`}>
            <span className={`text-[13px] font-medium tracking-[-0.01em] ${p.text}`}>{t('modelMarket')}</span>
            {providers.length > 0 && (
              <span className={`rounded-full px-2 py-[1px] text-[10px] ${p.container} ${p.textTertiary}`}>
                {providers.length}
              </span>
            )}
            <button
              onClick={() => setShowMarket(false)}
              title={t('close')}
              aria-label={t('close')}
              className={`ml-auto grid h-8 w-8 place-items-center rounded-full ${p.textTertiary} ${p.hover}`}
            >
              <X size={16} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden px-4 py-4">
            {loading ? (
              <div className={`text-[12px] ${p.textTertiary}`}>{t('loadingStudio')}</div>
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
        </aside>
      )}
    </div>
  );
};

const StudioApp: React.FC = () => (
  <StudioUiProvider>
    <StudioShell />
  </StudioUiProvider>
);

export default StudioApp;
