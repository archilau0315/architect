#!/usr/bin/env node
/**
 * Studio 回归测试 / Studio regression tests
 * 用法: node tools/studio-tests.mjs
 * 需要先启动后端（可选，健康检查会跳过）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
const { getProgram } = require('../backend/services/areaProgramService');
const { buildPlanRelation } = require('../backend/services/planRelationService');
const { buildSiteLayout } = require('../backend/services/siteLayoutService');
const { buildOutline } = require('../backend/services/outlineService');
const { buildMaterials } = require('../backend/services/materialService');
const { buildSlides } = require('../backend/services/slidesService');
const { guardMoney } = require('../backend/services/factGuardService');
const { buildGeneratedText } = require('../backend/services/generatedContentService');
const { parseParams } = require('../backend/services/projectParamsService');
const { buildAllDrawings } = require('../backend/services/drawingService');
const { validateRules } = require('../backend/services/skillService');
const { OPERATIONS } = require('../backend/services/mediaService');

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
}

const total = 350;
const program = getProgram(total);
const sum = (list) => list.reduce((acc, item) => acc + item.area, 0);
const names = (list) => list.map((item) => item.name);

check('面积表：一层合计 175', sum(program.floor1) === 175, sum(program.floor1).toFixed(1));
check('面积表：二层合计 175', sum(program.floor2) === 175, sum(program.floor2).toFixed(1));
check('面积表：总计 350', sum(program.floor1) + sum(program.floor2) === total);
check('卧室 5 间', program.floor2.filter((i) => /主卧|次卧/.test(i.name)).length === 5);
const bathCount = [...program.floor1, ...program.floor2].filter((i) => /卫/.test(i.name)).length;
check('卫生间 5 个', bathCount === 5, String(bathCount));
check('车库 40㎡', program.floor1.some((i) => /车库/.test(i.name) && i.area === 40));

const custom = getProgram(280, { bedrooms: 4, bathrooms: 3, cars: 1 });
check('参数化：280㎡ 4卧3卫 单车位',
  sum(custom.floor1) === 140 && sum(custom.floor2) === 140 &&
  custom.floor2.filter((i) => /主卧|次卧/.test(i.name)).length === 4 &&
  [...custom.floor1, ...custom.floor2].filter((i) => /卫/.test(i.name)).length === 3 &&
  custom.floor1.some((i) => i.name === '车库（单车位）'));

const lind = parseParams({
  designConditions: '建筑面积350平米，两层，5间卧室，5个卫生间，车库要能停两辆小汽车。',
  siteAnalysis: '用地面积 1103.7㎡；标高：散点 53.1–54.9m，北高南低，高差约 1.8m；±0.00 设 54.3m。'
});
check('参数解析：Lindfield',
  lind.totalArea === 350 && lind.siteArea === 1103.7 && lind.lotW === 40 && lind.lotH === 27.6 &&
  lind.bedrooms === 5 && lind.bathrooms === 5 && lind.cars === 2 && lind.levelDrop === 1.8 && lind.datum === 54.3);


const plan = buildPlanRelation({ total });
check('平面关系：引用一层 175.0', plan.includes('175.0') && plan.includes('一层'));
check('平面关系：房间逐项一致', program.floor1.concat(program.floor2).every((i) => plan.includes(i.name) && plan.includes(i.area.toFixed(1))));
check('平面关系：5 卫说明', plan.includes('卫生间 5 个'));

const site = buildSiteLayout({ total });
check('总图：基底 175/层', site.includes('175.0㎡/层') && site.includes('350㎡'));
check('总图：车库 40㎡', site.includes('40㎡') && !site.includes('42㎡'));
check('总图：尺寸校核', site.includes('28.5m') && site.includes('19m'));
check('总图：两方案', site.includes('方案 A') && site.includes('方案 B'));

const outline = buildOutline({ total, site: '红线、道路、标高' });
check('大纲：350㎡ 与 175/175', outline.includes('350㎡') && outline.includes('175.0'));
check('大纲：主卧套间 33.0', outline.includes('33.0'));
check('大纲：钢木石', outline.includes('钢') && outline.includes('木') && outline.includes('石材'));
check('大纲：12 页', (outline.match(/\*\*P\d+/g) || []).length === 12);

const materials = buildMaterials();
check('材料：5 种主材', materials.includes('钢框架') && materials.includes('木格栅') && materials.includes('石材') && materials.includes('金属坡屋顶'));

const slides = buildSlides();
check('版式：12 页建议', (slides.match(/\| P\d+/g) || []).length === 12);

const guarded = guardMoney('建议单方造价约 $3500/㎡。', '甲方要求：350平米');
check('金额校验：无来源金额标记', guarded.flags.length === 1 && guarded.text.includes('〔待核实〕'));
const kept = guardMoney('总建筑面积 350 平米。', '350平米');
check('金额校验：有来源不误伤', kept.flags.length === 0);

const siteText = '1. 红线：红色边界。\n2. 退界：无标注。\n3. 标高：53.1–54.9m。\n4. 道路：东侧。\n5. 邻建：北侧住宅。';
const constraints = buildGeneratedText('research', { total, project: { site_analysis: siteText } });
check('场地约束：5 条', (constraints.match(/^\d\. \*\*/gm) || []).length === 5);
const narrative = buildGeneratedText('strategy', { total, project: { design_conditions: '350平米，5间卧室，5个卫生间，钢、木和石材' } });
check('概念叙事：面积与材料', narrative.includes('350㎡') && narrative.includes('钢') && narrative.includes('木'));
const visuals = buildGeneratedText('visual', { total });
check('主视觉：3 张', (visuals.match(/\*\*0\d/g) || []).length === 3);
const page = buildGeneratedText('page', { total, project: { site_analysis: siteText } });
check('提案页：含 SVG 与面积表', page.includes('<svg') && page.includes('面积分配') && page.includes('175.0'));
const review = buildGeneratedText('review', { total });
check('验收清单：5 卧 5 卫', review.includes('5 间 ✔') && review.includes('5 个 ✔'));

const drawings = buildAllDrawings({ total, params: { lotW: 40, lotH: 27.6, siteArea: 1103.7, datum: 54.3, levelDrop: 1.8, floors: 2 } });
check('图纸：平面/剖面/立面',
  Boolean(drawings.svgs.floor1 && drawings.svgs.floor2 && drawings.svgs.section && drawings.svgs.elevation) &&
  drawings.svgs.floor1.includes('客厅') && drawings.svgs.section.includes('54.3m') && drawings.svgs.elevation.includes('坡屋顶'));
check('提案页：嵌入图纸', page.includes('平面 / 剖面 / 立面') && page.includes('一层平面'));

const rulePass = validateRules([{ type: 'contains', value: '答案' }, { type: 'regex', value: 'P1' }], '答案 P1');
check('技能规则：全部通过', rulePass.every((r) => r.ok));
const ruleFail = validateRules([{ type: 'contains', value: '不存在' }, { type: 'min', value: 100 }], '短');
check('技能规则：失败检出', ruleFail.every((r) => !r.ok));

check('媒体能力：7 个操作', Object.keys(OPERATIONS).length === 7 && Boolean(OPERATIONS['sketch-to-render'] && OPERATIONS['masterplan-birdseye']));

const base = process.env.STUDIO_BASE || 'http://127.0.0.1:3001';
try {
  const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(3000) });
  check('后端健康检查', res.ok, `HTTP ${res.status}`);
} catch {
  console.log('SKIP  后端健康检查（服务未启动）');
}

console.log(failed === 0 ? '\n全部通过 / all checks passed' : `\n${failed} 项失败 / ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
