# 调试日志

## 2026-12-24｜修复遗留脚本语法错误 + 恢复类型检查 + 线上全量探测

- 模块：`backend/debug_ph8_server.js`、`backend/monitor_ph8.js`、`tsconfig.json`
- 变更简述：
  1. `debug_ph8_server.js` 里 3 处 `=&gt;` 还原为 `=>`、1 处 `&amp;&amp;` 还原为 `&&`（早期从网页复制粘贴，HTML 实体被写进源码）
  2. `monitor_ph8.js` L22 括号错位 `console.log('...', (i + 1, '行');` → `console.log('...', i + 1, '行');`
  3. `tsconfig.json` 的 exclude 增加 `architect`：项目内存在一个 4.46MB / 358 文件的**旧项目副本** `Architect/architect/`（未被 git 跟踪，`.gitignore` 早已写 `/architect/`），它一直参与 tsc 检查并掩盖真实诊断
- 验证：
  - 两个脚本 `node --check` 通过（此前报 SyntaxError）
  - 修正脚本语法后 tsc 才能跑到类型阶段，暴露 **128 个类型错误**，集中在 tldraw 形状类型：`StudioCardShape` 不满足 `TLShape` 约束 → `type === 'studio-card'` 被判 never（`StudioCanvas.tsx` 26 处、`cardJobs.ts` 3 处）；另有缺 `vite-env.d.ts` 导致 `import.meta.env` 报错
  - **这些是历史欠账，不影响运行**：`npm run build` 用 esbuild 不做类型检查，构建与线上运行均正常
- 线上探测（上传后复核）：
  | 项 | 结果 |
  |---|---|
  | 后端 188 个 js 全量语法检查 | 0 失败 |
  | pm2 运行时错误 | 仅 `/api/upload/asset` 404（前端先试该路由） |
  | 首页 | 200，`Cache-Control: no-cache`（不会缓存旧页面） |
  | `/api/upload/image` | 400（缺参数，接口存在） |
  | `/api/upload/asset` | 404（线上无此路由） |
  | airun | 已加载，jobRunner 内 7 处引用，executors 齐全 |
  | 前端入口 js/css | 均 200 |
  | 磁盘 | 47%（20G 可用），负载 0.35 |
- 备注：`Architect/architect/` 旧副本建议后续确认后删除（4.46MB，含完整旧源码与 .env.example），本次仅从 tsc 排除，未删文件。
