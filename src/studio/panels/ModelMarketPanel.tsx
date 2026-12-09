/**
 * 模型市场面板（P0）
 * 职责：展示厂商与模型、配置/自测密钥、选择当前模型。
 */
import React, { useMemo, useState } from 'react';
import {
  StudioProvider,
  saveKey,
  testKey,
  deleteKey
} from '../api/studioClient';

interface Props {
  providers: StudioProvider[];
  selectedProviderKey: string;
  selectedModelId: string;
  onSelect: (providerKey: string, modelId: string) => void;
  onRefresh: () => void;
}

const capabilityLabel: Record<string, string> = {
  chat: '对话',
  vision: '识图',
  image: '生图',
  video: '视频'
};

const ModelMarketPanel: React.FC<Props> = ({
  providers,
  selectedProviderKey,
  selectedModelId,
  onSelect,
  onRefresh
}) => {
  const [keyInput, setKeyInput] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const current = useMemo(
    () => providers.find((p) => p.key === selectedProviderKey) || providers[0] || null,
    [providers, selectedProviderKey]
  );

  const runAction = async (action: string, task: () => Promise<string>) => {
    setBusy(action);
    setMessage(null);
    try {
      const text = await task();
      setMessage({ type: 'ok', text });
      onRefresh();
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || '操作失败' });
    } finally {
      setBusy(null);
    }
  };

  const handleSave = () => {
    if (!current) return;
    if (keyInput.trim().length < 8) {
      setMessage({ type: 'error', text: '请粘贴完整的 API Key' });
      return;
    }
    runAction('save', async () => {
      const result = await saveKey(current.key, keyInput.trim());
      setKeyInput('');
      return `已加密保存（${result.hint}），建议立即自测`;
    });
  };

  const handleTest = () => {
    if (!current) return;
    runAction('test', async () => {
      const result = await testKey(current.key);
      return `连接正常，可用模型 ${result.modelCount} 个`;
    });
  };

  const handleDelete = () => {
    if (!current) return;
    runAction('delete', async () => {
      await deleteKey(current.key);
      return '密钥已删除';
    });
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-zinc-200">模型市场</h2>
        <span className="text-[11px] text-zinc-500">纯 BYOK · 密钥只存密文</span>
      </div>

      {/* 厂商列表 */}
      <div className="grid grid-cols-2 gap-2">
        {providers.map((provider) => {
          const active = current?.key === provider.key;
          const configured = provider.keyStatus?.configured;
          return (
            <button
              key={provider.key}
              onClick={() => onSelect(provider.key, provider.models[0]?.id || '')}
              className={`rounded-lg border px-3 py-2 text-left transition ${
                active
                  ? 'border-blue-500/70 bg-blue-500/10 text-zinc-100'
                  : 'border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-medium">{provider.name}</span>
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    configured ? 'bg-emerald-400' : 'bg-zinc-600'
                  }`}
                />
              </div>
              <div className="mt-0.5 text-[10px] text-zinc-500">
                {provider.models.length} 个模型
              </div>
            </button>
          );
        })}
      </div>

      {/* 当前厂商的密钥配置 */}
      {current && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-200">{current.name} 密钥</span>
            {current.keyStatus?.configured ? (
              <span className="text-[11px] text-emerald-400">
                {current.keyStatus.hint || '已配置'} · {current.keyStatus.status || '未自测'}
              </span>
            ) : (
              <span className="text-[11px] text-zinc-500">未配置</span>
            )}
          </div>

          <div className="flex gap-2">
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="粘贴 API Key（仅上传一次）"
              className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 outline-none focus:border-blue-500"
            />
            <button
              onClick={handleSave}
              disabled={busy !== null}
              className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {busy === 'save' ? '保存中' : '保存'}
            </button>
          </div>

          <div className="mt-2 flex items-center gap-3 text-[11px]">
            <button onClick={handleTest} disabled={busy !== null || !current.keyStatus?.configured} className="text-blue-400 hover:text-blue-300 disabled:text-zinc-600">
              {busy === 'test' ? '测试中…' : '连通性自测'}
            </button>
            {current.keyStatus?.configured && (
              <button onClick={handleDelete} disabled={busy !== null} className="text-zinc-500 hover:text-red-400">
                删除密钥
              </button>
            )}
            {current.docsUrl && (
              <a href={current.docsUrl} target="_blank" rel="noreferrer" className="ml-auto text-zinc-500 hover:text-zinc-300">
                获取 Key ↗
              </a>
            )}
          </div>

          {message && (
            <div className={`mt-2 text-[11px] ${message.type === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>
              {message.text}
            </div>
          )}
        </div>
      )}

      {/* 模型列表 */}
      <div className="min-h-0 flex-1 overflow-auto pr-1">
        <div className="mb-1 text-[11px] text-zinc-500">选择模型</div>
        <div className="space-y-1">
          {(current?.models || []).map((model) => {
            const active = model.id === selectedModelId;
            return (
              <button
                key={model.id}
                onClick={() => current && onSelect(current.key, model.id)}
                className={`w-full rounded-md border px-2.5 py-2 text-left transition ${
                  active ? 'border-blue-500/60 bg-blue-500/10' : 'border-transparent hover:bg-zinc-800/60'
                }`}
              >
                <div className="truncate text-xs text-zinc-200">{model.label}</div>
                <div className="mt-0.5 flex gap-1">
                  {model.capabilities.map((cap) => (
                    <span key={cap} className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                      {capabilityLabel[cap] || cap}
                    </span>
                  ))}
                </div>
              </button>
            );
          })}
          {!current && <div className="text-xs text-zinc-500">暂无厂商数据，请确认后端已迁移数据库</div>}
        </div>
      </div>
    </div>
  );
};

export default ModelMarketPanel;
