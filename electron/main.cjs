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

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
