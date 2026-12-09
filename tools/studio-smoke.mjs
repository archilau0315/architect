#!/usr/bin/env node
/**
 * Studio 只读冒烟检查 / Read-only smoke test
 * 用法: node tools/studio-smoke.mjs
 * 环境变量: STUDIO_BASE（默认 http://127.0.0.1:3001）
 *           STUDIO_TOKEN（默认 dev-local）
 */

const BASE = (process.env.STUDIO_BASE || 'http://127.0.0.1:3001').replace(/\/+$/, '');
const TOKEN = process.env.STUDIO_TOKEN || 'dev-local';

const checks = [
  { name: '健康检查 / health', path: '/api/health', public: true },
  { name: '厂商列表 / providers', path: '/api/providers' },
  { name: '项目列表 / projects', path: '/api/projects' },
  { name: '行业模板 / templates', path: '/api/projects/templates' },
  { name: '知识来源 / knowledge', path: '/api/knowledge/sources' },
  { name: '数字员工 / agents', path: '/api/agents' },
  { name: '交付物 / deliverables', path: '/api/deliverables' }
];

let failed = 0;

for (const check of checks) {
  const started = Date.now();
  try {
    const res = await fetch(`${BASE}${check.path}`, {
      headers: check.public ? {} : { 'X-Session-Token': TOKEN }
    });
    const body = await res.text();
    const ok = res.ok;
    if (!ok) failed += 1;
    const hint = ok ? `${body.length} bytes` : body.slice(0, 80).replace(/\s+/g, ' ');
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(res.status).padEnd(3)}  ${check.name}  ${Date.now() - started}ms  ${hint}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL  ---  ${check.name}  连接失败: ${err.message}`);
  }
}

if (failed === 0) {
  console.log('\n全部通过 / all checks passed');
  process.exit(0);
}

console.log(`\n${failed} 项失败 / ${failed} check(s) failed`);
process.exit(1);
