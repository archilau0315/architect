/**
 * 桌面客户端主进程（薄客户端）：
 * - 加载现有网页（开发指向 vite，生产指向 dist）
 * - 只对外暴露 4 个能力：选目录、扫目录、读文件、定位文件
 * - 素材库根目录登记在 userData，读文件只允许这些目录内
 * 业务数据全部走 https://api.kbitai.com.cn，本地不存库。
 */
const { app, BrowserWindow, dialog, ipcMain, shell, protocol } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const isDev = process.env.KBIT_DEV === '1';
const API_BASE = 'https://api.kbitai.com.cn';
const MAX_SCAN = 2000;
const MAX_READ = 100 * 1024 * 1024;
const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp']);

// 固定应用名，避免 userData 目录带上 package.json 里的中文全名
app.setName('ChiefImageArchitect');
// Windows 高版本上 Chromium 沙箱会导致启动即崩（退出码 0xC0000003），打包后双击也走这里
app.commandLine.appendSwitch('no-sandbox');

protocol.registerSchemesAsPrivileged([
  { scheme: 'kbit-file', privileges: { standard: true, secure: true, supportFetchAPI: true, bypassCSP: true } }
]);

let win = null;

/** 比较版本号：a>b 返回 1，相等 0，小于 -1；只比数字段 */
function compareVersion(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

const storeFile = () => path.join(app.getPath('userData'), 'local-sources.json');

function readRoots() {
  try {
    // 兼容手动编辑带来的 BOM
    const text = fs.readFileSync(storeFile(), 'utf8').replace(/^\uFEFF/, '');
    const raw = JSON.parse(text);
    return Array.isArray(raw.roots) ? raw.roots : [];
  } catch {
    return [];
  }
}

function writeRoots(roots) {
  fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
  fs.writeFileSync(storeFile(), JSON.stringify({ roots }, null, 2), 'utf8');
}

function withinRoots(target) {
  const full = path.resolve(target);
  return readRoots().some((root) => {
    const base = path.resolve(root);
    return full === base || full.startsWith(base + path.sep);
  });
}

function walk(root, limit) {
  const files = [];
  let truncated = false;
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (['node_modules', '$RECYCLE.BIN', 'System Volume Information'].includes(entry.name)) continue;
        stack.push(full);
        continue;
      }
      if (files.length >= limit) {
        truncated = true;
        break;
      }
      const ext = path.extname(entry.name).toLowerCase();
      let stat;
      try {
        stat = fs.statSync(full);
      } catch {
        continue;
      }
      files.push({ path: full, name: entry.name, ext, size: stat.size, mtime: stat.mtimeMs, isImage: IMG_EXT.has(ext) });
    }
    if (truncated) break;
  }
  return { files, truncated };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    title: '首席图像架构师',
    autoHideMenuBar: true,
    backgroundColor: '#0b0b0d',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (isDev) {
    win.loadURL('http://localhost:3000/aitools/architect/');
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist-desktop', 'index.html'));
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(() => {
  protocol.handle('kbit-file', async (request) => {
    try {
      const target = decodeURIComponent(new URL(request.url).pathname.replace(/^\//, ''));
      if (!withinRoots(target)) return new Response('forbidden', { status: 403 });
      const buf = await fs.promises.readFile(target);
      const ext = path.extname(target).toLowerCase();
      const mime = ext === '.png' ? 'image/png'
        : ext === '.webp' ? 'image/webp'
          : ext === '.gif' ? 'image/gif'
            : 'image/jpeg';
      return new Response(buf, {
        headers: { 'content-type': mime, 'access-control-allow-origin': '*' }
      });
    } catch (err) {
      return new Response(`preview error: ${err.message}`, { status: 500 });
    }
  });

  ipcMain.handle('desktop:apiBase', () => API_BASE);

  ipcMain.handle('desktop:pickDirectory', async () => {
    const result = await dialog.showOpenDialog(win, { title: '选择素材目录', properties: ['openDirectory'] });
    if (result.canceled || result.filePaths.length === 0) return null;
    const picked = result.filePaths[0];
    const roots = readRoots();
    if (!roots.includes(picked)) writeRoots([...roots, picked]);
    return picked;
  });

  ipcMain.handle('desktop:scanDirectory', (_event, payload) => {
    const root = payload && payload.root;
    if (!root || !withinRoots(root)) return { files: [], truncated: false, error: 'not registered' };
    const limit = Math.min(Number(payload.max) || MAX_SCAN, MAX_SCAN);
    return walk(root, limit);
  });

  ipcMain.handle('desktop:readFile', (_event, filePath) => {
    if (!filePath || !withinRoots(filePath)) throw new Error('路径不在已登记的素材目录内');
    const stat = fs.statSync(filePath);
    if (stat.size > MAX_READ) throw new Error('文件超过 100MB');
    return fs.readFileSync(filePath);
  });

  ipcMain.handle('desktop:reveal', (_event, filePath) => {
    if (filePath && withinRoots(filePath)) shell.showItemInFolder(filePath);
  });

  ipcMain.handle('desktop:roots', () => readRoots());
  ipcMain.handle('desktop:forgetRoot', (_event, root) => {
    writeRoots(readRoots().filter((item) => item !== root));
    return true;
  });

  // 版本检测：优先问 Gitee（国内可达），失败再问 GitHub；都由主进程发起，不受页面跨域限制
  ipcMain.handle('desktop:checkUpdate', async () => {
    const current = app.getVersion();
    const sources = [
      'https://gitee.com/api/v5/repos/archilau/architect/releases/latest',
      'https://api.github.com/repos/archilau0315/architect/releases/latest'
    ];
    for (const url of sources) {
      try {
        const res = await fetch(url, { headers: { 'user-agent': 'ChiefImageArchitect' } });
        if (!res.ok) continue;
        const data = await res.json();
        const tag = String(data.tag_name || data.name || '').replace(/^v/i, '');
        if (!tag) continue;
        if (compareVersion(tag, current) <= 0) return { hasUpdate: false, current, latest: current };
        const asset = (data.assets || []).find((item) => /\.exe$/i.test(item.name || ''));
        return {
          hasUpdate: true,
          current,
          latest: tag,
          notes: String(data.body || '').slice(0, 500),
          downloadUrl: asset?.browser_download_url || data.html_url || ''
        };
      } catch {
        /* 换下一个源 */
      }
    }
    return { hasUpdate: false, current, latest: current, error: 'check_failed' };
  });

  ipcMain.handle('desktop:openExternal', (_event, url) => {
    if (/^https?:\/\//i.test(url || '')) shell.openExternal(url);
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
