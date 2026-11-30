/**
 * 画布成片拼接导出（异步任务）
 * 后端 FFmpeg 后台合并，前端创建任务后轮询进度，完成再下载。
 */
import { getApiBase, getSessionToken } from './videoTaskApi.ts';

export type MergeJobStatus = 'queued' | 'processing' | 'done' | 'failed' | 'cancelled';
export type MergeJobStage =
  | 'queued'
  | 'downloading'
  | 'transcoding'
  | 'merging'
  | 'watermarking'
  | 'done'
  | 'failed'
  | 'cancelled';

export interface MergeJob {
  jobId: string;
  status: MergeJobStatus;
  /** 当前阶段，用于进度条文案 */
  stage?: MergeJobStage;
  progress: number;
  /** 总段数 */
  total: number;
  /** 已完成段数 */
  done: number;
  error?: string | null;
  downloadUrl?: string | null;
}

const SESSION_KEY = 'architect-invite-session';

/** 登录时签发的导出令牌，旧会话没有该字段（会被强制加水印） */
const getExportToken = (): string | null => {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const token = JSON.parse(raw)?.exportToken;
    return typeof token === 'string' && token.includes('.') ? token : null;
  } catch {
    return null;
  }
};

const authHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getSessionToken();
  // 后端据此校验无水印权限与任务归属
  if (token) headers['x-session-token'] = token;
  const exportToken = getExportToken();
  // 签名令牌：无水印权限只认它，防止伪造会员身份
  if (exportToken) headers['x-export-token'] = exportToken;
  return headers;
};

const readError = async (res: Response): Promise<string> => {
  let message = `HTTP ${res.status}`;
  try {
    const data = await res.json();
    message = data?.error || data?.message || message;
  } catch {
    /* 非 JSON 错误响应 */
  }
  return message;
};

/** 创建导出任务，立即返回 jobId */
export const createMergeJob = async ({ urls, watermark }: { urls: string[]; watermark: boolean }): Promise<MergeJob> => {
  const res = await fetch(`${getApiBase()}/api/video-merge/jobs`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ urls, watermark })
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<MergeJob>;
};

/** 查询任务进度 */
export const getMergeJob = async (jobId: string): Promise<MergeJob> => {
  const res = await fetch(`${getApiBase()}/api/video-merge/jobs/${encodeURIComponent(jobId)}`, {
    headers: authHeaders()
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<MergeJob>;
};

/** 取消任务（排队中直接移除，处理中终止转码） */
export const cancelMergeJob = async (jobId: string): Promise<MergeJob> => {
  const res = await fetch(`${getApiBase()}/api/video-merge/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
    headers: authHeaders()
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<MergeJob>;
};

/** 失败/取消后重试 */
export const retryMergeJob = async (jobId: string): Promise<MergeJob> => {
  const res = await fetch(`${getApiBase()}/api/video-merge/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST',
    headers: authHeaders()
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<MergeJob>;
};

/** 下载已完成的成片 */
export const downloadMergeJob = async (jobId: string): Promise<Blob> => {
  const res = await fetch(`${getApiBase()}/api/video-merge/jobs/${encodeURIComponent(jobId)}/download`, {
    headers: authHeaders()
  });
  if (!res.ok) throw new Error(await readError(res));
  const blob = await res.blob();
  if (blob.size === 0) throw new Error('导出文件为空 / Empty export');
  return blob;
};

/** 触发浏览器下载并释放 Blob 地址 */
export const saveVideoBlob = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
};
