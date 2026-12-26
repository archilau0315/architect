/**
 * 桌面开发启动器：起 vite → 等页面就绪 → 起 Electron 窗口。
 * 不依赖 concurrently / wait-on / cross-env，少三个包少三分风险。
 */
const { spawn } = require('node:child_process');
const path = require('node:path');

const URL = 'http://localhost:3000/aitools/architect/';

const vite = spawn(process.execPath, [require.resolve('vite/bin/vite.js')], {
  cwd: path.join(__dirname, '..'),
  stdio: 'inherit'
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForDev() {
  for (let i = 0; i < 90; i += 1) {
    try {
      const res = await fetch(URL);
      if (res.ok) return true;
    } catch {
      /* 还没起来，继续等 */
    }
    await sleep(1000);
  }
  return false;
}

waitForDev().then((ok) => {
  if (!ok) {
    console.error(`[dev] vite 未在 90 秒内就绪：${URL}`);
    vite.kill();
    process.exit(1);
  }
  const electronBin = require('electron');
  const app = spawn(electronBin, ['.'], {
    cwd: path.join(__dirname, '..'),
    stdio: 'inherit',
    env: { ...process.env, KBIT_DEV: '1' }
  });
  app.on('exit', (code) => {
    vite.kill();
    process.exit(code ?? 0);
  });
});

process.on('SIGINT', () => {
  vite.kill();
  process.exit(0);
});
