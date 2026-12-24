/**
 * 自检用源码汇总：任务执行内核 = jobRunner 薄壳 + airun 各子模块
 * 拆分后自检脚本仍按原断言检查，不因文件位置变化而误报
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const FILES = [
  'services/jobRunner.js',
  'services/airun/index.js',
  'services/airun/lifecycle.js',
  'services/airun/progress.js',
  'services/airun/input.js',
  'services/airun/usage.js',
  'services/airun/executors/text.js',
  'services/airun/executors/image.js',
  'services/airun/executors/video.js',
  'services/airun/executors/local.js'
];

function runnerSource() {
  return FILES.map((file) => {
    try {
      return fs.readFileSync(path.join(ROOT, file), 'utf8');
    } catch {
      return '';
    }
  }).join('\n');
}

module.exports = runnerSource;
