import React from 'react';
import Button from '../../src/ui/Button';
import IconButton from '../../src/ui/IconButton';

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
          <IconButton type="button" onClick={onBack} label="返回对话" className="shrink-0">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </IconButton>
        )}
        <div className="space-y-0.5">
          <h3 className="text-xl font-semibold text-white/90">动态漫游导演 <span className="text-white/30 font-normal text-base">Motion Director</span></h3>
          <p className="kb-fs-10 font-medium text-white/25 uppercase tracking-widest">Sequence-Based Spatial Walkthrough Engine</p>
        </div>
      </div>
      <Button type="button" variant="ghost" onClick={onReset}>重置导播台</Button>
    </div>
  );
};

export default VideoWorkbenchHeader;
