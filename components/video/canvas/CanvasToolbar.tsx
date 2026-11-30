import React from 'react';
import { ZoomIn, ZoomOut, Maximize2, RefreshCw, LayoutGrid, Play, Download, Loader2 } from 'lucide-react';

interface CanvasToolbarProps {
  sceneCount: number;
  selectedCount: number;
  saveState: 'idle' | 'saving' | 'error';
  scale: number;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFit: () => void;
  onRefresh: () => void;
  /** 已有成片（已关联任务）的分镜数量 */
  playableCount?: number;
  /** 连播/导出进行中，避免重复点击 */
  busyAction?: 'play' | 'export' | null;
  onPlaySequence?: () => void;
  onExportSequence?: () => void;
}

/** 画布顶部工具条：计数、保存状态、连播/导出与缩放适配 */
export const CanvasToolbar: React.FC<CanvasToolbarProps> = ({
  sceneCount, selectedCount, saveState, scale, onZoomOut, onZoomIn, onFit, onRefresh,
  playableCount = 0, busyAction = null, onPlaySequence, onExportSequence
}) => {
  const busy = busyAction !== null;
  const actionClass = 'vw-tool-btn h-6 px-2 flex items-center gap-1 rounded-md text-[10px] text-white/45 hover:text-white/85 hover:bg-white/[0.06] disabled:opacity-35 disabled:cursor-not-allowed';
  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/[0.06] bg-[var(--vw-bg-panel)]">
      <div className="flex items-center gap-2 min-w-0">
        <LayoutGrid size={12} className="text-white/35" />
        <span className="text-[10px] font-semibold text-white/45 uppercase tracking-widest">画布 / Canvas</span>
        <span className="text-[10px] text-white/25">{sceneCount} 个分镜</span>
        {selectedCount > 1 && <span className="text-[10px] text-blue-300/80">已选 {selectedCount}</span>}
        <span aria-live="polite">
          {saveState === 'saving' && <span className="text-[10px] text-white/30">保存中…</span>}
          {saveState === 'error' && <span className="text-[10px] text-red-400/80">坐标保存失败</span>}
        </span>
      </div>
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={onPlaySequence}
          disabled={playableCount === 0 || busy}
          className={actionClass}
          title={`按画布顺序连播已有成片（${playableCount} 段） / Play sequence in order`}
          aria-label="顺序连播所有成片"
        >
          {busyAction === 'play' ? <Loader2 size={11} className="animate-spin" /> : <Play size={11} />}
          连播
        </button>
        <button
          type="button"
          onClick={onExportSequence}
          disabled={playableCount < 2 || busy}
          className={actionClass}
          title={playableCount < 2
            ? '至少需要 2 段成片才能拼接 / Need at least 2 clips'
            : `按画布顺序拼接导出一条 MP4（${playableCount} 段） / Merge & export MP4`}
          aria-label="按画布顺序拼接导出视频"
        >
          {busyAction === 'export' ? <Loader2 size={11} className="animate-spin" /> : <Download size={11} />}
          导出
        </button>
        <span className="w-px h-4 mx-1 bg-white/10" />
        <button type="button" onClick={onZoomOut} className="vw-tool-btn w-6 h-6 flex items-center justify-center rounded-md text-white/35 hover:text-white/75 hover:bg-white/[0.06]" title="缩小" aria-label="缩小画布">
          <ZoomOut size={12} />
        </button>
        <span className="w-9 text-center text-[10px] text-white/40 font-mono">{Math.round(scale * 100)}%</span>
        <button type="button" onClick={onZoomIn} className="vw-tool-btn w-6 h-6 flex items-center justify-center rounded-md text-white/35 hover:text-white/75 hover:bg-white/[0.06]" title="放大" aria-label="放大画布">
          <ZoomIn size={12} />
        </button>
        <button type="button" onClick={onFit} className="vw-tool-btn w-6 h-6 flex items-center justify-center rounded-md text-white/35 hover:text-white/75 hover:bg-white/[0.06]" title="适配视图（0）" aria-label="适配视图">
          <Maximize2 size={12} />
        </button>
        <button type="button" onClick={onRefresh} className="vw-tool-btn w-6 h-6 flex items-center justify-center rounded-md text-white/35 hover:text-white/75 hover:bg-white/[0.06]" title="刷新分镜" aria-label="刷新分镜">
          <RefreshCw size={12} />
        </button>
      </div>
    </div>
  );
};

export default CanvasToolbar;
