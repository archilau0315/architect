/**
 * 视频流程：右侧节点属性面板（参数、端口状态、输出数据、确认与局部重跑）
 */
import React from 'react';
import { NODE_TYPES } from './nodeTypes';
import ParamFields from './ParamFields';
import { portsOf } from './store';
import { DATA_LABEL, FlowAssetItem, FlowConfig, FlowEdge, FlowNode, STATUS_LABEL } from './types';

interface Props {
  node: FlowNode | null;
  lang: 'zh' | 'en';
  edges: FlowEdge[];
  assets: { images: FlowAssetItem[]; videos: FlowAssetItem[] };
  hasProject: boolean;
  assetError?: boolean;
  busy: boolean;
  onPatchTitle: (title: string) => void;
  onConfigChange: (patch: FlowConfig) => void;
  onConfirm: () => void;
  onRunTo: () => void;
  onRunDown: () => void;
  onDelete: () => void;
  onClose: () => void;
}

const btn =
  's-focus rounded-[8px] border px-2.5 py-1.5 text-[11.5px] transition-colors disabled:opacity-45';

const FlowInspector: React.FC<Props> = ({
  node,
  lang,
  edges,
  assets,
  hasProject,
  assetError,
  busy,
  onPatchTitle,
  onConfigChange,
  onConfirm,
  onRunTo,
  onRunDown,
  onDelete,
  onClose
}) => {
  if (!node) {
    return (
      <aside className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <b className="text-[12.5px] s-text-2">{lang === 'zh' ? '选择一个节点' : 'Select a node'}</b>
        <p className="text-[11px] leading-relaxed s-text-3">
          {lang === 'zh'
            ? '按住节点右侧圆点拖到下一个节点左侧端口即可连线（也支持点起点再点终点）；拖动标题可移动节点。'
            : 'Drag the right dot of a node onto a left port to link (click-then-click also works); drag the header to move.'}
        </p>
      </aside>
    );
  }

  const def = NODE_TYPES[node.type];
  const filled = new Set(edges.filter((edge) => edge.to === node.id).map((edge) => edge.role));
  const ports = portsOf(node);

  return (
    <aside className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b px-3 py-2.5 s-line">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wider s-text-4">{def.title[lang]}</div>
          <div className="text-[12.5px] font-semibold s-text">{lang === 'zh' ? '节点属性' : 'Node settings'}</div>
        </div>
        <button className="ml-auto grid h-6 w-6 place-items-center rounded-full s-text-3 hover:s-text" onClick={onClose}>
          ×
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <label className="mb-3 block">
          <span className="mb-1 block text-[11px] font-medium s-text-3">
            {lang === 'zh' ? '节点名称' : 'Node name'}
          </span>
          <input
            className="s-input w-full rounded-[8px] border px-2.5 py-1.5 text-[12.5px] outline-none"
            value={node.title}
            maxLength={60}
            onChange={(event) => onPatchTitle(event.target.value)}
          />
        </label>

        <ParamFields
          params={def.params}
          config={node.config}
          lang={lang}
          assets={assets}
          hasProject={hasProject}
          assetError={assetError}
          onChange={onConfigChange}
          disabled={busy}
        />

        <div className="mt-4 mb-1 text-[10px] uppercase tracking-wider s-text-4">
          {lang === 'zh' ? '端口' : 'Ports'}
        </div>
        {ports.length === 0 ? (
          <div className="flex items-center justify-between text-[11px] s-text-3">
            <span>{lang === 'zh' ? '输入端口' : 'Input ports'}</span>
            <b className="font-medium s-text-4">{lang === 'zh' ? '无' : 'None'}</b>
          </div>
        ) : (
          ports.map((port) => {
            const wired = filled.has(port.role);
            return (
              <div key={port.role} className="flex items-center justify-between py-0.5 text-[11px]">
                <span className="s-text-3">
                  {port.label[lang]}（{DATA_LABEL[port.type][lang]}）
                </span>
                <b className={`font-medium ${wired ? 's-status-ok-text' : 's-text-4'}`}>
                  {wired
                    ? lang === 'zh'
                      ? '已连接'
                      : 'Linked'
                    : lang === 'zh'
                    ? '未连接'
                    : 'Empty'}
                </b>
              </div>
            );
          })
        )}

        <div className="mt-3 flex items-center justify-between text-[11px] s-text-3">
          <span>{lang === 'zh' ? '版本 / 状态' : 'Version / state'}</span>
          <b className="font-medium s-text-2">
            v{node.version} · {STATUS_LABEL[node.status][lang]} · {lang === 'zh' ? '已留' : 'saved'}{' '}
            {node.history.length}
          </b>
        </div>

        {node.error && (
          <div className="s-error-box mt-3 rounded-[8px] border px-2 py-1.5 text-[11px]">{node.error}</div>
        )}

        <div className="mt-4 mb-1 text-[10px] uppercase tracking-wider s-text-4">
          {lang === 'zh' ? '节点数据' : 'Node data'}
        </div>
        {node.output ? (
          <pre className="max-h-56 overflow-auto rounded-[8px] border p-2 text-[10.5px] leading-relaxed s-line s-container s-text-2">
            {JSON.stringify(node.output, null, 2)}
          </pre>
        ) : (
          <div className="rounded-[8px] border border-dashed px-2 py-3 text-[10.5px] s-line s-text-4">
            {lang === 'zh' ? '运行后这里显示本节点接收与输出的真实数据' : 'Run this node to see its real input/output'}
          </div>
        )}
      </div>

      <div className="grid gap-2 border-t px-3 py-2.5 s-line">
        {node.status === 'awaiting' && (
          <button
            className={`${btn} s-primary border-transparent`}
            disabled={busy}
            onClick={onConfirm}
          >
            {lang === 'zh' ? '确认这个版本' : 'Confirm this version'}
          </button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button className={`${btn} s-input`} disabled={busy} onClick={onRunTo}>
            {lang === 'zh' ? '运行到此处' : 'Run up to here'}
          </button>
          <button className={`${btn} s-input`} disabled={busy} onClick={onRunDown}>
            {lang === 'zh' ? '重跑此处及下游' : 'Rerun + downstream'}
          </button>
        </div>
        <button className={`${btn} border-transparent s-danger`} disabled={busy} onClick={onDelete}>
          {lang === 'zh' ? '删除节点' : 'Delete node'}
        </button>
      </div>
    </aside>
  );
};

export default FlowInspector;
