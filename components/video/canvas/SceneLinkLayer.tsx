import React from 'react';
import { SCENE_NODE_WIDTH, SCENE_NODE_HEIGHT } from '../../../hooks/useSceneCanvasLayout.ts';
import type { PositionMap } from '../../../hooks/useSceneCanvasLayout.ts';

/**
 * 画布顺序连线层（P2）
 * 按分镜顺序自动连接相邻节点，不提供手动连线。
 */

interface SceneLinkLayerProps {
  orderedIds: number[];
  positions: PositionMap;
}

export const SceneLinkLayer: React.FC<SceneLinkLayerProps> = ({ orderedIds, positions }) => {
  const paths: React.ReactNode[] = [];

  for (let i = 0; i < orderedIds.length - 1; i += 1) {
    const from = positions[orderedIds[i]];
    const to = positions[orderedIds[i + 1]];
    if (!from || !to) continue;

    const x1 = from.x + SCENE_NODE_WIDTH;
    const y1 = from.y + SCENE_NODE_HEIGHT / 2;
    const x2 = to.x;
    const y2 = to.y + SCENE_NODE_HEIGHT / 2;
    const bend = Math.max(40, Math.abs(x2 - x1) / 2);

    paths.push(
      <path
        key={`${orderedIds[i]}-${orderedIds[i + 1]}`}
        d={`M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`}
        fill="none"
        stroke="rgba(96,165,250,0.32)"
        strokeWidth={1.5}
        markerEnd="url(#kbit-canvas-arrow)"
      />
    );
  }

  return (
    <svg className="absolute left-0 top-0 pointer-events-none" width="100%" height="100%" style={{ overflow: 'visible' }}>
      <defs>
        <marker id="kbit-canvas-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(96,165,250,0.45)" />
        </marker>
      </defs>
      {paths}
    </svg>
  );
};

export default SceneLinkLayer;
