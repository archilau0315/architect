import type { VideoScene } from '../services/videoWorkbenchApi.ts';
import type { CanvasView } from '../services/videoCanvasStorage.ts';

/**
 * 分镜画布布局计算（P2）
 * 节点坐标优先取服务端 canvasX/canvasY，为空时按 order_index 自动横向排布。
 */

export const SCENE_NODE_WIDTH = 216;
export const SCENE_NODE_HEIGHT = 150;
export const CANVAS_MIN_SCALE = 0.25;
export const CANVAS_MAX_SCALE = 2.5;
const GAP_X = 84;
const START_X = 48;
const START_Y = 96;

export interface NodePosition {
  x: number;
  y: number;
}

export type PositionMap = Record<number, NodePosition>;

export const autoPosition = (index: number): NodePosition => ({
  x: START_X + index * (SCENE_NODE_WIDTH + GAP_X),
  y: START_Y
});

/** 由分镜列表生成坐标表：服务端坐标优先，缺失则自动排布 */
export const buildScenePositions = (scenes: VideoScene[]): PositionMap => {
  const positions: PositionMap = {};
  scenes.forEach((scene, index) => {
    const fallback = autoPosition(index);
    const hasX = typeof scene.canvasX === 'number' && Number.isFinite(scene.canvasX);
    const hasY = typeof scene.canvasY === 'number' && Number.isFinite(scene.canvasY);
    positions[scene.sceneId] = {
      x: hasX ? Number(scene.canvasX) : fallback.x,
      y: hasY ? Number(scene.canvasY) : fallback.y
    };
  });
  return positions;
};

/** 画布内容包围盒（含节点尺寸），用于计算初始视野 */
export const getContentBounds = (scenes: VideoScene[], positions: PositionMap) => {
  if (scenes.length === 0) {
    return { minX: 0, minY: 0, maxX: SCENE_NODE_WIDTH + START_X * 2, maxY: SCENE_NODE_HEIGHT + START_Y * 2 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  scenes.forEach((scene) => {
    const pos = positions[scene.sceneId];
    if (!pos) return;
    minX = Math.min(minX, pos.x);
    minY = Math.min(minY, pos.y);
    maxX = Math.max(maxX, pos.x + SCENE_NODE_WIDTH);
    maxY = Math.max(maxY, pos.y + SCENE_NODE_HEIGHT);
  });
  return { minX, minY, maxX, maxY };
};

/** 计算铺满视口的视图（用于初始加载与「适配视图」快捷键 0） */
export const computeFitView = (
  scenes: VideoScene[],
  positions: PositionMap,
  viewportWidth: number,
  viewportHeight: number,
  padding = 72
): CanvasView => {
  if (scenes.length === 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return { scale: 1, offsetX: 24, offsetY: 0 };
  }
  const { minX, minY, maxX, maxY } = getContentBounds(scenes, positions);
  const contentWidth = Math.max(maxX - minX, 1);
  const contentHeight = Math.max(maxY - minY, 1);
  const scale = Math.min(
    (viewportWidth - padding * 2) / contentWidth,
    (viewportHeight - padding * 2) / contentHeight,
    1
  );
  const nextScale = Math.min(CANVAS_MAX_SCALE, Math.max(CANVAS_MIN_SCALE, scale));
  return {
    scale: nextScale,
    offsetX: (viewportWidth - contentWidth * nextScale) / 2 - minX * nextScale,
    offsetY: (viewportHeight - contentHeight * nextScale) / 2 - minY * nextScale
  };
};

/** 视口裁剪：只返回当前视野内（含 margin）的分镜，节点较多时使用 */
export const getVisibleSceneIds = (
  scenes: VideoScene[],
  positions: PositionMap,
  view: CanvasView,
  viewportWidth: number,
  viewportHeight: number,
  margin = 240
): Set<number> => {
  const scale = view.scale || 1;
  const worldLeft = (-view.offsetX - margin) / scale;
  const worldTop = (-view.offsetY - margin) / scale;
  const worldRight = (viewportWidth - view.offsetX + margin) / scale;
  const worldBottom = (viewportHeight - view.offsetY + margin) / scale;
  const ids = new Set<number>();
  scenes.forEach((scene) => {
    const pos = positions[scene.sceneId];
    if (!pos) return;
    if (pos.x + SCENE_NODE_WIDTH >= worldLeft && pos.x <= worldRight
      && pos.y + SCENE_NODE_HEIGHT >= worldTop && pos.y <= worldBottom) {
      ids.add(scene.sceneId);
    }
  });
  return ids;
};
