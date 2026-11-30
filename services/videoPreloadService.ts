/**
 * 延后预加载 FFmpeg 与 Logo（P0 4.6 纯逻辑抽离）
 * 使用动态 import，避免 WASM 加载失败导致视频组件崩溃；失败仅告警。
 * 返回清理函数，供 useEffect 卸载时取消。
 */
export const scheduleWatermarkPreload = (delayMs: number = 2000): (() => void) => {
  const timer = setTimeout(async () => {
    try {
      const { VideoWatermarkUtils } = await import('./videoWatermarkService.ts');
      await Promise.all([
        VideoWatermarkUtils.loadFFmpeg(),
        VideoWatermarkUtils.preloadLogo('/public/LOGOkbitwater.png')
      ]);
      console.log('[资源预加载] FFmpeg 和 Logo 预加载完成');
    } catch (e: unknown) {
      console.warn('[资源预加载] FFmpeg/WASM 加载失败(非致命):', (e as Error)?.message || e);
    }
  }, delayMs);
  return () => clearTimeout(timer);
};
