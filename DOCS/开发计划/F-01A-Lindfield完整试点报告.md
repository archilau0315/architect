# F-01A Lindfield 完整试点报告

- 日期：2026-12-18
- 项目：Lindfield 独立住宅 · 方案提案（projectId=18）
- 任务单：brief id=47（模板 17 项 + custom 1 项）
- 助手：小M
- 状态：**完整任务链、重建交付、G3、图文汇报 v11 完成（含指标校核发现）**

## 1. 试点执行结果

### 任务链（批量执行器）

| 批次 | 范围 | 结果 |
|---|---|---|
| batch 1 | 13 个 todo | done 11 / failed 2（materials、site） |
| batch 2 | 重试 2 个失败 | done 1（site）/ failed 1（materials） |
| batch 3 | 重试 materials | failed（provider terminated） |
| batch 4 | materials 本地回退 | done 1 |

- 最终 brief 47 的 18 个任务：**done 5 + review 13 → 全部审核通过（done 18，review_status passed 18）**
- 说明：materials 任务因 openrouter/free 连续 `terminated`，最终用 `STUDIO_TEMPLATE_TASKS_LOCAL=true` 本地确定性回退完成；其余任务真实模型执行
- batch token 统计显示 0（task_run 的 cost/usage 未汇总到 batch）；后续改进

### 交付重建（F-01A-03）

- 调用 `POST /api/projects/18/deliverables/regenerate`，7 个交付全部重建，无错误：
  - 提案大纲 pptx（item 468）`deliverable-468-1797561429732.pptx`
  - 材料与构造 pptx（item 463）`deliverable-463-1797561438177.pptx`
  - 版式细化 pptx（item 469）`deliverable-469-1797561447183.pptx`
  - 面积分配与房间表 pptx（item 460）`deliverable-460-1797561448877.pptx`
  - 平面功能关系 pptx（item 465）`deliverable-465-1797561452982.pptx`
  - 总图落位 pptx（item 464）`deliverable-464-1797561464415.pptx`
  - 项目落地页 html（item 470）`deliverable-470-1797561464470.html`
- 旧版本 10 个 + 被替换当前版本 7 个 → superseded；当前 7 个 draft
- 重新 G3：approved=true（review id=12），final 7、superseded 17、pendingDraft 0

### 交付包与图文汇报

- 项目交付包（36 文件）：
  - http://localhost:3001/api/upload/studio/project-18-package-1797561471079.zip
- 最终图文汇报 v11（id=13）「F-01A Lindfield 完整方案图文汇报（最终版）」：
  - HTML：http://localhost:3001/api/upload/studio/report-18-v11-1797561484611.html
  - 离线包：http://localhost:3001/api/upload/studio/report-18-v11-offline-1797561484695.zip（24 个文件）
  - 图片 12 张、图纸 4 张（SVG 示意）、当前交付 7 个
  - 离线包含本地图片/图纸与 manifest（1 张 Agnes 外部 URL 图片未本地化）

## 2. 指标校核发现（重要）

- summary：pass 5 · warn 3 · missing 4 · fail 1（total 13）
- 具体：
  - `room_area_sum` fail：面积表合计 705㎡ ≠ 总面积 350㎡
  - `floor_area_split` warn：未分层=705㎡（模型输出未按「### 一层/### 二层」格式）
  - `count_bedrooms` / `count_bathrooms` / `count_cars` missing：面积表缺少核对段数量
  - `lot_dimensions` missing：模型 site 输出缺少可解析的「用地：xx m × xx m」
  - `setbacks` warn：退界未提供/建议值
  - `brief_missing` warn：车位数量待补
- 结论：默认模板任务走真实模型后，**LLM 输出格式不稳定**，导致面积表/总图结构化解析失败；指标校核已正确捕获并报出问题。下一步需要为结构化任务加输出格式约束/校验，或对 program/site/drawings/budget 保留本地确定性生成。

## 3. 后续改进项

1. 模板任务输出格式约束：program（分层面积表 + 核对段）、site（用地尺寸/基底/退界格式）；失败时回退本地生成或重试；
2. batch token/cost 统计修复（从 job usage 汇总到 task_run.cost / batch.total_tokens）；
3. 外部图片本地化；
4. 任务页批量执行 UI（F-01A-01 UI）；
5. 如指标校核 fail，G3 前应要求处理或明确忽略。

## 4. 结构化任务回退与最终结果（2026-12-18 继续）

- 修复：模板任务默认真实模型后，`program` / `site` / `drawings` / `budget` 改为本地确定性生成（其余叙事类模板任务仍走真实模型；仍支持 `STUDIO_TEMPLATE_TASKS_LOCAL=true` 全局本地）
- 回归：`f01-startitem-input-tests` 扩到 **7/7**（新增结构化 program 保留本地的断言）
- Lindfield 重跑 4 个结构化任务（本地回退成功），审核通过；重建全部 7 个交付，0 错误；重新 G3（review id=13）
- 最终状态：
  - brief 47 全部任务 done / review passed
  - 交付：7 final，24 superseded（历史版本保留）
  - 项目交付包（37 文件）：http://localhost:3001/api/upload/studio/project-18-package-1797561637248.zip
  - 最终图文汇报 v12（id=14）「F-01A Lindfield 完整方案图文汇报（终版）」：
    - HTML：http://localhost:3001/api/upload/studio/report-18-v12-1797561637279.html
    - 离线包：http://localhost:3001/api/upload/studio/report-18-v12-offline-1797561637322.zip（24 文件）
    - 图片 12、图纸 4、交付 7
  - 指标校核：**pass 11 · warn 2 · missing 1 · fail 0**（total 14）
    - 仅剩：车位数量待补（Brief/核对段缺失）、退界为建议值
- 结论：Lindfield 完整概念方案图文产出与 7 个重建交付可用；剩余为数据补全（车位数量/规范退界）与历史数据保留
