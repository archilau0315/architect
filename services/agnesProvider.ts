/**
 * Agnes 试用通道 Provider 适配层（P1-2）
 *
 * 目标：把魔法学校所有 Agnes 调用收敛到一处，对 UI 暴露稳定的方法签名。
 * 约束：
 * - 前端不持有任何 Agnes Key，全部经本域后端 /api/agnes/* 代理；
 * - 统一解析后端错误码，UI 只需展示 message；
 * - 能力参数来自后端 /status，前端不自行编造选项。
 */
import { MAGIC_SCHOOL_MODELS } from '../config/models.registry.ts';

const SESSION_KEY = 'architect-invite-session';

export interface AgnesTrialQuota {
  imageUnlimited: boolean;
  imageLimit: number | null;
  imageUsed: number;
  imageRemaining: number | null;
  videoUnlimited: boolean;
  videoLimit: number | null;
  videoUsed: number;
  videoRemaining: number | null;
}

export interface AgnesStatus {
  enabled: boolean;
  channel: string;
  models: string[];
  defaultModel: string;
  videoModels: string[];
  defaultVideoModel: string;
  videoSeconds: number[];
  aspectRatios: string[];
  chatModels?: string[];
  defaultChatModel?: string;
  videoModes?: Array<'text' | 'keyframe'>;
  quota: AgnesTrialQuota;
  queue?: { queued: number; running: number };
  videoQueue?: { queued: number; running: number };
}

export interface AgnesImageResult {
  taskId: string | null;
  model: string;
  images: Array<{ url: string | null; b64_json: string | null }>;
  elapsedMs: number;
  quota: AgnesTrialQuota;
}

export interface AgnesVideoResult {
  videoId: string;
  taskId: string | null;
  status: string;
  progress: number;
  model: string;
  seconds: number;
  size: string;
  aspectRatio: string | null;
  mode?: 'text' | 'keyframe';
  elapsedMs: number;
  quota: AgnesTrialQuota;
}

export interface AgnesVideoStatus {
  videoId: string;
  status: string;
  progress: number;
  url: string | null;
  error: string | null;
  seconds?: number | null;
  size?: string | null;
}

export interface AgnesChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export class AgnesError extends Error {
  status: number;
  code: string;

  constructor(message: string, code = 'AGNES_ERROR', status = 502) {
    super(message);
    this.name = 'AgnesError';
    this.code = code;
    this.status = status;
  }
}

export function getApiBase(): string {
  const isDev =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.port === '3000';
  return isDev ? '/aitools/architect' : 'https://api.kbitai.com.cn';
}

export function getSessionToken(): string {
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return '';
  try {
    return btoa(unescape(encodeURIComponent(raw)));
  } catch {
    return '';
  }
}

function requireToken(): string {
  const token = getSessionToken();
  if (!token) throw new AgnesError('请先登录后再使用学习试用', 'UNAUTHORIZED', 401);
  return token;
}

async function parseJson(response: Response): Promise<any> {
  let data: any = null;
  try {
    data = await response.json();
  } catch {
    /* 上游可能返回空体 */
  }
  if (!response.ok || !data?.success) {
    const message = data?.message || `请求失败（HTTP ${response.status}）`;
    throw new AgnesError(message, data?.error || 'AGNES_ERROR', response.status);
  }
  return data;
}

/** 读取试用状态与模型能力 */
export async function getAgnesStatus(signal?: AbortSignal): Promise<AgnesStatus> {
  const response = await fetch(`${getApiBase()}/api/agnes/status`, {
    headers: { 'X-Session-Token': requireToken() },
    signal
  });
  const data = await parseJson(response);
  return data.data as AgnesStatus;
}

/** 文生图 / 图生图（传 images 走草图参考） */
export async function generateAgnesImage(params: {
  prompt: string;
  model?: string;
  n?: number;
  size?: string;
  images?: string[];
  signal?: AbortSignal;
}): Promise<AgnesImageResult> {
  const response = await fetch(`${getApiBase()}/api/agnes/images/generations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Session-Token': requireToken() },
    body: JSON.stringify({
      prompt: params.prompt,
      model: params.model || MAGIC_SCHOOL_MODELS.image.model,
      n: params.n ?? 1,
      size: params.size,
      images: params.images && params.images.length > 0 ? params.images : undefined
    }),
    signal: params.signal
  });
  const data = await parseJson(response);
  return data.data as AgnesImageResult;
}

/**
 * 创建视频任务。
 * keyframe 模式下上游不接受 aspectRatio，由首尾帧图片决定画幅。
 */
export async function createAgnesVideo(params: {
  prompt: string;
  model?: string;
  mode?: 'text' | 'keyframe';
  seconds?: number;
  aspectRatio?: string;
  firstFrame?: string;
  lastFrame?: string;
  signal?: AbortSignal;
}): Promise<AgnesVideoResult> {
  const mode = params.mode || 'text';
  const response = await fetch(`${getApiBase()}/api/agnes/videos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Session-Token': requireToken() },
    body: JSON.stringify({
      prompt: params.prompt,
      model: params.model || MAGIC_SCHOOL_MODELS.video.model,
      mode,
      seconds: params.seconds ?? 5,
      aspectRatio: mode === 'text' ? params.aspectRatio : undefined,
      firstFrame: params.firstFrame,
      lastFrame: params.lastFrame
    }),
    signal: params.signal
  });
  const data = await parseJson(response);
  return data.data as AgnesVideoResult;
}

/** 轮询视频任务状态 */
export async function getAgnesVideo(
  videoId: string,
  model?: string,
  signal?: AbortSignal
): Promise<AgnesVideoStatus> {
  const query = model ? `?model=${encodeURIComponent(model)}` : '';
  const response = await fetch(
    `${getApiBase()}/api/agnes/videos/${encodeURIComponent(videoId)}${query}`,
    { headers: { 'X-Session-Token': requireToken() }, signal }
  );
  const data = await parseJson(response);
  return data.data as AgnesVideoStatus;
}

/**
 * 流式对话：逐段回调文本，结束时返回完整内容。
 * 后端已做非流式兜底，这里只处理 data/delta/[DONE]。
 */
export async function streamAgnesChat(
  params: {
    messages: AgnesChatMessage[];
    model?: string;
    signal?: AbortSignal;
  },
  onDelta: (delta: string) => void
): Promise<{ text: string; model: string }> {
  const model = params.model || MAGIC_SCHOOL_MODELS.chat.model;
  const response = await fetch(`${getApiBase()}/api/agnes/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'X-Session-Token': requireToken()
    },
    body: JSON.stringify({ model, messages: params.messages, stream: true }),
    signal: params.signal
  });

  if (!response.ok || !response.body) {
    await parseJson(response);
    throw new AgnesError('对话服务不可用，请稍后重试', 'AGNES_CHAT_UNAVAILABLE', response.status || 502);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';

    for (const block of blocks) {
      const line = block.split('\n').find((item) => item.startsWith('data:'));
      if (!line) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      if (payload === '[DONE]') {
        return { text, model };
      }
      try {
        const parsed = JSON.parse(payload);
        if (parsed?.error) {
          throw new AgnesError(parsed.message || '对话中断', parsed.error, 502);
        }
        const delta = typeof parsed?.delta === 'string' ? parsed.delta : '';
        if (delta) {
          text += delta;
          onDelta(delta);
        }
      } catch (error) {
        if (error instanceof AgnesError) throw error;
        /* 忽略无法解析的心跳行 */
      }
    }
  }

  return { text, model };
}
