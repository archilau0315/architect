import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  listVideoTasks,
  getVideoTask,
  probeUpstreamTask,
  isUnfinishedStatus,
  isSucceededStatus,
  VideoTask
} from '../services/videoTaskApi';

/**
 * 视频任务列表 Hook（P1-A）
 * 首次加载 + 未结束任务静默轮询；任务成功后回调一次，供断页恢复使用。
 */

const POLL_INTERVAL_MS = 8000;
const RECENT_SUCCEEDED_MS = 30 * 60 * 1000;

interface UseVideoTaskListOptions {
  /** 任务进入成功终态时回调（每个任务只触发一次） */
  onTaskSucceeded?: (task: VideoTask) => void;
  /** 首次加载时用于判断当前是否已有视频，避免覆盖用户正在看的画面 */
  getHasVideo?: () => boolean;
  /** 是否正在生成新任务，避免旧任务恢复打断当前生成 */
  isBusy?: () => boolean;
}

const toMs = (value?: string | number | null): number => {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  const normalized = value.includes('T') ? value : value.replace(' ', 'T');
  const ms = new Date(normalized).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

export const useVideoTaskList = (options: UseVideoTaskListOptions = {}) => {
  const [tasks, setTasks] = useState<VideoTask[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const notifiedRef = useRef<Set<string>>(new Set());
  const tasksRef = useRef<VideoTask[]>([]);
  const optionsRef = useRef(options);
  const initialLoadRef = useRef(false);

  useEffect(() => { optionsRef.current = options; });
  useEffect(() => { tasksRef.current = tasks; }, [tasks]);

  const notifySucceeded = useCallback((task: VideoTask) => {
    if (!task?.taskId || notifiedRef.current.has(task.taskId)) return;
    if (!isSucceededStatus(task.status)) return;
    if (optionsRef.current.isBusy?.()) return; // 正在生成新任务时不打断
    notifiedRef.current.add(task.taskId);
    optionsRef.current.onTaskSucceeded?.(task);
  }, []);

  const refresh = useCallback(async (signal?: AbortSignal): Promise<VideoTask[]> => {
    setLoading(true);
    try {
      const list = await listVideoTasks({ limit: 20, signal });
      setTasks(list);
      setError(null);
      return list;
    } catch (e) {
      setError((e as Error)?.message || 'load failed');
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  // 首次加载：拉一次列表；若当前没有视频，恢复最近完成的那个任务
  useEffect(() => {
    if (initialLoadRef.current) return;
    initialLoadRef.current = true;
    const controller = new AbortController();

    refresh(controller.signal).then((list) => {
      if (controller.signal.aborted) return;
      if (optionsRef.current.getHasVideo?.()) return;
      const recent = list
        .filter(t => isSucceededStatus(t.status))
        .filter(t => Date.now() - toMs(t.completedAt || t.updatedAt || t.createdAt) < RECENT_SUCCEEDED_MS);
      if (recent.length > 0) notifySucceeded(recent[0]);
    });

    return () => controller.abort();
  }, [refresh, notifySucceeded]);

  const unfinishedKey = useMemo(
    () => tasks.filter(t => isUnfinishedStatus(t.status)).map(t => t.taskId).join(','),
    [tasks]
  );

  // 静默轮询：先探活上游让后端刷新台账，再读台账最新状态
  useEffect(() => {
    if (!unfinishedKey) return;
    const ids = unfinishedKey.split(',');
    let cancelled = false;

    const tick = async () => {
      for (const id of ids) {
        if (cancelled) return;
        const task = tasksRef.current.find(t => t.taskId === id);
        const upstreamId = task?.upstreamTaskId || task?.videoRef || '';
        if (upstreamId) {
          try { await probeUpstreamTask(String(upstreamId)); } catch { /* 断网静默重试 */ }
        }
        if (cancelled) return;
        try {
          const fresh = await getVideoTask(id);
          if (!fresh || cancelled) continue;
          setTasks(prev => prev.map(t => (t.taskId === fresh.taskId ? fresh : t)));
          if (!isUnfinishedStatus(fresh.status)) notifySucceeded(fresh);
        } catch { /* 断网静默重试 */ }
      }
    };

    const timer = setInterval(tick, POLL_INTERVAL_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [unfinishedKey, notifySucceeded]);

  return { tasks, loading, error, refresh };
};
