/**
 * 能力矩阵自检（改造方案 E2.1 验收）
 * 跑法：node backend/scripts/check-capability.js
 * 覆盖：命中/未命中、参数裁剪、参考图张数、矩阵自身完整性、与编译器的联动
 */
const matrix = require('../providers/capability');
const compiler = require('../services/promptCompiler');
const { BUILTIN_PROVIDERS } = require('../providers/catalog');
const raw = require('../../config/capability.matrix.json');

let failed = 0;
function check(name, condition, detail) {
  if (condition) {
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? ` → ${detail}` : ''}`);
  }
}

// ---- 1. 命中与未命中 ----
const gpt = matrix.getCapability('openai', 'gpt-image-1');
check('已声明模型能查到能力', Boolean(gpt) && gpt.tasks.includes('image'));
check('参考图张数取适配器真实值', gpt.image.multiRef === 1);
check('gpt-image-1 已接线真蒙版', gpt.image.mask === true);
check('未接线的模型仍如实标记不支持蒙版', matrix.getCapability('openai', 'dall-e-3').image.mask === false);
check('未声明模型返回 null（不误伤自定义厂商）', matrix.getCapability('openai', 'my-private-model') === null);
check('未声明模型的参考图上限为 -1（维持现状）', matrix.referenceLimit('openai', 'my-private-model') === -1);

// ---- 2. 参数裁剪 ----
const dalle = matrix.clampImageRequest('openai', 'dall-e-3', { n: 4, size: '512x512' });
check('张数超限被夹住', dalle.patch.n === 1);
check('不支持的尺寸被纠正', dalle.patch.size === '1024x1024');
check('裁剪都有中文说明可展示', dalle.adjustments.length === 2);

const imagen = matrix.clampImageRequest('google', 'imagen-3.0-generate-002', { aspectRatio: '2:1', n: 9 });
check('不支持的画幅被纠正', imagen.patch.aspectRatio === '1:1');
check('画幅协议不裁剪尺寸字符串', imagen.patch.size === undefined);
check('imagen 张数上限 4', imagen.patch.n === 4);

const agnes = matrix.clampImageRequest('agnes', 'agnes-image-2.5-flash', { size: '512x512', n: 1 });
check('试用通道尺寸被纠正', agnes.patch.size === '1024x1024');

const legal = matrix.clampImageRequest('openai', 'gpt-image-1', { size: '1024x1024', n: 2, aspectRatio: '16:9' });
check('合法参数不动（该模型不限画幅）', legal.adjustments.length === 0);

const unknown = matrix.clampImageRequest('openai', 'my-private-model', { n: 99, size: '512x512' });
check('未声明模型一律不改参数', unknown.adjustments.length === 0 && Object.keys(unknown.patch).length === 0);

// ---- 3. 矩阵自身完整性 ----
const protocolOf = new Map(BUILTIN_PROVIDERS.map((item) => [item.key, item.protocol]));
const protocols = new Set(Object.keys(raw.protocols));
const problems = [];

raw.models.forEach((item) => {
  if (!item.model || !item.provider) problems.push(`缺 provider/model: ${JSON.stringify(item)}`);
  if (!Array.isArray(item.tasks) || item.tasks.length === 0) problems.push(`${item.model} 缺 tasks`);
  if (item.image) {
    if (typeof item.image.multiRef !== 'number' || item.image.multiRef < 0) problems.push(`${item.model} multiRef 非法`);
    if (item.image.mask == null) problems.push(`${item.model} 缺 mask 声明`);
  }
  if (!item.image && !item.video) problems.push(`${item.model} 既无 image 也无 video 能力`);
});
const dupes = raw.models.map((item) => `${item.provider}/${item.model}`);
const uniqueDupes = dupes.filter((key, index) => dupes.indexOf(key) !== index);
if (uniqueDupes.length > 0) problems.push(`重复条目: ${uniqueDupes.join(', ')}`);

check('矩阵条目结构完整、无重复', problems.length === 0, problems.join('; '));
const missingProtocol = raw.models
  .filter((item) => !protocols.has(protocolOf.get(item.provider) || 'unknown'))
  .map((item) => `${item.provider}/${item.model}`);
check('每个模型所属协议都有默认能力', missingProtocol.length === 0, missingProtocol.join(', '));

// ---- 4. 与编译器联动：矩阵说 0 张，编译器必须全部转文字 ----
const refs = [
  { url: 'https://example.com/a.jpg', role: 'structure', label: '原立面' },
  { url: 'https://example.com/b.jpg', role: 'style', label: '风格参考' }
];
const withZero = compiler.compile({ prompt: '改造立面', references: refs, protocol: 'google', inlineLimit: 0 });
check(
  '矩阵限制 0 张时全部降级为文字约束',
  withZero.referencePlan.every((item) => item.delivery === 'described')
);
check('降级后输入依然完整', withZero.prompt.includes('原立面') && withZero.prompt.includes('风格参考'));

const withOne = compiler.compile({ prompt: '改造立面', references: refs, protocol: 'google', inlineLimit: 1 });
check('矩阵放宽到 1 张时恢复直传', withOne.referencePlan.filter((item) => item.delivery === 'inline').length === 1);

console.log(failed === 0 ? '\n全部通过' : `\n${failed} 项未通过`);
process.exit(failed === 0 ? 0 : 1);
