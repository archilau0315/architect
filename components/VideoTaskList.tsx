import React, { useState } from 'react';
import { ChevronDown, RefreshCw, RotateCcw, Loader2, Link2 } from 'lucide-react';
import { useVideoTaskList } from '../hooks/useVideoTaskList';
import { VideoTask, isUnfinishedStatus, isSucceededStatus } from '../services/videoTaskApi';

/**
 * 视频任务列表（P1-A）
 * 底部可折叠区块，展示最近任务并支持断页恢复；不侵入现有生成面板布局。
 */

interface VideoTaskListProps {
  /** 点击恢复 / 自动恢复时回调，由父组件负责把视频放进播放器 */
  onRestore: (task: VideoTask) => void | Promise<void>;
  /** 当前是否已有视频，用于首次加载时避免覆盖 */
  getHasVideo?: () => boolean;
  /** 是否正在生成新任务 */
  isBusy?: () => boolean;
  /** 当前选中分镜已绑定的任务 ID，用于高亮 */
  activeTaskId?: string | null;
  /** 把任务关联到当前选中分镜；未选中分镜时不传 */
  onLinkToScene?: (task: VideoTask) => void | Promise<void>;
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  submitting: { label: '提交中 / Submitting', cls: 'bg-amber-500/12 text-amber-400/90 border-amber-500/25' },
  queued: { label: '排队中 / Queued', cls: 'bg-amber-500/12 text-amber-400/90 border-amber-500/25' },
  running: { label: '生成中 / Running', cls: 'bg-blue-500/12 text-blue-400/90 border-blue-500/25' },
  succeeded: { label: '已完成 / Done', cls: 'bg-emerald-500/12 text-emerald-400/90 border-emerald-500/25' },
  failed: { label: '失败 / Failed', cls: 'bg-red-500/12 text-red-400/90 border-red-500/25' },
  cancelled: { label: '已取消 / Cancelled', cls: 'bg-white/8 text-white/40 border-white/15' }
};

const statusMeta = (status: string) =>
  STATUS_META[status] || STATUS_META[status === 'pending' ? 'queued' : 'running'];

const formatTime = (value?: string | number | null): string => {
  if (!value) return '';
  const ms = typeof value === 'number'
    ? value
    : new Date(value.includes('T') ? value : value.replace(' ', 'T')).getTime();
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const canRestore = (task: VideoTask): boolean =>
  isSucceededStatus(task.status) && Boolean(task.videoRef || task.upstreamTaskId || task.resultUrl);

export const VideoTaskList: React.FC<VideoTaskListProps> = ({
  onRestore, getHasVideo, isBusy, activeTaskId = null, onLinkToScene
}) => {
  const [expanded, setExpanded] = useState(false);
  const { tasks, loading, error, refresh } = useVideoTaskList({
    onTaskSucceeded: onRestore,
    getHasVideo,
    isBusy
  });

  const unfinishedCount = tasks.filter(t => isUnfinishedStatus(t.status)).length;

  const handleRefresh = (e: React.MouseEvent) => {
    e.stopPropagation();
    refresh();
  };

  const handleRestore = (e: React.MouseEvent, task: VideoTask) => {
    e.stopPropagation();
    onRestore(task);
  };

  return (
    <div className="bg-white/[0.03] rounded-2xl border border-white/[0.06] overflow-hidden">
      <div className="flex items-center justify-between px-5 py-3">
        <button
          type="button"
          onClick={() => setExpanded(v => !v)}
          className="flex items-center gap-2.5 text-left group"
        >
          <span className="text-[11px] font-semibold text-white/60 tracking-wide group-hover:text-white/80 transition-colors">
            生成任务 / Tasks
          </span>
          {unfinishedCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-mono bg-blue-500/20 text-blue-300 border border-blue-500/30">
              {unfinishedCount}
            </span>
          )}
          <ChevronDown
            size={14}
            className={`text-white/30 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
          />
        </button>
        <button
          type="button"
          onClick={handleRefresh}
          className="w-7 h-7 flex items-center justify-center rounded-lg text-white/30 hover:text-blue-400 hover:bg-blue-500/10 transition-all active:scale-95"
          title="刷新任务 / Refresh"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {expanded && (
        <div className="border-t border-white/[0.06] p-3 space-y-2 max-h-[320px] overflow-y-auto">
          {tasks.length === 0 ? (
            <div className="py-6 text-center text-[11px] text-white/25">
              {loading ? '正在加载任务... / Loading...' : '暂无任务 / No tasks yet'}
            </div>
          ) : (
            tasks.map((task) => {
              const meta = statusMeta(task.status);
              const running = isUnfinishedStatus(task.status);
              const progress = Math.max(0, Math.min(100, task.progress ?? 0));
              const linked = Boolean(activeTaskId && task.taskId === activeTaskId);
              return (
                <div
                  key={task.taskId}
                  className={`flex items-start gap-3 px-3 py-2.5 rounded-xl border ${
                    linked
                      ? 'bg-blue-500/8 border-blue-500/30'
                      : 'bg-white/[0.02] border-white/[0.05]'
                  }`}
                >
                  <span className={`shrink-0 mt-0.5 px-2 py-0.5 rounded-md text-[9px] font-medium border ${meta.cls}`}>
                    {meta.label}
                  </span>
                  {linked && (
                    <span className="shrink-0 mt-0.5 px-2 py-0.5 rounded-md text-[9px] font-medium border bg-blue-500/12 text-blue-300 border-blue-500/30">
                      当前分镜 / This scene
                    </span>
                  )}
                  <div className="flex-1 min-w-0 space-y-1">
                    <p className="text-[12px] text-white/70 truncate" title={task.prompt || ''}>
                      {task.prompt || '未填写提示词 / No prompt'}
                    </p>
                    <p className="text-[10px] text-white/30 truncate">
                      {task.model || 'unknown'}
                      {formatTime(task.createdAt) ? ` · ${formatTime(task.createdAt)}` : ''}
                      {task.chargedCost && task.chargedCost > 0 ? ` · ${task.chargedCost} 积分` : ''}
                    </p>
                    {running && (
                      <div className="w-full h-1 bg-white/10 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 rounded-full transition-all duration-300"
                          style={{ width: `${progress || 8}%` }}
                        />
                      </div>
                    )}
                    {task.status === 'failed' && task.errorMessage && (
                      <p className="text-[10px] text-red-400/70 truncate" title={task.errorMessage}>
                        {task.errorMessage}
                      </p>
                    )}
                  </div>
                  {canRestore(task) && (
                    <button
                      type="button"
                      onClick={(e) => handleRestore(e, task)}
                      className="shrink-0 mt-0.5 flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold text-emerald-400 border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 transition-all active:scale-95"
                    >
                      <RotateCcw size={11} />
                      恢复 / Restore
                    </button>
                  )}
                  {onLinkToScene && !linked && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); onLinkToScene(task); }}
                      className="shrink-0 mt-0.5 w-7 h-7 flex items-center justify-center rounded-lg text-white/35 border border-white/10 bg-white/[0.03] hover:text-blue-400 hover:border-blue-500/30 transition-all active:scale-95"
                      title="关联到当前分镜 / Link to selected scene"
                    >
                      <Link2 size={12} />
                    </button>
                  )}
                  {running && <Loader2 size={13} className="shrink-0 mt-1 text-blue-400/70 animate-spin" />}
                </div>
              );
            })
          )}
          {error && (
            <p className="pt-1 text-center text-[10px] text-amber-400/60">
              任务列表暂不可用（{error}）/ Tasks unavailable
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default VideoTaskList;
