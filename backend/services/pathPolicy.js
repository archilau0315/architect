/**
 * 本机路径策略
 *
 * 默认允许所有固定盘（C:\, D:\, E:\ ...）。
 * 如需收紧，在 backend/.env 设置 IMPORT_ROOTS=E:\media;D:\projects。
 */
const fs = require('fs');
const path = require('path');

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
  return driveRoots();
}

function assertAllowed(target) {
  const resolved = path.resolve(String(target || '').trim());
  const roots = allowedRoots();
  const ok = roots.some((root) => resolved === root || resolved.startsWith(root.endsWith(path.sep) ? root : root + path.sep));
  if (!ok) {
    throw Object.assign(new Error('该目录不在允许导入的范围内'), { code: 'PATH_NOT_ALLOWED' });
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw Object.assign(new Error('目录不存在'), { code: 'PATH_NOT_FOUND' });
  }
  return resolved;
}

module.exports = { allowedRoots, assertAllowed };
