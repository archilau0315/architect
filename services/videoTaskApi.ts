/**
 * 视频任务查询 API（P1-A）
 * 只负责请求与类型定义；身份统一走 Session（x-session-token），不接受前端传 userId。
 * 基础地址与 videoRestoreService 保持一致，避免开发/生产路径分裂。
 */

export type VideoTaskStatus =
  | 'submitting'
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | string;

export interface VideoTask {
  taskId: string;
  userId?: string;
  clientRequestId?: string | null;
  upstreamTaskId?: string | null;
  model?: string;
  prompt?: string | null;
  status: VideoTaskStatus;
  progress?: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  retryCount?: number;
  videoRef?: string | null;
  resultUrl?: string | null;
  durationSeconds?: number | null;
  expiresAt?: string | null;
  estimatedCost?: number;
  actualCost?: number;
  chargedCost?: number;
  settlementStatus?: string | null;
  createdAt?: string | number;
  updatedAt?: string | number;
  completedAt?: string | number | null;
}

const SESSION_KEY = 'architect-invite-session';

export const getApiBase = (): string => {
  const isDev = window.location.hostname === 'localhost'
    || window.location.hostname === '127.0.0.1'
    || window.location.port === '3000';
  return isDev ? '/aitools/architect' : window.location.origin;
};

/** Session JSON -> base64 token，与后端 videoTasks 路由的解析方式一致 */
export const getSessionToken = (): string | null => {
  try {
    const session = localStorage.getItem(SESSION_KEY);
    if (!session) return null;
    return btoa(unescape(encodeURIComponent(session)));
  } catch {
    return null;
  }
};

/** 未结束：仍需轮询的状态 */
export const isUnfinishedStatus = (status: VideoTaskStatus): boolean =>
  status === 'submitting' || status === 'queued' || status === 'running'
  || status === 'pending' || status === 'in_progress';

/** 成功终态 */
export const isSucceededStatus = (status: VideoTaskStatus): boolean =>
  status === 'succeeded' || status === 'completed';

export interface ListTasksOptions {
  limit?: number;
  offset?: number;
  status?: string;
  signal?: AbortSignal;
}

/** 拉取当前用户任务列表；未登录或无后端路由时返回空数组且不抛错 */
export const listVideoTasks = async (options: ListTasksOptions = {}): Promise<VideoTask[]> => {
  const token = getSessionToken();
  if (!token) return [];

  const params = new URLSearchParams();
  params.set('limit', String(options.limit ?? 20));
  params.set('offset', String(options.offset ?? 0));
  if (options.status) params.set('status', options.status);

  const res = await fetch(`${getApiBase()}/api/ph8/video-tasks?${params.toString()}`, {
    headers: { 'x-session-token': token },
    signal: options.signal
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json().catch(() => ({}));
  return Array.isArray(data?.tasks) ? data.tasks : [];
};

/** 拉取单个任务详情；失败返回 null */
export const getVideoTask = async (taskId: string, signal?: AbortSignal): Promise<VideoTask | null> => {
  const token = getSessionToken();
  if (!token || !taskId) return null;

  const res = await fetch(`${getApiBase()}/api/ph8/video-tasks/${encodeURIComponent(taskId)}`, {
    headers: { 'x-session-token': token },
    signal
  });
  if (!res.ok) return null;
  const data = await res.json().catch(() => ({}));
  return data?.task || null;
};

export interface UpstreamTaskSnapshot {
  status?: string;
  url?: string;
  progress?: number;
}

/**
 * 探活上游任务（只查询状态，不下载视频）。
 * 后端 GET /videos/:id 会顺带把台账状态刷新，断页恢复依赖这一步让台账继续前进。
 */
export const probeUpstreamTask = async (
  upstreamId: string,
  signal?: AbortSignal
): Promise<UpstreamTaskSnapshot | null> => {
  if (!upstreamId) return null;
  try {
    const res = await fetch(
      `${getApiBase()}/api/ph8/openai/v1/videos/${encodeURIComponent(upstreamId)}`,
      { signal }
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data) return null;
    const rawUrl = data.url || data.video_url || data.content_url
      || data.output?.url || data.data?.url || null;
    const url = typeof rawUrl === 'string'
      && rawUrl.startsWith('http')
      && !rawUrl.includes('your-domain')
      && !rawUrl.includes('example.com')
      ? rawUrl
      : undefined;
    return {
      status: typeof data.status === 'string' ? data.status : undefined,
      url,
      progress: typeof data.progress === 'number' ? data.progress : undefined
    };
  } catch {
    return null;
  }
};
