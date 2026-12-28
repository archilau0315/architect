/**
 * 魔法学校全局开关（已于 2026-12-28 彻底下线）
 *
 * 保留本模块只为兼容仍引用它的旧界面代码：开关恒为关闭，
 * 并清掉历史写入的 localStorage 状态，避免老用户仍尝试走已下线的 Agnes 通道。
 */
import { useEffect, useState } from 'react';

const STORAGE_KEY = 'magic-school-enabled';
const CHANGE_EVENT = 'magic-school-channel-change';

export function isMagicSchoolEnabled(): boolean {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* 存储不可用时忽略 */
  }
  return false;
}

export function setMagicSchoolEnabled(_enabled: boolean): void {
  // 通道已下线，任何开启请求都不再生效
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* 存储不可用时忽略 */
  }
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: false }));
}

export function subscribeMagicSchool(listener: (enabled: boolean) => void): () => void {
  const handler = () => listener(false);
  window.addEventListener(CHANGE_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(CHANGE_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

export function useMagicSchoolEnabled(): boolean {
  const [enabled] = useState(false);
  useEffect(() => () => undefined, []);
  return enabled;
}
