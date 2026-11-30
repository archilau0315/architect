/**
 * 视频任务状态机（P2）
 * 创建 → 2 秒轮询 → 完成/失败/超时；页面切走不中断，历史落 localStorage。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AgnesError, createAgnesVideo, getAgnesVideo } from '../../services/agnesProvider.ts';

export type StudioTaskStatus =
  | 'idle'
  | 'queued'
  | 'generating'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'quota_exceeded';

export interface StudioTask {
  id: string;
  videoId: string | null;
  prompt: string;
  mode: 'text' | 'keyframe';
  seconds: number;
  aspectRatio: string | null;
  status: StudioTaskStatus;
  progress: number;
  url: string | null;
  error: string | null;
  createdAt: number;
}

export interface GenerateParams {
  prompt: string;
  mode: 'text' | 'keyframe';
  seconds: number;
  aspectRatio?: string;
  firstFrame?: string;
  lastFrame?: string;
  model?: string;
}

const HISTORY_KEY = 'magic-school-studio-history-v1';
const HISTORY_LIMIT = 12;
const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 5 * 60 * 1000;

const OK_STATUS = new Set(['success', 'succeeded', 'completed', 'done']);
const FAIL_STATUS = new Set(['failed', 'error', 'cancelled']);

function loadHistory(): StudioTask[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StudioTask[]).filter((item) => item && item.id) : [];
  } catch {
    return [];
  }
}

function saveHistory(tasks: StudioTask[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(tasks.slice(0, HISTORY_LIMIT)));
  } catch {
    /* 存储不可用时忽略 */
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useVideoTask() {
  const [task, setTask] = useState<StudioTask | null>(null);
  const [history, setHistory] = useState<StudioTask[]>(loadHistory);
  const runIdRef = useRef(0);

  useEffect(() => () => { runIdRef.current += 1; }, []);

  const upsertHistory = useCallback((next: StudioTask) => {
    setHistory((prev) => {
      const rest = prev.filter((item) => item.id !== next.id);
      const merged = [next, ...rest].slice(0, HISTORY_LIMIT);
      saveHistory(merged);
      return merged;
    });
  }, []);

  const cancel = useCallback(() => {
    runIdRef.current += 1;
    setTask((prev) => (prev && prev.status !== 'completed' ? { ...prev, status: 'idle' } : prev));
  }, []);

  const generate = useCallback(async (params: GenerateParams) => {
    runIdRef.current += 1;
    const runId = runIdRef.current;
    const id = `local-${Date.now()}`;

    const initial: StudioTask = {
      id,
      videoId: null,
      prompt: params.prompt,
      mode: params.mode,
      seconds: params.seconds,
      aspectRatio: params.mode === 'text' ? params.aspectRatio || null : null,
      status: 'queued',
      progress: 0,
      url: null,
      error: null,
      createdAt: Date.now(),
    };
    setTask(initial);

    try {
      const created = await createAgnesVideo(params);
      if (runId !== runIdRef.current) return;

      let current: StudioTask = {
        ...initial,
        videoId: created.videoId,
        status: 'generating',
        progress: created.progress || 0,
        aspectRatio: created.aspectRatio ?? initial.aspectRatio,
      };
      setTask(current);
      upsertHistory(current);

      const startedAt = Date.now();
      while (runId === runIdRef.current) {
        if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
          current = { ...current, status: 'timeout', error: 'timeout' };
          setTask(current);
          upsertHistory(current);
          return;
        }

        await wait(POLL_INTERVAL_MS);
        if (runId !== runIdRef.current) return;

        try {
          const remote = await getAgnesVideo(created.videoId, created.model);

          if (OK_STATUS.has(remote.status) && remote.url) {
            current = { ...current, status: 'completed', progress: 100, url: remote.url, error: null };
            setTask(current);
            upsertHistory(current);
            return;
          }

          if (FAIL_STATUS.has(remote.status)) {
            current = { ...current, status: 'failed', error: remote.error || 'failed' };
            setTask(current);
            upsertHistory(current);
            return;
          }

          current = { ...current, status: 'generating', progress: Number(remote.progress || current.progress) };
          setTask(current);
        } catch (pollError) {
          // 单次轮询失败不终止，继续重试直到超时
          if (pollError instanceof AgnesError && pollError.status === 401) {
            current = { ...current, status: 'failed', error: pollError.message };
            setTask(current);
            upsertHistory(current);
            return;
          }
        }
      }
    } catch (error) {
      if (runId !== runIdRef.current) return;
      const quota = error instanceof AgnesError && error.code === 'QUOTA_EXCEEDED';
      const failed: StudioTask = {
        ...initial,
        status: quota ? 'quota_exceeded' : 'failed',
        error: error instanceof Error ? error.message : 'failed',
      };
      setTask(failed);
      upsertHistory(failed);
    }
  }, [upsertHistory]);

  const selectTask = useCallback((next: StudioTask) => setTask(next), []);
  const clearTask = useCallback(() => setTask(null), []);

  return { task, history, generate, cancel, selectTask, clearTask };
}
