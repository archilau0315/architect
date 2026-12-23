# 调试日志

## 2026-12-24｜server.js 收敛：以线上为准（方案 A）

- 模块：`backend/server.js`
- 变更简述：
  1. 用户拍板采用「以线上为准」，本地 `backend/server.js` 与生产 `/www/wwwroot/api.kbitai.com.cn/server.js` 现已**逐行一致**。
  2. 移除本地独有的 `legacyEgressGuard`：删除 `require('./middleware/legacyEgressGuard')`，以及 `/api/ph8`、`/api/ph8-openai`、`/api/ph8/openai/v1`、`/api/gateway`、`/api/search`、`/api/analyze`、`/api/agnes` 共 11 处中间件包裹。
  3. 移除本地独有的 `POST /api/auth/register` 挂载（线上一直未开放注册，维持原状）。
  4. `videoPaidOnly`、Studio 全部挂载、`/api/upload/studio` 静态、`recoverInterruptedJobs()`、视频路由 410 拦截均与线上保持一致。
- 备注：
  1. 本次只改本地文件，**线上未做任何变更、无需重启**。以后本地 `backend/server.js` 可直接上传覆盖，不再需要"以线上为基底打补丁"。
  2. `middleware/legacyEgressGuard.js` 源文件保留未删，只是不再被 `server.js` 引用；`authController.register` 方法同样保留。若后续确认彻底不用，再单独清理。
  3. 校验：`node --check backend/server.js` 通过；与线上版 `Compare-Object` 逐行比对无差异。
