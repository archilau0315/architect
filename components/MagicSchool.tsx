import React, { useCallback, useEffect, useState } from 'react';

interface MagicSchoolProps {
  isOpen: boolean;
  onClose: () => void;
  language?: string;
}

interface TrialQuota {
  imageUnlimited: boolean;
  imageLimit: number | null;
  imageUsed: number;
  imageRemaining: number | null;
}

interface TrialStatus {
  enabled: boolean;
  models: string[];
  defaultModel: string;
  quota: TrialQuota;
}

interface TrialImage {
  url: string | null;
  b64_json: string | null;
}

const SESSION_KEY = 'architect-invite-session';

const COPY = {
  zh: {
    title: '魔法学校',
    subtitle: '学习试用 · 限时免费 · 不可商用',
    promptLabel: '描述你想生成的画面',
    promptPlaceholder: '例如：黄昏时分的现代美术馆，清水混凝土与玻璃幕墙，建筑摄影',
    model: '模型',
    size: '尺寸',
    count: '数量',
    generate: '开始生成',
    generating: '生成中，请稍候...',
    close: '关闭',
    disabled: '魔法学校暂未开放，请稍后再试',
    loginRequired: '登录状态已失效，请重新登录',
    quotaUnlimited: '今日不限额度',
    quotaRemaining: (remaining: number, used: number) => `今日剩余 ${remaining} 张（已用 ${used} 张）`,
    empty: '生成结果会显示在这里',
    failed: '生成失败',
    network: '网络错误，请稍后重试',
    limit: '单次最多 4 张'
  },
  en: {
    title: 'Magic School',
    subtitle: 'Learning trial · Free for a limited time · Not for commercial use',
    promptLabel: 'Describe the image you want',
    promptPlaceholder: 'e.g. A modern art museum at dusk, fair-faced concrete and glass curtain wall, architectural photography',
    model: 'Model',
    size: 'Size',
    count: 'Count',
    generate: 'Generate',
    generating: 'Generating, please wait...',
    close: 'Close',
    disabled: 'Magic School is not available right now. Please try again later.',
    loginRequired: 'Session expired. Please sign in again.',
    quotaUnlimited: 'Unlimited today',
    quotaRemaining: (remaining: number, used: number) => `${remaining} left today (${used} used)`,
    empty: 'Generated images will appear here',
    failed: 'Generation failed',
    network: 'Network error, please try again',
    limit: 'Up to 4 images per request'
  }
};

const SIZES = ['1024x1024', '1024x1536', '1536x1024'];

function getApiBase() {
  const isDev =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.port === '3000';
  return isDev ? '/aitools/architect' : 'https://api.kbitai.com.cn';
}

function getSessionToken(): string {
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return '';
  try {
    return btoa(unescape(encodeURIComponent(raw)));
  } catch {
    return '';
  }
}

const MagicSchool: React.FC<MagicSchoolProps> = ({ isOpen, onClose, language }) => {
  const t = language === 'en' ? COPY.en : COPY.zh;
  const [status, setStatus] = useState<TrialStatus | null>(null);
  const [statusError, setStatusError] = useState('');
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('');
  const [size, setSize] = useState(SIZES[0]);
  const [count, setCount] = useState(1);
  const [images, setImages] = useState<TrialImage[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState('');

  const loadStatus = useCallback(async () => {
    const token = getSessionToken();
    if (!token) {
      setStatusError(t.loginRequired);
      return;
    }
    setStatusError('');
    try {
      const response = await fetch(`${getApiBase()}/api/agnes/status`, {
        headers: { 'X-Session-Token': token }
      });
      const data = await response.json();
      if (data.success && data.data) {
        setStatus(data.data);
        setModel(prev => prev || data.data.defaultModel || data.data.models?.[0] || '');
      } else {
        setStatusError(data.message || data.error || t.disabled);
      }
    } catch (err) {
      console.error('[魔法学校] 获取状态失败:', err);
      setStatusError(t.network);
    }
  }, [t]);

  useEffect(() => {
    if (isOpen) {
      setImages([]);
      setError('');
      loadStatus();
    }
  }, [isOpen, loadStatus]);

  const handleGenerate = async () => {
    if (!prompt.trim() || isGenerating) return;
    const token = getSessionToken();
    if (!token) {
      setError(t.loginRequired);
      return;
    }

    setIsGenerating(true);
    setError('');

    try {
      const response = await fetch(`${getApiBase()}/api/agnes/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Session-Token': token
        },
        body: JSON.stringify({ prompt: prompt.trim(), model, size, n: count })
      });
      const data = await response.json();

      if (data.success && data.data?.images?.length) {
        setImages(data.data.images);
        if (data.data.quota) {
          setStatus(prev => (prev ? { ...prev, quota: data.data.quota } : prev));
        }
      } else {
        setError(data.message || data.error || t.failed);
        if (data.quota) {
          setStatus(prev => (prev ? { ...prev, quota: data.quota } : prev));
        }
      }
    } catch (err) {
      console.error('[魔法学校] 生成失败:', err);
      setError(t.network);
    } finally {
      setIsGenerating(false);
    }
  };

  if (!isOpen) return null;

  const quota = status?.quota;
  const quotaText = quota
    ? quota.imageUnlimited
      ? t.quotaUnlimited
      : t.quotaRemaining(quota.imageRemaining ?? 0, quota.imageUsed)
    : '';

  return (
    <div
      className="fixed inset-0 z-[9998] flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(2, 6, 23, 0.72)', backdropFilter: 'blur(6px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto custom-scrollbar rounded-3xl border shadow-2xl"
        style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-color)' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b" style={{ borderColor: 'var(--border-color)' }}>
          <div>
            <h3 className="text-lg font-black tracking-wide" style={{ color: 'var(--text-primary)' }}>
              {t.title}
            </h3>
            <p className="text-[11px] mt-1" style={{ color: 'var(--text-tertiary)' }}>{t.subtitle}</p>
          </div>
          <div className="flex items-center gap-3">
            {quotaText && (
              <span className="text-[10px] px-2.5 py-1 rounded-full border border-emerald-500/30 text-emerald-400 bg-emerald-500/10 whitespace-nowrap">
                {quotaText}
              </span>
            )}
            <button
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/10 transition-colors"
              style={{ color: 'var(--text-tertiary)' }}
              title={t.close}
            >
              ✕
            </button>
          </div>
        </div>

        <div className="px-6 py-5 space-y-4">
          {statusError && (
            <div className="text-sm px-4 py-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
              {statusError}
            </div>
          )}
          {status && !status.enabled && (
            <div className="text-sm px-4 py-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
              {t.disabled}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {t.promptLabel}
            </label>
            <textarea
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              placeholder={t.promptPlaceholder}
              rows={4}
              maxLength={2000}
              className="w-full resize-none rounded-xl px-4 py-3 text-sm outline-none border focus:border-indigo-500/60 transition-colors"
              style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>{t.model}</label>
              <select
                value={model}
                onChange={e => setModel(e.target.value)}
                className="w-full rounded-xl px-3 py-2.5 text-xs outline-none border"
                style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
              >
                {(status?.models || []).map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>{t.size}</label>
              <select
                value={size}
                onChange={e => setSize(e.target.value)}
                className="w-full rounded-xl px-3 py-2.5 text-xs outline-none border"
                style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
              >
                {SIZES.map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>{t.count}</label>
              <select
                value={count}
                onChange={e => setCount(Number(e.target.value))}
                className="w-full rounded-xl px-3 py-2.5 text-xs outline-none border"
                style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
              >
                {[1, 2, 3, 4].map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </div>
          </div>

          {error && (
            <div className="text-sm px-4 py-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300">
              {error}
            </div>
          )}

          <button
            onClick={handleGenerate}
            disabled={isGenerating || !prompt.trim() || !status?.enabled}
            className="w-full py-3.5 rounded-2xl text-sm font-bold text-white transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 active:scale-[0.99]"
            style={{ background: 'linear-gradient(135deg, #6366f1, #a855f7)' }}
          >
            {isGenerating ? t.generating : t.generate}
          </button>

          <div className="min-h-[180px] rounded-2xl border border-dashed flex items-center justify-center p-4" style={{ borderColor: 'var(--border-color)' }}>
            {images.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{t.empty}</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 w-full">
                {images.map((img, index) => {
                  const src = img.url || (img.b64_json ? `data:image/png;base64,${img.b64_json}` : '');
                  if (!src) return null;
                  return (
                    <a key={index} href={src} target="_blank" rel="noreferrer" className="block rounded-xl overflow-hidden border" style={{ borderColor: 'var(--border-color)' }}>
                      <img src={src} alt={`trial-${index + 1}`} className="w-full h-auto object-cover" />
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MagicSchool;
