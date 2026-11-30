import { UserTier } from '../types.ts';

/**
 * 视频下载策略（P0 4.5 / 4.6）
 * 纯逻辑与后端权限请求集中在这里，组件只负责界面反馈。
 */

const VIDEO_DOWNLOAD_KEY = 'ARCHITECT_VIDEO_DOWNLOAD_COUNT';

export const getDownloadLimits = (tier: UserTier | 'dev'): { daily: number; label: string } => {
  switch (tier) {
    case 'pro': return { daily: 5, label: '5段/天' };
    case 'plus': return { daily: Infinity, label: '无限' };
    case 'dev': return { daily: Infinity, label: '无限' };
    default: return { daily: 0, label: '无权限' };
  }
};

export const getTodayDownloadCount = (): number => {
  try {
    const saved = localStorage.getItem(VIDEO_DOWNLOAD_KEY);
    if (!saved) return 0;
    const data = JSON.parse(saved);
    const today = new Date().toISOString().split('T')[0];
    return data.date === today ? (data.count || 0) : 0;
  } catch {
    return 0;
  }
};

export const incrementDownloadCount = (): number => {
  const today = new Date().toISOString().split('T')[0];
  const newCount = getTodayDownloadCount() + 1;
  localStorage.setItem(VIDEO_DOWNLOAD_KEY, JSON.stringify({ date: today, count: newCount }));
  return newCount;
};

export interface ProDownloadPermission {
  allowed: boolean;
  message?: string;
  requestId?: string;
}

const encodeSession = (value: string): string => {
  try { return btoa(unescape(encodeURIComponent(value))); } catch { return ''; }
};

/**
 * 无水印下载授权：身份只由服务端 Session 解析，失败不降级放行。
 */
export const requestProDownloadPermission = async (): Promise<ProDownloadPermission> => {
  let session: string | null = null;
  try { session = localStorage.getItem('architect-invite-session'); } catch { session = null; }
  if (!session) return { allowed: false, message: '请先登录后再下载无水印原片' };

  const apiBase = window.location.hostname === 'localhost'
    || window.location.hostname === '127.0.0.1'
    || window.location.port === '3000'
    ? '/aitools/architect'
    : 'https://api.kbitai.com.cn';

  const sessionToken = encodeSession(session);
  const res = await fetch(`${apiBase}/api/usage/video-download/check`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Session-Token': sessionToken
    },
    body: JSON.stringify({ type: 'pro', sessionToken })
  });
  const data = await res.json().catch(() => ({}));

  if (!res.ok || !data?.allowed) {
    return { allowed: false, message: data?.message || '权限不足，请升级套餐' };
  }
  return { allowed: true, requestId: data.requestId };
};
