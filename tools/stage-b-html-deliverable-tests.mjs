#!/usr/bin/env node
/**
 * Stage B-08 补充测试：HTML 交付物在没有显式 payload.content 时，应从任务文本生成 HTML（不能报 EMPTY_HTML）
 * 用法：node tools/stage-b-html-deliverable-tests.mjs（强制测试库，生成文件结束后删除）
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(testsDir, '..');
require('../backend/node_modules/dotenv').config({ path: path.join(rootDir, 'backend', '.env') });
const TEST_DB = process.env.STAGEB_TEST_DATABASE || 'kbitai0302_test_stageb';
process.env.DB_DATABASE = TEST_DB;

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = require('../backend/db');
const deliverableService = require('../backend/services/deliverableService');
const USER = 'stageb-html-deliverable-user';
let filePath = null;

async function cleanup() {
  if (filePath) { try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch {} }
  for (const table of ['kbit_deliverables', 'kbit_deliverable_versions']) {
    await db.query(`DELETE FROM ${table} WHERE user_id = ?`, [USER]);
  }
  await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const [p] = await db.query('INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, ?)', [USER, 'B08 HTML 测试项目']);
    const [b] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, 'B08 HTML 任务单', 'none')", [USER, p.insertId]);
    const [i] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, review_status, output_json) VALUES (?, ?, 1, 'task', 'HTML 任务', '生成页面', 'review', 'none', ?)", [b.insertId, USER, JSON.stringify({ text: '方案说明\n要点一\n要点二' })]);
    const result = await deliverableService.createFromItem(USER, i.insertId, 'html');
    filePath = path.join(rootDir, 'backend', 'uploads', 'studio', path.basename(String(result.fileUrl).split('?')[0]));
    check('普通文本任务可生成 HTML 交付物（自动 textToHtml 回退）', /\.html($|\?)/.test(result.fileUrl));
    check('HTML 文件真实存在', fs.existsSync(filePath), filePath);
    const [dv] = await db.query('SELECT id, status, file_url FROM kbit_deliverable_versions WHERE user_id = ?', [USER]);
    check('同步生成交付版本草稿', dv.length === 1 && dv[0].status === 'draft');
    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage B-08（HTML 交付回退）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
