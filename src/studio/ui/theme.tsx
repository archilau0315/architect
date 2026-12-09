/**
 * Studio 主题与语言上下文（Gemini 深色玻璃风格）
 * 主题：light / dark / system（跟随系统），语言：zh / en，均持久化在 localStorage。
 * 视觉：深空底 + 蓝紫粉极光柔光 + 半透明玻璃面板 + Gemini 三色渐变。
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

const lightPalette: Palette = {
  app: 'bg-[#f5f7fb]',
  surface: 'bg-white/70 backdrop-blur-2xl',
  container: 'bg-white/55',
  containerHigh: 'bg-black/[0.05]',
  outline: 'border-black/[0.07]',
  text: 'text-[#1f1f1f]',
  textSecondary: 'text-[#5f6368]',
  textTertiary: 'text-[#8a919b]',
  primary: 'text-[#1a73e8]',
  primaryButton:
    'bg-[linear-gradient(135deg,#4285f4_0%,#7c6ff0_55%,#d96570_100%)] text-white shadow-[0_8px_24px_-8px_rgba(66,133,244,0.65)] hover:brightness-105',
  gradientText: 'bg-[linear-gradient(100deg,#4285f4,#7c6ff0_45%,#d96570)] bg-clip-text text-transparent',
  tonal: 'bg-[#4285f4]/[0.10] text-[#1a56c4] hover:bg-[#4285f4]/[0.16]',
  pill: 'bg-black/[0.04] text-[#4a4f57] hover:bg-black/[0.07]',
  pillActive:
    'bg-[linear-gradient(135deg,#4285f4,#7c6ff0)] text-white shadow-[0_4px_14px_-4px_rgba(66,133,244,0.6)]',
  card: 'bg-white/85 backdrop-blur-xl text-[#1f1f1f]',
  cardBorder: 'border-black/[0.07]',
  cardShadow: 'shadow-[0_16px_40px_-18px_rgba(16,24,40,0.35),0_1px_3px_rgba(16,24,40,0.06)]',
  headerBorder: 'border-black/[0.06]',
  accent: 'bg-[linear-gradient(90deg,#4285f4,#7c6ff0_50%,#d96570)]',
  danger: 'text-[#c5221f]',
  shadow: 'shadow-[0_18px_50px_-18px_rgba(16,24,40,0.28),0_2px_8px_rgba(16,24,40,0.06)]',
  input: 'bg-white/80 border-black/[0.08] text-[#1f1f1f] placeholder:text-[#9aa0a6]',
  hover: 'hover:bg-black/[0.045]',
  composerFocus: 'focus-within:shadow-[0_0_0_1.5px_rgba(66,133,244,0.55),0_24px_60px_-24px_rgba(66,133,244,0.55)]'
};

const darkPalette: Palette = {
  app: 'bg-[#0a0c10]',
  surface: 'bg-white/[0.045] backdrop-blur-2xl',
  container: 'bg-white/[0.03]',
  containerHigh: 'bg-white/[0.07]',
  outline: 'border-white/[0.08]',
  text: 'text-[#e8eaed]',
  textSecondary: 'text-[#9aa0a6]',
  textTertiary: 'text-[#71767e]',
  primary: 'text-[#8ab4f8]',
  primaryButton:
    'bg-[linear-gradient(135deg,#4285f4_0%,#7c6ff0_55%,#d96570_100%)] text-white shadow-[0_10px_30px_-10px_rgba(124,111,240,0.8)] hover:brightness-110',
  gradientText:
    'bg-[linear-gradient(100deg,#8ab4f8,#b8a6ff_45%,#f2a7ad)] bg-clip-text text-transparent',
  tonal: 'bg-[#8ab4f8]/[0.12] text-[#aecbfa] hover:bg-[#8ab4f8]/[0.18]',
  pill: 'bg-white/[0.06] text-[#bdc1c6] hover:bg-white/[0.1]',
  pillActive:
    'bg-[linear-gradient(135deg,#4285f4,#7c6ff0)] text-white shadow-[0_6px_18px_-6px_rgba(124,111,240,0.8)]',
  card: 'bg-white/[0.05] backdrop-blur-xl text-[#e8eaed]',
  cardBorder: 'border-white/[0.09]',
  cardShadow: 'shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9),0_1px_2px_rgba(0,0,0,0.5)]',
  headerBorder: 'border-white/[0.07]',
  accent: 'bg-[linear-gradient(90deg,#8ab4f8,#b8a6ff_50%,#f2a7ad)]',
  danger: 'text-[#f28b82]',
  shadow: 'shadow-[0_24px_70px_-24px_rgba(0,0,0,0.9),0_2px_10px_rgba(0,0,0,0.5)]',
  input: 'bg-white/[0.05] border-white/[0.09] text-[#e8eaed] placeholder:text-[#6f7681]',
  hover: 'hover:bg-white/[0.06]',
  composerFocus: 'focus-within:shadow-[0_0_0_1.5px_rgba(138,180,248,0.55),0_30px_80px_-30px_rgba(124,111,240,0.55)]'
};

/** 页面极光背景（多层径向渐变叠加，亮暗各一套） */
export function ambientBackground(isDark: boolean): string {
  const layers = isDark
    ? [
        'radial-gradient(70% 60% at 6% -4%, rgba(66,133,244,0.34), transparent 62%)',
        'radial-gradient(55% 50% at 94% 2%, rgba(155,114,203,0.30), transparent 62%)',
        'radial-gradient(60% 55% at 76% 102%, rgba(217,101,112,0.22), transparent 68%)',
        'radial-gradient(50% 40% at 40% 45%, rgba(124,111,240,0.10), transparent 70%)',
        'linear-gradient(180deg,#080a0f,#0a0d13)'
      ]
    : [
        'radial-gradient(60% 50% at 2% -2%, rgba(66,133,244,0.30), transparent 62%)',
        'radial-gradient(50% 45% at 98% 0%, rgba(155,114,203,0.24), transparent 62%)',
        'radial-gradient(55% 50% at 80% 102%, rgba(217,101,112,0.18), transparent 68%)',
        'radial-gradient(50% 40% at 45% 50%, rgba(66,133,244,0.07), transparent 70%)',
        'linear-gradient(180deg,#eef3fb,#f6f7fc)'
      ];
  return layers.join(', ');
}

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
