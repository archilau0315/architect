/**
 * 模型市场面板（P1.5 · Material 3）
 * 职责：厂商与模型选择、密钥配置/自测、自定义 OpenAI 兼容厂商（含视频网关）。
 */
import React, { useMemo, useState } from 'react';
import {
  Capability,
  StudioProvider,
  createCustomProvider,
  saveKey,
  testKey,
  deleteKey
} from '../api/studioClient';
import { useStudioUi } from '../ui/theme';

interface Props {
  providers: StudioProvider[];
  selectedProviderKey: string;
  selectedModelId: string;
  onSelect: (providerKey: string, modelId: string) => void;
  onRefresh: () => void;
}

const CAPABILITIES: Capability[] = ['chat', 'vision', 'image', 'video'];

const capLabel: Record<string, { zh: string; en: string }> = {
  chat: { zh: '对话', en: 'Chat' },
  vision: { zh: '识图', en: 'Vision' },
  image: { zh: '生图', en: 'Image' },
  video: { zh: '视频', en: 'Video' }
};

const ModelMarketPanel: React.FC<Props> = ({
  providers,
  selectedProviderKey,
  selectedModelId,
  onSelect,
  onRefresh
}) => {
  const { lang, t, p } = useStudioUi();
  const [keyInput, setKeyInput] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [showCustom, setShowCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [customModels, setCustomModels] = useState('');
  const [customCaps, setCustomCaps] = useState<Capability[]>(['chat', 'video']);

  const current = useMemo(
    () => providers.find((item) => item.key === selectedProviderKey) || providers[0] || null,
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
      setMessage({ type: 'error', text: lang === 'en' ? 'Paste the full API key' : '请粘贴完整的 API Key' });
      return;
    }
    runAction('save', async () => {
      const result = await saveKey(current.key, keyInput.trim());
      setKeyInput('');
      return `${t('keySaved')}（${result.hint}）`;
    });
  };

  const handleTest = () => {
    if (!current) return;
    runAction('test', async () => {
      const result = await testKey(current.key);
      return `${t('testPassed')} · ${result.modelCount}`;
    });
  };

  const handleDelete = () => {
    if (!current) return;
    runAction('delete', async () => {
      await deleteKey(current.key);
      return t('keyDeleted');
    });
  };

  const toggleCap = (cap: Capability) => {
    setCustomCaps((prev) => (prev.includes(cap) ? prev.filter((item) => item !== cap) : [...prev, cap]));
  };

  const handleCreateCustom = async () => {
    const ids = customModels
      .split(/[,，\s]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (!customName.trim() || !customBaseUrl.trim() || ids.length === 0) {
      setMessage({ type: 'error', text: lang === 'en' ? 'Fill name, base URL and model IDs' : '请填写名称、Base URL 与模型 ID' });
      return;
    }
    setBusy('custom');
    setMessage(null);
    try {
      await createCustomProvider({
        name: customName.trim(),
        baseUrl: customBaseUrl.trim(),
        models: ids.map((id) => ({ id, label: id, capabilities: customCaps }))
      });
      setShowCustom(false);
      setCustomName('');
      setCustomBaseUrl('');
      setCustomModels('');
      setMessage({ type: 'ok', text: lang === 'en' ? 'Provider added' : '厂商已添加' });
      onRefresh();
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || '添加失败' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden">
      {/* 厂商列表 */}
      <div className="grid grid-cols-2 gap-2">
        {providers.map((provider) => {
          const active = current?.key === provider.key;
          return (
            <button
              key={provider.key}
              onClick={() => onSelect(provider.key, provider.models[0]?.id || '')}
              className={`rounded-2xl border px-3 py-2 text-left transition ${
                active
                  ? p.tonal
                  : `border ${p.outline} ${p.surface} ${p.textSecondary} hover:bg-black/5`
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-medium">{provider.name}</span>
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    provider.keyStatus?.configured ? 'bg-[#188038]' : 'bg-[#9aa0a6]'
                  }`}
                />
              </div>
              <div className={`mt-0.5 text-[10px] ${p.textTertiary}`}>
                {t('modelsCount', { n: provider.models.length })}
              </div>
            </button>
          );
        })}
        {providers.length === 0 && <div className={`text-xs ${p.textSecondary}`}>{t('noProviders')}</div>}
      </div>

      {/* 自定义厂商 */}
      <button
        onClick={() => setShowCustom((prev) => !prev)}
        className={`w-full rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${p.outline} ${p.textSecondary} hover:bg-black/5`}
      >
        {showCustom ? t('cancel') : t('customProvider')}
      </button>

      {showCustom && (
        <div className={`space-y-2 rounded-2xl border p-3 ${p.outline}`}>
          <input
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder={t('providerName')}
            className={`w-full rounded-xl border px-3 py-2 text-xs outline-none focus:border-[#1a73e8] ${p.input}`}
          />
          <input
            value={customBaseUrl}
            onChange={(e) => setCustomBaseUrl(e.target.value)}
            placeholder={t('baseUrl')}
            className={`w-full rounded-xl border px-3 py-2 text-xs outline-none focus:border-[#1a73e8] ${p.input}`}
          />
          <input
            value={customModels}
            onChange={(e) => setCustomModels(e.target.value)}
            placeholder={t('modelIds')}
            className={`w-full rounded-xl border px-3 py-2 text-xs outline-none focus:border-[#1a73e8] ${p.input}`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-[11px] ${p.textTertiary}`}>{t('capabilities')}</span>
            {CAPABILITIES.map((cap) => (
              <label key={cap} className={`flex items-center gap-1 text-[11px] ${p.textSecondary}`}>
                <input
                  type="checkbox"
                  checked={customCaps.includes(cap)}
                  onChange={() => toggleCap(cap)}
                  className="h-3 w-3 accent-[#1a73e8]"
                />
                {capLabel[cap]?.[lang] || cap}
              </label>
            ))}
          </div>
          <button
            onClick={handleCreateCustom}
            disabled={busy !== null}
            className={`w-full rounded-full px-3 py-2 text-xs font-medium disabled:opacity-50 ${p.primaryButton}`}
          >
            {busy === 'custom' ? t('creating') : t('createProvider')}
          </button>
        </div>
      )}

      {/* 密钥配置 */}
      {current && (
        <div className={`rounded-2xl border p-3 ${p.outline}`}>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium">{current.name}</span>
            <span className={`text-[11px] ${current.keyStatus?.configured ? 'text-[#188038]' : p.textTertiary}`}>
              {current.keyStatus?.configured ? current.keyStatus.hint || t('keyConfigured') : t('keyMissing')}
            </span>
          </div>

          <div className="flex gap-2">
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder={t('keyPlaceholder')}
              className={`min-w-0 flex-1 rounded-xl border px-3 py-2 text-xs outline-none focus:border-[#1a73e8] ${p.input}`}
            />
            <button
              onClick={handleSave}
              disabled={busy !== null}
              className={`rounded-full px-4 py-1.5 text-xs font-medium disabled:opacity-50 ${p.primaryButton}`}
            >
              {busy === 'save' ? '…' : t('saveKey')}
            </button>
          </div>

          <div className="mt-2 flex items-center gap-3 text-[11px]">
            <button
              onClick={handleTest}
              disabled={busy !== null || !current.keyStatus?.configured}
              className={`${p.primary} hover:opacity-80 disabled:opacity-40`}
            >
              {busy === 'test' ? t('testing') : t('testKey')}
            </button>
            {current.keyStatus?.configured && (
              <button onClick={handleDelete} disabled={busy !== null} className={`${p.danger} hover:opacity-80`}>
                {t('deleteKey')}
              </button>
            )}
            {current.docsUrl && (
              <a href={current.docsUrl} target="_blank" rel="noreferrer" className={`ml-auto ${p.textTertiary} hover:opacity-80`}>
                Key ↗
              </a>
            )}
          </div>

          {message && (
            <div className={`mt-2 text-[11px] ${message.type === 'ok' ? 'text-[#188038]' : p.danger}`}>
              {message.text}
            </div>
          )}
        </div>
      )}

      {/* 模型列表 */}
      <div className="min-h-0 flex-1 overflow-auto pr-1">
        <div className={`mb-1.5 text-[11px] ${p.textTertiary}`}>{t('chooseModel')}</div>
        <div className="space-y-1">
          {(current?.models || []).map((model) => {
            const active = model.id === selectedModelId;
            return (
              <button
                key={model.id}
                onClick={() => current && onSelect(current.key, model.id)}
                className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                  active ? p.tonal : 'border-transparent hover:bg-black/5'
                }`}
              >
                <div className="truncate text-xs">{model.label}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {model.capabilities.map((cap) => (
                    <span key={cap} className={`rounded-full px-2 py-0.5 text-[10px] ${p.containerHigh} ${p.textSecondary}`}>
                      {capLabel[cap]?.[lang] || cap}
                    </span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className={`text-[10px] leading-relaxed ${p.textTertiary}`}>{t('byokHint')}</div>
    </div>
  );
};

export default ModelMarketPanel;
