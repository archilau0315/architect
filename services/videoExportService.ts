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
  | 'mixing'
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
  /** 失败类型：source 源文件失效 / system 系统故障 */
  errorType?: 'source' | 'system' | null;
  downloadUrl?: string | null;
  /** 导出规格（P1） */
  watermark?: boolean;
  resolution?: ExportResolution;
  aspect?: ExportAspect;
  bitrate?: number;
  fps?: number;
  /** 转场：none / fade / dissolve（P1-2） */
  transition?: ExportTransition;
  fileSize?: number;
  createdAt?: string | null;
  /** 是否含背景音乐（P1-2） */
  bgm?: boolean;
  bgmName?: string | null;
  bgmVolume?: number | null;
  /** 是否含烧录字幕（P1-2） */
  subtitle?: boolean;
  subtitleName?: string | null;
  /** 封面来源（P1-2）：auto 自动首帧 / upload 用户上传 */
  coverSource?: 'auto' | 'upload' | null;
  /** 封面下载地址（仅已完成任务） */
  coverUrl?: string | null;
  /** 片头片尾（P1-2） */
  intro?: boolean;
  introName?: string | null;
  outro?: boolean;
  outroName?: string | null;
}

/** 已上传的背景音乐（仅本人可用，24 小时有效） */
export interface ExportBgm {
  id: string;
  name: string;
  size?: number;
}

/** 创建任务时引用的背景音乐与音量（0-100，默认 30） */
export interface ExportBgmRequest {
  id: string;
  volume: number;
}

/** 已上传的字幕（仅本人可用，24 小时有效） */
export interface ExportSubtitle {
  id: string;
  name: string;
}

/** 创建任务时引用的字幕 */
export interface ExportSubtitleRequest {
  id: string;
}

/** 已上传的封面图片（仅本人可用，24 小时有效） */
export interface ExportCover {
  id: string;
  name: string;
  size?: number;
}

/** 创建任务时引用的封面；不传则自动截取成片首帧 */
export interface ExportCoverRequest {
  id: string;
}

/** 已上传的片头/片尾视频（仅本人可用，24 小时有效） */
export interface ExportEdge {
  id: string;
  name: string;
  size?: number;
}

/** 创建任务时引用的片头或片尾 */
export interface ExportEdgeRequest {
  id: string;
}

/** 导出规格：分辨率 × 画面比例 × 码率，帧率固定 30 */
export type ExportResolution = '720p' | '1080p';
export type ExportAspect = '16:9' | '9:16' | '1:1';
/** 段间转场：none 直接拼接 / fade 淡入淡出 / dissolve 叠化 */
export type ExportTransition = 'none' | 'fade' | 'dissolve';
export interface ExportSpec {
  resolution: ExportResolution;
  aspect: ExportAspect;
  /** 视频码率 kbps */
  bitrate: number;
  /** 转场类型，默认 none */
  transition: ExportTransition;
}

/** 当日导出配额 */
export interface ExportUsage {
  tier: string;
  limit: number;
  used: number;
  remaining: number;
  /** 次日零点重置时间（ISO） */
  resetAt: string;
}

/** 近 N 天导出指标 */
export interface ExportStats {
  windowDays: number;
  total: number;
  done: number;
  failed: number;
  cancelled: number;
  /** 成功率（百分比，暂无样本时 null） */
  successRate: number | null;
  /** 排除源文件失效后的成功率（目标口径） */
  successRateExcludingSource: number | null;
  sourceFailed: number;
  systemFailed: number;
  avgDurationMs: number;
  p95DurationMs: number;
  avgFileSize: number;
  topErrors: { reason: string; count: number }[];
  queueLength: number;
  activeCount: number;
  disk: { status: string; freeBytes: number | null; totalBytes: number | null };
}

export const DEFAULT_EXPORT_SPEC: ExportSpec = { resolution: '720p', aspect: '16:9', bitrate: 2500, transition: 'none' };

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

const authHeaders = (json = true): Record<string, string> => {
  const headers: Record<string, string> = {};
  if (json) headers['Content-Type'] = 'application/json';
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

/** 上传背景音乐（mp3/m4a/wav，≤20MB），返回可在创建任务时引用的 id */
export const uploadBgm = async (file: File): Promise<ExportBgm> => {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${getApiBase()}/api/video-merge/bgm`, {
    method: 'POST',
    headers: authHeaders(false),
    body: form
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<ExportBgm>;
};

/** 上传字幕（SRT 文本，≤512KB），返回可在创建任务时引用的 id */
export const uploadSubtitle = async (name: string, content: string): Promise<ExportSubtitle> => {
  // SRT 中的 "-->" 会被后端 SQL 注入中间件误判，这里统一转 base64
  const bytes = new TextEncoder().encode(content);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  const res = await fetch(`${getApiBase()}/api/video-merge/subtitle`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ name, contentBase64: btoa(binary) })
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<ExportSubtitle>;
};

/** 上传封面图片（jpg/png/webp，≤5MB），返回可在创建任务时引用的 id */
export const uploadCover = async (file: File): Promise<ExportCover> => {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${getApiBase()}/api/video-merge/cover`, {
    method: 'POST',
    headers: authHeaders(false),
    body: form
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<ExportCover>;
};

/** 上传片头/片尾视频（mp4/mov/m4v/webm，≤30MB），返回可在创建任务时引用的 id */
export const uploadEdge = async (file: File): Promise<ExportEdge> => {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${getApiBase()}/api/video-merge/edge`, {
    method: 'POST',
    headers: authHeaders(false),
    body: form
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<ExportEdge>;
};

/** 内置片头/片尾模板：由服务端生成 3 秒标题卡，返回与上传一致的 edge id */
export type EdgeTemplateId = 'gold' | 'blue' | 'paper';

export const createEdgeTemplate = async ({ template, title, subtitle }: {
  template: EdgeTemplateId;
  title: string;
  subtitle?: string;
}): Promise<ExportEdge> => {
  const res = await fetch(`${getApiBase()}/api/video-merge/edge-template`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ template, title, subtitle })
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<ExportEdge>;
};

/** 创建导出任务，立即返回 jobId */
export const createMergeJob = async ({ urls, watermark, spec, bgm, subtitle, cover, intro, outro }: {
  urls: string[];
  watermark: boolean;
  spec?: ExportSpec;
  bgm?: ExportBgmRequest | null;
  subtitle?: ExportSubtitleRequest | null;
  cover?: ExportCoverRequest | null;
  intro?: ExportEdgeRequest | null;
  outro?: ExportEdgeRequest | null;
}): Promise<MergeJob> => {
  const res = await fetch(`${getApiBase()}/api/video-merge/jobs`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      urls,
      watermark,
      spec,
      bgm: bgm || null,
      subtitle: subtitle || null,
      cover: cover || null,
      intro: intro || null,
      outro: outro || null
    })
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<MergeJob>;
};

/** 查询当日导出配额与剩余次数 */
export const getExportUsage = async (): Promise<ExportUsage> => {
  const res = await fetch(`${getApiBase()}/api/video-merge/usage`, { headers: authHeaders() });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<ExportUsage>;
};

/** 查询近 N 天导出指标（成功率/耗时/失败原因） */
export const getExportStats = async (days = 7): Promise<ExportStats> => {
  const res = await fetch(`${getApiBase()}/api/video-merge/stats?days=${days}`, { headers: authHeaders() });
  if (!res.ok) throw new Error(await readError(res));
  return res.json() as Promise<ExportStats>;
};

/** 查询导出历史（最近的任务列表） */
export const listExportJobs = async (limit = 20): Promise<MergeJob[]> => {
  const res = await fetch(`${getApiBase()}/api/video-merge/jobs?limit=${limit}`, { headers: authHeaders() });
  if (!res.ok) throw new Error(await readError(res));
  const data = await res.json();
  return Array.isArray(data?.jobs) ? data.jobs as MergeJob[] : [];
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

/** 下载已完成任务的封面图片 */
export const downloadMergeCover = async (jobId: string): Promise<Blob> => {
  const res = await fetch(`${getApiBase()}/api/video-merge/jobs/${encodeURIComponent(jobId)}/cover`, {
    headers: authHeaders()
  });
  if (!res.ok) throw new Error(await readError(res));
  const blob = await res.blob();
  if (blob.size === 0) throw new Error('封面文件为空 / Empty cover');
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
