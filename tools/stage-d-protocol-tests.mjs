#!/usr/bin/env node
/**
 * Stage D-02 测试：员工任务协议（工具/任务类型白名单、拒绝记录、tool_calls 记录与收尾）
 * 用法：node tools/stage-d-protocol-tests.mjs（测试库；结束后清理）
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.STUDIO_V2_EMPLOYEES = 'true';
process.env.JOB_RUNNER_PAUSED = 'true';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const jobRunner = require('../backend/services/jobRunner');
const toolProtocol = require('../backend/services/toolProtocolService');
const USER = 'stage-d-protocol-user';

async function cleanup() {
  await db.query('DELETE FROM kbit_tool_calls WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_jobs WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    let denied = null;
    try {
      await jobRunner.createJob({
        userId: USER, type: 'image', providerKey: 'pollinations', model: 'pollinations/flux',
        input: { employeeKey: 'reviewer', prompt: 'concept image' }
      });
    } catch (err) { denied = err; }
    check('校核员调用生图工具被拒绝', denied?.code === 'EMPLOYEE_TOOL_FORBIDDEN');
    const [jobsAfterDenied] = await db.query('SELECT COUNT(*) AS n FROM kbit_jobs WHERE user_id = ?', [USER]);
    check('被拒绝的调用不创建 job', Number(jobsAfterDenied[0].n) === 0);
    const [rejected] = await db.query("SELECT tool, employee_key, status, error_code FROM kbit_tool_calls WHERE user_id = ? AND status = 'rejected'", [USER]);
    check('越权调用写入 rejected 工具记录', rejected.length === 1 && rejected[0].tool === 'image' && rejected[0].error_code === 'EMPLOYEE_TOOL_FORBIDDEN');

    let kindDenied = null;
    try {
      await jobRunner.createJob({
        userId: USER, type: 'chat', providerKey: 'local', model: 'local',
        input: { employeeKey: 'researcher', messages: [{ role: 'user', content: 'brief' }], skillKind: 'program' }
      });
    } catch (err) { kindDenied = err; }
    check('员工超出负责任务类型被拒绝', kindDenied?.code === 'EMPLOYEE_TASK_FORBIDDEN');

    const jobId = await jobRunner.createJob({
      userId: USER, type: 'chat', providerKey: 'local', model: 'local',
      input: { employeeKey: 'researcher', messages: [{ role: 'user', content: '场地条件' }], skillKind: 'site', skillRole: 'strategist' }
    });
    const [jobs] = await db.query('SELECT job_id, input_json FROM kbit_jobs WHERE job_id = ?', [jobId]);
    check('员工任务创建并携带 employeeKey', jobs.length === 1 && JSON.parse(jobs[0].input_json).employeeKey === 'researcher');
    const [calls] = await db.query('SELECT tool, employee_key, status, job_id FROM kbit_tool_calls WHERE job_id = ?', [jobId]);
    check('任务创建时记录 requested 工具调用', calls.length === 1 && calls[0].tool === 'chat' && calls[0].employee_key === 'researcher' && calls[0].status === 'requested');

    await db.query("UPDATE kbit_jobs SET status = 'succeeded' WHERE job_id = ?", [jobId]);
    await toolProtocol.finishToolCall(jobId);
    const [finished] = await db.query('SELECT status, finished_at FROM kbit_tool_calls WHERE job_id = ?', [jobId]);
    check('任务结束时工具调用收尾为 succeeded', finished.length === 1 && finished[0].status === 'succeeded' && Boolean(finished[0].finished_at));

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage D-02（统一任务协议）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
