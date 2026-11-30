import React, { memo } from 'react';
import { Film, Play, Trash2, Coins } from 'lucide-react';
import type { VideoScene } from '../../../services/videoWorkbenchApi.ts';
import { SCENE_NODE_WIDTH, SCENE_NODE_HEIGHT } from '../../../hooks/useSceneCanvasLayout.ts';

/**
 * 画布节点卡片（P2）
 * 只负责展示与交互回调，拖拽由画布容器统一处理。
 */

const STATUS_META: Record<string, { label: string; cls: string }> = {
  draft: { label: '草稿 / Draft', cls: 'bg-white/8 text-white/45 border-white/15' },
  ready: { label: '就绪 / Ready', cls: 'bg-cyan-500/12 text-cyan-400/90 border-cyan-500/25' },
  queued: { label: '排队 / Queued', cls: 'bg-amber-500/12 text-amber-400/90 border-amber-500/25' },
  generating: { label: '生成中 / Running', cls: 'bg-blue-500/12 text-blue-400/90 border-blue-500/25' },
  succeeded: { label: '已完成 / Done', cls: 'bg-emerald-500/12 text-emerald-400/90 border-emerald-500/25' },
  failed: { label: '失败 / Failed', cls: 'bg-red-500/12 text-red-400/90 border-red-500/25' },
  cancelled: { label: '已取消 / Cancelled', cls: 'bg-white/8 text-white/40 border-white/15' }
};

const statusMeta = (status: string) => STATUS_META[status] || STATUS_META.draft;

export interface SceneNodeProps {
  scene: VideoScene;
  index: number;
  x: number;
  y: number;
  selected: boolean;
  dragging: boolean;
  /** 缩放层级：概览只留标题，编辑显示元信息，细节追加提示词摘要 */
  density?: 'overview' | 'edit' | 'detail';
  onSelect: (scene: VideoScene) => void;
  onOpen: (scene: VideoScene) => void;
  onDelete: (scene: VideoScene) => void;
  onDragStart: (e: React.PointerEvent, scene: VideoScene) => void;
}

export const SceneNode: React.FC<SceneNodeProps> = memo(({
  scene, index, x, y, selected, dragging, density = 'edit', onSelect, onOpen, onDelete, onDragStart
}) => {
  const meta = statusMeta(scene.status);
  const cost = Number(scene.estimatedCost) || 0;

  return (
    <div
      className={`group absolute rounded-xl border overflow-hidden select-none transition-shadow ${
        selected
          ? 'border-blue-500/50 bg-[#1a2030] shadow-[0_0_0_1px_rgba(59,130,246,0.35),0_8px_24px_rgba(0,0,0,0.35)]'
          : 'border-white/[0.08] bg-[#16181d] hover:border-white/20'
      } ${dragging ? 'cursor-grabbing shadow-[0_12px_32px_rgba(0,0,0,0.45)]' : 'cursor-grab'}`}
      style={{ left: x, top: y, width: SCENE_NODE_WIDTH, height: SCENE_NODE_HEIGHT }}
      data-scene-node="true"
      data-scene-id={scene.sceneId}
      role="button"
      tabIndex={0}
      aria-label={`分镜 ${index + 1}：${scene.title || '未命名'}`}
      aria-pressed={selected}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onSelect(scene);
        }
      }}
      onPointerDown={(e) => onDragStart(e, scene)}
      onClick={(e) => { e.stopPropagation(); onSelect(scene); }}
      onDoubleClick={(e) => { e.stopPropagation(); onOpen(scene); }}
      title="拖动调整位置，双击载入生成面板 / Drag to move, double-click to load"
    >
      <div className="relative h-[82px] w-full bg-gradient-to-br from-white/[0.06] to-white/[0.02] flex items-center justify-center overflow-hidden">
        {scene.coverUrl ? (
          <img
            src={scene.coverUrl}
            alt={scene.title || `镜头 ${index + 1}`}
            loading="lazy"
            className="w-full h-full object-cover"
            draggable={false}
          />
        ) : (
          <Film size={20} className="text-white/20" />
        )}
        <span className={`absolute left-2 top-2 px-1.5 py-0.5 rounded-md border text-[9px] font-semibold ${meta.cls}`}>
          {meta.label}
        </span>
        <div className={`absolute right-1.5 top-1.5 flex items-center gap-1 transition-opacity ${density === 'overview' ? 'hidden' : 'opacity-0 group-hover:opacity-100'}`}>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onOpen(scene); }}
            className="w-6 h-6 flex items-center justify-center rounded-md bg-black/45 text-white/70 hover:text-blue-400 hover:bg-black/65"
            title="载入生成面板 / Load"
          >
            <Play size={11} />
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onDelete(scene); }}
            className="w-6 h-6 flex items-center justify-center rounded-md bg-black/45 text-white/60 hover:text-red-400 hover:bg-black/65"
            title="删除分镜 / Delete"
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>

      <div className="px-2.5 py-2 space-y-1">
        <div className="flex items-center gap-1.5">
          <span className="shrink-0 text-[9px] text-white/30 font-mono">{String(index + 1).padStart(2, '0')}</span>
          <span className="flex-1 min-w-0 truncate text-[11px] font-medium text-white/80">
            {scene.title || `镜头 ${index + 1}`}
          </span>
        </div>
        {density === 'detail' && scene.prompt && (
          <p className="truncate text-[9px] text-white/40">{scene.prompt}</p>
        )}
        {density !== 'overview' && (
          <div className="flex items-center justify-between text-[9px] text-white/35">
            <span className="truncate max-w-[140px]">{scene.model || '默认模型 / Default'}</span>
            <span className="flex items-center gap-0.5 shrink-0">
              <Coins size={9} />
              ¥{cost.toFixed(2)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
});

SceneNode.displayName = 'SceneNode';

export default SceneNode;
