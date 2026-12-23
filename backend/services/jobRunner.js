/**
 * 统一任务执行器（P0）
 *
 * 协议：POST /api/jobs 创建 → GET /api/jobs/:id 查询 / SSE 订阅进度
 * 约束：密钥只在执行瞬间解密；任务表只记录 key_id，不落明文
 */
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const db = require('../db');
const egress = require('./egressGateway');
const { decrypt } = require('./keyVault');
const providerRegistry = require('./providerRegistry');
const adapters = require('../providers');
const { fetchBinary } = require('../providers/http');
const { saveBase64, saveBuffer } = require('./studioAssets');
const { buildPptx, buildHtmlFile, buildDeck } = require('./studioExport');
const { mergeClips } = require('./videoConcat');
const flags = require('./featureFlags');
const rbac = require('./rbacService');

function jobProjectId(job) {
  try {
    const input = typeof job.input_json === 'string' ? JSON.parse(job.input_json || '{}') : (job.input_json || {});
    return input.projectId ? Number(input.projectId) : null;
  } catch { return null; }
}

async function canManageJob(userId, job) {
  if (String(job.user_id) === String(userId)) return true;
  if (!flags.isEnabled('RBAC')) return false;
  const projectId = jobProjectId(job);
  if (!projectId) return false;
  const role = await rbac.getRole(userId, projectId);
  return ['owner', 'editor'].includes(role);
}
const keyUsage = require('./keyUsageService');
const knowledgeService = require('./knowledgeService');
const knowledgeImport = require('./knowledgeImportService');
const { guardMoney } = require('./factGuardService');
const { JobQueue } = require('./jobQueue');
const toolProtocol = require('./toolProtocolService');
const promptCompiler = require('./promptCompiler');
const capabilityMatrix = require('../providers/capability');
const agentService = require('./agentService');
const designLanguageService = require('./designLanguageService');
const referenceAssetService = require('./referenceAssetService');

const MAX_CONCURRENCY = 2;
const MAX_ATTEMPTS = 3;
const LOCAL_TYPES = ['ppt', 'html', 'video_merge'];
const SUPPORTED_TYPES = ['chat', 'image', 'video', 'ppt', 'html', 'video_merge', 'knowledge_import'];

const queue = new JobQueue();
const listeners = new Map(); // jobId -> Set<res>
const cancels = new Set(); // jobId 已被用户取消或超时
const timeouts = new Set(); // jobId 被 watchdog 判定超时（便于区分 cancelled/failed）
let running = 0;

// B-05：按任务类型的最大运行时长（可用 JOB_TIMEOUT_MS 覆盖；心跳仅用于监控，不延长硬超时）
const JOB_TIMEOUTS = {
  chat: 10 * 60 * 1000,
  image: 10 * 60 * 1000,
  video: 45 * 60 * 1000,
  ppt: 5 * 60 * 1000,
  html: 5 * 60 * 1000,
  video_merge: 20 * 60 * 1000,
  knowledge_import: 30 * 60 * 1000
};
const DEFAULT_JOB_TIMEOUT_MS = 10 * 60 * 1000;

function normalizePriority(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-100, Math.min(100, Math.trunc(n)));
}

/** 入队并按优先级降序排序（同优先级保持 FIFO，依赖 V8 稳定排序） */
function enqueueJob(jobId, priority = 0) {
  queue.enqueue(jobId, priority);
}

function parseJson(value, fallback = null) {
  if (!value) return fallback;
  try {
    return typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    return fallback;
  }
}

function emit(jobId, event, payload) {
  const set = listeners.get(jobId);
  if (!set) return;
  set.forEach((res) => {
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
      /* 连接已断开，由 close 事件清理 */
    }
  });
}

async function updateJob(jobId, fields) {
  const keys = Object.keys(fields);
  if (keys.length === 0) return;
  const sql = `UPDATE kbit_jobs SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE job_id = ?`;
  await db.query(sql, [...keys.map((k) => fields[k]), jobId]);
}

async function getJob(jobId) {
  const [rows] = await db.query('SELECT * FROM kbit_jobs WHERE job_id = ? LIMIT 1', [jobId]);
  return rows[0] || null;
}

async function runChat(job, input, provider, apiKey) {
  return adapters.chat(provider, apiKey, {
    model: job.model,
    messages: input.messages,
    temperature: input.temperature,
    maxTokens: input.maxTokens,
    jsonMode: input.jsonMode
  });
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

async function runImage(job, input, provider, apiKey) {
  let compiled = null;
  let prompt = input.prompt;
  let imageUrl = input.imageUrl;

  // 蒙版必须先确认模型支持，不支持就明确拒绝，绝不"整图重生成再贴回"
  if (input.mask) {
    const maskCheck = capabilityMatrix.checkMask(provider.key, job.model);
    if (!maskCheck.supported) {
      throw Object.assign(new Error(maskCheck.reason), { code: 'MASK_UNSUPPORTED' });
    }
  }

  // 能力矩阵：把参数收进模型真实支持的范围，换模型不再报错或出废图
  const capability = capabilityMatrix.getCapability(provider.key, job.model);
  const limits = capabilityMatrix.clampImageRequest(provider.key, job.model, input);

  if (shouldCompile(input)) {
    compiled = promptCompiler.compile({
      prompt,
      note: input.note,
      brief: input.brief,
      skills: input.skills,
      style: input.style,
      references: input.references,
      controlStrength: input.controlStrength,
      protocol: provider.protocol,
      systemBase: input.agentSystem,
      inlineLimit: capability && capability.image ? capability.image.multiRef : undefined
    });
    prompt = compiled.prompt;
    if (!imageUrl) {
      const primary = compiled.referencePlan.find((item) => item.delivery === 'inline');
      if (primary) imageUrl = primary.url;
    }
  }

  const result = await adapters.image(provider, apiKey, {
    model: job.model,
    prompt,
    size: limits.patch.size != null ? limits.patch.size : input.size,
    n: limits.patch.n != null ? limits.patch.n : input.n,
    aspectRatio: limits.patch.aspectRatio != null ? limits.patch.aspectRatio : input.aspectRatio,
    imageUrl,
    mask: input.mask
  });
  // 图片落盘成固定地址，避免 base64 撑大任务表与画布快照
  const images = result.images.map((item, index) => {
    if (item.b64) {
      return { url: saveBase64(item.b64, `${job.job_id}-${index + 1}.png`) };
    }
    return { url: item.url || null };
  });
  return {
    images,
    usage: result.usage || null,
    compile: compiled ? promptCompiler.toStorable(compiled) : null,
    designLanguage: input.designLanguage || null,
    referenceAssets: Array.isArray(input.referenceAssets) ? input.referenceAssets : null,
    adjustments: limits.adjustments,
    masked: Boolean(input.mask)
  };
}

async function runVideo(job, input, provider, apiKey) {
  const result = await adapters.video(provider, apiKey, {
    model: job.model,
    prompt: input.prompt,
    imageUrl: input.imageUrl,
    aspectRatio: input.aspectRatio || '16:9',
    durationSeconds: input.durationSeconds || 4,
    onProgress: (percent) => {
      const value = Math.max(10, Math.min(95, Math.round(percent)));
      updateJob(job.job_id, { progress: value }).catch(() => {});
      emit(job.job_id, 'progress', { jobId: job.job_id, status: 'running', progress: value });
    }
  });

  const videos = [];
  for (const item of result.videos) {
    const buffer = await fetchBinary(item.url, { headers: item.headers });
    videos.push({ url: saveBuffer(buffer, `${job.job_id}.mp4`) });
  }
  if (videos.length === 0) {
    throw Object.assign(new Error('上游没有返回视频文件'), { code: 'EMPTY_OUTPUT' });
  }
  return { videos, usage: result.usage || null };
}

async function runPpt(job, input) {
  // E5：给了 deck 就出方案册（封面→条件→对比→方向→指标→溯源），老 slides 走原逻辑
  if (input.deck && typeof input.deck === 'object') {
    const deck = await buildDeck({
      deck: { ...input.deck, title: input.deck.title || input.title },
      userId: job.user_id,
      filename: `${job.job_id}.pptx`,
      htmlFilename: `${job.job_id}.html`
    });
    return {
      files: [
        { url: deck.url, kind: 'pptx' },
        { url: deck.htmlUrl, kind: 'html' }
      ],
      slideCount: deck.slideCount,
      deck: {
        templateKey: deck.templateKey,
        templateName: deck.templateName,
        bodyPages: deck.bodyPages,
        tracePages: deck.tracePages,
        pageCount: deck.pageCount,
        note: deck.note
      }
    };
  }

  if (!Array.isArray(input.slides) || input.slides.length === 0) {
    throw Object.assign(new Error('缺少幻灯片大纲'), { code: 'SLIDES_REQUIRED' });
  }
  const result = await buildPptx({
    title: input.title,
    slides: input.slides,
    filename: `${job.job_id}.pptx`
  });
  return { files: [{ url: result.url, kind: 'pptx' }], slideCount: result.slideCount };
}

async function runHtml(job, input) {
  const result = buildHtmlFile({
    title: input.title,
    html: input.content || input.html,
    filename: `${job.job_id}.html`
  });
  return { files: [{ url: result.url, kind: 'html' }] };
}

/** 视频合并：把流程里多段成片按顺序拼成一条（本地 FFmpeg，不走厂商） */
async function runVideoMerge(job, input) {
  const result = await mergeClips({
    clips: Array.isArray(input.clips) ? input.clips : [],
    filename: `${job.job_id}.mp4`,
    onProgress: (ratio) => {
      const value = Math.max(10, Math.min(95, Math.round(ratio * 100)));
      updateJob(job.job_id, { progress: value }).catch(() => {});
      emit(job.job_id, 'progress', { jobId: job.job_id, status: 'running', progress: value });
    }
  });
  return {
    videos: [{ url: result.url }],
    files: [{ url: result.url, kind: 'mp4' }],
    seconds: result.seconds,
    segments: result.segments
  };
}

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

async function executeInner(jobId) {
  const job = await getJob(jobId);
  if (!job || job.status !== 'queued') return;
  timeouts.delete(jobId);
  const startedAt = Date.now();
  let modelCallId = null;

  if (cancels.has(jobId)) {
    cancels.delete(jobId);
    return;
  }

  const attempts = Number(job.attempts || 0);
  if (attempts >= MAX_ATTEMPTS) {
    await updateJob(jobId, {
      status: 'failed',
      error_code: 'MAX_ATTEMPTS',
      error_message: '重试次数已用尽',
      finished_at: new Date()
    });
    emit(jobId, 'failed', { jobId, status: 'failed', error: { code: 'MAX_ATTEMPTS', message: '重试次数已用尽' } });
    return;
  }

  try {
    await updateJob(jobId, { attempts: attempts + 1 });
  } catch {
    /* 未迁移 attempts 列时忽略 */
  }

  await updateJob(jobId, { status: 'running', progress: 5, started_at: new Date() });
  emit(jobId, 'progress', { jobId, status: 'running', progress: 5 });

  try {
    const parsedInput = parseJson(job.input_json, {});
    // 先定"谁来做"，再按项目叠加设计语言与参考资产，最后按岗位注入知识技能
    const input = await applyKnowledge(
      job,
      await applyReferenceAssets(job, await applyDesignLanguage(job, await applyAgent(job, parsedInput)))
    );
    if (!SUPPORTED_TYPES.includes(job.type)) {
      throw Object.assign(new Error('该任务类型暂未开放'), { code: 'NOT_IMPLEMENTED' });
    }

    // 本地目录导入（不走厂商与密钥）
    if (job.type === 'knowledge_import') {
      const rootPath = String(input.path || '').trim();
      if (!rootPath) throw Object.assign(new Error('缺少目录路径'), { code: 'PATH_REQUIRED' });

      emit(jobId, 'progress', { jobId, status: 'running', progress: 5 });
      await updateJob(jobId, { progress: 5 });

      const result = await knowledgeImport.runImport({
        userId: job.user_id,
        projectId: input.projectId || null,
        root: rootPath,
        limit: Number(input.limit) || 300,
        onProgress: (progress) => {
          const percent = Math.min(95, 10 + Math.round((progress.processed / Math.max(1, progress.processed + progress.remaining)) * 85));
          updateJob(jobId, { progress: percent }).catch(() => {});
          emit(jobId, 'progress', { jobId, status: 'running', progress: percent, detail: progress });
        }
      });

      if (cancels.has(jobId) || timeouts.has(jobId)) {
        cancels.delete(jobId);
        timeouts.delete(jobId);
        return;
      }
      await updateJob(jobId, {
        status: 'succeeded',
        progress: 100,
        output_json: JSON.stringify(result),
        cost_json: JSON.stringify({ usage: null, billing: 'local' }),
        finished_at: new Date()
      });
      emit(jobId, 'done', { jobId, status: 'succeeded', progress: 100, output: result });
      return;
    }

    // PPT / HTML 属本地导出，不需要上游密钥与厂商
    if (LOCAL_TYPES.includes(job.type)) {
      emit(jobId, 'progress', { jobId, status: 'running', progress: 50 });
      await updateJob(jobId, { progress: 50 });
      const result = job.type === 'ppt'
        ? await runPpt(job, input)
        : job.type === 'html'
        ? await runHtml(job, input)
        : await runVideoMerge(job, input);
      if (cancels.has(jobId) || timeouts.has(jobId)) {
        cancels.delete(jobId);
        timeouts.delete(jobId);
        return;
      }
      await updateJob(jobId, {
        status: 'succeeded',
        progress: 100,
        output_json: JSON.stringify(result),
        cost_json: JSON.stringify({ usage: null, billing: 'local' }),
        finished_at: new Date()
      });
      emit(jobId, 'done', { jobId, status: 'succeeded', progress: 100, output: result });
      return;
    }

    const provider = await providerRegistry.getProvider(job.provider_key, job.user_id);
    if (!provider) {
      throw Object.assign(new Error('厂商不存在'), { code: 'PROVIDER_NOT_FOUND' });
    }

    // 平台试用厂商（如 Agnes）用服务器 Key；OpenRouter 允许 env 兜底
    let apiKey = null;
    if (!provider.platform) {
      const envKey = provider.key === 'openrouter' ? process.env.OPENROUTER_API_KEY : '';
      if (envKey && !input.keyId) {
        apiKey = envKey;
      } else {
        const [keyRows] = await db.query(
          'SELECT * FROM kbit_user_api_keys WHERE id = ? AND user_id = ? LIMIT 1',
          [input.keyId, job.user_id]
        );
        if (keyRows.length === 0) {
          throw Object.assign(new Error('未找到可用的密钥'), { code: 'KEY_NOT_CONFIGURED' });
        }
        apiKey = decrypt({
          cipher: keyRows[0].key_cipher,
          iv: keyRows[0].key_iv,
          tag: keyRows[0].key_tag
        });
      }
    }

    const purpose = job.type;
    const scopeSummary = jobScopeSummary(job.type, input, job.model);
    const gate = await egress.assertEgress(job.user_id, {
      projectId: input.projectId || null,
      purpose,
      provider: provider.key,
      model: job.model,
      scopeSummary
    });
    modelCallId = await egress.startModelCall(job.user_id, {
      projectId: input.projectId || null,
      purpose,
      provider: provider.key,
      model: job.model,
      consentId: gate.consentId,
      inputSummary: scopeSummary
    });

    emit(jobId, 'progress', { jobId, status: 'running', progress: 30 });
    await updateJob(jobId, { progress: 30 });

    let output;
    let usage = null;
    if (job.type === 'chat') {
      const result = await runChat(job, input, provider, apiKey);
      let chatText = result.text;
      if (input.useKnowledge) {
        chatText = guardMoney(chatText, JSON.stringify(input.messages || [])).text;
      }
      output = {
        text: chatText,
        finishReason: result.finishReason,
        citations: Array.isArray(input.knowledgeCitations) ? input.knowledgeCitations : [],
        skills: Array.isArray(input.knowledgeSkills) ? input.knowledgeSkills : []
      };
      usage = result.usage || null;
    } else if (job.type === 'image') {
      const result = await runImage(job, input, provider, apiKey);
      output = { images: result.images };
      // 编译结果随成果落库：这张图当时用了什么提示词、参考资产与控制强度，可回溯
      if (result.compile) output.compile = result.compile;
      if (result.adjustments && result.adjustments.length > 0) output.adjustments = result.adjustments;
      if (result.masked) output.masked = true;
      usage = result.usage || null;
    } else {
      const result = await runVideo(job, input, provider, apiKey);
      output = { videos: result.videos };
      usage = result.usage || null;
    }

    if (cancels.has(jobId)) {
      const wasTimeout = timeouts.has(jobId);
      cancels.delete(jobId);
      timeouts.delete(jobId);
      if (wasTimeout) {
        await egress.finishModelCall(modelCallId, { status: 'failed', errorCode: 'JOB_TIMEOUT', errorMessage: '任务运行超时，已终止' });
        return;
      }
      throw Object.assign(new Error('任务已取消'), { code: 'CANCELLED' });
    }

    await egress.finishModelCall(modelCallId, { status: 'succeeded', outputRef: { type: job.type }, usage });

    await updateJob(jobId, {
      status: 'succeeded',
      progress: 100,
      output_json: JSON.stringify(output),
      cost_json: JSON.stringify({ usage, billing: 'byok' }),
      finished_at: new Date()
    });

    // 监控：记录该 Key 的本次用量（失败不影响任务结果）
    try {
      await keyUsage.record({
        userId: job.user_id,
        keyId: input.keyId || (provider.key === 'openrouter' && process.env.OPENROUTER_API_KEY ? 0 : null),
        providerKey: job.provider_key,
        ok: true,
        usage,
        latencyMs: Date.now() - startedAt
      });
    } catch (monitorErr) {
      console.warn('[JobRunner] 用量记录失败:', monitorErr.message);
    }

    emit(jobId, 'done', { jobId, status: 'succeeded', progress: 100, output });
  } catch (err) {
    const code = err.code || 'JOB_FAILED';
    const timedOut = timeouts.has(jobId);
    if (modelCallId) {
      await egress.finishModelCall(modelCallId, {
        status: 'failed',
        errorCode: timedOut ? 'JOB_TIMEOUT' : code,
        errorMessage: timedOut ? '任务运行超时，已终止' : err.message
      });
    }
    if (timedOut) {
      timeouts.delete(jobId);
      cancels.delete(jobId);
      return;
    }

    if (code === 'CANCELLED' || cancels.has(jobId)) {
      cancels.delete(jobId);
      try {
        await updateJob(jobId, {
          status: 'cancelled',
          error_code: 'CANCELLED',
          error_message: '用户取消',
          finished_at: new Date()
        });
      } catch {
        /* 忽略状态写入失败 */
      }
      emit(jobId, 'failed', { jobId, status: 'cancelled', error: { code: 'CANCELLED', message: '用户取消' } });
      return;
    }

    const message = String(err.message || '任务执行失败').slice(0, 500);
    console.error(`[JobRunner] 任务失败 ${jobId} [${code}]: ${message}`);
    try {
      await updateJob(jobId, {
        status: 'failed',
        error_code: code,
        error_message: message,
        finished_at: new Date()
      });
    } catch (dbErr) {
      console.error('[JobRunner] 写入失败状态出错:', dbErr.message);
    }

    // 监控：失败也计入请求数与错误数
    try {
      const failedInput = parseJson(job.input_json, {});
      if (failedInput.keyId) {
        await keyUsage.record({
          userId: job.user_id,
          keyId: failedInput.keyId,
          providerKey: job.provider_key,
          ok: false,
          usage: null,
          latencyMs: Date.now() - startedAt
        });
      }
    } catch (monitorErr) {
      console.warn('[JobRunner] 失败用量记录失败:', monitorErr.message);
    }

    emit(jobId, 'failed', { jobId, status: 'failed', error: { code, message } });
  }
}

/** 包装执行：运行期间每 15 秒写心跳（监控/排障用；硬超时按 started_at 计算） */
async function execute(jobId) {
  const heartbeat = setInterval(() => {
    db.query("UPDATE kbit_jobs SET heartbeat_at = NOW() WHERE job_id = ? AND status = 'running'", [jobId]).catch(() => {});
  }, 15000);
  if (heartbeat.unref) heartbeat.unref();
  try {
    await executeInner(jobId);
  } finally {
    clearInterval(heartbeat);
    await toolProtocol.finishToolCall(jobId);
  }
}

function pump() {
  if (process.env.JOB_RUNNER_PAUSED === 'true') return;
  while (running < MAX_CONCURRENCY && queue.size() > 0) {
    const jobId = queue.dequeue();
    running += 1;
    execute(jobId)
      .catch((err) => console.error('[JobRunner] 未捕获异常:', err.message))
      .finally(() => {
        running -= 1;
        pump();
      });
  }
}

/**
 * E4 变体关系：显式给了组就用组；只给父任务时，继承父任务的组，
 * 父任务本来没组就以它自己为基准开新组（支持"从第 2 版再分叉"）。
 */
async function resolveVariantLinks(input) {
  const rawGroup = input?.variantGroupId ? String(input.variantGroupId).trim().slice(0, 36) : '';
  const parentJobId = input?.parentJobId ? String(input.parentJobId).trim().slice(0, 36) : '';
  if (!rawGroup && !parentJobId) return null;
  let groupId = rawGroup;
  if (!groupId && parentJobId) {
    try {
      const [rows] = await db.query('SELECT variant_group_id FROM kbit_jobs WHERE job_id = ? LIMIT 1', [parentJobId]);
      groupId = rows[0]?.variant_group_id || parentJobId;
    } catch {
      groupId = parentJobId;
    }
  }
  return { groupId, parentJobId: parentJobId || null };
}

async function createJob({ userId, type, providerKey, model, input, priority = 0 }) {
  try {
    toolProtocol.validateEmployeeTask({ type, input: input || {}, providerKey });
  } catch (err) {
    await toolProtocol.recordRejected({ userId, type, input: input || {}, err });
    throw err;
  }
  // 创建任务前先做出口校验：同意/外发范围有问题直接返回 428/403，不产生失败 job
  if (providerKey && !egress.isLocalProvider(providerKey) && egress.PURPOSES.includes(type)) {
    await egress.assertEgress(userId, {
      projectId: input?.projectId || null,
      purpose: type,
      provider: providerKey,
      model,
      scopeSummary: jobScopeSummary(type, input || {}, model)
    });
  }
  const jobId = uuidv4();
  await db.query(
    `INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, priority, status, progress, input_json)
     VALUES (?, ?, ?, ?, ?, ?, 'queued', 0, ?)`,
    [jobId, userId, type, providerKey, model, normalizePriority(priority), JSON.stringify(input || {})]
  );
  // 变体关系单写入：没执行 database/variants.sql 时降级忽略，任务照常创建
  const links = await resolveVariantLinks(input || {});
  if (links) {
    try {
      await db.query('UPDATE kbit_jobs SET variant_group_id = ?, parent_job_id = ? WHERE job_id = ?', [
        links.groupId, links.parentJobId, jobId
      ]);
    } catch (err) {
      console.warn('[JobRunner] 变体关系未落库（请先执行 database/variants.sql）:', err.code || err.message);
    }
  }
  try {
    await toolProtocol.recordRequest({
      userId, type, jobId,
      input: { ...(input || {}), providerKey, model }
    });
  } catch (err) {
    console.warn('[JobRunner] tool call 记录失败:', err.message);
  }
  enqueueJob(jobId, priority);
  setImmediate(pump);
  return jobId;
}

function subscribe(jobId, res) {
  if (!listeners.has(jobId)) listeners.set(jobId, new Set());
  listeners.get(jobId).add(res);
  return () => {
    const set = listeners.get(jobId);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) listeners.delete(jobId);
  };
}

/** 用户取消：排队中直接取消；执行中打标，任务在下一次检查点终止 */
async function cancelJob(jobId, userId) {
  const job = await getJob(jobId);
  if (!job) return { ok: false, reason: 'NOT_FOUND' };
  if (userId && !(await canManageJob(userId, job))) return { ok: false, reason: 'FORBIDDEN' };
  if (!['queued', 'running'].includes(job.status)) return { ok: false, reason: 'NOT_CANCELLABLE' };

  cancels.add(jobId);
  await updateJob(jobId, {
    status: 'cancelled',
    error_code: 'CANCELLED',
    error_message: '用户取消',
    finished_at: new Date()
  });
  emit(jobId, 'failed', { jobId, status: 'cancelled', error: { code: 'CANCELLED', message: '用户取消' } });
  return { ok: true };
}

/** 失败 / 取消的任务重新排队；已达最大尝试次数则拒绝 */
async function retryJob(jobId, userId) {
  const job = await getJob(jobId);
  if (!job) return { ok: false, reason: 'NOT_FOUND' };
  if (userId && !(await canManageJob(userId, job))) return { ok: false, reason: 'FORBIDDEN' };
  if (!['failed', 'cancelled'].includes(job.status)) return { ok: false, reason: 'NOT_RETRYABLE' };
  if (Number(job.attempts || 0) >= MAX_ATTEMPTS) return { ok: false, reason: 'MAX_ATTEMPTS' };

  cancels.delete(jobId);
  timeouts.delete(jobId);
  await updateJob(jobId, {
    status: 'queued',
    progress: 0,
    error_code: null,
    error_message: null,
    output_json: null,
    started_at: null,
    finished_at: null
  });
  enqueueJob(jobId, job.priority);
  setImmediate(pump);
  return { ok: true };
}

/** 服务重启后：运行中的任务安全标记失败（不重复执行）；排队中的任务重新入队（去重） */
async function recoverInterruptedJobs() {
  try {
    // 运行中的任务可能已产生外部副作用，重启后不自动重跑，留记录由用户手动重试
    await db.query(
      "UPDATE kbit_jobs SET status='failed', error_code='SERVER_RESTART', error_message='服务重启中断，已安全标记失败；请手动重试' WHERE status='running'"
    );

    const [rows] = await db.query(
      "SELECT job_id, priority FROM kbit_jobs WHERE status='queued' ORDER BY priority DESC, created_at ASC LIMIT 200"
    );
    const queued = new Set(queue.ids());
    let added = 0;
    rows.forEach((row) => {
      if (!queued.has(row.job_id)) {
        enqueueJob(row.job_id, row.priority);
        queued.add(row.job_id);
        added += 1;
      }
    });
    if (added > 0) setImmediate(pump);
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') {
      console.warn('[JobRunner] 任务恢复失败:', err.message);
    }
  }
}

/** B-05 watchdog：按 started_at 的硬超时判定；不依赖心跳是否更新 */
async function checkJobTimeouts(now = Date.now()) {
  const [rows] = await db.query("SELECT job_id, user_id, type, started_at FROM kbit_jobs WHERE status = 'running'");
  let timedOut = 0;
  for (const job of rows) {
    if (!job.started_at) continue;
    const limit = Number(process.env.JOB_TIMEOUT_MS) > 0
      ? Number(process.env.JOB_TIMEOUT_MS)
      : (JOB_TIMEOUTS[job.type] || DEFAULT_JOB_TIMEOUT_MS);
    if (now - new Date(job.started_at).getTime() <= limit) continue;
    timeouts.add(job.job_id);
    cancels.add(job.job_id);
    try {
      await updateJob(job.job_id, {
        status: 'failed',
        error_code: 'JOB_TIMEOUT',
        error_message: '任务运行超时，已终止',
        finished_at: new Date()
      });
      emit(job.job_id, 'failed', { jobId: job.job_id, status: 'failed', error: { code: 'JOB_TIMEOUT', message: '任务运行超时，已终止' } });
      timedOut += 1;
    } catch {
      timeouts.delete(job.job_id);
      cancels.delete(job.job_id);
    }
  }
  return timedOut;
}

const timeoutWatchdog = setInterval(() => {
  checkJobTimeouts().catch(() => {});
}, 60000);
if (timeoutWatchdog.unref) timeoutWatchdog.unref();

module.exports = {
  createJob,
  getJob,
  cancelJob,
  retryJob,
  subscribe,
  emit,
  recoverInterruptedJobs,
  checkJobTimeouts,
  getQueueSnapshot: () => queue.snapshot(),
  SUPPORTED_TYPES
};
