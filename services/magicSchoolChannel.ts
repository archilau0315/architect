/**
 * 魔法学校全局开关（P3）
 * 开关打开后，对话 / 生图 / 视频三条链路在下一次请求时静默改走 Agnes；
 * 界面组件不重挂载、不感知切换。状态存 localStorage，跨标签页同步。
 */
import { useEffect, useState } from 'react';

const STORAGE_KEY = 'magic-school-enabled';
const CHANGE_EVENT = 'magic-school-channel-change';

export function isMagicSchoolEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setMagicSchoolEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    /* 存储不可用时仅本次会话生效 */
  }
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: enabled }));
}

export function subscribeMagicSchool(listener: (enabled: boolean) => void): () => void {
  const handler = () => listener(isMagicSchoolEnabled());
  window.addEventListener(CHANGE_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(CHANGE_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

export function useMagicSchoolEnabled(): boolean {
  const [enabled, setEnabled] = useState(isMagicSchoolEnabled);
  useEffect(() => subscribeMagicSchool(setEnabled), []);
  return enabled;
}
