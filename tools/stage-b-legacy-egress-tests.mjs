#!/usr/bin/env node
/**
 * Stage B-06 测试：旧版外部 API 保护中间件
 * 用法：node tools/stage-b-legacy-egress-tests.mjs
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
require('../backend/node_modules/dotenv').config({ path: path.join(testsDir, '..', 'backend', '.env') });

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

const { legacyEgressGuard } = require('../backend/middleware/legacyEgressGuard');

function runGuard() {
  let nextCalled = false;
  const res = {
    code: null,
    body: null,
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; }
  };
  legacyEgressGuard({}, res, () => { nextCalled = true; });
  return { nextCalled, res };
}

delete process.env.STUDIO_V2_EGRESS_GATEWAY;
let off = runGuard();
check('网关关闭时旧版 API 放行（过渡行为）', off.nextCalled === true && off.res.code === null);

process.env.STUDIO_V2_EGRESS_GATEWAY = 'true';
let on = runGuard();
check('网关开启时旧版 API 被 403 拒绝', on.nextCalled === false && on.res.code === 403);
check('拒绝体为 EGRESS_BLOCKED 且不会触达旧路由', on.res.body?.error?.code === 'EGRESS_BLOCKED');
delete process.env.STUDIO_V2_EGRESS_GATEWAY;

console.log(`\nStage B-06（旧版外部 API 保护）：${passed} 通过，${failed} 失败`);
process.exit(failed ? 1 : 0);
