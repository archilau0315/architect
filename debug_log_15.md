# 调试日志

## 2026-12-24｜运维加固：pm2 开机自启 + 日志切割

- 模块：服务器运维配置（pm2 / systemd / pm2-logrotate），无业务代码改动
- 变更简述：
  1. **补齐开机自启**：检查发现 `pm2-root.service` 已是 `enabled`，但 `/root/.pm2/dump.pm2` **不存在**——这意味着服务器重启后 systemd 会拉起 pm2 守护进程，却因为进程列表是空的而**一个应用都不启动**，属于"看起来配好了、实际无效"的假象。已执行 `pm2 save` 生成 `dump.pm2`（9.7K），自启链路现在才真正闭环。
  2. **安装日志切割**：`pm2 install pm2-logrotate`（v3.0.1，模块 pid 319700，online）。
  3. **切割策略**：`max_size=20M`、`retain=14`（留 14 份）、`compress=true`（切完 gzip）、`rotateInterval='0 0 * * *'`（每天 0 点切）、`workerInterval=30`、`rotateModule=true`（模块自身日志也切）。
- 备注：
  1. 验证：`pm2 conf pm2-logrotate` 六项配置全部生效；`systemctl is-enabled pm2-root` = enabled；`/api/health` = 200；`kbitai-api` 仍 online。
  2. `systemctl is-active pm2-root` = **inactive**，但这是正常的：当前 pm2 是手动启动的（不归 systemd 管），单元处于 inactive 不影响开机自启。**切勿**在此状态下执行 `systemctl start pm2-root`，会产生第二个 pm2 守护进程造成端口冲突与进程双写。
  3. 排查 `↺ 305` 重启计数：错误日志 771 条 `Error: AppError` 经抽样末条为 `statusCode: 404, status: 'fail'`，属正常 404 兜底，**不是崩溃循环**；305 为历史累计（含历次部署的手动 restart），当前 uptime 8h 稳定。
  4. **遗留风险一（磁盘）**：根分区 40G 已用 87%，仅剩 4.9G。`/www/kbitai-export-data` 与根分区同盘（仅占 20K），所以 `videoExportMonitor` 日志里反复出现「导出盘空间偏低：剩余 4.8GB」——它误以为这是独立磁盘，实为根分区告警。磁盘是真紧张，需尽快清理或扩容。
  5. **遗留风险二（密钥泄露）**：错误日志中出现明文 `[Tavily] API Key=...`，任何能看日志的人（宝塔后台、运维账号）都能拿到。建议改为只打印密钥后 4 位，或直接不打印。属代码改动，待确认后再动。
  6. 现有日志 11M（out 11M / error 850K），未手动清空以免丢失排查依据；达到 20M 或次日 0 点后由 logrotate 自动接管。
