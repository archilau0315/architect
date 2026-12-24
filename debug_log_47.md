# 调试日志

## 2026-12-24｜数字员工 15 → 6，重复岗位停用不删除

- 模块：`backend/services/agentSeeds.js`、`backend/services/agentService.js`、`src/studio/screens/AgentsScreen.tsx`、`backend/scripts/check-agents.js`

### 一、背景

原设计是 7 个通用角色 + 8 个建筑岗位，共 15 个。实际存在 6 组重复：

| 重复组 | 说明 |
|---|---|
| 研究员 / 资料研究员 / 案例研究员 | 三个都在查资料 |
| 视觉总监 / 视觉设计员 | 通用与建筑各一份，职责相同 |
| 校核员 ×2 | 通用与建筑各一个，还完全重名 |
| 版式设计师 / 汇报编辑员 | 都是排版出页 |
| 策略顾问 / 概念设计员 | 都是给方向、给取舍 |
| 项目协调员 / 场地分析员 | 单人项目里用户自己顺手做完 |

### 二、改动

| 文件 | 改动 |
|---|---|
| `agentSeeds.js` | ARCH_ROLES 由 8 个减到 5 个：资料研究员、概念设计员、视觉设计员、校核员、汇报编辑员；删掉项目协调员、场地分析员、案例研究员 |
| `agentService.js` | BASE_DEFAULTS 由 7 个减到 1 个（只留分镜师）；新增 `RETIRED_KEYS` 共 9 个旧 key，`ensureDefaults` 里先执行一次停用更新，再补缺失的种子 |
| `AgentsScreen.tsx` | 列表默认只显示启用的员工；有停用项时右上角出现「显示已停用（9）」切换，点开才是全部；说明文案改为「默认 6 个角色」 |
| `check-agents.js` | 自检断言从 8 类岗位改为 5 类 |

保留的 6 个：分镜师、资料研究员、概念设计员、视觉设计员、校核员、汇报编辑员。

**为什么停用而不是删除**：`kbit_brief_items.agent_id` 引用过这些员工，硬删会让历史任务单显示空白。停用后列表不出现，历史引用照常显示名字，需要时可一条 SQL 恢复。

### 三、验证

- `node backend/scripts/check-agents.js`：23 项全 PASS
- `npx tsc --noEmit`：0 条错误
- `npm run build`：通过
- 生产库执行停用：`停用行数 = 9`，`enabled=1 → 6 条`，`enabled=0 → 9 条`，与设计一致
- 部署：后端 `pm2 restart` 后正常；前端 `index.html`、`assets/index-Cdf6nlRY.js`、`assets/index-DYxFcZsA.css` 均返回 200

### 四、备注

- 员工在「任务单执行」链路中完整生效（选模型 + system 人设 + 技能过滤），在画布出图中不传 agentId，属于预期现状
- 老用户若之前手动启用了被停用的岗位，会在下次打开员工页时被 `ensureDefaults` 再次停用；如需保留可自行在「显示已停用」里重新打开
