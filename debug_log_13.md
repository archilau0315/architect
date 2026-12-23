# 调试日志

## 2026-12-24｜表结构完整性核查（代码引用 vs 线上实际）

- 模块：`database/key_alert_deliveries.sql`（新增）、生产数据库
- 变更简述：
  1. 扫 `backend/` 全部 js（排除 node_modules、backups），正则提取 `kbit_*` 标识符 59 个（已剔除误匹配的 `kbit_ai`）。
  2. 与线上 `show tables` 做差集比对。
  3. 结果：**只缺 1 张 `kbit_key_alert_deliveries`**，其余 58 张全部存在。
  4. 新建 `database/key_alert_deliveries.sql`（`CREATE TABLE IF NOT EXISTS`，可重复执行）并在线上执行，表数 84 → **85**。
- 备注：
  1. 这张表只被 `services/keyAlertNotifier.js` 写入，且代码对 `ER_NO_SUCH_TABLE` 做了静默降级——所以缺表不会报错，只是密钥告警的投递记录不落库。属于"能跑但丢数据"，现在补上了。
  2. 比对踩了两个坑：① PowerShell `Set-Content` 写 UTF-8 BOM，首行被污染；② `WriteAllLines` 写 CRLF，与 `show tables` 的 LF 不一致，导致 `comm` 认为两边零交集、全量误报。正确做法是两边都 `tr -d '\r'` 后 `LC_ALL=C sort` 再 `comm`。
  3. 线上多出的 21 张表为经典版业务表（admins/plans/tiers/transactions 等）与 4 张 `_backup_` 历史备份表，均与 Studio 无关，保留未动。
