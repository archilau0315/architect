#!/usr/bin/env node
/**
 * Stage B-05 测试（补充）：心跳/硬超时 watchdog
 * - running 且超过类型时限 → failed(JOB_TIMEOUT)；心跳为 NOW 也不延长硬超时
 * - 未超时的 running、queued、succeeded 不受影响
 * 用法：node tools/stage-b-timeout-tests.mjs（强制测试库，临时 job 结束时清理）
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
const USER = 'stageb-timeout-user';
const IDS = ['to-chat-old', 'to-video-10m', 'to-queued-old', 'to-done-old'];

async function cleanup() {
  await db.query('DELETE FROM kbit_jobs WHERE job_id IN (?)', [IDS]);
}

(async () => {
  try {
    await cleanup();
    const base = "INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, status, progress, input_json, started_at, heartbeat_at) VALUES (?, ?, ?, 'local', 'local', ?, ?, '{}', ";
    await db.query(`${base}DATE_SUB(NOW(), INTERVAL 120 MINUTE), NOW())`, ['to-chat-old', USER, 'chat', 'running', 5]);
    await db.query(`${base}DATE_SUB(NOW(), INTERVAL 10 MINUTE), NOW())`, ['to-video-10m', USER, 'video', 'running', 5]);
    await db.query(`${base}DATE_SUB(NOW(), INTERVAL 120 MINUTE), NULL)`, ['to-queued-old', USER, 'chat', 'queued', 0]);
    await db.query(`${base}DATE_SUB(NOW(), INTERVAL 120 MINUTE), NULL)`, ['to-done-old', USER, 'chat', 'succeeded', 100]);

    const timedOut = await jobRunner.checkJobTimeouts(Date.now());
    check('watchdog 仅命中超时的 running job', timedOut === 1, String(timedOut));

    const [[oldChat]] = await db.query('SELECT status, error_code, finished_at FROM kbit_jobs WHERE job_id = ?', ['to-chat-old']);
    check('超时 chat 标记 failed/JOB_TIMEOUT（心跳不延长硬超时）', oldChat.status === 'failed' && oldChat.error_code === 'JOB_TIMEOUT' && Boolean(oldChat.finished_at));

    const [[video]] = await db.query('SELECT status FROM kbit_jobs WHERE job_id = ?', ['to-video-10m']);
    check('未超时 video 保持 running', video.status === 'running');

    const [[queued]] = await db.query('SELECT status FROM kbit_jobs WHERE job_id = ?', ['to-queued-old']);
    const [[done]] = await db.query('SELECT status FROM kbit_jobs WHERE job_id = ?', ['to-done-old']);
    check('queued/succeeded 不受影响', queued.status === 'queued' && done.status === 'succeeded');

    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage B-05（心跳/超时）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
