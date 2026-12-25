/**
 * 模型市场面板（v3 · 深色专业工具风）
 * 职责：厂商与模型选择、密钥配置/自测、自定义 OpenAI 兼容厂商（含视频网关）。
 */
import React, { useMemo, useState } from 'react';
import { Check, KeyRound, Plus } from 'lucide-react';
import {
  Capability,
  StudioProvider,
  createCustomProvider,
  saveKey,
  testKey,
  deleteKey,
  refreshProviderModels
} from '../api/studioClient';
import { useStudioUi } from '../ui/theme';
import ApiTokenPanel from './ApiTokenPanel';
import Button from '../../ui/Button';
import TextField from '../../ui/TextField';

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
      setMessage({ type: 'error', text: err?.message || (lang === 'en' ? 'Action failed' : '操作失败') });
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
      return lang === 'en' ? `${t('keySaved')} (${result.hint})` : `${t('keySaved')}（${result.hint}）`;
    });
  };

  const handleTest = () => {
    if (!current) return;
    runAction('test', async () => {
      const result = await testKey(current.key);
      return `${t('testPassed')} · ${result.modelCount}`;
    });
  };

  const handleRefresh = () => {
    if (!current) return;
    runAction('refresh', async () => {
      const result = await refreshProviderModels(current.key);
      return lang === 'en' ? `${result.count} models refreshed` : `${result.count} 个模型已更新`;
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
      setMessage({ type: 'error', text: err?.message || (lang === 'en' ? 'Could not add the provider' : '添加失败') });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden">
      <div className="shrink-0">
        <div className="s-label mb-2">{lang === 'zh' ? '厂商' : 'Providers'}</div>
        <div className="grid grid-cols-2 gap-1.5">
          {providers.map((provider) => {
            const active = current?.key === provider.key;
            return (
              <button
                key={provider.key}
                onClick={() => onSelect(provider.key, provider.models[0]?.id || '')}
                className={`s-focus flex flex-col rounded-[10px] border px-2.5 py-2 text-left transition-colors ${
                  active ? 's-active-border s-tonal' : `${p.outline} ${p.textSecondary} ${p.hover}`
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      provider.keyStatus?.configured ? 's-status-ok' : 's-status-run opacity-50'
                    }`}
                  />
                  <span className="truncate kb-fs-11 font-medium">{provider.name}</span>
                </span>
                <span className={`mt-0.5 pl-3 kb-fs-10 ${p.textTertiary}`}>
                  {t('modelsCount', { n: provider.models.length })}
                </span>
              </button>
            );
          })}
        </div>
        {providers.length === 0 && <div className={`mt-2 kb-fs-11 ${p.textTertiary}`}>{t('noProviders')}</div>}
      </div>

      <Button
        variant="ghost"
        size="sm"
        block
        icon={<Plus size={13} />}
        onClick={() => setShowCustom((prev) => !prev)}
        className="shrink-0"
      >
        {showCustom ? t('cancel') : t('customProvider')}
      </Button>

      {showCustom && (
        <div className={`shrink-0 space-y-2 rounded-[12px] border p-3 ${p.outline}`}>
          <TextField
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder={t('providerName')}
            className="w-full"
          />
          <TextField
            value={customBaseUrl}
            onChange={(e) => setCustomBaseUrl(e.target.value)}
            placeholder={t('baseUrl')}
            className="w-full"
          />
          <TextField
            value={customModels}
            onChange={(e) => setCustomModels(e.target.value)}
            placeholder={t('modelIds')}
            className="w-full"
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className={`kb-fs-10 ${p.textTertiary}`}>{t('capabilities')}</span>
            {CAPABILITIES.map((cap) => (
              <label key={cap} className={`flex items-center gap-1 kb-fs-11 ${p.textSecondary}`}>
                <input
                  type="checkbox"
                  checked={customCaps.includes(cap)}
                  onChange={() => toggleCap(cap)}
                  className="h-3 w-3 s-check"
                />
                {capLabel[cap]?.[lang] || cap}
              </label>
            ))}
          </div>
          <Button
            block
            onClick={handleCreateCustom}
            disabled={busy !== null}
          >
            {busy === 'custom' ? t('creating') : t('createProvider')}
          </Button>
        </div>
      )}

      {current && (current.platform ? (
        <div className="notice" style={{ alignItems: 'flex-start' }}>
          <span>
            {lang === 'en'
              ? 'Trial model hosted by the platform: no key required, rate limited server-side, for development only.'
              : '平台试用模型：无需配置 Key，由服务器统一限流，仅用于开发阶段。'}
          </span>
        </div>
      ) : (
        <div className={`shrink-0 rounded-[12px] border p-3 ${p.outline}`}>
          <div className="mb-2 flex items-center gap-2">
            <KeyRound size={13} className={p.textTertiary} />
            <span className={`truncate kb-fs-12 font-medium ${p.text}`}>{current.name}</span>
            <span className={`ml-auto shrink-0 kb-fs-10 ${current.keyStatus?.configured ? 's-text-3' : p.textTertiary}`}>
              {current.keyStatus?.configured ? current.keyStatus.hint || t('keyConfigured') : t('keyMissing')}
            </span>
          </div>

          <div className="flex gap-1.5">
            <TextField
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder={t('keyPlaceholder')}
              className="min-w-0 flex-1"
            />
            <Button
              onClick={handleSave}
              disabled={busy !== null}
              className="shrink-0"
            >
              {busy === 'save' ? '…' : t('saveKey')}
            </Button>
          </div>

          <div className="mt-2 flex items-center gap-3 kb-fs-11">
            <Button
              size="sm"
              variant="ghost"
              onClick={handleTest}
              disabled={busy !== null || !current.keyStatus?.configured}
            >
              {busy === 'test' ? t('testing') : t('testKey')}
            </Button>
            {current.keyStatus?.configured && (
              <Button size="sm" variant="ghost" onClick={handleRefresh} disabled={busy !== null}>
                {busy === 'refresh' ? t('testing') : lang === 'en' ? 'Refresh models' : '刷新模型'}
              </Button>
            )}
            {current.keyStatus?.configured && (
              <Button size="sm" variant="danger" onClick={handleDelete} disabled={busy !== null}>
                {t('deleteKey')}
              </Button>
            )}
            {current.docsUrl && (
              <a href={current.docsUrl} target="_blank" rel="noreferrer" className={`ml-auto ${p.textTertiary} hover:underline`}>
                Key ↗
              </a>
            )}
          </div>

          {message && (
            <div className={`mt-2 kb-fs-11 ${message.type === 'ok' ? 's-status-ok-text' : p.danger}`}>
              {message.text}
            </div>
          )}
        </div>
      ))}

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="s-label mb-1.5">{t('chooseModel')}</div>
        <div className="-mr-1 min-h-0 flex-1 space-y-1 overflow-auto pr-1">
          {(current?.models || []).map((model) => {
            const active = model.id === selectedModelId;
            return (
              <button
                key={model.id}
                onClick={() => current && onSelect(current.key, model.id)}
                className={`flex w-full flex-col rounded-[10px] border px-2.5 py-2 text-left transition-colors ${
                  active ? 's-active-border s-tonal' : `border-transparent ${p.hover}`
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <span className="truncate kb-fs-12">{model.label}</span>
                  {active && <Check size={12} className="ml-auto shrink-0" />}
                </span>
                <span className="mt-1 flex flex-wrap gap-1">
                  {model.capabilities.map((cap) => (
                    <span
                      key={cap}
                      className={`rounded-full px-1.5 py-[1px] kb-fs-10 ${
                        active ? 's-chip-active' : `${p.container} ${p.textTertiary}`
                      }`}
                    >
                      {capLabel[cap]?.[lang] || cap}
                    </span>
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <ApiTokenPanel />

      <div className={`shrink-0 kb-fs-10 leading-relaxed ${p.textTertiary}`}>{t('byokHint')}</div>
    </div>
  );
};

export default ModelMarketPanel;
