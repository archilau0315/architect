/**
 * 视频流程：整条流程编排界面（工具栏 + 流程画布 + 节点属性 + 运行预演）
 * 数据按项目隔离保存在本机；生成动作走现有 /api/jobs（真实调用模型）。
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Play, Plus } from 'lucide-react';
import Button from '../../ui/Button';
import { ProjectMedia, StudioModel, fetchProjectMedia } from '../api/studioClient';
import { useStudioUi } from '../ui/theme';
import FlowCanvas from './FlowCanvas';
import FlowInspector from './FlowInspector';
import { MODE_LABEL, NODE_ORDER, NODE_TYPES } from './nodeTypes';
import { confirmNode, runFlow } from './runner';
import {
  addNode,
  connect,
  deleteNode,
  disconnect,
  loadDoc,
  nodeOf,
  plan,
  saveDoc,
  setMode,
  updateNode
} from './store';
import { FlowAssetItem, FlowConfig, FlowDoc, FlowMode, FlowNodeType, FlowRunScope } from './types';

interface Props {
  projectId?: number | null;
  providerKey: string;
  model: StudioModel | null;
  onNotify?: (message: string) => void;
}

const btn =
  's-focus inline-flex items-center gap-1 rounded-[8px] border px-2.5 py-1.5 kb-fs-11 transition-colors disabled:opacity-45';

const isVideoMedia = (item: ProjectMedia) =>
  item.operation === 'video' || /\.(mp4|webm|mov|m3u8)(\?|$)/i.test(item.url);
const isAudioMedia = (item: ProjectMedia) =>
  item.operation === 'audio' || /\.(mp3|wav|m4a|aac|ogg)(\?|$)/i.test(item.url);

const FlowScreen: React.FC<Props> = ({ projectId, providerKey, model, onNotify }) => {
  const { lang, p } = useStudioUi();
  const [doc, setDoc] = useState<FlowDoc>(() => loadDoc(projectId));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [assets, setAssets] = useState<{ images: FlowAssetItem[]; videos: FlowAssetItem[] }>({
    images: [],
    videos: []
  });
  const [assetError, setAssetError] = useState(false);

  const report = useCallback(
    (message: string) => {
      onNotify?.(message);
    },
    [onNotify]
  );

  // 切换项目时载入该项目的流程
  useEffect(() => {
    setDoc(loadDoc(projectId));
    setSelectedId(null);
    setArmed(null);
  }, [projectId]);

  // 项目素材：给「已有图片 / 已有视频」下拉用
  useEffect(() => {
    let cancelled = false;
    setAssetError(false);
    if (!projectId) {
      setAssets({ images: [], videos: [] });
      return;
    }
    fetchProjectMedia(projectId)
      .then((list) => {
        if (cancelled) return;
        const videos: FlowAssetItem[] = [];
        const images: FlowAssetItem[] = [];
        (list || []).forEach((item) => {
          if (!item?.url) return;
          if (isAudioMedia(item)) return;
          const label = String(item.prompt || item.operation || item.url).slice(0, 42);
          if (isVideoMedia(item)) videos.push({ url: item.url, label });
          else images.push({ url: item.url, label });
        });
        setAssets({ images, videos });
      })
      .catch(() => {
        if (!cancelled) {
          setAssets({ images: [], videos: [] });
          setAssetError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const commit = useCallback(
    (next: FlowDoc) => {
      setDoc(next);
      saveDoc(projectId, next);
    },
    [projectId]
  );

  const guard = useCallback(
    (action: () => void) => {
      try {
        action();
      } catch (err: any) {
        report(err?.message || (lang === 'zh' ? '操作失败' : 'Action failed'));
      }
    },
    [report, lang]
  );

  const selected = useMemo(() => (selectedId ? nodeOf(doc, selectedId) : null), [doc, selectedId]);
  const planInfo = useMemo(() => plan(doc, lang), [doc, lang]);
  const lastRun = doc.runs[0];

  const handleAdd = (type: FlowNodeType) =>
    guard(() => {
      const index = doc.nodes.length;
      const next = addNode(doc, type, 60 + (index % 2) * 290, 60 + Math.floor(index / 2) * 250);
      commit(next);
      setSelectedId(next.nodes[next.nodes.length - 1].id);
    });

  const handleConfigChange = (patch: FlowConfig) =>
    guard(() => {
      if (!selectedId) return;
      commit(updateNode(doc, selectedId, { config: { ...(selected?.config || {}), ...patch } }));
    });

  const handleTitle = (title: string) =>
    guard(() => {
      if (!selectedId) return;
      commit(updateNode(doc, selectedId, { title }));
    });

  const handleInPort = (nodeId: string, role: string) =>
    guard(() => {
      if (!armed) {
        setSelectedId(nodeId);
        return;
      }
      const next = connect(doc, armed, nodeId, role);
      commit(next);
      setArmed(null);
      report(lang === 'zh' ? '连线已保存' : 'Link saved');
    });

  const handleOutPort = (nodeId: string) => {
    setArmed((prev) => (prev === nodeId ? null : nodeId));
    setSelectedId(nodeId);
  };

  /** 拖拽连线落点：直接连好并清掉暂存的起点 */
  const handleLink = (from: string, to: string, role: string) =>
    guard(() => {
      const next = connect(doc, from, to, role);
      commit(next);
      setArmed(null);
      report(lang === 'zh' ? '连线已保存' : 'Link saved');
    });

  const handleDeleteNode = (nodeId: string) =>
    guard(() => {
      commit(deleteNode(doc, nodeId));
      if (selectedId === nodeId) setSelectedId(null);
      if (armed === nodeId) setArmed(null);
    });

  const handleDeleteEdge = (edgeId: string) =>
    guard(() => {
      commit(disconnect(doc, edgeId));
    });

  const handleConfirm = () =>
    guard(() => {
      if (!selectedId) return;
      commit(confirmNode(doc, selectedId));
      report(lang === 'zh' ? '已确认，下游可以继续运行' : 'Confirmed. Downstream can run now.');
    });

  const startRun = async (scope: FlowRunScope, nodeId = '') => {
    if (busy) return;
    setBusy(true);
    try {
      const record = await runFlow({
        doc,
        nodeId,
        scope,
        providerKey,
        model,
        projectId,
        lang,
        onProgress: (next) => {
          setDoc(next);
          saveDoc(projectId, next);
        },
        onStatus: report
      });
      if (record.state === 'failed') report(record.error || (lang === 'zh' ? '运行失败' : 'Run failed'));
      else if (record.waitingOn) {
        report(
          lang === 'zh'
            ? `已停在「${record.waitingOn.title}」：${record.waitingOn.label}待确认，确认后可继续`
            : `Paused at "${record.waitingOn.title}" (waiting for ${record.waitingOn.label})`
        );
      } else if (record.state === 'awaiting') {
        report(lang === 'zh' ? '本次运行完成，有节点等待你确认' : 'Run finished; some nodes await confirmation');
      } else {
        report(lang === 'zh' ? `本次运行完成，执行 ${record.executed.length} 个节点` : `Run finished: ${record.executed.length} nodes`);
      }
    } catch (err: any) {
      report(err?.message || (lang === 'zh' ? '运行失败' : 'Run failed'));
    } finally {
      setBusy(false);
    }
  };

  const planNote = () => {
    if (!planInfo.total) return lang === 'zh' ? '先把节点连起来再运行' : 'Connect nodes before running';
    if (!planInfo.run && !planInfo.blocked)
      return lang === 'zh' ? '全部沿用已有结果，不用重跑' : 'All outputs reused, nothing to run';
    if (!planInfo.run)
      return lang === 'zh'
        ? `没有要运行的节点：${planInfo.skip} 个沿用结果，${planInfo.blocked} 个等上游就绪`
        : `Nothing to run: ${planInfo.skip} reused, ${planInfo.blocked} waiting on upstream`;
    return lang === 'zh'
      ? `这次会运行 ${planInfo.run} 个节点：${planInfo.skip} 个沿用结果，${planInfo.blocked} 个等上游就绪`
      : `Will run ${planInfo.run} nodes: ${planInfo.skip} reused, ${planInfo.blocked} waiting`;
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-3">
      <div className={`flex flex-wrap items-center gap-2 rounded-[12px] border px-2.5 py-2 ${p.surface} ${p.outline}`}>
        <span className={`flex items-center gap-1 kb-fs-10 uppercase tracking-wider ${p.textTertiary}`}>
          <Plus size={12} /> {lang === 'zh' ? '添加' : 'Add'}
        </span>
        {NODE_ORDER.map((type) => (
          <Button
            key={type}
            size="sm"
            variant="tonal"
            disabled={busy}
            onClick={() => handleAdd(type)}
          >
            ＋ {NODE_TYPES[type].short[lang]}
          </Button>
        ))}

        <div className="ml-auto flex items-center gap-2">
          <select
            className={`${btn} ${p.input} ${p.outline}`}
            value={doc.mode}
            disabled={busy}
            onChange={(event) => guard(() => commit(setMode(doc, event.target.value as FlowMode)))}
          >
            {(['gated', 'auto'] as FlowMode[]).map((mode) => (
              <option key={mode} value={mode}>
                {MODE_LABEL[mode][lang]}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            icon={<Play size={12} />}
            disabled={busy}
            onClick={() => void startRun('all')}
          >
            {busy ? (lang === 'zh' ? '运行中…' : 'Running…') : lang === 'zh' ? '运行整条流程' : 'Run all'}
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 gap-2">
        <div className={`min-w-0 flex-1 overflow-hidden rounded-[14px] border s-sunken ${p.outline}`}>
          <FlowCanvas
            doc={doc}
            lang={lang}
            selectedId={selectedId}
            armed={armed}
            onSelect={setSelectedId}
            onMove={(id, x, y) =>
              setDoc((prev) => ({
                ...prev,
                nodes: prev.nodes.map((node) => (node.id === id ? { ...node, x, y } : node))
              }))
            }
            onMoveEnd={(id, x, y) => guard(() => commit(updateNode(doc, id, { x, y })))}
            onOutPort={handleOutPort}
            onInPort={handleInPort}
            onLink={handleLink}
            onDeleteNode={handleDeleteNode}
            onDeleteEdge={handleDeleteEdge}
          />
        </div>

        <div className={`w-[300px] shrink-0 overflow-hidden rounded-[14px] border ${p.surface} ${p.outline}`}>
          <FlowInspector
            node={selected}
            lang={lang}
            edges={doc.edges}
            assets={assets}
            hasProject={Boolean(projectId)}
            assetError={assetError}
            busy={busy}
            onPatchTitle={handleTitle}
            onConfigChange={handleConfigChange}
            onConfirm={handleConfirm}
            onRunTo={() => selectedId && void startRun('to', selectedId)}
            onRunDown={() => selectedId && void startRun('downstream', selectedId)}
            onDelete={() => selectedId && handleDeleteNode(selectedId)}
            onClose={() => setSelectedId(null)}
          />
        </div>
      </div>

      <div className={`flex flex-wrap items-center gap-3 rounded-[12px] border px-3 py-2 kb-fs-10 ${p.surface} ${p.outline} ${p.textTertiary}`}>
        <span className="truncate">{planNote()}</span>
        <span className="ml-auto">
          {lang === 'zh' ? '运行记录' : 'Runs'} {doc.runs.length}
        </span>
        {lastRun && (
          <span>
            {lastRun.state === 'failed'
              ? lang === 'zh' ? '上次失败' : 'Last failed'
              : lastRun.state === 'awaiting'
              ? lang === 'zh' ? '上次待确认' : 'Last awaiting'
              : lang === 'zh' ? '上次完成' : 'Last done'}
          </span>
        )}
        <span className="s-danger">
          {lang === 'zh' ? '视频节点会真实调用模型并产生费用' : 'Video nodes call real models and cost money'}
        </span>
      </div>
    </div>
  );
};

export default FlowScreen;
