# 调试日志

## 2026-12-24｜磁盘清理（第一轮：零风险项）

- 模块：服务器磁盘 / Docker / systemd 日志，无业务代码改动
- 变更简述：
  1. 扫描发现根分区 40G 已用 87%（仅剩 4.9G），主要占用：`/var` 10G（其中 docker 9.5G）、`/www/server` 4.7G、`/.Recycle_bin` 2.4G、双 swapfile 共 8G。
  2. 执行 `docker builder prune -af`，清理 258 条构建缓存。
  3. 执行 `journalctl --vacuum-size=50M`，systemd 日志 168M → 104M。
- 结果：可用空间 **4.9G → 9.4G**，使用率 **87% → 75%**。
- 备注：
  1. 复查无副作用：`api health` 200、前端 200，`archiken-license/server/kernel` 三个容器全部 Up 2 weeks (healthy)。
  2. **待确认项（未执行）**：① 宝塔回收站 `.Recycle_bin` 2.4G（含 Portfolio 的 .git objects、旧 api 目录备份）；② 73 个非活跃 docker 镜像 3.57G（当前只 3 个在用）；③ MySQL 测试二进制约 800M（`mysql_embedded`、`mysqltest_embedded` 等，生产无用）；④ `libmysqld.a` 674M 静态库；⑤ `swapfile2` 4G（当前 swap 仅用 643M，双 swap 过剩）；⑥ binlog 340M。
  3. **binlog 异常**：`/etc/my.cnf` 已配 `expire_logs_days=10`，但 `mysql-bin.000013` 仍停留在 10 月 27 日（259M）未被清理，说明该配置未生效（MySQL 8 已改用 `binlog_expire_logs_seconds`）。需改配置或手动 `PURGE BINARY LOGS`。
  4. 全部操作为只读扫描 + 缓存清理，未删除任何业务文件、未重启任何服务。
