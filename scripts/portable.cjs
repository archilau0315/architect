/**
 * 生成绿色版客户端（免安装）：Electron 运行时 + 应用代码 + 带 --no-sandbox 的启动器。
 * 不依赖 electron-builder，不联网。
 * 用法：npm run make:portable
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const SRC_DIST = path.join(ROOT, 'node_modules', 'electron', 'dist');
const OUT = path.join(ROOT, 'release', 'portable', 'ChiefImageArchitect');
// 只保留中文/英文语言包，其余删掉省体积
const KEEP_LOCALES = new Set(['zh-CN.pak', 'en-US.pak']);

function copyRuntime() {
  for (const entry of fs.readdirSync(SRC_DIST)) {
    fs.cpSync(path.join(SRC_DIST, entry), path.join(OUT, entry), { recursive: true });
  }
  const locales = path.join(OUT, 'locales');
  if (fs.existsSync(locales)) {
    for (const file of fs.readdirSync(locales)) {
      if (!KEEP_LOCALES.has(file)) fs.rmSync(path.join(locales, file), { force: true });
    }
  }
}

function copyApp() {
  fs.cpSync(path.join(ROOT, 'electron'), path.join(OUT, 'electron'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'dist-desktop'), path.join(OUT, 'dist-desktop'), { recursive: true });
  const pkg = {
    name: 'chief-image-architect',
    productName: 'ChiefImageArchitect',
    version: '0.1.0',
    description: '首席图像架构师 桌面客户端',
    main: 'electron/main.cjs'
  };
  fs.writeFileSync(path.join(OUT, 'package.json'), JSON.stringify(pkg, null, 2), 'utf8');
}

function writeLauncher() {
  // Windows 下必须用进程参数 --no-sandbox，双击 electron.exe 会直接崩
  const bat = ['@echo off', 'cd /d "%~dp0"', 'start "" "%~dp0electron.exe" . --no-sandbox', ''].join('\r\n');
  fs.writeFileSync(path.join(OUT, 'Start-ChiefImageArchitect.bat'), bat, 'ascii');
}

function writeIcon() {
  // 快捷方式图标需要 .ico，用 Pillow 生成标准多尺寸图标
  const png = path.join(OUT, 'dist-desktop', 'archi01.png');
  if (!fs.existsSync(png)) return;
  execFileSync('python', [path.join(__dirname, 'make-icon.py'), png, path.join(OUT, 'app-icon.ico')], { stdio: 'inherit' });
}

function writeShortcutBat() {
  // 快捷方式只能存绝对路径，因此由用户在解压后运行一次，按当前所在目录生成
  // 图标先复制到 %LOCALAPPDATA%\ChiefImageArchitect：直接引用程序目录里的 ico 时外壳读不到
  const command = `$d=[Environment]::GetFolderPath('Desktop'); $i=Join-Path $env:LOCALAPPDATA 'ChiefImageArchitect'; New-Item -ItemType Directory -Force -Path $i | Out-Null; Copy-Item '%~dp0app-icon.ico' (Join-Path $i 'app-icon.ico') -Force; $p=Join-Path $d 'ChiefImageArchitect.lnk'; $s=(New-Object -ComObject WScript.Shell).CreateShortcut($p); $s.TargetPath='%~dp0electron.exe'; $s.Arguments='. --no-sandbox'; $s.WorkingDirectory='%~dp0'; $s.IconLocation=(Join-Path $i 'app-icon.ico')+',0'; $s.Description='Chief Image Architect'; $s.Save(); Write-Output ('Shortcut: ' + $p)`;
  const bat = [
    '@echo off',
    'setlocal',
    'cd /d "%~dp0"',
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "${command}"`,
    ''
  ].join('\r\n');
  fs.writeFileSync(path.join(OUT, 'Create-Shortcut.bat'), bat, 'ascii');
}

function report() {
  const files = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(full);
    }
  })(OUT);
  const bytes = files.reduce((sum, f) => sum + fs.statSync(f).size, 0);
  console.log('输出目录:', OUT);
  console.log('文件数:', files.length);
  console.log('体积:', (bytes / 1024 / 1024).toFixed(1), 'MB');
  console.log('启动器: Start-ChiefImageArchitect.bat');
}

if (!fs.existsSync(path.join(SRC_DIST, 'electron.exe'))) {
  console.error('缺少 Electron 运行时，请先执行 npm install');
  process.exit(1);
}
if (!fs.existsSync(path.join(ROOT, 'dist-desktop', 'index.html'))) {
  console.error('缺少 dist-desktop，请先执行 npm run build:desktop');
  process.exit(1);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
copyRuntime();
copyApp();
writeIcon();
writeLauncher();
writeShortcutBat();
report();
