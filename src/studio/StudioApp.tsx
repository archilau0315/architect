/**
 * Studio 入口（P1）
 * 独立于旧界面的新工作台：模型市场 + 无限画布 + BYOK 密钥。
 * 访问方式：#/studio（旧界面不受影响）；支持中英双语与亮/暗/跟随系统主题。
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  StudioProvider,
  fetchProviders,
  getDocument,
  listDocuments
} from './api/studioClient';
import ModelMarketPanel from './panels/ModelMarketPanel';
import StudioCanvas from './canvas/StudioCanvas';
import { StudioUiProvider, ThemeMode, useStudioUi } from './ui/theme';

const LAST_DOC_KEY = 'studio-last-document-id';
const THEME_CYCLE: ThemeMode[] = ['system', 'light', 'dark'];

const HeaderControls = () => {
  const { lang, setLang, themeMode, setThemeMode, t, p } = useStudioUi();
  const themeLabel =
    themeMode === 'light' ? t('themeLight') : themeMode === 'dark' ? t('themeDark') : t('themeSystem');
  const nextTheme = THEME_CYCLE[(THEME_CYCLE.indexOf(themeMode) + 1) % THEME_CYCLE.length];

  return (
    <div className="flex items-center gap-2">
      <button
        onClick={() => setThemeMode(nextTheme)}
        title={t('theme')}
        className={`rounded border px-2 py-1 text-[11px] ${p.ghost}`}
      >
        {themeLabel}
      </button>
      <button
        onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
        className={`rounded border px-2 py-1 text-[11px] ${p.ghost}`}
      >
        {lang === 'zh' ? 'EN' : '中文'}
      </button>
    </div>
  );
};

const StudioShell: React.FC = () => {
  const { t, p } = useStudioUi();
  const [providers, setProviders] = useState<StudioProvider[]>([]);
  const [providerKey, setProviderKey] = useState('');
  const [modelId, setModelId] = useState('');
  const [initialDoc, setInitialDoc] = useState<{ id: number | null; snapshot: any } | null>(null);
  const [canvasReady, setCanvasReady] = useState(false);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [needLogin, setNeedLogin] = useState(false);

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

  const handleSelect = (nextProviderKey: string, nextModelId: string) => {
    setProviderKey(nextProviderKey);
    setModelId(nextModelId);
  };

  return (
    <div className={`flex h-screen w-full flex-col ${p.page}`}>
      <header className={`flex items-center gap-3 border-b px-4 py-2.5 ${p.border}`}>
        <div className="text-sm font-semibold">{t('studioTitle')}</div>
        <span className="rounded bg-blue-500/10 px-2 py-0.5 text-[11px] text-blue-500">{t('badge')}</span>
        <div className={`ml-auto flex items-center gap-3 text-xs ${p.textMuted}`}>
          {status && <span className="max-w-[240px] truncate">{status}</span>}
          <HeaderControls />
          <a href="./" className="hover:opacity-80">{t('back')}</a>
        </div>
      </header>

      {needLogin && (
        <div className="border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs text-amber-600">
          {t('loginBanner')}
          <a href="./" className="ml-2 underline">{t('goLogin')}</a>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <aside className={`w-[300px] shrink-0 border-r p-3 ${p.border}`}>
          {loading ? (
            <div className={`text-xs ${p.textFaint}`}>{t('loadingStudio')}</div>
          ) : (
            <ModelMarketPanel
              providers={providers}
              selectedProviderKey={providerKey}
              selectedModelId={modelId}
              onSelect={handleSelect}
              onRefresh={loadProviders}
            />
          )}
        </aside>

        <main className="min-w-0 flex-1 p-3">
          {canvasReady && (
            <StudioCanvas
              providerKey={providerKey}
              model={currentModel}
              initialDoc={initialDoc}
              onNeedLogin={() => setNeedLogin(true)}
            />
          )}
        </main>
      </div>
    </div>
  );
};

const StudioApp: React.FC = () => (
  <StudioUiProvider>
    <StudioShell />
  </StudioUiProvider>
);

export default StudioApp;
