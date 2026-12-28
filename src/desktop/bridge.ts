/**
 * 桌面能力封装。网页环境下全部降级为空，调用方只需判断 isDesktop()。
 */
export type LocalFile = {
  path: string;
  name: string;
  ext: string;
  size: number;
  mtime: number;
  isImage: boolean;
};

type UpdateInfo = {
  hasUpdate: boolean;
  current: string;
  latest: string;
  notes?: string;
  downloadUrl?: string;
  error?: string;
};

type DesktopBridge = {
  isDesktop: true;
  pickDirectory(): Promise<string | null>;
  scanDirectory(root: string, max?: number): Promise<{ files: LocalFile[]; truncated: boolean }>;
  readFile(path: string): Promise<Uint8Array>;
  reveal(path: string): Promise<void>;
  listRoots(): Promise<string[]>;
  forgetRoot(root: string): Promise<boolean>;
  checkUpdate(): Promise<UpdateInfo>;
  openExternal(url: string): Promise<void>;
};

declare global {
  interface Window {
    kbitDesktop?: DesktopBridge;
    __KBIT_API_BASE__?: string;
  }
}

export const desktop = (): DesktopBridge | null =>
  (typeof window !== 'undefined' && window.kbitDesktop) || null;

export const isDesktop = (): boolean => desktop() !== null;

/** 把本地文件读成 File，供现有上传接口直接使用 */
export async function readAsFile(file: LocalFile): Promise<File> {
  const api = desktop();
  if (!api) throw new Error('仅在桌面客户端可用');
  const bytes = await api.readFile(file.path);
  const type = file.ext === '.png' ? 'image/png'
    : file.ext === '.webp' ? 'image/webp'
      : file.ext === '.gif' ? 'image/gif'
        : 'image/jpeg';
  return new File([bytes], file.name, { type });
}

/** 本地图片预览地址（走主进程注册的 kbit-file 协议，不暴露任意路径） */
export const previewUrl = (filePath: string): string =>
  `kbit-file://local/${encodeURIComponent(filePath)}`;
