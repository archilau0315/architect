/**
 * airun · 输入装配
 * 按"员工 → 设计语言 → 参考资产 → 知识与技能"的顺序补全任务输入；
 * 全部为显式开启才注入，保证既有调用方入参一字不变。
 */
const crypto = require('crypto');
const knowledgeService = require('../knowledgeService');
const agentService = require('../agentService');
const designLanguageService = require('../designLanguageService');
const referenceAssetService = require('../referenceAssetService');

/** 可注入的档位：ppt/html 这两个 job 类型不调模型，所以不在其中 */
const KNOWLEDGE_PROFILES = ['chat', 'image', 'video', 'ppt', 'html'];

/**
 * 解析注入档位：优先用调用方声明的用途（ppt 大纲、html 页面本质是 chat 任务），
 * 缺省时按 job.type 走。返回 null 表示该任务不注入。
 */
function resolveKnowledgeProfile(job, input) {
  const declared = typeof input.knowledgeProfile === 'string' ? input.knowledgeProfile : '';
  if (KNOWLEDGE_PROFILES.includes(declared)) return declared;
  if (['chat', 'image', 'video'].includes(job.type)) return job.type;
  return null;
}

/**
 * 按用途注入知识与技能（失败不阻塞任务）。
 * chat/ppt/html 走 system；image/video 把风格短句前置到 prompt。
 */
async function applyKnowledge(job, input) {
  const profile = resolveKnowledgeProfile(job, input);
  if (!profile) return input;
  // chat 默认开启、可用 false 关闭；出图/出片必须显式开启，避免影响既有调用方
  if (input.useKnowledge === false) return input;
  if ((profile === 'image' || profile === 'video') && input.useKnowledge !== true) return input;

  const messages = Array.isArray(input.messages) ? input.messages : [];
  const lastUser = [...messages].reverse().find((item) => item?.role === 'user');
  const query = profile === 'image' || profile === 'video'
    ? String(input.prompt || '')
    : (typeof lastUser?.content === 'string' ? lastUser.content : '');
  if (!query) return input;

  try {
    const context = await knowledgeService.buildTaskContext(job.user_id, {
      profile,
      query,
      kind: input.skillKind || null,
      roleKey: input.skillRole || null
    });
    if (!context.text) return input;

    const base = {
      ...input,
      knowledgeProfile: profile,
      knowledgeCitations: context.citations || [],
      knowledgeSkills: context.skills || []
    };

    if (profile === 'image' || profile === 'video') {
      return { ...base, prompt: `${context.text}\n\n${String(input.prompt || '')}` };
    }

    return {
      ...base,
      messages: [
        { role: 'system', content: `以下是该用户的知识与技能，生成时必须遵守：\n${context.text}` },
        ...messages
      ]
    };
  } catch (err) {
    console.warn('[JobRunner] 知识注入失败:', err.message);
    return input;
  }
}

/**
 * E6 设计语言：把项目级/公司级设计语言编译进【风格与设计语言】输入位。
 * 只有显式指定 designLanguageId，或 useDesignLanguage === true 且带 projectId 时才查库，
 * 保证既有出图调用的提示词一字不变。
 */
async function applyDesignLanguage(job, input) {
  if (job.type !== 'image') return input;
  if (input.useDesignLanguage === false) return input;
  const languageId = input.designLanguageId ? Number(input.designLanguageId) : null;
  if (!languageId && !(input.useDesignLanguage === true && input.projectId)) return input;

  try {
    const resolved = await designLanguageService.resolve(job.user_id, {
      projectId: input.projectId || null,
      languageId
    });
    if (!resolved || resolved.enabled === false) return input;

    const prefix = designLanguageService.toPromptPrefix(resolved);
    if (!prefix) return input;

    return {
      ...input,
      designLanguage: {
        id: resolved.id,
        name: resolved.name,
        source: resolved.source,
        chain: resolved.chain,
        checks: designLanguageService.toChecklist(resolved).length
      },
      style: input.style ? `${prefix}\n\n${String(input.style)}` : prefix
    };
  } catch (err) {
    console.warn('[JobRunner] 设计语言注入失败:', err.message);
    return input;
  }
}

/**
 * E1 参考资产：把项目参考集按角色并入 references（编译器再按模型能力分派 inline / 文字约束）。
 * 只有显式 assetIds，或 useReferenceAssets === true 且带 projectId 时才查库，
 * 保证既有出图调用的入参一字不变。
 */
async function applyReferenceAssets(job, input) {
  if (job.type !== 'image') return input;
  if (input.useReferenceAssets === false) return input;
  const assetIds = Array.isArray(input.referenceAssetIds) ? input.referenceAssetIds : [];
  if (assetIds.length === 0 && !(input.useReferenceAssets === true && input.projectId)) return input;

  try {
    const assets = await referenceAssetService.resolveForJob(job.user_id, {
      projectId: input.projectId || null,
      assetIds
    });
    if (assets.length === 0) return input;

    const existing = Array.isArray(input.references) ? input.references : [];
    const seen = new Set(existing.map((item) => String((item && item.url) || '')));
    const merged = existing.slice();
    referenceAssetService.toReferences(assets).forEach((item) => {
      if (seen.has(item.url)) return;
      seen.add(item.url);
      merged.push(item);
    });
    return {
      ...input,
      references: merged,
      referenceAssets: merged
        .filter((item) => item && item.assetId)
        .map((item) => ({ assetId: item.assetId, role: item.role, label: item.label }))
    };
  } catch (err) {
    console.warn('[JobRunner] 参考资产注入失败:', err.message);
    return input;
  }
}

/**
 * E8 员工接入：system_prompt 作 system 基底，roleKey 决定技能按什么用途过滤。
 * 员工被删/停用就按"没有员工"执行，不阻塞任务。
 */
async function applyAgent(job, input) {
  if (!input.agentId) return input;
  const agent = await agentService.resolveAgent(job.user_id, input.agentId);
  if (!agent) return input;

  const next = {
    ...input,
    agentKey: agent.key,
    agentName: agent.name,
    // 用户显式指定技能用途时优先，否则按岗位
    skillRole: input.skillRole || agent.roleKey || null
  };
  if (job.type === 'chat') {
    const messages = Array.isArray(input.messages) ? input.messages : [];
    const hasSystem = messages.some((item) => item && item.role === 'system');
    next.messages = hasSystem ? messages : [{ role: 'system', content: agent.prompt }, ...messages];
  } else if (job.type === 'image' || job.type === 'video') {
    // 出图/出片没有独立 system 通道：编译时并入 system 基底，适配器仍只收 prompt
    next.agentSystem = agent.prompt;
    next.prompt = `【角色】${agent.name}：${agent.role}\n${String(input.prompt || '')}`;
  }
  return next;
}

/**
 * 只有出现结构化输入才编译：老调用方仍走原样 prompt，行为不变。
 * 覆盖「补充说明只存库不进提示词」这个老毛病。
 */
function shouldCompile(input) {
  if (input.controlStrength != null) return true;
  if (['note', 'brief', 'style'].some((key) => input[key] != null && String(input[key]).trim() !== '')) return true;
  if (Array.isArray(input.skills) && input.skills.length > 0) return true;
  return Array.isArray(input.references) && input.references.length > 0;
}

/**
 * 仅包含长度/哈希等元信息的发送范围摘要（不记录/不外传原文）
 */
function jobScopeSummary(type, input, model) {
  const hash = (text) => crypto.createHash('sha256').update(String(text || '')).digest('hex').slice(0, 16);
  if (type === 'chat') {
    const messages = Array.isArray(input.messages) ? input.messages : [];
    const chars = messages.reduce((sum, message) => {
      const content = message && message.content != null
        ? (typeof message.content === 'string' ? message.content : JSON.stringify(message.content))
        : '';
      return sum + String(content).length;
    }, 0);
    return {
      messages: messages.length,
      chars,
      useKnowledge: Boolean(input.useKnowledge),
      skillKind: input.skillKind || null,
      model,
      promptHash: hash(messages.map((m) => (typeof m?.content === 'string' ? m.content : JSON.stringify(m?.content || ''))).join('\n'))
    };
  }
  if (type === 'image') {
    return {
      promptChars: String(input.prompt || '').length,
      promptHash: hash(input.prompt),
      n: Number(input.n) || 1,
      size: input.size || null,
      aspectRatio: input.aspectRatio || null,
      reference: Boolean(input.imageUrl),
      model
    };
  }
  return {
    promptChars: String(input.prompt || '').length,
    promptHash: hash(input.prompt),
    seconds: Number(input.durationSeconds) || 4,
    ratio: input.aspectRatio || '16:9',
    reference: Boolean(input.imageUrl),
    model
  };
}

module.exports = {
  KNOWLEDGE_PROFILES,
  resolveKnowledgeProfile,
  applyKnowledge,
  applyDesignLanguage,
  applyReferenceAssets,
  applyAgent,
  shouldCompile,
  jobScopeSummary
};
