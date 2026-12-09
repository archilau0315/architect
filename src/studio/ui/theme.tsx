/**
 * Studio 主题与语言上下文
 * 主题：light / dark / system（跟随系统），语言：zh / en，均持久化在 localStorage。
 */
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Lang, translate } from './i18n';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface Palette {
  page: string;
  panel: string;
  panelSoft: string;
  border: string;
  text: string;
  textMuted: string;
  textFaint: string;
  input: string;
  chip: string;
  option: string;
  optionActive: string;
  optionHover: string;
  card: string;
  cardBorder: string;
  cardHeader: string;
  primary: string;
  ghost: string;
  danger: string;
}

const darkPalette: Palette = {
  page: 'bg-zinc-950 text-zinc-100',
  panel: 'bg-zinc-900/60 border-zinc-800',
  panelSoft: 'bg-zinc-900',
  border: 'border-zinc-800',
  text: 'text-zinc-100',
  textMuted: 'text-zinc-400',
  textFaint: 'text-zinc-500',
  input: 'bg-zinc-950 border-zinc-700 text-zinc-200 placeholder:text-zinc-600',
  chip: 'bg-zinc-800 text-zinc-300',
  option: 'border-zinc-800 bg-zinc-900/60 text-zinc-300',
  optionActive: 'border-blue-500/70 bg-blue-500/10 text-zinc-100',
  optionHover: 'hover:border-zinc-600',
  card: 'bg-zinc-900 text-zinc-200',
  cardBorder: 'border-zinc-700',
  cardHeader: 'border-zinc-800',
  primary: 'bg-blue-600 text-white hover:bg-blue-500',
  ghost: 'border border-zinc-700 text-zinc-300 hover:border-zinc-500',
  danger: 'text-red-400'
};

const lightPalette: Palette = {
  page: 'bg-zinc-100 text-zinc-900',
  panel: 'bg-white border-zinc-200',
  panelSoft: 'bg-white',
  border: 'border-zinc-200',
  text: 'text-zinc-900',
  textMuted: 'text-zinc-600',
  textFaint: 'text-zinc-500',
  input: 'bg-white border-zinc-300 text-zinc-900 placeholder:text-zinc-400',
  chip: 'bg-zinc-100 text-zinc-600',
  option: 'border-zinc-200 bg-white text-zinc-700',
  optionActive: 'border-blue-500 bg-blue-50 text-zinc-900',
  optionHover: 'hover:border-zinc-300',
  card: 'bg-white text-zinc-800',
  cardBorder: 'border-zinc-200',
  cardHeader: 'border-zinc-100',
  primary: 'bg-blue-600 text-white hover:bg-blue-500',
  ghost: 'border border-zinc-300 text-zinc-600 hover:border-zinc-400',
  danger: 'text-red-500'
};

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

function readTheme(): ThemeMode {
  const value = localStorage.getItem(THEME_KEY);
  return value === 'light' || value === 'dark' ? value : 'system';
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
      p: isDark ? darkPalette : lightPalette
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
