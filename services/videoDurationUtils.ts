/** 解析引擎时长文案，如 "5-15s" 或 "4s / 8s / 12s" */
export const parseSupportedDurations = (durationText?: string): number[] => {
  const durStr = durationText || '5-15s';
  if (durStr.includes('-')) {
    const match = durStr.match(/(\d+)/);
    if (match) return [parseInt(match[1], 10)];
  }
  return durStr
    .split(/\s*\/\s*/)
    .map((s: string) => parseInt(s.replace(/[^0-9]/g, ''), 10))
    .filter((n: number) => n > 0);
};

/** 按提示词长度与素材数量推算默认时长（视频控件“自动”档） */
export const calculateAutoDuration = (durations: number[], promptLength: number, assetCount: number): number => {
  if (durations.length === 0) return 5;
  if (promptLength < 20) return Math.min(durations[0], 5);
  if (assetCount >= 3) return durations[durations.length - 1] || 10;
  const mid = Math.floor(durations.length / 2);
  return durations[mid] || 8;
};
