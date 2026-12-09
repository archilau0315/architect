/**
 * Studio 入口（P1.5 · Material 3 / Gemini 风格）
 * 布局：左侧图标栏 + 顶部应用栏 + 画布 + 右侧模型抽屉。
 * 访问方式：#/studio（旧界面不受影响）；中英双语，亮/暗/跟随系统。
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
const THEME_CYCLE: ThemeMode[] = ['system', 'light', 'dark'];

const RailButton: React.FC<{
  active?: boolean;
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ active, title, onClick, children }) => {
  const { p } = useStudioUi();
  return (
    <button
      onClick={onClick}
      title={title}
      className={`flex h-10 w-12 items-center justify-center rounded-2xl transition ${
        active ? p.tonal : `${p.textSecondary} hover:bg-black/5`
      }`}
    >
      {children}
    </button>
  );
};

const StudioShell: React.FC = () => {
  const { t, p, lang, setLang, themeMode, setThemeMode } = useStudioUi();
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

  const themeIcon = themeMode === 'light' ? <Sun size={18} /> : themeMode === 'dark' ? <Moon size={18} /> : <Monitor size={18} />;
  const nextTheme = THEME_CYCLE[(THEME_CYCLE.indexOf(themeMode) + 1) % THEME_CYCLE.length];

  return (
    <div className={`flex h-screen w-full overflow-hidden ${p.app} ${p.text}`} style={{ fontFamily: STUDIO_FONT }}>
      {/* 左侧图标栏 */}
      <aside className={`flex w-[68px] shrink-0 flex-col items-center gap-2 border-r py-3 ${p.surface} ${p.outline}`}>
        <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-[#1a73e8] text-sm font-semibold text-white">
          K
        </div>
        <RailButton active title={t('navCanvas')} onClick={() => setShowMarket(false)}>
          <Frame size={20} />
        </RailButton>
        <RailButton active={showMarket} title={t('navMarket')} onClick={() => setShowMarket((prev) => !prev)}>
          <Store size={20} />
        </RailButton>

        <div className="mt-auto flex flex-col items-center gap-2">
          <RailButton title={t('theme')} onClick={() => setThemeMode(nextTheme)}>
            {themeIcon}
          </RailButton>
          <button
            onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
            className={`flex h-9 w-10 items-center justify-center rounded-2xl text-[11px] font-medium ${p.textSecondary} hover:bg-black/5`}
          >
            {lang === 'zh' ? 'EN' : '中'}
          </button>
        </div>
      </aside>

      {/* 主区域 */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className={`flex h-14 shrink-0 items-center gap-3 border-b px-5 ${p.surface} ${p.outline}`}>
          <div className="text-[15px] font-medium">{t('studioTitle')}</div>
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] ${p.tonal}`}>{t('badge')}</span>
          <div className="ml-auto flex items-center gap-3">
            {status && <span className={`max-w-[260px] truncate text-[11px] ${p.textSecondary}`}>{status}</span>}
            <button
              onClick={() => saveRef.current?.()}
              className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition ${p.tonal}`}
            >
              <Check size={14} />
              {t('saveCanvas')}
            </button>
          </div>
        </header>

        {needLogin && (
          <div className="flex items-center gap-2 border-b border-[#fdd663] bg-[#fef7e0] px-5 py-2 text-[11px] text-[#b06000]">
            {t('loginBanner')}
            <a href="./" className="underline">{t('goLogin')}</a>
          </div>
        )}

        <main className="min-h-0 flex-1 p-4">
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
            <div className={`text-xs ${p.textSecondary}`}>{t('loadingStudio')}</div>
          )}
        </main>
      </div>

      {/* 右侧模型抽屉 */}
      {showMarket && (
        <aside className={`flex w-[340px] shrink-0 flex-col border-l ${p.surface} ${p.outline}`}>
          <div className={`flex h-14 shrink-0 items-center justify-between border-b px-4 ${p.outline}`}>
            <span className="text-sm font-medium">{t('modelMarket')}</span>
            <button
              onClick={() => setShowMarket(false)}
              title={t('close')}
              className={`rounded-full p-1.5 ${p.textSecondary} hover:bg-black/5`}
            >
              <X size={16} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden p-4">
            {loading ? (
              <div className={`text-xs ${p.textSecondary}`}>{t('loadingStudio')}</div>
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
