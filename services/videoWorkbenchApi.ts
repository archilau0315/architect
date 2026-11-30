/**
 * 工作台前端 API（P1-B）
 * 项目 / 分镜 / 资产；身份统一走 Session（x-session-token）。
 * 未登录或后端未部署时返回空列表 / 抛错，由界面降级提示。
 */

import { getApiBase, getSessionToken } from './videoTaskApi.ts';

export interface VideoProject {
  projectId: number;
  name: string;
  outline: string;
  style: string;
  spec: any;
  status: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface VideoScene {
  sceneId: number;
  projectId: number;
  orderIndex: number;
  title: string;
  shotNote: string;
  prompt: string;
  model: string;
  params: any;
  estimatedCost: number;
  actualCost: number;
  status: string;
  reviewStatus: string;
  version: number;
  taskId: string | null;
  coverUrl: string;
  /** 画布坐标；null 表示按顺序自动排布（P2） */
  canvasX?: number | null;
  canvasY?: number | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface VideoAsset {
  assetId: number;
  projectId: number | null;
  assetType: string;
  name: string;
  storageRef: string;
  mimeType: string;
  sizeBytes: number | null;
  meta: any;
  source: string;
  deletedAt: string | null;
  role?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface RequestOptions {
  method?: string;
  body?: any;
  signal?: AbortSignal;
  query?: Record<string, string | number | undefined | null>;
}

const request = async <T>(path: string, options: RequestOptions = {}): Promise<T> => {
  const token = getSessionToken();
  if (!token) throw new Error('UNAUTHORIZED');

  const params = new URLSearchParams();
  if (options.query) {
    Object.entries(options.query).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
    });
  }
  const query = params.toString();
  const url = `${getApiBase()}${path}${query ? `?${query}` : ''}`;

  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      'x-session-token': token
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data?.error?.message || `HTTP ${res.status}`;
    throw new Error(message);
  }
  return data as T;
};

/* ── 项目 ── */
export const listProjects = async (signal?: AbortSignal): Promise<VideoProject[]> => {
  try {
    const data = await request<{ projects?: VideoProject[] }>('/api/ph8/video-projects', { signal });
    return Array.isArray(data.projects) ? data.projects : [];
  } catch {
    return [];
  }
};

export const createProject = async (payload: { name: string; outline?: string; style?: string; spec?: any }) => {
  const data = await request<{ project: VideoProject }>('/api/ph8/video-projects', { method: 'POST', body: payload });
  return data.project;
};

/* ── 分镜 ── */
export const listScenes = async (projectId: number, signal?: AbortSignal): Promise<VideoScene[]> => {
  try {
    const data = await request<{ scenes?: VideoScene[] }>(
      `/api/ph8/video-projects/${projectId}/scenes`,
      { signal }
    );
    return Array.isArray(data.scenes) ? data.scenes : [];
  } catch {
    return [];
  }
};

export const createScene = async (
  projectId: number,
  payload: { title?: string; prompt?: string; shotNote?: string; model?: string; params?: any; estimatedCost?: number } = {}
) => {
  const data = await request<{ scene: VideoScene }>(
    `/api/ph8/video-projects/${projectId}/scenes`,
    { method: 'POST', body: payload }
  );
  return data.scene;
};

export const updateScene = async (
  projectId: number,
  sceneId: number,
  patch: Partial<VideoScene>
) => {
  const data = await request<{ scene: VideoScene }>(
    `/api/ph8/video-projects/${projectId}/scenes/${sceneId}`,
    { method: 'PATCH', body: patch }
  );
  return data.scene;
};

export const deleteScene = async (projectId: number, sceneId: number) => {
  await request(`/api/ph8/video-projects/${projectId}/scenes/${sceneId}`, { method: 'DELETE' });
};

export const reorderScenes = async (projectId: number, orderedIds: number[]): Promise<VideoScene[]> => {
  const data = await request<{ scenes?: VideoScene[] }>(
    `/api/ph8/video-projects/${projectId}/scenes/reorder`,
    { method: 'POST', body: { orderedIds } }
  );
  return Array.isArray(data.scenes) ? data.scenes : [];
};

/** 批量保存画布坐标（P2）：不递增分镜版本，不触发全量刷新 */
export const updateScenePositions = async (
  projectId: number,
  positions: Array<{ sceneId: number; x: number; y: number }>
): Promise<VideoScene[]> => {
  const data = await request<{ scenes?: VideoScene[] }>(
    `/api/ph8/video-projects/${projectId}/scenes/positions`,
    { method: 'PATCH', body: { positions } }
  );
  return Array.isArray(data.scenes) ? data.scenes : [];
};

/* ── AI 导演（先计划后付费） ── */
export interface PlannedScene {
  orderIndex: number;
  title: string;
  shotNote: string;
  prompt: string;
  model: string;
  params: { engine?: string; ratio?: string; duration?: number; resolution?: string };
  estimatedCost: number;
}

export interface PlanScenesResult {
  scenes: PlannedScene[];
  totalEstimatedCost: number;
  modelUsed: string | null;
  degraded: boolean;
}

export const planScenes = async (
  projectId: number,
  payload: { outline: string; style?: string; sceneCount?: number }
): Promise<PlanScenesResult> => {
  const data = await request<PlanScenesResult>(
    `/api/ph8/video-projects/${projectId}/plan-scenes`,
    { method: 'POST', body: payload }
  );
  return {
    scenes: Array.isArray(data.scenes) ? data.scenes : [],
    totalEstimatedCost: Number(data.totalEstimatedCost) || 0,
    modelUsed: data.modelUsed ?? null,
    degraded: !!data.degraded
  };
};

/* ── 资产 ── */
export const listAssets = async (
  params: { projectId?: number | null; assetType?: string } = {},
  signal?: AbortSignal
): Promise<VideoAsset[]> => {
  try {
    const data = await request<{ assets?: VideoAsset[] }>('/api/ph8/video-assets', {
      signal,
      query: { projectId: params.projectId, assetType: params.assetType }
    });
    return Array.isArray(data.assets) ? data.assets : [];
  } catch {
    return [];
  }
};

export const createAsset = async (payload: {
  name: string;
  storageRef: string;
  projectId?: number | null;
  assetType?: string;
  mimeType?: string;
  sizeBytes?: number;
  source?: string;
}) => {
  const data = await request<{ asset: VideoAsset }>('/api/ph8/video-assets', { method: 'POST', body: payload });
  return data.asset;
};

/** 上传图片到资产库，返回可直接展示的 URL（后端持久目录，不会 1 小时后被清理） */
export const uploadAssetImage = async (file: File): Promise<string> => {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('READ_FAILED'));
    reader.readAsDataURL(file);
  });
  const data = await request<{ url?: string }>('/api/upload/asset', { method: 'POST', body: { data: dataUrl } });
  if (!data?.url) throw new Error('UPLOAD_FAILED');
  return data.url;
};

export const deleteAsset = async (assetId: number) => {
  await request(`/api/ph8/video-assets/${assetId}`, { method: 'DELETE' });
};

export const linkAsset = async (assetId: number, sceneId: number, role = 'reference') => {
  await request(`/api/ph8/video-assets/${assetId}/link`, { method: 'POST', body: { sceneId, role } });
};

export const unlinkAsset = async (assetId: number, sceneId: number, role = 'reference') => {
  await request(`/api/ph8/video-assets/${assetId}/link/${sceneId}`, {
    method: 'DELETE',
    query: { role }
  });
};

export const listSceneAssets = async (sceneId: number, signal?: AbortSignal): Promise<VideoAsset[]> => {
  try {
    const data = await request<{ assets?: VideoAsset[] }>(
      `/api/ph8/video-assets/scene/${sceneId}`,
      { signal }
    );
    return Array.isArray(data.assets) ? data.assets : [];
  } catch {
    return [];
  }
};
