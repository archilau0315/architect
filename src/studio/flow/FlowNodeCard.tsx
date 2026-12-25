/**
 * 视频流程：单个节点卡片（输入端口、输出端口、状态、缩略图）
 */
import React from 'react';
import { NODE_TYPES } from './nodeTypes';
import { previewOf } from './runner';
import { portsOf } from './store';
import { DATA_COLOR, DATA_LABEL, FlowEdge, FlowNode, NODE_W, PORT_GAP, PORT_TOP, STATUS_LABEL } from './types';

interface Props {
  node: FlowNode;
  lang: 'zh' | 'en';
  edges: FlowEdge[];
  selected: boolean;
  armed: boolean;
  onSelect: () => void;
  onDragStart: (event: React.PointerEvent) => void;
  onOutPointerDown: (event: React.PointerEvent) => void;
  onInPort: (role: string) => void;
  onDelete: () => void;
}

const statusColor = (status: FlowNode['status']) =>
  status === 'failed'
    ? 'var(--s-err)'
    : status === 'awaiting'
    ? 'var(--s-warn)'
    : status === 'confirmed' || status === 'done'
    ? 'var(--s-ok)'
    : 'var(--s-text-4)';

/** 运镜值本身写的是中文（会进提示词），这里只把它翻成界面语言显示 */
function cameraLabel(value: unknown, lang: 'zh' | 'en'): string {
  const raw = String(value || '');
  const option = NODE_TYPES.video.params
    .find((param) => param.key === 'camera')
    ?.options?.find((item) => item.value === raw);
  if (!option) return raw;
  return lang === 'zh' ? option.label : option.labelEn || option.value;
}

function summaryOf(node: FlowNode, lang: 'zh' | 'en'): string {
  const out = (node.output || {}) as Record<string, any>;
  const cfg = node.config;
  if (node.type === 'input') return String(cfg.prompt || '').slice(0, 60);
  if (node.type === 'storyboard') {
    return out.shots?.length
      ? lang === 'zh'
        ? `${out.shots.length} 个分镜已产出`
        : `${out.shots.length} shots ready`
      : lang === 'zh'
      ? `将生成 ${cfg.shots || 3} 个分镜`
      : `Will create ${cfg.shots || 3} shots`;
  }
  if (node.type === 'image') {
    return String(out.prompt || cfg.prompt || '').slice(0, 60);
  }
  if (node.type === 'video') {
    const clips = Array.isArray(out.clips) ? out.clips.length : 0;
    if (clips) return lang === 'zh' ? `已生成 ${clips} 段视频` : `${clips} clips generated`;
    if (clips === 0 && out.videoUrl) return lang === 'zh' ? '已有视频' : 'Existing video';
    return `${cfg.ratio} · ${cfg.seconds}s · ${cameraLabel(cfg.camera, lang)}`;
  }
  const count = Array.isArray(out.clips) ? out.clips.length : 0;
  if (count) {
    if (out.videoUrl) return lang === 'zh' ? `成片已合并 · ${count} 段` : `Reel merged · ${count} clips`;
    return lang === 'zh' ? `已汇总 ${count} 段` : `${count} clips bundled`;
  }
  return lang === 'zh' ? '接入视频片段后自动汇总' : 'Connect clips to bundle';
}

const FlowNodeCard: React.FC<Props> = ({
  node,
  lang,
  edges,
  selected,
  armed,
  onSelect,
  onDragStart,
  onOutPointerDown,
  onInPort,
  onDelete
}) => {
  const def = NODE_TYPES[node.type];
  const ports = portsOf(node);
  const filled = new Set(edges.filter((edge) => edge.to === node.id).map((edge) => edge.role));
  const preview = previewOf(node);
  const bodyTop = PORT_TOP + ports.length * PORT_GAP + 6;

  return (
    <div
      className={`absolute select-none rounded-[14px] border transition-shadow ${
        selected ? 's-active-border' : 's-line'
      } s-card`}
      style={{
        left: node.x,
        top: node.y,
        width: NODE_W,
        boxShadow: selected ? 'var(--s-e3)' : 'var(--s-e1)',
        outline: armed ? '2px solid var(--s-accent)' : undefined,
        outlineOffset: armed ? 2 : undefined
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onSelect}
    >
      <header
        className="flex cursor-grab items-center gap-2 px-3 py-2 active:cursor-grabbing"
        onPointerDown={onDragStart}
      >
        <span className="kb-fs-11 font-semibold tracking-wide s-text">{def.title[lang]}</span>
        <span
          className="ml-auto rounded-full px-1.5 py-[1px] kb-fs-10 font-medium"
          style={{
            color: statusColor(node.status),
            background: `color-mix(in srgb, ${statusColor(node.status)} 14%, transparent)`
          }}
        >
          {STATUS_LABEL[node.status][lang]}
        </span>
        <button
          className="grid h-5 w-5 place-items-center rounded-full kb-fs-14 leading-none s-text-4 hover:s-text"
          title={lang === 'zh' ? '删除节点' : 'Delete node'}
          onClick={(event) => {
            event.stopPropagation();
            onDelete();
          }}
        >
          ×
        </button>
      </header>

      <div className="relative" style={{ minHeight: bodyTop - 24 }}>
        {ports.map((port, index) => (
          <div
            key={port.role}
            className="absolute flex items-center gap-1"
            style={{ left: -10, top: PORT_TOP + index * PORT_GAP - 10, height: 20 }}
          >
            <button
              data-flow-port={`${node.id}|${port.role}`}
              className="grid h-5 w-5 shrink-0 cursor-crosshair place-items-center"
              title={
                lang === 'zh'
                  ? `${port.label.zh} · ${DATA_LABEL[port.type].zh}${port.required ? ' *' : ''}（拖到这里或点这里）`
                  : `${port.label.en} · ${DATA_LABEL[port.type].en}${port.required ? ' *' : ''} (drop or click here)`
              }
              onClick={(event) => {
                event.stopPropagation();
                onInPort(port.role);
              }}
            >
              <span
                className="block h-[10px] w-[10px] rounded-full border-2 transition-transform hover:scale-125"
                style={{
                  borderColor: DATA_COLOR[port.type],
                  background: filled.has(port.role) ? DATA_COLOR[port.type] : 'transparent'
                }}
              />
            </button>
            <span className="whitespace-nowrap kb-fs-10 s-text-4">{port.label[lang]}</span>
          </div>
        ))}

        {def.output !== 'none' && (
          <button
            data-flow-out={node.id}
            className="absolute grid h-5 w-5 cursor-crosshair place-items-center"
            style={{ right: -10, top: PORT_TOP - 10 }}
            title={lang === 'zh' ? `拖出连线（输出：${DATA_LABEL[def.output].zh}）` : `Drag to link (output: ${DATA_LABEL[def.output].en})`}
            onPointerDown={onOutPointerDown}
          >
            <span
              className="block h-[12px] w-[12px] rounded-full border-2 transition-transform hover:scale-125"
              style={{ borderColor: DATA_COLOR[def.output], background: 'var(--s-surface)' }}
            />
          </button>
        )}
      </div>

      <div className="px-3" style={{ paddingTop: 2, paddingBottom: 2 }}>
        <div className="truncate kb-fs-12 font-medium s-text" title={node.title}>
          {node.title}
        </div>
      </div>

      {preview && (
        <div className="mx-3 mt-1.5 overflow-hidden rounded-[8px] border s-line" style={{ height: 76 }}>
          <img src={preview} alt={node.title} className="h-full w-full object-cover" loading="lazy" />
        </div>
      )}

      <div className="px-3 pt-1.5 kb-fs-10 leading-relaxed s-text-3" style={{ minHeight: 30 }}>
        {summaryOf(node, lang)}
      </div>

      {node.error && (
        <div className="mx-3 mb-2 rounded-[6px] px-2 py-1 kb-fs-10 s-danger"
          style={{ background: 'color-mix(in srgb, var(--s-err) 10%, transparent)' }}>
          {node.error}
        </div>
      )}

      <footer className="flex items-center justify-between px-3 pb-2 pt-1 kb-fs-10 s-text-4">
        <span>v{node.version}</span>
        <span>{DATA_LABEL[def.output][lang]}</span>
      </footer>
    </div>
  );
};

export default FlowNodeCard;
