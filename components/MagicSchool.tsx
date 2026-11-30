import React, { useCallback, useEffect, useRef, useState } from 'react';

interface MagicSchoolProps {
  isOpen: boolean;
  onClose: () => void;
  language?: string;
  /** 进入 Agnes 视频工作室（P2） */
  onOpenStudio?: () => void;
}

interface TrialQuota {
  imageUnlimited: boolean;
  imageLimit: number | null;
  imageUsed: number;
  imageRemaining: number | null;
  videoUnlimited: boolean;
  videoLimit: number | null;
  videoUsed: number;
  videoRemaining: number | null;
}

interface TrialStatus {
  enabled: boolean;
  models: string[];
  defaultModel: string;
  videoModels: string[];
  defaultVideoModel: string;
  videoSeconds: number[];
  aspectRatios: string[];
  quota: TrialQuota;
}

interface TrialImage {
  url: string | null;
  b64_json: string | null;
}

interface VideoTask {
  videoId: string;
  model: string;
  status: string;
  progress: number;
  url: string | null;
  error: string;
}

const SESSION_KEY = 'architect-invite-session';
const IMAGE_SIZES = ['1024x1024', '1024x1536', '1536x1024'];

const COPY = {
  zh: {
    title: '魔法学校',
    subtitle: '学习试用 · 限时免费 · 不可商用',
    tabImage: '图片',
    tabVideo: '视频',
    promptLabel: '描述你想生成的画面',
    promptPlaceholder: '例如：黄昏时分的现代美术馆，清水混凝土与玻璃幕墙，建筑摄影',
    videoPlaceholder: '例如：雨后的未来城市街道，霓虹倒映在地面，镜头缓慢推进，电影感',
    model: '模型',
    size: '尺寸',
    ratio: '画幅',
    duration: '时长',
    count: '数量',
    generate: '开始生成',
    generateVideo: '生成视频',
    generating: '生成中，请稍候...',
    videoQueued: '已排队，正在生成视频...',
    videoProgress: (p: number) => `生成中 ${p}%`,
    videoDone: '视频生成完成',
    videoFailed: '视频生成失败',
    videoTimeout: '生成超时，请稍后重试',
    close: '关闭',
    disabled: '魔法学校暂未开放，请稍后再试',
    loginRequired: '登录状态已失效，请重新登录',
    quotaUnlimited: '今日不限额度',
    quotaImages: (remaining: number, used: number) => `图片剩余 ${remaining} 张（已用 ${used} 张）`,
    quotaImagesFree: (used: number) => `今日已用 ${used} 张`,
    quotaVideo: (remaining: number, used: number) => `视频剩余 ${remaining} 秒（已用 ${used} 秒）`,
    quotaVideoFree: (used: number) => `今日已用 ${used} 秒`,
    empty: '生成结果会显示在这里',
    failed: '生成失败',
    network: '网络错误，请稍后重试',
    download: '下载视频',
    openStudio: '进入视频工作室'
  },
  en: {
    title: 'Magic School',
    subtitle: 'Learning trial · Free for a limited time · Not for commercial use',
    tabImage: 'Image',
    tabVideo: 'Video',
    promptLabel: 'Describe the image you want',
    promptPlaceholder: 'e.g. A modern art museum at dusk, fair-faced concrete and glass curtain wall, architectural photography',
    videoPlaceholder: 'e.g. A futuristic city street after rain, neon reflected on the ground, slow camera push-in, cinematic',
    model: 'Model',
    size: 'Size',
    ratio: 'Aspect',
    duration: 'Duration',
    count: 'Count',
    generate: 'Generate',
    generateVideo: 'Generate video',
    generating: 'Generating, please wait...',
    videoQueued: 'Queued, generating video...',
    videoProgress: (p: number) => `Generating ${p}%`,
    videoDone: 'Video ready',
    videoFailed: 'Video generation failed',
    videoTimeout: 'Generation timed out. Please try again later.',
    close: 'Close',
    disabled: 'Magic School is not available right now. Please try again later.',
    loginRequired: 'Session expired. Please sign in again.',
    quotaUnlimited: 'Unlimited today',
    quotaImages: (remaining: number, used: number) => `${remaining} images left (${used} used)`,
    quotaImagesFree: (used: number) => `${used} images used today`,
    quotaVideo: (remaining: number, used: number) => `${remaining}s video left (${used}s used)`,
    quotaVideoFree: (used: number) => `${used}s video used today`,
    empty: 'Generated results will appear here',
    failed: 'Generation failed',
    network: 'Network error, please try again',
    download: 'Download video',
    openStudio: 'Open Video Studio'
  }
};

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

const MagicSchool: React.FC<MagicSchoolProps> = ({ isOpen, onClose, language, onOpenStudio }) => {
  const t = language === 'en' ? COPY.en : COPY.zh;
  const [mode, setMode] = useState<'image' | 'video'>('image');
  const [status, setStatus] = useState<TrialStatus | null>(null);
  const [statusError, setStatusError] = useState('');
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('');
  const [size, setSize] = useState(IMAGE_SIZES[0]);
  const [count, setCount] = useState(1);
  const [images, setImages] = useState<TrialImage[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState('');

  const [videoModel, setVideoModel] = useState('');
  const [videoSeconds, setVideoSeconds] = useState(5);
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [videoTask, setVideoTask] = useState<VideoTask | null>(null);
  const pollRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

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
        setVideoModel(prev => prev || data.data.defaultVideoModel || data.data.videoModels?.[0] || '');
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
      setVideoTask(null);
      setError('');
      loadStatus();
    } else {
      stopPolling();
    }
    return () => stopPolling();
  }, [isOpen, loadStatus, stopPolling]);

  const handleGenerateImage = async () => {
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
        headers: { 'Content-Type': 'application/json', 'X-Session-Token': token },
        body: JSON.stringify({ prompt: prompt.trim(), model, size, n: count })
      });
      const data = await response.json();

      if (data.success && data.data?.images?.length) {
        setImages(data.data.images);
        if (data.data.quota) setStatus(prev => (prev ? { ...prev, quota: data.data.quota } : prev));
      } else {
        setError(data.message || data.error || t.failed);
        if (data.quota) setStatus(prev => (prev ? { ...prev, quota: data.quota } : prev));
      }
    } catch (err) {
      console.error('[魔法学校] 图片生成失败:', err);
      setError(t.network);
    } finally {
      setIsGenerating(false);
    }
  };

  const pollVideo = (videoId: string, selectedModel: string) => {
    stopPolling();
    let attempts = 0;
    const token = getSessionToken();

    pollRef.current = window.setInterval(async () => {
      attempts += 1;
      if (attempts > 150) {
        stopPolling();
        setVideoTask(prev => (prev ? { ...prev, status: 'timeout', error: t.videoTimeout } : prev));
        return;
      }
      try {
        const response = await fetch(
          `${getApiBase()}/api/agnes/videos/${encodeURIComponent(videoId)}?model=${encodeURIComponent(selectedModel)}`,
          { headers: { 'X-Session-Token': token } }
        );
        const data = await response.json();
        if (!data.success || !data.data) return;

        const next = data.data;
        setVideoTask(prev => (prev ? {
          ...prev,
          status: next.status,
          progress: next.progress || 0,
          url: next.url || prev.url,
          error: next.status === 'failed' ? (next.error || t.videoFailed) : ''
        } : prev));

        if (next.status === 'completed' || next.status === 'failed') stopPolling();
      } catch (err) {
        // 单次轮询失败不终止，等待下一次
      }
    }, 2000);
  };

  const handleGenerateVideo = async () => {
    if (!prompt.trim() || isGenerating) return;
    const token = getSessionToken();
    if (!token) {
      setError(t.loginRequired);
      return;
    }

    setIsGenerating(true);
    setError('');
    stopPolling();

    try {
      const response = await fetch(`${getApiBase()}/api/agnes/videos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Session-Token': token },
        body: JSON.stringify({
          prompt: prompt.trim(),
          model: videoModel,
          seconds: videoSeconds,
          aspectRatio
        })
      });
      const data = await response.json();

      if (data.success && data.data?.videoId) {
        setVideoTask({
          videoId: data.data.videoId,
          model: data.data.model || videoModel,
          status: data.data.status || 'queued',
          progress: data.data.progress || 0,
          url: null,
          error: ''
        });
        if (data.data.quota) setStatus(prev => (prev ? { ...prev, quota: data.data.quota } : prev));
        pollVideo(data.data.videoId, data.data.model || videoModel);
      } else {
        setError(data.message || data.error || t.videoFailed);
        if (data.quota) setStatus(prev => (prev ? { ...prev, quota: data.quota } : prev));
      }
    } catch (err) {
      console.error('[魔法学校] 视频创建失败:', err);
      setError(t.network);
    } finally {
      setIsGenerating(false);
    }
  };

  if (!isOpen) return null;

  const quota = status?.quota;
  let quotaText = '';
  if (quota) {
    if (mode === 'image') {
      quotaText = quota.imageUnlimited
        ? t.quotaImagesFree(quota.imageUsed)
        : t.quotaImages(quota.imageRemaining ?? 0, quota.imageUsed);
    } else {
      quotaText = quota.videoUnlimited
        ? t.quotaVideoFree(quota.videoUsed)
        : t.quotaVideo(quota.videoRemaining ?? 0, quota.videoUsed);
    }
  }

  const videoBusy = videoTask && (videoTask.status === 'queued' || videoTask.status === 'in_progress');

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
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b" style={{ borderColor: 'var(--border-color)' }}>
          <div>
            <h3 className="text-lg font-black tracking-wide" style={{ color: 'var(--text-primary)' }}>{t.title}</h3>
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
          <div className="flex gap-2 p-1 rounded-xl" style={{ backgroundColor: 'var(--bg-tertiary)' }}>
            {(['image', 'video'] as const).map(item => (
              <button
                key={item}
                onClick={() => { setMode(item); setError(''); }}
                className="flex-1 py-2 rounded-lg text-xs font-bold transition-all"
                style={{
                  backgroundColor: mode === item ? 'rgba(99,102,241,0.25)' : 'transparent',
                  color: mode === item ? '#c7d2fe' : 'var(--text-tertiary)'
                }}
              >
                {item === 'image' ? t.tabImage : t.tabVideo}
              </button>
            ))}
          </div>

          {mode === 'video' && onOpenStudio && (
            <button
              onClick={onOpenStudio}
              className="w-full py-2 rounded-xl text-xs font-semibold border transition-colors hover:bg-white/5"
              style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
            >
              {t.openStudio}
            </button>
          )}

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
              placeholder={mode === 'image' ? t.promptPlaceholder : t.videoPlaceholder}
              rows={4}
              maxLength={2000}
              className="w-full resize-none rounded-xl px-4 py-3 text-sm outline-none border focus:border-indigo-500/60 transition-colors"
              style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
            />
          </div>

          {mode === 'image' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>{t.model}</label>
                <select value={model} onChange={e => setModel(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-xs outline-none border"
                  style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}>
                  {(status?.models || []).map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>{t.size}</label>
                <select value={size} onChange={e => setSize(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-xs outline-none border"
                  style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}>
                  {IMAGE_SIZES.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>{t.count}</label>
                <select value={count} onChange={e => setCount(Number(e.target.value))}
                  className="w-full rounded-xl px-3 py-2.5 text-xs outline-none border"
                  style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}>
                  {[1, 2, 3, 4].map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>{t.model}</label>
                <select value={videoModel} onChange={e => setVideoModel(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-xs outline-none border"
                  style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}>
                  {(status?.videoModels || []).map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>{t.duration}</label>
                <select value={videoSeconds} onChange={e => setVideoSeconds(Number(e.target.value))}
                  className="w-full rounded-xl px-3 py-2.5 text-xs outline-none border"
                  style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}>
                  {(status?.videoSeconds || [4, 5]).map(item => <option key={item} value={item}>{item}s</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>{t.ratio}</label>
                <select value={aspectRatio} onChange={e => setAspectRatio(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-xs outline-none border"
                  style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}>
                  {(status?.aspectRatios || ['16:9', '9:16', '1:1', '4:3', '3:4']).map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </div>
            </div>
          )}

          {error && (
            <div className="text-sm px-4 py-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300">
              {error}
            </div>
          )}

          <button
            onClick={mode === 'image' ? handleGenerateImage : handleGenerateVideo}
            disabled={isGenerating || !prompt.trim() || !status?.enabled || !!videoBusy}
            className="w-full py-3.5 rounded-2xl text-sm font-bold text-white transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 active:scale-[0.99]"
            style={{ background: 'linear-gradient(135deg, #6366f1, #a855f7)' }}
          >
            {isGenerating
              ? t.generating
              : mode === 'image'
                ? t.generate
                : videoBusy
                  ? t.videoProgress(videoTask?.progress || 0)
                  : t.generateVideo}
          </button>

          <div className="min-h-[180px] rounded-2xl border border-dashed flex items-center justify-center p-4" style={{ borderColor: 'var(--border-color)' }}>
            {mode === 'image' ? (
              images.length === 0 ? (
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
              )
            ) : !videoTask ? (
              <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{t.empty}</p>
            ) : videoTask.url ? (
              <div className="w-full space-y-2">
                <video src={videoTask.url} controls className="w-full rounded-xl" />
                <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                  <span>{t.videoDone}</span>
                  <a href={videoTask.url} target="_blank" rel="noreferrer" className="text-indigo-400 hover:text-indigo-300">
                    {t.download}
                  </a>
                </div>
              </div>
            ) : (
              <div className="w-full space-y-3 px-2">
                <p className="text-xs text-center" style={{ color: videoTask.error ? '#fb7185' : 'var(--text-secondary)' }}>
                  {videoTask.error
                    ? videoTask.error
                    : videoTask.status === 'queued'
                      ? t.videoQueued
                      : t.videoProgress(videoTask.progress)}
                </p>
                <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-tertiary)' }}>
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${Math.max(4, videoTask.progress)}%`, background: 'linear-gradient(90deg,#6366f1,#a855f7)' }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MagicSchool;
