/**
 * 对话栏附件与参数（纯逻辑，无 UI）
 *
 * 附件三类：
 * - image：上传到可复用资产目录，拿到公网地址（参考图 / 识图）
 * - text ：纯文本类直接读全文，拼进本次提示词
 * - doc  ：PDF / Word / PPT / Excel 交给后端解析入库，提问时自动检索
 */
import { uploadImageAsset, uploadKnowledgeFile } from '../api/studioClient';
import { currentLang } from '../ui/theme';

export type AttachmentKind = 'image' | 'text' | 'doc';

export interface ComposerAttachment {
  id: string;
  name: string;
  kind: AttachmentKind;
  size: number;
  state: 'uploading' | 'ready' | 'error';
  url?: string;
  text?: string;
  sourceId?: number;
  error?: string;
}

export interface ComposerSettings {
  /** 出图尺寸（能力矩阵会自动收边） */
  size: string;
  /** 出图张数 */
  n: number;
  /** 草图遵循强度（0-100）：0-30 保结构、31-70 平衡、71-100 允许改形；仅在有底图时生效 */
  controlStrength: number;
  /** 出片比例 */
  aspectRatio: string;
  /** 出片时长（秒） */
  durationSeconds: number;
  /** 文本类任务温度 */
  temperature: number;
  /** 是否注入项目知识库与技能 */
  useKnowledge: boolean;
}

export const MAX_ATTACHMENTS = 6;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_TEXT_CHARS = 8000;

export const DEFAULT_SETTINGS: ComposerSettings = {
  size: 'auto',
  n: 1,
  controlStrength: 25,
  aspectRatio: '16:9',
  durationSeconds: 4,
  temperature: 0.7,
  useKnowledge: true
};

/** 出图画幅：auto = 跟随底图真实比例；其余是画幅档，后端按模型能力换算成像素尺寸 */
export const IMAGE_SIZES = ['auto', '1:1', '4:3', '3:4', '16:9', '9:16'];
export const IMAGE_COUNTS = [1, 2, 3, 4];
export const ASPECT_RATIOS = ['16:9', '9:16', '1:1'];
export const DURATIONS = [4, 8, 12];
export const TEMPERATURES = [0.2, 0.7, 1];

/** 草图遵循强度：0-100 分三档，与后端 promptCompiler 的档位阈值一致 */
export function controlTier(value: number): 'strict' | 'balanced' | 'loose' {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 30) return 'strict';
  return n <= 70 ? 'balanced' : 'loose';
}

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp)$/i;
const TEXT_EXT = /\.(txt|md|markdown|csv|json|html?|xml|ya?ml|ts|tsx|js|jsx|css|scss|py|java|sql)$/i;
const DOC_EXT = /\.(pdf|docx?|pptx?|xlsx?)$/i;

const SETTINGS_KEY = 'studio-composer-settings';

const TEXT = {
  zh: {
    readFailed: '读取文件失败',
    untitled: '未命名',
    visionIgnored: '（用户附了 {n} 张图片，但当前模型不支持识图，已忽略）'
  },
  en: {
    readFailed: 'Failed to read the file',
    untitled: 'Untitled',
    visionIgnored: '(The user attached {n} image(s) but this model does not support vision, so they were ignored)'
  }
};

const copy = () => TEXT[currentLang() === 'zh' ? 'zh' : 'en'];

export function attachmentKindOf(file: File): AttachmentKind | null {
  const type = String(file.type || '');
  const name = String(file.name || '');
  if (type.startsWith('image/') || IMAGE_EXT.test(name)) return 'image';
  if (TEXT_EXT.test(name) || type.startsWith('text/')) return 'text';
  if (DOC_EXT.test(name)) return 'doc';
  return null;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(copy().readFailed));
    reader.readAsDataURL(file);
  });
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(copy().readFailed));
    reader.readAsText(file);
  });
}

/** 单个附件预处理：出错不抛异常，回传 error 态供界面提示 */
export async function prepareAttachment(file: File, projectId?: number | null): Promise<ComposerAttachment> {
  const base: ComposerAttachment = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: file.name || copy().untitled,
    kind: 'text',
    size: file.size || 0,
    state: 'uploading'
  };
  const kind = attachmentKindOf(file);
  if (!kind) return { ...base, state: 'error', error: 'UNSUPPORTED' };

  try {
    if (kind === 'image') {
      if (file.size > MAX_IMAGE_BYTES) return { ...base, kind, state: 'error', error: 'TOO_LARGE' };
      const dataUrl = await readAsDataUrl(file);
      const url = await uploadImageAsset(dataUrl);
      if (!url) return { ...base, kind, state: 'error', error: 'EMPTY_URL' };
      return { ...base, kind, state: 'ready', url };
    }
    if (kind === 'text') {
      const text = await readAsText(file);
      return { ...base, kind, state: 'ready', text: text.slice(0, MAX_TEXT_CHARS) };
    }
    const result = await uploadKnowledgeFile(file, projectId);
    return { ...base, kind, state: 'ready', sourceId: result?.id };
  } catch (err: any) {
    return { ...base, kind, state: 'error', error: err?.message || 'FAILED' };
  }
}

export interface AttachmentContext {
  /** 图片公网地址（识图 / 参考图） */
  imageUrls: string[];
  /** 纯文本附件全文 */
  text: string;
  /** 已入库的文档名（用于提示） */
  docNames: string[];
}

export function attachmentContext(list: ComposerAttachment[]): AttachmentContext {
  const zh = currentLang() === 'zh';
  const ready = (list || []).filter((item) => item.state === 'ready');
  const imageUrls = ready.filter((item) => item.kind === 'image' && item.url).map((item) => String(item.url));
  const text = ready
    .filter((item) => item.kind === 'text' && item.text)
    .map((item) => (zh ? `【附件：${item.name}】\n${item.text}` : `[Attachment: ${item.name}]\n${item.text}`))
    .join('\n\n');
  const docNames = ready.filter((item) => item.kind === 'doc').map((item) => item.name);
  return { imageUrls, text, docNames };
}

/** 对话消息体：有图且模型支持识图时走多模态，否则退回纯文本并注明 */
export function chatContent(text: string, imageUrls: string[], vision: boolean) {
  if (!imageUrls || imageUrls.length === 0) return text;
  if (!vision) {
    return `${text}\n\n${copy().visionIgnored.replace('{n}', String(imageUrls.length))}`;
  }
  return [
    { type: 'text', text },
    ...imageUrls.map((url) => ({ type: 'image_url', image_url: { url } }))
  ];
}

export function loadSettings(): ComposerSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    const merged: ComposerSettings = { ...DEFAULT_SETTINGS, ...parsed };
    // 老版本存的是像素尺寸（如 1024x1024），已不在画幅清单里，回落到跟随底图
    if (!IMAGE_SIZES.includes(merged.size)) merged.size = DEFAULT_SETTINGS.size;
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: ComposerSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* 隐私模式下忽略 */
  }
}
