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
  onDeleteNode,
  onDeleteEdge
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ id: string; offsetX: number; offsetY: number; x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState<{ id: string; x: number; y: number } | null>(null);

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
              onOutPort={() => onOutPort(node.id)}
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
