/**
 * Studio 内置厂商与模型目录（唯一事实来源）
 *
 * 说明：
 * - 这里只声明"能接什么、怎么接"，具体 Key 由用户自备并加密存储在数据库；
 * - 模型 ID 与上游保持一致，界面不写死任何清单；
 * - capabilities 用于界面筛选：chat / vision / image / video。
 */

const BUILTIN_PROVIDERS = [
  {
    key: 'agnes',
    name: 'Agnes 试用',
    protocol: 'agnes',
    baseUrl: 'https://apihub.agnes-ai.com/v1',
    docsUrl: 'https://apihub.agnes-ai.com',
    platform: true,
    models: [
      { id: 'agnes-image-2.1-flash', label: 'Agnes Image 2.1 Flash', capabilities: ['image'] },
      { id: 'agnes-image-2.5-flash', label: 'Agnes Image 2.5 Flash', capabilities: ['image'] },
      { id: 'agnes-video-2.5-flash', label: 'Agnes Video 2.5 Flash', capabilities: ['video'] }
    ]
  },
  {
    key: 'openai',
    name: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    docsUrl: 'https://platform.openai.com/api-keys',
    models: [
      { id: 'gpt-4o', label: 'GPT-4o', capabilities: ['chat', 'vision'] },
      { id: 'gpt-4o-mini', label: 'GPT-4o mini', capabilities: ['chat', 'vision'] },
      { id: 'o3-mini', label: 'o3-mini', capabilities: ['chat'] },
      { id: 'gpt-image-1', label: 'GPT Image 1', capabilities: ['image'] },
      { id: 'dall-e-3', label: 'DALL·E 3', capabilities: ['image'] },
      { id: 'sora-2', label: 'Sora 2', capabilities: ['video'] },
      { id: 'sora-2-pro', label: 'Sora 2 Pro', capabilities: ['video'] }
    ]
  },
  {
    key: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    docsUrl: 'https://openrouter.ai/keys',
    models: [
      { id: 'nvidia/nemotron-3.5-super-vl:free', label: 'Nemotron 3.5 VL（识图·免费）', capabilities: ['chat', 'vision'] },
      { id: 'openrouter/free', label: 'Free Router（自动选免费模型）', capabilities: ['chat', 'vision'] },
      { id: 'google/gemini-3.5-flash', label: 'Gemini 3.5 Flash（识图·部分地区受限）', capabilities: ['chat', 'vision'] },
      { id: 'openai/gpt-4o', label: 'OpenAI GPT-4o（识图·部分地区受限）', capabilities: ['chat', 'vision'] }
    ]
  },
  {
    key: 'google',
    name: 'Google Gemini',
    protocol: 'google',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    docsUrl: 'https://aistudio.google.com/app/apikey',
    models: [
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', capabilities: ['chat', 'vision'] },
      { id: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro', capabilities: ['chat', 'vision'] },
      { id: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash', capabilities: ['chat', 'vision'] },
      { id: 'imagen-3.0-generate-002', label: 'Imagen 3', capabilities: ['image'] },
      { id: 'veo-3.0-generate-preview', label: 'Veo 3', capabilities: ['video'] },
      { id: 'veo-2.0-generate-001', label: 'Veo 2', capabilities: ['video'] }
    ]
  },
  {
    key: 'anthropic',
    name: 'Anthropic',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    docsUrl: 'https://console.anthropic.com/settings/keys',
    models: [
      { id: 'claude-3-5-sonnet-20241022', label: 'Claude 3.5 Sonnet', capabilities: ['chat', 'vision'] },
      { id: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku', capabilities: ['chat', 'vision'] }
    ]
  },
  {
    key: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    docsUrl: 'https://platform.deepseek.com/api_keys',
    models: [
      { id: 'deepseek-chat', label: 'DeepSeek Chat', capabilities: ['chat'] },
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner', capabilities: ['chat'] }
    ]
  },
  {
    key: 'moonshot',
    name: 'Moonshot',
    protocol: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    docsUrl: 'https://platform.moonshot.cn/console/api-keys',
    models: [
      { id: 'moonshot-v1-8k', label: 'Moonshot 8K', capabilities: ['chat'] },
      { id: 'moonshot-v1-32k', label: 'Moonshot 32K', capabilities: ['chat'] }
    ]
  },
  {
    key: 'zhipu',
    name: '智谱 GLM',
    protocol: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    docsUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    models: [
      { id: 'glm-4-plus', label: 'GLM-4 Plus', capabilities: ['chat'] },
      { id: 'glm-4-flash', label: 'GLM-4 Flash', capabilities: ['chat'] },
      { id: 'cogview-3-flash', label: 'CogView-3 Flash', capabilities: ['image'] }
    ]
  },
  {
    key: 'ctyun',
    name: '天翼云息壤',
    protocol: 'ctyun',
    baseUrl: 'https://wishub-x6.ctyun.cn/v1',
    docsUrl: 'https://ctxirang.ctyun.cn/maas/service/serviceGroup',
    models: [
      { id: 'DeepSeek-V3', label: 'DeepSeek V3（推荐）', capabilities: ['chat'] },
      { id: 'DeepSeek-V3.1', label: 'DeepSeek V3.1', capabilities: ['chat'] },
      { id: 'DeepSeek-V3.2', label: 'DeepSeek V3.2', capabilities: ['chat'] },
      { id: 'DeepSeek-R1', label: 'DeepSeek R1（推理）', capabilities: ['chat'] },
      { id: 'DeepSeek-R1-0528', label: 'DeepSeek R1 0528（推理）', capabilities: ['chat'] },
      { id: 'Qwen3-32B', label: 'Qwen3 32B', capabilities: ['chat'] },
      { id: 'Qwen3-235B-A22B', label: 'Qwen3 235B A22B', capabilities: ['chat'] },
      { id: 'Qwen2.5-72B-Instruct', label: 'Qwen2.5 72B', capabilities: ['chat'] },
      { id: 'GLM-5.1', label: 'GLM-5.1', capabilities: ['chat'] },
      { id: 'Kimi-K2', label: 'Kimi K2', capabilities: ['chat'] },
      { id: 'Doubao-Seed-2.0-pro', label: '豆包 Seed 2.0 Pro', capabilities: ['chat'] }
    ]
  },
  {
    key: 'siliconflow',
    name: '硅基流动',
    protocol: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    docsUrl: 'https://cloud.siliconflow.cn/account/ak',
    models: [
      { id: 'Qwen/Qwen2.5-72B-Instruct', label: 'Qwen2.5 72B', capabilities: ['chat'] },
      { id: 'deepseek-ai/DeepSeek-V3', label: 'DeepSeek V3', capabilities: ['chat'] },
      { id: 'stabilityai/stable-diffusion-3-5-large', label: 'SD 3.5 Large', capabilities: ['image'] }
    ]
  }
];

const PROTOCOLS = ['openai', 'google', 'anthropic'];

function findBuiltin(providerKey) {
  return BUILTIN_PROVIDERS.find((p) => p.key === providerKey) || null;
}

/** 自定义厂商的默认协议说明（界面向导用） */
const CUSTOM_PROVIDER_TEMPLATE = {
  protocol: 'openai',
  hint: '填写兼容 OpenAI 协议的 Base URL（通常以 /v1 结尾），模型 ID 由你手动输入'
};

module.exports = { BUILTIN_PROVIDERS, PROTOCOLS, CUSTOM_PROVIDER_TEMPLATE, findBuiltin };
