/**
 * 阶段 B 上线自检（只读，不写数据库）
 * 用法：node scripts/stageb-status.js [--json]
 * 输出：功能开关、迁移、G1/G2/G3 待办、任务队列/超时、同意与模型调用概况。
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../db');
const flags = require('../services/featureFlags');

const JSON_OUT = process.argv.includes('--json');

async function safeCount(label, sql, params = []) {
  try {
    const [[row]] = await db.query(sql, params);
    return row ? Object.values(row)[0] : 0;
  } catch (err) {
    return `ERR:${label}:${err.code || err.message}`;
  }
}

async function main() {
  const [[dbRow]] = await db.query('SELECT DATABASE() AS d');
  const [migrations] = await db.query('SELECT name FROM kbit_schema_migrations ORDER BY name');
  const flagsSnap = flags.snapshot();

  const report = {
    database: dbRow.d,
    flags: flagsSnap,
    migrations: migrations.map((row) => row.name),
    gates: {
      g1PendingBriefs: await safeCount('g1Pending', "SELECT COUNT(*) AS n FROM kbit_design_briefs WHERE status = 'draft'"),
      g1ApprovedBriefs: await safeCount('g1Approved', "SELECT COUNT(*) AS n FROM kbit_design_briefs WHERE status IN ('confirmed','locked')"),
      g2PendingDirections: await safeCount('g2Pending', "SELECT COUNT(*) AS n FROM kbit_directions WHERE status = 'proposed'"),
      g2ApprovedDirections: await safeCount('g2Approved', "SELECT COUNT(*) AS n FROM kbit_directions WHERE status = 'approved'")
    },
    delivery: {
      draftVersions: await safeCount('draftVersions', "SELECT COUNT(*) AS n FROM kbit_deliverable_versions WHERE status = 'draft'"),
      finalVersions: await safeCount('finalVersions', "SELECT COUNT(*) AS n FROM kbit_deliverable_versions WHERE status = 'final'"),
      projectsWaitingG3: null
    },
    queue: {
      queued: await safeCount('queued', "SELECT COUNT(*) AS n FROM kbit_jobs WHERE status = 'queued'"),
      running: await safeCount('running', "SELECT COUNT(*) AS n FROM kbit_jobs WHERE status = 'running'"),
      failedTimeout: await safeCount('timeout', "SELECT COUNT(*) AS n FROM kbit_jobs WHERE status = 'failed' AND error_code = 'JOB_TIMEOUT'"),
      failedRestart: await safeCount('restart', "SELECT COUNT(*) AS n FROM kbit_jobs WHERE status = 'failed' AND error_code = 'SERVER_RESTART'"),
      queuedHighPriority: await safeCount('highPriority', "SELECT COUNT(*) AS n FROM kbit_jobs WHERE status = 'queued' AND priority > 0")
    },
    consents: {
      active: await safeCount('activeConsents', "SELECT COUNT(*) AS n FROM kbit_consents WHERE status = 'granted' AND (expires_at IS NULL OR expires_at > NOW())"),
      revoked: await safeCount('revokedConsents', "SELECT COUNT(*) AS n FROM kbit_consents WHERE status = 'revoked'")
    },
    modelCalls24h: await safeCount('calls24h', "SELECT COUNT(*) AS n FROM kbit_model_calls WHERE created_at >= DATE_SUB(NOW(), INTERVAL 1 DAY)"),
    legacyApiMode: flagsSnap.EGRESS_GATEWAY ? 'BLOCKED (403) by gateway flag' : 'legacy allowed (gateway off)'
  };

  // 项目待 G3：有草稿版本的项目数（单独查询，避免上面的占位表）
  report.delivery.projectsWaitingG3 = await safeCount(
    'projectsWaitingG3',
    "SELECT COUNT(DISTINCT project_id) AS n FROM kbit_deliverable_versions WHERE status = 'draft'"
  );

  if (JSON_OUT) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`数据库：${report.database}`);
    console.log(`迁移（${report.migrations.length}）：${report.migrations.join(', ') || '无'}`);
    console.log(`开关：${JSON.stringify(report.flags)}`);
    console.log(`G1：待确认 Brief ${report.gates.g1PendingBriefs} / 已确认 ${report.gates.g1ApprovedBriefs}`);
    console.log(`G2：待选定方向 ${report.gates.g2PendingDirections} / 已选定 ${report.gates.g2ApprovedDirections}`);
    console.log(`G3：草稿版本 ${report.delivery.draftVersions} / final 版本 ${report.delivery.finalVersions} / 待 G3 项目 ${report.delivery.projectsWaitingG3}`);
    console.log(`队列：queued ${report.queue.queued} / running ${report.queue.running} / JOB_TIMEOUT ${report.queue.failedTimeout} / SERVER_RESTART ${report.queue.failedRestart} / 高优先级 ${report.queue.queuedHighPriority}`);
    console.log(`同意：有效 ${report.consents.active} / 已撤销 ${report.consents.revoked}；模型调用(24h) ${report.modelCalls24h}`);
    console.log(`旧版 API：${report.legacyApiMode}`);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('[stageb-status] FAILED:', err.code || '', err.message);
  process.exit(1);
});
