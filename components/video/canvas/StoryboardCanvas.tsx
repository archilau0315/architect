import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Maximize2, RefreshCw, Loader2, LayoutGrid } from 'lucide-react';
import { listScenes, deleteScene, updateScenePositions } from '../../../services/videoWorkbenchApi.ts';
import type { VideoScene } from '../../../services/videoWorkbenchApi.ts';
import { buildScenePositions, getContentBounds } from '../../../hooks/useSceneCanvasLayout.ts';
import type { PositionMap } from '../../../hooks/useSceneCanvasLayout.ts';
import { loadCanvasView, saveCanvasView } from '../../../services/videoCanvasStorage.ts';
import type { CanvasView } from '../../../services/videoCanvasStorage.ts';
import SceneNode from './SceneNode.tsx';
import SceneLinkLayer from './SceneLinkLayer.tsx';

/**
 * 轻量分镜画布（P2）
 * 只读消费 P1-B 分镜数据：自动顺序连线 + 拖拽排布 + 选中/载入/删除。
 * 不提供批量运行、自由连线和时间线。
 */

interface StoryboardCanvasProps {
  projectId: number | null;
  selectedSceneId: number | null;
  refreshKey?: number;
  onSelectScene: (scene: VideoScene | null) => void;
  onUseScene: (scene: VideoScene) => void;
  /** 满高铺满父容器（P0 工作台骨架使用），默认保持原 560px 卡片形态 */
  fill?: boolean;
}

interface DragState {
  sceneId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
}

interface PanState {
  startX: number;
  startY: number;
  originX: number;
  originY: number;
}

const DEFAULT_VIEW: CanvasView = { scale: 1, offsetX: 24, offsetY: 0 };
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const StoryboardCanvas: React.FC<StoryboardCanvasProps> = ({
  projectId, selectedSceneId, refreshKey = 0, onSelectScene, onUseScene, fill = false
}) => {
  const [scenes, setScenes] = useState<VideoScene[]>([]);
  const [positions, setPositions] = useState<PositionMap>({});
  const [view, setView] = useState<CanvasView>(DEFAULT_VIEW);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [panning, setPanning] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'error'>('idle');
  const [localRefresh, setLocalRefresh] = useState(0);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(view);
  const positionsRef = useRef(positions);
  const scenesRef = useRef(scenes);
  const dragRef = useRef<DragState | null>(null);
  const panRef = useRef<PanState | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  viewRef.current = view;
  positionsRef.current = positions;
  scenesRef.current = scenes;

  // 切换项目：恢复该项目的缩放/平移
  useEffect(() => {
    if (!projectId) return;
    setView(loadCanvasView(projectId) || DEFAULT_VIEW);
  }, [projectId]);

  // 拉取分镜并在缺失坐标时自动排布
  useEffect(() => {
    if (!projectId) {
      setScenes([]);
      setPositions({});
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    listScenes(projectId, controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return;
        setScenes(list);
        setPositions(buildScenePositions(list));
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError((err as Error).message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [projectId, refreshKey, localRefresh]);

  // 缩放/平移偏好按项目本地保存
  useEffect(() => {
    if (!projectId) return;
    const timer = window.setTimeout(() => saveCanvasView(projectId, view), 300);
    return () => window.clearTimeout(timer);
  }, [projectId, view]);

  // 坐标防抖保存（不递增版本）
  const scheduleSave = useCallback(() => {
    if (!projectId) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      const payload = scenesRef.current
        .map((scene) => {
          const pos = positionsRef.current[scene.sceneId];
          return pos ? { sceneId: scene.sceneId, x: Math.round(pos.x), y: Math.round(pos.y) } : null;
        })
        .filter((item): item is { sceneId: number; x: number; y: number } => Boolean(item));
      if (payload.length === 0) return;
      setSaveState('saving');
      try {
        await updateScenePositions(projectId, payload);
        setSaveState('idle');
      } catch {
        setSaveState('error');
      }
    }, 800);
  }, [projectId]);

  useEffect(() => () => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
  }, []);

  const handleNodeDragStart = (e: React.PointerEvent, scene: VideoScene) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const pos = positionsRef.current[scene.sceneId];
    if (!pos) return;
    dragRef.current = {
      sceneId: scene.sceneId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y
    };
    setDraggingId(scene.sceneId);
    onSelectScene(scene);
  };

  // 节点拖拽
  useEffect(() => {
    if (draggingId === null) return;
    const handleMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const scale = viewRef.current.scale || 1;
      const nextX = Math.max(0, drag.originX + (e.clientX - drag.startX) / scale);
      const nextY = Math.max(0, drag.originY + (e.clientY - drag.startY) / scale);
      setPositions((prev) => ({ ...prev, [drag.sceneId]: { x: nextX, y: nextY } }));
    };
    const handleUp = () => {
      dragRef.current = null;
      setDraggingId(null);
      scheduleSave();
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [draggingId, scheduleSave]);

  // 背景平移
  useEffect(() => {
    if (!panning) return;
    const handleMove = (e: PointerEvent) => {
      const pan = panRef.current;
      if (!pan) return;
      setView((prev) => ({
        ...prev,
        offsetX: pan.originX + (e.clientX - pan.startX),
        offsetY: pan.originY + (e.clientY - pan.startY)
      }));
    };
    const handleUp = () => {
      panRef.current = null;
      setPanning(false);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [panning]);

  // 滚轮缩放（以光标为锚点）
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      setView((prev) => {
        const nextScale = clamp(prev.scale * (e.deltaY > 0 ? 0.9 : 1.1), 0.4, 1.8);
        const ratio = nextScale / prev.scale;
        return {
          scale: nextScale,
          offsetX: cx - (cx - prev.offsetX) * ratio,
          offsetY: cy - (cy - prev.offsetY) * ratio
        };
      });
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const handleBackgroundPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-scene-node]')) return;
    panRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: viewRef.current.offsetX,
      originY: viewRef.current.offsetY
    };
    setPanning(true);
  };

  const zoomBy = (factor: number) => {
    setView((prev) => {
      const nextScale = clamp(prev.scale * factor, 0.4, 1.8);
      const ratio = nextScale / prev.scale;
      const cx = (viewportRef.current?.clientWidth || 800) / 2;
      const cy = (viewportRef.current?.clientHeight || 560) / 2;
      return {
        scale: nextScale,
        offsetX: cx - (cx - prev.offsetX) * ratio,
        offsetY: cy - (cy - prev.offsetY) * ratio
      };
    });
  };

  const handleDelete = async (scene: VideoScene) => {
    if (!projectId) return;
    const name = scene.title || '未命名分镜';
    if (!window.confirm(`删除分镜「${name}」？历史任务记录会保留。`)) return;
    try {
      await deleteScene(projectId, scene.sceneId);
      setScenes((prev) => prev.filter((s) => s.sceneId !== scene.sceneId));
      if (selectedSceneId === scene.sceneId) onSelectScene(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const orderedIds = scenes.map((scene) => scene.sceneId);
  const bounds = getContentBounds(scenes, positions);
  const contentWidth = Math.max(bounds.maxX + 240, 900);
  const contentHeight = Math.max(bounds.maxY + 200, 420);

  return (
    <div className={fill
      ? 'h-full flex flex-col bg-[var(--vw-bg-canvas)] overflow-hidden'
      : 'bg-white/[0.03] rounded-2xl border border-white/[0.06] overflow-hidden'}>
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/[0.06] bg-[var(--vw-bg-panel)]">
        <div className="flex items-center gap-2 min-w-0">
          <LayoutGrid size={12} className="text-white/35" />
          <span className="text-[10px] font-semibold text-white/45 uppercase tracking-widest">画布 / Canvas</span>
          <span className="text-[10px] text-white/25">{scenes.length} 个分镜</span>
          {saveState === 'saving' && <span className="text-[10px] text-white/30">保存中…</span>}
          {saveState === 'error' && <span className="text-[10px] text-red-400/80">坐标保存失败</span>}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button type="button" onClick={() => zoomBy(0.9)} className="w-6 h-6 flex items-center justify-center rounded-md text-white/35 hover:text-white/75 hover:bg-white/[0.06]" title="缩小">
            <ZoomOut size={12} />
          </button>
          <span className="w-9 text-center text-[10px] text-white/40 font-mono">{Math.round(view.scale * 100)}%</span>
          <button type="button" onClick={() => zoomBy(1.1)} className="w-6 h-6 flex items-center justify-center rounded-md text-white/35 hover:text-white/75 hover:bg-white/[0.06]" title="放大">
            <ZoomIn size={12} />
          </button>
          <button type="button" onClick={() => setView(DEFAULT_VIEW)} className="w-6 h-6 flex items-center justify-center rounded-md text-white/35 hover:text-white/75 hover:bg-white/[0.06]" title="重置视图">
            <Maximize2 size={12} />
          </button>
          <button type="button" onClick={() => setLocalRefresh((v) => v + 1)} className="w-6 h-6 flex items-center justify-center rounded-md text-white/35 hover:text-white/75 hover:bg-white/[0.06]" title="刷新分镜">
            <RefreshCw size={12} />
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        className={`${fill ? 'flex-1 min-h-0' : 'h-[560px]'} relative overflow-hidden ${panning ? 'cursor-grabbing' : 'cursor-grab'}`}
        style={{
          backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.055) 1px, transparent 0)',
          backgroundSize: '22px 22px'
        }}
        onPointerDown={handleBackgroundPointerDown}
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest('[data-scene-node]')) onSelectScene(null);
        }}
      >
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{
            width: contentWidth,
            height: contentHeight,
            transform: `translate(${view.offsetX}px, ${view.offsetY}px) scale(${view.scale})`
          }}
        >
          <SceneLinkLayer orderedIds={orderedIds} positions={positions} />
          {scenes.map((scene, index) => {
            const pos = positions[scene.sceneId];
            if (!pos) return null;
            return (
              <SceneNode
                key={scene.sceneId}
                scene={scene}
                index={index}
                x={pos.x}
                y={pos.y}
                selected={scene.sceneId === selectedSceneId}
                dragging={scene.sceneId === draggingId}
                onSelect={onSelectScene}
                onOpen={onUseScene}
                onDelete={handleDelete}
                onDragStart={handleNodeDragStart}
              />
            );
          })}
        </div>

        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/20">
            <Loader2 size={18} className="animate-spin text-white/35" />
          </div>
        )}

        {!loading && !projectId && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-center">
            <span className="text-[11px] text-white/35">请先在左侧选择或新建项目</span>
            <span className="text-[10px] text-white/20">Select or create a project first</span>
          </div>
        )}

        {!loading && projectId && scenes.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-center">
            <span className="text-[11px] text-white/35">当前项目还没有分镜</span>
            <span className="text-[10px] text-white/20">No scenes in this project yet</span>
          </div>
        )}

        {error && (
          <div className="absolute bottom-2 left-2 right-2 px-2 py-1 rounded-md bg-red-500/10 border border-red-500/20 text-[10px] text-red-400/90">
            {error}
          </div>
        )}

        <div className="pointer-events-none absolute bottom-2 right-2 text-[9px] text-white/20">
          拖动节点排布 · 双击载入 · 滚轮缩放 / Drag · Double-click · Wheel
        </div>
      </div>
    </div>
  );
};

export default StoryboardCanvas;
