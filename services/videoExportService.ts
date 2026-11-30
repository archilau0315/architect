/**
 * 画布成片拼接导出
 * 后端 FFmpeg 合并（统一分辨率后 concat），前端只负责请求与保存文件。
 */
import { getApiBase, getSessionToken } from './videoTaskApi.ts';

export interface MergeSequenceOptions {
  urls: string[];
  watermark: boolean;
  signal?: AbortSignal;
}

/** 请求后端拼接，返回 MP4 Blob；失败抛出可读信息 */
export const mergeVideoSequence = async ({ urls, watermark, signal }: MergeSequenceOptions): Promise<Blob> => {
  const token = getSessionToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  // 后端据此校验无水印权限，未登录/无权限会被强制加水印
  if (token) headers['x-session-token'] = token;

  const res = await fetch(`${getApiBase()}/api/video-merge`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ urls, watermark }),
    signal
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      message = data?.error || data?.message || message;
    } catch {
      /* 非 JSON 错误响应 */
    }
    throw new Error(message);
  }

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
