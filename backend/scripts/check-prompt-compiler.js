/**
 * Prompt 编译器自检（改造方案 E2.3 验收）
 * 跑法：node backend/scripts/check-prompt-compiler.js
 * 覆盖：输入不丢失、两次编译一致、换协议仍完整、base64 不进任务表、控制轴分档
 */
const compiler = require('../services/promptCompiler');

let failed = 0;
function check(name, condition, detail) {
  if (condition) {
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? ` → ${detail}` : ''}`);
  }
}

const DATA_URL = `data:image/png;base64,${Buffer.from('fake-structure-image').toString('base64')}`;

const fullInput = {
  prompt: '把这张立面改成湖畔度假屋，两层挑檐，面向西侧湖面。',
  note: '屋顶用深灰金属直立锁边，檐口出挑 1.2 米。',
  brief: '项目位于湖岸坡地，甲方要求低维护材料，主卧朝湖。',
  skills: [
    { name: '材料真实性', rule: '只使用可施工的真实材料，禁止贴图式拼接' },
    { name: '图纸规范', rule: '立面开窗需符合 900mm 模数' }
  ],
  style: '北欧极简，木饰面 + 深灰金属屋面，克制的色彩',
  references: [
    { url: 'https://example.com/ref-a.jpg', role: 'style', label: '参考项目 A 的整体气质' },
    { url: DATA_URL, role: 'structure', label: '原有立面草图' },
    { url: 'https://example.com/stone.jpg', role: 'material', label: '毛石墙样品' }
  ],
  controlStrength: 30,
  protocol: 'openai'
};

// ---- 用例 1：全字段编译，一个都不能丢 ----
let result;
try {
  result = compiler.compile(fullInput);
} catch (err) {
  console.log(`FAIL  编译抛错 → ${err.code}: ${err.message}`);
  process.exit(1);
}

const flat = result.prompt.replace(/\s+/g, ' ');
check('用户诉求进入提示词', flat.includes('湖畔度假屋'));
check('补充说明进入提示词', flat.includes('直立锁边'));
check('项目背景进入提示词', flat.includes('低维护材料'));
check('技能规则进入提示词', flat.includes('材料真实性') && flat.includes('900mm 模数'));
check('风格语言进入提示词', flat.includes('北欧极简'));
check('控制强度数值进入提示词', flat.includes('30/100'));
check('三段参考资产都在提示词里', [1, 2, 3].every((i) => flat.includes(`参考图 ${i}`)));
check('结构图优先成为直传基准图', result.referencePlan[0].role === 'structure' && result.referencePlan[0].delivery === 'inline');
check('单图协议的其余参考转文字约束', result.referencePlan.slice(1).every((item) => item.delivery === 'described'));
check('负向提示词非空且已进提示词', result.negative.length > 0 && flat.includes('不要出现'));
check('溯源信息含编译器版本与输入指纹', result.trace.compiler === compiler.VERSION && result.trace.inputHash.length === 32);

// ---- 用例 2：同输入两次编译结果完全一致 ----
const again = compiler.compile(JSON.parse(JSON.stringify(fullInput)));
check(
  '两次编译结果逐字节一致（可复现）',
  JSON.stringify(compiler.toStorable(result)) === JSON.stringify(compiler.toStorable(again))
);

// ---- 用例 3：换协议后输入依然完整 ----
const googleResult = compiler.compile({ ...fullInput, protocol: 'google' });
const googleFlat = googleResult.prompt.replace(/\s+/g, ' ');
check('换协议后仍包含全部用户字段', googleFlat.includes('直立锁边') && googleFlat.includes('900mm 模数') && googleFlat.includes('北欧极简'));
check('不支持直传的协议全部降级为文字约束', googleResult.referencePlan.every((item) => item.delivery === 'described'));
check(
  '降级有明确告警，不静默丢弃',
  googleResult.trace.warnings.some((item) => item.startsWith('REFERENCE_TEXT_ONLY'))
);

// ---- 用例 4：落库版本不含 base64 ----
const storable = JSON.stringify(compiler.toStorable(result));
check('落库版本不含 base64', !storable.includes('base64,'));
check('落库版本保留参考图指纹', storable.includes('data:image/png#'));

// ---- 用例 5：控制轴分档与控制轴异常值兜底 ----
check('0 分走保结构', compiler.controlOf(0).band === 'strict');
check('30 分走保结构', compiler.controlOf(30).band === 'strict');
check('31 分走平衡', compiler.controlOf(31).band === 'balanced');
check('70 分走平衡', compiler.controlOf(70).band === 'balanced');
check('71 分走鼓励改形', compiler.controlOf(71).band === 'loose');
check('100 分走鼓励改形', compiler.controlOf(100).band === 'loose');
check('非法值兜底为 50', compiler.controlOf('abc').value === 50);
check('越界值被夹住', compiler.controlOf(-20).value === 0 && compiler.controlOf(999).value === 100);

// ---- 用例 6：缺少用户诉求必须报错 ----
let threw = null;
try {
  compiler.compile({ prompt: '   ', note: '只有补充说明' });
} catch (err) {
  threw = err;
}
check('空诉求被拒绝', Boolean(threw) && threw.code === 'PROMPT_REQUIRED');

console.log(failed === 0 ? '\n全部通过' : `\n${failed} 项未通过`);
process.exit(failed === 0 ? 0 : 1);
