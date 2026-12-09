/**
 * 调用 Windows 原生文件夹选择框 / 资源管理器
 * 仅在本机桌面会话可用；非 Windows 或远程调用时由路由层拒绝。
 */
const { spawn } = require('child_process');

const PICK_SCRIPT = [
  'Add-Type -AssemblyName System.Windows.Forms | Out-Null',
  '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
  "$d.Description = '选择项目文件夹'",
  '$d.ShowNewFolderButton = $true',
  'if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }'
].join('; ');

function pickFolder(timeoutMs = 300000) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') {
      return reject(Object.assign(new Error('仅支持 Windows'), { code: 'UNSUPPORTED_PLATFORM' }));
    }

    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', PICK_SCRIPT], {
      windowsHide: true
    });

    let out = '';
    let err = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(Object.assign(new Error('选择文件夹超时'), { code: 'PICK_TIMEOUT' }));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => { out += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { err += chunk.toString('utf8'); });

    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(Object.assign(error, { code: 'PICK_FAILED' }));
    });

    child.on('close', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const picked = out.trim();
      if (picked) return resolve(picked);
      if (err.trim()) return reject(Object.assign(new Error(err.trim().slice(0, 200)), { code: 'PICK_FAILED' }));
      resolve(null);
    });
  });
}

function openFolder(dir) {
  if (process.platform !== 'win32') {
    throw Object.assign(new Error('仅支持 Windows'), { code: 'UNSUPPORTED_PLATFORM' });
  }
  const child = spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' });
  child.unref();
}

module.exports = { pickFolder, openFolder };
