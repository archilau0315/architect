# 调试日志

## 2026-12-24｜E4 前端变体对比卡（对比浮层 + 新版入口）

- 模块：`src/studio/cards/CompareOverlay.tsx`（新增）、`src/studio/cards/CardBody.tsx`、`src/studio/canvas/StudioCanvas.tsx`、`src/studio/canvas/cardJobs.ts`、`src/studio/api/studioClient.ts`

### 一、做了什么

图片卡右上角悬浮区从 1 个按钮变成 3 个（都只在鼠标移到图上时出现）：

| 按钮 | 作用 |
|---|---|
| 放大 | 原有灯箱，未改动 |
| 对比 | 拉同一变体组的 2-4 个版本，并排看差异 |
| 新版 | 用同一要求再生成一张，自动归到同一变体组（没有它，对比永远是「只有 1 个版本」） |

对比浮层内容：

- 每个版本一格：图注 + 图 + 两条指标
  - **像素差异度**：色彩/材质变化，0-100，越大差得越多（橙色条）
  - **结构相似度**：轮廓、开洞能否对上，0-100，越大越接近（蓝色条）；画面太均匀时后端给 `null`，显示「无法比较」
- 任意一格点「设为基准」→ 后端按新基准重算，数字即时刷新
- 最多并排 4 格；若指定的基准不在前 4 个里，用基准替换最后一格，保证对比对象始终可见
- 底部常驻口径声明：**视觉差异度（仅用于方案方向比较；非几何精度，不可用于工程校核）**——后端 `variantService.NOTE` 原样透出，切英文界面用等价英文
- 三种空态：加载中、数据库未升级（501 `VARIANT_SCHEMA_MISSING` → 提示执行 `database/variants.sql`，带「重新计算」）、组内只有 1 个版本

### 二、接线方式（沿用灯箱那套，不碰 tldraw 内部）

卡片只发 window 事件，渲染和数据都在 `StudioCanvas`：

```
CardBody  --COMPARE_EVENT { jobId}-->  StudioCanvas.getJob → variantGroupId → fetchVariants(groupId, {baseline})
CardBody  --VARIANT_EVENT { jobId, prompt, title}-->  StudioCanvas 新建卡片 → runCardJob({ parentJobId })
```

- 卡片 props 没加字段，旧画布快照不受影响（对比/新版按钮靠已有的 `jobId` 判断是否显示）
- 事件回调走 `useRef` 取最新实现，监听只挂一次

### 三、后端

未改一行。用到的是已有接口：

- `GET /api/jobs/:jobId` → `variantGroupId`
- `GET /api/jobs/variants/:groupId?baseline=&ids=` → `{ variants: [{ jobId, caption, imageUrl, diff }], note }`
- `POST /api/jobs`（type=image，input.parentJobId）→ 后端自动归组

### 四、验证

- `npx tsc --noEmit`：0 条错误
- `npm run build`：通过（15.67s）
- 功能路径：图片卡「新版」→ 生成第二张 → 任一卡「对比」→ 两格并排，切换基准数字重算

- 备注：
  1. 「新版」按钮属于让对比可用的必要入口，若不需要可单独摘掉（只删 `CardBody` 里那一个按钮与 `VARIANT_EVENT` 监听）
  2. 变体组依赖数据库列 `variant_group_id`/`parent_job_id`；未升级时后端建任务会降级（不报错），对比浮层会提示执行 `database/variants.sql`
  3. 差异度是 64×64 采样后的近似值，受上游出图尺寸/压缩影响，只用于方向判断
