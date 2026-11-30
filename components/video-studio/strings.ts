/**
 * 视频工作室文案（中英双语，P2）
 * 只覆盖新工作室用到的文案，避免污染全局 i18n 词表。
 */
export type StudioLanguage = 'zh-CN' | 'en';

export interface StudioStrings {
  title: string;
  back: string;
  params: string;
  more: string;
  exitStudio: string;
  emptyTitle: string;
  emptyHint: string;
  example: string;
  promptPlaceholder: string;
  promptRequired: string;
  attach: string;
  generate: string;
  generating: string;
  queued: string;
  retry: string;
  cancel: string;
  download: string;
  regenerate: string;
  failed: string;
  timeout: string;
  quotaExceeded: string;
  quotaLeft: (s: number) => string;
  quotaUnlimited: string;
  loginRequired: string;
  modeText: string;
  modeKeyframe: string;
  keyframeHint: string;
  firstFrame: string;
  lastFrame: string;
  clearFrame: string;
  aspectRatio: string;
  seconds: (s: number) => string;
  resolution: string;
  model: string;
  history: string;
  historyEmpty: string;
  closeDrawer: string;
  frameTooLarge: string;
  frameTypeInvalid: string;
  saveToCanvas: string;
  saving: string;
  saved: string;
  saveFailed: string;
  openCanvas: string;
  errQueueFull: string;
  errRateLimited: string;
  errBusy: string;
  errTimeout: string;
  errAuth: string;
  errFrameRequired: string;
  errNetwork: string;
  errGeneric: string;
}

const zh: StudioStrings = {
  title: '视频工作室',
  back: '返回',
  params: '参数',
  more: '更多',
  exitStudio: '退出工作室',
  emptyTitle: '描述你想生成的画面',
  emptyHint: '输入一句话，Agnes 会把它变成 4–5 秒的短视频',
  example: '例如：清晨的混凝土庭院，镜头缓慢推进，光影流动',
  promptPlaceholder: '描述你想生成的画面…',
  promptRequired: '请先输入画面描述',
  attach: '添加首尾帧',
  generate: '生成视频',
  generating: '生成中',
  queued: '排队中',
  retry: '重试',
  cancel: '取消',
  download: '下载',
  regenerate: '重新生成',
  failed: '生成失败',
  timeout: '生成超时',
  quotaExceeded: '今日视频额度已用完',
  quotaLeft: (s) => `今日剩余 ${s}s`,
  quotaUnlimited: '今日不限量',
  loginRequired: '请先登录后使用视频工作室',
  modeText: '文生视频',
  modeKeyframe: '首尾帧',
  keyframeHint: '首尾帧模式画幅跟随图片，至少需要一张',
  firstFrame: '首帧',
  lastFrame: '尾帧',
  clearFrame: '清除',
  aspectRatio: '画幅',
  seconds: (s) => `${s} 秒`,
  resolution: '分辨率',
  model: '模型',
  history: '历史',
  historyEmpty: '还没有生成记录',
  closeDrawer: '关闭参数',
  frameTooLarge: '图片不能超过 4MB',
  frameTypeInvalid: '请选择图片文件',
  saveToCanvas: '存入画布',
  saving: '保存中…',
  saved: '已存入画布',
  saveFailed: '保存失败，请稍后重试',
  openCanvas: '查看画布',
  errQueueFull: '免费视频排队已满，请稍后再试',
  errRateLimited: '请求过于频繁，请稍后再试',
  errBusy: '服务繁忙，请稍后再试',
  errTimeout: '生成超时，请重试',
  errAuth: '登录状态失效，请重新登录',
  errFrameRequired: '首尾帧模式至少需要一张图片',
  errNetwork: '网络异常，请检查连接后重试',
  errGeneric: '生成失败，请稍后重试',
};

const en: StudioStrings = {
  title: 'Video Studio',
  back: 'Back',
  params: 'Settings',
  more: 'More',
  exitStudio: 'Exit studio',
  emptyTitle: 'Describe your scene',
  emptyHint: 'One sentence becomes a 4–5s video with Agnes',
  example: 'e.g. Morning concrete courtyard, slow push-in, shifting light',
  promptPlaceholder: 'Describe the scene…',
  promptRequired: 'Please enter a prompt',
  attach: 'Add frames',
  generate: 'Generate video',
  generating: 'Generating',
  queued: 'Queued',
  retry: 'Retry',
  cancel: 'Cancel',
  download: 'Download',
  regenerate: 'Regenerate',
  failed: 'Generation failed',
  timeout: 'Generation timed out',
  quotaExceeded: 'Daily video quota used up',
  quotaLeft: (s) => `${s}s left today`,
  quotaUnlimited: 'Unlimited today',
  loginRequired: 'Please sign in to use Video Studio',
  modeText: 'Text to video',
  modeKeyframe: 'First / last frame',
  keyframeHint: 'Frame mode follows the image ratio; at least one frame',
  firstFrame: 'First frame',
  lastFrame: 'Last frame',
  clearFrame: 'Clear',
  aspectRatio: 'Aspect',
  seconds: (s) => `${s}s`,
  resolution: 'Resolution',
  model: 'Model',
  history: 'History',
  historyEmpty: 'No generations yet',
  closeDrawer: 'Close settings',
  frameTooLarge: 'Image must be under 4MB',
  frameTypeInvalid: 'Please choose an image file',
  saveToCanvas: 'Save to canvas',
  saving: 'Saving…',
  saved: 'Saved to canvas',
  saveFailed: 'Save failed, please retry',
  openCanvas: 'View canvas',
  errQueueFull: 'Free video queue is full, try again later',
  errRateLimited: 'Too many requests, try again later',
  errBusy: 'Service busy, try again later',
  errTimeout: 'Generation timed out, please retry',
  errAuth: 'Session expired, please sign in again',
  errFrameRequired: 'At least one frame image is required',
  errNetwork: 'Network error, check your connection',
  errGeneric: 'Generation failed, please retry',
};

export const getStudioStrings = (language?: string): StudioStrings =>
  language === 'en' ? en : zh;

/** 把后端错误码翻译成可操作的提示，避免直接抛原始报错 */
export const describeStudioError = (
  error: { code?: string; status?: number; message?: string } | null | undefined,
  t: StudioStrings
): string => {
  switch (error?.code) {
    case 'AGNES_VIDEO_QUEUE_FULL':
      return t.errQueueFull;
    case 'AGNES_RATE_LIMITED':
      return t.errRateLimited;
    case 'AGNES_BUSY':
      return t.errBusy;
    case 'AGNES_TIMEOUT':
      return t.errTimeout;
    case 'UNAUTHORIZED':
      return t.errAuth;
    case 'VIDEO_FRAME_REQUIRED':
      return t.errFrameRequired;
    case 'AGNES_EMPTY_RESULT':
      return t.errGeneric;
    default:
      if (error?.status === 401) return t.errAuth;
      if (!error?.status) return t.errNetwork;
      return error?.message || t.errGeneric;
  }
};
