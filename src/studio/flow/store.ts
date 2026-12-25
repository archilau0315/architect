/**
 * 视频流程：流程文档的增删改、连线校验、拓扑排序、运行预演与本地持久化。
 * 语义对齐参考项目 video_workflow.py（端口唯一、类型匹配、下游失效、plan 预演）。
 */
import { currentLang } from '../ui/theme';
import { defaultConfig, NODE_TYPES } from './nodeTypes';
import {
  FlowConfig,
  FlowDataType,
  FlowDoc,
  FlowEdge,
  FlowMode,
  FlowNode,
  FlowNodeType,
  FlowParamDef,
  FlowPlan,
  FlowPlanItem,
  FlowPortDef,
  MAX_EDGES,
  MAX_HISTORY,
  MAX_NODES,
  MAX_RUNS,
  STATUS_LABEL
} from './types';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const nowText = () => new Date().toLocaleString('zh-CN', { hour12: false });

const uid = (prefix: string) => `${prefix}${Math.random().toString(36).slice(2, 12)}`;

export function storageKey(projectId?: number | null): string {
  return `studio-video-flow-${projectId || 0}`;
}

export function nodeOf(doc: FlowDoc, id: string): FlowNode | null {
  return doc.nodes.find((node) => node.id === id) || null;
}

export function portsOf(node: FlowNode): FlowPortDef[] {
  return NODE_TYPES[node.type].inputs;
}

export function portOf(node: FlowNode, role: string): FlowPortDef | undefined {
  return portsOf(node).find((port) => port.role === role);
}

export function makeNode(type: FlowNodeType, x: number, y: number): FlowNode {
  return {
    id: uid('vwn'),
    type,
    title: NODE_TYPES[type].title[currentLang() === 'zh' ? 'zh' : 'en'],
    x,
    y,
    config: defaultConfig(type),
    status: 'idle',
    output: null,
    version: 0,
    history: [],
    error: ''
  };
}

/** 默认流程：输入 → 分镜 → 视频，图片节点备用未连线 */
export function defaultDoc(): FlowDoc {
  const nodes = [
    makeNode('input', 40, 40),
    makeNode('storyboard', 40, 300),
    makeNode('image', 40, 560),
    makeNode('video', 400, 120),
    makeNode('output', 760, 120)
  ];
  const edges: FlowEdge[] = [
    { id: uid('vwe'), from: nodes[0].id, to: nodes[1].id, role: 'text', dataType: 'text' },
    { id: uid('vwe'), from: nodes[1].id, to: nodes[3].id, role: 'shots', dataType: 'shots' },
    { id: uid('vwe'), from: nodes[3].id, to: nodes[4].id, role: 'clip1', dataType: 'video' }
  ];
  return {
    schema: 1,
    name: currentLang() === 'zh' ? '视频创作流程' : 'Video workflow',
    mode: 'gated',
    providerKey: '',
    modelId: '',
    nodes,
    edges,
    runs: [],
    updatedAt: nowText()
  };
}

export function loadDoc(projectId?: number | null): FlowDoc {
  try {
    const raw = localStorage.getItem(storageKey(projectId));
    if (!raw) return defaultDoc();
    const doc = JSON.parse(raw) as FlowDoc;
    if (!doc || !Array.isArray(doc.nodes) || doc.nodes.length === 0) return defaultDoc();
    doc.edges = Array.isArray(doc.edges) ? doc.edges : [];
    doc.runs = Array.isArray(doc.runs) ? doc.runs : [];
    doc.mode = doc.mode === 'auto' ? 'auto' : 'gated';
    doc.nodes.forEach((node) => {
      node.config = ensureConfig(node);
      node.history = Array.isArray(node.history) ? node.history : [];
    });
    return doc;
  } catch {
    return defaultDoc();
  }
}

export function saveDoc(projectId: number | null | undefined, doc: FlowDoc): void {
  try {
    doc.updatedAt = nowText();
    localStorage.setItem(storageKey(projectId), JSON.stringify(doc));
  } catch {
    /* 浏览器禁用存储时不影响当前会话使用 */
  }
}

/** 老流程缺参数键时补齐默认值，属性面板才完整 */
function ensureConfig(node: FlowNode): FlowConfig {
  return applyParams(NODE_TYPES[node.type].params, defaultConfig(node.type), node.config || {});
}

function coerce(param: FlowParamDef, raw: unknown, fallback: string | number | boolean): string | number | boolean {
  if (param.kind === 'number') {
    const value = Number(raw);
    if (!Number.isFinite(value)) return fallback;
    const min = param.min ?? -Infinity;
    const max = param.max ?? Infinity;
    return Math.min(max, Math.max(min, Math.round(value)));
  }
  if (param.kind === 'bool') return raw === true || raw === 'true';
  if (param.kind === 'enum') {
    const value = String(raw ?? '');
    return param.options?.some((item) => item.value === value) ? value : fallback;
  }
  const text = String(raw ?? '');
  return param.max ? text.slice(0, param.max) : text;
}

/** 只接受声明过的参数键，并做范围收敛 */
export function applyParams(params: FlowParamDef[], current: FlowConfig, raw: FlowConfig): FlowConfig {
  const next: FlowConfig = {};
  params.forEach((param) => {
    const fallback = current[param.key] ?? defaultConfigFallback(param);
    next[param.key] = coerce(param, param.key in raw ? raw[param.key] : fallback, fallback);
  });
  return next;
}

function defaultConfigFallback(param: FlowParamDef): string | number | boolean {
  if (param.kind === 'number') return param.min ?? 0;
  if (param.kind === 'bool') return false;
  if (param.kind === 'enum') return param.options?.[0]?.value ?? '';
  return '';
}

/** 拓扑排序：有环或空流程直接报错 */
export function topoOrder(doc: FlowDoc): string[] {
  const ids = doc.nodes.map((node) => node.id);
  const indegree: Record<string, number> = {};
  const children: Record<string, string[]> = {};
  ids.forEach((id) => {
    indegree[id] = 0;
    children[id] = [];
  });
  doc.edges.forEach((edge) => {
    if (!(edge.from in indegree) || !(edge.to in indegree)) return;
    indegree[edge.to] += 1;
    children[edge.from].push(edge.to);
  });
  const queue = ids.filter((id) => indegree[id] === 0);
  const ordered: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    ordered.push(id);
    children[id].forEach((child) => {
      indegree[child] -= 1;
      if (indegree[child] === 0) queue.push(child);
    });
  }
  if (ordered.length !== ids.length) {
    throw new Error(
      currentLang() === 'zh'
        ? '流程存在循环连接，请先断开形成环的连线'
        : 'The flow has a loop. Remove the link that closes the cycle.'
    );
  }
  return ordered;
}

export function descendants(doc: FlowDoc, id: string): Set<string> {
  const seen = new Set<string>([id]);
  const queue = [id];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    doc.edges.forEach((edge) => {
      if (edge.from === current && !seen.has(edge.to)) {
        seen.add(edge.to);
        queue.push(edge.to);
      }
    });
  }
  return seen;
}

export function connectedIds(doc: FlowDoc): Set<string> {
  const ids = new Set<string>();
  doc.edges.forEach((edge) => {
    ids.add(edge.from);
    ids.add(edge.to);
  });
  return ids;
}

function archive(node: FlowNode) {
  if (!node.output) return;
  node.history.unshift({
    version: node.version,
    status: node.status,
    at: nowText(),
    output: clone(node.output)
  });
  node.history = node.history.slice(0, MAX_HISTORY);
}

/** 执行前存档并升版本（版本号只在真正执行时增加） */
export function bumpVersion(node: FlowNode) {
  archive(node);
  node.version = Number(node.version || 0) + 1;
  node.error = '';
}

export function invalidate(doc: FlowDoc, ids: Set<string>) {
  doc.nodes.forEach((node) => {
    if (!ids.has(node.id)) return;
    archive(node);
    node.status = 'idle';
    node.output = null;
    node.error = '';
  });
}

export function addNode(doc: FlowDoc, type: FlowNodeType, x: number, y: number): FlowDoc {
  const next = clone(doc);
  if (next.nodes.length >= MAX_NODES) {
    throw new Error(
      currentLang() === 'zh'
        ? `一条流程最多 ${MAX_NODES} 个节点`
        : `A flow can hold up to ${MAX_NODES} nodes`
    );
  }
  next.nodes.push(makeNode(type, Math.max(0, x), Math.max(0, y)));
  return next;
}

export interface NodePatch {
  title?: string;
  x?: number;
  y?: number;
  config?: FlowConfig;
}

export function updateNode(doc: FlowDoc, id: string, patch: NodePatch): FlowDoc {
  const next = clone(doc);
  const node = nodeOf(next, id);
  if (!node) {
    throw new Error(
      currentLang() === 'zh' ? '流程节点不存在，请刷新后重试' : 'Node not found. Refresh and try again.'
    );
  }
  const positionOnly = !patch.title && !patch.config;
  if (typeof patch.x === 'number') node.x = Math.max(0, Math.round(patch.x));
  if (typeof patch.y === 'number') node.y = Math.max(0, Math.round(patch.y));
  if (typeof patch.title === 'string') {
    const title = patch.title.trim();
    if (!title) throw new Error(currentLang() === 'zh' ? '节点名称不能为空' : 'Node name cannot be empty');
    node.title = title.slice(0, 60);
  }
  if (patch.config) node.config = applyParams(NODE_TYPES[node.type].params, node.config, patch.config);
  if (!positionOnly) invalidate(next, descendants(next, id));
  return next;
}

export function deleteNode(doc: FlowDoc, id: string): FlowDoc {
  const next = clone(doc);
  next.nodes = next.nodes.filter((node) => node.id !== id);
  next.edges = next.edges.filter((edge) => edge.from !== id && edge.to !== id);
  if (next.nodes.length === 0) return defaultDoc();
  return next;
}

export function connect(doc: FlowDoc, from: string, to: string, role = ''): FlowDoc {
  const zh = currentLang() === 'zh';
  const next = clone(doc);
  if (from === to) throw new Error(zh ? '节点不能连接自己' : 'A node cannot link to itself');
  const source = nodeOf(next, from);
  const target = nodeOf(next, to);
  if (!source || !target) {
    throw new Error(zh ? '连线两端必须是流程中的节点' : 'Both ends of a link must be nodes in this flow');
  }
  const ports = portsOf(target);
  const port = role ? portOf(target, role) : ports.length === 1 ? ports[0] : undefined;
  if (!port) throw new Error(zh ? '请先选择目标节点的输入端口' : 'Choose an input port on the target node first');
  const actual = NODE_TYPES[source.type].output;
  const portLabel = port.label[zh ? 'zh' : 'en'];
  if (port.type !== actual) {
    throw new Error(
      zh
        ? `端口类型不匹配：${portLabel}需要 ${port.type}，实际为 ${actual}`
        : `Port type mismatch: ${portLabel} expects ${port.type}, got ${actual}`
    );
  }
  if (next.edges.some((edge) => edge.to === to && edge.role === port.role)) {
    throw new Error(
      zh ? `${portLabel}端口已有连线，请先删除旧连线` : `${portLabel} is already linked. Remove the old link first`
    );
  }
  if (next.edges.length >= MAX_EDGES) {
    throw new Error(zh ? `一条流程最多 ${MAX_EDGES} 条连线` : `A flow can hold up to ${MAX_EDGES} links`);
  }
  next.edges.push({ id: uid('vwe'), from, to, role: port.role, dataType: actual as FlowDataType });
  topoOrder(next);
  invalidate(next, descendants(next, to));
  return next;
}

export function disconnect(doc: FlowDoc, edgeId: string): FlowDoc {
  const next = clone(doc);
  const edge = next.edges.find((item) => item.id === edgeId);
  if (!edge) throw new Error(currentLang() === 'zh' ? '流程连线不存在' : 'Link not found');
  next.edges = next.edges.filter((item) => item.id !== edgeId);
  invalidate(next, descendants(next, edge.to));
  return next;
}

export function setMode(doc: FlowDoc, mode: FlowMode): FlowDoc {
  const next = clone(doc);
  next.mode = mode;
  return next;
}

/** 运行预演：只读算出会跑哪些、复用哪些、卡在哪一个上游 */
export function plan(doc: FlowDoc, lang: 'zh' | 'en' = 'zh'): FlowPlan {
  const empty: FlowPlan = { items: [], total: 0, run: 0, skip: 0, blocked: 0 };
  let order: string[];
  try {
    order = topoOrder(doc);
  } catch {
    return empty;
  }
  const wired = connectedIds(doc);
  const gated = doc.mode === 'gated';
  const items: FlowPlanItem[] = [];
  order.forEach((id) => {
    if (!wired.has(id)) return;
    const node = nodeOf(doc, id) as FlowNode;
    let action: FlowPlanItem['action'] = 'run';
    let reason = lang === 'zh' ? '这次会运行' : 'Will run';
    if (node.output && ['done', 'awaiting', 'confirmed'].includes(node.status)) {
      action = 'skip';
      reason = lang === 'zh' ? '沿用已有结果，不重跑' : 'Reuse existing output';
    } else {
      for (const port of portsOf(node)) {
        const edge = doc.edges.find((item) => item.to === id && item.role === port.role);
        if (!edge) {
          if (port.required) {
            action = 'blocked';
            reason = lang === 'zh' ? `请先连接${port.label.zh}` : `Connect ${port.label.en} first`;
          }
          continue;
        }
        const source = nodeOf(doc, edge.from);
        if (!source?.output) {
          action = 'blocked';
          reason = lang === 'zh' ? `${port.label.zh}上游还没有可用输出` : `Upstream ${port.label.en} has no output`;
        } else if (gated && !['done', 'confirmed'].includes(source.status)) {
          action = 'blocked';
          reason =
            lang === 'zh'
              ? `等「${source.title}」确认后再跑`
              : `Waiting for "${source.title}" to be confirmed`;
        }
        if (action === 'blocked') break;
      }
    }
    items.push({ id, title: node.title, type: node.type, action, reason });
  });
  return {
    items,
    total: items.length,
    run: items.filter((item) => item.action === 'run').length,
    skip: items.filter((item) => item.action === 'skip').length,
    blocked: items.filter((item) => item.action === 'blocked').length
  };
}

export function pushRun(doc: FlowDoc) {
  doc.runs = doc.runs.slice(0, MAX_RUNS);
}

export function statusText(status: FlowNode['status'], lang: 'zh' | 'en'): string {
  return STATUS_LABEL[status][lang];
}

export { uid, nowText, clone };
