/**
 * 主舞台（P2）：空态 / 排队 / 进度 / 播放 / 失败，一屏只有一个工作区。
 */
import React from 'react';
import { AlertCircle, Download, LayoutGrid, Play, RefreshCw, Sparkles } from 'lucide-react';
import type { StudioTask } from './useVideoTask.ts';
import type { StudioStrings } from './strings.ts';

interface VideoStageProps {
  task: StudioTask | null;
  t: StudioStrings;
  errorText?: string;
  saving?: boolean;
  onRetry: () => void;
  onRegenerate: () => void;
  onSaveToCanvas?: () => void;
  onUseExample?: (text: string) => void;
}

const EXAMPLE_TEXT = '清晨的混凝土庭院，镜头缓慢推进，光影流动';

const VideoStage: React.FC<VideoStageProps> = ({
  task,
  t,
  errorText,
  saving,
  onRetry,
  onRegenerate,
  onSaveToCanvas,
  onUseExample,
}) => {
  const status = task?.status || 'idle';
  const busy = status === 'queued' || status === 'generating';

  if (busy) {
    const progress = Math.max(0, Math.min(100, Math.round(task?.progress || 0)));
    return (
      <div className="vs-stage vs-stage--busy">
        <div
          className="vs-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          aria-label={t.generating}
        >
          <span className="vs-progress__bar" style={{ width: `${Math.max(progress, 6)}%` }} />
        </div>
        <p className="vs-stage__status">
          {status === 'queued' ? t.queued : `${t.generating} ${progress}%`}
        </p>
        <p className="vs-stage__prompt">{task?.prompt}</p>
      </div>
    );
  }

  if (task && status === 'completed' && task.url) {
    return (
      <div className="vs-stage vs-stage--result">
        <video className="vs-video" src={task.url} controls autoPlay loop playsInline />
        <div className="vs-result-actions">
          {onSaveToCanvas && (
            <button type="button" className="vs-ghost-btn" onClick={onSaveToCanvas} disabled={saving}>
              <LayoutGrid size={16} aria-hidden />
              {saving ? t.saving : t.saveToCanvas}
            </button>
          )}
          <a className="vs-ghost-btn" href={task.url} download target="_blank" rel="noreferrer">
            <Download size={16} aria-hidden />
            {t.download}
          </a>
          <button type="button" className="vs-ghost-btn" onClick={onRegenerate}>
            <RefreshCw size={16} aria-hidden />
            {t.regenerate}
          </button>
        </div>
      </div>
    );
  }

  if (task && (status === 'failed' || status === 'timeout' || status === 'quota_exceeded')) {
    const isQuota = status === 'quota_exceeded';
    return (
      <div className="vs-stage vs-stage--error">
        <AlertCircle size={28} aria-hidden />
        <p className="vs-stage__status">
          {isQuota ? t.quotaExceeded : status === 'timeout' ? t.timeout : t.failed}
        </p>
        {task.error && !isQuota && (
          <p className="vs-stage__hint">{errorText || task.error}</p>
        )}
        {!isQuota && (
          <button type="button" className="vs-ghost-btn" onClick={onRetry}>
            <RefreshCw size={16} aria-hidden />
            {t.retry}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="vs-stage vs-stage--empty">
      <div className="vs-empty-icon">
        <Sparkles size={26} aria-hidden />
      </div>
      <h2 className="vs-stage__title">{t.emptyTitle}</h2>
      <p className="vs-stage__hint">{t.emptyHint}</p>
      <button
        type="button"
        className="vs-stage__example"
        onClick={() => onUseExample?.(EXAMPLE_TEXT)}
        disabled={!onUseExample}
      >
        <Play size={13} aria-hidden />
        {t.example}
      </button>
    </div>
  );
};

export default VideoStage;
