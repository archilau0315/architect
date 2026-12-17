#!/usr/bin/env node
/**
 * Stage B-07 测试（过渡投影）：画布卡片状态/输出从后端 job 事实重建，布局不变；跨用户隔离；项目事实投影
 * 用法：node tools/stage-b-projection-tests.mjs（强制测试库，临时数据结束时清理）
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
const projection = require('../backend/services/canvasProjectionService');
const media = require('../backend/services/mediaService');
const USER = 'stageb-projection-user';
const JOBS = ['proj-chat-job', 'proj-image-job', 'proj-fail-job', 'proj-other-job'];

const cardProps = (overrides) => ({
  w: 380, h: 320, kind: 'chat', title: '卡片', prompt: 'p', status: 'running', text: '旧文本',
  imagesJson: '', videoUrl: '', fileUrl: '', jobId: '', error: '', ...overrides
});
const shape = (id, overrides, x, y) => ({
  id, typeName: 'shape', type: 'studio-card', x, y, rotation: 0, parentId: 'page:1',
  index: 'a1', isLocked: false, opacity: 1, meta: {}, props: cardProps(overrides)
});

async function cleanup() {
  await db.query('DELETE FROM kbit_jobs WHERE job_id IN (?)', [JOBS]);
  await db.query('DELETE FROM kbit_task_runs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_documents WHERE user_id = ?', [USER]);
  await db.query('DELETE i FROM kbit_brief_items i JOIN kbit_briefs b ON b.id = i.brief_id WHERE b.user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_briefs WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_studio_projects WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_deliverable_versions WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_project_media WHERE user_id = ?', [USER]);
  await db.query('DELETE FROM kbit_canvas_ignored WHERE user_id = ?', [USER]);
}

(async () => {
  try {
    await cleanup();
    const [p] = await db.query('INSERT INTO kbit_studio_projects (user_id, name) VALUES (?, ?)', [USER, 'B07 投影测试项目']);
    const projectId = p.insertId;
    const [b] = await db.query("INSERT INTO kbit_briefs (user_id, project_id, title, direction_status) VALUES (?, ?, 'B07 任务单', 'approved')", [USER, projectId]);
    const [i] = await db.query("INSERT INTO kbit_brief_items (brief_id, user_id, seq, kind, title, instruction, status, output_json, review_status, job_id, stale) VALUES (?, ?, 1, 'task', '投影任务', '指令', 'done', ?, 'none', ?, 1)", [b.insertId, USER, JSON.stringify({ text: '任务事实文本' }), 'proj-chat-job']);
    const [dv] = await db.query(
      "INSERT INTO kbit_deliverable_versions (user_id, project_id, title, formats_json, version, status, manifest_json, file_url) VALUES (?, ?, '投影交付', JSON_ARRAY('pptx'), 1, 'final', '{}', '/api/upload/studio/final.pptx')",
      [USER, projectId]
    );

    await db.query("INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, status, progress, input_json, output_json) VALUES (?, ?, 'chat', 'openrouter', 'openrouter/free', 'succeeded', 100, '{}', ?)", ['proj-chat-job', USER, JSON.stringify({ text: '后端事实文本' })]);
    await db.query("INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, status, progress, input_json, output_json) VALUES (?, ?, 'image', 'agnes', 'agnes-image-2.5-flash', 'succeeded', 100, '{}', ?)", ['proj-image-job', USER, JSON.stringify({ images: [{ url: '/api/upload/studio/new.png' }] })]);
    await db.query("INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, status, progress, input_json, error_message) VALUES (?, ?, 'video', 'agnes', 'x', 'failed', 10, '{}', '上游失败')", ['proj-fail-job', USER]);
    await db.query("INSERT INTO kbit_jobs (job_id, user_id, type, provider_key, model, status, progress, input_json, output_json) VALUES (?, 'stageb-other-user', 'chat', 'openrouter', 'openrouter/free', 'succeeded', 100, '{}', ?)", ['proj-other-job', JSON.stringify({ text: '别人的文本' })]);
    const [runInsert] = await db.query("INSERT INTO kbit_task_runs (user_id, project_id, task_id, run_no, status, job_id, output_json) VALUES (?, ?, ?, 1, 'succeeded', ?, ?)", [USER, projectId, i.insertId, 'proj-chat-job', JSON.stringify({ text: '运行版本事实文本' })]);
    const [doc] = await db.query("INSERT INTO kbit_studio_documents (user_id, project_id, title, snapshot_json) VALUES (?, ?, 'B07 画布', ?)", [USER, projectId, JSON.stringify({ version: 2, editor: { document: { store: {} }, session: {} } })]);

    const snapshot = {
      version: 2,
      editor: {
        document: {
          store: {
            'shape:1': shape('shape:1', { jobId: 'proj-chat-job' }, 10, 20),
            'shape:2': shape('shape:2', { jobId: 'proj-other-job' }, 30, 40),
            'shape:3': shape('shape:3', {}, 50, 60),
            'shape:4': shape('shape:4', { kind: 'image', jobId: 'proj-image-job' }, 70, 80),
            'shape:5': shape('shape:5', { kind: 'video', jobId: 'proj-fail-job' }, 90, 100),
            'shape:6': { ...shape('shape:6', {}, 110, 120), meta: { studioRef: { type: 'task', id: String(i.insertId) } } },
            'shape:7': { ...shape('shape:7', { kind: 'ppt' }, 130, 140), meta: { studioRef: { type: 'deliverable', id: String(dv.insertId) } } },
            'shape:8': { ...shape('shape:8', {}, 150, 160), meta: { studioRef: { type: 'task_run', id: String(runInsert.insertId) } } },
            'binding:b1': { id: 'binding:b1', typeName: 'binding', type: 'arrow', fromId: 'shape:3', toId: 'shape:1' }
          }
        },
        session: {}
      }
    };
    const result = await projection.projectSnapshot(USER, snapshot);
    const store = result.snapshot.editor.document.store;
    check('同步成功卡片状态/文本', store['shape:1'].props.status === 'succeeded' && store['shape:1'].props.text === '后端事实文本');
    check('布局坐标不变', store['shape:1'].x === 10 && store['shape:1'].y === 20 && store['shape:4'].x === 70 && store['shape:5'].y === 100);
    check('图片输出投影', store['shape:4'].props.status === 'succeeded' && store['shape:4'].props.imagesJson.includes('/api/upload/studio/new.png'));
    check('失败状态/错误投影', store['shape:5'].props.status === 'failed' && store['shape:5'].props.error === '上游失败');
    check('其他用户 job 不投影', store['shape:2'].props.status === 'running' && store['shape:2'].props.text === '旧文本');
    check('无 jobId 卡片保持原样', store['shape:3'].props.status === 'running');
    check('原快照未被原地修改', snapshot.editor.document.store['shape:1'].props.status === 'running');
    check('仅统计可投影卡片', result.projected === 6, String(result.projected));
    check('meta.studioRef task 投影', store['shape:6'].props.status === 'succeeded' && store['shape:6'].props.text === '任务事实文本' && store['shape:6'].x === 110);
    check('meta.studioRef deliverable 投影', store['shape:7'].props.status === 'succeeded' && store['shape:7'].props.fileUrl === '/api/upload/studio/final.pptx' && store['shape:7'].y === 140);
    check('meta.studioRef task_run 投影（版本切换）', store['shape:8'].props.status === 'succeeded' && store['shape:8'].props.text === '运行版本事实文本' && store['shape:8'].x === 150);

    // B-07 画布命令：attach/detach 只改引用，不改布局/事实
    await db.query('UPDATE kbit_studio_documents SET snapshot_json = ? WHERE id = ?', [JSON.stringify(snapshot), doc.insertId]);
    let cmd = await projection.applyCommand(USER, projectId, { documentId: doc.insertId, command: 'attach_ref', shapeId: 'shape:3', refType: 'task', refId: i.insertId });
    check('attach_ref 写入引用', cmd.ok === true && cmd.ref?.type === 'task' && cmd.ref?.id === String(i.insertId));
    const [[savedDoc]] = await db.query('SELECT snapshot_json FROM kbit_studio_documents WHERE id = ?', [doc.insertId]);
    const savedStore = JSON.parse(savedDoc.snapshot_json).editor.document.store;
    check('命令不改布局', savedStore['shape:3'].x === 50 && savedStore['shape:3'].y === 60 && savedStore['shape:3'].meta.studioRef.type === 'task');
    cmd = await projection.applyCommand(USER, projectId, { documentId: doc.insertId, command: 'detach_ref', shapeId: 'shape:3' });
    check('detach_ref 清除引用', cmd.ok === true && cmd.ref === null);
    cmd = await projection.applyCommand(USER, projectId, { documentId: doc.insertId, command: 'attach_ref', shapeId: 'shape:3', refType: 'task_run', refId: runInsert.insertId });
    check('attach_ref task_run 写入运行版本引用', cmd.ok === true && cmd.ref?.type === 'task_run' && cmd.ref?.id === String(runInsert.insertId));
    let badRef = false;
    try { await projection.applyCommand(USER, projectId, { documentId: doc.insertId, command: 'attach_ref', shapeId: 'shape:3', refType: 'task', refId: 999999999 }); } catch (err) { badRef = err.code === 'VALIDATION_FAILED'; }
    check('命令拒绝不属于项目的引用', badRef === true);

    cmd = await projection.applyCommand(USER, projectId, { documentId: doc.insertId, command: 'delete_card', shapeId: 'shape:3' });
    const [[delDoc]] = await db.query('SELECT snapshot_json FROM kbit_studio_documents WHERE id = ?', [doc.insertId]);
    const delStore = JSON.parse(delDoc.snapshot_json).editor.document.store;
    check('delete_card 只删除卡片与连线（布局）', cmd.ok === true && cmd.deleted === true && cmd.removedBindings === 1 && !delStore['shape:3'] && !delStore['binding:b1'] && delStore['shape:1'].x === 10);

    const facts = await projection.getProjection(USER, projectId);
    check('项目事实投影含任务与运行', facts.tasks.length === 1 && facts.tasks[0].stale === true && facts.tasks[0].jobId === 'proj-chat-job' && facts.taskRuns.length === 1 && facts.taskRuns[0].taskTitle === '投影任务');
    check('删除画布卡片不影响后端事实', facts.tasks.some((t) => t.id === Number(i.insertId)) && facts.delivery.versions.some((v) => v.id === Number(dv.insertId)));
    let denied = false;
    try { await projection.getProjection('stageb-other-user', projectId); } catch (err) { denied = err.code === 'PROJECT_NOT_FOUND'; }
    check('其他用户无法读取项目投影', denied === true);

    // 忽略仅影响画布显示，媒体事实仍保留在项目素材库
    const ignoredUrl = '/api/upload/studio/b07-ignore-test.jpg';
    await db.query("INSERT INTO kbit_project_media (user_id, project_id, url, operation, prompt, provider) VALUES (?, ?, ?, 'text-to-image', 'ignored only on canvas', 'test')", [USER, projectId, ignoredUrl]);
    const ignored = await media.ignoreMedia(USER, projectId, [ignoredUrl]);
    check('忽略写入画布忽略清单', ignored.includes(ignoredUrl));
    const [[mediaCount]] = await db.query('SELECT COUNT(*) AS n FROM kbit_project_media WHERE user_id = ? AND project_id = ? AND url = ?', [USER, projectId, ignoredUrl]);
    check('忽略不删除项目媒体事实', Number(mediaCount.n) === 1);
    const restored = await media.clearIgnoredMedia(USER, projectId);
    check('恢复忽略后清单清空', Array.isArray(restored) && restored.length === 0);

    await db.query('DELETE FROM kbit_studio_documents WHERE id = ?', [doc.insertId]);
    await cleanup();
  } catch (err) {
    console.error('ERROR', err);
    failed += 1;
    try { await cleanup(); } catch {}
  }
  console.log(`\nStage B-07（投影过渡）：${passed} 通过，${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
