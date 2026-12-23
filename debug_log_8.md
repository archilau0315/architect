# 调试日志

## 2026-12-23｜E8 数字员工岗位化（纯后端）

- 模块：`backend/services/agentSeeds.js`（新建）、`backend/services/agentService.js`、`backend/services/promptCompiler.js`、`backend/services/jobRunner.js`、`backend/routes/jobs.js`、`database/p1_agents_arch.sql`（新建）、`backend/scripts/check-agents.js`（新建）
- 变更简述：
  1. **8 个建筑岗位种子**（`agentSeeds.js`）：项目协调员、资料研究员、场地分析员、案例研究员、概念设计员、视觉设计员、校核员、汇报编辑员。`agent_key` 统一 `arch_` 前缀，避免和原有 7 个通用角色（`visual`/`researcher`/`reviewer` 等）撞 key；`roleKey` 单独给技能过滤用。7 个老角色一行没改。
  2. **老用户自动补齐**：种子并入 `ensureDefaults`，下次打开员工列表时按 key 差集补插，已有员工（含用户改过的提示词、开关）一律不动。
  3. **岗位决定技能用途**：新增 `resolveAgent(userId, agentId)`，只认本人 + 启用；返回 `roleKey`。链路里 `skillRole` 为空时用岗位角色去筛技能，用户显式传了就以用户为准。
  4. **system 基底**：对话任务把岗位提示词作为 `system` 消息插在最前（已有 system 则不重复插）；出图/出片没有独立 system 通道，岗位提示词并进编译器 `system` 基底（`promptCompiler` 新增可选 `systemBase`，不传时输出与原来逐字一致），画面描述主体不受污染。
  5. **默认模型**：`POST /api/jobs` 带 `agentId` 且没传厂商/模型时，用员工的默认厂商与模型；员工不存在、停用或不属于自己返回 404 `AGENT_NOT_FOUND`，不静默降级。
  6. **自定义上限 12**：只数 `custom%` 的自定义员工，默认岗位（含 8 个建筑岗）不占额度；超限报 `AGENT_LIMIT_REACHED`。
  7. **岗位字段迁移**：`database/p1_agents_arch.sql` 给 `kbit_agents` 加 `role_key`（可重复执行），并把已有 `arch_*` 员工回填角色。**不执行也能跑**：代码按 `agent_key` 推导角色，列只作显式存储。
  8. **自检**：`node backend/scripts/check-agents.js`，23 条断言覆盖种子数量与唯一性、角色推导、system 基底合并且不覆盖原规则、链路顺序（先定员工再注入技能）、上限、接口契约、迁移脚本。
- 备注：
  1. **纯后端 + 一个 SQL 脚本**，界面未动；员工选择器 UI 属于前端，按你的要求不碰。
  2. 原有 5 个自检全部回归通过：prompt-compiler 26、deck 22、variants 18、capability 19、mask 14，加本次 23 条，共 122 条断言。
  3. `npx tsc --noEmit` 仍是既有 11 条（旧副本 `architect/backend/*.js`），`npm run build` 成功；本轮无前端代码改动。
  4. 上云时与 E4/E5 合并执行：先跑 `database/variants.sql`、`database/p1_agents_arch.sql`，再上传后端文件（含新增 `agentSeeds.js`、`studioExport/` 目录，删除服务器旧 `studioExport.js`），最后 `pm2 restart kbitai-api`。
