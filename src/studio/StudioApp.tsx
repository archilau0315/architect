/**
 * Studio 入口（P0）
 * 独立于旧界面的新工作台：模型市场 + BYOK 密钥 + 统一任务 + 画布快照。
 * 访问方式：#/studio（旧界面不受影响）
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  StudioProvider,
  fetchProviders,
  getDocument,
  listDocuments,
  saveDocument
} from './api/studioClient';
import ModelMarketPanel from './panels/ModelMarketPanel';
import WorkspacePanel, { WorkspaceCard } from './panels/WorkspacePanel';

const LAST_DOC_KEY = 'studio-last-document-id';

const StudioApp: React.FC = () => {
  const [providers, setProviders] = useState<StudioProvider[]>([]);
  const [providerKey, setProviderKey] = useState('');
  const [modelId, setModelId] = useState('');
  const [cards, setCards] = useState<WorkspaceCard[]>([]);
  const [docId, setDocId] = useState<number | null>(null);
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
    // 恢复最近一次画布快照
    (async () => {
      try {
        const savedId = Number(localStorage.getItem(LAST_DOC_KEY) || 0);
        const docs = await listDocuments();
        const targetId = savedId || docs[0]?.id;
        if (!targetId) return;
        const doc = await getDocument(targetId);
        if (doc?.snapshot?.cards) {
          setCards(doc.snapshot.cards);
          setDocId(doc.id);
          if (doc.snapshot.model?.providerKey) setProviderKey(doc.snapshot.model.providerKey);
          if (doc.snapshot.model?.modelId) setModelId(doc.snapshot.model.modelId);
        }
      } catch {
        /* 未登录或无快照时静默跳过 */
      }
    })();
  }, []);

  const handleSelect = (nextProviderKey: string, nextModelId: string) => {
    setProviderKey(nextProviderKey);
    setModelId(nextModelId);
  };

  const handleSave = async () => {
    setStatus('保存中…');
    try {
      const result = await saveDocument({
        id: docId || undefined,
        title: `画布 ${new Date().toLocaleString('zh-CN')}`,
        snapshot: { version: 1, cards, model: { providerKey, modelId } }
      });
      setDocId(result.id);
      localStorage.setItem(LAST_DOC_KEY, String(result.id));
      setStatus('画布已保存');
    } catch (err: any) {
      if (err?.code === 'UNAUTHORIZED') setNeedLogin(true);
      setStatus(err?.message || '保存失败');
    }
  };

  return (
    <div className="flex h-screen w-full flex-col bg-zinc-950 text-zinc-100">
      {/* 顶栏 */}
      <header className="flex items-center gap-3 border-b border-zinc-800 px-4 py-2.5">
        <div className="text-sm font-semibold">KBITAI 数字工作室</div>
        <span className="rounded bg-blue-500/10 px-2 py-0.5 text-[11px] text-blue-300">P0 · 纯 BYOK</span>
        <div className="ml-auto flex items-center gap-3 text-xs">
          {status && <span className="text-zinc-400">{status}</span>}
          <button
            onClick={handleSave}
            className="rounded-md border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:border-zinc-500"
          >
            保存画布
          </button>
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

        {/* 右：工作区 */}
        <main className="min-w-0 flex-1 p-3">
          <WorkspacePanel
            providerKey={providerKey}
            providerName={currentProvider?.name || ''}
            model={currentModel}
            cards={cards}
            onCardsChange={setCards}
            onNeedLogin={() => setNeedLogin(true)}
          />
        </main>
      </div>
    </div>
  );
};

export default StudioApp;
