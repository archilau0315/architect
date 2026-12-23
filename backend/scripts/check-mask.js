/**
 * 蒙版链路自检（改造方案 E3 验收）
 * 跑法：node backend/scripts/check-mask.js
 * 覆盖：矩阵声明、拒绝策略文案、适配器是否真接了原生蒙版通道、任务链路透传
 */
const fs = require('fs');
const path = require('path');
const matrix = require('../providers/capability');

let failed = 0;
function check(name, condition, detail) {
  if (condition) {
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? ` → ${detail}` : ''}`);
  }
}

// ---- 1. 矩阵声明 ----
const gpt = matrix.checkMask('openai', 'gpt-image-1');
check('gpt-image-1 声明支持真蒙版', gpt.supported && !gpt.unknown);

const dalle = matrix.checkMask('openai', 'dall-e-3');
check('dall-e-3 明确拒绝蒙版', !dalle.supported);
check('拒绝时给出可操作建议', dalle.reason.includes('不支持蒙版局部重绘'));

const imagen = matrix.checkMask('google', 'imagen-3.0-generate-002');
check('imagen 明确拒绝蒙版', !imagen.supported);

const unknown = matrix.checkMask('openai', 'my-private-model');
check('未声明模型不拦截，交给适配器裁决', unknown.supported && unknown.unknown);

// ---- 2. 适配器静态契约 ----
const readProvider = (filename) => fs.readFileSync(path.join(__dirname, '..', 'providers', filename), 'utf8');

const openai = readProvider('openaiCompatible.js');
check('OpenAI 兼容协议上传 mask 字段', openai.includes("name: 'mask'"));
check('蒙版走 /images/edits 原生通道', openai.includes("'/images/edits'"));
check('没有"整图重生成再贴回"的痕迹', !openai.includes('composite') && !openai.includes('drawImage'));
check('蒙版缺原图时明确报错', openai.includes('蒙版局部重绘必须同时提供原图'));

const google = readProvider('google.js');
const agnes = readProvider('agnes.js');
check('Google 不支持蒙版时明确报错', google.includes('MASK_UNSUPPORTED'));
check('Agnes 不支持蒙版时明确报错', agnes.includes('MASK_UNSUPPORTED'));

// ---- 3. 任务链路 ----
const runner = fs.readFileSync(path.join(__dirname, '..', 'services', 'jobRunner.js'), 'utf8');
check('任务链路透传 mask 给适配器', runner.includes('mask: input.mask'));
check('先校验能力再调用上游', runner.indexOf('checkMask') > 0 && runner.indexOf('checkMask') < runner.indexOf('mask: input.mask'));
check('蒙版任务在 output 留痕', runner.includes('output.masked = true'));

console.log(failed === 0 ? '\n全部通过' : `\n${failed} 项未通过`);
process.exit(failed === 0 ? 0 : 1);
