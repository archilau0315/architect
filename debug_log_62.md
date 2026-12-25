# 调试日志

## 2026-12-25｜全站中文硬编码清理（工作室面板 / 页面 / 外壳 / 工具页）

- 范围：`src/studio/**`、`src/shell/**`、`src/kit/**`、`src/ui/ErrorBoundary.tsx`、`src/config/tierConfig.ts`
- 规模：46 个文件改动，+2574 / -1101 行

### 一、统一范式

1. React 组件：文件顶部组件外 `const TEXT = { zh: {...}, en: {...} }`，组件内 `const { lang } = useStudioUi(); const zh = lang === 'zh'; const s = TEXT[zh ? 'zh' : 'en']`
2. 非 React 模块（请求层、流程执行、卡片任务、配置）：新增并改用 `currentLang()`，在函数内取当前语言
3. 外壳与 Provider 外的页面（AppShell、KitPage）：新增 `useLang()`，Provider 内跟随上下文、Provider 外订阅全局变更，**切换语言即时生效，无需刷新**
4. 带变量的句子就地 `zh ? \`中文 ${x}\` : \`English ${x}\``；模块级中文常量改为 `{ zh, en }` 双份
5. 注释、类型定义、console 日志、发给模型的 prompt 模板保持中文不动

### 二、逐块清单

| 区块 | 文件 | 要点 |
|---|---|---|
| 页面 | ProjectsScreen / KnowledgeScreen / TasksScreen | 文案表抽到 `projectsText.ts` / `knowledgeText.ts` / `tasksText.ts`，避免单文件超 800 行 |
| 页面 | UsageScreen / AgentsScreen / DeliverablesScreen / GalleryScreen | 标题、统计卡、空态、审核 Chip、toast、confirm |
| 面板 | SkillGovernance / StyleTags / DesignBrief / Reports | 候选审核、标签组、必填项、差异状态映射改为只留 key |
| 面板 | ConsentDialog / ConsentPanel / Directions / Artifacts / Delivery | 同意条款正文、用途与状态映射、G3 确认文案 |
| 面板 | ApiToken / ProjectFolderDialog / SourceGrants / ProjectMembers / ReviewWorkbench / ModelMarket | 默认表单值「外部 Agent」等改为按语言取值 |
| 画布 | StudioCanvas / ComposerBar / cardJobs / composer / mediaRerun | 斜杠指令标题、重跑进度、任务失败与超时提示 |
| 流程 | runner / store / types / nodeTypes / FlowScreen / ParamFields / FlowInspector / FlowNodeCard | 节点名、端口名、运行报错、运镜选项补 `labelEn` |
| 卡片 | CardBody / ImageLightbox / CompareOverlay / StudioCardShape / cards/types | 默认卡片名（对话/图片/视频/音频 → Chat/Image/Video/Audio）、字数单位 |
| 请求层 | api/studioClient.ts | 29 条错误提示与 20 条任务错误说明改为双语映射 |
| 外壳 | shell/AppShell.tsx、shell/RailBrand.tsx | 主导航 aria-label、收起/展开导航、检查器开关 |
| 工具页 | kit/KitPage.tsx | 文案抽到 `kitText.ts`（120 键），组件文件保持 420 行 |
| 配置 | config/tierConfig.ts | 6 个档位的名称与描述改为按当前语言取值的 getter |
| 兜底 | ui/ErrorBoundary.tsx | 错误页四段文案 |

### 三、基础设施改动

- `src/studio/ui/theme.tsx` 新增 `currentLang()` 与 `useLang()`，Provider 切换语言时广播通知，解决「Provider 外的外壳与独立页面切语言不刷新」的问题
- `StudioCanvas.tsx` 799 行、`studioClient.ts` 1839 行：前者压回 800 行内；后者原本已超 500 行，本次只换文案未拆分，拆分需单独安排

### 四、验证

- `npx tsc --noEmit`：0 错误
- `npm run build`：通过，16.05s
- 中英文案表键一致性：各文件脚本核对均为双向 0 差异（键不一致会直接触发 TS 错误，已被类型系统兜住）
- 差异复核：删除行仅为字符串字面量，事件、状态、样式逻辑未变
- 浏览器实测（PASS×3）：点语言按钮切英文后，导航栏 aria-label 由「主导航」变 `Main navigation`、按钮「收起导航」变 `Collapse navigation`、右侧检查器变 `Properties`、顶栏变 `Rerun all images`、底部 tab 变 `Chat/Image/Video`，**全程未刷新**；英文态可见区域无中文残留；再点一次全部恢复中文

### 五、备注（未纳入本次的已知项）

1. 服务端返回的错误 `err.message`、用户自建的语言/技能名称属数据，不做翻译
2. 写入数据库的审核原因（如 `'UI 回滚'`）、发给模型的 prompt 模板保持中文
3. 历史流程数据（localStorage 里的节点标题、输出标签）仍是中文，只有新建或重跑才变英文，需要的话可做一次存量迁移
4. `src/studio/ui/i18n.ts` 是词典本体，其中的中文属正常数据
