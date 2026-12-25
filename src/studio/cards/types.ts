/**
 * 画布卡片类型定义（P1）
 * 五类卡片共用一套数据结构，props 全部使用字符串/数字，便于快照序列化。
 */
import { currentLang } from '../ui/theme';

export type StudioCardKind = 'chat' | 'image' | 'video' | 'ppt' | 'html' | 'audio';
export type StudioCardStatus = 'running' | 'succeeded' | 'failed';

export interface StudioCardImage {
  url?: string | null;
  b64?: string | null;
}

export interface StudioCardProps {
  w: number;
  h: number;
  kind: string;
  title: string;
  prompt: string;
  status: string;
  text: string;
  imagesJson: string;
  videoUrl: string;
  fileUrl: string;
  jobId: string;
  error: string;
}

export interface StudioCardData {
  kind: StudioCardKind;
  title: string;
  prompt: string;
  status: StudioCardStatus;
  text?: string;
  images?: StudioCardImage[];
  videoUrl?: string;
  fileUrl?: string;
  jobId?: string;
  error?: string;
  /** B-07：卡片事实引用（写入 shape.meta.studioRef）与形状 ID */
  ref?: { type: 'job' | 'task' | 'deliverable' | 'task_run'; id: string } | null;
  shapeId?: string;
}

export const CARD_SIZES: Record<StudioCardKind, { w: number; h: number }> = {
  chat: { w: 380, h: 320 },
  image: { w: 380, h: 340 },
  video: { w: 420, h: 360 },
  ppt: { w: 380, h: 300 },
  html: { w: 380, h: 300 },
  audio: { w: 380, h: 230 }
};

export const CARD_LABELS: Record<StudioCardKind, string> = {
  chat: '对话',
  image: '图片',
  video: '视频',
  ppt: 'PPT',
  html: 'HTML',
  audio: '音频'
};

const CARD_LABELS_EN: Record<StudioCardKind, string> = {
  chat: 'Chat',
  image: 'Image',
  video: 'Video',
  ppt: 'PPT',
  html: 'HTML',
  audio: 'Audio'
};

/** 新建卡片时的完整 props（避免依赖 tldraw 的默认值合并） */
export function createCardProps(kind: StudioCardKind, prompt: string, title?: string): StudioCardProps {
  const size = CARD_SIZES[kind];
  return {
    w: size.w,
    h: size.h,
    kind,
    title: title || (currentLang() === 'zh' ? CARD_LABELS : CARD_LABELS_EN)[kind],
    prompt,
    status: 'running',
    text: '',
    imagesJson: '',
    videoUrl: '',
    fileUrl: '',
    jobId: '',
    error: ''
  };
}

export function toCardData(props: StudioCardProps): StudioCardData {
  let images: StudioCardImage[] = [];
  if (props.imagesJson) {
    try {
      images = JSON.parse(props.imagesJson);
    } catch {
      images = [];
    }
  }
  return {
    kind: (props.kind || 'chat') as StudioCardKind,
    title: props.title,
    prompt: props.prompt,
    status: (props.status || 'running') as StudioCardStatus,
    text: props.text,
    images,
    videoUrl: props.videoUrl,
    fileUrl: props.fileUrl,
    jobId: props.jobId,
    error: props.error
  };
}

declare module '@tldraw/tlschema' {
  export interface TLGlobalShapePropsMap {
    'studio-card': StudioCardProps;
  }
}
