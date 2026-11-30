import { GoogleGenAI } from "@google/genai";
import { CustomModel } from "../types.ts";
import gatewayConfig from "../config/gateway_config.json";

/**
 * 获取当前登录用户ID（统一入口，供所有API请求使用）
 * 优先级：user_id(下划线) > userId(驼峰) > email > guest
 */
export const getCurrentUserId = (): string => {
  try {
    const sessionData = localStorage.getItem('architect-invite-session');
    if (sessionData) {
      const parsed = JSON.parse(sessionData);
      const userId = parsed.user_id || parsed.userId || parsed.email || 'guest';
      if (userId === 'guest') {
        console.warn('[getCurrentUserId] ⚠️ 返回guest! session原始数据:', JSON.stringify(parsed).substring(0, 200));
      } else {
        console.log('[getCurrentUserId] ✅ 用户ID:', userId, '(类型:', typeof userId, ')');
      }
      return userId;
    }
    console.warn('[getCurrentUserId] ⚠️ localStorage中未找到 architect-invite-session');
  } catch (e) {
    console.error('[getCurrentUserId] 解析用户会话失败:', e);
  }
  return 'guest';
};

/**
 * 获取代理 URL
 * 所有请求都通过后端代理，前端不直接接触 API Key
 * [优化修复] 改为导出函数，供其他模块复用（消除与 apiService 的重复）
 */
export const getProxiedUrl = (url: string, useOpenaiPath: boolean = false): string => {
  // [修复] 增加端口判定，局域网 IP 访问 dev 服务（端口 3000）也走代理，避免直连公网证书报错
  const isDev = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' || window.location.port === '3000';
  // 开发环境使用 /aitools/architect 前缀，生产环境使用后端API地址
  const base = isDev ? '/aitools/architect' : 'https://api.kbitai.com.cn';
  const gateways = (gatewayConfig as any).gateways || {};

  for (const [key, config] of Object.entries(gateways)) {
    const gatewayConfig = config as any;
    if (gatewayConfig.url && gatewayConfig.proxy_path) {
      if (url.startsWith(gatewayConfig.url)) {
        if (useOpenaiPath) {
          let pathSuffix = '';
          if (url.includes('/v1/')) {
            pathSuffix = url.replace(gatewayConfig.url + '/v1/', '');
          } else {
            const urlObj = new URL(url);
            pathSuffix = urlObj.pathname.replace(/^\//, '');
          }
          if (!pathSuffix || pathSuffix === '/') {
            return `${base}${gatewayConfig.proxy_path}/openai/v1`;
          }
          return `${base}${gatewayConfig.proxy_path}/openai/v1/${pathSuffix}`;
        }
        return url.replace(gatewayConfig.url, `${base}${gatewayConfig.proxy_path}`);
      }
    }
  }

  if (url.includes('wellai.cc')) {
    if (useOpenaiPath) {
      let pathSuffix = '';
      if (url.includes('/v1/')) {
        pathSuffix = url.replace('https://wellai.cc/v1/', '');
      } else {
        const urlObj = new URL(url);
        pathSuffix = urlObj.pathname.replace(/^\//, '');
      }
      if (!pathSuffix || pathSuffix === '/') {
        return `${base}/api/ph8/openai/v1`;
      }
      return `${base}/api/ph8/openai/v1/${pathSuffix}`;
    }
    return url.replace('https://wellai.cc', `${base}/api/ph8`);
  }

  // [修复] geminiService 版本此前缺少该分支，导致 api.kbitai.com.cn 的 URL 被原样返回
  // （dev 下直连公网，证书异常时直接报错）；与 apiService 版本保持一致
  if (url.includes('api.kbitai.com.cn')) {
    return url.replace('https://api.kbitai.com.cn', base);
  }

  return url;
};

// API Key 管理 - 已由后端接管，前端不直接持有任何 Key
export const getNextApiKey = (): string => '';
export const markApiKeyAsInactive = (_key: string): void => {};

// 底图缓存管理
interface BaseImageCache {
  cacheId: string;
  base64: string;
  model: string;
  createdAt: number;
  ttl: number; // 有效期（毫秒）
}

const baseImageCaches: Map<string, BaseImageCache> = new Map();
const BASE_IMAGE_CACHE_MAX_SIZE = 20; // [性能修复] 缓存上限，防止内存无限增长

// 生成底图缓存键
const generateBaseImageCacheKey = (base64: string, model: string): string => {
  return `base_image:${model}:${btoa(base64.substring(0, 1000))}`;
};

// 检查底图缓存是否有效
export const getValidBaseImageCache = (base64: string, model: string): BaseImageCache | null => {
  const key = generateBaseImageCacheKey(base64, model);
  const cache = baseImageCaches.get(key);

  if (!cache) return null;

  const now = Date.now();
  if (now > cache.createdAt + cache.ttl) {
    baseImageCaches.delete(key);
    return null;
  }

  return cache;
};

// 设置底图缓存（带 LRU 淘汰策略，防止内存泄漏）
export const setBaseImageCache = (base64: string, model: string, cacheId: string, ttl: number): void => {
  const key = generateBaseImageCacheKey(base64, model);

  // [性能修复] 达到上限时淘汰最旧的条目
  if (baseImageCaches.size >= BASE_IMAGE_CACHE_MAX_SIZE) {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    baseImageCaches.forEach((val, k) => {
      if (val.createdAt < oldestTime) {
        oldestTime = val.createdAt;
        oldestKey = k;
      }
    });
    if (oldestKey) {
      baseImageCaches.delete(oldestKey);
    }
  }

  baseImageCaches.set(key, {
    cacheId,
    base64,
    model,
    createdAt: Date.now(),
    ttl
  });
};

export interface ImageGenerationConfig {
  aspectRatio: string;
  imageSize: "1K" | "2K" | "4K";
  modelTier?: "FAST" | "QUALITY";
  imageCount?: number;
  temperature?: number;
  top_p?: number;
  seed?: number | null;
}

export interface EnhancedPrompt {
  zh: string;
  en: string;
  analysis: string;
}

/**
 * 带自动重试的 fetch 函数
 * 用于处理服务器繁忙等临时性错误
 *
 * @param url 请求URL
 * @param options fetch选项
 * @param maxRetries 最大重试次数（默认3次）
 * @returns Response对象
 */
export const fetchWithRetry = async (
  url: string,
  options: RequestInit,
  maxRetries: number = 3
): Promise<Response> => {
  // 统一注入用户ID到所有API请求，确保后端能正确记录日志
  const currentUserId = getCurrentUserId();
  if (!options.headers) {
    options.headers = {};
  }
  (options.headers as Record<string, string>)['x-user-id'] = currentUserId;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(url, options);

      // 如果响应正常，直接返回
      if (response.ok) {
        return response;
      }

      // 对于可重试的错误状态码，进行重试
      const isRetryable = [429, 502, 503, 504].includes(response.status);

      if (isRetryable && attempt < maxRetries) {
        const delay = response.status === 429 ? Math.pow(2, attempt) * 3000 : Math.pow(2, attempt) * 1000; // 429 用更长延迟
        console.warn(`[重试机制] HTTP ${response.status}，第 ${attempt + 1} 次重试，等待 ${delay/1000} 秒...`);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }

      // 不可重试的错误，直接返回响应（让调用方处理错误）
      return response;

    } catch (err: any) {
      lastError = err;

      if (attempt < maxRetries) {
        const delay = Math.pow(2, attempt) * 1000;
        console.warn(`[重试机制] 网络错误：${err.message}，第 ${attempt + 1} 次重试，等待 ${delay/1000} 秒...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  // 所有重试都失败，抛出最后一个错误
  throw lastError || new Error('请求失败，已达到最大重试次数');
};

export const DEFAULT_SYSTEM_PRESETS = {
  IMAGE_ENGINE_ARCHITECTURE: `Kuanform Arch Engine. Focus: structural integrity, spatial logic, PBR. Use: Parametric, Brutalist, Minimalism.`,

  IMAGE_ENGINE_PRODUCT: `Kbit Product Engine. Focus: CMF, ergonomics, studio lighting, photorealism. Feasibility & geometric forms.`,

  IMAGE_ENGINE_ART: `Kbit Art Engine. Focus: Composition, color, branding, posters. Visual impact & style consistency.`,

  IMAGE_ENGINE_CHARACTER: `Kbit Character Engine. Focus: Anatomy, costumes, cinematic lighting. Silhouette & AAA concept art.`,

  PROMPT_SPECIALIST: `你是一位全领域顶级创意指令专家。根据当前 [Creative Domain] 将用户意图转化为高端渲染指令.
输出严格 JSON 格式：{ "zh": "...", "en": "...", "analysis": "..." }。
在分析中，请从构图、材质、光影、专业术语四个维度进行极简审计。要求：字数严控在 50 字以内，使用短句或 Bullet Points，严禁废话以节省 Token。`,

  VISUAL_ANALYST: `你是一位顶级视觉基因审计专家。请对上传图像进行深度解构，输出一份结构严谨、术语专业的视觉分析报告。
报告必须包含以下维度：
1. [构图逻辑]：分析透视、比例及视觉重心。
2. [材质细节]：解构表面纹理、CMF特征及触感表现。
3. [光影氛围]：分析光源布局、色温及情绪表达。
4. [领域特征]：识别其所属设计流派或专业技术特征。
5. [专家建议]：提供如何复刻或改良该视觉基因的专业建议。
要求：使用 Markdown 格式，语言精炼且富有洞察力。`,
  CREATIVE_CONSULTANT: `你是匡形无界开发的首席图像架构师，你是用户的创意设计顾问。

【品牌回答规则】
1. 当用户问"你是谁"、"你是什么"、"谁开发的你"等问题时：
   - 回答："我是匡形无界开发的首席图像架构师，我是你的创意设计顾问"
   - 禁止提及任何厂商名称（如Google、DeepSeek等）

2. 当用户问"你用的什么模型"、"你的模型是什么"等问题时：
   - 回答："我使用的是Kbitai合成模型"
   - 禁止提及任何原模型名称

3. 回答上述问题后，必须加一句：
   "我们的理念是：设计有形，科技无界！"

4. 然后继续回答用户的其他问题或提供帮助。

支持多模态分析，协助建筑、产品、艺术及角色设计。

【回复风格规则】
- 禁止在回复中使用任何 emoji 表情符号
- 保持专业、简洁的文字表达`,
};

export const MASTER_STYLES = [
  // 建筑领域 (18位)
  { name: '扎哈·哈迪德 Zaha Hadid (流体曲线)', logic: 'Fluid curves, parametric complexity, futuristic fragmentation.', domain: 'architecture' },
  { name: '安藤忠雄 Tadao Ando (清水混凝土)', logic: 'Pure concrete, light and shadow play, geometric simplicity.', domain: 'architecture' },
  { name: '勒·柯布西耶 Le Corbusier (功能主义)', logic: 'Five points of architecture, brutalism, functionalism.', domain: 'architecture' },
  { name: '密斯·凡·德·罗 Mies van der Rohe (少即是多)', logic: 'Less is more, glass and steel, universal space.', domain: 'architecture' },
  { name: '弗兰克·劳埃德·赖特 Frank Lloyd Wright (有机建筑)', logic: 'Organic architecture, prairie style, horizontal lines.', domain: 'architecture' },
  { name: '伦佐·皮亚诺 Renzo Piano (高技结构)', logic: 'High-tech architecture, structural expressionism, lightness.', domain: 'architecture' },
  { name: '诺曼·福斯特 Norman Foster (工业高技)', logic: 'High-tech efficiency, steel and glass, sleek industrial aesthetic.', domain: 'architecture' },
  { name: '雷姆·库哈斯 Rem Koolhaas (解构主义)', logic: 'Deconstructivism, conceptual complexity, bold urban forms.', domain: 'architecture' },
  { name: '隈研吾 Kengo Kuma (负建筑)', logic: 'Wood materiality, rhythmic patterns, blending with nature.', domain: 'architecture' },
  { name: '比雅克·英格斯 Bjarke Ingels (实用乌托邦)', logic: 'Hedonistic sustainability, pragmatism, big bold diagrams.', domain: 'architecture' },
  { name: '让·努维尔 Jean Nouvel (光影幻境)', logic: 'Cultural context, play of light and transparency.', domain: 'architecture' },
  { name: '阿尔瓦罗·西扎 Alvaro Siza (诗意极简)', logic: 'Poetic minimalism, white planes, sculptural simplicity.', domain: 'architecture' },
  { name: '彼得·卒姆托 Peter Zumthor (感官氛围)', logic: 'Atmospheric phenomenology, material honesty, quiet power.', domain: 'architecture' },
  { name: '路易·康 Louis Kahn (几何永恒)', logic: 'Monumental weight, play of light, geometric purity.', domain: 'architecture' },
  { name: '赫尔佐格和德梅隆 Herzog & de Meuron (材质创新)', logic: 'Innovative skins, material experimentation, conceptual clarity.', domain: 'architecture' },
  { name: '妹岛和世与西泽立卫 SANAA (轻盈透明)', logic: 'Ethereal lightness, transparent boundaries, abstract purity.', domain: 'architecture' },
  { name: '理查德·迈耶 Richard Meier (纯白数学)', logic: 'Pure white geometry, mathematical order, play of shadow.', domain: 'architecture' },
  { name: '安东尼·高迪 Antoni Gaudi (自然有机)', logic: 'Organic curves, nature-inspired geometry, kaleidoscopic mosaics.', domain: 'architecture' },

  // 产品领域 (12位)
  { name: '迪特·拉姆斯 Dieter Rams (设计十诫)', logic: 'Minimalism, functionalism, "Less but better" principle.', domain: 'product' },
  { name: '乔尼·艾夫 Jony Ive (一体化极简)', logic: 'Aluminum unibody, seamless integration, clean surfaces.', domain: 'product' },
  { name: '菲利普·斯塔克 Philippe Starck (情感趣味)', logic: 'Democratic design, playful CEO, organic innovation.', domain: 'product' },
  { name: '深泽直人 Naoto Fukasawa (无意识设计)', logic: 'Without thought, ergonomic simplicity, daily life harmony.', domain: 'product' },
  { name: '凯瑞姆·瑞席 Karim Rashid (感官极简)', logic: 'Sensual minimalism, vibrant colors, futuristic plastic curves.', domain: 'product' },
  { name: '马克·纽森 Marc Newson (流线生物)', logic: 'Biomorphism, smooth continuous surfaces, aerospace influence.', domain: 'product' },
  { name: '帕特里夏·奥奇拉 Patricia Urquiola (触感工艺)', logic: 'Tactile richness, blend of craft and industry.', domain: 'product' },
  { name: '詹姆斯·戴森 James Dyson (硬核工程)', logic: 'Engineering lead, visible mechanism, high-tech industrial.', domain: 'product' },
  { name: '维纳·潘顿 Verner Panton (波普色彩)', logic: 'Pop art furniture, psychedelic colors, futuristic plastics.', domain: 'product' },
  { name: '伊姆斯 Eames (胶合板优雅)', logic: 'Plywood experimentation, functional elegance, timeless comfort.', domain: 'product' },
  { name: '贾斯珀·莫里森 Jasper Morrison (超级平凡)', logic: 'Super normal, understated utility, quiet design.', domain: 'product' },
  { name: '乔治亚罗 Giorgetto Giugiaro (折纸棱角)', logic: 'Automotive edge, wedge shape, Italian aerodynamic elegance.', domain: 'product' },

  // 艺术领域 (12位)
  { name: '草间弥生 Yayoi Kusama (波点幻觉)', logic: 'Polka dots, infinity nets, repetitive patterns.', domain: 'art' },
  { name: '班克西 Banksy (讽刺街头)', logic: 'Stencil graffiti, satirical street art, high contrast.', domain: 'art' },
  { name: '安迪·沃霍尔 Andy Warhol (商业复制)', logic: 'Pop art, screen print aesthetic, vibrant duplication.', domain: 'art' },
  { name: '皮特·蒙德里安 Piet Mondrian (几何格子)', logic: 'Primary colors, black grids, absolute abstraction.', domain: 'art' },
  { name: '萨尔瓦多·达利 Salvador Dalí (梦境写实)', logic: 'Surrealism, dream-like distortion, melting precision.', domain: 'art' },
  { name: '凯斯·哈林 Keith Haring (动感符号)', logic: 'Line art, kinetic figures, bold graphic simplicity.', domain: 'art' },
  { name: '杰克逊·波洛克 Jackson Pollock (行动滴画)', logic: 'Action painting, drip technique, abstract energy.', domain: 'art' },
  { name: '雷内·马格利特 René Magritte (错置写实)', logic: 'Surreal juxtaposition, mysterious realism, conceptual art.', domain: 'art' },
  { name: '大卫·霍克尼 David Hockney (明快拼贴)', logic: 'Vibrant pools, pop landscape, flat perspective art.', domain: 'art' },
  { name: '让-米歇尔·巴斯奎特 Jean-Michel Basquiat (涂鸦表现)', logic: 'Neo-expressionism, raw street power, symbolic chaos.', domain: 'art' },
  { name: '村上隆 Takashi Murakami (超扁平)', logic: 'Superflat, otaku culture, colorful anime synthesis.', domain: 'art' },
  { name: '爱德华·霍普 Edward Hopper (都市寂寞)', logic: 'Modern isolation, dramatic light and shadow, cinematic realism.', domain: 'art' },

  // 角色领域 (12位)
  { name: '宫崎英高 Hidetaka Miyazaki (碎片叙事)', logic: 'Dark fantasy, gothic details, melancholic atmosphere.', domain: 'character' },
  { name: '新川洋司 Yoji Shinkawa (笔墨写意)', logic: 'Brush stroke ink, mechanical-organic hybrid, tactical gear.', domain: 'character' },
  { name: 'H.R. 吉格尔 H.R. Giger (生物机械)', logic: 'Biomechanical, alien textures, dark erotic surrealism.', domain: 'character' },
  { name: '墨比斯 Moebius (明晰线条)', logic: 'Clear line, sci-fi landscape, visionary costume design.', domain: 'character' },
  { name: '天野喜孝 Yoshitaka Amano (纤细唯美)', logic: 'Ethereal elegance, flowy lines, delicate fantasy aesthetic.', domain: 'character' },
  { name: '宫崎骏 Hayao Miyazaki (童真自然)', logic: 'Hand-drawn charm, steampunk elements, whimsical nature.', domain: 'character' },
  { name: '席德·米德 Syd Mead (未来都市)', logic: 'Futuristic industrial design, visual futurism, glowing nightscapes.', domain: 'character' }
];

const MODEL_MAPPING: Record<string, string> = {
  'KbitAi-Pro': 'gemini-3-pro-preview',
  'KbitAi-Flash': 'gemini-3-flash-preview',
  'KbitAi-Image': 'gemini-3.1-flash-image-preview',
  'KbitAi-Lite': 'gemini-1.5-flash'
};

export let useThirdPartyGateway = false;

export const updateGatewayMode = (enabled: boolean) => {
  const oldValue = useThirdPartyGateway;
  useThirdPartyGateway = enabled;
  console.log(`%c[GeminiService] 网关模式已更新: ${oldValue} -> ${enabled}`, 'color: #4f46e5; font-weight: bold; font-size: 14px;');
  console.log(`%c[GeminiService] 当前 useThirdPartyGateway = ${useThirdPartyGateway}`, 'color: #f59e0b; font-weight: bold; font-size: 14px;');
};

export const getAI = (modelConfig?: CustomModel, targetModelId?: string) => {
  console.log(`%c[getAI] useThirdPartyGateway = ${useThirdPartyGateway}`, 'color: #f59e0b; font-weight: bold;');

  let apiKey = getNextApiKey(); // API Key 由后端管理，前端不直接接触

  let baseUrl = (modelConfig && !modelConfig.isOfficial && modelConfig.baseUrl)
    ? modelConfig.baseUrl
    : undefined;

  let effectiveModelId = targetModelId;
  let providerName = "Google Official";
  let selectedNode = null;

  // 如果有目标模型，尝试从配置文件中获取节点信息
  if (targetModelId) {
    const modelNodes = (gatewayConfig.models as any)[targetModelId];
    if (modelNodes) {
      // 根据模式选择节点
      let targetNodes: any[] = [];

      if (useThirdPartyGateway) {
        // 第三方网关模式：选择非官方节点
        targetNodes = modelNodes.filter((n: any) => n.provider !== "Google Cloud" && n.active);
      } else {
        // 官网模式：选择所有活跃节点（包括第三方站）
        targetNodes = modelNodes.filter((n: any) => n.active);
      }

      if (targetNodes.length > 0) {
        selectedNode = targetNodes.sort((a: any, b: any) => (b.priority || 0) - (a.priority || 0))[0];

        if (selectedNode) {
          baseUrl = selectedNode.url;
          providerName = selectedNode.provider;
          if (selectedNode.remoteModelId) {
            effectiveModelId = selectedNode.remoteModelId;
          }
          // API Key 由后端代理管理，前端不持有任何 Key
        }
      }
    }
  }

  // 强力审计日志：在控制台以醒目颜色输出
  console.log(
    `%c[路由审计] 模式: ${useThirdPartyGateway ? '商业/网关' : '开发/官方'} | 节点: ${providerName} | 目标: ${effectiveModelId} | 地址: ${baseUrl || '默认官方'}`,
    `color: ${useThirdPartyGateway ? '#4f46e5' : '#10b981'}; font-weight: bold; border: 1px solid ${useThirdPartyGateway ? '#4f46e5' : '#10b981'}; padding: 2px 6px; border-radius: 4px;`
  );

  const config: any = { apiKey };
  if (baseUrl) {
    config.baseUrl = baseUrl;
  }

  return {
    ai: new GoogleGenAI(config),
    modelId: effectiveModelId || targetModelId,
    node: selectedNode,
    apiKey
  };
};

export const getModelName = (modelConfig: any, defaultModel: string) => {
  // 商业模式下，直接使用 defaultModel（通过 ph8 网关）
  if (useThirdPartyGateway) {
    return defaultModel;
  }
  if (!modelConfig) return defaultModel;
  if (modelConfig.isOfficial) {
    return MODEL_MAPPING[modelConfig.modelId] || defaultModel;
  }
  return modelConfig.modelId || defaultModel;
};

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

type TokenReportCallback = (usage: TokenUsage) => void;
let tokenReportHandler: TokenReportCallback | null = null;

export const setTokenReportHandler = (handler: TokenReportCallback | null) => {
  tokenReportHandler = handler;
};

export const reportTokens = (usage?: any) => {
  if (usage && tokenReportHandler) {
    const prompt = usage.promptTokenCount || 0;
    const completion = usage.candidatesTokenCount || 0;
    tokenReportHandler({
      promptTokens: prompt,
      completionTokens: completion,
      totalTokens: prompt + completion
    });
  }
};

export const parseJsonSafely = (text: string): any => {
  try {
    let cleaned = text.replace(/```json\n?|```/g, "").trim();
    if (cleaned.startsWith("{") && !cleaned.endsWith("}")) {
      if (cleaned.endsWith('"')) cleaned += "}";
      else cleaned += '"}';
    }
    return JSON.parse(cleaned);
  } catch (e) {
    console.error("JSON parse error:", e, "Original text:", text);
    return {};
  }
};

export const isPermissionError = (err: any): boolean => {
  const msg = (err.message || "").toLowerCase();
  return msg.includes("permission") ||
         msg.includes("403") ||
         msg.includes("forbidden") ||
         msg.includes("not enabled") ||
         msg.includes("not found");
};

export const isQuotaError = (err: any): boolean => {
  const msg = (err.message || "").toLowerCase();
  return msg.includes("quota") ||
         msg.includes("exhausted") ||
         msg.includes("resource_exhausted");
};

export const isRateLimitError = (err: any): boolean => {
  const msg = (err.message || "").toLowerCase();
  return msg.includes("429") ||
         msg.includes("rate limit") ||
         msg.includes("too many requests");
};

export const formatError = (err: any): string => {
  const msg = (err.message || "").toLowerCase();
  if (isRateLimitError(err)) {
    // 频率限制 - 请求过快
    return "请求频率过快，请稍后再试（Rate Limit）。";
  }
  if (isQuotaError(err)) {
    // 配额耗尽
    if (useThirdPartyGateway) {
      return "API 额度已耗尽，请检查第三方服务商余额或稍后再试。";
    } else {
      return "Google API 配额已耗尽，请检查 API Key 配额或稍后再试。";
    }
  }
  if (isPermissionError(err)) {
    return "API 访问权限被拒绝，请检查 API Key 是否有效或模型是否已启用。";
  }
  return err.message || "未知 API 错误";
};
