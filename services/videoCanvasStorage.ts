/**
 * 分镜画布视图偏好（P2）
 * 仅保存缩放与平移，按项目隔离；写入失败不影响功能。
 */

export interface CanvasView {
  scale: number;
  offsetX: number;
  offsetY: number;
}

const STORAGE_KEY = 'kbit-video-canvas-view-v1';

type ViewMap = Record<string, CanvasView>;

const readAll = (): ViewMap => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const loadCanvasView = (projectId: number): CanvasView | null => {
  const view = readAll()[String(projectId)];
  if (!view) return null;
  const scale = Number(view.scale);
  const offsetX = Number(view.offsetX);
  const offsetY = Number(view.offsetY);
  if (!Number.isFinite(scale) || !Number.isFinite(offsetX) || !Number.isFinite(offsetY)) return null;
  return { scale, offsetX, offsetY };
};

export const saveCanvasView = (projectId: number, view: CanvasView): void => {
  try {
    const all = readAll();
    all[String(projectId)] = view;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* 本地存储不可用时静默忽略 */
  }
};
