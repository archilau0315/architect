/**
 * 方案册自检（改造方案 E5 验收）
 * 跑法：node backend/scripts/check-deck.js
 * 覆盖：页数骨架、模板令牌、溯源附录、旧导出接口兼容、参数一致可复现
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Jimp = require('jimp');
const { buildSpec } = require('../services/studioExport/deckSource');
const { buildDeck, buildPptx } = require('../services/studioExport');
const { getTheme, css } = require('../services/studioExport/theme');
const { STUDIO_DIR } = require('../services/studioAssets');

let failed = 0;
function check(name, condition, detail) {
  if (condition) {
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? ` → ${detail}` : ''}`);
  }
}

const tmpDir = path.join(os.tmpdir(), 'kbit-deck-check');
fs.mkdirSync(tmpDir, { recursive: true });
const created = [];

async function solid(name, color) {
  const file = path.join(tmpDir, name);
  const image = await Jimp.create(320, 180, color);
  await image.writeAsync(file);
  return file;
}

const deckInput = (images, templateKey) => ({
  templateKey,
  title: '湖畔住宅方案册',
  subtitle: '概念方向比选',
  company: 'KBIT 建筑',
  date: '2026-12-23',
  brief: {
    conditions: ['用地 1200㎡', '建筑面积 350㎡', '两层'],
    assumptions: ['北侧退界按 3m 计']
  },
  metrics: [
    { label: '建筑面积', value: '350 ㎡', note: '按设计条件' },
    { label: '层数', value: '2 层', note: '' }
  ],
  directions: images.map((file, index) => ({
    title: `方向${index + 1} · ${['内向庭院', '悬挑露台', '坡地退台'][index] || '方案'}`,
    caption: '南向采光，客厅通高',
    material: '清水混凝土 + 木格栅',
    imageUrl: file,
    trace: {
      jobId: `job-${index + 1}`,
      model: 'gpt-image-1',
      providerKey: 'openai',
      prompt: '湖畔住宅，两层，清水混凝土与木格栅，南向大面开窗',
      controlStrength: 30,
      references: [{ role: 'structure', label: '参考结构', delivery: 'inline' }],
      skills: ['site-plan'],
      masked: index === 0,
      size: '1024x1024'
    }
  })),
  compare: images.slice(0, 3).map((file, index) => ({
    caption: `方向${index + 1}`,
    imageUrl: file,
    diff: { ok: true, pixelDiff: 12.5 + index, structureScore: 88.2 - index }
  }))
});

(async () => {
  const images = [
    await solid('d1.png', 0x2f4f4fff),
    await solid('d2.png', 0x8b5a2bff),
    await solid('d3.png', 0x556b2fff)
  ];

  // ---- 1. 数据整理：页数与骨架 ----
  const spec = await buildSpec(deckInput(images, 'B'), { userId: 'test-user' });
  // 封面 1 + 设计条件 1 + 方向对比 1 + 方向 3 + 指标 1 + 溯源 1 = 8
  check('页数骨架正确', spec.pageCount === 8, String(spec.pageCount));
  check('默认模板为 B', spec.templateKey === 'B', spec.templateKey);
  check('方向数量不超过上限', spec.directions.length === 3, String(spec.directions.length));
  check('溯源条目齐全', spec.directions.every((item) => item.trace.model && item.trace.prompt));
  check('差异度声明在册内', String(spec.note).includes('非几何精度'), spec.note);

  // ---- 2. 模板令牌：B 用灰绿，不用红 ----
  const themeB = getTheme('B');
  const themeA = getTheme('A');
  check('模板 B 强调色为灰绿 #5F7161', css(themeB.accent) === '#5F7161', css(themeB.accent));
  check('模板 A 强调色为荧光绿 #39FF14', css(themeA.accent) === '#39FF14', css(themeA.accent));
  check('模板 B 为浅底深字', themeB.background === 'FFFFFF' && themeB.ink === '111111');

  // ---- 3. 同一输入两次整理结果一致（可复现） ----
  const specAgain = await buildSpec(deckInput(images, 'B'), { userId: 'test-user' });
  check('同参数结果可复现', JSON.stringify(spec) === JSON.stringify(specAgain));

  // ---- 4. 真实产出：PPTX + 单文件 HTML ----
  const deck = await buildDeck({
    deck: deckInput(images, 'B'),
    userId: 'test-user',
    filename: 'check-deck.pptx',
    htmlFilename: 'check-deck.html'
  });
  const pptxPath = path.join(STUDIO_DIR, 'check-deck.pptx');
  const htmlPath = path.join(STUDIO_DIR, 'check-deck.html');
  created.push(pptxPath, htmlPath);

  check('PPTX 页数含附录', deck.slideCount === 8, String(deck.slideCount));
  check('正文页 7 页 + 溯源 1 页', deck.bodyPages === 7 && deck.tracePages === 1, `${deck.bodyPages}/${deck.tracePages}`);
  check('PPTX 文件已落盘', fs.existsSync(pptxPath) && fs.statSync(pptxPath).size > 5000, fs.existsSync(pptxPath) ? String(fs.statSync(pptxPath).size) : 'missing');

  const html = fs.readFileSync(htmlPath, 'utf8');
  check('HTML 为单文件完整文档', html.startsWith('<!DOCTYPE html>') && html.includes('</html>'));
  check('HTML 带溯源附录', html.includes('附录 · 溯源') && html.includes('<details'));
  check('HTML 带差异度声明', html.includes('非几何精度'));
  check('HTML 用模板 B 灰绿', html.includes('#5F7161'));

  // ---- 5. 模板 A 也能出册 ----
  const deckA = await buildDeck({
    deck: deckInput(images, 'A'),
    userId: 'test-user',
    filename: 'check-deck-a.pptx',
    htmlFilename: 'check-deck-a.html'
  });
  created.push(path.join(STUDIO_DIR, 'check-deck-a.pptx'), path.join(STUDIO_DIR, 'check-deck-a.html'));
  check('模板 A 出册页数一致', deckA.slideCount === 8 && deckA.templateKey === 'A', `${deckA.slideCount}/${deckA.templateKey}`);

  // ---- 6. 旧接口完全兼容 ----
  const legacy = await buildPptx({
    title: '旧版大纲',
    slides: [{ title: '第一页', bullets: ['要点一', '要点二'] }],
    filename: 'check-legacy.pptx'
  });
  const legacyPath = path.join(STUDIO_DIR, 'check-legacy.pptx');
  created.push(legacyPath);
  check('旧 buildPptx 仍按 slides+1 页', legacy.slideCount === 2 && fs.existsSync(legacyPath), String(legacy.slideCount));

  // ---- 7. 空册子明确报错，不产出空文件 ----
  let emptyCode = '';
  try {
    await buildDeck({ deck: { title: '空册', directions: [] }, userId: 'test-user', filename: 'check-empty.pptx' });
  } catch (err) {
    emptyCode = err.code || '';
  }
  check('没有效果图时明确报 EMPTY_DECK', emptyCode === 'EMPTY_DECK', emptyCode);

  // ---- 8. 静态契约：任务链路与接口校验已接好 ----
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const runner = require('./lib/runnerSource')();
  const routes = read('routes/jobs.js');
  check('ppt 任务支持 deck 分支', runner.includes('input.deck && typeof input.deck') && runner.includes('buildDeck('));
  check('方案册同时产出 PPTX 与 HTML', runner.includes("kind: 'pptx'") && runner.includes("kind: 'html'"));
  check('创建任务放行 deck 入参', routes.includes('input.deck && typeof input.deck ==='));

  created.forEach((file) => {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  });
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(failed === 0 ? '\n全部通过' : `\n${failed} 项未通过`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((err) => {
  console.error('自检执行失败:', err);
  process.exit(1);
});
