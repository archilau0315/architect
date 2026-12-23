/**
 * 能力矩阵（改造方案 E2.1 · 单一真值源）
 *
 * 数据只有一份：`capability.matrix.json`，后端 `backend/providers/capability.js` 读同一个文件。
 * 约定：`getCapability()` 返回 null 表示矩阵里没有这个模型 —— 调用方必须**维持现状**，
 *      不能因为查不到就禁用控件，否则会误伤用户自定义的 OpenAI 兼容模型。
 *      UI 只用这里的结论去启用/禁用**已有**控件，不新增控件版式。
 */
import matrix from './capability.matrix.json';

export type TaskKind = 'chat' | 'image' | 'video';
export type Resolution = '1K' | '2K' | '4K' | '720P' | '1080P';

export interface ImageCapability {
  /** 当前适配器真正能直传的参考图张数，0 = 不支持 */
  multiRef: number;
  /** 是否支持真蒙版局部重绘 */
  mask: boolean;
  /** 是否接受 0-100 控制强度语义（由 promptCompiler 翻译，不依赖上游参数） */
  controlAxis: boolean;
  /** 可选尺寸；null = 不限制，保持现有选项 */
  sizes: string[] | null;
  /** 可选画幅；null = 不限制 */
  aspectRatios: string[] | null;
  /** 单次最多张数；null = 不限制 */
  maxN: number | null;
  maxResolution: Resolution | null;
}

export interface VideoCapability {
  modes: Array<'text' | 'keyframe'>;
  seconds: number[] | null;
  aspectRatios: string[] | null;
  maxResolution: Resolution | null;
}

export interface ModelCapability {
  provider: string;
  model: string;
  tasks: TaskKind[];
  image: ImageCapability | null;
  video: VideoCapability | null;
  notes: string | null;
}

interface RawImage {
  multiRef?: number;
  mask?: boolean;
  controlAxis?: boolean;
  sizes?: string[] | null;
  aspectRatios?: string[] | null;
  maxN?: number | null;
  maxResolution?: Resolution | null;
}

interface RawModel {
  provider: string;
  model: string;
  tasks: TaskKind[];
  image?: RawImage;
  video?: Partial<VideoCapability>;
  notes?: string;
}

export const MATRIX_VERSION: string = matrix.version;

const MODELS = matrix.models as RawModel[];
const PROTOCOLS = matrix.protocols as Record<string, { image?: RawImage }>;

/** 查模型能力；未声明返回 null（= 无信息，别据此禁用） */
export function getCapability(provider: string, model?: string | null): ModelCapability | null {
  const providerKey = String(provider || '').trim();
  const modelId = String(model || '').trim();
  if (!providerKey || !modelId) return null;

  const raw = MODELS.find((item) => item.provider === providerKey && item.model === modelId);
  if (!raw) return null;

  const fallback = PROTOCOLS[providerKey]?.image || PROTOCOLS.unknown?.image || {};
  const merged: RawImage = { ...fallback, ...(raw.image || {}) };

  return {
    provider: raw.provider,
    model: raw.model,
    tasks: raw.tasks,
    image: raw.image
      ? {
          multiRef: Number(merged.multiRef) || 0,
          mask: Boolean(merged.mask),
          controlAxis: Boolean(merged.controlAxis),
          sizes: merged.sizes ?? null,
          aspectRatios: merged.aspectRatios ?? null,
          maxN: merged.maxN ?? null,
          maxResolution: merged.maxResolution ?? null
        }
      : null,
    video: raw.video
      ? {
          modes: raw.video.modes || ['text'],
          seconds: raw.video.seconds ?? null,
          aspectRatios: raw.video.aspectRatios ?? null,
          maxResolution: raw.video.maxResolution ?? null
        }
      : null,
    notes: raw.notes || null
  };
}

/** 是否具备某类任务能力；矩阵无信息时返回 true，保持现有行为 */
export function supports(provider: string, model: string | null | undefined, task: TaskKind): boolean {
  const capability = getCapability(provider, model);
  if (!capability) return true;
  return capability.tasks.includes(task);
}

/** 参考图直传张数；-1 = 矩阵无信息，调用方维持现状 */
export function referenceLimit(provider: string, model?: string | null): number {
  const capability = getCapability(provider, model);
  return capability?.image ? capability.image.multiRef : -1;
}

/**
 * 蒙版能力校验：不支持时前端应直接禁用「局部重绘」入口。
 * unknown = 矩阵无信息，保持现状，由后端适配器最终裁决。
 */
export function checkMask(
  provider: string,
  model?: string | null
): { supported: boolean; unknown: boolean; reason: string } {
  const capability = getCapability(provider, model);
  if (!capability || !capability.image) return { supported: true, unknown: true, reason: '' };
  if (capability.image.mask) return { supported: true, unknown: false, reason: '' };
  return {
    supported: false,
    unknown: false,
    reason: `${model} 不支持蒙版局部重绘，请改用支持蒙版的模型（如 gpt-image-1）`
  };
}

export interface ImageRequestInput {
  n?: number | null;
  size?: string | null;
  aspectRatio?: string | null;
}

export interface ImageRequestPatch {
  n?: number;
  size?: string;
  aspectRatio?: string;
  /** 被自动纠正的项，中文说明，可直接展示给用户 */
  adjustments: string[];
}

/**
 * 把请求参数收进该模型真正支持的范围内。
 * 只返回需要覆盖的字段，空对象表示原样可用。
 */
export function clampImageRequest(
  provider: string,
  model: string | null | undefined,
  request: ImageRequestInput
): ImageRequestPatch {
  const image = getCapability(provider, model)?.image;
  if (!image) return { adjustments: [] };

  const patch: ImageRequestPatch = { adjustments: [] };

  const n = Number(request.n);
  if (image.maxN != null && Number.isFinite(n) && n > image.maxN) {
    patch.n = image.maxN;
    patch.adjustments.push(`单次最多 ${image.maxN} 张，已调整`);
  }

  const size = String(request.size || '').trim();
  if (size && image.sizes && image.sizes.length > 0 && !image.sizes.includes(size)) {
    patch.size = image.sizes[0];
    patch.adjustments.push(`该模型不支持 ${size}，已改用 ${image.sizes[0]}`);
  }

  const ratio = String(request.aspectRatio || '').trim();
  if (ratio && image.aspectRatios && image.aspectRatios.length > 0 && !image.aspectRatios.includes(ratio)) {
    patch.aspectRatio = image.aspectRatios[0];
    patch.adjustments.push(`该模型不支持画幅 ${ratio}，已改用 ${image.aspectRatios[0]}`);
  }

  return patch;
}
