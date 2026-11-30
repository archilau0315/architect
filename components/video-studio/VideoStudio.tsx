/**
 * 视频工作室（P2 外壳）
 * 三区结构：顶栏 + 主舞台 + 输入坞，参数走抽屉，历史走胶片条。
 * 仅使用 Agnes 试用通道，额度由后端 /api/agnes/status 下发。
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, LayoutGrid, MoreHorizontal, Settings2 } from 'lucide-react';
import { getAgnesStatus, type AgnesStatus } from '../../services/agnesProvider.ts';
import { saveVideoToCanvas } from '../../services/magicCanvasService.ts';
import { getStudioStrings, describeStudioError } from './strings.ts';
import { useVideoDraft } from './useVideoDraft.ts';
import { useVideoTask } from './useVideoTask.ts';
import VideoStage from './VideoStage.tsx';
import PromptDock from './PromptDock.tsx';
import ParamsDrawer from './ParamsDrawer.tsx';
import TaskFilmstrip from './TaskFilmstrip.tsx';
import './videoStudio.css';

interface VideoStudioProps {
  language?: string;
  onBack?: () => void;
  onExitStudio?: () => void;
  onOpenCanvas?: () => void;
  onBusyStateChange?: (busy: boolean) => void;
}

const prettyModel = (model?: string) => {
  if (!model) return 'Agnes Video';
  return model
    .replace(/^agnes-/, 'Agnes ')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
};

const VideoStudio: React.FC<VideoStudioProps> = ({
  language,
  onBack,
  onExitStudio,
  onOpenCanvas,
  onBusyStateChange,
}) => {
  const t = useMemo(() => getStudioStrings(language), [language]);
  const { draft, patchDraft } = useVideoDraft();
  const { task, history, generate, cancel, selectTask } = useVideoTask();

  const [status, setStatus] = useState<AgnesStatus | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; kind: 'info' | 'error' } | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [savingCanvas, setSavingCanvas] = useState(false);

  const busy = task?.status === 'queued' || task?.status === 'generating';

  const refreshStatus = useCallback(async () => {
    try {
      const next = await getAgnesStatus();
      setStatus(next);
      setAuthRequired(false);
    } catch (error) {
      if ((error as { status?: number })?.status === 401) setAuthRequired(true);
      else setToast({ text: describeStudioError(error as { code?: string; status?: number; message?: string }, t), kind: 'error' });
    }
  }, [t]);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    onBusyStateChange?.(busy);
  }, [busy, onBusyStateChange]);

  useEffect(() => {
    if (task?.status === 'completed' || task?.status === 'failed' || task?.status === 'quota_exceeded') {
      refreshStatus();
    }
  }, [task?.status, refreshStatus]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const videoSeconds = status?.videoSeconds?.length ? status.videoSeconds : [4, 5];
  const aspectRatios = status?.aspectRatios?.length ? status.aspectRatios : ['16:9', '9:16', '1:1'];
  const modelLabel = prettyModel(status?.defaultVideoModel || draft.model);

  const quotaText = useMemo(() => {
    const quota = status?.quota;
    if (!quota) return '';
    if (quota.videoUnlimited) return t.quotaUnlimited;
    if (typeof quota.videoRemaining === 'number') return t.quotaLeft(quota.videoRemaining);
    return '';
  }, [status, t]);

  const metaText = useMemo(() => {
    const mode = draft.mode === 'keyframe' ? t.modeKeyframe : t.modeText;
    const ratio = draft.mode === 'keyframe' ? t.keyframeHint : draft.aspectRatio;
    return `${mode} · ${ratio} · ${draft.seconds}s · 720P`;
  }, [draft, t]);

  const canGenerate = useMemo(() => {
    if (authRequired || busy || !draft.prompt.trim()) return false;
    if (!status) return false;
    if (draft.mode === 'keyframe') return Boolean(draft.firstFrame || draft.lastFrame);
    return true;
  }, [authRequired, busy, draft, status]);

  const handleGenerate = useCallback(() => {
    if (!draft.prompt.trim()) {
      setToast({ text: t.promptRequired, kind: 'error' });
      return;
    }
    if (draft.mode === 'keyframe' && !draft.firstFrame && !draft.lastFrame) {
      setToast({ text: t.keyframeHint, kind: 'error' });
      return;
    }
    generate({
      prompt: draft.prompt.trim(),
      mode: draft.mode,
      seconds: draft.seconds,
      aspectRatio: draft.mode === 'text' ? draft.aspectRatio : undefined,
      firstFrame: draft.mode === 'keyframe' ? draft.firstFrame || undefined : undefined,
      lastFrame: draft.mode === 'keyframe' ? draft.lastFrame || undefined : undefined,
      model: status?.defaultVideoModel || draft.model,
    });
  }, [draft, generate, status, t]);

  const handleRetry = useCallback(() => {
    if (!task) return;
    generate({
      prompt: task.prompt,
      mode: task.mode,
      seconds: task.seconds,
      aspectRatio: task.aspectRatio || undefined,
      firstFrame: draft.firstFrame || undefined,
      lastFrame: draft.lastFrame || undefined,
      model: status?.defaultVideoModel || draft.model,
    });
  }, [task, draft, generate, status]);

  // 结果沉淀到画布（默认项目「魔法学校」）
  const handleSaveToCanvas = useCallback(async () => {
    if (!task || !task.url || savingCanvas) return;
    setSavingCanvas(true);
    try {
      await saveVideoToCanvas({
        prompt: task.prompt,
        mode: task.mode,
        seconds: task.seconds,
        aspectRatio: task.aspectRatio,
        model: status?.defaultVideoModel || draft.model,
        videoId: task.videoId,
        url: task.url,
      });
      setToast({ text: t.saved, kind: 'info' });
    } catch (error) {
      const unauthorized = error instanceof Error && error.message === 'UNAUTHORIZED';
      setToast({ text: unauthorized ? t.errAuth : t.saveFailed, kind: 'error' });
    } finally {
      setSavingCanvas(false);
    }
  }, [task, savingCanvas, status, draft.model, t]);

  // 快捷键：⌘/Ctrl + Enter 生成，Esc 收起菜单
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && canGenerate) {
        event.preventDefault();
        handleGenerate();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canGenerate, handleGenerate]);

  return (
    <div className="video-studio">
      <header className="vs-topbar">
        {onBack && (
          <button type="button" className="vs-icon-btn" onClick={onBack} aria-label={t.back} title={t.back}>
            <ArrowLeft size={18} aria-hidden />
          </button>
        )}
        <h1 className="vs-topbar__title">{t.title}</h1>
        <span className="vs-topbar__badge">Agnes</span>
        <div className="vs-topbar__actions">
          {onOpenCanvas && (
            <button
              type="button"
              className="vs-icon-btn"
              onClick={onOpenCanvas}
              aria-label={t.openCanvas}
              title={t.openCanvas}
            >
              <LayoutGrid size={18} aria-hidden />
            </button>
          )}
          <button
            type="button"
            className="vs-icon-btn"
            onClick={() => setDrawerOpen(true)}
            aria-label={t.params}
            title={t.params}
          >
            <Settings2 size={18} aria-hidden />
          </button>
          <div className="vs-menu-wrap">
            <button
              type="button"
              className="vs-icon-btn"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label={t.more}
              aria-expanded={menuOpen}
            >
              <MoreHorizontal size={18} aria-hidden />
            </button>
            {menuOpen && (
              <div className="vs-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onExitStudio?.();
                  }}
                >
                  {t.exitStudio}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="vs-main">
        {authRequired ? (
          <div className="vs-stage vs-stage--empty">
            <h2 className="vs-stage__title">{t.loginRequired}</h2>
          </div>
        ) : (
          <VideoStage
            task={task}
            t={t}
            errorText={
              task?.error
                ? describeStudioError({ code: task.errorCode || undefined, message: task.error }, t)
                : undefined
            }
            saving={savingCanvas}
            onSaveToCanvas={task?.status === 'completed' ? handleSaveToCanvas : undefined}
            onRetry={handleRetry}
            onRegenerate={handleGenerate}
            onUseExample={(text) => patchDraft({ prompt: text })}
          />
        )}
      </main>

      <TaskFilmstrip history={history} activeId={task?.id || null} t={t} onSelect={selectTask} />

      <PromptDock
        prompt={draft.prompt}
        onChangePrompt={(value) => patchDraft({ prompt: value })}
        metaText={metaText}
        quotaText={quotaText}
        t={t}
        canGenerate={canGenerate}
        busy={busy}
        progressLabel={busy ? (task?.status === 'queued' ? t.queued : t.generating) : null}
        onGenerate={handleGenerate}
        onCancel={cancel}
        onOpenParams={() => setDrawerOpen(true)}
        onAttach={() => {
          patchDraft({ mode: 'keyframe' });
          setDrawerOpen(true);
        }}
      />

      <ParamsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        draft={draft}
        patchDraft={patchDraft}
        t={t}
        videoSeconds={videoSeconds}
        aspectRatios={aspectRatios}
        modelLabel={modelLabel}
        onError={(message) => setToast({ text: message, kind: 'error' })}
      />

      {toast && (
        <div className={`vs-toast${toast.kind === 'info' ? ' is-info' : ''}`} role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
};

export default VideoStudio;
