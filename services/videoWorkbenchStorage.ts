import { videoBlobService } from './videoBlobService.ts';

export const STORAGE_KEY = 'ARCHITECT_VIDEO_WORKBENCH_V2';
const RELOAD_REF_KEY = 'RELOAD_VIDEO_REF';

export interface WorkbenchSnapshot {
  prompt: string;
  assets: string[];
  originalAssets: string[];
  lockedAssets: boolean[];
  aspectRatio: string;
  selectedEngine?: string;
  videoResolution?: '720p' | '1080p';
  videoDuration?: number;
  cameraFixed?: boolean;
  videoSeed?: number | null;
  videoUrl: string | null;
  watermarkedVideoUrl: string | null;
  lastVideoRef: any;
}

export interface WorkbenchRestoreResult {
  snapshot: WorkbenchSnapshot | null;
  pendingReloadRef: string | null;
}

/**
 * 读取并修复工作台快照（P0 4.6 纯逻辑抽离）
 * 组件只负责把返回值写进 state，不再关心 blob 失效与清理细节。
 */
export const loadWorkbenchState = (): WorkbenchRestoreResult => {
  const saved = localStorage.getItem(STORAGE_KEY);
  let snapshot: WorkbenchSnapshot | null = null;

  if (saved) {
    try {
      const data = JSON.parse(saved);
      let videoUrl: string | null = data.videoUrl || null;
      let watermarkedVideoUrl: string | null = data.watermarkedVideoUrl || null;

      if (videoUrl && videoUrl.startsWith('blob:')) {
        if (videoBlobService.ensureValid(videoUrl) !== null) {
          videoUrl = data.videoUrl;
        } else {
          console.warn('[VideoGenerator] Blob URL 已失效，尝试使用 videoRef 重新获取');
          videoUrl = null;
          const newData = { ...data };
          delete newData.videoUrl;
          if (data.lastVideoRef) {
            sessionStorage.setItem(RELOAD_REF_KEY, data.lastVideoRef);
          } else {
            console.warn('[VideoGenerator] Blob URL 已失效且无 videoRef，无法恢复');
            delete newData.lastVideoRef;
          }
          localStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
        }
      }

      if (watermarkedVideoUrl && watermarkedVideoUrl.startsWith('blob:')) {
        watermarkedVideoUrl = videoBlobService.ensureValid(watermarkedVideoUrl) !== null
          ? data.watermarkedVideoUrl
          : null;
      }

      snapshot = {
        prompt: data.prompt || '',
        assets: data.assets || [],
        originalAssets: data.originalAssets || data.assets || [],
        lockedAssets: data.lockedAssets || (data.assets || []).map(() => true),
        aspectRatio: data.aspectRatio || '16:9',
        selectedEngine: data.selectedEngine,
        videoResolution: data.videoResolution,
        videoDuration: typeof data.videoDuration === 'number' ? data.videoDuration : undefined,
        cameraFixed: typeof data.cameraFixed === 'boolean' ? data.cameraFixed : undefined,
        videoSeed: data.videoSeed,
        videoUrl,
        watermarkedVideoUrl,
        lastVideoRef: data.lastVideoRef ?? null
      };
    } catch (e) {
      console.error('Restore workbench failed', e);
      snapshot = null;
    }
  }

  const reloadRef = sessionStorage.getItem(RELOAD_REF_KEY);
  const pendingReloadRef = reloadRef && !(snapshot?.videoUrl) ? reloadRef : null;

  return { snapshot, pendingReloadRef };
};

/** 清除待恢复标记（成功或失败都应清理，避免死循环） */
export const clearPendingReloadRef = (): void => {
  sessionStorage.removeItem(RELOAD_REF_KEY);
};

/**
 * 300ms 防抖写入快照（P0 4.6 纯逻辑抽离）
 * 返回清理函数，React 在依赖变化或卸载时自动取消上一次写入。
 */
export const saveWorkbenchStateSoon = (build: () => Record<string, unknown>): (() => void) => {
  const timer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(build()));
    } catch {
      console.warn('LocalStorage Quota Exceeded. State maintained in RAM only.');
    }
  }, 300);
  return () => clearTimeout(timer);
};
