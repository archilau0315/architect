# 调试日志

## 2026-12-24｜密钥安全处理（澄清误报 + 移除源码硬编码）

- 模块：`backend/services/baiduSearchService.js`、本地与线上 `.env`
- 变更简述：
  1. **澄清上一轮的误报**：debug_log_15 中记录的「日志明文打印 API Key」经复核**不成立**。日志原文是 `[Tavily] API Key 未配置，搜索功能将不可用`，是我在排查脚本里用 `sed 's/(password|token|secret|key)[^,;]{0,60}/\1=***/gi'` 做脱敏时，把中文后半句一并吃成了 `=***`，看起来像泄露。实测日志中 `tvly-` 形态字符串出现 **0 次**，无任何真实密钥外泄。
  2. **发现并修复真实问题**：`baiduSearchService.js` 第 3、4 行把百度的 `BAIDU_API_KEY` 与 `BAIDU_SECRET_KEY` 以 `process.env.X || '硬编码值'` 形式写死在源码里，而线上 `.env` 与本地 `.env` **都没有这两个变量**——等于一直靠源码里的明文密钥在跑。这两个值会随 git 仓库分发，属真实泄露面。
  3. 处理方式：先把两个密钥补入线上 `.env`（已备份原文件到 `/www/backup/env-*.bak`）与本地 `.env`（`.env` 已被 `.gitignore` 忽略），再删除源码中的硬编码兜底，改为纯环境变量读取，并在缺失时输出告警。
- 验证：`node --check` 通过；`pm2 restart` 后 `/api/health` 200；启动日志中**未出现**「密钥未配置」告警，说明环境变量读取成功；`/api/providers`、`/api/reference-assets`、`/api/artifacts` 均返回 401（挂载正常）。
- 备注：
  1. 备份文件：`/www/backup/baiduSearchService.js.bak-20261224-*`（旧硬编码版）、`/www/backup/env-*.bak`（旧 .env）。**旧备份里仍含明文密钥，确认稳定后建议删除**。
  2. `/api/asset-tags` 与 `/api/search` 根路径返回 404 属正常：这两个路由只定义了 `/web`、`/similar`、`/stats` 等子路径，没有根路径处理器。
  3. **安全观察**：错误日志中累计出现 99 次 `/api/.env`、28 次 `/api/config.json`、26 次 `/api/env.js` 的 404 探测，属外部自动化扫描器在找敏感文件。当前全部 404 拦截成功，无泄露，但说明站点已被扫描，后续可考虑在 Nginx 层加限流或宝塔防火墙规则。
  4. 本次改动只涉及一个服务文件，未触碰业务逻辑。
