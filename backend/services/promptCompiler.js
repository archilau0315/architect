/**
 * Prompt 编译器（改造方案 E2.3）
 *
 * 一句话：用户填的每一项都必须真的进入提示词，不允许"存进数据库但没生效"。
 * 约束：纯函数，不连数据库、不读环境变量、不带时间戳 ——
 *      同一输入两次编译结果完全一致，编译结果随任务落库即可复现（为 E5 溯源铺路）。
 */
const crypto = require('crypto');

const VERSION = 'promptCompiler@1';

/** 参考图角色：与方案 E1 的 role 枚举保持一致 */
const ROLE_ORDER = ['structure', 'composition', 'subject', 'style', 'material', 'environment'];
const ROLE_LABEL = {
  structure: '结构',
  composition: '构图',
  subject: '主体',
  style: '风格',
  material: '材质',
  environment: '环境'
};
const DEFAULT_ROLE = 'style';

/** 各协议单次可直传的参考图张数；0 表示只能转成文字约束（转文字，不静默丢弃） */
const INLINE_LIMIT = { openai: 1, agnes: 1, google: 0, anthropic: 0 };
const FALLBACK_INLINE_LIMIT = 0;

/** 必须出现在最终提示词里的用户字段（数组顺序即段落顺序） */
const FIELDS = [
  { key: 'prompt', label: '用户诉求' },
  { key: 'note', label: '补充说明' },
  { key: 'brief', label: '项目背景' },
  { key: 'skills', label: '技能与规范' },
  { key: 'style', label: '风格与设计语言' }
];

const BASE_NEGATIVE = ['低清晰度', '模糊', '噪点', '画面畸变', '透视错误', '多余构件', '文字水印', 'logo', '签名'];

const SYSTEM_ROLE = [
  '你是资深建筑方案设计师，负责把用户的全部要求翻译成一条可执行的图像生成指令。',
  '硬性要求：',
  '1. 【项目背景】【技能与规范】【风格与设计语言】中的约束优先于通用审美；',
  '2. 不得新增用户未要求的构件、文字与标注；',
  '3. 只在【控制强度】允许的范围内改变建筑形态。'
].join('\n');

function bad(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}

/** 保留换行的清洗：统一 CRLF 并去首尾空白 */
function clean(value) {
  return String(value == null ? '' : value).replace(/\r\n/g, '\n').trim();
}

/** 比较用的压缩：把所有空白压成单空格，避免换行/缩进差异造成误判 */
function squash(value) {
  return clean(value).replace(/\s+/g, ' ');
}

const sha = (value) => crypto.createHash('sha256').update(String(value || '')).digest('hex');

/** 任意可 JSON 化的值 → 纯文本（对象按 key 排序，保证可复现） */
function toText(value) {
  if (value == null) return '';
  if (typeof value === 'string') return clean(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    const lines = [];
    value.forEach((item) => {
      const inner = toText(item);
      if (inner) lines.push(`- ${inner}`);
    });
    return lines.join('\n');
  }
  if (typeof value === 'object') {
    return Object.keys(value)
      .sort()
      .map((key) => {
        const inner = toText(value[key]);
        return inner ? `${key}：${inner}` : '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

/** 键排序的 JSON：保证 inputHash 不受对象键顺序影响 */
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

/** 参考图地址摘要：data URL 只留类型与指纹，避免几十 KB 的 base64 进入任务表 */
function urlRefOf(url) {
  const value = String(url || '');
  if (value.startsWith('data:')) {
    const mime = value.slice(5, value.indexOf(';')) || 'image';
    return `data:${mime}#${sha(value).slice(0, 10)}`;
  }
  return value.slice(0, 200);
}

/**
 * 控制轴翻译：0-100 单一数值 → 保结构 / 平衡 / 鼓励改形
 * 三档共用同一份指令口径，换模型只需换话术，不改前端。
 */
function controlOf(strength) {
  const raw = Number(strength);
  const value = Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 50;

  if (value <= 30) {
    return {
      value,
      band: 'strict',
      label: '保结构',
      directives: [
        '严格遵守参考图的建筑轮廓、体量关系、开窗位置与构图关系，只允许改变材质、色彩、光影与表现画风。',
        '不得新增或删除建筑构件，不得移动主体位置。'
      ],
      negative: ['建筑轮廓改变', '窗洞位置偏移', '新增构件', '体量比例变化']
    };
  }
  if (value <= 70) {
    return {
      value,
      band: 'balanced',
      label: '平衡',
      directives: ['保持建筑主体体量与主要构图关系，允许在细节、材质、局部形态与景观环境上做调整。'],
      negative: ['体量关系错乱', '主体识别度丢失']
    };
  }
  return {
    value,
    band: 'loose',
    label: '鼓励改形',
    directives: [
      '参考图只作为风格与氛围来源，允许重新组织体量、开窗与构图，鼓励提出新的形态方案。',
      '仍需保留参考图的材质与设计语言特征。'
    ],
    negative: ['风格跑偏', '材质与参考图无关']
  };
}

/** 参考资产 → 投递计划。结构图优先直传，超出模型能力的转文字约束 */
function referencePlanOf(references, protocol, warnings, inlineLimit) {
  const list = Array.isArray(references) ? references : [];
  const items = [];

  list.forEach((item, index) => {
    const url = String((item && item.url) || '').trim();
    if (!url) {
      warnings.push(`REFERENCE_NO_URL:第 ${index + 1} 张参考图缺少地址，已跳过`);
      return;
    }
    const rawRole = String((item && item.role) || '').trim().toLowerCase();
    if (rawRole && !ROLE_ORDER.includes(rawRole)) {
      warnings.push(`UNKNOWN_ROLE:${rawRole} 已按 ${DEFAULT_ROLE} 处理`);
    }
    const role = ROLE_ORDER.includes(rawRole) ? rawRole : DEFAULT_ROLE;
    items.push({
      index: index + 1,
      url,
      urlRef: urlRefOf(url),
      role,
      label: clean((item && item.label) || '') || ROLE_LABEL[role]
    });
  });

  // 优先用能力矩阵给的真实张数；-1 或未传时按协议约定兜底
  const limit =
    Number.isFinite(inlineLimit) && inlineLimit >= 0
      ? Math.floor(inlineLimit)
      : Object.prototype.hasOwnProperty.call(INLINE_LIMIT, String(protocol || ''))
        ? INLINE_LIMIT[String(protocol)]
        : FALLBACK_INLINE_LIMIT;

  // 结构优先，其次构图/主体/风格/材质/环境；同角色保持用户原始顺序
  const ordered = items
    .slice()
    .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.index - b.index);

  let warnedTextOnly = false;
  return ordered.map((item, position) => {
    const delivery = position < limit ? 'inline' : 'described';
    if (delivery === 'described' && limit === 0 && !warnedTextOnly) {
      warnings.push('REFERENCE_TEXT_ONLY:当前模型不支持参考图直传，已转为文字约束');
      warnedTextOnly = true;
    }
    return { ...item, position: position + 1, delivery };
  });
}

/** 参考资产段落：每张图说明角色、名称与投递方式 */
function referenceSection(plan) {
  return plan
    .map((item) => {
      const action = item.delivery === 'inline' ? '已作为图生图输入，按此图取形体与构图' : '无法直传，请严格按此描述执行';
      const roleLabel = ROLE_LABEL[item.role];
      const head = item.label && item.label !== roleLabel ? `${roleLabel}｜${item.label}` : roleLabel;
      return `参考图 ${item.position}（${head}）：${action}`;
    })
    .join('\n');
}

/**
 * 编译入口
 * @param {object} input {prompt, note, brief, skills, style, references, controlStrength, protocol, inlineLimit}
 * @returns {{system:string, prompt:string, negative:string, referencePlan:Array, trace:object}}
 */
function compile(input) {
  const source = input && typeof input === 'object' ? input : {};
  const warnings = [];

  const fields = FIELDS.map(({ key, label }) => ({ key, label, text: clean(toText(source[key])) }));
  if (!fields[0].text) throw bad('PROMPT_REQUIRED', '用户诉求不能为空');

  const control = controlOf(source.controlStrength);
  const plan = referencePlanOf(source.references, source.protocol, warnings, source.inlineLimit);

  const sections = fields.filter((field) => field.text).map((field) => `【${field.label}】\n${field.text}`);
  sections.push(`【控制强度】${control.value}/100 · ${control.label}\n${control.directives.join('\n')}`);

  const refs = referenceSection(plan);
  if (refs) sections.push(`【参考资产】\n${refs}`);

  // negative 也进 prompt：多数图片协议没有负向参数，写成"避免"才真正生效
  const negative = Array.from(new Set([...BASE_NEGATIVE, ...control.negative])).join('、');
  sections.push(`【避免】\n不要出现：${negative}`);

  // 数字员工（E8）：岗位 prompt 并进 system 基底，不覆盖原有编译规则
  const systemBase = clean(toText(source.systemBase));
  const system = systemBase ? `${systemBase}\n\n${SYSTEM_ROLE}` : SYSTEM_ROLE;
  const prompt = `${system}\n\n${sections.join('\n\n')}`;

  // 硬规则：任何用户输入字段缺一即报错，防止将来改组装逻辑时又丢输入
  const flat = squash(prompt);
  const missing = fields.filter((field) => field.text && !flat.includes(squash(field.text))).map((field) => field.key);
  plan.forEach((item) => {
    if (!flat.includes(`参考图 ${item.position}`)) missing.push(`reference:${item.position}`);
  });
  if (missing.length > 0) {
    throw bad('PROMPT_INPUT_LOST', `编译后丢失输入字段：${missing.join('、')}`, { missing });
  }

  const trace = {
    compiler: VERSION,
    inputHash: sha(
      stableStringify({
        fields: fields.map((field) => `${field.key}:${field.text}`),
        control: control.value,
        protocol: String(source.protocol || ''),
        references: plan.map((item) => `${item.role}|${item.label}|${item.urlRef}`)
      })
    ).slice(0, 32),
    fields: fields.reduce((acc, field) => {
      acc[field.key] = { chars: field.text.length, hash: sha(field.text).slice(0, 12) };
      return acc;
    }, {}),
    control: { value: control.value, band: control.band, label: control.label },
    references: plan.map((item) => ({
      position: item.position,
      role: item.role,
      label: item.label,
      delivery: item.delivery,
      urlRef: item.urlRef
    })),
    warnings: Array.from(new Set(warnings))
  };

  return { system, prompt, negative, referencePlan: plan, trace };
}

/** 落库版本：去掉原始 url（data URL 会撑大任务表），保留摘要与投递计划 */
function toStorable(result) {
  return {
    system: result.system,
    prompt: result.prompt,
    negative: result.negative,
    referencePlan: result.referencePlan.map((item) => ({
      position: item.position,
      role: item.role,
      label: item.label,
      delivery: item.delivery,
      urlRef: item.urlRef
    })),
    trace: result.trace
  };
}

module.exports = { VERSION, compile, toStorable, controlOf, ROLE_ORDER, ROLE_LABEL };
