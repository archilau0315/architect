/**
 * 视频任务状态机（P2/P3）
 * 创建 → 2 秒轮询 → 完成/失败/超时；刷新或切页后自动续跑，历史落 localStorage。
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
  errorCode: string | null;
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
const RUNNING_STATUS = new Set(['queued', 'generating']);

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

  const pollTask = useCallback(async (base: StudioTask, runId: number) => {
    if (!base.videoId) return;
    let current = base;
    const deadline = base.createdAt + POLL_TIMEOUT_MS;

    while (runId === runIdRef.current) {
      if (Date.now() > deadline) {
        current = { ...current, status: 'timeout', error: 'timeout', errorCode: 'AGNES_TIMEOUT' };
        setTask(current);
        upsertHistory(current);
        return;
      }

      await wait(POLL_INTERVAL_MS);
      if (runId !== runIdRef.current) return;

      try {
        const remote = await getAgnesVideo(base.videoId, undefined);

        if (OK_STATUS.has(remote.status) && remote.url) {
          current = { ...current, status: 'completed', progress: 100, url: remote.url, error: null, errorCode: null };
          setTask(current);
          upsertHistory(current);
          return;
        }

        if (FAIL_STATUS.has(remote.status)) {
          current = { ...current, status: 'failed', error: remote.error || 'failed', errorCode: 'GENERATION_FAILED' };
          setTask(current);
          upsertHistory(current);
          return;
        }

        current = { ...current, status: 'generating', progress: Number(remote.progress || current.progress) };
        setTask(current);
      } catch (pollError) {
        // 401 直接终止；其余单次失败继续重试直到超时
        if (pollError instanceof AgnesError && pollError.status === 401) {
          current = { ...current, status: 'failed', error: pollError.message, errorCode: pollError.code };
          setTask(current);
          upsertHistory(current);
          return;
        }
      }
    }
  }, [upsertHistory]);

  // 刷新或切回视频页：恢复上次结果；未完成的任务自动续跑
  useEffect(() => {
    const latest = loadHistory()[0];
    if (!latest) return;

    setTask(latest);
    if (latest.videoId && RUNNING_STATUS.has(latest.status)) {
      runIdRef.current += 1;
      const runId = runIdRef.current;
      pollTask(latest, runId);
    }
    // 仅在挂载时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancel = useCallback(() => {
    runIdRef.current += 1;
    setTask((prev) => {
      if (!prev || !RUNNING_STATUS.has(prev.status)) return prev;
      const stopped: StudioTask = { ...prev, status: 'idle' };
      upsertHistory(stopped);
      return stopped;
    });
  }, [upsertHistory]);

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
      errorCode: null,
      createdAt: Date.now(),
    };
    setTask(initial);

    try {
      const created = await createAgnesVideo(params);
      if (runId !== runIdRef.current) return;

      const started: StudioTask = {
        ...initial,
        videoId: created.videoId,
        status: 'generating',
        progress: created.progress || 0,
        aspectRatio: created.aspectRatio ?? initial.aspectRatio,
        createdAt: Date.now(),
      };
      setTask(started);
      upsertHistory(started);
      await pollTask(started, runId);
    } catch (error) {
      if (runId !== runIdRef.current) return;
      const quota = error instanceof AgnesError && error.code === 'QUOTA_EXCEEDED';
      const failed: StudioTask = {
        ...initial,
        status: quota ? 'quota_exceeded' : 'failed',
        error: error instanceof Error ? error.message : 'failed',
        errorCode: error instanceof AgnesError ? error.code : null,
      };
      setTask(failed);
      upsertHistory(failed);
    }
  }, [pollTask, upsertHistory]);

  const selectTask = useCallback((next: StudioTask) => setTask(next), []);
  const clearTask = useCallback(() => setTask(null), []);

  return { task, history, generate, cancel, selectTask, clearTask };
}
