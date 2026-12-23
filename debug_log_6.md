# 调试日志

## 2026-12-23｜E4 方案分支与对比（纯后端 + 数据库，不动界面）

- 模块：`database/variants.sql`（新建）、`backend/services/variantService.js`（新建）、`backend/services/jobRunner.js`、`backend/routes/jobs.js`、`backend/scripts/check-variants.js`（新建）
- 变更简述：
  1. **变体树字段**：`kbit_jobs` 增加 `variant_group_id`（同组可互比）与 `parent_job_id`（从第几版分叉），加索引 `idx_job_variant (variant_group_id, created_at)`。脚本先查 `information_schema` 再改表，**可重复执行**，MySQL 5.7 也能跑。
  2. **命名对齐说明**：方案文档写的是 `parent_asset_id`；本项目的「资产」就是任务产物，所以列名取 `parent_job_id`，存的是父任务的 `job_id`，含义一致、查询更直接（SQL 文件头部已注明）。
  3. **落库策略**：`createJob` 创建任务后单独 `UPDATE` 写两列。只传父任务不给组时，自动继承父任务所在的组；父任务本来没组就用它自己当组基准，对应「从第 2 版再分叉」。**没执行迁移脚本时只打警告，任务照常创建**，不阻塞老调用方。
  4. **父任务权限**：`POST /api/jobs` 若带 `parentJobId`，先按任务读权限校验，看不到的父方案返回 404，防止把别人的方案挂到自己树下。
  5. **视觉差异度**：`variantService.compareVisual()` 用 Jimp 把两张图统一缩到 64×64，输出两项指标——`pixelDiff`（0-100，越大差异越大）与 `structureScore`（梯度余弦相似度 0-100，越大结构越接近；纯色图无轮廓时为 `null`）。结果固定带一句声明：「视觉差异度（仅用于方案方向比较；非几何精度，不可用于工程校核）」。图片读不到返回 `ok:false`，**不抛错**。
  6. **对比接口**：新增 `GET /api/jobs/variants/:groupId`，返回组内任务按时间排序、基准版本（无父任务那版）、每张图相对基准的差异度，单次最多比对 8 张。沿用 `canReadJob` 权限；数据库没升级时明确返回 501「请先执行 database/variants.sql」。
  7. **客户端字段**：`toClientJob` 增加 `variantGroupId` / `parentJobId`，任务详情、列表、SSE 都能拿到。
  8. **自检**：`node backend/scripts/check-variants.js`，15 条断言覆盖同色=0、异色>0、纯色无结构、横竖条纹结构分明显下降、尺寸不一致不崩、缺图返回原因、以及字段/接口/迁移脚本的静态契约。
- 备注：
  1. **前端一行未改**，对比卡（`kind: compare`）属于画布组件改造，按你的要求不动。
  2. 差异度是「给人看方向」的参考值，不是几何精度；88% 之类的数字不能当尺寸误差用，文案里已写明「不可用于工程校核」。
  3. 比对只读本地 `uploads/studio` 里的产物；外部 URL（非本站产物）直接返回「无法比对」，不发网络请求，避免拖慢接口。
  4. 验证：4 个 JS 全部 `node --check` 通过；`check-variants.js` 15 项全 PASS；`npx tsc --noEmit` 仍为既有 11 条（全部来自 `architect/backend/*.js` 旧副本），新增代码零报错；`npm run build` 成功 18.39s。
  5. 上线顺序：先在宝塔数据库执行 `database/variants.sql`，再上传 `backend/services/{variantService,jobRunner}.js`、`backend/routes/jobs.js`，`pm2 restart kbitai-api`。未执行 SQL 时后端不会崩，只是变体接口返回 501。

### 追加｜E4 后端补齐「任意两张对比」

- 模块：`backend/routes/jobs.js`、`backend/scripts/check-variants.js`
- 变更简述：
  1. `GET /api/jobs/variants/:groupId` 新增两个查询参数：`baseline=<jobId>` 指定组内任意一版当基准；`ids=a,b,c,d` 只取 2-4 张参与对比（对比卡一次最多 4 格），不传则返回整组。
  2. 响应新增 `caption`（图注：用户标签 → 提示词首句 → 「方案 N」）与 `baselineInScope`（基准是否在本次返回的版本里），前端画对比卡不用再猜。
  3. 基准优先取 `baseline` 参数，其次组内第一版（无父任务），最后取第一张；跨组传 id 会返回 404「所选版本不在该变体组内」。
  4. 自检新增 3 条断言（基准可指定、2-4 张可选、图注存在），共 18 条全 PASS。
- 备注：仍是纯后端，画布未动；`node --check` 通过，`npx tsc --noEmit` 与 `npm run build` 结果与上一轮一致（11 条既有旧副本报错、构建成功）。
