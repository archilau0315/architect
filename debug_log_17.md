# 调试日志

## 2026-12-24｜磁盘清理（第二轮：回收站/镜像/测试程序/冗余 swap）

- 模块：服务器磁盘与 MySQL 配置，无业务代码改动
- 变更简述：
  1. 清空宝塔回收站 `/.Recycle_bin`：2.4G → 108K（内含历史删除的 Portfolio `.git` objects、旧 api 目录备份等）。
  2. `docker image prune -af`：回收 2.815G（76 个镜像仅 3 个在用）。
  3. 删除 MySQL 自带测试程序与静态库：`mysql_client_test`、`mysql_client_test_embedded`、`mysql_embedded`、`mysqltest`、`mysqltest_embedded`、`mysqlxtest`、`lib/libmysqld.a`，合计约 1.47G。**`mysqld` 主程序 282M 保留未动**。
  4. 移除冗余 swap：`swapoff /swapfile2` → 删除 4G 文件 → 从 `/etc/fstab` 移除。原 8G 双 swap（实际只用 646M）降为 4G，内存与交换均正常。
- 结果：可用空间 **9.4G → 21G**，使用率 **75% → 47%**；累计从最初 4.9G/87% 释放约 16G。
- 备注：
  1. 服务复查全部正常：`api health` 200、前端 200、`kbitai-api` online（8h）、`archiken-license/server/kernel` 三个容器 Up 2 weeks (healthy)。
  2. **更正上一轮判断**：之前推测 binlog 未清理是"MySQL 8 改用 `binlog_expire_logs_seconds`"，实测报 `Unknown system variable`，说明本机是 **MySQL 5.7**，`expire_logs_days=10` 写法正确且有效。旧文件（10 月 27 日，259M）滞留的真实原因是 binlog 轮转频率低，5.7 只在轮转时清理过期文件。
  3. binlog 手动清理未成功：`.env` 里的 `DB_USER` 无 `SUPER` 权限，`PURGE BINARY LOGS` 报 `Access denied`。考虑到磁盘已降至 47%，380M 的 binlog 不再构成风险，**未强行获取 root 密码**，留待后续在宝塔面板数据库管理中手动清理。
  4. 我的清理脚本第 5 步（改 `my.cnf`）因 `grep` 未加 `sudo` 读到 `Permission denied`，判定为"未找到配置"而跳过了 `sed`，**实际未对 `my.cnf` 做任何修改**，配置保持原样（`expire_logs_days = 10` 仍然有效）。
