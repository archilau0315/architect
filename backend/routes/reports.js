/**
 * E-03 汇报装配接口，挂载 /api/reports
 *   POST /assemble { projectId, title }
 *   GET  /?projectId=
 *   GET  /compare?projectId=&a=&b=
 *   GET  /:id
 *   POST /:id/sections { section, content, title? }
 *   POST /:id/export
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const reports = require('../services/reportService');
const retro = require('../services/retroService');

function handle(res, err, fallbackCode, fallbackMessage) {
  const map = { PROJECT_NOT_FOUND: [404, '项目不存在或无权访问'], REPORT_NOT_FOUND: [404, '汇报版本不存在或无权访问'], VALIDATION_FAILED: [400, '参数不合法'] };
  if (map[err.code]) return res.status(map[err.code][0]).json({ error: { code: err.code, message: map[err.code][1] } });
  console.error(`[Reports] ${fallbackCode}:`, err.message);
  return res.status(500).json({ error: { code: fallbackCode, message: fallbackMessage } });
}

router.post('/assemble', requireStudioUser, async (req, res) => {
  try { res.json(await reports.assembleReport(req.studioUser.userId, Number(req.body?.projectId), { title: req.body?.title || '项目汇报' })); }
  catch (err) { handle(res, err, 'REPORT_ASSEMBLE_FAILED', '汇报装配失败'); }
});

router.post('/retro', requireStudioUser, async (req, res) => {
  try { res.json(await retro.generateRetroCandidate(req.studioUser.userId, Number(req.body?.projectId))); }
  catch (err) { handle(res, err, 'RETRO_GENERATE_FAILED', '项目复盘候选生成失败'); }
});

router.get('/compare', requireStudioUser, async (req, res) => {  try { res.json(await reports.compareReports(req.studioUser.userId, Number(req.query.projectId), Number(req.query.a), Number(req.query.b))); }
  catch (err) { handle(res, err, 'REPORT_COMPARE_FAILED', '汇报版本比较失败'); }
});

router.get('/', requireStudioUser, async (req, res) => {
  try { res.json({ reports: await reports.listReports(req.studioUser.userId, Number(req.query.projectId)) }); }
  catch (err) { handle(res, err, 'REPORT_LIST_FAILED', '汇报列表加载失败'); }
});

router.get('/:id', requireStudioUser, async (req, res) => {
  try { res.json(await reports.getReport(req.studioUser.userId, Number(req.params.id))); }
  catch (err) { handle(res, err, 'REPORT_READ_FAILED', '汇报读取失败'); }
});

router.post('/:id/sections', requireStudioUser, async (req, res) => {
  try { res.json(await reports.updateSection(req.studioUser.userId, Number(req.params.id), req.body || {})); }
  catch (err) { handle(res, err, 'REPORT_SECTION_FAILED', '汇报章节修改失败'); }
});

router.post('/:id/export', requireStudioUser, async (req, res) => {
  try { res.json(await reports.exportReportZip(req.studioUser.userId, Number(req.params.id))); }
  catch (err) { handle(res, err, 'REPORT_EXPORT_FAILED', '汇报离线包导出失败'); }
});

module.exports = router;
