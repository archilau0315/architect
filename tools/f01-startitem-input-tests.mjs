#!/usr/bin/env node
/**
 * F-01 回归：startItem 读取任务项后必须把 title/instruction 传入 jobRunner.createJob
 * 背景：RBAC 改造时误把 db.query 返回值当 rows，导致 messages content=undefined；
 * 用 stub 模型与 stub jobRunner，不调用外部模型、不真正排队。
 * 用法：node tools/f01-startitem-input-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.STUDIO_V2_RBAC = 'false';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
let USER = '';
let captured = null;
let briefId = null;
let targetToReturn = { providerKey: 'stub', model: 'stub-model' };

async function cleanup() {
  if (!USER) return;
  await db.query('DELETE FROM kbit_brief_items WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_users WHERE id = ?', [USER]);
}

(async () => {
  try {
    await db.query("DELETE FROM kbit_users WHERE email = 'f01-input@test.local'");
    const [u] = await db.query('INSERT INTO kbit_users (email, nickname, password_hash) VALUES (?, ?, ?)', ['f01-input@test.local', 'f01-input', 'x']);
    USER = String(u.insertId);
    const [brief] = await db.query("INSERT INTO kbit_briefs (user_id, title) VALUES (?, 'F01 输入回归任务单')", [USER]);
    briefId = brief.insertId;
    const [item] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'custom', 'F01 输入回归任务', '请输出三条风险与建议。', 'todo', 'none')", [briefId, USER]);

    const picker = require.resolve('../backend/services/modelPicker');
    const realPicker = require(picker);
    require.cache[picker].exports = { ...realPicker, chooseProvider: async () => targetToReturn };
    const jobRunner = require('../backend/services/jobRunner');
    jobRunner.createJob = async (args) => { captured = args; return 'stub-job-id'; };
    const briefs = require('../backend/services/briefService');

    const started = await briefs.startItem(USER, item.insertId);
    const messages = captured?.input?.messages || [];
    const system = messages.find((m) => m.role === 'system')?.content || '';
    const userMessage = messages.find((m) => m.role === 'user')?.content;
    check('startItem 调用 createJob 返回 jobId', started.jobId === 'stub-job-id');
    check('用户消息使用任务 instruction（非 undefined）', userMessage === '请输出三条风险与建议。', String(userMessage));
    check('系统消息含任务单标题', system.includes('F01 输入回归任务单') && system.includes('任务单：'));
    check('job 以 custom 任务进入 chat', captured?.type === 'chat' && captured?.input?.projectId === null);

    const [templateItem] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 2, 'research', '模板模型任务', '请输出研究结论。', 'todo', 'none')", [briefId, USER]);
    captured = null;
    await briefs.startItem(USER, templateItem.insertId);
    const templateMsg = (captured?.input?.messages || []).find((m) => m.role === 'user')?.content;
    check('模板任务默认走真实模型（有模型时创建 chat job）', captured?.type === 'chat' && templateMsg === '请输出研究结论。');

    const [programItem] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 4, 'program', '结构化本地任务', '请输出面积表。', 'todo', 'none')", [briefId, USER]);
    captured = null;
    await briefs.startItem(USER, programItem.insertId);
    const [programRow] = await db.query('SELECT status, output_json FROM kbit_brief_items WHERE id = ?', [programItem.insertId]);
    check('结构化任务（program）保留本地确定性生成', captured === null && programRow[0].status === 'review' && String(programRow[0].output_json || '').includes('面积分配'));

    targetToReturn = null;
    const [fallbackItem] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 3, 'research', '模板本地兜底任务', '请输出研究结论。', 'todo', 'none')", [briefId, USER]);
    captured = null;
    await briefs.startItem(USER, fallbackItem.insertId);
    const [fallbackRow] = await db.query('SELECT status, output_json FROM kbit_brief_items WHERE id = ?', [fallbackItem.insertId]);
    check('无可用模型时模板任务回退本地生成', captured === null && fallbackRow[0].status === 'review' && String(fallbackRow[0].output_json || '').length > 10);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nF-01（startItem 输入回归）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
