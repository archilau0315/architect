/**
 * Studio 文案（中英双语）
 * 原则：只放界面文案，不放业务逻辑；新增文案必须同时补 zh / en。
 */
export type Lang = 'zh' | 'en';

type Entry = { zh: string; en: string };

const dict: Record<string, Entry> = {
  studioTitle: { zh: 'KBITAI 数字工作室', en: 'KBITAI Digital Studio' },
  badge: { zh: 'P1 · 无限画布 · 纯 BYOK', en: 'P1 · Infinite canvas · BYOK only' },
  loadingStudio: { zh: '正在加载数字工作室…', en: 'Loading studio…' },
  loginBanner: {
    zh: '未检测到登录会话，请先去登录，登录后回到工作室。',
    en: 'No session found. Please sign in first, then come back to the studio.'
  },
  goLogin: { zh: '去登录', en: 'Sign in' },

  // 模型市场
  modelMarket: { zh: '模型市场', en: 'Model market' },
  byokHint: { zh: '密钥只加密保存在服务器，不会返回明文', en: 'Keys are encrypted server-side and never returned' },
  modelsCount: { zh: '{n} 个模型', en: '{n} models' },
  keyConfigured: { zh: '已配置密钥', en: 'Key configured' },
  keyMissing: { zh: '未配置密钥', en: 'No key' },
  keyPlaceholder: { zh: '粘贴你的 API Key', en: 'Paste your API key' },
  saveKey: { zh: '保存密钥', en: 'Save key' },
  testKey: { zh: '连通性自测', en: 'Test key' },
  testing: { zh: '测试中…', en: 'Testing…' },
  deleteKey: { zh: '删除密钥', en: 'Delete key' },
  keySaved: { zh: '密钥已加密保存', en: 'Key saved' },
  keyDeleted: { zh: '密钥已删除', en: 'Key deleted' },
  testPassed: { zh: '连通性正常', en: 'Connection OK' },
  testFailed: { zh: '连通性失败', en: 'Connection failed' },
  refresh: { zh: '刷新', en: 'Refresh' },
  chooseModel: { zh: '选择模型', en: 'Choose a model' },
  noProviders: { zh: '暂无厂商，请检查后端服务', en: 'No providers. Check the backend service.' },

  // 自定义厂商
  customProvider: { zh: '自定义厂商（OpenAI 兼容）', en: 'Custom provider (OpenAI-compatible)' },
  providerName: { zh: '厂商名称', en: 'Provider name' },
  baseUrl: { zh: 'Base URL（以 /v1 结尾）', en: 'Base URL (ends with /v1)' },
  modelIds: { zh: '模型 ID（逗号分隔）', en: 'Model IDs (comma separated)' },
  capabilities: { zh: '能力', en: 'Capabilities' },
  createProvider: { zh: '添加厂商', en: 'Add provider' },
  creating: { zh: '添加中…', en: 'Adding…' },
  cancel: { zh: '取消', en: 'Cancel' },

  // 画布与创作条
  saveCanvas: { zh: '保存画布', en: 'Save canvas' },
  saving: { zh: '保存中…', en: 'Saving…' },
  saved: { zh: '画布已保存', en: 'Canvas saved' },
  saveFailed: { zh: '保存失败', en: 'Save failed' },
  needPrompt: { zh: '请先输入需求', en: 'Enter a request first' },
  needModel: { zh: '请先在左侧模型市场选择模型', en: 'Pick a model in the market first' },
  noCapability: { zh: '当前模型不支持该能力，请切换模型', en: 'This model lacks the required capability' },
  composerPlaceholder: {
    zh: '描述你要的内容，例如：为湖畔民宿做一套方案汇报…',
    en: 'Describe what you need, e.g. a proposal deck for a lakeside homestay…'
  },
  referenceHint: {
    zh: '选中其他卡片（或连线）可作为本次生成的参考输入',
    en: 'Select other cards (or connect them) to use as reference input'
  },
  cardCreated: { zh: '已创建{kind}卡片，正在生成…', en: '{kind} card created, generating…' },
  taskEnded: { zh: '{kind}任务已结束', en: '{kind} task finished' },
  taskFailed: { zh: '任务执行失败', en: 'Task failed' },
  byokNote: { zh: '全程使用你自备的 Key', en: 'Runs on your own API key' },
  theme: { zh: '主题', en: 'Theme' },
  navCanvas: { zh: '画布', en: 'Canvas' },
  navMarket: { zh: '模型', en: 'Models' },
  send: { zh: '发送', en: 'Send' },
  stop: { zh: '停止', en: 'Stop' },
  attach: { zh: '添加附件', en: 'Attach files' },
  attachHint: {
    zh: '支持图片、PDF、Word、PPT、Excel 与文本；也可直接拖入或粘贴截图',
    en: 'Images, PDF, Word, PPT, Excel and text; drag in files or paste screenshots'
  },
  attachLimit: { zh: '最多 {n} 个附件', en: 'Up to {n} attachments' },
  attachDocTag: { zh: '已入库', en: 'Indexed' },
  settings: { zh: '参数设置', en: 'Settings' },
  imageSize: { zh: '尺寸', en: 'Size' },
  imageCount: { zh: '张数', en: 'Count' },
  aspectRatio: { zh: '比例', en: 'Ratio' },
  duration: { zh: '时长', en: 'Duration' },
  temperature: { zh: '温度', en: 'Temperature' },
  useKnowledge: { zh: '用项目知识库', en: 'Use project knowledge' },
  remove: { zh: '移除', en: 'Remove' },
  close: { zh: '关闭', en: 'Close' },
  themeLight: { zh: '亮色', en: 'Light' },
  themeDark: { zh: '暗色', en: 'Dark' },
  themeSystem: { zh: '跟随系统', en: 'System' },
  notSelected: { zh: '未选择模型', en: 'No model selected' },
  loginBannerShort: { zh: '未登录', en: 'Not signed in' },

  // 卡片
  kindChat: { zh: '对话', en: 'Chat' },
  kindImage: { zh: '图片', en: 'Image' },
  kindVideo: { zh: '视频', en: 'Video' },
  kindPpt: { zh: 'PPT', en: 'PPT' },
  kindHtml: { zh: 'HTML', en: 'HTML' },
  statusRunning: { zh: '生成中…', en: 'Generating…' },
  statusSucceeded: { zh: '已完成', en: 'Done' },
  statusFailed: { zh: '失败', en: 'Failed' },
  promptLabel: { zh: '要求', en: 'Request' },
  downloadPpt: { zh: '下载 PPTX', en: 'Download PPTX' },
  openPage: { zh: '打开页面', en: 'Open page' },
  generatingFile: { zh: '正在生成文件…', en: 'Building file…' },
  outlineReady: { zh: '已生成 {n} 页大纲，正在导出 PPTX…', en: 'Outline ready ({n} slides), exporting PPTX…' },
  pageReady: { zh: '页面内容已生成，正在打包…', en: 'Page content ready, packaging…' }
};

const REVERSE_KIND: Record<string, string> = {
  chat: 'kindChat',
  image: 'kindImage',
  video: 'kindVideo',
  ppt: 'kindPpt',
  html: 'kindHtml'
};

export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  const entry = dict[key];
  let text = entry ? entry[lang] : key;
  if (vars) {
    Object.entries(vars).forEach(([name, value]) => {
      text = text.split(`{${name}}`).join(String(value));
    });
  }
  return text;
}

export function cardLabel(lang: Lang, kind: string): string {
  return translate(lang, REVERSE_KIND[kind] || 'kindChat');
}

export function statusLabel(lang: Lang, status: string): string {
  if (status === 'running') return translate(lang, 'statusRunning');
  if (status === 'failed') return translate(lang, 'statusFailed');
  return translate(lang, 'statusSucceeded');
}
