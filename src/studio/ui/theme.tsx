/**
 * Studio 主题与语言上下文（Material 3 / Gemini 风格）
 * 主题：light / dark / system（跟随系统），语言：zh / en，均持久化在 localStorage。
 * 色板：Google 蓝 #1a73e8，亮色白底 + #f8f9fa 面板，暗色 #202124 系。
 */
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Lang, translate } from './i18n';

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
  tonal: string;
  pill: string;
  pillActive: string;
  card: string;
  cardBorder: string;
  headerBorder: string;
  danger: string;
  shadow: string;
  input: string;
}

const lightPalette: Palette = {
  app: 'bg-[#f8f9fa]',
  surface: 'bg-white',
  container: 'bg-[#f8f9fa]',
  containerHigh: 'bg-[#f1f3f4]',
  outline: 'border-[#dadce0]',
  text: 'text-[#202124]',
  textSecondary: 'text-[#5f6368]',
  textTertiary: 'text-[#80868b]',
  primary: 'text-[#1a73e8]',
  primaryButton: 'bg-[#1a73e8] text-white hover:bg-[#1765cc]',
  tonal: 'bg-[#e8f0fe] text-[#1a73e8] hover:bg-[#d2e3fc]',
  pill: 'bg-[#f1f3f4] text-[#3c4043]',
  pillActive: 'bg-[#1a73e8] text-white',
  card: 'bg-white text-[#202124]',
  cardBorder: 'border-[#dadce0]',
  headerBorder: 'border-[#e8eaed]',
  danger: 'text-[#d93025]',
  shadow: 'shadow-[0_1px_2px_rgba(60,64,67,0.10),0_2px_6px_rgba(60,64,67,0.15)]',
  input: 'bg-[#f8f9fa] border-[#dadce0] text-[#202124] placeholder:text-[#80868b]'
};

const darkPalette: Palette = {
  app: 'bg-[#202124]',
  surface: 'bg-[#292a2d]',
  container: 'bg-[#202124]',
  containerHigh: 'bg-[#3c4043]',
  outline: 'border-[#3c4043]',
  text: 'text-[#e8eaed]',
  textSecondary: 'text-[#9aa0a6]',
  textTertiary: 'text-[#80868b]',
  primary: 'text-[#8ab4f8]',
  primaryButton: 'bg-[#8ab4f8] text-[#202124] hover:bg-[#aecbfa]',
  tonal: 'bg-[#394457] text-[#8ab4f8] hover:bg-[#43536b]',
  pill: 'bg-[#3c4043] text-[#e8eaed]',
  pillActive: 'bg-[#8ab4f8] text-[#202124]',
  card: 'bg-[#292a2d] text-[#e8eaed]',
  cardBorder: 'border-[#3c4043]',
  headerBorder: 'border-[#3c4043]',
  danger: 'text-[#f28b82]',
  shadow: 'shadow-[0_1px_2px_rgba(0,0,0,0.30),0_2px_8px_rgba(0,0,0,0.45)]',
  input: 'bg-[#292a2d] border-[#3c4043] text-[#e8eaed] placeholder:text-[#9aa0a6]'
};

export const STUDIO_FONT =
  "'Google Sans', Roboto, 'Noto Sans SC', system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif";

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
