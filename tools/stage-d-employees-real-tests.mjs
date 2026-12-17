#!/usr/bin/env node
/**
 * Stage D 真实五员工链（OpenRouter；会产生外部模型调用，需显式运行）
 * 用法：node tools/stage-d-employees-real-tests.mjs
 * 说明：使用测试库；要求环境已配置 OPENROUTER_API_KEY；结束后删除测试 job/tool_calls
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });
process.env.DB_DATABASE = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.STUDIO_V2_EMPLOYEES = 'true';
delete process.env.JOB_RUNNER_PAUSED;

if (!process.env.OPENROUTER_API_KEY) {
  console.error('需要 OPENROUTER_API_KEY 才能运行真实员工链测试');
  process.exit(2);
}

const db = require('../backend/db');
const jobRunner = require('../backend/services/jobRunner');
const USER = 'stage-d-real-user';
const STEPS = [
  ['researcher', '用一句话给出场地高差对住宅方案的三点影响。'],
  ['strategist', '基于上一轮（场地高差影响），用一句话提出一个概念策略。'],
  ['visual', '基于该策略，用一句话描述一个可执行的效果图画面。'],
  ['layout', '基于上述内容，用一句话给出汇报页面标题与三个要点。'],
  ['reviewer', '基于上述内容，用一句话列出最需要甲方确认的一个问题。']
];

(async () => {
  let passed = 0;
  let failed = 0;
  await db.query('DELETE FROM kbit_tool_calls WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_jobs WHERE user_id = ?', [USER]);
  let prev = '';
  try {
    for (const [employeeKey, prompt] of STEPS) {
      const content = prev ? `${prompt}\n上一轮结论：${prev}` : prompt;
      const jobId = await jobRunner.createJob({
        userId: USER, type: 'chat',
        providerKey: 'openrouter', model: process.env.OPENROUTER_DEFAULT_MODEL || 'openrouter/free',
        input: { employeeKey, messages: [{ role: 'user', content }], maxTokens: 80, temperature: 0.2 }
      });
      let job = null;
      for (let i = 0; i < 60; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        job = await jobRunner.getJob(jobId);
        if (['succeeded', 'failed', 'cancelled'].includes(job?.status)) break;
      }
      const output = JSON.parse(job?.output_json || '{}');
      const text = String(output.text || '').trim();
      if (job?.status === 'succeeded' && text) {
        passed += 1;
        console.log(`PASS  ${employeeKey}: ${text.slice(0, 100)}`);
        prev = text.slice(0, 180);
      } else {
        failed += 1;
        console.log(`FAIL  ${employeeKey}: ${job?.status || 'unknown'} ${job?.error_code || ''} ${job?.error_message || ''}`);
        break;
      }
    }
  } catch (err) {
    failed += 1;
    console.error('ERROR', err.message || err);
  }
  await db.query('DELETE FROM kbit_tool_calls WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_jobs WHERE user_id = ?', [USER]);
  console.log(`\nStage D 真实五员工链：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
