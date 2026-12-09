/**
 * Studio 入口（P1）
 * 独立于旧界面的新工作台：模型市场 + 无限画布 + BYOK 密钥。
 * 访问方式：#/studio（旧界面不受影响）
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

const LAST_DOC_KEY = 'studio-last-document-id';

const StudioApp: React.FC = () => {
  const [providers, setProviders] = useState<StudioProvider[]>([]);
  const [providerKey, setProviderKey] = useState('');
  const [modelId, setModelId] = useState('');
  const [initialDoc, setInitialDoc] = useState<{ id: number | null; snapshot: any } | null>(null);
  const [canvasReady, setCanvasReady] = useState(false);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [needLogin, setNeedLogin] = useState(false);

  const currentProvider = useMemo(
    () => providers.find((p) => p.key === providerKey) || null,
    [providers, providerKey]
  );
  const currentModel = useMemo(
    () => currentProvider?.models.find((m) => m.id === modelId) || null,
    [currentProvider, modelId]
  );

  const loadProviders = async () => {
    try {
      const list = await fetchProviders();
      setProviders(list);
      setNeedLogin(false);
      const preferred = list.find((p) => p.key === providerKey) || list[0];
      if (preferred) {
        setProviderKey(preferred.key);
        setModelId((prev) => (prev && preferred.models.some((m) => m.id === prev) ? prev : preferred.models[0]?.id || ''));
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
        // 未登录或没有历史画布时使用空白画布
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
    <div className="flex h-screen w-full flex-col bg-zinc-950 text-zinc-100">
      {/* 顶栏 */}
      <header className="flex items-center gap-3 border-b border-zinc-800 px-4 py-2.5">
        <div className="text-sm font-semibold">KBITAI 数字工作室</div>
        <span className="rounded bg-blue-500/10 px-2 py-0.5 text-[11px] text-blue-300">P1 · 无限画布 · 纯 BYOK</span>
        <div className="ml-auto flex items-center gap-3 text-xs">
          {status && <span className="text-zinc-400">{status}</span>}
          <a href="./" className="text-zinc-400 hover:text-zinc-200">返回旧版</a>
        </div>
      </header>

      {needLogin && (
        <div className="border-b border-amber-600/40 bg-amber-500/10 px-4 py-2 text-xs text-amber-300">
          未检测到登录会话，请先在旧版界面登录，再回到 #/studio。
          <a href="./" className="ml-2 underline">去登录</a>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* 左：模型市场 */}
        <aside className="w-[300px] shrink-0 border-r border-zinc-800 p-3">
          {loading ? (
            <div className="text-xs text-zinc-500">加载厂商与模型…</div>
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

        {/* 右：无限画布 */}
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

export default StudioApp;
