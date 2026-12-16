#!/usr/bin/env node
/**
 * Stage B-05 测试（最小）：重启恢复策略
 * - 运行中的 job 安全标记失败（不自动重跑，避免重复执行）
 * - 已排队的 job 自动重新入队并被执行（去重）
 * 用法：node tools/stage-b-queue-tests.mjs（强制测试库，临时 job 结束时清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
const TEST_DB = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.DB_DATABASE = TEST_DB;

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const jobRunner = require('../backend/services/jobRunner');
const USER = 'stageb-queue-user';
const RUNNING_JOB = 'stageb-queue-running';
const QUEUED_JOB = 'stageb-queue-queued';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

(async () => {
  try {
    await db.query('DELETE FROM kbit_jobs WHERE job_id IN (?, ?)', [RUNNING_JOB, QUEUED_JOB]);
    const [[dbRow]] = await db.query('SELECT DATABASE() AS d');
    check('测试库连接正确', dbRow.d === TEST_DB, `${dbRow.d} != ${TEST_DB}`);

    await db.query(
      "INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, status, progress, input_json) VALUES (?, ?, 'unsupported_probe', 'local', 'local', 'running', 50, '{}')",
      [RUNNING_JOB, USER]
    );
    await db.query(
      "INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, status, progress, input_json) VALUES (?, ?, 'unsupported_probe', 'local', 'local', 'queued', 0, '{}')",
      [QUEUED_JOB, USER]
    );

    await jobRunner.recoverInterruptedJobs();
    const [afterRun] = await db.query('SELECT status, error_code FROM kbit_jobs WHERE job_id = ?', [RUNNING_JOB]);
    check('重启后运行中 job 标记为失败', afterRun[0].status === 'failed' && afterRun[0].error_code === 'SERVER_RESTART');
    check('运行中 job 不会自动重跑', Number((await db.query('SELECT attempts FROM kbit_jobs WHERE job_id = ?', [RUNNING_JOB]))[0][0].attempts || 0) === 0);

    let queued = null;
    for (let i = 0; i < 30; i += 1) {
      const [rows] = await db.query('SELECT status, error_code, attempts FROM kbit_jobs WHERE job_id = ?', [QUEUED_JOB]);
      queued = rows[0];
      if (!['queued', 'running'].includes(queued.status)) break;
      await sleep(200);
    }
    check('排队中 job 重启后重新入队并被执行', ['failed', 'succeeded'].includes(queued?.status) && Number(queued?.attempts || 0) >= 1, JSON.stringify(queued));
    check('重新入队的 job 保留失败记录（不支持类型）', queued?.status === 'failed' && queued?.error_code === 'NOT_IMPLEMENTED', JSON.stringify(queued));

    // 创建任务前出口校验：网关开启且缺少项目上下文时直接拒绝，不创建 job
    process.env.STUDIO_V2_EGRESS_GATEWAY = 'true';
    let preflight = null;
    try {
      await jobRunner.createJob({ userId: USER, type: 'chat', providerKey: 'openrouter', model: 'openrouter/free', input: { messages: [{ role: 'user', content: 'hi' }] } });
    } catch (err) {
      preflight = err;
    }
    delete process.env.STUDIO_V2_EGRESS_GATEWAY;
    check('创建任务前执行出口校验（缺项目上下文拒绝）', preflight?.code === 'CONSENT_REQUIRED' && preflight?.details?.warnings?.includes('PROJECT_REQUIRED_FOR_CONSENT'));

    await db.query('DELETE FROM kbit_jobs WHERE job_id IN (?, ?)', [RUNNING_JOB, QUEUED_JOB]);
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await db.query('DELETE FROM kbit_jobs WHERE job_id IN (?, ?)', [RUNNING_JOB, QUEUED_JOB]); } catch {}
  }
  console.log(`\nStage B-05（最小恢复策略）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
