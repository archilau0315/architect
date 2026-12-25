/**
 * 视频流程：5 类节点的端口与参数声明
 * 参数只保留后端真正生效的字段（ratio/seconds 直传，运镜与负面词拼入提示词）。
 */
import { currentLang } from '../ui/theme';
import { FlowConfig, FlowMode, FlowNodeType, FlowNodeTypeDef, FlowParamDef, FlowParamOption } from './types';

const ratios = [
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '1:1', label: '1:1' }
];

/** value 会写进提示词，保持中文；labelEn 只用于英文界面显示 */
const cameras: FlowParamOption[] = [
  { value: '固定机位', label: '固定机位', labelEn: 'Locked-off shot' },
  { value: '缓慢推进', label: '缓慢推进', labelEn: 'Slow push in' },
  { value: '缓慢拉远', label: '缓慢拉远', labelEn: 'Slow pull back' },
  { value: '左右横移', label: '左右横移', labelEn: 'Lateral tracking' },
  { value: '环绕主体', label: '环绕主体', labelEn: 'Orbit the subject' },
  { value: '手持跟拍', label: '手持跟拍', labelEn: 'Handheld follow' }
];

export const NODE_TYPES: Record<FlowNodeType, FlowNodeTypeDef> = {
  input: {
    type: 'input',
    title: { zh: '创意输入', en: 'Creative input' },
    short: { zh: '输入', en: 'Input' },
    inputs: [],
    output: 'text',
    params: [
      {
        key: 'prompt',
        kind: 'text',
        rows: 5,
        max: 4000,
        label: { zh: '提示词', en: 'Prompt' }
      }
    ]
  },
  storyboard: {
    type: 'storyboard',
    title: { zh: '分镜脚本', en: 'Storyboard' },
    short: { zh: '分镜', en: 'Storyboard' },
    inputs: [{ role: 'text', type: 'text', label: { zh: '文本', en: 'Text' }, required: true }],
    output: 'shots',
    params: [
      {
        key: 'shots',
        kind: 'number',
        min: 1,
        max: 6,
        label: { zh: '分镜数量', en: 'Shot count' }
      },
      {
        key: 'style',
        kind: 'line',
        max: 160,
        label: { zh: '画面风格', en: 'Visual style' }
      }
    ]
  },
  image: {
    type: 'image',
    title: { zh: '关键帧图片', en: 'Key frame' },
    short: { zh: '图片', en: 'Image' },
    inputs: [{ role: 'prompt', type: 'text', label: { zh: '提示词', en: 'Prompt' } }],
    output: 'image',
    params: [
      {
        key: 'source',
        kind: 'enum',
        label: { zh: '图片来源', en: 'Image source' },
        options: [
          { value: 'prompt', label: 'prompt' },
          { value: 'asset', label: 'asset' }
        ]
      },
      {
        key: 'image',
        kind: 'asset',
        asset: 'image',
        label: { zh: '项目图片', en: 'Project image' },
        showIf: { key: 'source', eq: 'asset' },
        hint: { zh: '从本项目的图片素材里选一张', en: 'Pick an image from this project' }
      },
      {
        key: 'prompt',
        kind: 'text',
        rows: 4,
        max: 2000,
        label: { zh: '图片提示词', en: 'Image prompt' },
        showIf: { key: 'source', eq: 'prompt' }
      },
      {
        key: 'ratio',
        kind: 'enum',
        label: { zh: '画幅', en: 'Aspect' },
        options: ratios,
        showIf: { key: 'source', eq: 'prompt' }
      }
    ]
  },
  video: {
    type: 'video',
    title: { zh: '视频生成', en: 'Video generate' },
    short: { zh: '视频', en: 'Video' },
    inputs: [
      { role: 'shots', type: 'shots', label: { zh: '分镜', en: 'Shots' }, required: true },
      { role: 'first', type: 'image', label: { zh: '首帧', en: 'First frame' } },
      { role: 'last', type: 'image', label: { zh: '尾帧', en: 'Last frame' } }
    ],
    output: 'video',
    params: [
      {
        key: 'source',
        kind: 'enum',
        label: { zh: '来源', en: 'Source' },
        options: [
          { value: 'generate', label: 'generate' },
          { value: 'asset', label: 'asset' }
        ]
      },
      {
        key: 'video',
        kind: 'asset',
        asset: 'video',
        label: { zh: '项目视频', en: 'Project video' },
        showIf: { key: 'source', eq: 'asset' },
        hint: { zh: '直接引用项目里已有的视频', en: 'Reuse an existing project video' }
      },
      {
        key: 'shot',
        kind: 'number',
        min: 0,
        max: 20,
        label: { zh: '处理分镜（0=全部）', en: 'Shot to render (0 = all)' },
        showIf: { key: 'source', eq: 'generate' }
      },
      {
        key: 'ratio',
        kind: 'enum',
        label: { zh: '画幅', en: 'Aspect' },
        options: ratios,
        showIf: { key: 'source', eq: 'generate' }
      },
      {
        key: 'seconds',
        kind: 'number',
        min: 2,
        max: 15,
        label: { zh: '单镜时长（秒）', en: 'Seconds per shot' },
        showIf: { key: 'source', eq: 'generate' }
      },
      {
        key: 'camera',
        kind: 'enum',
        label: { zh: '运镜', en: 'Camera' },
        options: cameras,
        showIf: { key: 'source', eq: 'generate' },
        hint: { zh: '运镜会拼入视频提示词', en: 'Camera is appended to the prompt' }
      },
      {
        key: 'negative',
        kind: 'line',
        max: 300,
        label: { zh: '负面提示词', en: 'Negative prompt' },
        showIf: { key: 'source', eq: 'generate' }
      }
    ]
  },
  output: {
    type: 'output',
    title: { zh: '成果输出', en: 'Deliverable' },
    short: { zh: '成果输出', en: 'Output' },
    inputs: [
      { role: 'clip1', type: 'video', label: { zh: '片段 1', en: 'Clip 1' } },
      { role: 'clip2', type: 'video', label: { zh: '片段 2', en: 'Clip 2' } },
      { role: 'clip3', type: 'video', label: { zh: '片段 3', en: 'Clip 3' } }
    ],
    output: 'none',
    params: [
      {
        key: 'note',
        kind: 'line',
        max: 300,
        label: { zh: '交付备注', en: 'Delivery note' }
      }
    ]
  }
};

export const NODE_ORDER: FlowNodeType[] = ['input', 'storyboard', 'image', 'video', 'output'];

/** 默认参数：示例提示词跟随界面语言，避免英文界面里出现中文 */
const DEFAULTS: Record<FlowNodeType, { zh: FlowConfig; en: FlowConfig }> = {
  input: {
    zh: { prompt: '镜头缓慢推进，展示建筑入口、材质与光影变化。' },
    en: { prompt: 'Slow push in on the building entrance, showing materials and shifting light.' }
  },
  storyboard: {
    zh: { shots: 3, style: '建筑电影感，自然光，平稳运镜' },
    en: { shots: 3, style: 'Cinematic architecture, natural light, steady camera' }
  },
  image: {
    zh: { source: 'prompt', image: '', prompt: '建筑入口，晨光斜射，木格栅细节', ratio: '16:9' },
    en: { source: 'prompt', image: '', prompt: 'Building entrance in morning light, wooden louver details', ratio: '16:9' }
  },
  video: {
    zh: {
      source: 'generate',
      video: '',
      shot: 0,
      ratio: '16:9',
      seconds: 5,
      camera: '缓慢推进',
      negative: '模糊、畸形、水印、文字叠加'
    },
    en: {
      source: 'generate',
      video: '',
      shot: 0,
      ratio: '16:9',
      seconds: 5,
      camera: '缓慢推进',
      negative: 'blurry, distorted, watermark, text overlay'
    }
  },
  output: { zh: { note: '' }, en: { note: '' } }
};

export function defaultConfig(type: FlowNodeType): FlowConfig {
  const pack = DEFAULTS[type];
  return { ...(currentLang() === 'zh' ? pack.zh : pack.en) };
}

/** 参数是否在当前配置下可见 */
export function paramVisible(param: FlowParamDef, config: FlowConfig): boolean {
  if (!param.showIf) return true;
  return config[param.showIf.key] === param.showIf.eq;
}

export const CAMERA_OPTIONS = cameras;
export const MODE_LABEL: Record<FlowMode, { zh: string; en: string }> = {
  gated: { zh: '确认点模式', en: 'Step confirm' },
  auto: { zh: '整段自动跑', en: 'Auto run' }
};
