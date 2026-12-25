/**
 * 视频流程：节点调度与执行（确认点模式 / 自动模式）
 * 语义对齐参考项目 video_workflow_run.py：
 * 拓扑顺序执行、只跑有连线节点、done/awaiting/confirmed 复用、gated 上游未确认则中断。
 */
import { createJob, getJob, openJobStream, StudioJob, StudioModel } from '../api/studioClient';
import { currentLang } from '../ui/theme';
import { NODE_TYPES } from './nodeTypes';
import {
  bumpVersion,
  clone,
  connectedIds,
  descendants,
  invalidate,
  nodeOf,
  nowText,
  portsOf,
  topoOrder,
  uid
} from './store';
import {
  FlowDoc,
  FlowMode,
  FlowNode,
  FlowOutput,
  FlowRunRecord,
  FlowRunScope,
  MAX_RUNS,
  NODE_W
} from './types';

export interface RunOptions {
  doc: FlowDoc;
  nodeId?: string;
  scope: FlowRunScope;
  mode?: FlowMode;
  providerKey: string;
  model: StudioModel | null;
  projectId?: number | null;
  lang: 'zh' | 'en';
  onProgress: (doc: FlowDoc) => void;
  onStatus?: (message: string) => void;
}

const errText = (err: unknown) =>
  err instanceof Error ? err.message : String(err || (currentLang() === 'zh' ? '执行失败' : 'Run failed'));
/** 等待任务结束：SSE 为主，轮询兜底（视频任务可能跑几分钟） */
function waitJob(jobId: string): Promise<StudioJob> {
  const zh = currentLang() === 'zh';
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let poller: ReturnType<typeof setInterval> | null = null;
    let unsubscribe: (() => void) | null = null;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (poller) clearInterval(poller);
      unsubscribe?.();
    };
    const finish = (job: StudioJob) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (job.status === 'failed') {
        reject(new Error(job.error?.message || (zh ? '任务失败' : 'Job failed')));
      } else if (job.status === 'cancelled') {
        reject(new Error(job.error?.message || (zh ? '任务已取消' : 'Job cancelled')));
      } else resolve(job);
    };

    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(zh ? '任务超时，请稍后在任务单查看' : 'Job timed out. Check the job list later.'));
    }, 20 * 60 * 1000);

    unsubscribe = openJobStream(jobId, {
      onDone: (job) => finish(job as StudioJob),
      onFailed: (job) => finish(job as StudioJob)
    });

    poller = setInterval(async () => {
      if (settled) return;
      try {
        const job = await getJob(jobId);
        if (['succeeded', 'failed', 'cancelled'].includes(job.status)) finish(job);
      } catch {
        /* 轮询失败继续等 SSE */
      }
    }, 6000);
  });
}

function composeVideoPrompt(shotPrompt: string, config: Record<string, unknown>): string {
  const zh = currentLang() === 'zh';
  const parts = [shotPrompt];
  const camera = String(config.camera || '').trim();
  const negative = String(config.negative || '').trim();
  const ratio = String(config.ratio || '').trim();
  if (camera) parts.push(zh ? `运镜：${camera}` : `Camera: ${camera}`);
  if (ratio) parts.push(zh ? `画幅：${ratio}` : `Aspect: ${ratio}`);
  if (negative) parts.push(zh ? `避免出现：${negative}` : `Avoid: ${negative}`);
  return parts.filter(Boolean).join(zh ? '；' : '; ');
}

interface ExecContext {
  providerKey: string;
  model: StudioModel | null;
  projectId?: number | null;
  onStatus?: (message: string) => void;
}

function needCapability(model: StudioModel | null, capability: 'image' | 'video') {
  const zh = currentLang() === 'zh';
  const kind = capability === 'image' ? (zh ? '图片生成' : 'image generation') : zh ? '视频生成' : 'video generation';
  if (!model) throw new Error(zh ? '请先在右侧模型市场选择模型' : 'Select a model in the model market first');
  if (!model.capabilities.includes(capability)) {
    throw new Error(zh ? `当前模型不支持${kind}，请在模型市场切换一个支持${kind}的模型` : `This model does not support ${kind}. Switch to a supported model.`);
  }
}

/** 执行单个节点：上游数据已经就绪，这里只负责产出 output 与状态 */
async function executeNode(
  node: FlowNode,
  upstreams: Record<string, FlowNode>,
  ctx: ExecContext
): Promise<void> {
  const config = node.config;
  const zh = currentLang() === 'zh';

  if (node.type === 'input') {
    const prompt = String(config.prompt || '').trim();
    if (!prompt) throw new Error(zh ? '请先在创意输入节点填写提示词' : 'Fill in the prompt in the Creative input node first');
    node.output = { type: 'text', text: prompt, label: zh ? '用户输入' : 'User input' };
    node.status = 'done';
    return;
  }

  if (node.type === 'storyboard') {
    const text = String((upstreams.text?.output as { text?: string } | undefined)?.text || '').trim();
    if (!text) throw new Error(zh ? '文本上游还没有内容，请先运行创意输入' : 'Upstream text is empty. Run Creative input first');
    const count = Math.min(6, Math.max(1, Number(config.shots) || 3));
    const style = String(config.style || '').trim();
    const shots = Array.from({ length: count }, (_, index) => ({
      id: `shot-${index + 1}`,
      prompt: zh
        ? `镜头 ${index + 1}：${text}${style ? `；${style}` : ''}`
        : `Shot ${index + 1}: ${text}${style ? `; ${style}` : ''}`
    }));
    node.output = {
      type: 'shots',
      shots,
      sourceText: text,
      label: zh ? '分镜建议（待确认）' : 'Storyboard draft (to confirm)'
    };
    node.status = 'awaiting';
    return;
  }

  if (node.type === 'image') {
    const inherited = String((upstreams.prompt?.output as { text?: string } | undefined)?.text || '').trim();
    const own = String(config.prompt || '').trim();
    const prompt = [inherited, own].filter(Boolean).join(zh ? '；' : '; ');

    if (config.source === 'asset') {
      const url = String(config.image || '');
      if (!url) throw new Error(zh ? '请先从项目图片里选一张' : 'Pick a project image first');
      node.output = { type: 'image', imageUrl: url, prompt, source: 'asset', label: zh ? '项目图片（用户选择）' : 'Project image (picked)' };
      node.status = 'done';
      return;
    }

    if (!prompt) throw new Error(zh ? '请填写图片提示词' : 'Enter an image prompt');
    needCapability(ctx.model, 'image');
    ctx.onStatus?.(zh ? '正在生成关键帧图片…' : 'Generating key frame…');
    const { jobId } = await createJob({
      type: 'image',
      providerKey: ctx.providerKey,
      model: ctx.model!.id,
      input: {
        projectId: ctx.projectId || undefined,
        prompt,
        aspectRatio: String(config.ratio || '16:9'),
        n: 1
      }
    });
    node.jobId = jobId;
    const job = await waitJob(jobId);
    const url = job.output?.images?.[0]?.url || '';
    if (!url) throw new Error(zh ? '没有拿到图片地址' : 'No image URL returned');
    node.output = {
      type: 'image',
      imageUrl: url,
      prompt,
      ratio: String(config.ratio || '16:9'),
      source: 'prompt',
      label: zh ? '模型生成（待确认）' : 'Generated (to confirm)'
    };
    node.status = 'awaiting';
    return;
  }

  if (node.type === 'video') {
    const shotsOut = (upstreams.shots?.output || {}) as { shots?: Array<{ id: string; prompt: string }> };
    const allShots = Array.isArray(shotsOut.shots) ? shotsOut.shots : [];
    const firstUrl = String((upstreams.first?.output as { imageUrl?: string } | undefined)?.imageUrl || '');
    const lastUrl = String((upstreams.last?.output as { imageUrl?: string } | undefined)?.imageUrl || '');
    if (firstUrl && lastUrl && firstUrl === lastUrl) {
      throw new Error(zh ? '首帧和尾帧不能是同一张图片' : 'First and last frame must be different images');
    }

    if (config.source === 'asset') {
      const url = String(config.video || '');
      if (!url) throw new Error(zh ? '请先从项目视频里选一段' : 'Pick a project video first');
      node.output = {
        type: 'video',
        kind: 'asset',
        videoUrl: url,
        shots: allShots,
        frames: { first: firstUrl || null, last: lastUrl || null },
        settings: { ...config },
        label: zh ? '已有视频（用户选择）' : 'Existing video (picked)'
      };
      node.status = 'done';
      return;
    }

    needCapability(ctx.model, 'video');
    if (allShots.length === 0) throw new Error(zh ? '上游没有可用分镜，请先运行分镜脚本' : 'No shots upstream. Run Storyboard first');
    const pick = Number(config.shot) || 0;
    if (pick > allShots.length) {
      throw new Error(zh ? `上游分镜只有 ${allShots.length} 条，没有第 ${pick} 条` : `Only ${allShots.length} shots upstream, shot ${pick} does not exist`);
    }
    const selected = pick ? [allShots[pick - 1]] : allShots;

    const clips: Array<{ shotId: string; prompt: string; url: string }> = [];
    for (let index = 0; index < selected.length; index += 1) {
      const shot = selected[index];
      const prompt = composeVideoPrompt(String(shot.prompt || ''), config);
      ctx.onStatus?.(zh ? `正在生成视频 ${index + 1}/${selected.length}…` : `Generating video ${index + 1}/${selected.length}…`);
      const { jobId } = await createJob({
        type: 'video',
        providerKey: ctx.providerKey,
        model: ctx.model!.id,
        input: {
          projectId: ctx.projectId || undefined,
          prompt,
          imageUrl: firstUrl || undefined,
          aspectRatio: String(config.ratio || '16:9'),
          durationSeconds: Number(config.seconds) || 5
        }
      });
      node.jobId = jobId;
      const job = await waitJob(jobId);
      const url = job.output?.videos?.[0]?.url || '';
      if (!url) throw new Error(zh ? `第 ${index + 1} 段视频没有拿到地址` : `No video URL returned for clip ${index + 1}`);
      clips.push({ shotId: String(shot.id || `shot-${index + 1}`), prompt, url });
    }

    node.output = {
      type: 'video',
      kind: 'generated',
      clips,
      videoUrl: clips[0]?.url || '',
      shots: selected,
      frames: { first: firstUrl || null, last: lastUrl || null },
      seconds: Number(config.seconds) || 5,
      settings: { ...config },
      label: zh ? '模型生成（待确认）' : 'Generated (to confirm)'
    };
    node.status = 'awaiting';
    return;
  }

  // output：把接入的视频片段真正合并成一条成片（FFmpeg 在服务端执行）
  const clips: Array<{ role: string; title: string; videoUrl: string; seconds: number }> = [];
  ['clip1', 'clip2', 'clip3'].forEach((role) => {
    const source = upstreams[role];
    if (!source?.output) return;
    const data = source.output as {
      videoUrl?: string;
      clips?: Array<{ url?: string }>;
      seconds?: number;
    };
    const urls = Array.isArray(data.clips) && data.clips.length
      ? data.clips.map((item) => String(item?.url || '')).filter(Boolean)
      : [String(data.videoUrl || '')].filter(Boolean);
    urls.forEach((url) => {
      clips.push({
        role,
        title: source.title,
        videoUrl: url,
        seconds: Number(data.seconds) || 0
      });
    });
  });
  if (clips.length === 0) throw new Error(zh ? '成果输出至少要接入一个视频片段' : 'Deliverable needs at least one video clip connected');

  const totalSeconds = clips.reduce((sum, clip) => sum + clip.seconds, 0);
  node.output = {
    type: 'output',
    kind: 'reel',
    clips,
    count: clips.length,
    totalSeconds,
    note: String(config.note || ''),
    videoUrl: '',
    label: zh ? '正在合并成片…' : 'Merging reel…'
  };
  ctx.onStatus?.(zh ? '正在合并成片…' : 'Merging reel…');
  const { jobId } = await createJob({
    type: 'video_merge',
    providerKey: 'local',
    model: 'local',
    input: {
      projectId: ctx.projectId || undefined,
      clips: clips.map((clip) => ({ url: clip.videoUrl, role: clip.role, title: clip.title })),
      note: String(config.note || '')
    }
  });
  node.jobId = jobId;
  const merged = await waitJob(jobId);
  const out = (merged.output || {}) as {
    videos?: Array<{ url?: string }>;
    files?: Array<{ url?: string }>;
    seconds?: number;
  };
  const url = out.videos?.[0]?.url || out.files?.[0]?.url || '';
  if (!url) throw new Error(zh ? '合并完成但没有拿到成片地址' : 'Merge finished but no reel URL returned');
  node.output = {
    ...(node.output as FlowOutput),
    videoUrl: url,
    seconds: Number(out.seconds) || totalSeconds,
    label: zh ? '成片（已合并）' : 'Reel (merged)'
  };
  node.status = 'done';
}

function scopeIds(doc: FlowDoc, nodeId: string, scope: FlowRunScope, order: string[]): Set<string> {
  if (!nodeId) return new Set(order);
  if (!nodeOf(doc, nodeId)) {
    throw new Error(
      currentLang() === 'zh' ? '流程节点不存在，请刷新后重试' : 'Node not found. Refresh and try again.'
    );
  }
  if (scope === 'to') {
    const target = new Set<string>([nodeId]);
    let changed = true;
    while (changed) {
      changed = false;
      doc.edges.forEach((edge) => {
        if (target.has(edge.to) && !target.has(edge.from)) {
          target.add(edge.from);
          changed = true;
        }
      });
    }
    invalidate(doc, descendants(doc, nodeId));
    return target;
  }
  if (scope === 'downstream') {
    const target = descendants(doc, nodeId);
    invalidate(doc, target);
    return target;
  }
  return new Set(order);
}

export async function runFlow(options: RunOptions): Promise<FlowRunRecord> {
  const zh = currentLang() === 'zh';
  const doc = clone(options.doc);
  const nodeId = options.nodeId || '';
  if (options.mode) doc.mode = options.mode;
  const order = topoOrder(doc);
  const wired = connectedIds(doc);
  const target = scopeIds(doc, nodeId, options.scope, order);

  const record: FlowRunRecord = {
    id: uid('vwr'),
    at: nowText(),
    scope: options.scope,
    nodeId,
    mode: doc.mode,
    state: 'done',
    executed: [],
    waitingOn: null,
    error: ''
  };
  doc.runs.unshift(record);
  doc.runs = doc.runs.slice(0, MAX_RUNS);

  const ctx: ExecContext = {
    providerKey: options.providerKey,
    model: options.model,
    projectId: options.projectId,
    onStatus: options.onStatus
  };

  for (const id of order) {
    if (!target.has(id)) continue;
    const node = nodeOf(doc, id) as FlowNode;
    if (id !== nodeId && !wired.has(id)) continue;
    if (
      id !== nodeId &&
      options.scope !== 'downstream' &&
      ['done', 'awaiting', 'confirmed'].includes(node.status)
    ) {
      continue;
    }

    const upstreams: Record<string, FlowNode> = {};
    try {
      for (const port of portsOf(node)) {
        const edge = doc.edges.find((item) => item.to === id && item.role === port.role);
        if (!edge) {
          if (port.required) throw new Error(zh ? `请先连接${port.label.zh}输入端口` : `Connect the ${port.label.en} input first`);
          continue;
        }
        const source = nodeOf(doc, edge.from);
        if (!source?.output) {
          throw new Error(zh ? `${port.label.zh}上游还没有可用输出，请先运行上游` : `Upstream ${port.label.en} has no output yet. Run upstream first`);
        }
        if (doc.mode === 'gated' && !['done', 'confirmed'].includes(source.status)) {
          record.state = 'awaiting';
          record.waitingOn = { id: source.id, title: source.title, label: port.label[zh ? 'zh' : 'en'] };
          break;
        }
        upstreams[port.role] = source;
      }
      if (record.state === 'awaiting') break;

      bumpVersion(node);
      await executeNode(node, upstreams, ctx);
      node.runAt = nowText();
      record.executed.push(id);
      options.onProgress(clone(doc));

      if (node.status === 'awaiting' && doc.mode === 'gated') {
        record.state = 'awaiting';
        break;
      }
    } catch (err) {
      node.status = 'failed';
      node.error = errText(err);
      record.state = 'failed';
      record.error = node.error;
      break;
    }
  }

  if (record.state === 'done') {
    const pending = Array.from(target).some((id) => nodeOf(doc, id)?.status === 'awaiting');
    if (pending) record.state = 'awaiting';
  }

  options.onProgress(clone(doc));
  return record;
}

/** 确认一个待确认节点，下游才会在确认点模式放行 */
export function confirmNode(doc: FlowDoc, nodeId: string): FlowDoc {
  const zh = currentLang() === 'zh';
  const next = clone(doc);
  const node = nodeOf(next, nodeId);
  if (!node) throw new Error(zh ? '流程节点不存在，请刷新后重试' : 'Node not found. Refresh and try again.');
  if (node.status !== 'awaiting' || !node.output) {
    throw new Error(zh ? '这个节点当前没有待确认结果' : 'This node has no result to confirm right now');
  }
  if (node.type === 'image' && !(node.output as { imageUrl?: string }).imageUrl) {
    throw new Error(zh ? '这个节点没有可用图片，无法确认' : 'This node has no usable image, cannot confirm');
  }
  node.status = 'confirmed';
  node.confirmedAt = nowText();
  (node.output as FlowOutput).label = zh ? '已确认（用户）' : 'Confirmed (user)';
  return next;
}

/** 节点预览图（图片节点与视频首帧） */
export function previewOf(node: FlowNode): string {
  const data = (node.output || {}) as Record<string, unknown>;
  if (node.type === 'image') return String(data.imageUrl || node.config.image || '');
  if (node.type === 'video') {
    const frames = (data.frames || {}) as { first?: string | null };
    return String(frames.first || '');
  }
  return '';
}

/** 节点卡片尺寸：端口越多越高 */
export function nodeHeight(node: FlowNode): number {
  return 44 + portsOf(node).length * 24 + 96;
}

export const NODE_WIDTH = NODE_W;
export const NODE_TITLE = (type: FlowNode['type']) => NODE_TYPES[type].title;
