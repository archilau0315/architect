# 调试日志

## 2026-12-24｜数据库连接日志加开关，止住 out.log 膨胀

- 模块：`backend/db.js`

### 一、背景

排查 pm2 重启 326 次时发现：不是崩溃（全部 `exited with code [0] via signal [SIGINT]`，`unstable restarts = 0`），但 `kbitai-api-out.log` 已达 **10.8 MB**，内容几乎全是数据库连接的成对刷屏：

```
[DB] Connection 4405 acquired. Active: 1
[DB] Connection 4405 released. Active: 0
```

`db.js` 里每获取/释放一条连接都 `console.log` 一次，真正的报错会被埋进几十万行同样的内容里。

### 二、改动

只改 `db.js` 一处，5 行级别：

| 位置 | 改动 |
|---|---|
| 连接池监听区 | 新增 `debugLog`：`process.env.DB_DEBUG === 'true' ? console.log : () => {}` |
| `acquire` / `release` / `enqueue` / `connection` 四个监听 | 内部 `console.log` 全部换成 `debugLog`，统计逻辑（`poolStats`）一行未动 |

保留未动的两处日志：连接池状态报告（`Pool Status Report`）、启动时的数据库配置校验通过信息——都是低频、有诊断价值的。

需要排查连接池时，在 `.env` 里加 `DB_DEBUG=true` 即可恢复原来的详细日志。

### 三、验证

- `node --check backend/db.js`：语法通过
- 部署后连续请求 6 组 API（`/api/providers`、`/api/jobs` 各 3 次）：
  - `before=10863021 after=10863021` → **delta = 0**，一个字节都没涨
  - `tail` 只剩启动期一次性输出（ALIPAY 未配置、定时任务下次执行时间、Monitoring tasks initialized），不再有 `[DB] Connection`
- 后端 `pm2 restart kbitai-api` 后 online（pid 394602），内存 149 MB

### 四、备注

- 历史 10.8 MB 旧日志未清理（全为 DB 噪音，需要时可 truncate）
- pm2 重启计数 326 → 327 属于本次部署的 +1，非崩溃
- `pm2 reset` 清零未执行，等确认后再说
