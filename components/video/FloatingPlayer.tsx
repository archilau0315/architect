import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, X, Play } from 'lucide-react';
import type { VideoTask } from '../../services/videoTaskApi.ts';

interface FloatingPlayerProps {
  task: VideoTask;
  /** 顺序连播列表（按画布顺序）；不传则只播单条 */
  playlist?: VideoTask[];
  onClose: () => void;
  /** 由外层根据右侧面板开合决定避让位置 */
  className?: string;
}

/** 画布浮动播放器：小窗可拖动，点击放大进入剧场模式，Esc 退出；支持连播自动接下一段 */
export const FloatingPlayer: React.FC<FloatingPlayerProps> = ({ task, playlist, onClose, className = '' }) => {
  const [expanded, setExpanded] = useState(false);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const list = playlist && playlist.length > 0 ? playlist : [task];
  const [index, setIndex] = useState(() => Math.max(0, list.findIndex((item) => item.taskId === task.taskId)));
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  // 外层切换到另一条视频（非连播推进）时，重新定位序号
  useEffect(() => {
    setIndex(Math.max(0, list.findIndex((item) => item.taskId === task.taskId)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.taskId]);

  const current = list[index] || task;
  const total = list.length;
  const hasNext = index < total - 1;

  // 播完自动接下一段，形成画布顺序连播
  const handleEnded = () => {
    if (hasNext) setIndex((prev) => prev + 1);
  };

  useEffect(() => {
    if (!expanded) return;
    // 剧场模式期间屏蔽画布快捷键，并聚焦关闭按钮
    document.body.dataset.videoModal = '1';
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      delete document.body.dataset.videoModal;
      window.removeEventListener('keydown', onKey);
    };
  }, [expanded]);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const maxX = window.innerWidth - 300;
      const maxY = window.innerHeight - 220;
      const nextX = Math.min(Math.max(drag.originX + (e.clientX - drag.startX), -maxX), 24);
      const nextY = Math.min(Math.max(drag.originY + (e.clientY - drag.startY), -maxY), 24);
      setOffset({ x: nextX, y: nextY });
    };
    const up = () => { dragRef.current = null; };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, []);

  const title = current.prompt?.slice(0, 40) || '生成结果 / Result';

  return (
    <>
      {!expanded && (
        <div
          className={`vw-panel absolute z-[34] w-[280px] max-w-[calc(100vw-24px)] rounded-2xl overflow-hidden ${className}`}
          style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
        >
          <div
            className="flex items-center gap-1.5 px-2 py-1.5 cursor-move select-none border-b border-[var(--vw-border)]"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('button')) return;
              dragRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                originX: offset.x,
                originY: offset.y
              };
            }}
          >
            <Play size={10} className="text-blue-300 shrink-0" />
            <span className="text-[10px] text-white/60 truncate flex-1">{title}</span>
            {total > 1 && (
              <span className="text-[9px] font-mono text-blue-300/80 shrink-0" aria-label="连播进度">
                {index + 1}/{total}
              </span>
            )}
            <button type="button" onClick={() => setExpanded(true)} className="vw-icon-btn !w-6 !h-6" title="剧场模式">
              <Maximize2 size={11} />
            </button>
            <button type="button" onClick={onClose} className="vw-icon-btn !w-6 !h-6" title="关闭">
              <X size={11} />
            </button>
          </div>
          <video
            key={current.taskId}
            src={current.resultUrl || undefined}
            controls
            autoPlay={total > 1}
            playsInline
            onEnded={handleEnded}
            className="block w-full aspect-video bg-black"
          />
        </div>
      )}

      {expanded && (
        <div
          className="fixed inset-0 z-[120] bg-black/90 backdrop-blur-sm flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label="视频剧场模式 / Theater"
        >
          <div className="flex items-center justify-between px-4 py-2 border-b border-white/10">
            <span className="text-[11px] text-white/60 truncate">
              {total > 1 ? `${index + 1}/${total} · ` : ''}{title}
            </span>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setExpanded(false)} className="vw-icon-btn" title="返回小窗" aria-label="返回小窗">
                <Minimize2 size={14} />
              </button>
              <button ref={closeBtnRef} type="button" onClick={onClose} className="vw-icon-btn" title="关闭" aria-label="关闭播放器">
                <X size={14} />
              </button>
            </div>
          </div>
          <div className="flex-1 flex items-center justify-center p-4 min-h-0">
            <video
              key={current.taskId}
              src={current.resultUrl || undefined}
              controls
              autoPlay
              playsInline
              onEnded={handleEnded}
              className="max-w-full max-h-full rounded-xl bg-black"
            />
          </div>
        </div>
      )}
    </>
  );
};

export default FloatingPlayer;
