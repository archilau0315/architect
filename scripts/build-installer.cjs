/**
 * Windows 安装包构建脚本（对齐 ArchiKen 的做法）
 *
 * 1) 输出目录放系统临时目录（英文路径）：NSIS 在非 ASCII 目录下生成卸载器容易失败；
 * 2) 项目根 node_modules 依赖与 electron-builder 不兼容（proper-lockfile / chalk 版本冲突），
 *    因此默认借用 ArchiKen 的 electron-builder 与其 NSIS 缓存，可用 ELECTRON_BUILDER_CLI 覆盖；
 * 3) 构建完成后把安装包、blockmap、latest.yml 复制回项目 release/。
 *
 * 前置：已执行 npm run build:desktop（dist-desktop 存在）。
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const { version } = require(path.join(root, 'package.json'));
const stage = path.join(os.tmpdir(), 'chief-image-architect-dist');
const release = path.join(root, 'release');

const builderCli = process.env.ELECTRON_BUILDER_CLI
  || 'E:\\works\\Aidev\\KbitaiWorld\\kbitai_com_cn\\aitools\\Archi_Ken\\node_modules\\electron-builder\\out\\cli\\cli.js';

if (!fs.existsSync(path.join(root, 'dist-desktop', 'index.html'))) {
  console.error('[installer] 缺少 dist-desktop，请先执行 npm run build:desktop');
  process.exit(1);
}
if (!fs.existsSync(builderCli)) {
  console.error(`[installer] 找不到 electron-builder：${builderCli}`);
  process.exit(1);
}

fs.rmSync(stage, { recursive: true, force: true });
console.log(`[installer] builder: ${builderCli}`);
execFileSync(process.execPath, [
  builderCli, '--win', 'nsis', '--publish', 'never',
  // 直接用本地已解压的 Electron，避免打包时联网下载（本机 TLS 常被拦断）
  `--config.electronDist=${path.join(root, 'node_modules', 'electron', 'dist')}`,
  `--config.directories.output=${stage}`
], { cwd: root, stdio: 'inherit' });

fs.mkdirSync(release, { recursive: true });
const artifacts = [
  `ChiefImageArchitect-Setup-${version}.exe`,
  `ChiefImageArchitect-Setup-${version}.exe.blockmap`,
  'latest.yml'
];
for (const name of artifacts) {
  const from = path.join(stage, name);
  if (!fs.existsSync(from)) {
    console.error(`[installer] 缺少产物：${from}`);
    process.exit(1);
  }
  fs.copyFileSync(from, path.join(release, name));
  console.log(`[installer] ${name} -> release/`);
}
fs.rmSync(stage, { recursive: true, force: true });
console.log('[installer] 完成');
