/**
 * 设计语言库自检（改造方案 E6 验收）
 * 跑法：node backend/scripts/check-design-language.js
 * 覆盖：四类字段归一、继承覆写合并、提示词前缀、验收清单（含负向项）、缺表降级约定、接线契约
 */
const fs = require('fs');
const path = require('path');
const designLanguage = require('../services/designLanguageService');
const promptCompiler = require('../services/promptCompiler');
const skillService = require('../services/skillService');

let failed = 0;
function check(name, condition, detail) {
  if (condition) {
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? ` → ${detail}` : ''}`);
  }
}

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// ---- 1. 字段归一 ----
const materials = designLanguage.normalizeGroup('materials', {
  materials: '  深色木瓦、石材基座  ',
  construction: '',
  unknown: '不该保留'
});
check('已知字段保留并去空白', materials.materials === '深色木瓦、石材基座', JSON.stringify(materials));
check('空值不落库', !('construction' in materials), JSON.stringify(materials));
check('未知字段被丢弃', !('unknown' in materials), JSON.stringify(materials));

const constraints = designLanguage.normalizeGroup('constraints', {
  must: '石材基座，深色木瓦、石材基座',
  never: ['大面积高饱和渐变']
});
check('清单字符串按分隔符拆分', constraints.must.length === 2, JSON.stringify(constraints.must));
check('清单去重', new Set(constraints.must).size === constraints.must.length, JSON.stringify(constraints.must));
check('负向清单保留', constraints.never[0] === '大面积高饱和渐变', JSON.stringify(constraints.never));

// ---- 2. 库表行解析 ----
const row = {
  id: 7,
  name: '湖畔木瓦',
  scope: 'project',
  project_id: 3,
  parent_id: 2,
  enabled: 1,
  version: 2,
  materials_json: JSON.stringify({ materials: '深色木瓦' }),
  palette_json: '{不是合法 JSON',
  expression_json: JSON.stringify({ composition: '低视角、水平延展' }),
  constraints_json: JSON.stringify({ must: ['石材基座'], never: '假欧式线条' })
};
const parsed = designLanguage.parseLanguage(row);
check('坏 JSON 不抛错并降级为空', parsed && Object.keys(parsed.groups.palette).length === 0, JSON.stringify(parsed && parsed.groups.palette));
check('作用域与继承关系解析正确', parsed.scope === 'project' && parsed.projectId === 3 && parsed.parentId === 2, JSON.stringify(parsed));
check('负向清单从字符串归一成数组', parsed.groups.constraints.never[0] === '假欧式线条', JSON.stringify(parsed.groups.constraints));

// ---- 3. 继承与局部覆写 ----
const company = {
  groups: {
    materials: { materials: '石材基座', construction: '砌体外墙' },
    palette: { primary: '#5F7161' },
    expression: { lighting: '阴天柔光' },
    constraints: { must: ['石材基座'], never: ['大面积高饱和渐变'] }
  },
  rules: [{ type: 'contains', value: '留白', message: '缺少留白' }]
};
const branch = {
  groups: {
    palette: { primary: '#1F3A5F' },
    expression: { lighting: '清晨侧光' },
    constraints: { must: ['深色木瓦'] }
  },
  rules: [{ type: 'contains', value: '留白', message: '重复规则应去重' }]
};
const merged = designLanguage.mergeLanguage(company, branch);
check('项目覆写生效', merged.groups.palette.primary === '#1F3A5F', merged.groups.palette.primary);
check('未覆写字段继承公司值', merged.groups.materials.construction === '砌体外墙', merged.groups.materials.construction);
check('表达式字段被覆写', merged.groups.expression.lighting === '清晨侧光', merged.groups.expression.lighting);
check('必须清单取并集', merged.groups.constraints.must.length === 2, JSON.stringify(merged.groups.constraints.must));
check('禁止清单保留公司项', merged.groups.constraints.never.includes('大面积高饱和渐变'), JSON.stringify(merged.groups.constraints.never));
check('验收规则按类型+值去重', merged.rules.length === 1, JSON.stringify(merged.rules));

// ---- 4. 提示词前缀 ----
const resolved = {
  id: 7,
  name: '湖畔木瓦',
  scope: 'project',
  inherited: true,
  chain: [{ id: 1, name: '公司基础语言' }, { id: 7, name: '湖畔木瓦' }],
  groups: merged.groups,
  rules: merged.rules
};
const prefix = designLanguage.toPromptPrefix(resolved);
check('前缀含设计语言名称', prefix.includes('设计语言：湖畔木瓦'), prefix);
check('前缀标注继承链', prefix.includes('继承：公司基础语言 → 湖畔木瓦'), prefix);
check('前缀含四类标题', ['材质与构造', '色彩体系', '表达习惯', '规范约束'].every((label) => prefix.includes(label)), prefix);
check('未填写的字段不出现在前缀里（不写空项）', !prefix.includes('图面密度'), prefix);
check('负向清单出现在前缀里', prefix.includes('禁止出现：大面积高饱和渐变'), prefix);

// ---- 5. 编译进【风格与设计语言】输入位 ----
const compiled = promptCompiler.compile({ prompt: '湖畔住宅黄昏外景', style: prefix });
check('设计语言进入风格输入位', compiled.prompt.includes('\n【风格与设计语言】\n'), compiled.prompt.slice(0, 120));
check('用户诉求仍然保留', compiled.prompt.includes('湖畔住宅黄昏外景'), '');
const compiledAgain = promptCompiler.compile({ prompt: '湖畔住宅黄昏外景' });
check('不传设计语言时不出现该段落', !compiledAgain.prompt.includes('\n【风格与设计语言】\n'), '');
check('编译结果可复现（同一输入同一哈希）', compiled.trace.inputHash === promptCompiler.compile({ prompt: '湖畔住宅黄昏外景', style: prefix }).trace.inputHash, '');

// ---- 6. 验收清单 ----
const checklist = designLanguage.toChecklist(resolved);
const hasRule = (type, value) => checklist.some((rule) => rule.type === type && rule.value === value);
check('主色转成 contains 规则', hasRule('contains', '#1F3A5F'), JSON.stringify(checklist));
check('负向清单转成 notContains 规则', hasRule('notContains', '大面积高饱和渐变'), JSON.stringify(checklist));
check('必须要素转成 contains 规则', hasRule('contains', '深色木瓦'), JSON.stringify(checklist));
check('清单条数受上限保护', checklist.length <= 20, String(checklist.length));

const longSentence = designLanguage.toChecklist({
  groups: { constraints: { must: ['必须体现公司一贯的克制比例与克制的窗洞节奏，不要装饰'], never: [] } },
  rules: []
});
check('长句必须项不转规则（避免误报）', longSentence.length === 0, JSON.stringify(longSentence));

const verdict = skillService.validateRules(checklist, '主色 #1F3A5F，石材基座与深色木瓦，画面干净');
check('清单可直接交给技能校验范式执行', Array.isArray(verdict) && verdict.length === checklist.length, String(verdict.length));
check('缺失项能被识别为不通过', verdict.some((item) => !item.ok), JSON.stringify(verdict));
const passAll = skillService.validateRules([{ type: 'contains', value: '石材基座' }], '石材基座与木瓦');
check('满足项判定通过', passAll.every((item) => item.ok), JSON.stringify(passAll));

// ---- 7. 接线契约（静态） ----
const serviceSrc = read('services/designLanguageService.js');
check('服务声明了缺表降级', serviceSrc.includes('isMissing') && serviceSrc.includes('ER_NO_SUCH_TABLE'), '');
check('服务导出 resolve/前缀/清单', ['resolve,', 'toPromptPrefix', 'toChecklist', 'applyChecklist'].every((key) => serviceSrc.includes(key)), '');

const runnerSrc = require('./lib/runnerSource')();
check('出图链路调用设计语言', runnerSrc.includes('applyDesignLanguage(job, await applyAgent(job, parsedInput))'), '');
check('设计语言只在显式开启时注入', runnerSrc.includes('useDesignLanguage === true'), '');

const skillSrc = read('services/skillService.js');
check('技能类型已包含 design_language', skillSrc.includes("'design_language'"), '');

const briefSrc = read('services/briefService.js');
check('验收环节接上设计语言清单', briefSrc.includes('designLanguageService.applyChecklist'), '');

const serverSrc = read('server.js');
check('接口已挂载 /api/design-languages', serverSrc.includes("'/api/design-languages'"), '');

// 成果溯源：出图结果记下用了哪套语言，方案册附录能读出来
const traceSrc = read('services/studioExport/trace.js');
check('溯源附录输出设计语言', traceSrc.includes('设计语言：${trace.designLanguage.name}'), '');
const deckSrc = read('services/studioExport/deckSource.js');
check('溯源档案归一设计语言', deckSrc.includes('normalizeDesignLanguage(output && output.designLanguage)'), '');
check('出图结果携带设计语言', runnerSrc.includes('designLanguage: input.designLanguage || null'), '');
const cardSrc = fs.readFileSync(path.join(root, '..', 'src', 'studio', 'canvas', 'cardJobs.ts'), 'utf8');
check('画布出图跟随项目设计语言', cardSrc.includes('useDesignLanguage: projectId ? true : undefined'), '');
check('接口文件存在且导出 router', fs.existsSync(path.join(root, 'routes/designLanguage.js'))
  && read('routes/designLanguage.js').includes('module.exports = router'), '');

const sql = fs.readFileSync(path.join(root, '..', 'database', 'p2_design_language.sql'), 'utf8');
check('SQL 建表含四类字段', ['materials_json', 'palette_json', 'expression_json', 'constraints_json'].every((col) => sql.includes(col)), '');
check('SQL 支持继承列', sql.includes('`parent_id`'), '');
check('SQL 把 design_language 加进技能类型', sql.includes("''design_language''"), '');
check('SQL 可重复执行', sql.includes('information_schema.COLUMNS'), '');

console.log('');
if (failed === 0) {
  console.log('全部通过 / All checks passed');
} else {
  console.log(`失败 ${failed} 项 / ${failed} checks failed`);
}
process.exit(failed === 0 ? 0 : 1);
