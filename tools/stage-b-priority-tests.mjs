#!/usr/bin/env node
/**
 * Stage B-05 测试：job 优先级持久化与队列排序
 * 用法：node tools/stage-b-priority-tests.mjs（强制测试库，临时 job 结束时清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
const TEST_DB = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.DB_DATABASE = TEST_DB;
process.env.JOB_RUNNER_PAUSED = 'true';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const jobRunner = require('../backend/services/jobRunner');
const USER = 'stageb-priority-user';
const jobIds = [];

async function cleanup() {
  if (jobIds.length) await db.query('DELETE FROM kbit_jobs WHERE job_id IN (?)', [jobIds]);
  else await db.query('DELETE FROM kbit_jobs WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const payload = { type: 'chat', providerKey: 'local', model: 'local', input: { projectId: null, messages: [{ role: 'user', content: 'priority-test' }] } };
    const a = await jobRunner.createJob({ ...payload, userId: USER, priority: 0 });
    const b = await jobRunner.createJob({ ...payload, userId: USER, priority: 5 });
    const c = await jobRunner.createJob({ ...payload, userId: USER, priority: 5 });
    const d = await jobRunner.createJob({ ...payload, userId: USER, priority: -1 });
    const e = await jobRunner.createJob({ ...payload, userId: USER, priority: 1000 });
    jobIds.push(a, b, c, d, e);

    const queue = jobRunner.getQueueSnapshot();
    check('队列按优先级降序（同优先级 FIFO）', queue.map((x) => x.jobId).join(',') === [e, b, c, a, d].join(','), JSON.stringify(queue));
    check('优先级持久化并限制在 -100..100', Number((await jobRunner.getJob(e)).priority) === 100 && Number((await jobRunner.getJob(d)).priority) === -1);
    check('低优先级任务保留在队列中', queue.some((x) => x.jobId === d && x.priority === -1));

    delete process.env.JOB_RUNNER_PAUSED;
    await cleanup();
    check('测试后队列清理（DB 无残留）', Number((await db.query('SELECT COUNT(*) AS n FROM kbit_jobs WHERE job_id IN (?)', [jobIds]))[0][0].n) === 0);
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    delete process.env.JOB_RUNNER_PAUSED;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage B-05（优先级）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
