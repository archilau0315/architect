/**
 * Studio 主题与语言上下文（v3 · 深色专业工具风）
 *
 * 主题：light / dark / system（默认 dark），语言：zh / en，均持久化在 localStorage。
 * 视觉：颜色、阴影、圆角全部由 ui/tokens.css 的语义变量提供；
 *       Palette 只返回语义类名，组件不再写死色值或渐变。
 */
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Lang, translate } from './i18n';
import './tokens.css';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface Palette {
  app: string;
  surface: string;
  container: string;
  containerHigh: string;
  outline: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  primary: string;
  primaryButton: string;
  gradientText: string;
  tonal: string;
  pill: string;
  pillActive: string;
  card: string;
  cardBorder: string;
  cardShadow: string;
  headerBorder: string;
  accent: string;
  danger: string;
  shadow: string;
  input: string;
  hover: string;
  composerFocus: string;
}

/** 语义类名 → ui/tokens.css；亮暗由 .studio-root[data-theme] 切换 */
const palette: Palette = {
  app: 's-app',
  surface: 's-surface',
  container: 's-container',
  containerHigh: 's-container-high',
  outline: 's-line',
  text: 's-text',
  textSecondary: 's-text-2',
  textTertiary: 's-text-3',
  primary: 's-accent-text',
  primaryButton: 's-primary',
  gradientText: 's-text',
  tonal: 's-tonal',
  pill: 's-pill',
  pillActive: 's-pill-active',
  card: 's-card',
  cardBorder: 's-card-line',
  cardShadow: 's-card-shadow',
  headerBorder: 's-line',
  accent: 's-accent',
  danger: 's-danger',
  shadow: 's-e2',
  input: 's-input',
  hover: 's-hover',
  composerFocus: 's-composer-focus'
};

export const STUDIO_FONT =
  "'Inter', 'Roboto', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif";

interface StudioUiValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  isDark: boolean;
  t: (key: string, vars?: Record<string, string | number>) => string;
  p: Palette;
}

const StudioUiContext = createContext<StudioUiValue | null>(null);

const LANG_KEY = 'studio-lang';
const THEME_KEY = 'studio-theme';

function readLang(): Lang {
  return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'zh';
}

/** 供非 React 模块（请求层、任务轮转、流程执行）读取当前语言 */
export function currentLang(): Lang {
  return readLang();
}

const langListeners = new Set<() => void>();

function notifyLang() {
  for (const fn of langListeners) fn();
}

/**
 * 语言订阅：Provider 内跟随上下文，Provider 外（外壳、独立页面）订阅全局变更，
 * 保证切换语言后无需刷新即可更新文案。
 */
export function useLang(): Lang {
  const ctx = useContext(StudioUiContext);
  const [fallback, setFallback] = useState<Lang>(readLang);
  useEffect(() => {
    const fn = () => setFallback(readLang());
    langListeners.add(fn);
    return () => {
      langListeners.delete(fn);
    };
  }, []);
  return ctx ? ctx.lang : fallback;
}

/** 默认深色：这是一套面向创作的专业工具界面 */
function readTheme(): ThemeMode {
  const value = localStorage.getItem(THEME_KEY);
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'dark';
}

export const StudioUiProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLang] = useState<Lang>(readLang);
  const [themeMode, setThemeMode] = useState<ThemeMode>(readTheme);
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    localStorage.setItem(LANG_KEY, lang);
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
    notifyLang();
  }, [lang]);

  useEffect(() => {
    localStorage.setItem(THEME_KEY, themeMode);
  }, [themeMode]);

  const isDark = themeMode === 'dark' || (themeMode === 'system' && systemDark);

  const value = useMemo<StudioUiValue>(
    () => ({
      lang,
      setLang,
      themeMode,
      setThemeMode,
      isDark,
      t: (key, vars) => translate(lang, key, vars),
      p: palette
    }),
    [lang, themeMode, isDark]
  );

  return <StudioUiContext.Provider value={value}>{children}</StudioUiContext.Provider>;
};

export function useStudioUi(): StudioUiValue {
  const ctx = useContext(StudioUiContext);
  if (!ctx) throw new Error('useStudioUi 必须在 StudioUiProvider 内使用');
  return ctx;
}
