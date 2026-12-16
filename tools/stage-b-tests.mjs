#!/usr/bin/env node
/**
 * Stage B 测试（B-01 迁移自检 + B-06 出口/同意骨架）
 * 用法：node tools/stage-b-tests.mjs
 * 需要：已创建测试库（默认 kbitai0302_test_stageb，可用 STAGEB_TEST_DATABASE 覆盖）并跑过 migrate-b01。
 * 不会写业务库：测试强制连接测试库，使用 project_id=999999 的测试同意记录并清理。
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
  if (cond) {
    passed += 1;
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`);
  }
}

const db = require('../backend/db');
const flags = require('../backend/services/featureFlags');
const egress = require('../backend/services/egressGateway');

const PROJECT = 999999;
const USER = 'stageb-test-user';

async function cleanupConsents() {
  await db.query('DELETE FROM kbit_consents WHERE user_id = ? AND project_id = ?', [USER, PROJECT]);
  await db.query('DELETE FROM kbit_model_calls WHERE user_id = ? AND project_id = ?', [USER, PROJECT]);
}

(async () => {
  try {
    // ---- 环境 / 迁移自检 ----
    const [[dbRow]] = await db.query('SELECT DATABASE() AS d');
    check('测试库连接正确', dbRow.d === TEST_DB, `${dbRow.d} != ${TEST_DB}`);
    const [mig] = await db.query("SELECT name FROM kbit_schema_migrations WHERE name = 'b01_001_core_domain' LIMIT 1");
    check('B-01 迁移已登记', mig.length === 1);
    const [mediaCountRows] = await db.query('SELECT COUNT(*) AS n FROM kbit_project_media');
    const [linkedRows] = await db.query('SELECT COUNT(*) AS n FROM kbit_project_media WHERE artifact_version_id IS NOT NULL');
    check('项目媒体已全部回填 Artifact 关联', Number(mediaCountRows[0].n) === Number(linkedRows[0].n), `${linkedRows[0].n}/${mediaCountRows[0].n}`);
    const [colRows] = await db.query("SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kbit_brief_items' AND COLUMN_NAME = 'status'");
    check('任务状态枚举已扩展 queued/blocked/cancelled', Boolean(colRows[0] && /queued/.test(colRows[0].t) && /blocked/.test(colRows[0].t) && /cancelled/.test(colRows[0].t)));

    // ---- 功能开关 ----
    delete process.env.STUDIO_V2_MIGRATION;
    check('功能开关默认关闭', flags.isEnabled('MIGRATION_V2') === false);
    process.env.STUDIO_V2_MIGRATION = 'true';
    check('功能开关 env=true 开启', flags.isEnabled('MIGRATION_V2') === true);
    process.env.STUDIO_V2_MIGRATION = 'on';
    check('功能开关 env=on 开启', flags.isEnabled('MIGRATION_V2') === true);
    process.env.STUDIO_V2_MIGRATION = 'false';
    check('功能开关 env=false 关闭', flags.isEnabled('MIGRATION_V2') === false);
    delete process.env.STUDIO_V2_MIGRATION;

    // ---- 纯策略 ----
    check('本地合成 provider 视为本地', egress.isLocalProvider('local-synth') === true);
    check('agnes 视为外部 provider', egress.isLocalProvider('agnes') === false);
    check('canonicalJson 键顺序稳定', egress.canonicalJson({ b: 1, a: { y: 2, x: 1 } }) === egress.canonicalJson({ a: { x: 1, y: 2 }, b: 1 }));

    await cleanupConsents();

    // ---- preview ----
    const preview = await egress.previewConsent(USER, {
      projectId: PROJECT, purpose: 'image', provider: 'agnes', model: 'agnes-image-2.5-flash',
      scopeSummary: { brief: 'summary', images: 2 }, isFreeEndpoint: true
    });
    check('preview 需要同意且无既有同意', preview.required === true && preview.existingConsentId === null);
    check('免费端点给出数据提示 warning', preview.warnings.includes('FREE_ENDPOINT_DATA_NOTICE'));
    const pollPreview = await egress.previewConsent(USER, {
      projectId: PROJECT, purpose: 'image', provider: 'pollinations', model: 'pollinations/flux', scopeSummary: {}
    });
    check('Pollinations 给出第三方 warning', pollPreview.warnings.includes('THIRD_PARTY_DEV_ONLY'));
    const fbPreview = await egress.previewConsent(USER, {
      projectId: PROJECT, purpose: 'image', provider: 'openrouter', model: 'x', scopeSummary: {}, fallbackFrom: 'agnes'
    });
    check('回退给出需同意的 warning', fbPreview.warnings.includes('FALLBACK_REQUIRES_CONSENT'));
    const localPreview = await egress.previewConsent(USER, {
      projectId: PROJECT, purpose: 'audio', provider: 'local-synth', model: 'ambient-synth', scopeSummary: {}
    });
    check('本地 provider preview 不需要云同意', localPreview.required === false);

    // ---- 同意记录 + lock ----
    const denied = await egress.createConsent(USER, {
      projectId: PROJECT, purpose: 'image', provider: 'agnes', model: 'agnes-image-2.5-flash', scopeSummary: { a: 1 }, decision: 'deny'
    });
    check('拒绝也记录（denied）', denied.status === 'denied');
    const granted = await egress.createConsent(USER, {
      projectId: PROJECT, purpose: 'image', provider: 'agnes', model: 'agnes-image-2.5-flash', scopeSummary: { brief: 'summary', images: 2 }, isFreeEndpoint: true, decision: 'grant'
    });
    check('同意记录为 granted', granted.status === 'granted' && Boolean(granted.id));
    const againPreview = await egress.previewConsent(USER, {
      projectId: PROJECT, purpose: 'image', provider: 'agnes', model: 'agnes-image-2.5-flash', scopeSummary: { brief: 'summary', images: 2 }
    });
    check('已有同意可被 preview 发现', againPreview.existingConsentId === granted.id);

    // ---- assert：开关关闭时兼容模式 ----
    delete process.env.STUDIO_V2_EGRESS_GATEWAY;
    const legacy = await egress.assertEgress(USER, {
      projectId: PROJECT, purpose: 'image', provider: 'agnes', model: 'agnes-image-2.5-flash', scopeSummary: { brief: 'summary', images: 2 }
    });
    check('网关开关关闭时 legacy 放行并带 warning', legacy.allowed === true && legacy.mode === 'legacy');

    // ---- assert：开关开启时默认拒绝/同意放行 ----
    process.env.STUDIO_V2_EGRESS_GATEWAY = 'true';
    let requiredError = null;
    try {
      await egress.assertEgress(USER, {
        projectId: PROJECT, purpose: 'image', provider: 'agnes', model: 'agnes-image-2.5-flash', scopeSummary: { brief: 'other-scope' }
      });
    } catch (err) {
      requiredError = err;
    }
    check('不同发送范围在网关开启时必须重新同意', requiredError?.code === 'CONSENT_REQUIRED');
    const ok = await egress.assertEgress(USER, {
      projectId: PROJECT, purpose: 'image', provider: 'agnes', model: 'agnes-image-2.5-flash', scopeSummary: { brief: 'summary', images: 2 }
    });
    check('对应同意有效时网关放行', ok.allowed === true && ok.mode === 'consent' && ok.consentId === granted.id);
    const localOk = await egress.assertEgress(USER, { projectId: PROJECT, purpose: 'audio', provider: 'local-synth', model: 'ambient-synth' });
    check('本地 provider 网关开启也放行', localOk.allowed === true && localOk.mode === 'local');

    // ---- 撤销 ----
    const revoked = await egress.revokeConsent(USER, granted.id);
    check('同意可撤销', revoked === true);
    let revokedError = null;
    try {
      await egress.assertEgress(USER, {
        projectId: PROJECT, purpose: 'image', provider: 'agnes', model: 'agnes-image-2.5-flash', scopeSummary: { brief: 'summary', images: 2 }
      });
    } catch (err) {
      revokedError = err;
    }
    check('撤销后必须重新同意', revokedError?.code === 'CONSENT_REQUIRED');
    const list = await egress.listConsents(USER, PROJECT);
    check('同意列表可查（含撤销状态）', list.some((item) => item.id === granted.id && item.status === 'revoked'));
    const calls = await egress.listModelCalls(USER, PROJECT);
    check('模型调用列表接口可用', Array.isArray(calls));

    // ---- 模型调用记录（start/finish） ----
    const callId = await egress.startModelCall(USER, {
      projectId: PROJECT, purpose: 'image', provider: 'agnes', model: 'test-model', inputSummary: { promptChars: 3 }
    });
    check('模型调用开始记录', Boolean(callId));
    await egress.finishModelCall(callId, { status: 'succeeded', outputRef: { images: 1 } });
    const callsAfter = await egress.listModelCalls(USER, PROJECT);
    check('模型调用完成记录可查', callsAfter.some((item) => item.id === callId && item.status === 'succeeded'));

    // ---- 网关开启但缺少项目上下文时必须拒绝并提示 ----
    process.env.STUDIO_V2_EGRESS_GATEWAY = 'true';
    let noProjectError = null;
    try {
      await egress.assertEgress(USER, { purpose: 'image', provider: 'agnes', model: 'x', scopeSummary: {} });
    } catch (err) {
      noProjectError = err;
    }
    check('缺少项目上下文时拒绝并提示', noProjectError?.code === 'CONSENT_REQUIRED' && Array.isArray(noProjectError?.details?.warnings) && noProjectError.details.warnings.includes('PROJECT_REQUIRED_FOR_CONSENT'));
    delete process.env.STUDIO_V2_EGRESS_GATEWAY;

    await cleanupConsents();
  } catch (err) {
    failed += 1;
    console.error('STAGE-B TEST ERROR:', err.code || '', err.message);
  } finally {
    try { await cleanupConsents(); } catch { /* ignore */ }
  }

  console.log(`\nStage B：${passed} 通过，${failed} 失败`);
  process.exit(failed === 0 ? 0 : 1);
})();
