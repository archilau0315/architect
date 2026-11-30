import React from 'react';

/**
 * 视频预览与下载区（从 VideoGenerator 拆出）
 * 生成中遮罩、预览、撤销/重新生成/下载按钮与提示文案保持原样。
 */

export interface VideoPreviewPanelProps {
  isGenerating: boolean;
  progress: number;
  statusText: string;
  onGenerate: () => void;
  videoUrl: string | null;
  previewVideoSrc: string;
  videoRef: React.RefObject<HTMLVideoElement>;
  aspectRatio: string;
  isDeveloper: boolean;
  shouldShowWatermarkOverlay: boolean;
  isWatermarkProcessing: boolean;
  previousVideoUrl: string | null;
  onUndo: () => void;
  onDownload: (e: React.MouseEvent, isPro?: boolean) => void;
  t: any;
}

export const VideoPreviewPanel: React.FC<VideoPreviewPanelProps> = ({
  isGenerating,
  progress,
  statusText,
  onGenerate,
  videoUrl,
  previewVideoSrc,
  videoRef,
  aspectRatio,
  isDeveloper,
  shouldShowWatermarkOverlay,
  isWatermarkProcessing,
  previousVideoUrl,
  onUndo,
  onDownload,
  t
}) => {
  return (
    <div className="bg-white/[0.03] rounded-2xl border border-white/[0.06] flex flex-col items-center justify-center p-8 min-h-[500px] relative overflow-hidden">
      {/* 生成中状态 */}
      {isGenerating && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 backdrop-blur-sm z-20 animate-in fade-in">
          <div className="flex flex-col items-center gap-4 px-8 py-6 rounded-2xl bg-black/40 border border-white/[0.06]">
            <svg className="w-10 h-10 text-blue-400 animate-pulse" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.2}>
              <path d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
            <div className="w-full space-y-2">
              <div className="flex items-center justify-between gap-4">
                <p className="text-white/70 text-xs font-medium truncate">{statusText}</p>
                <p className="text-blue-400 text-xs font-mono tabular-nums shrink-0">{progress}%</p>
              </div>
              <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                <div className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 rounded-full transition-all duration-300 ease-out" style={{ width: `${progress}%` }} />
              </div>
            </div>
            <button
              onClick={onGenerate}
              className="mt-1 px-5 py-1.5 bg-white/[0.08] hover:bg-red-500/30 hover:text-red-300 text-white/50 text-xs font-medium rounded-lg transition-all active:scale-95 flex items-center gap-1.5"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
              取消生成
            </button>
          </div>
        </div>
      )}

      {videoUrl ? (
        <div className="w-full flex flex-col items-center gap-4 animate-in fade-in duration-300">
          <div className={`relative rounded-xl overflow-hidden border border-white/10 ${aspectRatio === '9:16' ? 'h-[60vh]' : 'w-full'} shadow-2xl`}>
            <video
              ref={videoRef}
              src={previewVideoSrc}
              {...(isDeveloper ? { controls: true } : { controls: false, autoPlay: true, loop: true, muted: true })}
              playsInline
              className={`w-full h-full object-cover ${isDeveloper ? '' : 'select-none'}`}
              style={{ pointerEvents: isDeveloper ? 'auto' : 'none' }}
              disablePictureInPicture={!isDeveloper}
              onContextMenu={(e) => { if (!isDeveloper) e.preventDefault(); }}
            />
            {/* 水印叠加层：仅付费用户可见（品牌展示用，非安全防护） */}
            {shouldShowWatermarkOverlay && (
              <div className="absolute bottom-4 right-4 w-20 h-auto opacity-60 pointer-events-none z-10">
                <img src="/public/LOGOkbitwater.png" className="w-full h-full object-contain" />
              </div>
            )}
            {/* 非付费用户：显示"升级解锁无水印"提示 */}
            {!isDeveloper && videoUrl && (
              <div className="absolute top-3 left-3 px-2.5 py-1 bg-black/70 backdrop-blur-sm rounded-md text-[10px] text-white/60 font-medium pointer-events-none select-none flex items-center gap-1">
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
                预览版本 · 升级解锁高清原片
              </div>
            )}
          </div>
          <div className="flex items-center justify-between w-full">
            <div className="text-[9px] font-black uppercase tracking-widest text-blue-400">
              {t.tabs.video} {t.buttons.generate}
            </div>
            <div className="flex items-center gap-3">
              {/* 撤销按钮 */}
              <button
                onClick={onUndo}
                disabled={!previousVideoUrl}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-[12px] font-semibold transition-all active:scale-95 ${previousVideoUrl ? 'bg-white/[0.08] border border-white/15 text-white/60 hover:bg-white/15 hover:text-white/80' : 'bg-white/[0.03] border border-white/[0.06] text-white/20 cursor-not-allowed'}`}
                title="回退上一版本"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                </svg>
                回退
              </button>
              <button
                onClick={onGenerate}
                disabled={isGenerating}
                className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-[12px] font-semibold transition-all active:scale-95 ${isGenerating ? 'bg-white/8 text-white/40 cursor-not-allowed border border-white/10' : 'bg-gradient-to-r from-blue-500/30 to-cyan-500/30 border border-blue-500/40 text-blue-300 hover:from-blue-500/40 hover:to-cyan-500/40 hover:text-blue-200'}`}
              >
                <svg className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                {isGenerating ? '生成中...' : t.buttons.regenerate}
              </button>
              <button
                onClick={(e) => onDownload(e, false)}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-[12px] font-semibold border border-white/20 text-white/70 hover:bg-white/10 hover:text-white hover:border-white/30 transition-all active:scale-95"
                title="带水印下载"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                {t.buttons.stdDownload || '带水印'}
              </button>
              <button
                onClick={(e) => onDownload(e, true)}
                disabled={!isDeveloper}
                className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-[12px] font-semibold transition-all active:scale-95 ${isDeveloper ? 'border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 hover:text-emerald-300' : 'border border-white/10 bg-white/5 text-white/40 cursor-not-allowed'}`}
                title={isDeveloper ? '无水印下载' : '升级 PRO/PLUS 解锁无水印下载'}
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                {isDeveloper ? (t.buttons.originalDownload || '无水印') : '无水印'}
              </button>
            </div>
          </div>
          {isWatermarkProcessing && (
            <div className="text-white/40 text-[10px]">
              {t.parameters.upscaling.replace('{size}', 'WM')}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center text-center opacity-30 select-none waiting-placeholder">
          <div className="mb-5">
            <div className="w-20 h-20 border-2 border-dashed border-white/15 rounded-2xl flex items-center justify-center">
              <svg className="w-8 h-8 text-white/20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}><path d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
            </div>
          </div>
          <p className="text-sm font-medium text-white/40">等待生成</p>
          <p className="text-xs text-white/25 mt-1.5">上传底图后点击「执行分镜动态解算」</p>
        </div>
      )}
    </div>
  );
};

export default VideoPreviewPanel;
