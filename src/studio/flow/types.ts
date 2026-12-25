/**
 * 视频流程编排：类型与常量
 * 口径对齐参考项目 studio/video_workflow.py：类型化端口、参数声明、状态机。
 */

export type FlowNodeType = 'input' | 'storyboard' | 'image' | 'video' | 'output';
export type FlowDataType = 'text' | 'shots' | 'image' | 'video' | 'none';
export type FlowNodeStatus = 'idle' | 'done' | 'awaiting' | 'confirmed' | 'failed';
export type FlowMode = 'gated' | 'auto';
export type FlowRunScope = 'all' | 'to' | 'downstream';

export type FlowValue = string | number | boolean;
export type FlowConfig = Record<string, FlowValue>;

export interface BiText {
  zh: string;
  en: string;
}

export interface FlowParamOption {
  value: string;
  label: string;
  /** 英文界面显示名，缺省回退到 label */
  labelEn?: string;
}

export interface FlowParamDef {
  key: string;
  kind: 'number' | 'line' | 'text' | 'enum' | 'bool' | 'asset';
  label: BiText;
  min?: number;
  max?: number;
  rows?: number;
  options?: FlowParamOption[];
  asset?: 'image' | 'video';
  hint?: BiText;
  /** 仅在另一个参数等于某值时才显示 */
  showIf?: { key: string; eq: FlowValue };
}

export interface FlowPortDef {
  role: string;
  type: FlowDataType;
  label: BiText;
  required?: boolean;
}

export interface FlowNodeTypeDef {
  type: FlowNodeType;
  title: BiText;
  short: BiText;
  inputs: FlowPortDef[];
  output: FlowDataType;
  params: FlowParamDef[];
}

export interface FlowOutput {
  type: string;
  [key: string]: unknown;
}

export interface FlowHistoryEntry {
  version: number;
  status: FlowNodeStatus;
  at: string;
  output: FlowOutput;
}

export interface FlowNode {
  id: string;
  type: FlowNodeType;
  title: string;
  x: number;
  y: number;
  config: FlowConfig;
  status: FlowNodeStatus;
  output: FlowOutput | null;
  version: number;
  history: FlowHistoryEntry[];
  error: string;
  jobId?: string;
  runAt?: string;
  confirmedAt?: string;
}

export interface FlowEdge {
  id: string;
  from: string;
  to: string;
  role: string;
  dataType: FlowDataType;
}

export interface FlowWaitingOn {
  id: string;
  title: string;
  label: string;
}

export interface FlowRunRecord {
  id: string;
  at: string;
  scope: FlowRunScope;
  nodeId: string;
  mode: FlowMode;
  state: 'done' | 'awaiting' | 'failed';
  executed: string[];
  waitingOn: FlowWaitingOn | null;
  error: string;
}

export interface FlowDoc {
  schema: 1;
  name: string;
  mode: FlowMode;
  providerKey: string;
  modelId: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  runs: FlowRunRecord[];
  updatedAt: string;
}

export interface FlowPlanItem {
  id: string;
  title: string;
  type: FlowNodeType;
  action: 'run' | 'skip' | 'blocked';
  reason: string;
}

export interface FlowPlan {
  items: FlowPlanItem[];
  total: number;
  run: number;
  skip: number;
  blocked: number;
}

export interface FlowAssetItem {
  url: string;
  label: string;
}

export const STATUS_LABEL: Record<FlowNodeStatus, BiText> = {
  idle: { zh: '待运行', en: 'Idle' },
  awaiting: { zh: '待确认', en: 'To confirm' },
  confirmed: { zh: '已确认', en: 'Confirmed' },
  done: { zh: '已完成', en: 'Done' },
  failed: { zh: '运行失败', en: 'Failed' }
};

export const DATA_LABEL: Record<FlowDataType, BiText> = {
  text: { zh: '文本', en: 'Text' },
  shots: { zh: '分镜', en: 'Shots' },
  image: { zh: '图片', en: 'Image' },
  video: { zh: '视频', en: 'Video' },
  none: { zh: '无', en: 'None' }
};

/** 端口/连线配色（对应 tokens 中的语义色） */
export const DATA_COLOR: Record<FlowDataType, string> = {
  text: 'var(--s-text-3)',
  shots: 'var(--s-warn)',
  image: 'var(--s-ok)',
  video: 'var(--s-accent)',
  none: 'var(--s-line-strong)'
};

export const NODE_W = 240;
export const PORT_TOP = 52;
export const PORT_GAP = 24;
export const MAX_NODES = 24;
export const MAX_EDGES = 48;
export const MAX_HISTORY = 5;
export const MAX_RUNS = 20;
