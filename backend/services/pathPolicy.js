/**
 * 本机路径策略
 *
 * 安全默认：
 *   - 未配置 IMPORT_ROOTS 且未开启 ALLOW_ANY_PATH 时，只允许项目目录；
 *   - 开发需要全盘访问时显式设置 ALLOW_ANY_PATH=true；
 *   - 也可用 IMPORT_ROOTS 精确限定（分号分隔）。
 */
const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

function driveRoots() {
  const drives = [];
  for (let code = 65; code <= 90; code += 1) {
    const root = `${String.fromCharCode(code)}:\\`;
    try {
      if (fs.existsSync(root)) drives.push(path.resolve(root));
    } catch {
      /* 忽略不可访问的盘符 */
    }
  }
  return drives;
}

function allowedRoots() {
  const raw = process.env.IMPORT_ROOTS;
  if (raw && raw.trim() && raw.trim() !== '*') {
    return raw
      .split(/[;,]/)
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => path.resolve(item));
  }

  if (raw === '*' || process.env.ALLOW_ANY_PATH === 'true') {
    return driveRoots();
  }

  // 安全默认：只允许项目目录本身
  return [PROJECT_ROOT];
}

function assertAllowed(target) {
  const resolved = path.resolve(String(target || '').trim());
  const roots = allowedRoots();
  const ok = roots.some((root) => resolved === root || resolved.startsWith(root.endsWith(path.sep) ? root : root + path.sep));
  if (!ok) {
    throw Object.assign(new Error('该目录不在允许范围内'), { code: 'PATH_NOT_ALLOWED' });
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw Object.assign(new Error('目录不存在'), { code: 'PATH_NOT_FOUND' });
  }
  return resolved;
}

module.exports = { allowedRoots, assertAllowed, PROJECT_ROOT };