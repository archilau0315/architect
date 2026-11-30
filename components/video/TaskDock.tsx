import React, { useEffect, useMemo, useState } from 'react';
import { ChevronUp, ChevronDown, Loader2, Play, Link2 } from 'lucide-react';
import { listVideoTasks, isUnfinishedStatus, isSucceededStatus } from '../../services/videoTaskApi.ts';
import type { VideoTask } from '../../services/videoTaskApi.ts';

interface TaskDockProps {
  activeTaskId?: string | null;
  hasSelectedScene: boolean;
  onPlay: (task: VideoTask) => void;
  onLinkToScene: (task: VideoTask) => void;
  className?: string;
}

const statusText = (task: VideoTask) => {
  if (isSucceededStatus(task.status)) return '已完成';
  if (isUnfinishedStatus(task.status)) return '进行中';
  if (task.status === 'failed') return '失败';
  return task.status;
};

const statusClass = (task: VideoTask) => {
  if (isSucceededStatus(task.status)) return 'text-emerald-300/90';
  if (isUnfinishedStatus(task.status)) return 'text-blue-300/90';
  if (task.status === 'failed') return 'text-rose-300/90';
  return 'text-white/40';
};

/** 画布底部任务坞：常驻状态条 + 可展开任务列表，不依赖生成面板 */
export const TaskDock: React.FC<TaskDockProps> = ({
  activeTaskId, hasSelectedScene, onPlay, onLinkToScene, className = ''
}) => {
  const [tasks, setTasks] = useState<VideoTask[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const list = await listVideoTasks({ limit: 20 });
        if (!cancelled) setTasks(list);
      } catch {
        /* 后端未部署时静默降级 */
      } finally {
        if (!cancelled) setLoaded(true);
      }
    };
    void load();
    const timer = window.setInterval(load, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const summary = useMemo(() => {
    const running = tasks.filter((t) => isUnfinishedStatus(t.status)).length;
    const done = tasks.filter((t) => isSucceededStatus(t.status)).length;
    return { total: tasks.length, running, done };
  }, [tasks]);

  return (
    <div className={`vw-panel absolute z-20 rounded-2xl overflow-hidden w-[320px] max-w-[calc(100vw-24px)] ${className}`}>
      {expanded && (
        <div id="video-task-dock-list" className="max-h-[240px] overflow-y-auto custom-scrollbar border-b border-[var(--vw-border)]">
          {tasks.length === 0 && (
            <p className="px-3 py-3 text-[10px] text-white/30 text-center">暂无任务 / No tasks</p>
          )}
          {tasks.map((task) => (
            <div
              key={task.taskId}
              className={`flex items-center gap-2 px-3 py-2 border-b border-white/[0.04] last:border-b-0 ${
                task.taskId === activeTaskId ? 'bg-blue-500/10' : ''
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-[10px] text-white/70">
                  {task.prompt?.slice(0, 40) || `任务 ${task.taskId.slice(0, 8)}…`}
                </p>
                <p className="text-[9px] text-white/25">
                  <span className={statusClass(task)}>{statusText(task)}</span>
                  {isUnfinishedStatus(task.status) && typeof task.progress === 'number' ? ` · ${task.progress}%` : ''}
                </p>
              </div>
              {isSucceededStatus(task.status) && (
                <button
                  type="button"
                  onClick={() => onPlay(task)}
                  className="vw-icon-btn !w-6 !h-6 shrink-0"
                  title="播放 / Play"
                >
                  <Play size={10} />
                </button>
              )}
              {isSucceededStatus(task.status) && hasSelectedScene && (
                <button
                  type="button"
                  onClick={() => onLinkToScene(task)}
                  className="vw-icon-btn !w-6 !h-6 shrink-0"
                  title="关联当前分镜 / Link to scene"
                >
                  <Link2 size={10} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        aria-controls="video-task-dock-list"
        className="w-full flex items-center gap-2 px-3 py-1.5 text-[10px] text-white/60 hover:text-white/85"
      >
        <span className={`w-1.5 h-1.5 rounded-full ${summary.running > 0 ? 'bg-blue-400 animate-pulse' : 'bg-white/25'}`} />
        <span className="font-semibold">任务坞 / Tasks</span>
        <span className="text-white/30">{summary.total}</span>
        {summary.running > 0 && <span className="text-blue-300/90">进行中 {summary.running}</span>}
        {summary.done > 0 && <span className="text-emerald-300/80">完成 {summary.done}</span>}
        {summary.total === 0 && !loaded && <Loader2 size={9} className="animate-spin text-white/20" />}
        <span className="ml-auto text-white/35">{expanded ? <ChevronDown size={12} /> : <ChevronUp size={12} />}</span>
      </button>
    </div>
  );
};

export default TaskDock;
