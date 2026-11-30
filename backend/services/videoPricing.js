/**
 * 视频/图像/对话模型定价与费用估算（价格单一来源）
 *
 * 从 routes/ph8.js 抽出，供 ph8.js 代理计费与 AI 导演预估费用共用。
 * 计费行为与抽取前完全一致，仅移动位置，未改动任何价格与算法。
 */

/**
 * WellAI 模型官方定价表（来源: https://wellai.cc/models）
 * 当 PH8 API 响应中不包含费用字段时，使用此表按 token 计算实际费用
 * 价格单位：元/百万tokens (CNY/M tokens)
 * 更新日期：2026-05-09
 *
 * 注意：这是 PH8 平台公开发布的官方价格，非自行设定。
 * 若 PH8 调整价格，请同步更新此表。
 */
const PH8_MODEL_PRICING = {
  // ===== Google 图像生成模型（来源: https://wellai.cc/models） =====
  'gemini-3.1-flash-image-preview':     { inputPrice: 1.7,  outputPrice: 10.6  },
  'gemini-3.1-flash-image-preview@latest': { inputPrice: 1.7,  outputPrice: 10.6  },
  'gemini-3.1-flash-image-preview@001': { inputPrice: 1.7,  outputPrice: 10.6  },
  'Nano-Banana-Pro2':                  { inputPrice: 1.7,  outputPrice: 10.6  },

  'gemini-3-pro-image-preview':        { inputPrice: 14.2, outputPrice: 85.3  },
  'gemini-3-pro-image-preview@latest': { inputPrice: 14.2, outputPrice: 85.3  },
  'Nano-Banana-Pro':                   { inputPrice: 14.2, outputPrice: 85.3  },
  'Nano-Banana':                       { inputPrice: 2.1,  outputPrice: 17.7  },
  'gemini-2.5-flash-image':            { inputPrice: 2.1,  outputPrice: 17.7  },

  // ===== Google 多模态大语言模型（来源: https://wellai.cc/models） =====
  'gemini-3.1-flash-lite':    { inputPrice: 1.7,  outputPrice: 10.6  },
  'gemini-3.1-pro-preview':            { inputPrice: 14.2, outputPrice: 85.3  },
  'gemini-3-flash-preview':            { inputPrice: 3.5,  outputPrice: 21.3  },
  'gemini-3-pro-preview':              { inputPrice: 14.2, outputPrice: 85.3  },
  'gemini-2.5-flash':                  { inputPrice: 2.1,  outputPrice: 17.7  },
  'gemini-2.5-pro':                    { inputPrice: 8.8,  outputPrice: 71.1  },

  // ===== 豆包视频生成模型 doubao-seedance（来源: https://wellai.cc/models） =====
  'doubao-seedance-2-fast':            { inputPrice: 0.1,  outputPrice: 37.0  },
  'doubao-seedance-2-0':               { inputPrice: 0.1,  outputPrice: 46.0  },
  'doubao-seedance-1-5-pro':           { inputPrice: 0.1,  outputPrice: 15.0  },
  'doubao-seedance-1-0-lite-i2v':      { inputPrice: 0.1,  outputPrice: 10.0  },
  'doubao-seedance-1-0-lite-t2v':      { inputPrice: 0.1,  outputPrice: 10.0  },
  'doubao-seedance-1-0-pro':           { inputPrice: 0.1,  outputPrice: 16.0  },
  'doubao-seedance-1-0-pro-fast':      { inputPrice: 0.1,  outputPrice: 4.2   },

  // ===== DeepSeek 模型（Chat）=====
  'deepseek-chat':      { inputPrice: 0.5,   outputPrice: 2.0  },
  'deepseek-reasoner':  { inputPrice: 0.5,   outputPrice: 2.0  },
  'deepseek-v3':       { inputPrice: 0.5,   outputPrice: 2.0  },
  'deepseek-v3.2':     { inputPrice: 0.5,   outputPrice: 2.0  },

  // ===== 其他常见模型（Chat，PH8 返回 cost 时不会用到此处数据）=====
  'gpt-4o':            { inputPrice: 15.0,  outputPrice: 60.0 },
  'gpt-4o-mini':       { inputPrice: 0.9,   outputPrice: 3.6  },
};

/**
 * 解析模型定价（精确匹配 + 前缀模糊匹配）
 * @param {string} model - 模型名称
 * @returns {{inputPrice:number, outputPrice:number}|null}
 */
function resolvePricing(model) {
  if (!model || typeof model !== 'string') return null;
  const exact = PH8_MODEL_PRICING[model];
  if (exact) return exact;
  for (const [key, value] of Object.entries(PH8_MODEL_PRICING)) {
    if (model.startsWith(key.split('@')[0]) || key.includes(model) || model.includes(key.replace(/@.*$/, ''))) {
      return value;
    }
  }
  return null;
}

/**
 * 根据 PH8 官方定价计算费用（fallback）
 * 仅当 PH8 API 响应不包含费用字段时使用
 * @param {string} model - 模型名称
 * @param {number} promptTokens - 输入 token 数
 * @param {number} completionTokens - 输出 token 数
 * @returns {{cost: number, source: string}} 计算结果和来源说明
 */
function calculateCostFromTokens(model, promptTokens, completionTokens) {
  const pricing = resolvePricing(model);

  if (!pricing || (!promptTokens && !completionTokens)) {
    return { cost: 0, source: 'no-pricing' };
  }

  const cost = ((promptTokens || 0) * pricing.inputPrice + (completionTokens || 0) * pricing.outputPrice) / 1000000;
  return {
    cost: Math.round(cost * 10000000) / 10000000, // 保留足够精度
    source: `ph8-pricing:${model}`
  };
}

/**
 * 根据模型和请求类型预估单次生成的最低消耗（积分）
 * @param {string} model - 模型名称
 * @param {string} requestType - 请求类型 (image/video/chat/unknown)
 * @returns {{estimatedPoints: number, estimatedCost: number, source: string}}
 */
function estimateCost(model, requestType) {
  const pricing = resolvePricing(model);
  if (!pricing) {
    return { estimatedPoints: 0, estimatedCost: 0, source: 'no-pricing' };
  }

  let cost = 0;
  let source = '';

  if (requestType === 'image') {
    // 图片生成：预估 output ~5000 tokens
    cost = (5000 * pricing.outputPrice) / 1000000;
    source = `image-estimate:${model}`;
  } else if (requestType === 'video') {
    // 视频生成：预估 output ~50000 tokens（与 POST 计费逻辑一致）
    cost = (50000 * pricing.outputPrice) / 1000000;
    source = `video-estimate:${model}`;
  } else {
    // 聊天/分析：预估 input ~1000 + output ~2000 tokens
    cost = ((1000 * pricing.inputPrice) + (2000 * pricing.outputPrice)) / 1000000;
    source = `chat-estimate:${model}`;
  }

  const estimatedPoints = Math.max(1, Math.round(cost * 1000));
  return { estimatedPoints, estimatedCost: Math.round(cost * 100000) / 100000, source };
}

module.exports = {
  PH8_MODEL_PRICING,
  resolvePricing,
  calculateCostFromTokens,
  estimateCost
};
