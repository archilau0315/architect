/**
 * 统一模型注册表（P1-1）
 *
 * 作用：把「UI 内部别名 → 上游真实模型」的映射集中到一处。
 * 付费版三个服务（apiService / chatService / geminiCore）共用 KBIT_MODEL_MAPPING，
 * 魔法学校（Agnes 通道）的模型与能力参数使用 MAGIC_SCHOOL_MODELS。
 *
 * 约束：改模型只改这里，不再分别修改三个服务文件。
 */

export type ModelCapability = 'chat' | 'image' | 'video';

/** UI 内部别名 → 付费版上游真实模型 ID */
export const KBIT_MODEL_MAPPING: Record<string, string> = {
  'KbitAi-Pro': 'gemini-3-pro-preview',
  'KbitAi-Flash': 'gemini-3-flash-preview',
  'KbitAi-Image': 'gemini-3.1-flash-image-preview',
  'KbitAi-Lite': 'gemini-1.5-flash',
};

/** 解析内部别名；未命中则原样返回，最后回落到 fallback */
export const resolveModelId = (modelId?: string | null, fallback = ''): string =>
  (modelId && KBIT_MODEL_MAPPING[modelId]) || modelId || fallback;

export interface MagicSchoolModel {
  /** UI 展示用别名，界面文案不直接暴露上游模型名 */
  alias: string;
  /** 上游真实模型 ID */
  model: string;
  capability: ModelCapability;
  /** 对话是否支持流式（未验证的能力不展示） */
  streaming?: boolean;
  /** 图片可选尺寸 */
  sizes?: string[];
  /** 视频固定分辨率 */
  size?: string;
  /** 视频可选时长（秒） */
  seconds?: number[];
  /** 视频可选画幅；keyframe 模式不使用该字段 */
  aspectRatios?: string[];
  /** 视频输入模式 */
  modes?: Array<'text' | 'keyframe'>;
}

/** 魔法学校（Agnes 试用通道）模型清单 */
export const MAGIC_SCHOOL_MODELS: Record<'chat' | 'chatPro' | 'image' | 'video', MagicSchoolModel> = {
  chat: {
    alias: 'Mage-Chat',
    model: 'agnes-3.0-flash',
    capability: 'chat',
    streaming: true,
  },
  chatPro: {
    alias: 'Mage-Chat-Pro',
    model: 'agnes-3.0-pro',
    capability: 'chat',
    streaming: true,
  },
  image: {
    alias: 'Mage-Image',
    // 线上走 apihub.agnes-ai.cn，该域名下没有 2.5，2.1 为当前可用出图模型
    model: 'agnes-image-2.1-flash',
    capability: 'image',
    sizes: ['auto', '1:1', '4:3', '3:4', '16:9', '9:16'],
  },
  video: {
    alias: 'Mage-Video',
    model: 'agnes-video-2.5-flash',
    capability: 'video',
    size: '720P',
    seconds: [4, 5],
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    modes: ['text', 'keyframe'],
  },
};

/**
 * 首尾帧模式的已知上游约束（已实测）：
 * 1. 必须传 first_frame / last_frame，至少一个；
 * 2. 不能传 aspect_ratio，画幅跟随输入图片；
 * 3. 入参字段名为 first_frame / last_frame。
 */
export const MAGIC_SCHOOL_VIDEO_KEYFRAME_RULE = {
  frameFields: ['first_frame', 'last_frame'] as const,
  ignoresAspectRatio: true,
  requireAtLeastOneFrame: true,
} as const;
