/**
 * 视频流程：流程画布（节点拖动、端口连线、连线曲线）
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import FlowNodeCard from './FlowNodeCard';
import { portsOf } from './store';
import { DATA_COLOR, FlowDoc, FlowEdge, FlowNode, NODE_W, PORT_GAP, PORT_TOP } from './types';

interface Props {
  doc: FlowDoc;
  lang: 'zh' | 'en';
  selectedId: string | null;
  armed: string | null;
  onSelect: (id: string | null) => void;
  onMove: (id: string, x: number, y: number) => void;
  onMoveEnd: (id: string, x: number, y: number) => void;
  onOutPort: (id: string) => void;
  onInPort: (id: string, role: string) => void;
  onLink: (from: string, to: string, role: string) => void;
  onDeleteNode: (id: string) => void;
  onDeleteEdge: (id: string) => void;
}

function inputY(node: FlowNode, role: string): number {
  const ports = portsOf(node);
  const index = Math.max(0, ports.findIndex((port) => port.role === role));
  return node.y + PORT_TOP + index * PORT_GAP;
}

function edgePath(source: FlowNode, target: FlowNode, edge: FlowEdge): string {
  const x1 = source.x + NODE_W;
  const y1 = source.y + PORT_TOP;
  const x2 = target.x;
  const y2 = inputY(target, edge.role);
  const bend = Math.max(60, Math.abs(x2 - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
}

const FlowCanvas: React.FC<Props> = ({
  doc,
  lang,
  selectedId,
  armed,
  onSelect,
  onMove,
  onMoveEnd,
  onOutPort,
  onInPort,
  onLink,
  onDeleteNode,
  onDeleteEdge
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ id: string; offsetX: number; offsetY: number; x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState<{ id: string; x: number; y: number } | null>(null);
  const linkRef = useRef<{ fromId: string; startX: number; startY: number; moved: boolean } | null>(null);
  const [link, setLink] = useState<{ fromId: string; x: number; y: number } | null>(null);

  const onDragStart = (node: FlowNode) => (event: React.PointerEvent) => {
    event.stopPropagation();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pointerX = event.clientX - rect.left + (stageRef.current?.scrollLeft || 0);
    const pointerY = event.clientY - rect.top + (stageRef.current?.scrollTop || 0);
    dragRef.current = {
      id: node.id,
      offsetX: pointerX - node.x,
      offsetY: pointerY - node.y,
      x: node.x,
      y: node.y
    };
    setDragging({ id: node.id, x: node.x, y: node.y });
    onSelect(node.id);
  };

  useEffect(() => {
    if (!dragging) return;
    const handleMove = (event: PointerEvent) => {
      const state = dragRef.current;
      const stage = stageRef.current;
      if (!state || !stage) return;
      const rect = stage.getBoundingClientRect();
      const x = Math.max(0, event.clientX - rect.left + stage.scrollLeft - state.offsetX);
      const y = Math.max(0, event.clientY - rect.top + stage.scrollTop - state.offsetY);
      state.x = Math.round(x);
      state.y = Math.round(y);
      setDragging({ id: state.id, x: state.x, y: state.y });
      onMove(state.id, state.x, state.y);
    };
    const handleUp = () => {
      const state = dragRef.current;
      if (state) onMoveEnd(state.id, state.x, state.y);
      dragRef.current = null;
      setDragging(null);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [dragging !== null, onMove, onMoveEnd]);

  const nodeById = useCallback(
    (id: string) => doc.nodes.find((node) => node.id === id) || null,
    [doc.nodes]
  );

  const toStage = (clientX: number, clientY: number) => {
    const stage = stageRef.current;
    if (!stage) return { x: 0, y: 0 };
    const rect = stage.getBoundingClientRect();
    return { x: clientX - rect.left + stage.scrollLeft, y: clientY - rect.top + stage.scrollTop };
  };

  /** 从输出圆点按下即开始拖线；松手落在输入端口上直接连好 */
  const handleOutPointerDown = (node: FlowNode) => (event: React.PointerEvent) => {
    event.stopPropagation();
    const point = toStage(event.clientX, event.clientY);
    linkRef.current = { fromId: node.id, startX: event.clientX, startY: event.clientY, moved: false };
    setLink({ fromId: node.id, x: point.x, y: point.y });
    onSelect(node.id);
  };

  useEffect(() => {
    if (!link) return;
    const handleMove = (event: PointerEvent) => {
      const state = linkRef.current;
      if (!state) return;
      if (Math.abs(event.clientX - state.startX) + Math.abs(event.clientY - state.startY) > 4) {
        state.moved = true;
      }
      const point = toStage(event.clientX, event.clientY);
      setLink((prev) => (prev ? { ...prev, x: point.x, y: point.y } : prev));
    };
    const handleUp = (event: PointerEvent) => {
      const state = linkRef.current;
      linkRef.current = null;
      setLink(null);
      if (!state) return;
      // 没有拖动＝点按：沿用「先点起点、再点终点」的连法
      if (!state.moved) {
        onOutPort(state.fromId);
        return;
      }
      const target = (document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null)
        ?.closest('[data-flow-port]') as HTMLElement | null;
      const [toId, role] = String(target?.dataset?.flowPort || '').split('|');
      if (toId && role) onLink(state.fromId, toId, role);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [link !== null, onLink, onOutPort]);

  const worldW = Math.max(1400, ...doc.nodes.map((node) => node.x + NODE_W + 320));
  const worldH = Math.max(900, ...doc.nodes.map((node) => node.y + 420));

  return (
    <div
      ref={stageRef}
      className="relative h-full w-full overflow-auto"
      style={{
        backgroundImage: 'radial-gradient(var(--s-grid) 1px, transparent 1px)',
        backgroundSize: '24px 24px',
        backgroundPosition: '12px 12px'
      }}
      onPointerDown={() => onSelect(null)}
    >
      <div className="relative" style={{ width: worldW, height: worldH }}>
        <svg className="pointer-events-none absolute left-0 top-0" width={worldW} height={worldH}>
          <defs>
            {(['text', 'shots', 'image', 'video'] as const).map((tone) => (
              <marker
                key={tone}
                id={`flow-arrow-${tone}`}
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M0,0 L8,4 L0,8 z" fill={DATA_COLOR[tone]} />
              </marker>
            ))}
          </defs>
          {doc.edges.map((edge) => {
            const source = nodeById(edge.from);
            const target = nodeById(edge.to);
            if (!source || !target) return null;
            const d = edgePath(source, target, edge);
            return (
              <g key={edge.id} className="pointer-events-auto">
                <path
                  d={d}
                  stroke="transparent"
                  strokeWidth={14}
                  fill="none"
                  style={{ cursor: 'pointer' }}
                  onClick={(event) => {
                    event.stopPropagation();
                    onDeleteEdge(edge.id);
                  }}
                >
                  <title>{lang === 'zh' ? '点击删除这条连线' : 'Click to delete this link'}</title>
                </path>
                <path
                  d={d}
                  stroke={DATA_COLOR[edge.dataType]}
                  strokeWidth={1.6}
                  fill="none"
                  markerEnd={`url(#flow-arrow-${edge.dataType})`}
                  opacity={0.85}
                />
              </g>
            );
          })}
          {link && (() => {
            const source = nodeById(link.fromId);
            if (!source) return null;
            const x1 = source.x + NODE_W;
            const y1 = source.y + PORT_TOP;
            const bend = Math.max(60, Math.abs(link.x - x1) * 0.45);
            return (
              <path
                d={`M ${x1} ${y1} C ${x1 + bend} ${y1}, ${link.x - bend} ${link.y}, ${link.x} ${link.y}`}
                stroke="var(--s-accent)"
                strokeWidth={1.8}
                strokeDasharray="5 4"
                fill="none"
                opacity={0.9}
              />
            );
          })()}
        </svg>

        {doc.nodes.map((node) => {
          const display = dragging && dragging.id === node.id ? { ...node, x: dragging.x, y: dragging.y } : node;
          return (
            <FlowNodeCard
              key={node.id}
              node={display}
              lang={lang}
              edges={doc.edges}
              selected={selectedId === node.id}
              armed={armed === node.id}
              onSelect={() => onSelect(node.id)}
              onDragStart={onDragStart(node)}
              onOutPointerDown={handleOutPointerDown(node)}
              onInPort={(role) => onInPort(node.id, role)}
              onDelete={() => onDeleteNode(node.id)}
            />
          );
        })}
      </div>
    </div>
  );
};

export default FlowCanvas;
