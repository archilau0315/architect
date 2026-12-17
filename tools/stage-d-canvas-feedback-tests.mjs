#!/usr/bin/env node
/**
 * Stage D-03 补充测试：反馈写入画布卡片（最近画布文档）并保留任务回写
 * 用法：node tools/stage-d-canvas-feedback-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const feedback = require('../backend/services/feedbackService');
const USER = 'stage-d-canvas-feedback-user';

async function cleanup() {
  await db.query('DELETE FROM kbit_studio_documents WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_task_feedback WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_task_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const [p] = await db.query("INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, 'D03 画布反馈')", [USER]);
    const [b] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, 'D03 画布任务单', 'approved')", [USER, p.insertId]);
    const [it] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'review', 'D03 任务', '校核', 'review', 'none')", [b.insertId, USER]);
    const [run] = await db.query("INSERT INTO kbit_task_runs (user_id, project_id, task_id, run_no, status) VALUES (?, ?, ?, 1, 'succeeded')", [USER, p.insertId, it.insertId]);
    const template = {
      x: 100, y: 100, rotation: 0, isLocked: false, opacity: 1, meta: {}, id: 'shape:template', type: 'studio-card',
      props: { w: 380, h: 340, kind: 'chat', title: '模板', prompt: '', status: 'succeeded', text: '', imagesJson: '[]', videoUrl: '', fileUrl: '', jobId: '', error: '' },
      parentId: 'page:page', index: 'a1', typeName: 'shape'
    };
    const snapshot = { editor: { document: { store: { 'shape:template': template } } } };
    const [doc] = await db.query("INSERT INTO kbit_studio_documents (user_id, project_id, title, snapshot_json, version) VALUES (?, ?, 'D03 画布', ?, 1)", [USER, p.insertId, JSON.stringify(snapshot)]);

    const fb = await feedback.addFeedback(USER, run.insertId, { verdict: 'reject', comment: '层高需要调整' });
    check('反馈返回画布卡片信息', fb.canvas?.documentId === doc.insertId && Boolean(fb.canvas?.shapeId));
    const [docs] = await db.query('SELECT snapshot_json, version FROM kbit_studio_documents WHERE id = ?', [doc.insertId]);
    const after = JSON.parse(docs[0].snapshot_json);
    const card = after.editor.document.store[fb.canvas.shapeId];
    check('画布文档版本递增', Number(docs[0].version) === 2);
    check('反馈卡片已写入画布 store', Boolean(card) && card.type === 'studio-card');
    check('反馈卡片带 feedback 元数据', card?.meta?.feedback?.verdict === 'reject' && card?.meta?.feedback?.taskRunId === run.insertId && card?.meta?.feedback?.taskId === it.insertId);
    check('反馈卡片显示反馈内容', String(card?.props?.text || '').includes('层高需要调整') && card?.props?.status === 'succeeded');

    const fb2 = await feedback.addFeedback(USER, run.insertId, { verdict: 'approve', comment: '调整后通过' });
    const [docs2] = await db.query('SELECT snapshot_json, version FROM kbit_studio_documents WHERE id = ?', [doc.insertId]);
    const store2 = JSON.parse(docs2[0].snapshot_json).editor.document.store;
    check('多次反馈生成多张卡片', Boolean(store2[fb2.canvas.shapeId]) && Boolean(store2[fb.canvas.shapeId]) && Number(docs2[0].version) === 3);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage D-03（画布反馈卡）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
