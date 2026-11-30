import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { listScenes, deleteScene, updateScenePositions } from '../../../services/videoWorkbenchApi.ts';
import type { VideoScene } from '../../../services/videoWorkbenchApi.ts';
import {
  buildScenePositions,
  computeFitView,
  getContentBounds,
  getVisibleSceneIds,
  CANVAS_MIN_SCALE,
  CANVAS_MAX_SCALE,
  SCENE_NODE_WIDTH,
  SCENE_NODE_HEIGHT
} from '../../../hooks/useSceneCanvasLayout.ts';
import type { PositionMap } from '../../../hooks/useSceneCanvasLayout.ts';
import { useCanvasKeyboard } from '../../../hooks/useCanvasKeyboard.ts';
import { loadCanvasView, saveCanvasView } from '../../../services/videoCanvasStorage.ts';
import type { CanvasView } from '../../../services/videoCanvasStorage.ts';
import SceneNode from './SceneNode.tsx';
import SceneLinkLayer from './SceneLinkLayer.tsx';
import CanvasToolbar from './CanvasToolbar.tsx';

/**
 * 分镜画布（P1）
 * 手势：空格/中键拖拽平移、Ctrl/⌘+滚轮缩放、空白拖拽框选、0 适配视图、Esc/Delete 操作选中。
 * 性能：拖拽期间只改 DOM transform，松手后一次性提交坐标；节点超过 80 个时按视口裁剪。
 */

interface StoryboardCanvasProps {
  projectId: number | null;
  selectedSceneId: number | null;
  refreshKey?: number;
  onSelectScene: (scene: VideoScene | null) => void;
  onUseScene: (scene: VideoScene) => void;
  /** 顺序连播：按画布顺序传入已关联任务的 taskId */
  onPlaySequence?: (taskIds: string[]) => void;
  /** 拼接导出：按画布顺序传入已关联任务的 taskId */
  onExportSequence?: (taskIds: string[]) => void;
  /** 连播/导出进行中 */
  sequenceBusy?: 'play' | 'export' | null;
  /** 满高铺满父容器（P0 工作台骨架使用），默认保持原 560px 卡片形态 */
  fill?: boolean;
}

interface DragState {
  sceneId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  nextX: number;
  nextY: number;
  el: HTMLElement | null;
}

interface PanState {
  startX: number;
  startY: number;
  originX: number;
  originY: number;
}

interface MarqueeState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  moved: boolean;
}

const DEFAULT_VIEW: CanvasView = { scale: 1, offsetX: 24, offsetY: 0 };
const CULL_THRESHOLD = 80;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const StoryboardCanvas: React.FC<StoryboardCanvasProps> = ({
  projectId, selectedSceneId, refreshKey = 0, onSelectScene, onUseScene, fill = false,
  onPlaySequence, onExportSequence, sequenceBusy = null
}) => {
  const [scenes, setScenes] = useState<VideoScene[]>([]);
  const [positions, setPositions] = useState<PositionMap>({});
  const [view, setView] = useState<CanvasView>(DEFAULT_VIEW);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [panning, setPanning] = useState(false);
  const [marquee, setMarquee] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'error'>('idle');
  const [localRefresh, setLocalRefresh] = useState(0);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(view);
  const positionsRef = useRef(positions);
  const scenesRef = useRef(scenes);
  const selectedRef = useRef(selectedIds);
  const dragRef = useRef<DragState | null>(null);
  const panRef = useRef<PanState | null>(null);
  const marqueeRef = useRef<MarqueeState | null>(null);
  const suppressClickRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const touchRef = useRef<{
    active: Map<number, { x: number; y: number }>;
    pinch: { startDist: number; startScale: number; startMidX: number; startMidY: number } | null;
  }>({ active: new Map(), pinch: null });

  viewRef.current = view;
  positionsRef.current = positions;
  scenesRef.current = scenes;
  selectedRef.current = selectedIds;

  const fitView = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    setView(computeFitView(scenesRef.current, positionsRef.current, el.clientWidth, el.clientHeight));
  }, []);

  // 视口尺寸（适配视图与视口裁剪使用）
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => setViewportSize({ width: el.clientWidth, height: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // 切换项目：恢复缩放/平移；无记录时等分镜加载完成后自动适配
  useEffect(() => {
    if (!projectId) return;
    setSelectedIds(new Set());
    setMarquee(null);
    const saved = loadCanvasView(projectId);
    if (saved) setView(saved);
    else setView(DEFAULT_VIEW);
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
        const next = buildScenePositions(list);
        setScenes(list);
        setPositions(next);
        if (!loadCanvasView(projectId)) {
          requestAnimationFrame(() => {
            const el = viewportRef.current;
            if (el) setView(computeFitView(list, next, el.clientWidth, el.clientHeight));
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError((err as Error).message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [projectId, refreshKey, localRefresh]);

  // 外部选中（左侧列表/检查器）同步到画布高亮；不覆盖多选
  useEffect(() => {
    if (selectedSceneId === null) {
      if (selectedRef.current.size === 0) return;
      setSelectedIds(new Set());
      return;
    }
    if (selectedRef.current.has(selectedSceneId)) return;
    setSelectedIds(new Set([selectedSceneId]));
  }, [selectedSceneId]);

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

  const selectSingle = useCallback((scene: VideoScene) => {
    setSelectedIds(new Set([scene.sceneId]));
    onSelectScene(scene);
  }, [onSelectScene]);

  const handleNodeDragStart = (e: React.PointerEvent, scene: VideoScene) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const pos = positionsRef.current[scene.sceneId];
    if (!pos) return;
    const el = (e.currentTarget as HTMLElement);
    dragRef.current = {
      sceneId: scene.sceneId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      nextX: pos.x,
      nextY: pos.y,
      el
    };
    setDraggingId(scene.sceneId);
    selectSingle(scene);
  };

  // 节点拖拽：移动期间只改 transform，松手后提交一次坐标（避免全量重渲染）
  useEffect(() => {
    if (draggingId === null) return;
    const handleMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const scale = viewRef.current.scale || 1;
      const dx = (e.clientX - drag.startX) / scale;
      const dy = (e.clientY - drag.startY) / scale;
      drag.nextX = Math.max(0, drag.originX + dx);
      drag.nextY = Math.max(0, drag.originY + dy);
      if (drag.el) drag.el.style.translate = `${dx}px ${dy}px`;
    };
    const handleUp = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      setDraggingId(null);
      if (!drag) return;
      if (drag.el) drag.el.style.translate = '';
      if (drag.nextX === drag.originX && drag.nextY === drag.originY) return;
      setPositions((prev) => ({ ...prev, [drag.sceneId]: { x: drag.nextX, y: drag.nextY } }));
      scheduleSave();
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [draggingId, scheduleSave]);

  // 平移（空格 + 左键 / 中键）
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

  // 滚轮：Ctrl/⌘ 缩放（以光标为锚点），普通滚轮平移
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        setView((prev) => {
          const nextScale = clamp(prev.scale * (e.deltaY > 0 ? 0.9 : 1.1), CANVAS_MIN_SCALE, CANVAS_MAX_SCALE);
          const ratio = nextScale / prev.scale;
          return {
            scale: nextScale,
            offsetX: cx - (cx - prev.offsetX) * ratio,
            offsetY: cy - (cy - prev.offsetY) * ratio
          };
        });
        return;
      }
      setView((prev) => ({ ...prev, offsetX: prev.offsetX - e.deltaX, offsetY: prev.offsetY - e.deltaY }));
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const deleteScenes = useCallback(async (ids: number[]) => {
    if (!projectId || ids.length === 0) return;
    const label = ids.length === 1
      ? `删除分镜「${scenesRef.current.find((s) => s.sceneId === ids[0])?.title || '未命名分镜'}」？历史任务记录会保留。`
      : `删除选中的 ${ids.length} 个分镜？历史任务记录会保留。`;
    if (!window.confirm(label)) return;
    try {
      await Promise.all(ids.map((id) => deleteScene(projectId, id)));
      setScenes((prev) => prev.filter((s) => !ids.includes(s.sceneId)));
      setSelectedIds(new Set());
      onSelectScene(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [projectId, onSelectScene]);

  const handleDelete = useCallback((scene: VideoScene) => {
    void deleteScenes([scene.sceneId]);
  }, [deleteScenes]);

  const zoomBy = (factor: number) => {
    setView((prev) => {
      const nextScale = clamp(prev.scale * factor, CANVAS_MIN_SCALE, CANVAS_MAX_SCALE);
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

  // 键盘：空格平移、0 适配、Esc 取消选中、Delete 批量删除
  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    onSelectScene(null);
  }, [onSelectScene]);
  const deleteSelected = useCallback(() => {
    if (selectedRef.current.size === 0) return;
    void deleteScenes(Array.from(selectedRef.current));
  }, [deleteScenes]);
  const spaceHeld = useCanvasKeyboard({ onFit: fitView, onDeleteSelected: deleteSelected, onClearSelection: clearSelection });

  const handleBackgroundPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-scene-node]')) return;
    // 触屏：单指平移，双指捏合缩放
    if (e.pointerType === 'touch') {
      const el = e.currentTarget as HTMLElement;
      touchRef.current.active.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture(e.pointerId);
      const points = Array.from(touchRef.current.active.values());
      if (points.length === 1) {
        panRef.current = {
          startX: points[0].x,
          startY: points[0].y,
          originX: viewRef.current.offsetX,
          originY: viewRef.current.offsetY
        };
      } else if (points.length === 2) {
        panRef.current = null;
        touchRef.current.pinch = {
          startDist: Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) || 1,
          startScale: viewRef.current.scale,
          startMidX: (points[0].x + points[1].x) / 2,
          startMidY: (points[0].y + points[1].y) / 2
        };
      }
      return;
    }
    if (e.button === 1 || (e.button === 0 && spaceHeld)) {
      e.preventDefault();
      panRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        originX: viewRef.current.offsetX,
        originY: viewRef.current.offsetY
      };
      setPanning(true);
      return;
    }
    if (e.button !== 0) return;
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    suppressClickRef.current = false;
    marqueeRef.current = {
      startX: e.clientX - rect.left,
      startY: e.clientY - rect.top,
      currentX: e.clientX - rect.left,
      currentY: e.clientY - rect.top,
      moved: false
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setMarquee({ left: marqueeRef.current.startX, top: marqueeRef.current.startY, width: 0, height: 0 });
  };

  const handleBackgroundPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') {
      const touch = touchRef.current;
      if (!touch.active.has(e.pointerId)) return;
      touch.active.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const points = Array.from(touch.active.values());
      if (touch.pinch && points.length >= 2) {
        const dist = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) || 1;
        const rect = viewportRef.current?.getBoundingClientRect();
        if (!rect) return;
        const midX = (points[0].x + points[1].x) / 2 - rect.left;
        const midY = (points[0].y + points[1].y) / 2 - rect.top;
        const nextScale = clamp(touch.pinch.startScale * (dist / touch.pinch.startDist), CANVAS_MIN_SCALE, CANVAS_MAX_SCALE);
        setView((prev) => {
          const ratio = nextScale / (prev.scale || 1);
          return {
            scale: nextScale,
            offsetX: midX - (midX - prev.offsetX) * ratio,
            offsetY: midY - (midY - prev.offsetY) * ratio
          };
        });
        return;
      }
      const pan = panRef.current;
      if (pan && points.length === 1) {
        const dx = e.clientX - pan.startX;
        const dy = e.clientY - pan.startY;
        if (Math.hypot(dx, dy) > 4) suppressClickRef.current = true;
        setView((prev) => ({ ...prev, offsetX: pan.originX + dx, offsetY: pan.originY + dy }));
      }
      return;
    }
    const state = marqueeRef.current;
    if (!state) return;
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    state.currentX = e.clientX - rect.left;
    state.currentY = e.clientY - rect.top;
    if (!state.moved && Math.hypot(state.currentX - state.startX, state.currentY - state.startY) > 4) {
      state.moved = true;
    }
    if (!state.moved) return;
    suppressClickRef.current = true;
    setMarquee({
      left: Math.min(state.startX, state.currentX),
      top: Math.min(state.startY, state.currentY),
      width: Math.abs(state.currentX - state.startX),
      height: Math.abs(state.currentY - state.startY)
    });
  };

  const handleBackgroundPointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') {
      const touch = touchRef.current;
      touch.active.delete(e.pointerId);
      if (touch.active.size < 2) touch.pinch = null;
      const rest = Array.from(touch.active.values());
      panRef.current = rest.length === 1
        ? {
          startX: rest[0].x,
          startY: rest[0].y,
          originX: viewRef.current.offsetX,
          originY: viewRef.current.offsetY
        }
        : null;
      return;
    }
    const state = marqueeRef.current;
    marqueeRef.current = null;
    setMarquee(null);
    if (!state || !state.moved) return;
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    const scale = viewRef.current.scale || 1;
    const toWorld = (x: number, y: number) => ({
      x: (x - viewRef.current.offsetX) / scale,
      y: (y - viewRef.current.offsetY) / scale
    });
    const start = toWorld(Math.min(state.startX, state.currentX), Math.min(state.startY, state.currentY));
    const end = toWorld(Math.max(state.startX, state.currentX), Math.max(state.startY, state.currentY));
    const hits = scenesRef.current.filter((scene) => {
      const pos = positionsRef.current[scene.sceneId];
      if (!pos) return false;
      return pos.x < end.x && pos.x + SCENE_NODE_WIDTH > start.x && pos.y < end.y && pos.y + SCENE_NODE_HEIGHT > start.y;
    });
    if (hits.length === 0) {
      setSelectedIds(new Set());
      onSelectScene(null);
      return;
    }
    setSelectedIds(new Set(hits.map((s) => s.sceneId)));
    onSelectScene(hits[0]);
  };

  const scale = view.scale || 1;
  const density = scale <= 0.6 ? 'overview' : scale >= 1.2 ? 'detail' : 'edit';
  const orderedIds = scenes.map((scene) => scene.sceneId);
  // 已关联生成任务的分镜（按画布顺序），用于连播与拼接导出
  const playableTaskIds = scenes
    .map((scene) => scene.taskId)
    .filter((id): id is string => Boolean(id));
  const bounds = getContentBounds(scenes, positions);
  const contentWidth = Math.max(bounds.maxX + 240, 900);
  const contentHeight = Math.max(bounds.maxY + 200, 420);
  const visibleIds = scenes.length > CULL_THRESHOLD
    ? getVisibleSceneIds(scenes, positions, view, viewportSize.width, viewportSize.height)
    : null;

  const cursorClass = panning ? 'cursor-grabbing' : spaceHeld ? 'cursor-grab' : 'cursor-crosshair';

  return (
    <div className={fill
      ? 'h-full flex flex-col bg-[var(--vw-bg-canvas)] overflow-hidden'
      : 'bg-white/[0.03] rounded-2xl border border-white/[0.06] overflow-hidden'}>
      <CanvasToolbar
        sceneCount={scenes.length}
        selectedCount={selectedIds.size}
        saveState={saveState}
        scale={view.scale}
        onZoomOut={() => zoomBy(0.9)}
        onZoomIn={() => zoomBy(1.1)}
        onFit={fitView}
        onRefresh={() => setLocalRefresh((v) => v + 1)}
        playableCount={playableTaskIds.length}
        busyAction={sequenceBusy}
        onPlaySequence={() => onPlaySequence?.(playableTaskIds)}
        onExportSequence={() => onExportSequence?.(playableTaskIds)}
      />

      <div
        ref={viewportRef}
        className={`${fill ? 'flex-1 min-h-0' : 'h-[560px]'} relative overflow-hidden overscroll-contain touch-none ${cursorClass}`}
        style={{
          backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.055) 1px, transparent 0)',
          backgroundSize: '22px 22px'
        }}
        onPointerDown={handleBackgroundPointerDown}
        onPointerMove={handleBackgroundPointerMove}
        onPointerUp={handleBackgroundPointerUp}
        onPointerCancel={handleBackgroundPointerUp}
        role="region"
        aria-label="分镜画布 / Storyboard canvas"
        onClick={(e) => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
          if (!(e.target as HTMLElement).closest('[data-scene-node]')) {
            setSelectedIds(new Set());
            onSelectScene(null);
          }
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
            if (visibleIds && !visibleIds.has(scene.sceneId)) return null;
            return (
              <SceneNode
                key={scene.sceneId}
                scene={scene}
                index={index}
                x={pos.x}
                y={pos.y}
                selected={selectedIds.has(scene.sceneId)}
                dragging={scene.sceneId === draggingId}
                density={density}
                onSelect={selectSingle}
                onOpen={onUseScene}
                onDelete={handleDelete}
                onDragStart={handleNodeDragStart}
              />
            );
          })}
        </div>

        {marquee && (
          <div
            className="absolute rounded-md border border-blue-400/60 bg-blue-400/10 pointer-events-none"
            style={{ left: marquee.left, top: marquee.top, width: marquee.width, height: marquee.height }}
          />
        )}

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

        <div className="pointer-events-none absolute bottom-2 right-2 text-[9px] text-white/30 text-right hidden sm:block">
          空格/中键拖拽平移 · Ctrl+滚轮缩放 · 拖拽框选 · 0 适配 · 双击载入
          <br />
          Space/Middle drag · Ctrl+Wheel zoom · Drag to select · 0 Fit
        </div>
      </div>
    </div>
  );
};

export default StoryboardCanvas;
