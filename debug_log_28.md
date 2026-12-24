# 调试日志

## 2026-12-24｜P0 上线：airun 内核 + Studio 增强 + 局部重绘 上生产

- 模块：后端 `services/airun/`（新增）、`services/jobRunner.js`、`services/promptCompiler.js`、`routes/jobs.js`；前端整站 `dist/`；站点公共目录 `public/tldraw-zh-cn.json`
- 变更简述：
  1. **备份**：`/home/Archilau-kbitai/kb_backup/p0_20261224_132828/`（api_backend.tar.gz 345K、frontend.tar.gz 11M）
  2. **差异核对**（上传前）：线上 `jobRunner.js` 与本地拆分前版本（`e2bf1b2^`）逐字节一致，仅差 BOM；线上 `routes/jobs.js`、`promptCompiler.js` 与本地仅差本次新增内容 → 覆盖无副作用。**注：线上 `wc -l` 与本地 PowerShell 统计口径不同，实际 diff 才是准的**
  3. **后端上线**：14 个新文件（airun 11 + jobRunner + promptCompiler + jobs.js），先 `node --check` 全过，再落盘并 `chown www:www`，`pm2 restart kbitai-api`
  4. **依赖**：jimp / mammoth / pdf-parse / pptxgenjs 线上本就齐全，未额外安装
  5. **前端上线**：`dist` 打 tar.gz（120.55MB → 31.51MB），服务器侧 `tar -x` 覆盖（**不删除**目录原有图片与 terms.html）；语言包放到 `/www/wwwroot/kbitai.com.cn/public/`
- 验证：
  - 后端：`/api/providers`、`/api/projects`、`/api/studio/documents`、`POST /api/jobs` 均返回 **401**（未登录，路由正常）；`pm2` 状态 online，启动 4s、内存 144MB；error 日志无 `Cannot find module` / `SyntaxError`
  - 前端：`/aitools/architect/` **200**、入口 JS `index-DKbQSkbn.js` **200 (1.06MB)**、入口 CSS **200 (311KB)**、`/public/tldraw-zh-cn.json` **200 (30KB)**
- 备注：
  1. 线上仍无 `/api/upload/asset`（该路由只在本地开发用 `/image`）。前端构建产物会先试 `/asset` 拿到一次 404 再回退 `/image`，功能不受影响但控制台会有噪音；要不要加别名路由待定。
  2. 权限：`/www` 下目录 `Archilau-kbitai` 不可写，需 `sudo`；部署采用「sftp 传 /tmp → sudo cp 落盘」。
  3. 部署脚本留在 `/tmp/deploy_backend.sh`、`/tmp/deploy_front.sh`（重启后 /tmp 可能清理）。
