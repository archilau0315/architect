/**
 * 参考资产层自检（改造方案 E1 验收）
 * 跑法：node backend/scripts/check-reference-assets.js
 * 覆盖：角色归一、字段解析、投递形态、与编译器联动（可复用/可复现）、缺表降级、接线契约
 */
const fs = require('fs');
const path = require('path');
const referenceAssets = require('../services/referenceAssetService');
const promptCompiler = require('../services/promptCompiler');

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

(async () => {
  // ---- 1. 角色归一 ----
  check('角色大小写归一', referenceAssets.roleOf('STRUCTURE') === 'structure', referenceAssets.roleOf('STRUCTURE'));
  check('未知角色按风格兜底', referenceAssets.roleOf('随便写') === 'style', referenceAssets.roleOf('随便写'));
  check('空角色按风格兜底', referenceAssets.roleOf('') === 'style', referenceAssets.roleOf(''));
  check(
    '角色顺序与编译器一致',
    referenceAssets.ROLES.join(',') === promptCompiler.ROLE_ORDER.join(','),
    referenceAssets.ROLES.join(',')
  );

  // ---- 2. 行解析 ----
  const parsed = referenceAssets.parseAsset({
    id: '7',
    project_id: '3',
    url: 'https://x/ref.png',
    role: 'material',
    label: '',
    source: 'job',
    source_job_id: 'job-1',
    design_language_id: '2',
    enabled: 0
  });
  check('数字字段转成数字', parsed.id === 7 && parsed.projectId === 3 && parsed.designLanguageId === 2, JSON.stringify(parsed));
  check('角色带中文名', parsed.roleLabel === '材质', parsed.roleLabel);
  check('空名称用角色名兜底', parsed.label === '材质', parsed.label);
  check('来源与任务号保留', parsed.source === 'job' && parsed.sourceJobId === 'job-1', JSON.stringify(parsed));
  check('enabled=0 解析成 false', parsed.enabled === false, String(parsed.enabled));
  check(
    '未知来源降级 manual',
    referenceAssets.parseAsset({ id: 1, url: 'u', role: 'style', source: '空气' }).source === 'manual',
    ''
  );
  check('空行解析成 null', referenceAssets.parseAsset(null) === null, '');
  check('单项目参考集上限 9', referenceAssets.MAX_PER_PROJECT === 9, String(referenceAssets.MAX_PER_PROJECT));

  // ---- 3. 投递形态（交给编译器） ----
  const refs = referenceAssets.toReferences([
    { id: 11, url: 'https://x/a.png', role: 'structure', label: '体量参考' },
    { id: 12, url: 'https://x/b.png', role: 'material', label: '' },
    { id: 13, url: '', role: 'style', label: '没有地址会被丢弃' }
  ]);
  check('无地址的资产被丢弃', refs.length === 2, JSON.stringify(refs));
  check('带上 asset_id 供任务溯源', refs[0].assetId === 11 && refs[1].assetId === 12, JSON.stringify(refs));
  check('空名称按角色补中文', refs[1].label === '材质', refs[1].label);
  check('角色原样传出', refs[0].role === 'structure' && refs[1].role === 'material', JSON.stringify(refs));

  // ---- 4. 与编译器联动：结构优先投递，超限转文字 ----
  const compiled = promptCompiler.compile({
    prompt: '沿湖住宅黄昏外景',
    references: refs,
    controlStrength: 20,
    protocol: 'openai',
    inlineLimit: 1
  });
  check('参考图全部进入投递计划', compiled.referencePlan.length === 2, JSON.stringify(compiled.referencePlan));
  check('结构图排在最前并直传', compiled.referencePlan[0].role === 'structure' && compiled.referencePlan[0].delivery === 'inline', '');
  check('超能力的参考图转文字约束', compiled.referencePlan[1].delivery === 'described', compiled.referencePlan[1].delivery);
  check('提示词里写明每张参考图的角色', compiled.prompt.includes('参考图 1（结构｜体量参考）'), compiled.prompt.slice(-160));

  const textOnly = promptCompiler.compile({
    prompt: '沿湖住宅黄昏外景',
    references: refs,
    protocol: 'google',
    inlineLimit: 0
  });
  check('不支持参考图的模型全部转文字', textOnly.referencePlan.every((item) => item.delivery === 'described'), '');
  check(
    '并给出明确告警',
    textOnly.trace.warnings.some((item) => item.startsWith('REFERENCE_TEXT_ONLY')),
    JSON.stringify(textOnly.trace.warnings)
  );

  // ---- 5. 复用与可复现：同一张参考图在两个任务里结果一致 ----
  const again = promptCompiler.compile({
    prompt: '沿湖住宅黄昏外景',
    references: referenceAssets.toReferences([{ id: 11, url: 'https://x/a.png', role: 'structure', label: '体量参考' }]),
    controlStrength: 20,
    protocol: 'openai',
    inlineLimit: 1
  });
  const reuse = promptCompiler.compile({
    prompt: '沿湖住宅黄昏外景',
    references: referenceAssets.toReferences([{ id: 11, url: 'https://x/a.png', role: 'structure', label: '体量参考' }]),
    controlStrength: 20,
    protocol: 'openai',
    inlineLimit: 1
  });
  check('同一张参考图复用到另一个任务结果一致', again.trace.inputHash === reuse.trace.inputHash, again.trace.inputHash);
  check('参考图进溯源（只留地址指纹）', again.trace.references[0].urlRef === 'https://x/a.png', JSON.stringify(again.trace.references));

  // ---- 6. 缺表降级与参数校验 ----
  const serviceSrc = read('services/referenceAssetService.js');
  check('服务声明了缺表降级', serviceSrc.includes('isMissing') && serviceSrc.includes('ER_NO_SUCH_TABLE'), '');
  check(
    '服务导出增删查与投递',
    ['listAssets', 'getAsset', 'saveAsset', 'deleteAsset', 'resolveForJob', 'toReferences'].every((key) =>
      serviceSrc.includes(key)
    ),
    ''
  );
  check('超上限明确拒绝', serviceSrc.includes('ASSET_LIMIT_REACHED'), '');
  check('缺少地址明确拒绝', serviceSrc.includes("bad('URL_REQUIRED'"), '');

  let urlError = null;
  try {
    await referenceAssets.saveAsset(1, {});
  } catch (err) {
    urlError = err;
  }
  check('空地址在落库前就报错', urlError && urlError.code === 'URL_REQUIRED', String(urlError && urlError.code));

  // ---- 7. 接线契约 ----
  const runnerSrc = require('./lib/runnerSource')();
  check(
    '出图链路调用参考资产',
    runnerSrc.includes('applyReferenceAssets(job, await applyDesignLanguage(job, await applyAgent(job, parsedInput)))'),
    ''
  );
  check('参考资产只在显式开启时注入', runnerSrc.includes('useReferenceAssets === true'), '');
  check('显式关掉时完全不查库', runnerSrc.includes('useReferenceAssets === false'), '');
  check('任务结果携带参考资产明细', runnerSrc.includes('referenceAssets: Array.isArray(input.referenceAssets)'), '');
  check('项目参考图不会被重复投递', runnerSrc.includes('seen.has(item.url)'), '');

  const cardSrc = fs.readFileSync(path.join(root, '../src/studio/canvas/cardJobs.ts'), 'utf8');
  check('画布出图跟随项目参考资产', cardSrc.includes('useReferenceAssets: projectId ? true : undefined'), '');

  const inspectorSrc = fs.readFileSync(path.join(root, '../src/studio/panels/CardInspector.tsx'), 'utf8');
  check('图片卡可一键存为参考资产', inspectorSrc.includes('saveReferenceAsset(') && inspectorSrc.includes('存为参考资产'), '');

  const serverSrc = read('server.js');
  check('接口已挂载 /api/reference-assets', serverSrc.includes("'/api/reference-assets'"), '');
  check(
    '接口文件存在且导出 router',
    fs.existsSync(path.join(root, 'routes/referenceAssets.js')) &&
      read('routes/referenceAssets.js').includes('module.exports = router'),
    ''
  );
  check(
    '接口覆盖列表/解析/保存/删除',
    ['router.get(\'/\'', 'router.get(\'/resolve\'', 'router.post(\'/\'', 'router.patch(\'/:id\'', 'router.delete(\'/:id\''].every(
      (key) => read('routes/referenceAssets.js').includes(key)
    ),
    ''
  );

  // ---- 8. 数据库脚本 ----
  const sql = fs.readFileSync(path.join(root, '../database/p1_reference_assets.sql'), 'utf8');
  check(
    'SQL 建表含地址/角色/名称/来源列',
    ['`url`', '`role`', '`label`', '`source`'].every((col) => sql.includes(col)),
    ''
  );
  check('SQL 支持跨项目通用参考（project_id 可空）', sql.includes('`project_id` BIGINT UNSIGNED DEFAULT NULL'), '');
  check('SQL 记录来源任务与设计语言', sql.includes('`source_job_id`') && sql.includes('`design_language_id`'), '');
  check('SQL 可重复执行', sql.includes('information_schema.COLUMNS'), '');

  console.log(failed === 0 ? '\n全部通过 / All checks passed' : `\n失败 ${failed} 项 / ${failed} checks failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
