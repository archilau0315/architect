import React from 'react';

/**
 * 视频工作台顶部标题栏（从 VideoGenerator 拆出，布局与样式保持不变）
 */
export interface VideoWorkbenchHeaderProps {
  onBack?: () => void;
  onReset: () => void;
}

export const VideoWorkbenchHeader: React.FC<VideoWorkbenchHeaderProps> = ({ onBack, onReset }) => {
  return (
    <div className="flex items-center justify-between border-b border-white/[0.06] pb-4">
      <div className="flex items-center gap-3">
        {onBack && (
          <button type="button" onClick={onBack}
            className="shrink-0 h-9 w-9 flex items-center justify-center rounded-xl
              bg-white/[0.03] border border-white/[0.08] text-white/35
              hover:text-blue-400 hover:bg-blue-500/8 hover:border-blue-500/25
              transition-all duration-200 active:scale-95"
            title="返回对话">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
        )}
        <div className="space-y-0.5">
          <h3 className="text-xl font-semibold text-white/90">动态漫游导演 <span className="text-white/30 font-normal text-base">Motion Director</span></h3>
          <p className="text-[10px] font-medium text-white/25 uppercase tracking-widest">Sequence-Based Spatial Walkthrough Engine</p>
        </div>
      </div>
      <button onClick={onReset} className="min-h-[36px] px-4 rounded-lg bg-white/[0.04] border border-white/[0.06] text-[11px] font-medium text-white/40 hover:text-white/70 hover:bg-white/8 transition-all active:scale-95">重置导播台</button>
    </div>
  );
};

export default VideoWorkbenchHeader;
