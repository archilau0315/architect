import capabilitiesConfig from '../config/video_capabilities.json';

/**
 * 视频模型能力适配层（P0 4.1）
 * 唯一事实来源：config/video_capabilities.json
 * 前端控件、请求构造与后端校验都必须经过这里，禁止在业务代码里另写一份比例/时长表。
 */

export interface VideoEngineFeatures {
  text_to_video: boolean;
  image_to_video: boolean;
  multi_image: boolean;
  first_last_frame: boolean;
  reference_video: boolean;
}

export interface VideoEngineCapability {
  label: string;
  desc: string;
  gateway_model: string;
  remote_model: string;
  ratios: string[];
  durations: number[];
  resolutions: string[];
  max_images: number;
  max_reference_videos: number;
  features: VideoEngineFeatures;
  billing?: { estimated_output_tokens?: number };
}

export interface VideoEngineOption {
  id: string;
  label: string;
  desc: string;
  supportedRatios: string[];
  duration: string;
  supportsVideoUpload: boolean;
  isFrozen: boolean;
}

const config = capabilitiesConfig as unknown as {
  default_engine: string;
  multi_image_ratios: string[];
  engines: Record<string, VideoEngineCapability>;
};

export class VideoCapabilityError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'VideoCapabilityError';
    this.code = code;
  }
}

export const getDefaultVideoEngine = (): string => config.default_engine;

export const getMultiImageRatios = (): string[] => config.multi_image_ratios || ['16:9'];

export const getVideoEngineEntries = (): Array<[string, VideoEngineCapability]> =>
  Object.entries(config.engines);

/** 把数值时长格式化成界面沿用的 "5s / 10s" 形式，保持现有 UI 不变 */
const formatDuration = (durations: number[]): string =>
  durations.map((d) => `${d}s`).join(' / ');

/** 生成与旧接口完全一致的引擎列表结构，避免改动 UI */
export const listVideoEngines = (assetCount: number): VideoEngineOption[] =>
  getVideoEngineEntries().map(([id, cap]) => ({
    id,
    label: cap.label || id,
    desc: cap.desc,
    supportedRatios: assetCount >= 2 ? getMultiImageRatios() : cap.ratios,
    duration: formatDuration(cap.durations),
    supportsVideoUpload: cap.max_reference_videos > 0 || cap.features.reference_video,
    isFrozen: false,
  }));

/** 同时接受引擎 ID 和远端模型 ID，兼容现有调用方式 */
export const resolveVideoCapability = (
  modelOrEngineId?: string
): { engineId: string; capability: VideoEngineCapability } | null => {
  if (!modelOrEngineId) return null;
  if (config.engines[modelOrEngineId]) {
    return { engineId: modelOrEngineId, capability: config.engines[modelOrEngineId] };
  }
  const hit = getVideoEngineEntries().find(([, cap]) => cap.remote_model === modelOrEngineId);
  return hit ? { engineId: hit[0], capability: hit[1] } : null;
};

export interface VideoRequestInput {
  aspectRatio: string;
  duration: number;
  resolution: string;
  assetCount: number;
}

export interface VideoRequestValidated {
  ratio: string;
  duration: number;
  resolution: string;
}

/**
 * 提交前校验：不支持就明确报错，不再静默改成 16:9。
 * 返回规范化后的参数，供请求体直接使用。
 */
export const validateVideoRequest = (
  capability: VideoEngineCapability,
  input: VideoRequestInput
): VideoRequestValidated => {
  const allowedRatios = input.assetCount >= 2 ? getMultiImageRatios() : capability.ratios;
  if (!allowedRatios.includes(input.aspectRatio)) {
    throw new VideoCapabilityError(
      'VIDEO_RATIO_UNSUPPORTED',
      `当前模型不支持 ${input.aspectRatio} 比例，可选：${allowedRatios.join(' / ')}。This model does not support ${input.aspectRatio}.`
    );
  }

  const duration = Number(input.duration);
  if (!capability.durations.includes(duration)) {
    throw new VideoCapabilityError(
      'VIDEO_DURATION_UNSUPPORTED',
      `当前模型不支持 ${input.duration}s 时长，可选：${capability.durations.join(' / ')}s。This model does not support ${input.duration}s.`
    );
  }

  if (!capability.resolutions.includes(input.resolution)) {
    throw new VideoCapabilityError(
      'VIDEO_RESOLUTION_UNSUPPORTED',
      `当前模型不支持 ${input.resolution} 分辨率，可选：${capability.resolutions.join(' / ')}。This model does not support ${input.resolution}.`
    );
  }

  return { ratio: input.aspectRatio, duration, resolution: input.resolution };
};
