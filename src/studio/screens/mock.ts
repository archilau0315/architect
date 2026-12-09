/**
 * UI-3 演示数据（接后端前用于走通版式）
 * 全部为静态 mock，不发起请求。
 */

export interface KnowledgeSource {
  id: string;
  name: string;
  kind: 'PDF' | 'DOCX' | 'MD' | 'Git' | '目录';
  chunks: number;
  status: 'ready' | 'parsing' | 'failed';
  updatedAt: string;
}

export interface KnowledgeSkill {
  id: string;
  name: string;
  kind: string;
  enabled: boolean;
}

export const knowledgeSources: KnowledgeSource[] = [
  { id: 'k1', name: '湖畔民宿品牌手册 2025.pdf', kind: 'PDF', chunks: 86, status: 'ready', updatedAt: '2 小时前' },
  { id: 'k2', name: '甲方设计条件与验收标准.docx', kind: 'DOCX', chunks: 24, status: 'ready', updatedAt: '昨天' },
  { id: 'k3', name: '往期招商提案合集', kind: '目录', chunks: 212, status: 'parsing', updatedAt: '正在解析' },
  { id: 'k4', name: 'kbitai/site-content', kind: 'Git', chunks: 148, status: 'ready', updatedAt: '3 天前' },
  { id: 'k5', name: '材料与工艺参考.md', kind: 'MD', chunks: 12, status: 'failed', updatedAt: '5 天前' }
];

export const knowledgeSkills: KnowledgeSkill[] = [
  { id: 's1', name: '品牌语调：克制、不煽情', kind: '风格', enabled: true },
  { id: 's2', name: '提案结构：背景-策略-方案-报价', kind: '模板', enabled: true },
  { id: 's3', name: '禁止使用的 12 个词', kind: '清单', enabled: false }
];

export interface Agent {
  id: string;
  name: string;
  role: string;
  model: string;
  scope: string;
  enabled: boolean;
  lastRun: string;
  runs: number;
}

export const agents: Agent[] = [
  { id: 'a1', name: '策略顾问', role: '定位与叙事', model: 'Gemini 2.5 Pro', scope: '品牌知识库', enabled: true, lastRun: '10 分钟前', runs: 128 },
  { id: 'a2', name: '视觉总监', role: '风格与主视觉', model: 'Nano Banana', scope: '品牌手册 · 参考图', enabled: true, lastRun: '1 小时前', runs: 96 },
  { id: 'a3', name: '分镜师', role: '镜头与节奏', model: 'Veo 3', scope: '往期视频', enabled: true, lastRun: '昨天', runs: 41 },
  { id: 'a4', name: '版式设计师', role: 'PPT 结构与排版', model: 'Gemini 2.5 Flash', scope: '提案模板', enabled: true, lastRun: '2 天前', runs: 73 },
  { id: 'a5', name: '前端工程师', role: '落地页与交互', model: 'Claude 3.5 Sonnet', scope: '站点代码库', enabled: false, lastRun: '未运行', runs: 0 }
];

export interface TaskCard {
  id: string;
  title: string;
  agent: string;
  status: 'todo' | 'running' | 'review' | 'done';
  cost: string;
  tag: string;
}

export const taskCards: TaskCard[] = [
  { id: 't1', title: '拆解甲方设计条件', agent: '策略顾问', status: 'done', cost: '0.4k tokens', tag: '研究' },
  { id: 't2', title: '三条品牌主张', agent: '策略顾问', status: 'done', cost: '1.2k tokens', tag: '文案' },
  { id: 't3', title: '主视觉方案 A/B', agent: '视觉总监', status: 'review', cost: '2 张', tag: '图片' },
  { id: 't4', title: '12 页提案排版', agent: '版式设计师', status: 'running', cost: '约 8 分钟', tag: 'PPT' },
  { id: 't5', title: '落地页首屏', agent: '前端工程师', status: 'todo', cost: '未开始', tag: 'HTML' },
  { id: 't6', title: '短片分镜 6 镜', agent: '分镜师', status: 'todo', cost: '约 6 次生成', tag: '视频' }
];

export const taskColumns: Array<{ id: TaskCard['status']; title: string }> = [
  { id: 'todo', title: '待拆解' },
  { id: 'running', title: '进行中' },
  { id: 'review', title: '待审核' },
  { id: 'done', title: '已完成' }
];

export interface Deliverable {
  id: string;
  name: string;
  type: 'PPTX' | 'HTML' | 'ZIP';
  version: string;
  review: 'passed' | 'pending' | 'rejected';
  size: string;
  updatedAt: string;
}

export const deliverables: Deliverable[] = [
  { id: 'd1', name: '湖畔民宿 · 招商提案', type: 'PPTX', version: 'v3', review: 'passed', size: '4.2 MB', updatedAt: '今天 10:20' },
  { id: 'd2', name: '湖畔民宿 · 落地页', type: 'HTML', version: 'v2', review: 'pending', size: '1.1 MB', updatedAt: '今天 09:48' },
  { id: 'd3', name: '品牌视觉 · 主图包', type: 'ZIP', version: 'v1', review: 'passed', size: '28 MB', updatedAt: '昨天' },
  { id: 'd4', name: '提案 · 早前版本', type: 'PPTX', version: 'v2', review: 'rejected', size: '3.8 MB', updatedAt: '昨天' }
];
