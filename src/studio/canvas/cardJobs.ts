/**
 * 卡片任务编排（P1）
 * 负责：创建任务 → 订阅进度 → 回填卡片；PPT / HTML 先由对话模型产出内容再本地导出。
 */
import { Editor, TLShapeId } from 'tldraw';
import {
  StudioJob,
  StudioModel,
  createJob,
  getJob,
  openJobStream
} from '../api/studioClient';
import { STUDIO_CARD_TYPE, StudioCardShape } from '../cards/StudioCardShape';
import { StudioCardKind, StudioCardProps } from '../cards/types';
import { Lang, translate } from '../ui/i18n';
import { currentLang } from '../ui/theme';
import { ComposerAttachment, ComposerSettings, DEFAULT_SETTINGS, attachmentContext, chatContent } from './composer';

export interface LinkedInput {
  text: string;
  imageUrl: string;
}

const SYSTEM_PROMPT =
  '你是 KBITAI 数字工作室的助理，输出直接、可执行，默认使用简体中文。';

const TEXT = {
  zh: {
    taskFailed: '任务失败',
    taskCancelled: '任务已取消',
    taskTimeout: '任务超时，请稍后在任务列表查看',
    noOutline: '模型没有返回可用的大纲',
    emptyOutline: '大纲中没有幻灯片',
    noVideoUrl: '没有拿到视频地址',
    pptExportFailed: 'PPT 导出失败',
    noHtml: '模型没有返回 HTML 内容',
    htmlPackFailed: 'HTML 打包失败',
    noRedraw: '没有拿到重绘结果',
    genFailed: '生成失败',
    redrawFailed: '局部重绘失败'
  },
  en: {
    taskFailed: 'Task failed',
    taskCancelled: 'Task cancelled',
    taskTimeout: 'Task timed out — check it in the task list later',
    noOutline: 'The model returned no usable outline',
    emptyOutline: 'The outline contains no slides',
    noVideoUrl: 'No video URL returned',
    pptExportFailed: 'PPT export failed',
    noHtml: 'The model returned no HTML content',
    htmlPackFailed: 'HTML packaging failed',
    noRedraw: 'No redraw result returned',
    genFailed: 'Generation failed',
    redrawFailed: 'Redraw failed'
  }
};

const copyOf = (lang: Lang) => TEXT[lang === 'zh' ? 'zh' : 'en'];

function updateCard(
  editor: Editor,
  shapeId: TLShapeId,
  patch: Partial<StudioCardProps>
) {
  editor.updateShape<StudioCardShape>({ id: shapeId, type: STUDIO_CARD_TYPE, props: patch });
}

/** 收集画布上与本卡片相连（箭头）或当前选中的卡片内容，作为本次生成输入 */
export function collectLinkedInput(editor: Editor, shapeId: TLShapeId): LinkedInput {
  const sources = new Set<TLShapeId>();

  editor.getSelectedShapeIds().forEach((id) => {
    if (id !== shapeId) sources.add(id);
  });

  editor.getBindingsInvolvingShape(shapeId, 'arrow').forEach((binding) => {
    const arrowId = binding.fromId;
    editor.getBindingsFromShape(arrowId, 'arrow').forEach((other) => {
      if (other.toId !== shapeId) sources.add(other.toId);
    });
  });

  const result: LinkedInput = { text: '', imageUrl: '' };
  sources.forEach((id) => {
    const shape = editor.getShape(id);
    if (!shape || shape.type !== STUDIO_CARD_TYPE) return;
    const props = shape.props as unknown as StudioCardProps;
    if (!result.text && props.text) result.text = props.text;
    if (!result.imageUrl && props.imagesJson) {
      try {
        const images = JSON.parse(props.imagesJson);
        if (Array.isArray(images) && images[0]?.url) result.imageUrl = images[0].url;
      } catch {
        /* 忽略解析失败的旧数据 */
      }
    }
  });
  return result;
}

/** 等待任务结束：SSE 为主，轮询兜底 */
function waitJob(jobId: string): Promise<StudioJob> {
  const s = copyOf(currentLang());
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
      if (job.status === 'failed') reject(new Error(job.error?.message || s.taskFailed));
      else if (job.status === 'cancelled') reject(new Error(job.error?.message || s.taskCancelled));
      else resolve(job);
    };

    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(s.taskTimeout));
    }, 15 * 60 * 1000);

    unsubscribe = openJobStream(jobId, {
      onDone: (job) => finish(job as StudioJob),
      onFailed: (job) => finish(job as StudioJob)
    });

    poller = setInterval(async () => {
      if (settled) return;
      try {
        const job = await getJob(jobId);
        if (job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled') finish(job);
      } catch {
        /* 轮询失败继续等待 */
      }
    }, 5000);
  });
}

function parseSlides(text: string): Array<{ title: string; bullets: string[] }> {
  const s = copyOf(currentLang());
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error(s.noOutline);
  const data = JSON.parse(text.slice(start, end + 1));
  const slides = Array.isArray(data.slides) ? data.slides : [];
  if (slides.length === 0) throw new Error(s.emptyOutline);
  return slides.map((slide: any) => ({
    title: String(slide?.title || ''),
    bullets: (Array.isArray(slide?.bullets) ? slide.bullets : []).map((item: unknown) => String(item))
  }));
}

function stripCodeFence(text: string): string {
  return String(text || '')
    .replace(/^```[a-zA-Z]*\s*/, '')
    .replace(/```\s*$/, '')
    .trim();
}

export interface RunCardParams {
  editor: Editor;
  shapeId: TLShapeId;
  kind: StudioCardKind;
  prompt: string;
  providerKey: string;
  model: StudioModel | null;
  linked: LinkedInput;
  lang: Lang;
  projectId?: number | null;
  /** 对话栏附件（图片作参考图 / 文本并入提示词 / 文档已入库） */
  attachments?: ComposerAttachment[];
  /** 对话栏参数（尺寸、张数、比例、时长、温度、知识库开关） */
  settings?: ComposerSettings;
  /** 任务创建后回传 jobId，供界面的"停止"使用 */
  onJobStart?: (jobId: string) => void;
  /** 任务结束（成功或失败）回调，用于复位运行状态 */
  onJobEnd?: () => void;
  /** 变体分叉：填了就归到同一变体组，方便并排对比 */
  parentJobId?: string;
}

export async function runCardJob(params: RunCardParams): Promise<void> {
  const {
    editor,
    shapeId,
    kind,
    prompt,
    providerKey,
    model,
    linked,
    lang,
    projectId,
    attachments = [],
    settings = DEFAULT_SETTINGS,
    onJobStart,
    onJobEnd,
    parentJobId
  } = params;

  const s = copyOf(lang);
  const fail = (message: string) => updateCard(editor, shapeId, { status: 'failed', error: message });
  const succeed = (patch: Partial<StudioCardProps>) =>
    updateCard(editor, shapeId, { status: 'succeeded', ...patch });
  const startJob = async (payload: Parameters<typeof createJob>[0]) => {
    const res = await createJob(payload);
    updateCard(editor, shapeId, { jobId: res.jobId });
    onJobStart?.(res.jobId);
    // B-07：在 meta 记录后端事实引用（不新增 shape props，兼容旧快照）
    try {
      const shape = editor.getShape(shapeId);
      editor.updateShape({
        id: shapeId,
        type: 'studio-card',
        meta: { ...((shape?.meta as Record<string, unknown>) || {}), studioRef: { type: 'job', id: res.jobId } }
      } as any);
    } catch { /* meta 写入失败不影响任务 */ }
    return res;
  };

  if (!model) return fail(translate(lang, 'needModel'));
  const required = kind === 'chat' || kind === 'ppt' || kind === 'html' ? 'chat' : kind;
  if (!model.capabilities.includes(required as never)) {
    return fail(translate(lang, 'noCapability'));
  }

  const contextText = linked.text ? `\n\n参考内容：\n${linked.text.slice(0, 6000)}` : '';
  // 附件：文本类并入提示词，图片类走参考图 / 识图，文档类已在知识库里自动检索
  const attached = attachmentContext(attachments);
  const attachText = attached.text ? `\n\n${attached.text}` : '';
  const vision = Array.isArray(model?.capabilities) && (model.capabilities as string[]).includes('vision');
  const useKnowledge = settings.useKnowledge || attached.docNames.length > 0;
  // 参考图：附件里的图全部带上，连线的底图排在最后兜底
  const referenceImages = attached.imageUrls.length > 0
    ? attached.imageUrls
    : linked.imageUrl
      ? [linked.imageUrl]
      : [];
  const primaryImage = referenceImages[0] || undefined;
  const references = referenceImages.length
    ? referenceImages.map((url) => ({ url, role: 'structure' as const }))
    : undefined;
  // 视频通道只吃一张首帧，这里如实说明；图片通道由后端按能力自动分配直传或转文字
  const videoImageNote = referenceImages.length > 1 ? '\n\n（视频仅采用第一张作为首帧）' : '';

  try {
    if (kind === 'chat') {
      const { jobId } = await startJob({
        type: 'chat',
        providerKey,
        model: model.id,
        input: {
          projectId: projectId || undefined,
          useKnowledge,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: chatContent(prompt + contextText + attachText, attached.imageUrls, vision) }
          ],
          temperature: settings.temperature,
          maxTokens: 2048
        }
      });
      const job = await waitJob(jobId);
      succeed({ text: job.output?.text || '' });
      return;
    }

    if (kind === 'image') {
      const { jobId } = await startJob({
        type: 'image',
        providerKey,
        model: model.id,
        input: {
          projectId: projectId || undefined,
          useKnowledge,
          // 变体分叉：后端会把它归到同一变体组，对比面板才有第二张可比
          parentJobId: parentJobId || undefined,
          useDesignLanguage: projectId ? true : undefined,
          useReferenceAssets: projectId ? true : undefined,
          prompt: prompt + contextText + attachText,
          size: settings.size === 'auto' ? undefined : settings.size,
          // 有底图时：尺寸交给后端按底图宽高比选，并锁住轮廓只看材质光影
          controlStrength: primaryImage ? settings.controlStrength : undefined,
          references,
          n: settings.n,
          imageUrl: primaryImage
        }
      });
      const job = await waitJob(jobId);
      succeed({ imagesJson: JSON.stringify(job.output?.images || []) });
      return;
    }

    if (kind === 'video') {
      const { jobId } = await startJob({
        type: 'video',
        providerKey,
        model: model.id,
        input: {
          projectId: projectId || undefined,
          useKnowledge,
          prompt: prompt + contextText + attachText + videoImageNote,
          imageUrl: primaryImage,
          aspectRatio: settings.aspectRatio,
          durationSeconds: settings.durationSeconds
        }
      });
      const job = await waitJob(jobId);
      const videoUrl = job.output?.videos?.[0]?.url || '';
      if (!videoUrl) throw new Error(s.noVideoUrl);
      succeed({ videoUrl });
      return;
    }

    if (kind === 'ppt') {
      const { jobId } = await startJob({
        type: 'chat',
        providerKey,
        model: model.id,
        input: {
          projectId: projectId || undefined,
          useKnowledge,
          knowledgeProfile: 'ppt',
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            {
              role: 'user',
              content: `请为主题「${prompt}」编写演示大纲${contextText}${attachText}\n只返回 JSON，不要解释：{"slides":[{"title":"页标题","bullets":["要点1","要点2"]}]}，页数不限，按内容需要组织。`
            }
          ],
          temperature: settings.temperature,
          maxTokens: 2048,
          jsonMode: true
        }
      });
      const outline = await waitJob(jobId);
      const slides = parseSlides(outline.output?.text || '');
      updateCard(editor, shapeId, { text: translate(lang, 'outlineReady', { n: slides.length }) });

      const ppt = await startJob({
        type: 'ppt',
        providerKey: 'local',
        model: 'local',
        input: { title: prompt, slides }
      });
      const result = await waitJob(ppt.jobId);
      const fileUrl = result.output?.files?.[0]?.url || '';
      if (!fileUrl) throw new Error(s.pptExportFailed);
      succeed({ fileUrl, text: lang === 'zh' ? `共 ${slides.length} 页` : `${slides.length} slides` });
      return;
    }

    // html
    const { jobId } = await startJob({
      type: 'chat',
      providerKey,
      model: model.id,
      input: {
        projectId: projectId || undefined,
        useKnowledge,
        knowledgeProfile: 'html',
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: `请输出一个完整的单文件 HTML 页面，主题：${prompt}${contextText}${attachText}\n要求：内联 CSS、可直接打开、不要外部依赖；只输出 HTML 代码。`
          }
        ],
        temperature: settings.temperature,
        maxTokens: 4096
      }
    });
    const page = await waitJob(jobId);
    const content = stripCodeFence(page.output?.text || '');
    if (!content) throw new Error(s.noHtml);
    updateCard(editor, shapeId, { text: translate(lang, 'pageReady') });

    const html = await startJob({
      type: 'html',
      providerKey: 'local',
      model: 'local',
      input: { title: prompt, content }
    });
    const result = await waitJob(html.jobId);
    const fileUrl = result.output?.files?.[0]?.url || '';
    if (!fileUrl) throw new Error(s.htmlPackFailed);
    succeed({ fileUrl });
  } catch (err: any) {
    fail(err?.message || s.genFailed);
  } finally {
    onJobEnd?.();
  }
}

export interface RunRedrawParams {
  editor: Editor;
  shapeId: TLShapeId;
  /** 原图地址：后端按框选区域裁剪、重画、再贴回这张图 */
  baseImageUrl: string;
  region: { x: number; y: number; w: number; h: number };
  prompt: string;
  providerKey: string;
  model: StudioModel | null;
  lang: Lang;
  projectId?: number | null;
  onJobStart?: (jobId: string) => void;
  onJobEnd?: () => void;
}

/**
 * 局部重绘：只重画框选那一块，其余像素保持原样。
 * 不需要模型支持蒙版——后端裁出那块当参考图，生成后缩放贴回并羽化过渡。
 */
export async function runRedrawJob(params: RunRedrawParams): Promise<void> {
  const { editor, shapeId, baseImageUrl, region, prompt, providerKey, model, lang, projectId, onJobStart, onJobEnd } = params;
  const s = copyOf(lang);
  const fail = (message: string) => updateCard(editor, shapeId, { status: 'failed', error: message });

  if (!model) return fail(translate(lang, 'needModel'));
  if (!(model.capabilities as string[]).includes('image')) return fail(translate(lang, 'noCapability'));

  try {
    const res = await createJob({
      type: 'redraw',
      providerKey,
      model: model.id,
      input: {
        projectId: projectId || undefined,
        prompt,
        region,
        baseImageUrl
      }
    });
    updateCard(editor, shapeId, { jobId: res.jobId });
    onJobStart?.(res.jobId);

    const job = await waitJob(res.jobId);
    const url = job.output?.images?.[0]?.url || '';
    if (!url) throw new Error(s.noRedraw);
    updateCard(editor, shapeId, { status: 'succeeded', imagesJson: JSON.stringify([{ url }]), text: prompt });
  } catch (err: any) {
    fail(err?.message || s.redrawFailed);
  } finally {
    onJobEnd?.();
  }
}
