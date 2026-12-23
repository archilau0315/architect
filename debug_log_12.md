# 调试日志

## 2026-12-24｜去除「返回旧版」入口 + 经典版视频路由下线

- 模块：`index.tsx`（入口路由）、`src/studio/StudioApp.tsx`（顶栏）、`src/studio/ui/i18n.ts`（文案）、`backend/server.js`（路由拦截）、生产 `server.js`
- 变更简述：
  1. **入口默认改为数字工作室**：`index.tsx` 原本只在 `#/studio` 或 `?studio=1` 时渲染 Studio，现在默认就渲染 Studio；仅当 hash 是 `#/classic` 才渲染经典版 App。经典版**不删**，留作登录兜底（Studio 自身没有登录页，靠经典版登录后共享 localStorage 会话）。
  2. **去掉「返回旧版」按钮**：`StudioApp.tsx` 顶栏那个指向 `#/classic` 的 ghost 按钮整块删除；`i18n.ts` 里随之无引用的 `back` 文案键删除。
  3. **登录提示文案改写**：原「请先在旧版界面登录，再回到 #/studio」→「请先去登录，登录后回到工作室」（中英同步）。横幅里的「去登录」链接保留，仍跳 `#/classic`，这是唯一的登录通道，不能删。
  4. **经典版视频路由下线**：删除 `videoTasks` / `videoProjects` / `videoAssets` 三组路由的挂载（本地带 `legacyEgressGuard`，线上原版不带），改为在通用 `/api/ph8` 通配路由**之前**加一段 410 拦截，覆盖 `/api/ph8/video-{tasks,projects,assets}` 与 `/api/ph8-openai/` 同名三条，共 6 个前缀。返回 `{success:false, error:'VIDEO_RETIRED'}`，让老请求拿到明确答复而不是被通配路由接住产生歧义。
  5. **不动 `/api/ph8/user-info`**：它占 ph8 调用量的 96%（950/993），是新 Studio 界面取用户等级/积分的接口，砍了整个界面拿不到用户信息。`/api/ph8` 的其余能力（出图/出视频/计费/网关）也全部保留。
- 备注：
  1. **验证结果**：`/api/ph8/video-tasks`、`/api/ph8/video-projects`、`/api/ph8/video-assets` 均返回 **410**；`/api/ph8/user-info` 200、`/api/providers` 401、`/api/health` 200，说明下线只命中视频三组，未波及其它。
  2. 前端首页 200，新入口 `index-IG-I-Aj2.js` 200；`assets/` 25 个文件，与本地 `dist` 一致。
  3. 踩坑：`kbssh put` 到已存在的远端目录是**合并**而非覆盖，第二轮上传把上一轮的 `index-CsP80cNr.js` 一起留在了线上。已删除残留并用 `diff` 核对 assets 清单一致。以后每次上传前先 `rm -rf` 远端临时目录。
  4. 备份：旧 `server.js` → `/www/backup/server.js.bak-20261224-0011`，旧前端整目录 → `/www/backup/fe-architect-20261224-0011.tar.gz`（6.0M，这次带了 sudo，可用）。
  5. 回滚路径：`sudo cp /www/backup/server.js.bak-20261224-0011 .../server.js && sudo pm2 restart kbitai-api`；前端 `sudo tar xzf /www/backup/fe-architect-20261224-0011.tar.gz -C /www/wwwroot/kbitai.com.cn/aitools`。
