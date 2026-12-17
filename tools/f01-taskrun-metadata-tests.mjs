#!/usr/bin/env node
/**
 * F-01 回归：startTaskRun 创建 job 后把 provider/model 回填到 task_run；syncRun 也能补齐
 * 使用 stub briefService.startItem，不调用真实模型。
 * 用法：node tools/f01-taskrun-metadata-tests.mjs（测试库；结束后清理）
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
let userId = '';
const JOB_ID = `f01-meta-job-${Date.now()}`;
let jobInserted = false;

async function cleanup() {
  if (jobInserted) await db.query('DELETE FROM kbit_jobs WHERE job_id = ?', [JOB_ID]);
  if (userId) {
    await db.query('DELETE FROM kbit_task_runs WHERE user_id = ?', [userId]);
    await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [userId]);
    await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [userId]);
    await db.query('DELETE FROM kbit_users WHERE id = ?', [userId]);
  }
}

(async () => {
  try {
    await db.query("DELETE FROM kbit_users WHERE email = 'f01-meta@test.local'");
    const [u] = await db.query('INSERT INTO kbit_users (email, nickname, password_hash) VALUES (?, ?, ?)', ['f01-meta@test.local', 'f01-meta', 'x']);
    userId = String(u.insertId);
    const [brief] = await db.query("INSERT INTO kbit_briefs (user_id, title) VALUES (?, 'F01 元数据回归任务单')", [userId]);
    const [item] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status) VALUES (?, ?, 1, 'research', 'F01 元数据任务', '请输出结论。', 'todo', 'none')", [brief.insertId, userId]);
    await db.query("INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, priority, status, progress, input_json) VALUES (?, ?, 'chat', 'openrouter', 'openrouter/free', 0, 'running', 0, '{}')", [JOB_ID, userId]);
    jobInserted = true;

    const briefService = require('../backend/services/briefService');
    briefService.startItem = async () => ({ jobId: JOB_ID });
    const taskRunService = require('../backend/services/taskRunService');
    const started = await taskRunService.startTaskRun(userId, item.insertId, { idempotencyKey: 'meta-1' });
    check('startTaskRun 成功返回并关联 job', started.run.status === 'running' && Boolean(started.run.jobId));
    check('新 run 回填 provider/model', started.run.provider === 'openrouter' && started.run.model === 'openrouter/free', `${started.run.provider}/${started.run.model}`);

    // syncRun 路径：清空 provider/model，再读一次 run（job 仍 running），应补齐
    await db.query('UPDATE kbit_task_runs SET provider = NULL, model = NULL WHERE id = ?', [started.run.id]);
    const refreshed = await taskRunService.getRun(userId, started.run.id);
    check('getRun/syncRun 补齐 provider/model', refreshed.provider === 'openrouter' && refreshed.model === 'openrouter/free', `${refreshed.provider}/${refreshed.model}`);

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nF-01（task_run provider/model 回填）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
