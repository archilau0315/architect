/**
 * 本地素材库索引：只记目录与文件清单，不保存文件本体。
 * 主进程另外存一份根目录白名单用于安全校验，两边在添加时同时写。
 */
import { LocalFile } from './bridge';

export type LocalLibrary = {
  root: string;
  name: string;
  fileCount: number;
  imageCount: number;
  truncated: boolean;
  updatedAt: number;
  files: LocalFile[];
};

const KEY = 'kbit-local-sources-v1';
const MAX_CACHE_FILES = 400;

export function loadLibraries(): LocalLibrary[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveLibrary(lib: LocalLibrary): LocalLibrary[] {
  const others = loadLibraries().filter((item) => item.root !== lib.root);
  const next = [lib, ...others];
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function removeLibrary(root: string): LocalLibrary[] {
  const next = loadLibraries().filter((item) => item.root !== root);
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function buildLibrary(root: string, files: LocalFile[], truncated: boolean): LocalLibrary {
  const images = files.filter((f) => f.isImage);
  const name = root.split(/[\\/]/).filter(Boolean).pop() || root;
  return {
    root,
    name,
    fileCount: files.length,
    imageCount: images.length,
    truncated,
    updatedAt: Date.now(),
    files: images.slice(0, MAX_CACHE_FILES)
  };
}
