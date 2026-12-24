# AI 能力改造方案 v1.0 · Kbitai Architect
# AI Capability Upgrade Plan v1.0 · Kbitai Architect

> 文档性质：**方案评审稿**，不含代码改动。批准前不动业务代码。
> Document type: **review draft**, no code changes. Business code stays untouched until approved.
>
> 编制日期 / Date：2026-12-23　｜　版本 / Version：v1.1　｜　状态 / Status：已批准，按切片实施 / Approved, implementing by slices
> 依据 / Basis：13 家同类产品公开资料调研 + 本项目源码盘点（只读）
> 参照对象 / Reference：`Kbitai-arch-studio`（作为反面参照，不照抄）

### 修订记录 / Revision History

| 版本 | 日期 | 改了什么 | What changed |
|---|---|---|---|
| v1.0 | 2026-12-23 | 首版，E1–E8 八工程 | First draft, E1–E8 |
| v1.1 | 2026-12-23 | ①修正「3 个无引用文件」为 2 个（`ApiTokenPanel.tsx` 被 `ModelMarketPanel.tsx` 引用，不能删）；②E7 闸门改为按**用途**判定，新增 `knowledgeProfile` 字段；③明确 `ppt`/`html` 两个 job 类型不调用模型、注入无意义 | ①"3 unreferenced files" corrected to 2 (`ApiTokenPanel.tsx` is used by `ModelMarketPanel.tsx`); ②E7 gate now keyed on **purpose** via a new `knowledgeProfile` field; ③clarified `ppt`/`html` job types make no model call, so injection is a no-op |

> 本版本只改文档，不改业务代码。以下正文已按 v1.1 修订，Part B 同步。
> This revision changes the document only, no business code. Part B is kept in sync.

> **实施发现 / Implementation finding（2026-12-23）**：把 `architect/` 移出 `tsconfig` 的 `include` 后，`tsc --noEmit` 的报错从 **11 条涨到 118 条**（其中 16 条是 `studio-card` 的 tldraw 全局类型增补失效）。也就是说，旧副本一直在**掩盖**真实代码里的既有类型错误，不是单纯重复劳动。结论：该项**暂缓**，先补 tldraw 类型增补并清掉既有报错再归档；`npm run build` 走的是 `vite build`，不跑 `tsc`，不阻塞主线。
> Removing `architect/` from `tsconfig` `include` raises `tsc --noEmit` errors from **11 to 118** (16 of them because the `studio-card` tldraw shape augmentation stops resolving). The stale copy has been **masking** pre-existing type errors. Deferred until the augmentation is fixed; `npm run build` uses `vite build` (no type-check), so this does not block the main line.

---

# 第一部分 · 中文

## 目录

- [0. 一页结论](#0-一页结论)
- [1. 调研口径](#1-调研口径)
- [2. 市场对标](#2-市场对标)
- [3. 行业基线与空白点](#3-行业基线与空白点)
- [4. arch-studio 的五个反面模式](#4-arch-studio-的五个反面模式)
- [5. 本项目现状盘点](#5-本项目现状盘点)
- [6. 差距矩阵](#6-差距矩阵)
- [7. 改造方案：六个工程](#7-改造方案六个工程)
- [8. 分期路线与验收](#8-分期路线与验收)
- [9. 明确不做什么](#9-明确不做什么)
- [10. 风险与对策](#10-风险与对策)
- [11. 待你决策的 5 个问题](#11-待你决策的-5-个问题)
- [Part B · English Version](#part-b--english-version)

---

## 0. 一页结论

一句话：**本项目的后端基建已经比 arch-studio 强一个量级，短板不在"能不能生成"，而在"生成得不够可控、不够可复用、不够可交付"。**

三个判断：

1. **不要重做架构。** 已有 7 类任务、多 provider 适配、知识库/技能/项目上下文、PPTX/HTML/ZIP/视频四路导出。这些竞品要花一年搭的东西，本项目已经有了。
2. **要补的是"控制层"。** 现在的图像任务入参只有 `prompt / size / n / aspectRatio / imageUrl`——一张参考图、没有蒙版、没有结构控制。而行业已经把「参考图可复用 + 结构↔自由控制轴 + 局部重绘」当成入场券。这是本项目当前最贵的一个缺口。
3. **差异化押在两个没人做好的点上。** ①项目级「设计语言库」（材质+构造+色彩+规范打包成可继承资产，而不是"图片长得像"）；②每张成果图自带溯源（模型/参数/参考资产/技能版本），并直接编排成方案册。竞品普遍只有"历史列表"，没有"可审计的交付"。

预期结果：同类任务从"抽卡"变成"调参"，同一项目内风格可复用，成果可一键成套交付并追溯来源。

---

## 1. 调研口径

- **市场侧**：13 家产品的官网、官方文档、定价页与第三方评测，截至 2026-12。事实与推断分开标注，推断处标「（推断）」。
- **代码侧**：对 `Architect` 全仓只读盘点，未修改任何文件；路径均为项目根相对路径。
- **参照侧**：`Kbitai-arch-studio` 只作为"已知的坑"清单，不作为实现蓝本。
- **边界**：本方案只谈 AI 能力层（生成、控制、复用、交付），不改现有 UI 版式与组件功能（项目规则要求 UI 保护）。

---

## 2. 市场对标

### 2.1 输入与控制能力

| 产品 Product | 输入方式 Input | 控制轴 Control | 风格复用 Style reuse |
|---|---|---|---|
| Vizcom | 草图、图片、3D 卡、色板、≤4 参考图 | 无滑块，靠 prompt + Pro 模式 | Collection（≤9 图，Style/Object/Brand），`@` 引用 |
| PromeAI | 线稿、参考图、局部重绘、模型截图 | 视角/光线等高级设置 | 风格参考图 + 场景模板 + 可存节点 |
| LookX | 草图、参考图、文本、SU/Rhino 插件 | RealTime 实时出图 | **上传同风格图训练专属模型** |
| ArchiLabs | 文本、PDF 规格、Revit/AutoCAD 模型 | 约束校验替代滑块 | Recipe 工作流复用 |
| Veras | 3D 视口、平面、草图、参考图 | **几何覆盖滑块（守模型 ↔ 改形）** | 参考图 + 风格预设 |
| SketchUp AI | 视口快照 + 预设，三支笔刷 | 预设含正负提示 | 仅预设，无项目级库 |
| Midjourney | 文本、`--sref`、`--cref` | `--sref/--sw/--iw` 权重 | **sref 码可复制传播** |
| Krea | 文本、画布涂画、摄像头、参考图 | Realtime 边画边出 | LoRA 训练（≥3 图） |
| Recraft | 文本、1–10 张参考图定义风格 | 未见 | **style_id 免训练复用** |
| Leonardo | 文本、Img2Img、Sketch、ControlNet、遮罩 | ControlNet 类型即结构锁 | Elements(LoRA) + 微调 |
| Visual Electric | 文本、色板、排除色、无限画布 | 未见 | 未见（2026 初停服） |
| Firefly | 文本、Structure / Style / Composition 三路参考、生成式填充 | **三路参考各自独立开关** | 可存 elements/brands 复用 |
| Modelo | CAD/3D 上传、PDF 标注 | 无 AI 生成控制 | 未见 |

### 2.2 工作流与交付

| 产品 | 工作流形态 | 版本管理 | 交付物 |
|---|---|---|---|
| Vizcom | **无限画布**，图片连线到 Modify 块 | 文件内多画布，无分支树 | 1K/2K/4K、zip 批量、Pro 导 3D |
| PromeAI | 工具集 + Canvas + 节点工作流 | 未见 | 图/视频，无方案册 |
| ArchiLabs | Agent → Recipe → 落回 Revit | **版本受控、决策可追溯** | 原生模型/图纸/明细表 |
| Krea | Realtime 画布 + Nodes 节点编辑器 + Agent | 未见 | 最高 22K 超分 |
| Leonardo | Canvas + Realtime + 批量队列 + API | 生成历史流 | 扩图、超分 |
| 其余 | 单次生成 / 插件内批量 | 历史列表 | 图片为主 |

### 2.3 值得抄的六个具体交互

1. **跨图取样**（Vizcom Smart Dropper）：按 Y 取"风格/颜色/环境"，点源图再点目标图，**保留目标形状**、禁止对自己取样。
2. **参考图当任务参数**（Vizcom）：`@1/@2` 指派角色——"把 @2 的材质应用到 @1，保持 @1 形状不变"，最后一张决定画幅。
3. **一根滑块**（Veras Geometry Override）：低=严守模型，高=鼓励改形。行业里最直白的结构保真度表达。
4. **三支笔刷**（SketchUp）：补线 / 只在选区追加提示 / 抹瑕疵，把修图降级成画布动作。
5. **风格即变量**（MJ sref、Recraft style_id）：一串码或一个 ID 就能复现风格，不必传图。
6. **先出 Recipe 再执行**（ArchiLabs）：设计动作可审计、可重放。

> （推断）六条里有四条指向同一个收敛点：**参考图正在从"一次性上传"变成"可命名、可复用、可指派任务的资产对象"。**

---

## 3. 行业基线与空白点

### 3.1 共识基线（不具备即被视为落后）

| # | 基线 | 覆盖证据 |
|---|---|---|
| 1 | 参考图 / 风格可复用 | 13 家中 10 家有（sref、style_id、Collection、LoRA） |
| 2 | 存在一根"结构 ↔ 自由"控制轴 | Veras 滑块、ArkoAI 档位、Leonardo ControlNet、SketchUp 预设 |
| 3 | 遮罩局部重绘 | Vizcom / PromeAI / SketchUp / Leonardo / Firefly 全覆盖 |
| 4 | 画布化非线性排布 + 多方案并排 | Vizcom / Krea / Leonardo / PromeAI 均以画布为主界面 |
| 5 | 点数制 + 分级商用授权 + 水印策略 | 8 家以上用"免费不可商用"做付费杠杆 |
| 6 | 分辨率阶梯 + 批量打包导出 | 1K 草稿 → 4K 定稿 → zip |

### 3.2 三个没人做好的空白点（机会）

| # | 空白 | 现状 | 本方案对应 |
|---|---|---|---|
| 1 | **项目级「设计语言」库** | 复用停在"图片相似"，无人把材质+构造+色彩+规范打包成可继承资产 | 工程 E6 |
| 2 | **版本树 / 分支对比** | 普遍只有历史列表，无可 diff 的方案分支；ArchiLabs 仅模型侧版本受控 | 工程 E4 |
| 3 | **交付物闭环** | 出图到"方案册/对比图/汇报 PPT"仍靠手工 | 工程 E5 |
| 附 | 几何偏差可量化 | 所有"保真度"都是主观滑块，无偏差度量 | 工程 E4（降级为视觉差异度） |

---

## 4. arch-studio 的五个反面模式

`Kbitai-arch-studio` 的实际做法（逆向结论），本项目必须**明确避免**：

| # | 反面模式 | 后果 | 本方案对策 |
|---|---|---|---|
| 1 | 生图 payload 只有 `model/prompt/n/size`；「补充说明」只存库、**不进 prompt** | 用户填的补充要求等于没填 | E2 Prompt Compiler：一切输入强制编译进 prompt，可回放 |
| 2 | **无参考图通道** | 无法做风格延续、无法做方案延续 | E1 参考资产 + E2 多参考能力矩阵 |
| 3 | 局部重绘是"生成整图再 resize 贴回"——**假重绘** | 蒙版外像素被污染，专业用户一眼看穿 | E3 真蒙版链路；不支持就明确拒绝或降级并提示 |
| 4 | **无模型能力矩阵**，尺寸与最大张数写死 | 换模型就报错，或静默产生废图 | E2 Capability Matrix 驱动 UI |
| 5 | 生图不进画布、项目上下文/技能/知识不注入、历史裁剪留孤儿文件 | 成果散落、无法复用、磁盘泄漏 | E1/E4 进画布；注入走已有 knowledgeService；清理走已有资产服务 |

> **结论**：arch-studio 是"能出图"，本项目要的是"能干活"。差距不在模型，在**输入契约**和**产物契约**。

---

## 5. 本项目现状盘点

⚠️ 先纠一个结构事实：`architect/` 目录是**未被 git 跟踪的旧副本**（`git ls-files architect` 返回 0 条），真实前端在项目根：`index.tsx` / `App.tsx` / `components/` / `services/` / `i18n/` / `config/` / `src/`。

### 5.1 已经有的基建（不必重造）

| 层 | 落点 | 说明 |
|---|---|---|
| 多 provider 适配 | `backend/providers/`（openaiCompatible 203 行、google 170、catalog 134、anthropic 72、agnes 67）+ `providerRegistry` | 已支持多厂商，新增 provider 成本低 |
| 密钥与出网 | `keyVault`、`egressGateway`、`keyUsageService` | 已有加密与出网管控 |
| 任务系统 | `backend/services/jobRunner.js`（680 行）：7 类任务、并发 2、重试 3、SSE 推送、watchdog 超时、优先级队列 | 成熟度高于竞品同阶段 |
| 知识与技能 | `knowledgeService`（导入 pdf/docx/txt/md/html/json/csv → 切块 → 检索 → `buildContext` ≤4000 字）、`skillService`、`skillExtractionService`、`skillGovernanceService` | 已具备"注入"基础 |
| 项目上下文 | `briefService`（甲方原文/设计条件/地形/任务拼 system）、`projectParamsService` | 已具备 |
| 交付导出 | `studioExport.js`（pptxgenjs + 单文件 HTML）、`projectExportService`（ZIP 含 manifest/images/drawings/deliverables/budget）、`reportService`（离线汇报包）、`videoExportJobService`（FFmpeg） | 四路导出齐全 |
| 画布 | `src/studio/canvas/StudioCanvas.tsx`（506 行）+ 单一 shape `studio-card`（kind: chat/image/video/ppt/html/audio）+ `cardJobs.ts`（建任务→SSE→回填）+ `collectLinkedInput`（选中/箭头相连作为输入）+ 斜杠指令 | 画布与 AI 已双向打通 |
| 模型注册表 | `config/models.registry.ts`（80 行）：别名映射、能力、尺寸、视频关键帧规则 | 有雏形 |

### 5.2 关键缺口（本方案要补的）

| # | 缺口 | 证据 |
|---|---|---|
| G1 | 图像任务入参仅 `{model, prompt, size, n, aspectRatio, imageUrl}`——**单张参考图、无蒙版、无控制轴** | `backend/services/jobRunner.js:120-128` |
| G2 | 画布图片只是卡片内容，不是**可命名、可复用的参考资产**，不能被指派"结构/风格/材质"角色 | `src/studio/cards/types.ts`、`StudioCanvas.tsx` |
| G3 | 无方案分支/版本树，只有任务历史 | `cardJobs.ts`、任务表 |
| G4 | **两套模型真值源**：`config/models.registry.ts`（付费/魔法学校）与 `backend/providerRegistry`（Studio）并存，UI 展示与后端可调可能不一致 | 两处独立维护 |
| G5 | Prompt 编译不成体系：经典版有 `services/geminiImagePrompt.ts`（456 行）做拼装，Studio 侧 `cardJobs.ts` 的 SYSTEM_PROMPT 只有一句 | 两侧不一致 |
| G6 | 交付有导出能力，但**没有"方案对比页/方案册编排"**，也没有成果溯源 | `studioExport.js`（150 行，模板固定） |
| G7 | 双轨：经典版出图不回写画布；Studio 的画布能力经典版用不上 | `components/ConversationView.tsx` vs `StudioCanvas.tsx` |

### 5.3 结构债（顺带清理，不占主线）

| 项 | 现状 | 建议 |
|---|---|---|
| `architect/` 旧副本 | 未被 git 跟踪，却落在 `tsconfig.json` 的 `include` 内 → 类型检查扫两遍，极易误改 | **暂缓移除**，见下方实测结论 |
| `i18n/locales.ts` | 1858 行，8 语言 × 206 行 | 超 800 行必须拆：按域拆为 `i18n/locales/{common,studio,settings}.ts` |
| Studio 独立 i18n | `src/studio/ui/i18n.ts` 只有 zh/en，与主 i18n 双轨 | 统一到主 i18n，Studio 只保留 key 映射 |
| 硬编码中文 | 130 个 `.tsx` 中 3896 行含中文 | 不搞一次性大扫除，按改动文件逐步替换 |
| Redux | `src/store` 5 个 slice，全仓无一处 `useSelector/useDispatch` | 保留不动，不新增依赖，避免无意义重构 |
| 无主用文件 | 全仓 `import` 检索确认**只有 2 个真无引用**：`components/ImageGenerator.tsx`（1204 行）、`components/BetaApplicationBanner.tsx`（240 行）。`src/studio/panels/ApiTokenPanel.tsx` **不能删**——被 `ModelMarketPanel.tsx:17` 引入并渲染 | 删前 2 个；`ApiTokenPanel` 保留 |
| CI | 无 `.github/workflows` | P2 再加，本阶段不阻塞 |

---

## 6. 差距矩阵

图例：✅ 已有　🟡 有雏形但不可用　❌ 缺失　— 不适用

| 能力 | 行业基线 | 本项目现状 | 目标 |
|---|---|---|---|
| 多参考图 | 基线 | 🟡 仅 1 张，无角色 | E1/E2 → 4 张 + 角色 |
| 参考图资产化（可命名/复用） | 基线 | ❌ | E1 → 项目级参考集 |
| 结构↔自由控制轴 | 基线 | ❌ | E2 → 0-100 统一轴 |
| 真蒙版局部重绘 | 基线 | 🟡 经典版有 `InpaintEditor.tsx`（755 行），Studio 未接 | E3 → 双端共用 |
| 多方案并排对比 | 基线 | 🟡 画布可摆图，无对比语义 | E4 → 对比卡 |
| 风格复用 | 基线 | 🟡 经典版有 `MASTER_STYLES`（59 位大师）；Studio 无 | E6 → 设计语言库 |
| 任务化队列 | 基线 | ✅ 已有 | 保持 |
| 分辨率阶梯 + 批量导出 | 基线 | ✅ 已有 | 保持 |
| 方案册 / 对比页自动排版 | 空白点 | ❌ | E5 |
| 成果溯源（模型/参数/参考/技能版本） | 空白点 | ❌ | E5 |
| 可量化偏差度量 | 空白点 | ❌ | E4（视觉差异度，非几何精度） |
| 项目级设计语言 | 空白点 | ❌ | E6 |

**结论：基线 8 项里 3 项达标、3 项半成品、2 项缺失；空白点 4 项全空。** 这不是"从 0 到 1"，是"从 0.4 到 0.9"，工作量可控。

---

## 7. 改造方案：八个工程

### E1 · 参考资产层（Reference Asset）

**目标**：把"上传一张图"变成"定义一个可复用的参考"。

- **数据**：新增 `reference_assets` 表（`id, project_id, url, role, label, source, style_id, created_by`）。`role ∈ {structure 结构, style 风格, material 材质, environment 环境, composition 构图, subject 主体}`。
- **交互**（不动版式，只加语义）：画布图片卡右上角显示角色徽标；拖箭头到图片卡 = 声明"它是参考"；提示栏 `@1 @2` 指派角色（对齐 Vizcom）。
- **复用**：项目级「参考集」（≤9 图，对齐 Vizcom Collection），一键套用到新任务。
- **注入**：编译 prompt 时按 `role` 分派到不同参考通道，而不是全部塞进去。
- **验收**：同一张参考图在两个不同任务被复用，任务记录里能看到 `asset_id` 与 `role`。

**影响文件**：`src/studio/cards/types.ts`（加 kind/字段）、`src/studio/canvas/cardJobs.ts`（收集参考）、新增 `backend/routes/referenceAssets.js`、`backend/services/referenceAssetService.js`。

**行数预算**：后端服务 ≤300 行，路由 ≤120 行，前端改动 ≤200 行。

---

### E2 · 生成控制层（Capability Matrix + Prompt Compiler）

**目标**：换模型不再报错，用户输入不再丢失。

**E2.1 能力矩阵**（解决 G4、对应反面模式 4）

新建 `config/capability.matrix.ts`，单一真值源声明每个 provider/model 支持什么：

```ts
// 示意结构，非最终实现
export interface ModelCapability {
  provider: string;
  model: string;
  tasks: Array<'chat' | 'image' | 'video'>;
  image?: {
    multiRef: number;        // 可接受参考图张数，0 = 不支持
    mask: boolean;           // 是否支持真蒙版
    controlAxis: boolean;    // 是否支持结构强度
    aspectRatios: string[];
    maxN: number;
    maxResolution: '1K' | '2K' | '4K';
  };
  notes?: string;            // 已知上游限制
}
```

- UI 由矩阵**驱动显隐**（只启用/禁用已有控件，不新增控件版式 → 满足 UI 保护）。
- `config/models.registry.ts` 与 `backend/providerRegistry` 收敛到这一个来源，避免"UI 能选、后端调不通"。

**E2.2 统一控制轴**（解决 G1）

单一 `controlStrength: 0-100`，后端翻译为各 provider 的差异化实现：

| 强度 | 含义 | 翻译策略 |
|---|---|---|
| 0-30 | 保结构，只改表现 | 强 reference 权重 + prompt 明确"保持几何/构图不变" |
| 31-70 | 平衡 | 默认 |
| 71-100 | 鼓励改形 | 降低参考权重 + 放开形态描述 |

**E2.3 Prompt 编译器**（解决反面模式 1、G5）

新建 `backend/services/promptCompiler.js`（≤300 行）：

```
输入：{ 项目 brief, 技能规则(skillService), 参考资产[](role/label), controlStrength, 用户原文, 补充说明, 风格/设计语言 }
输出：{ system, prompt, negative, referencePlan[], 溯源信息 }
```

硬规则：
- **任何用户输入字段都必须出现在输出 prompt 里**，缺一即报错（用测试锁死）。
- 输出必须可序列化存库，供 E5 溯源。
- 经典版 `services/geminiImagePrompt.ts` 的拼装逻辑只保留"参考图通道"能力，其余交给编译器，两端统一。

**验收**：同一段用户输入 + 同一组参考资产，两次编译结果一致（可复现）；换 provider 后产物仍包含全部输入要素。

**行数预算**：能力矩阵 ≤250 行，编译器 ≤300 行，provider 适配改动每个 ≤40 行。

---

### E3 · 真蒙版局部重绘

**目标**：蒙版外像素**一个像素都不变**。

- **后端**：`adapters.image` 增加 `mask` 入参；`providers/google.js`、`providers/openaiCompatible.js` 各自走原生蒙版通道。
- **降级策略**：provider 不支持 mask 时，**不允许静默"整图重生成再贴回"**（反面模式 3）。二选一：
  - (a) 直接拒绝并提示"当前模型不支持局部重绘，建议切换 X"（推荐）
  - (b) 明确标注"整图重绘"，给出前后对比让用户确认
- **前端**：复用 `components/InpaintEditor.tsx`（755 行）的蒙版绘制能力，接入 Studio 任务链路（目前只服务经典版）。
- **验收**：程序化对比蒙版外区域像素差 = 0；任务记录保存蒙版截图与结果并排。

**影响文件**：`backend/services/jobRunner.js:120-128`、`backend/providers/{google,openaiCompatible}.js`、`components/InpaintEditor.tsx`。

**行数预算**：每个 provider ≤40 行，前端接入 ≤100 行。

---

### E4 · 方案分支与对比

**目标**：把"历史列表"升级成"可比较的方案树"。

- **变体树**：任务产出增加 `variant_group_id` + `parent_asset_id`，形成树；支持"这个方案的 3 个变体"、"从第 2 版再分叉"。
- **对比卡**：画布新增卡片 kind `compare`（2-4 张并排 + 图注），不改动现有卡片样式。
- **视觉差异度**：计算同组图之间的像素差与近似结构相似度，标注为**"视觉差异度"**，明确声明"非几何精度、不可用于工程校核"（对应空白点附项，避免过度承诺）。
- **验收**：任意两张同组图一键生成对比卡；对比卡可带入 E5 方案册。

**行数预算**：后端 ≤200 行，前端卡片 ≤250 行。

---

### E5 · 交付闭环（方案册 + 溯源）

**目标**：出图之后不用手工排版。

在现有 `backend/services/studioExport.js`（150 行）基础上扩展模板（不推翻）：

| 页 | 内容 | 差异化 |
|---|---|---|
| 封面 | 项目名/日期/公司 Logo | 复用已有 Logo 配置 |
| 设计条件 | briefService 抽取的条件与假设 | — |
| 方向对比页 | E4 对比卡自动排版（2-4 格） | 行业普遍手工 |
| 单方向深化 | 效果图 + 图注 + 材料说明 | — |
| 技术指标 | projectParamsService 的硬指标 | — |
| 附录 · 溯源 | 每张图：模型 / 参数 / 参考资产 / 技能版本 / 提示词 | **竞品普遍没有** |

- 输出 PPTX（pptxgenjs）与单文件 HTML 两条通道，均复用现有实现。
- **图标角标**：每张成果图右下角带可点击溯源角标，点击展开该图完整生成档案。
- **验收**：一键从项目生成 ≤30 页方案册，每页图有溯源；同一项目重跑结果可复现（参数一致）。

**行数预算**：`studioExport.js` 拆为 `studioExport/`（`cover.js`/`compare.js`/`trace.js`/`index.js`），每个 ≤300 行——满足"模块 ≤500 行、单一职责"规则。

#### E5.1 两套内置汇报模板（风格已定）

模板有三个来源：**内置 A / 内置 B / 用户上传解析**。无自定义模板时，内置两套作为默认。

**模板 A · 黑荧绿（科技海报）**
定位：封面、章节页、单图重点页。高对比、大字、海报式构图，**不适合连续文字页**。

| 设计令牌 Token | 值 |
|---|---|
| 背景 background | `#0A0A0A` |
| 主文字 ink | `#FFFFFF` |
| 强调色 accent | `#39FF14`（荧光绿） |
| 次文字 muted | `#8A8A8A` |
| 分隔线 rule | `#1F1F1F` |
| 字体 font | 思源黑体 Heavy / Inter Black |
| 字号 scale | 标题 72–96pt，副标 28pt，正文 18pt，图注 11pt |
| 版式 layout | 满版出血图 + 25% 黑色叠加，标题左下压角，右上角三行 meta（项目 / 日期 / 编号） |
| 栅格 grid | 8 列，边距 40pt |

**模板 B · 瑞士国际主义**
定位：技术说明、指标、评审正文。严格栅格、左对齐、零装饰，**连续文字页首选**。

| 设计令牌 Token | 值 |
|---|---|
| 背景 background | `#FFFFFF` |
| 主文字 ink | `#111111` |
| 强调色 accent | `#5F7161`（灰绿，备用 `#3E5C6E` 灰蓝） |
| 分隔线 rule | `#DADADA`，1px |
| 字体 font | 思源黑体 Regular / Bold |
| 字号 scale | 标题 32pt，副标 20pt，正文 16pt，图注 10pt |
| 版式 layout | 左上标题 → 通栏细线 → 左对齐正文；页码右下；无阴影、无渐变、无居中 |
| 栅格 grid | 12 列，边距 48pt，基线 8pt |

**不混搭：按册选模板（修正前一版"混排"建议）**

一个项目的一份册子只用一套模板，**不按页切换**。原因：

- 暗→亮硬切造成亮度阶跃，投影时观众眼睛要重新适应，翻页像闪灯
- 页码、页眉、图注两套体系并存必然断裂
- 暗页耗墨且发灰，混排的册子基本不能打印

**选择规则**（建项目时一次定，不让用户按页切）：

| 用途 | 模板 | 篇幅 |
|---|---|---|
| 竞标路演、概念发布（屏幕演示） | A 黑荧绿 | ≤8 页，图为主 |
| 技术评审、正式交付（需打印） | B 瑞士国际主义 | 不限，默认 |

**两套共用一套骨架**（这是关键，比"能不能混"更重要）：

- 编号：P1–P12（与已有技能「汇报版式规范」一致，不另立一套）
- 页脚：左下项目名、右下页码，位置与字号完全相同
- 强调色只做一件事：一条 2pt 细线 + 页码，不做色块（A 用 `#39FF14`，B 用 `#5F7161`）
- 图注格式统一：`图 1 / 项目名 / 视角`

结果：**一个骨架，两套皮肤**。同一项目即使出两本（竞标用 A、技术用 B），看起来仍是同一家公司，而不是两个产品。

**A 必须补一套暗色内页版式**，否则只能当封面用：
暗底 + 白字 + 荧光绿细线编号，图片改为小幅留白框（不满版出血），信息密度刻意做低。这样 A 能撑满一本短册，但依然不适合长文。

**两个必须先解决的硬约束**：

1. **中文字体**：服务器（宝塔 Linux）必须预装思源黑体，用 `fc-list :lang=zh` 校验。缺字体时 pptxgenjs 回落到默认字体，A 的 96pt 标题会直接崩版；字体文件需列入部署清单。
2. **荧光绿投影偏色 + 暗底不可打印**：`#39FF14` 在多数会议室投影仪上明显偏色（发灰、发蓝或失去荧光感）；投影仪的"黑"实际是深灰，大面积暗底会显脏；打印则耗墨且失真。因此 A 不承载需要精确辨色的内容（材料样板、色彩比对、色卡）。

**与用户上传模板的关系**：内置两套只提供令牌初值；用户上传模板解析后覆盖对应字段。

---

### E6 · 设计语言库

**目标**：把"风格"从"图片像"提升到"规则可继承"——这是本方案的核心壁垒。

- **数据**：`design_language` 表，字段覆盖四类：
  - 材质与构造：常用材料、构造做法、节点习惯
  - 色彩体系：主色/辅色/黑百灰比例
  - 表达习惯：构图偏好、光线、镜头、图面密度
  - 规范约束：必须出现的要素、禁止出现的内容（负向清单）
- **落地**：`skillService` 扩展 `kind='design_language'`；生成时作为 prompt 前缀（E2.3 的 `风格/设计语言` 输入位）；验收时转为 checklist（复用 `briefService.applySkills` 校验范式）。
- **继承**：项目可"继承公司设计语言"，也可覆写局部，形成项目分支。
- **验收**：同一项目内 3 次独立生成，用同一设计语言，人工盲评风格一致性优于"仅传参考图"。

**行数预算**：服务 ≤350 行，前端管理面板 ≤300 行。

---

### E7 · 知识与技能全链路

> **边界**：E7 管「规矩和资料」——AI 要知道什么、必须遵守什么。**不涉及谁来做**（那是 E8）。

**目标**：让技能和资料真正进入**每一次生成**，而不只是聊天。

#### E7.1 解除类型闸门（v1.1 复核后修正）

现状是 [jobRunner.js:206](file:///e:/works/Aidev/Kbitai%E7%BB%9D%E5%AF%B9%E5%AE%89%E5%85%A8/kbitai_com_cn/aitools/Architect/backend/services/jobRunner.js#L204-L206) 一行判断：非 `chat` 直接返回，导致前端在图像任务里传的 `useKnowledge: true` 被静默丢弃。

复核源码后发现两个必须先说清的事实，否则"放宽到 5 个类型"会写错：

1. **`ppt` / `html` 这两个 job 类型不调用模型。** `runPpt` 只把已有 `slides` 渲染成 pptx，`runHtml` 只把已有 HTML 落盘。真正调用模型的是前端 `cardJobs.ts` 里的**大纲**和**页面**两个 `chat` 任务。所以给 `ppt`/`html` 类型注入上下文是空操作，v1.0 写法有误。
2. **同一个 `chat` 类型承载三种用途**：普通对话、PPT 大纲（`jsonMode`）、HTML 页面。三者内容预算不同，仅靠 `job.type` 无法区分。

因此闸门改为按**用途**判定，而不是按类型：前端创建任务时多传一个可选字段 `knowledgeProfile ∈ {chat, ppt, html}`，后端取 `input.knowledgeProfile || job.type` 作为注入档位。缺省时沿用现有行为（chat 全量 4000 字），老调用方零改动。

#### E7.2 分路注入策略（关键）

| 档位 | 判定依据 | 注入位置 | 长度上限 | 取哪些内容 | 资料片段数 |
|---|---|---|---|---|---|
| chat | `type=chat`，未传 `knowledgeProfile` | system | 4000 字 | 全部已发布技能 + 资料片段（维持现状） | 4 |
| ppt | `type=chat` + `knowledgeProfile='ppt'` | system | 2000 字 | `template` + `style` | 2 |
| html | `type=chat` + `knowledgeProfile='html'` | system | 3000 字 | `template` + `style` | 3 |
| image | `type=image` | prompt 前置（风格 / 材质段） | 800 字 | 只取 `style` + `fact`，**丢弃 `checklist`** | 2 |
| video | `type=video` | prompt 前置（镜头 / 节奏段） | 600 字 | 只取 `style` | 2 |
| ppt / html（本地导出） | `type=ppt` / `type=html` | **不注入** | — | 不调用模型，注入无效 | — |

四条兜底规则：

- `chat` 默认开启，可传 `useKnowledge: false` 关闭。
- **`image` / `video` 必须显式传 `useKnowledge: true` 才注入**——默认关闭，避免波及经典版既有出图调用。
- 注入失败不阻塞任务，沿用现有 try/catch 打日志。
- 命中结果写回 `knowledgeCitations` / `knowledgeSkills`，供 E5 成果溯源读取。

`image` 档位前置的是**风格/材质短句**，不是「以下是该用户的知识与技能」这种指令体，避免模型把指令文字当成画面内容。

#### E7.3 知识三级转化

| 级别 | 形态 | 怎么来 | 存哪 |
|---|---|---|---|
| L1 资料 | 原始片段 | 用户上传 PDF / 图片 / 网页 | `kbit_knowledge_chunks`（已有） |
| L2 事实 | `kind='fact'` | 从资料抽取的硬事实（"退界 5m""常用石材 X"） | skills 表 |
| L3 技能 | `style` / `checklist` / `template` | 多条事实归纳出的做法 | skills 表 + `rules` |

- 出口接现有 `skillExtractionService`（134 行）与 `skillGovernanceService`（353 行）。
- **铁律：AI 只提案，人来确认，不自动发布。** 技能会注入之后所有项目，错一条污染一大片。

#### E7.4 触发器语义固定（新增 `image`）

| trigger_kind | 触发点 | 用哪类技能 |
|---|---|---|
| brief | 读任务书 | fact |
| program / site | 排面积、做场地分析 | checklist |
| plan | 写设计说明 | template |
| outline / slides / page | 排大纲、排版 | style + template |
| review | 交付前校核 | checklist |
| **image（新增）** | **出图前** | **style + fact** |

#### E7.5 两个调用时机

- **事前**：技能 `content` → Prompt 编译器（E2.3）→ 进 system / prompt
- **事后**：技能 `rules` → `applySkills` 校验 → 不通过退回（已有，但当前只用在 brief）
- 两次都写 `kbit_skill_runs`（表已存在）

**验收**：同一条技能（如「公司版式与配色指南」）在 chat 与 image 任务里都出现在请求中；出图请求记录含 `skills: [...]`；任务详情能看到技能命中 / 未命中。补两条断言：`type=chat` 且 `knowledgeProfile='ppt'` 的任务上下文不超过 2000 字；`type=ppt` 的任务输入里不出现注入文本。

**行数预算**：`jobRunner.js` 改动 ≤90 行，`knowledgeService` 分路注入 ≤150 行，前端 `cardJobs.ts` 传字段 ≤6 行。

---

### E8 · 数字员工角色化

> **边界**：E8 管「谁来做」——岗位、模型、哪几条规矩归他。**依赖 E7**：技能注入不到生成任务时，`role_key` 绑了也是空转。

**目标**：把"通讯录"变成"员工"。

#### E8.1 换岗（新增 8 个建筑角色）

| 角色 | 职责 | 技能 trigger | 默认能力 |
|---|---|---|---|
| 项目协调员 coordinator | 阶段推进、资料清单 | brief | chat |
| 资料研究员 researcher | 任务书 / 规范抽取 | brief | chat + knowledge |
| 场地分析员 site | 场地、朝向、退界 | site | chat + image |
| 案例研究员 precedent | 公司案例检索 | plan | chat + search |
| 概念设计员 concept | 方向与策略 | plan | chat + image |
| 视觉设计员 visual | 出图与风格控制 | image | image |
| 校核员 reviewer | 任务书响应、规则校核 | review | chat |
| 汇报编辑员 editor | 大纲与排版 | slides / page | chat + ppt |

**迁移策略**：现有 7 个默认角色**保留不动**（用户可能已在用），新增 8 个建筑角色，用 `agent_key` 区分，用户自行停用不需要的。不删用户数据。

#### E8.2 员工接进生成链路

- 任务入参新增 `agentId`
- 解析顺序：`agent.system_prompt` 作 system 基底 → `agent.role_key` 筛技能 → `agent.model_pref` 作默认模型（用户可覆盖）
- 画布卡片与任务单显示"由谁执行"，责任可追溯

#### E8.3 限数量

默认 8 个，自定义上限 12 个。**不做员工自主互相调用**——员工只是每个阶段的"人格 + 规则包"，编排交给已有的固定阶段流程。

**验收**：任务单指派「视觉设计员」→ 出图请求的 system 含其 prompt，且技能按 `roleKey` 过滤；换成「概念设计员」，技能集合随之变化。

**行数预算**：`agentService` 扩展 ≤120 行，角色种子数据 ≤150 行，前端选择器 ≤80 行。

---

## 8. 分期路线与验收

### P0 · 补齐入场券（建议先做这一批）

| 工程 | 内容 | 为什么是 P0 |
|---|---|---|
| E2 | 能力矩阵 + Prompt 编译器 | 不补则后续全是"抽卡"；且能立刻修掉"输入丢失"这个硬伤 |
| E1 | 参考资产最小闭环（建资产、打角色、4 张参考） | 行业基线第 1 条，缺了用户第一眼就觉得落后 |
| E3 | 真蒙版（含"不支持就拒绝"的降级） | 专业用户最容易一眼看穿的点 |
| 清理 | 删 2 个无引用文件（已完成）；`architect/` 移出 tsconfig（暂缓，见上方实施发现） | 极低成本，避免后续改错文件 |
| E7 | 知识与技能全链路（解除 chat 限制、分路注入、L1→L3 转化） | 技能只对聊天生效，用户一用就发现；且是 E8 的前置 |

**P0 验收口径**：一条命令跑通——上传 2 张参考（1 结构 1 风格）→ 设 controlStrength=30 → 生成 → 结果保留结构、带风格；对结果做蒙版局部重绘，蒙版外像素差 = 0；全过程任务记录含 `asset_id`、`role`、编译后的 prompt。另加一条：同一技能在 chat 与 image 任务的请求体中**都**出现。

### P1 · 做得像专业工具

| 工程 | 内容 |
|---|---|
| E8 | 数字员工角色化（新增 8 个建筑岗、接入生成链路、技能白名单） |
| E4 | 变体树 + 对比卡 + 视觉差异度 |
| E5 | 方案册模板（含溯源角标） |
| ~~G7~~ | ~~经典版与 Studio 出图链路收敛（经典版结果可进画布）~~ **已取消**，见下方口径修订 |

**P1 验收口径**：一个真实项目从设计条件到方案册 PPTX 全流程不手工排版；任意成果图可点开溯源；任务单指派不同角色后，生成请求里的 system 与技能集合随之变化。

**口径修订（2026-12-24）**：经典版停用，`#/studio` 为唯一入口。

| 事项 | 结论 |
|---|---|
| G7 经典版结果回写画布 | **取消**。经典版不再作为入口，回写没有目标，账号与账本对接一并省掉 |
| 视频流程 `flow/FlowScreen` | **升为必需（第二优先）**。它是唯一视频出口，视频与图同画布并列是 Studio 相对经典版的价值点；保持"镜头条 + 拼接"，不引入 node 图式重交互 |
| 音频卡 `kind: audio` | **定位为兼容层**。承接经典版历史音频资产（`kbit_project_media`），老数据迁移完成后可评估下线 |
| 推进顺序 | 画布出图主链路 → 视频流程 → 方案册入口（对比已完成） |

### P2 · 建立壁垒

| 工程 | 内容 |
|---|---|
| E6 | 设计语言库（公司级 + 项目级继承） |
| 结构债 | `i18n/locales.ts` 拆分、Studio i18n 合并、按改动文件逐步去硬编码 |
| 工程化 | 最小 CI（tsc + 现有 `test:smoke`） |

**P2 验收口径**：新项目可"继承公司设计语言 + 覆写局部"；新增文案不再写死中文。

---

## 9. 明确不做什么

| 不做 | 理由 |
|---|---|
| 不做 CAD / BIM 精确几何 | 与既有产品约束一致（概念级表达，不承诺报批/施工） |
| 不自研模型、不训练 LoRA | 成本与维护不划算；E1+E2+E6 的组合能以更低成本达到"风格可控" |
| 不为生图再造一套节点编辑器 | 已有 `flow/FlowCanvas`（视频流程）；节点对生图是过重交互，画布+卡片更贴合建筑师习惯 |
| 不重构现有 UI 版式 | 项目规则 UI 保护；本方案只"启用/禁用已有控件"和"新增卡片 kind" |
| 不做团队实时协作 | 既有决议：本地单机优先，账号/远程协作后置 |
| 不追平 13 家的全部能力 | 只做 6 条共识基线 + 2 个空白点，其余列为观察 |
| 不做员工自主互相调用（多 agent 编排） | 用户记不住谁干什么；固定阶段流程 + 角色规则包更可控 |
| 不一次性清理 3896 行硬编码中文 | 风险大于收益；改为"改哪清哪" |

---

## 10. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| provider 能力差异大，矩阵写不准 | UI 放开了但后端失败 | 矩阵加 `notes` 记录实测；上线前对每个 provider 跑一次真实探测脚本 |
| 多参考图导致请求体过大、网关断连 | 生成失败率上升 | 沿用现有压缩策略（经典版已按 512/1024px、0.85/0.92 分流），参考图统一压到 1024 长边 |
| 蒙版链路各厂商语义不同 | 结果不可预期 | 先只支持有原生蒙版的 2 个 provider，其余显式拒绝 |
| Prompt 编译器变成"黑盒" | 用户不知道为什么出这个图 | 强制输出可读的编译结果，UI 可展开查看；E5 溯源依赖它 |
| 双轨收敛触碰经典版 | 破坏现有商业功能 | 收敛只做"结果可进画布"，不改经典版交互；分两步灰度 |
| 结构债清理误伤 | 构建/类型检查异常 | `architect/` 只移出 `include`，先不删；删除文件单独一个提交，便于回滚 |
| E7 放宽注入闸门后所有任务行为改变 | 回归面大，历史提示词效果漂移 | 分路注入各自设字数上限；出图只取 style+fact；用编译后 prompt 快照做前后对比 |
| E8 换默认角色让人认不出 | 老用户找不到原来的员工 | 现有 7 个角色保留不删，只新增 8 个建筑岗，用户自行停用 |
| 方案册页数/字体在服务器环境不一致 | PPTX 排版错乱 | 复用现有 pptxgenjs 模板约束（≤30 页），不引入新字体依赖 |

---

## 11. 待你决策的 5 个问题

1. **经典版与 Studio 的关系**：是彻底合并，还是保持"经典版=商业功能、Studio=改造主体"？这决定 E1/E3 的落点与工作量。
2. **蒙版不支持时的默认行为**：拒绝（推荐）还是"标注整图重绘 + 用户确认"？
3. **参考图外发边界**：既有约束是"项目资料不发云模型"，但参考图要发给视觉模型。是否按"用户逐次勾选 + 发送前明示将发送哪些图/发往哪个服务商"来落地？
4. **方案册是否需要品牌化模板**（公司 Logo、固定版式、页脚），还是先用通用模板跑通？
5. **`architect/` 旧副本**：直接删除，还是移出 tsconfig 后归档到 `DOCS/archive/`？

---

## 附：调研来源

Vizcom [references](https://docs.vizcom.com/guides/references)、[plans](https://docs.vizcom.com/reference/plans)、[workbench](https://docs.vizcom.com/workbench)、[brand](https://docs.vizcom.com/workflows/on-brand)｜PromeAI [官网](https://www.promeai.pro/)｜LookX [官网](https://www.lookx.ai/)、[价格](https://www.lookx.ai/price.html)｜ArchiLabs [官网](https://archilabs.ai/)、[Studio Mode](https://archilabs.ai/posts/archilabs-advanced-cad-platform-built-for-ai-agents)｜Veras [EvolveLAB](https://www.evolvelab.io/veras)｜SketchUp [官方帮助](https://help.sketchup.com/zh-cn/using-ai-render)｜Midjourney [Style Reference](https://docs.midjourney.com/hc/en-us/articles/32180011136653-Style-Reference)｜Krea [价格](https://krea.run/pricing)｜Recraft [Styles API](https://www.recraft.ai/docs/api-reference/styles)、[价格](https://www.recraft.ai/pricing)｜Visual Electric [停服说明](https://ai-best-search.com/en/products/visualelectric)｜Firefly [Structure reference](https://www.adobe.com/us/learn/firefly/web/generative-ai-structure-reference-image)、[新版特性](https://helpx.adobe.com/firefly/web/whats-new/new-features/whats-new.html)｜Modelo [产品页](https://modelo.io/product.html)｜行业综述 [2026 AI tools for architects](https://reworkcontent.azurewebsites.net/tools/ai-tools/best-ai-tools-for-architects-2026)

---
---

# Part B · English Version

## Executive Summary

**The backend foundation is already a league ahead of `arch-studio`. The weakness is not "can we generate" — it is "generation is not controllable, reusable, or deliverable."**

Three judgments:

1. **Do not rebuild the architecture.** We already have 7 job types, multi-provider adapters, knowledge/skill/brief injection, and four export paths (PPTX / HTML / ZIP / video). Competitors spend a year building this.
2. **Build the control layer.** The image job currently accepts only `prompt / size / n / aspectRatio / imageUrl` — one reference, no mask, no structural control. The market treats reusable references, a structure↔freedom axis, and true inpainting as table stakes.
3. **Differentiate on two unsolved gaps.** (a) A project-level *design language* library — materials, tectonics, palette, code constraints as an inheritable asset, not "similar-looking pictures". (b) Every output image carries provenance (model / parameters / reference assets / skill version) and composes directly into a scheme deck.

## Market Baseline (agreed by the industry)

| # | Baseline | Evidence |
|---|---|---|
| 1 | Reusable references / styles | 10 of 13 products (sref, style_id, Collection, LoRA) |
| 2 | A single structure↔freedom axis | Veras slider, ArkoAI tiers, ControlNet, SketchUp presets |
| 3 | Mask-based inpainting | Vizcom, PromeAI, SketchUp, Leonardo, Firefly |
| 4 | Canvas layout with side-by-side variants | Vizcom, Krea, Leonardo, PromeAI |
| 5 | Credit pricing + commercial licensing tiers | 8+ products |
| 6 | Resolution tiers + batch(zip) export | Universal |

## Gaps Nobody Has Closed (opportunity)

| # | Gap | Current state | Covered by |
|---|---|---|---|
| 1 | Project-level design language library | Reuse stops at "image similarity" | E6 |
| 2 | Version tree / branch diff | Only history lists; ArchiLabs version-controls the model, not images | E4 |
| 3 | Delivery loop | Image → deck still manual | E5 |
| 4 | Quantified geometric deviation | All "fidelity" is a subjective slider | E4 (visual difference only) |

## Five Anti-Patterns in arch-studio (do not copy)

| # | Anti-pattern | Consequence | Countermeasure |
|---|---|---|---|
| 1 | Image payload is `model/prompt/n/size`; the "additional notes" field is stored but **never enters the prompt** | User input is silently discarded | E2 Prompt Compiler: every input field must appear in the compiled prompt |
| 2 | No reference-image channel at all | No style or scheme continuity | E1 + E2 |
| 3 | Inpainting = regenerate the whole image and resize it back — **fake inpainting** | Pixels outside the mask are polluted | E3 true mask path; reject explicitly when unsupported |
| 4 | No capability matrix; sizes and max count hard-coded | Switching models breaks or silently wastes credits | E2 matrix-driven UI |
| 5 | Results never reach the canvas; no project context/skill injection; history pruning leaves orphan files | Scattered output, no reuse, disk leaks | E1/E4 + existing knowledge & asset services |

## Current State

⚠️ Structural fact first: `architect/` is an **untracked stale copy** (`git ls-files architect` → 0). The real frontend lives at the repo root: `index.tsx`, `App.tsx`, `components/`, `services/`, `i18n/`, `config/`, `src/`.

**Already have (do not rebuild):** multi-provider adapters + key vault + egress gateway; `jobRunner.js` (680 lines, 7 job types, concurrency 2, 3 retries, SSE, watchdog); knowledge service (import → chunk → retrieve → `buildContext` ≤4000 chars); skill extraction & governance; brief/param services; four export paths; tldraw canvas with a single `studio-card` shape and bidirectional AI wiring (`cardJobs.ts`, `collectLinkedInput`).

**Key gaps (evidence):**

| # | Gap | Evidence |
|---|---|---|
| G1 | Image params limited to one `imageUrl`, no mask, no control axis | `backend/services/jobRunner.js:120-128` |
| G2 | Canvas images are content, not named/reusable reference assets | `src/studio/cards/types.ts` |
| G3 | No variant tree, only job history | `src/studio/canvas/cardJobs.ts` |
| G4 | **Two sources of model truth**: `config/models.registry.ts` vs `backend/providerRegistry` | maintained separately |
| G5 | No prompt compilation on the Studio side (one-line SYSTEM_PROMPT) | `cardJobs.ts:22` |
| G6 | Export exists but no compare page / deck composition / provenance | `studioExport.js` (150 lines) |
| G7 | Classic version never writes results back to the canvas | `ConversationView.tsx` vs `StudioCanvas.tsx` |

**Structural debt (P0 cleanup, cheap):** `architect/` untracked but inside `tsconfig` `include` — **deferred**: removing it raises `tsc --noEmit` errors from 11 to 118 (16 due to the `studio-card` tldraw augmentation no longer resolving), i.e. the stale copy masks pre-existing type errors. `npm run build` runs `vite build` without type-checking, so this does not block the main line; `i18n/locales.ts` at 1858 lines (must split, >800 limit); a second i18n module in `src/studio/ui/i18n.ts`; **2** unreferenced files (`ImageGenerator.tsx` 1204 lines, `BetaApplicationBanner.tsx` 240 lines — `ApiTokenPanel.tsx` is NOT unused, it is imported by `ModelMarketPanel.tsx:17`); unused Redux slices; no CI.

## Eight Workstreams

| ID | Workstream | Core deliverable | Budget |
|---|---|---|---|
| E1 | Reference Asset layer | `reference_assets` table + roles (structure / style / material / environment / composition / subject), `@` assignment, project-level collections (≤9) | backend ≤300, route ≤120, frontend ≤200 |
| E2 | Control layer | `config/capability.matrix.ts` (single source of truth), unified `controlStrength 0-100`, `promptCompiler.js` with the hard rule *every user input must appear in the output prompt* | matrix ≤250, compiler ≤300, ≤40 per provider |
| E3 | True masked inpainting | `mask` in image adapters; **no silent fallback** — reject or label as full redraw; reuse `InpaintEditor.tsx` on the Studio path | ≤40 per provider, ≤100 frontend |
| E4 | Variant tree & compare | `variant_group_id` + `parent_asset_id`, `compare` card kind (2-4 side by side), "visual difference" metric (explicitly not geometric accuracy) | backend ≤200, card ≤250 |
| E5 | Delivery loop | Deck template: cover → brief → **compare page (auto-layout)** → per-direction → metrics → **provenance appendix**; PPTX + single-file HTML | split `studioExport/` into ≤300-line modules |
| E6 | Design language library | `design_language` table (materials/tectonics, palette, expression habits, code constraints + negative list); inheritable at company and project level | service ≤350, panel ≤300 |
| E7 | Knowledge & skills pipeline | Remove the `type === 'chat'` gate and key injection on **purpose**, not on job type: the client sends an optional `knowledgeProfile ∈ {chat, ppt, html}`; backend resolves `input.knowledgeProfile \|\| job.type`. Budgets: chat 4000 (on by default) / ppt-outline 2000 (`template`+`style`) / html 3000 / image 800 (prompt prefix, `style`+`fact`, no `checklist`) / video 600 (prompt prefix, `style` only). `image` and `video` inject only on explicit `useKnowledge: true`; `chat` can opt out with `false`. `ppt` and `html` job types make **no model call**, so they get no injection. L1 chunk → L2 fact → L3 skill, human approval only | jobRunner ≤90, knowledge ≤150, cardJobs ≤6 |
| E8 | Agent role-casting | 8 architecture roles (coordinator / researcher / site / precedent / concept / visual / reviewer / editor); `agentId` enters the job; `system_prompt` + `role_key` actually used; custom limit 12. **Depends on E7** — otherwise `role_key` binds nothing | agentService ≤120, seeds ≤150, selector ≤80 |

## Phasing

**P0 — earn the right to be called a professional tool.** E2 (matrix + compiler), E1 (minimum reference-asset loop), E3 (true mask with explicit rejection), plus cleanup (delete 2 unreferenced files — done; `architect/` out of `tsconfig` deferred, see the implementation finding above).

*Acceptance:* upload 2 references (1 structure, 1 style) → `controlStrength=30` → generate → structure preserved, style applied; mask-inpaint the result with **zero pixel difference outside the mask**; the job record contains `asset_id`, `role`, and the compiled prompt.

**P1 — feel like a professional tool.** E4 (variant tree, compare card, visual difference), E5 (deck with provenance badges). G7 cancelled — the classic version is retired and Studio is the only entry. Video flow (`flow/FlowScreen`) is promoted to must-have, since it is now the only video outlet.

*Acceptance:* a real project goes from brief to deck PPTX with no manual layout; any output image exposes its provenance.

**P2 — build the moat.** E6 (design language with project-level inheritance), i18n split, minimal CI (`tsc` + existing `test:smoke`).

*Acceptance:* a new project can inherit the company design language and override locally; new copy is never hard-coded Chinese.

## Explicitly Out of Scope

No CAD/BIM geometry · no in-house models or LoRA training · no second node editor for image generation · no UI layout refactor (UI protection rule) · no real-time team collaboration · no attempt to match all 13 products · no one-shot cleanup of 3896 lines of hard-coded Chinese.

## Top Risks

| Risk | Mitigation |
|---|---|
| Capability matrix drifts from reality | Record measured limits in `notes`; run a real probe script per provider before release |
| Large multi-reference payloads break the gateway | Reuse the existing compression split (512/1024 px, 0.85/0.92); normalize references to 1024 long edge |
| Mask semantics differ per vendor | Support only the two providers with native masks first; reject the rest explicitly |
| Prompt compiler becomes a black box | Always expose the compiled prompt in the UI; E5 provenance depends on it |
| Converging the dual tracks breaks the classic version | Only make results canvas-eligible; do not change classic interactions; ship in two steps |
| Cleanup breaks the build | Move `architect/` out of `include` without deleting; delete files in a separate commit |

## Five Decisions Needed

1. **Classic vs Studio**: full merge, or keep "classic = commercial, Studio = the upgrade subject"? This sets the landing zone and effort for E1/E3.
2. **Default behavior when masks are unsupported**: reject (recommended) or "label as full redraw + user confirmation"?
3. **Reference-image egress boundary**: the existing constraint says project materials never leave for cloud models, yet references must be sent to a vision model. Adopt per-request explicit selection plus a pre-send disclosure of which images go to which provider?
4. **Deck branding**: company logo / fixed template / footer, or ship a generic template first?
5. **`architect/` stale copy**: delete, or move out of `tsconfig` and archive to `DOCS/archive/`?

---

*End of document · 文档结束*
