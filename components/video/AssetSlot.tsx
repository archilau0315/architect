import React from 'react';

/**
 * 单张底图/上传占位卡片（从 VideoGenerator 拆出，标记与交互完全保持原样）
 */

export interface AssetSlotProps {
  current?: string;
  isLocked?: boolean;
  onToggleLock?: (index: number) => void;
  onUpload?: () => void;
  index?: number;
  style?: React.CSSProperties;
  onRemove?: (index: number) => void;
  aspectRatio: string;
}

export const AssetSlot: React.FC<AssetSlotProps> = ({
  current,
  isLocked,
  onToggleLock,
  onUpload,
  index,
  style,
  onRemove,
  aspectRatio
}) => {
  const displayRatio = (current && isLocked) ? aspectRatio : '16:9';
  return (
    <div
      style={style}
      className={`w-full aspect-square rounded-xl border ${current ? 'border-blue-500/30' : 'border-white/[0.06]'} bg-white/[0.03] flex flex-col overflow-hidden transition-all shrink-0`}
    >
      <div className="px-3 py-2 flex items-center justify-between border-b border-white/[0.05]">
        <span className="text-[9px] font-medium text-white/30 uppercase tracking-widest">{index !== undefined ? `分镜 ${index + 1}` : '待上传'}</span>
      </div>
      <div className={`flex-1 relative flex items-center justify-center group ${onUpload ? 'cursor-pointer' : ''}`} onClick={onUpload || undefined}>
        {current ? (
          <>
            <img src={current} className="w-full h-full object-cover" />
            {/* 悬停时显示操作按钮 */}
            <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center gap-3">
              <div className="flex items-center gap-2">
                {onRemove && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onRemove(index as number); }}
                    className="w-9 h-9 flex items-center justify-center rounded-xl bg-red-600/80 text-white/90 border border-transparent hover:bg-red-500 hover:text-white transition-all"
                    title="移除底图"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                )}
                {onToggleLock && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onToggleLock(index as number); }}
                    className={`w-9 h-9 flex items-center justify-center rounded-xl border transition-all ${
                      isLocked
                        ? 'bg-blue-600 text-white border-transparent shadow-lg'
                        : 'bg-slate-800/80 text-white/60 border-transparent hover:text-white hover:bg-slate-700/80'
                    }`}
                    title={isLocked ? '已锁定 - 跟随比例裁剪' : '未锁定 - 默认 16:9'}
                  >
                    {isLocked ? (
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2.5} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
                    ) : (
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2.5} d="M8 11V7a4 4 0 0 1 8 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" /></svg>
                    )}
                  </button>
                )}
              </div>
            </div>
            {/* 锁定指示器：右上角小绿点 */}
            {isLocked && <div className="absolute top-2 right-2 w-2 h-2 bg-blue-500 rounded-full shadow-lg animate-pulse" />}
            {/* 比例标签：锁闭显示当前比例，锁开显示默认 16:9 */}
            <div className={`absolute bottom-1.5 left-1.5 px-1.5 py-0.5 backdrop-blur-sm rounded text-[8px] font-mono font-semibold select-none pointer-events-none transition-colors ${
              isLocked ? 'bg-black/60 text-blue-400/90' : 'bg-white/10 text-white/40'
            }`}>
              {displayRatio}
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center opacity-20 group-hover:opacity-50 transition-opacity">
            <svg className="w-5 h-5 mb-1" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
            <span className="text-[8px] font-medium uppercase tracking-wide">添加</span>
          </div>
        )}
      </div>
    </div>
  );
};

export default AssetSlot;
