/**
 * 变体对比自检（改造方案 E4 验收）
 * 跑法：node backend/scripts/check-variants.js
 * 覆盖：像素差算法、结构相似度、尺寸不一致不崩、读不到图不抛错、字段与接口已接好
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Jimp = require('jimp');
const variantService = require('../services/variantService');

let failed = 0;
function check(name, condition, detail) {
  if (condition) {
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? ` → ${detail}` : ''}`);
  }
}

const tmpDir = path.join(os.tmpdir(), 'kbit-variant-check');
fs.mkdirSync(tmpDir, { recursive: true });

async function solid(file, width, height, color) {
  const image = await Jimp.create(width, height, color);
  await image.writeAsync(file);
  return file;
}

async function stripes(file, vertical) {
  const image = await Jimp.create(64, 64, 0xffffffff);
  for (let y = 0; y < 64; y += 1) {
    for (let x = 0; x < 64; x += 1) {
      const band = vertical ? Math.floor(x / 8) : Math.floor(y / 8);
      if (band % 2 === 0) image.setPixelColor(0x000000ff, x, y);
    }
  }
  await image.writeAsync(file);
  return file;
}

(async () => {
  // ---- 1. 同色：完全一致 ----
  const red = await solid(path.join(tmpDir, 'red.png'), 64, 64, 0xff0000ff);
  const same = await variantService.compareVisual(red, red);
  check('同色两张像素差为 0', same.ok && same.pixelDiff === 0, JSON.stringify(same));
  check('纯色图没有轮廓，结构分记为无法比较', same.structureScore === null, String(same.structureScore));

  // ---- 2. 异色：差异度大于 0 ----
  const blue = await solid(path.join(tmpDir, 'blue.png'), 64, 64, 0x0000ffff);
  const diffColor = await variantService.compareVisual(red, blue);
  check('异色像素差大于 0', diffColor.ok && diffColor.pixelDiff > 0, String(diffColor.pixelDiff));
  check('差异度标注为非几何精度', String(diffColor.note).includes('非几何精度'), diffColor.note);

  // ---- 3. 尺寸不一致：照常出结果 ----
  const small = await solid(path.join(tmpDir, 'small.png'), 40, 90, 0xff0000ff);
  const mixed = await variantService.compareVisual(red, small);
  check('尺寸不一致不报错', mixed.ok === true, JSON.stringify(mixed));
  check('保留原图尺寸便于判断', mixed.sizeA === '64x64' && mixed.sizeB === '40x90', `${mixed.sizeA}/${mixed.sizeB}`);

  // ---- 4. 结构：条纹方向不同，结构分明显下降 ----
  const v = await stripes(path.join(tmpDir, 'v.png'), true);
  const h = await stripes(path.join(tmpDir, 'h.png'), false);
  const sameStruct = await variantService.compareVisual(v, v);
  const crossStruct = await variantService.compareVisual(v, h);
  check('同结构结构分接近 100', sameStruct.ok && sameStruct.structureScore >= 95, String(sameStruct.structureScore));
  check('横竖条纹结构分明显更低', crossStruct.ok && crossStruct.structureScore < 50, String(crossStruct.structureScore));

  // ---- 5. 图片不存在：返回原因，不抛错 ----
  const missing = await variantService.compareVisual(path.join(tmpDir, 'none.png'), red);
  check('读不到图时返回 ok:false 且带原因', missing.ok === false && Boolean(missing.reason), JSON.stringify(missing));

  // ---- 6. 静态契约：字段、接口、迁移脚本都已接好 ----
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const runner = require('./lib/runnerSource')();
  const routes = read('routes/jobs.js');
  const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'database', 'variants.sql'), 'utf8');

  check('任务落库变体组与父任务', runner.includes('variant_group_id = ?') && runner.includes('resolveVariantLinks'));
  check('缺列时降级不影响建任务', runner.includes('variant_group_id') && runner.includes('请先执行 database/variants.sql'));
  check('客户端能看到变体字段', routes.includes('variantGroupId: row.variant_group_id') && routes.includes('parentJobId: row.parent_job_id'));
  check('查询接口已注册', routes.includes("'/variants/:groupId'"));
  check('接口沿用任务读权限', routes.indexOf("'/variants/:groupId'") > 0 && routes.includes('canReadJob(req.studioUser.userId, row)'));
  check('可指定任意基准版本', routes.includes('req.query.baseline') && routes.includes('baselineInScope'));
  check('可挑选 2-4 张做对比卡', routes.includes('req.query.ids') && routes.includes('.slice(0, 4)'));
  check('对比项自带图注', routes.includes('caption: variantCaption(row'));
  check('迁移脚本可重复执行', sql.includes('information_schema.COLUMNS') && sql.includes('idx_job_variant'));

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(failed === 0 ? '\n全部通过' : `\n${failed} 项未通过`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((err) => {
  console.error('自检执行失败:', err);
  process.exit(1);
});
