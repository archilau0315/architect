# 调试日志

## 2026-12-25｜项目 / 知识库 / 任务单三屏中文硬编码清理

- 模块：`src/studio/screens/ProjectsScreen.tsx`、`KnowledgeScreen.tsx`、`TasksScreen.tsx`
- 新增文案模块：`src/studio/screens/projectsText.ts`（164 行）、`knowledgeText.ts`（172 行）、`tasksText.ts`（124 行）

### 一、改法

沿用已确立范式：`TEXT = { zh, en }`，组件内 `const { lang } = useStudioUi(); const zh = lang === 'zh'; const s = TEXT[zh ? 'zh' : 'en']`，带变量的句子就地按语言拼接。注释、类型、console/日志保持中文。

因三个屏幕原本已 655 / 627 / 513 行，把文案表内联会让 Projects / Knowledge 突破 800 行（触犯模块拆分规则），故文案表放到同目录独立小模块，屏幕文件只 `import { TEXT } from './xxxText'`。

### 二、覆盖范围

- ProjectsScreen：79 键 × 2，页面标题/说明、按钮、列表与空态、项目统计、文件夹/地形图/草图/设计条件、新建项目弹窗、toast 与 confirm；`baseName()` 增加 `zh` 参数以本地化「盘项目 / 未命名项目」
- KnowledgeScreen：82 键 × 2，标题/说明、导入资料与目录导入、检索区与结果、来源详情、关联图片、片段、技能列表与开关、新建技能弹窗（类型/绑定/校验规则）、任务进度、确认删除；不支持类型的后缀与失败分隔符按语言取值
- TasksScreen：58 键 × 2，标题/说明、运行队列状态、看板列标题、方向确认区、任务项操作按钮、产物弹窗、新建任务单弹窗；模块级 `STATUS_LABEL` / `JOB_STATUS` / `COLUMN_LABEL` 改为按语言取词

### 三、验证

- `npx tsc --noEmit`：0 错误
- 键对齐脚本核对：projects 79/79、knowledge 82/82、tasks 58/58，双向差集为空，en 侧无中文字符
- 差异复核：只替换字符串字面量与 label/placeholder/title/aria-label，未改动状态、事件、样式、类名与 JSX 结构

### 四、备注

1. 行数：Projects 666、Knowledge 632、Tasks 543（三屏原本就已超过 500 行，本次未做组件级拆分）
2. 后端返回的 `err.message`、任务单标题、技能名、目录路径属于服务端/用户数据，不在范围内
3. `document title` / `breadcrumb` 已在 `StudioApp.tsx` 内按语言取词，无需改动
