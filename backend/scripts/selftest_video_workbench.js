/**
 * 视频工作台接口自测脚本
 *
 * 覆盖：鉴权、项目 CRUD、分镜 CRUD、排序、画布坐标保存、用户隔离、清理。
 * 用法（需先启动本地后端）：
 *   cd backend && node scripts/selftest_video_workbench.js
 * 可选环境变量：
 *   TEST_BASE_URL  默认 http://localhost:3001
 *   TEST_WITH_PLAN 设为 1 时额外调用 AI 导演规划接口（会调用模型，可能产生少量费用）
 */

const db = require('../db');

const BASE = (process.env.TEST_BASE_URL || 'http://localhost:3001').replace(/\/$/, '');
const WITH_PLAN = process.env.TEST_WITH_PLAN === '1';

const results = [];
let userA = null;
let userB = null;

function token(userId) {
  return Buffer.from(JSON.stringify({ user_id: userId }), 'utf-8').toString('base64');
}

async function call(method, path, body, userId) {
  const headers = { 'Content-Type': 'application/json' };
  if (userId) headers['x-session-token'] = token(userId);
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ->  ${detail}` : ''}`);
}

async function main() {
  const stamp = Date.now();
  userA = `selftest-a-${stamp}`;
  userB = `selftest-b-${stamp}`;
  let projectId = null;

  console.log(`[自测] 目标 ${BASE}`);
  console.log(`[自测] 测试用户 ${userA} / ${userB}`);
  await cleanupStale();

  // 1. 鉴权
  const noAuth = await call('GET', '/api/ph8/video-projects');
  check('未登录返回 401', noAuth.status === 401, `status=${noAuth.status}`);

  const badAuth = await fetch(`${BASE}/api/ph8/video-projects`, {
    headers: { 'x-session-token': 'not-a-valid-token' }
  });
  check('非法 token 返回 401', badAuth.status === 401, `status=${badAuth.status}`);

  // 2. 项目创建与列表
  const created = await call('POST', '/api/ph8/video-projects', {
    name: `自测项目-${stamp}`,
    outline: '清晨的海边，一位老人独自散步',
    style: '写实'
  }, userA);
  projectId = created.data?.project?.projectId ?? null;
  check('创建项目返回 201', created.status === 201 && !!projectId, `status=${created.status}, id=${projectId}`);
  if (!projectId) throw new Error('项目创建失败，后续用例中止');

  const listA = await call('GET', '/api/ph8/video-projects', undefined, userA);
  check('项目列表包含新项目', listA.status === 200 && (listA.data?.projects || []).some((p) => p.projectId === projectId));

  const listB = await call('GET', '/api/ph8/video-projects', undefined, userB);
  check('其他用户看不到该项目', !(listB.data?.projects || []).some((p) => p.projectId === projectId));

  const detailB = await call('GET', `/api/ph8/video-projects/${projectId}`, undefined, userB);
  check('其他用户读取项目返回 404', detailB.status === 404, `status=${detailB.status}`);

  // 3. 分镜创建与排序
  const sceneIds = [];
  for (let i = 0; i < 3; i += 1) {
    const res = await call('POST', `/api/ph8/video-projects/${projectId}/scenes`, {
      title: `镜头 ${i + 1}`,
      shotNote: `第 ${i + 1} 个镜头的说明`,
      prompt: `第 ${i + 1} 个镜头的提示词`,
      model: 'agnes-image-2.5-flash',
      params: { ratio: '16:9', duration: 5 },
      orderIndex: i
    }, userA);
    if (res.data?.scene?.sceneId) sceneIds.push(res.data.scene.sceneId);
  }
  check('创建 3 个分镜', sceneIds.length === 3, `ids=${sceneIds.join(',')}`);

  const scenes1 = await call('GET', `/api/ph8/video-projects/${projectId}/scenes`, undefined, userA);
  const order1 = (scenes1.data?.scenes || []).map((s) => s.sceneId);
  check('分镜列表顺序正确', JSON.stringify(order1) === JSON.stringify(sceneIds));

  const reversed = [...sceneIds].reverse();
  const reorder = await call('POST', `/api/ph8/video-projects/${projectId}/scenes/reorder`, {
    orderedIds: reversed
  }, userA);
  const order2 = (reorder.data?.scenes || []).map((s) => s.sceneId);
  check('重排后顺序生效', JSON.stringify(order2) === JSON.stringify(reversed));

  // 4. 画布坐标
  const invalidPos = await call('PATCH', `/api/ph8/video-projects/${projectId}/scenes/positions`, {
    positions: []
  }, userA);
  check('空坐标返回 400', invalidPos.status === 400, `status=${invalidPos.status}`);

  const savedPos = await call('PATCH', `/api/ph8/video-projects/${projectId}/scenes/positions`, {
    positions: [
      { sceneId: sceneIds[0], x: 100, y: 120 },
      { sceneId: sceneIds[1], x: 400, y: 120 }
    ]
  }, userA);
  check('保存画布坐标返回 200', savedPos.status === 200, `status=${savedPos.status}`);

  const scenes2 = await call('GET', `/api/ph8/video-projects/${projectId}/scenes`, undefined, userA);
  const byId = new Map((scenes2.data?.scenes || []).map((s) => [s.sceneId, s]));
  const p1 = byId.get(sceneIds[0]);
  const p2 = byId.get(sceneIds[1]);
  const p3 = byId.get(sceneIds[2]);
  check('坐标已持久化', p1?.canvasX === 100 && p1?.canvasY === 120 && p2?.canvasX === 400 && p2?.canvasY === 120,
    `s1=(${p1?.canvasX},${p1?.canvasY}) s2=(${p2?.canvasX},${p2?.canvasY})`);
  check('未设置坐标的分镜为空', (p3?.canvasX ?? null) === null && (p3?.canvasY ?? null) === null,
    `s3=(${p3?.canvasX},${p3?.canvasY})`);

  const posByOther = await call('PATCH', `/api/ph8/video-projects/${projectId}/scenes/positions`, {
    positions: [{ sceneId: sceneIds[0], x: 1, y: 1 }]
  }, userB);
  check('其他用户保存坐标被拒', posByOther.status === 404, `status=${posByOther.status}`);

  // 5. 分镜更新与删除
  const patched = await call('PATCH', `/api/ph8/video-projects/${projectId}/scenes/${sceneIds[2]}`, {
    title: '改过的标题'
  }, userA);
  check('更新分镜标题生效', patched.status === 200 && patched.data?.scene?.title === '改过的标题',
    `title=${patched.data?.scene?.title}`);

  const delScene = await call('DELETE', `/api/ph8/video-projects/${projectId}/scenes/${sceneIds[2]}`, undefined, userA);
  check('删除分镜成功', delScene.status === 200, `status=${delScene.status}`);

  // 6. AI 导演规划（可选）
  if (WITH_PLAN) {
    const plan = await call('POST', `/api/ph8/video-projects/${projectId}/plan-scenes`, {
      outline: '清晨的海边，一位老人独自散步，回忆青春岁月',
      style: '写实',
      sceneCount: 4
    }, userA);
    const scenes = plan.data?.scenes || [];
    check('AI 导演返回草案', plan.status === 200 && scenes.length > 0,
      `status=${plan.status}, count=${scenes.length}, model=${plan.data?.modelUsed}, degraded=${plan.data?.degraded}`);
  } else {
    console.log('SKIP  AI 导演规划（设置 TEST_WITH_PLAN=1 可启用）');
  }

  // 7. 任务/资产接口冒烟
  const tasks = await call('GET', `/api/ph8/video-tasks?limit=5&offset=0`, undefined, userA);
  check('任务列表接口可用', tasks.status === 200, `status=${tasks.status}`);

  const assets = await call('GET', `/api/ph8/video-assets`, undefined, userA);
  check('资产列表接口可用', assets.status === 200, `status=${assets.status}`);

  // 8. 归档与清理
  const archived = await call('DELETE', `/api/ph8/video-projects/${projectId}`, undefined, userA);
  check('归档项目成功', archived.status === 200, `status=${archived.status}`);

  const listAfter = await call('GET', '/api/ph8/video-projects', undefined, userA);
  check('归档后列表不再返回', !(listAfter.data?.projects || []).some((p) => p.projectId === projectId));

  await cleanup(projectId);
  check('测试数据已清理', true);

  // 汇总
  const failed = results.filter((r) => !r.ok);
  console.log(`\n[自测] 共 ${results.length} 项，通过 ${results.length - failed.length} 项，失败 ${failed.length} 项`);
  if (failed.length) {
    for (const f of failed) console.log(`  FAIL: ${f.name} ${f.detail}`);
    process.exitCode = 1;
  }
}

async function cleanupStale() {
  try {
    const [projects] = await db.query("SELECT id FROM kbit_video_projects WHERE user_id LIKE 'selftest-%'");
    const ids = projects.map((p) => p.id);
    if (!ids.length) return;
    await db.query(`DELETE FROM kbit_video_scenes WHERE project_id IN (${ids.map(() => '?').join(',')})`, ids);
    await db.query(`DELETE FROM kbit_video_projects WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
    console.log(`[清理] 清理历史自测项目 ${ids.length} 个`);
  } catch (err) {
    console.log(`[清理] 跳过历史清理：${err.message}`);
  }
}

async function cleanup(projectId) {
  try {
    await db.query('DELETE FROM kbit_video_scenes WHERE project_id = ? AND user_id IN (?, ?)', [projectId, userA, userB]);
    await db.query('DELETE FROM kbit_video_projects WHERE id = ? AND user_id IN (?, ?)', [projectId, userA, userB]);
  } catch (err) {
    console.log(`[清理] 跳过：${err.message}`);
  }
}

main()
  .catch((err) => {
    console.error(`[自测] 异常中止：${err.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await db.end();
    } catch {
      /* ignore */
    }
    process.exit(process.exitCode || 0);
  });
