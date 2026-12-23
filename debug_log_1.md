# 调试日志

## 2026-12-23｜登录后回归：设置面板与视频工作台（PASS）

- 账号：已用测试账号登录经典版入口 `http://127.0.0.1:3000/aitools/architect/`（仅本地验证，未写进代码）
- 设置面板 PASS：左侧栏齿轮打开「管控中心 Command Center」，5 个页签齐全；「账户体系」显示用户名/邮箱/免费版/内测权益，切到「订阅计费」正常渲染 4 个方案，切到「用户协议」「关于我们」正常；点关闭能收起；控制台 0 error。
- 澄清：原先计划核对的「邮箱/密码/邀请码/手机号/验证码 5 个输入框」不在已登录的账户页里，它们是 `SettingsPanel.tsx` L340-356 未登录状态下的登录/注册表单，已登录走的是信息卡分支，属正常分支差异，不是样式回退。
- 视频工作台 PASS：点左侧「视频」进入「动态漫游导演 Motion Director」；左侧面板画面比例（16:9/9:16/1:1）、清晰度（720p/1080p）、时长（5s/10s/Auto）、种子输入框、分镜描述多行框全部正常；多行框 `scrollHeight == clientHeight` 无溢出；body `rgb(14,15,17)`、左右面板 `rgb(21,23,26)` 全深色无白底；右侧检查器「属性/资产/任务」页签正常。
- 遗留（非本轮改动引入）：
  1. 控制台 warn 1 条：FFmpeg Worker 从 `localhost:3000` 取脚本而页面是 `127.0.0.1:3000`，跨源被拒；只影响本地用 IP 访问时的 WASM 预加载，用 localhost 访问即正常，不修代码。
  2. 请求 `/api/ph8/video-tasks?limit=20&offset=0` 返回 500，属线上后端接口问题，与本轮 UI 改动无关。
- 备注：本轮只做浏览器验证，未改业务代码、未上传服务器、未重启 PM2。

## 2026-12-23｜登录墙页面回归受阻（设置面板 / 视频工作台）

- 现象：`http://127.0.0.1:3000/aitools/architect/` 未登录时显示注册表单，无侧栏与齿轮；`VideoWorkbench` 挂在 `App.tsx:813` 的经典版 `Layout` 内，同样需要登录。
- 已排除：`#/studio` 是公开路由，但走 `AppShell`，既没有设置齿轮也没有视频工作台入口；点底部「视频」卡片只切换输入模式，不进入工作台。
- 结论：这两页的目视回归需登录账号；构建与代码核对已通过，等待测试账号后补测。
- 备注：控制台在 `#/studio` 下依旧 0 条 error。

## 2026-12-23｜阶段 4 浏览器回归（#/kit、登录页、#/studio、#/classic）

- 环境：本地 dev `http://127.0.0.1:3000/aitools/architect/`（3000 端口已在监听，无需重启）
- 结果：
  1. `#/kit` 亮色/暗色双主题 PASS：输入框标签在上、下拉带箭头、表格有表头分隔线、面板头部有分隔线；切暗色后背景变深、文字变浅、无白底残留；控制台 0 error。
  2. 登录/注册页 PASS：桌面宽度下三个输入框深底细边框、按钮完整；点密码框眼睛图标可从圆点切明文；控制台 0 error。
  3. `#/studio`、`#/classic` PASS：`#root` 均正常挂载，渲染出完整界面，无白屏，控制台 0 error。
- 异常与说明：
  1. 首次访问 `#/kit` 出现空白页、`#root` 为空，强制刷新后正常 —— 判定为 Vite 批量改文件后的 HMR 重编译瞬间，非代码缺陷。
  2. 移动端 375px 无法实测：浏览器工具不支持改视口宽度，仅能静态确认容器是 `w-full max-w-md`、body `overflow-x:hidden`。
  3. 设置面板没能在 `#/studio` 里打开：该路由走 `AppShell`，没有齿轮入口；`SettingsPanel` 挂在经典版 `Layout` 上，需从经典版入口进。
- 备注：本轮只做验证，未改业务代码；未上传服务器、未重启 PM2。

## 2026-12-23｜阶段 4b-9：Studio 主应用（flow / screens / canvas / shell）收敛到原语

- 模块：`src/studio/flow/{ParamFields,FlowInspector,FlowScreen}.tsx`、`src/studio/screens/{KnowledgeScreen,AgentsScreen,ProjectsScreen,UsageScreen,TasksScreen}.tsx`、`src/studio/StudioApp.tsx`、`src/shell/AppShell.tsx`
- 变更（共 33 处）：
  1. `ParamFields`：6 处 —— 数字输入/文末默认输入换 `TextField`，枚举下拉与素材下拉换 `Select`，素材地址输入换 `TextField`，多行提示词换 `Textarea`；删除失效的 `fieldClass`/`labelClass`。
  2. `FlowInspector`：6 处 —— 关闭 `×` 换 `IconButton`，节点名称输入换 `TextField`，确认/运行到此处/重跑下游/删除节点换 `Button`（primary/tonal/tonal/danger，均 `size="sm"`）；删除失效的 `btn` 常量。
  3. `FlowScreen`：2 处 —— 添加节点按钮组换 `Button tonal sm`，运行整条流程换 `Button`（`icon={<Play size={12} />}`）。
  4. `KnowledgeScreen`：10 处 —— 搜索框、内容、校验规则、抽取下拉、3 个表单下拉换原语，2 个图标删除钮换 `IconButton`，“查看来源”换 `Button ghost sm`。
  5. `AgentsScreen`：2 处 —— 删除员工换 `IconButton`（保留 26px 尺寸），系统提示词换 `Textarea`。
  6. `ProjectsScreen` 1 处、`TasksScreen` 2 处（分派员工下拉+新建任务单原文）、`UsageScreen` 2 处（阈值/确认按钮）、`StudioApp` 3 处（两个重跑+保存画布）、`AppShell` 1 处（关闭检查器）。
  7. `FlowNodeCard`、`StudioCanvas`、`DeliverablesScreen`：0 处，全部落在保留清单内。
- 有意保留：画布节点端口/删除微缩按钮、底部 composer 无边框多行输入与圆形发送键、`KINDS` 分段胶囊、FlowScreen 工具栏紧凑模式下拉（样式与按钮同高）、交付物版本切换按钮与下载 `<a>`、任务单/项目 chip 切换组、`role="switch"` 自定义开关、`<input type="range">`、`kb-chip` 按钮（发布草稿/模板选择）。
- 主题：全部沿用 Studio 当前主题，**未加** `data-kb-theme="dark"`。
- 验证：`npx tsc --noEmit -p tsconfig.json` 中 `src/` 无报错（仅余 `backend/*.js` 历史解析报错）；未跑 `npm run build`、未提交。
- 备注：
  1. 尺寸差：`kb-btn--sm` 32px、`kb-input` 36px 替换原先 26~28px 的小按钮/输入框，属性面板与工具条会略高。
  2. `FlowInspector` 关闭键由 24px 方块变 32px 圆形；`AppShell` 检查器关闭键同为 32px 圆形。
  3. `ParamFields` 素材分支外层 `label` 改为 `div`（内含下拉+提示+粘贴框，多个可聚焦元素不宜再包 `label`）。

## 2026-12-23｜阶段 4b-8：视频工作台剩余文件（属性面板/预览/顶栏/片头尾模板）收敛到原语

- 模块：`components/video/SceneInspector.tsx`、`components/video/VideoPreviewPanel.tsx`、`components/video/VideoWorkbenchHeader.tsx`、`components/video/EdgeTemplatePanel.tsx`
- 变更：
  1. `SceneInspector`：4 处 —— “载入生成”“保存”换 `Button`（tonal/sm + `icon`），标题输入换 `TextField`（带 `label`），提示词换 `Textarea`（`rows={7}`、`inputClassName="kb-fs-11 leading-relaxed"`）。
  2. `VideoPreviewPanel`：3 处 —— “取消生成”换 `Button ghost/sm`，“回退”“带水印下载”换 `Button ghost`（`disabled`/`title`/`onClick(e)` 原样保留）。
  3. `VideoWorkbenchHeader`：2 处 —— 返回图标换 `IconButton`，`重置导播台` 换 `Button ghost`。
  4. `EdgeTemplatePanel`：3 处 —— 主/副标题两个输入换 `TextField`，底部“生成并添加”换 `Button block tonal loading`。
- 有意保留（未改）：`TaskDock`（任务行 `vw-icon-btn !w-6 !h-6`、底部任务坞开关条）、`AssetSlot`（悬停覆盖层 `w-9 h-9` 操作钮、上传占位）、`FloatingPlayer`（`vw-icon-btn` 小窗/剧场按钮）、`canvas/SceneNode`（`w-6 h-6` 悬停操作钮、节点卡本体）、`canvas/CanvasToolbar`（`vw-tool-btn` 连播/导出/缩放全套）；另有渐变“重新生成”、翠绿语义“无水印下载”、“收起 / Close”行内文字按钮、片头尾模板 chip 组。
- 主题：均在 `.video-workbench` 内，**未加** `data-kb-theme="dark"`。
- 验证：`npx tsc --noEmit` 无目标文件报错（仅余 `backend/*.js` 历史报错）；未跑 `npm run build`、未提交。
- 备注：
  1. 尺寸差：属性面板小按钮 22px→32px、`TextField` 30px→36px、`Textarea` 自带 `min-height:72px`；属性面板整体会略高，需目视确认。
  2. `EdgeTemplatePanel` 的生成按钮由 `Loader2` 改为原语 `loading`（14px spinner），`lucide` 引用同步移除。
  3. `VideoWorkbenchHeader` 返回键由 36px 圆角方块变 32px 圆形，圆角与尺寸有细微变化。

## 2026-12-23｜阶段 4b-7：中号面板（检查器/素材/批导出/局部重绘）收敛到原语

- 模块：`src/studio/panels/CardInspector.tsx`、`src/studio/panels/MediaPanel.tsx`、`components/video/BatchExportModal.tsx`、`components/AssetPanel.tsx`、`components/InpaintEditor.tsx`
- 变更：
  1. `CardInspector`：12 处 —— 4 个按钮换 `Button`，3 个下拉换 `Select`（`flex:1` 改写为 `className="min-w-0 flex-1"`）。
  2. `MediaPanel`：12 处 —— 9 个下拉换 `Select`（带 `label`），2 个多行框换 `Textarea`，1 个输入换 `TextField`。
  3. `BatchExportModal`：1 处 —— “取消”换 `Button ghost sm block`；选项按钮沿用共享的 `optionClass`，未动。
  4. `AssetPanel`：6 处 —— 3 个头部图标按钮换 `IconButton`，2 个输入换 `TextField`，登记按钮换 `Button`。
  5. `InpaintEditor`：14 个控件 —— 全屏/关闭换 `IconButton`（保留 44px 命中区），缩放/复位/角色/工具/回退/清除换 `Button`，提示词换 `Textarea`。
- 有意保留：画布与缩略图上的微缩图标按钮、文件选择器、颜色色块、`<input type="range">`、渐变提交按钮、`optionClass` 共享样式、行内文字按钮。
- 验证：`npm run build` 通过（17.50s）；五个文件 `onClick`（9/4/9/7/12）、`disabled=`（4/0/6/2/0）、`onChange`（3/12/0/3/3）改前改后一致。
- 备注：
  1. `InpaintEditor` 角色按钮原本用绿/红区分供体受体，统一成 accent 后语义色丢失，如需保留需给 `Button` 加语义 variant。
  2. `.kb-textarea` 自带 `min-height:72px`，局部重绘的提示词框会比原来的 36–80px 略高。
  3. 未上传服务器、未重启 PM2。

## 2026-12-23｜阶段 4b-6：图像工坊 / 设置面板 / 播放器 / 工作台收敛到原语

- 模块：`components/ImageGenerator.tsx`、`components/SettingsPanel.tsx`、`components/VideoPlayer.tsx`、`components/VideoWorkbench.tsx`
- 变更：
  1. `ImageGenerator`：6 处 —— 上传图标、画笔粗细数字框、重绘指令多行框、放弃/确认标记、放大弹窗取消。
  2. `SettingsPanel`：16 处 —— 5 个登录/邀码/手机/验证码输入换 `TextField`，8 个文字按钮换 `Button`，3 个纯图标按钮换 `IconButton`。
  3. `VideoPlayer`：错误态“重试”换 `Button tonal`，遮罩加 `data-kb-theme="dark"`（写死 `bg-black/80`）。
  4. `VideoWorkbench`：顶栏左右面板开关换 `IconButton`（`active` 保留），导出进度卡 4 个文字按钮换 `Button sm`。
- 有意保留：分段选择组（分辨率/精度/引擎/数量）、带前缀的 W/H 胶囊输入、>40px 定制大按钮、图片上的微缩操作按钮、播放器控制条与倍速/下载菜单、页签、订阅页定价卡、第三方登录品牌按钮、自定义开关。
- 验证：`npm run build` 通过（18.29s）；四个文件的 `onClick`（47/29/15/13）、`disabled=`（5/3/1/0）、`onChange`（8/2/0/0）、`onKeyDown`（0/1/0/0）改前改后完全一致，无事件丢失。
- 备注：
  1. 尺寸差：图标按钮 28→32px、控制条 20→32px、部分文字按钮 20/22→32px，密度略增。
  2. `ImageGenerator` 与 `VideoPlayer` 的深色浮层加 `data-kb-theme="dark"` 后，层内未迁移的 `bg-blue-500/20`、`text-theme` 会跟着变亮（skin.css 把 blue-500 映射到 `--kb-accent`），属已知轻微色偏。
  3. 未上传服务器、未重启 PM2。

## 2026-12-23｜阶段 4b-5：导出弹窗与视频控制面板收敛到原语

- 模块：`components/video/ExportOptionsModal.tsx`、`components/video/VideoControlsPanel.tsx`、`src/ui/Textarea.tsx`
- 变更：
  1. `ExportOptionsModal`：分辨率/比例/码率/转场共 11 个选项按钮、模板生成、历史记录封面/下载/重试、取消，全部换成 `Button`（选中 tonal、未选 ghost、`size="sm"`）。
  2. `VideoControlsPanel`：画面比例、清晰度、时长、Auto 按钮换成 `Button`；种子数字输入换 `TextField`；种子清除图标换 `IconButton`；分镜描述换 `Textarea`。
  3. `Textarea` 原语补 `inputClassName`（与 `TextField` 对齐），把原来的 `h-28 resize-none` 补回去，保证多行框高度和不可拖拽行为不变。
- 有意保留：5 个文件选择器的 `<label>`、音量 `<input type="range">`、定镜模式开关、引擎自定义下拉、Magic 首尾帧上传槽、缩略图微缩删除按钮、带进度条的“执行分镜动态解算”大按钮。
- 主题：两个文件都在 `.video-workbench` 内，工作台本身跟随主题（`.light-mode` 有浅色覆盖），因此**未加** `data-kb-theme="dark"`。
- 验证：`npm run build` 通过（17.25s）；对比改前改后的 `onClick`（16→16 / 13→13）、`disabled=` 属性（7→7）、`onChange`（5→5 / 4→4）、`useState`（25→25）均无丢失，减少的 `disabled` 只是被删掉的 `disabled:opacity-*` 类名。
- 备注：
  1. 选项按钮组高度 28 → 32px、历史记录行内按钮 22 → 32px，列表会略高，需目视确认密度是否可接受。
  2. 「用模板生成」的虚线描边由 ghost 按钮接管，视觉从“虚线添加块”变成次级按钮。
  3. 未上传服务器、未重启 PM2。

## 2026-12-23｜阶段 4b-4：项目分镜面板与模型市场面板收敛到原语

- 模块：`components/ProjectScenePanel.tsx`、`src/studio/panels/ModelMarketPanel.tsx`
- 变更：
  1. `ProjectScenePanel`：项目名称输入、项目下拉、4 个面板头图标按钮、「建」按钮换成原语；布局类（`flex-1 min-w-0`、`shrink-0`）通过 `className` 透传保留。
  2. `ModelMarketPanel`：4 个输入框换 `TextField`；创建厂商、保存 Key、测试 Key、刷新模型、删除 Key、自定义厂商开关等 8 个按钮换 `Button`（ghost/sm、danger/sm、block 等）。
- 有意保留：分镜行内 4 个 12px 微操作按钮（上下移/保存/删除）、厂商卡片与模型行的选中态按钮、能力多选 checkbox、“Key ↗”外链。
- 验证：`npm run build` 通过（17.16s），两个文件 TS 无报错。
- 备注：
  1. 面板头图标按钮由 24px（`w-6 h-6`）变为原语的 32px 圆形，窄栏下可能偏挤，需目视确认；若要 24px 需给 `IconButton` 加尺寸档。
  2. “批量导出”原 `aria-label="批量导出多个项目"` 现统一为 `label` 文案。
  3. 两个文件改前改后功能逻辑、props、条件渲染均未改动。
  4. 未上传服务器、未重启 PM2；工作区里 `ConversationView.tsx`、`UnifiedInput.tsx`、`README.md`、`backend/services/videoExportJobService.js` 是他人未提交改动，本轮未触碰、未提交。

## 2026-12-23｜阶段 4b-3：内测申请弹窗控件收敛到原语

- 模块：`components/BetaApplicationBanner.tsx`（265 → 214 行）
- 变更：
  1. 4 个手写 `<input>` 换成 `TextField`，标签改为原语自带版式（“姓名 *”代替原来的红色星号写法）。
  2. 2 个手写 `<select>` 换成 `Select`（保留 `bg-slate-900` 的 option 深色底）。
  3. 两个关闭“✕”按钮换成 `IconButton`（32px 圆形，保留原绝对定位类）。
  4. 根节点加 `data-kb-theme="dark"`，避免浅色主题用户看到白底输入框。
- 保留：渐变提交按钮、底部“服务条款/隐私政策”两个内联文字按钮 —— 它们是行内文本链接，换 `Button` 会破版式。
- 验证：`npm run build` 通过（16.57s）；该文件 `<input>`/`<select>` 归零，剩 3 个 `<button>` 均为有意保留。
- 备注：弹窗需要在未提交内测申请的状态下才会出现，本轮未做浏览器目视回归。

## 2026-12-23｜阶段 2 收尾：global.css 与 videoWorkbenchTokens.css 去写死色值

- 模块：`src/ui/tokens.css`、`src/styles/global.css`、`src/styles/videoWorkbenchTokens.css`
- 背景：`skin.css` 早在阶段 2 已是 0 写死色值；全仓扫描后发现只剩这两个文件还带字面色。
- 变更：
  1. `global.css`：body 底色、网格线、滚动条、`.weighted-block` 高亮共 12 个色值改为 `var(--kb-*)`；新增 9 个兼容令牌（`--kb-page-bg*`、`--kb-grid-soft*`、`--kb-scroll-thumb`、`--kb-mark*`）；删除从未被引用的 `--indigo-glow`。
  2. `videoWorkbenchTokens.css`：37 个色值引用 `--kb-vw-*` / `--kb-ink-*` / `--kb-violet-*`；新增 37 个兼容令牌，值与原来逐条一致（零色差）。文件仍是 175 行，规则、选择器、媒体查询全部原样保留。
  3. `tokens.css` 兼容段扩容，注释标明“阶段 5 回归后再与语义令牌合并，届时删除本段”。
- 验证：`npm run build` 通过（17.12s）；脚本核对 37 个引用令牌全部有定义、缺失 0；构建产物 `index-COemw8TK.css` 中存在 `--kb-vw-bg-canvas` / `--kb-ink-strong`；两个 CSS 文件 hex/rgb 字面量为 0（工作台里剩余 8 个 `#` 是 `[class*="bg-[#1a1a2e]"]` 这类 Tailwind 类名选择器，不是色值）。
- 备注：
  1. 中途曾用整文件重写的方式改工作台令牌，误删了 `vw-topbar`/`vw-panel`、触屏热区、减少动效等规则，已 `git checkout` 还原后改为逐条替换，最终以 diff 确认只动了取值行。
  2. 发现死代码：`global.css` 里的 `html.light` 选择器全项目无人添加（App 加的是 `html.dark` / `html.light-mode`），那块浅色网格配置从未生效，本轮按最小改动原则未动。
  3. 未上传服务器、未重启 PM2。

## 2026-12-23｜修复注册/登录失败时对象进 React 导致白屏

- 模块：`services/errorService.ts`、`components/InviteVerify.tsx`、`components/PasswordReset.tsx`
- 原因：接口失败时把后端返回的 `data.error` 原样塞进 `setError()`。当 `error` 是对象（如 `{message, status}`）时，React 渲染对象会抛 “Objects are not valid as a React child”，整个登录页白屏。
- 变更：
  1. `errorService` 新增 `apiErrorMessage(payload, fallback)`：字符串直接用；对象依次取 `message` / `msg` / `error`；都不行才用兜底文案。
  2. 4 个失败分支改为 `setError(apiErrorMessage(data.error ?? data, '…'))`：注册、登录、找回密码申请、重置密码。`?? data` 是为了兼容后端直接把 `{message, status}` 放在顶层的情况。
- 验证：`npm run build` 通过（16.55s）；浏览器实测注册提交失败后页面不白屏、无 React 报错，表单保留并显示红色提示“找不到请求的资源: /api/auth/register”。
- 备注：该提示同时暴露一个部署问题 —— 本地 `backend/server.js` 有 `/api/auth/register`，但线上 api.kbitai.com.cn 返回 404，说明后端未同步部署；本轮未上传、未重启 PM2。

## 2026-12-23｜视觉统一 4b-2：设置面板卡片与口令输入框收敛

- 模块：`components/SettingsPanel.tsx`
- 变更：
  1. 账户页 8 张积分卡（内测/普通两个分支各 4 张）的 `bg-white/[0.03] border border-white/[0.06] rounded-xl p-4` 换成 `kb-card`，圆角 12 与内边距 16 与原值一致，只把底色/描边交给令牌。
  2. 内测权益卡 `bg-white/[0.02] … rounded-xl p-5` 换成 `kb-card space-y-3`（内边距 20→16，全站卡片统一 16）。
  3. 开发者授权口令输入框由手写 `<input>` + 绝对定位眼睛按钮改为 `TextField`（`trailing` 承载显隐、`autoFocus`、Enter 提交逻辑原样保留），高度由约 36px 保持 36px。
- 验证：`npm run build` 通过（17.08s）；静态检查确认该文件已无 `rounded-xl p-4 text-center` / `rounded-xl p-5` 残留，`kb-card|TextField` 共 11 处引用。
- 备注：
  1. 浏览器实测被登录拦截（无测试账号），本次只有构建 + 静态核对，等有会话后再补一次目视回归。
  2. 该文件 1328 行，本轮只在原结构上换类名与单个输入框，未拆分；拆分留到阶段 4 收尾单独做。
  3. 顺带发现：注册接口失败时 `InviteVerify` 的 `setError(data.error)` 若 `error` 是对象会触发 “Objects are not valid as a React child”，本轮未改，待确认后单独修。
  4. 未上传服务器、未重启 PM2。

## 2026-12-23｜视觉统一 4b：登录 / 重置页输入框收敛到 TextField

- 模块：`components/InputField.tsx`、`src/ui/TextField.tsx`、`src/ui/tokens.css`、`components/InviteVerify.tsx`、`components/PasswordReset.tsx`
- 变更：
  1. `TextField` 新增 `trailing`（右侧插槽）与 `inputClassName`；带插槽时用 `.kb-input-wrap` 包一层定位容器。
  2. `tokens.css` 新增 `.kb-input--trailing` / `.kb-input__trailing` / `.kb-input__toggle` / `.kb-input__status` 一组右侧插槽样式；暗色选择器补 `[data-kb-theme="dark"]`，供不跟随主题的深色浮层使用。
  3. `InputField` 内部改为渲染 `TextField`，对外 14 个 props 一个不变；密码显隐、成功勾、失败叉改走 `trailing`，颜色取 `--kb-ok` / `--kb-err`；`isFocused` 保留在接口里但不再参与计算（聚焦态统一交给 `.kb-input:focus`）。
  4. 注册/登录页与密码重置页根节点加 `data-kb-theme="dark"`，保证这两个固定深色浮层里的输入框不会在浅色主题下变成白底。
- 验证：`npm run build` 通过（16.29s）；本地 dev 浏览器实测注册表单 4 项全 PASS（三个输入框且标签在上、深底细边框、眼睛图标切换明文/密文、邮箱格式错误提示变红）。
- 备注：按约定本批**不动**这两页的渐变按钮（用户选择“只换输入框，按钮暂留”）；输入框高度由约 56px 收敛到 36px，属统一预期；未上传服务器、未重启 PM2。

## 2026-12-21｜默认入口回退到经典版

- 模块：`index.tsx`
- 变更：默认路由由 Studio 改回经典版；数字工作室改为 `#/studio`（或 `?studio=1`）手动进入，`#/classic` 仍可直接访问经典版。
- 说明：此前 Gemini 玻璃风格外观已被后续「UI-1 统一应用壳」等提交覆盖，本次不回退 `src/studio` 代码，避免误删后续新增的项目/知识库/任务等 8000+ 行功能。
- 验证：`npm run build` 通过（index 1,072.99 kB、StudioApp 2,665.95 kB，30.12s）。
- 备注：未上传服务器、未迁移数据库、未重启 PM2、未重载 Nginx。

## 2026-12-09｜Studio 改为 Gemini 深色玻璃风格

- 模块：`src/studio/ui/theme.tsx`、`src/studio/ui/studio.css`（新增）、`src/studio/StudioApp.tsx`、`src/studio/canvas/StudioCanvas.tsx`、`src/studio/cards/CardBody.tsx`、`src/studio/cards/StudioCardShape.tsx`、`src/studio/panels/ModelMarketPanel.tsx`
- 变更：
  1. 色板换成 Gemini 三色渐变（`#4285f4 → #7c6ff0 → #d96570`），暗色底 `#080a0f`，亮色底 `#eef3fb`，面板统一半透明玻璃 + `backdrop-blur`。
  2. 页面加多层极光径向渐变背景，画布容器与 tldraw 背景改为透明，让柔光透出；画布顶部再加一层紫色柔光。
  3. 左侧图标栏 64px、图标按钮 44px 圆角 15px，选中态渐变；顶部标题渐变文字、“保存画布”渐变胶囊；右侧抽屉 360px。
  4. 底部输入条上移至距底 84px，圆角 26px 玻璃卡片，聚焦时有渐变描边光晕；五个 chip 选中态渐变。
  5. 新增 `studio.css` 覆盖 tldraw 外观：隐藏样式面板、工具栏/菜单改玻璃圆角，不改行为。
  6. 画布卡片圆角 12→16，顶部加三色渐变细条，状态用圆点 + 文字。
- 验证：`npm run build` 通过（Studio 分包 1,908.85 kB，14.73s）；本地 dev 浏览器实测暗/亮两套主题，极光、玻璃、渐变按钮、抽屉、输入条均正常，控制台无 error。
- 备注：仅改 `src/studio/` 新界面，旧界面未动；未上传服务器、未迁移数据库、未重启 PM2、未重载 Nginx。

## 2026-12-09｜数字工作室 UI 重构为 Material 3 / Gemini 风格

- 模块：`src/studio/ui/theme.tsx`、`src/studio/ui/i18n.ts`、`src/studio/StudioApp.tsx`、`src/studio/canvas/StudioCanvas.tsx`、`src/studio/panels/ModelMarketPanel.tsx`、`src/studio/cards/CardBody.tsx`
- 变更：
  1. 色板改为 Material 3：主色 `#1a73e8`、亮色底 `#f8f9fa`、描边 `#dadce0`；暗色 `#202124` / `#292a2d` / `#3c4043`；字体 `Google Sans / Roboto / Noto Sans SC`。
  2. 布局重排：左侧 68px 图标栏（画布/模型/主题/语言）+ 顶部应用栏（标题、状态、圆角“保存画布”）+ 右侧 340px 模型抽屉，主区保留 tldraw 无限画布。
  3. 底部输入条改为 Gemini 式圆角 `rounded-[28px]`：五个药丸 chip 切换卡片类型、Enter 发送、圆形上箭头按钮。
  4. 模型市场与卡片同步改为 M3 风格（2 列厂商卡、胶囊按钮、能力 chip、状态色 `#f9ab00` / `#188038`）。
- 验证：`npm run build` 通过（Studio 分包 1,904.67 kB，13.75s）；本地 dev + 浏览器实测 6 项全部 PASS（图标栏、应用栏保存按钮、抽屉开关、五个 chip、圆形发送、亮色主题）。
- 备注：本次仅改 `src/studio/` 新界面，旧界面按 UI 保护规则未动；未上传服务器、未迁移数据库、未重启 PM2、未重载 Nginx，等待用户指令。

## 2026-12-02｜按官网能力开放 1.5 / 2.0 / 2.0F 首尾帧

- 模块：`config/video_capabilities.json`、`components/VideoGenerator.tsx`、`services/geminiVideoService.ts`
- 变更：
  1. `SeeDance-1.5`、`SeeDance-2.0`、`SeeDance-2.0F` 的 `features.first_last_frame` 改为 `true`；`SeeDance-1.0PF` 保持 `false`。
  2. 上传上限：首尾帧模型未开放多图参考时，图片上限由 1 提到 2（首帧 + 尾帧）。
  3. 请求体：两张图时改用 `content` 数组，按官方协议标注 `role=first_frame` / `last_frame`，并去掉 `ratio`（画幅跟随图片）；单图仍走 `image` 字段。
- 验证：`npm run build` 通过；`tsc` 仅报后端旧调试脚本的历史语法错误，与本次改动无关。
- 备注：官网能力已开放，但 WellAI 网关因余额不足（429）仍未完成真机生成验证，上传两张图后若报 400 需回滚该请求分支。

## 2026-11-30｜魔法学校尾帧上传不生效

- 模块：`components/VideoGenerator.tsx`
- 变更：
  1. 上传处理改用 `effectiveMaxImages`（魔法学校=2），原来用 `maxImages`（引擎能力，Magic 下只能取到 1），第二张图被直接丢弃，所以尾帧“加不进去”。
  2. 魔法学校下不再按画幅裁剪参考图，首/尾帧保留原图比例（画幅本就由参考帧决定）；比例变更时也不会再重裁。
- 验证：`npm run build` 通过；线上入口 `index-DNwBDOhK.js`，首页 200；本地/服务器历史产物已清理到当前 4 个文件。

## 2026-11-30｜侧栏移除“创作领域”切换

- 模块：`components/Layout.tsx`
- 变更：删除侧栏底部“创作领域 / Domains”四宫格切换块及配套 `DOMAIN_ICONS`、未使用的图标组件与 lucide 图标导入；`currentDomain` 仍由上层状态控制，默认领域不变。
- 影响：侧栏不再显示领域入口；原先“双击领域展开预设风格”的入口随之取消。
- 验证：`npm run build` 通过；线上入口 `index-DaSGrjbL.js`，首页与 CSS 均 200；新包中已无“创作领域”文案；顺带清理服务器 assets 共 128 个历史构建文件，仅保留当前 4 个。

## 2026-11-30｜后台“支付订单/内测申请”误跳登录页

- 模块：`backend/admin/payments.html`
- 变更：token 读取键由错误的 `adminToken` 改为登录页实际写入的 `admin_token`。
- 原因：支付订单页取不到 token → 请求带 `Bearer null` → 401 → 新加的登录守卫清空凭证并跳登录；随后点“内测申请”因凭证已被清空，再次跳登录。
- 验证：线上 payments.html 第 146 行已为新键，页面 200。

## 2026-11-30｜后台全站 401 自动回登录

- 模块：新增 `backend/admin/vendor/admin-guard.js`；dashboard/users/payments/models/logs/beta 六个页面引入
- 变更：全局包装 `window.fetch`，任意接口 401 时清除 `admin_token/admin_user` 并跳 `index.html`；登录页自身不跳转。
- 验证：线上 `admin-guard.js` 200；payments.html 已含引用；仅登录页与重置密码页未引入。
- 备注：管理端 JWT 有效期 24 小时，401 属正常过期，重新登录即可。

## 2026-11-30｜消除 API 域名 /favicon.ico 404

- 模块：服务器 Nginx `api.kbitai.com.cn.conf`
- 变更：`location = /favicon.ico` 内加 `return 204;`（原来无 root 也无返回，直接 404），关闭该请求的日志记录。
- 验证：`nginx -t` 通过、reload 成功；`https://api.kbitai.com.cn/favicon.ico` 返回 204；`/api/agnes/status` 仍为 401 正常。
- 备注：配置备份 `/root/kb_backup_nginx/api.kbitai.com.cn.conf.bak2`。

## 2026-11-30｜后台管理页 Tailwind 本地化 + 401 自动回登录

- 模块：`backend/admin/*.html`、新增 `backend/admin/vendor/tailwind-3.4.17.js`
- 变更：
  1. 8 个后台页面移除 `https://cdn.tailwindcss.com`，改用本地 `vendor/tailwind-3.4.17.js`（407KB），解决国内 CDN 证书透明校验失败与 `tailwind is not defined`。
  2. `dashboard.html` 增加 `ensureAdminAuth`：接口 401 时清除 `admin_token/admin_user` 并跳回 `index.html`，不再出现空白面板。
- 验证：线上 `/admin/vendor/tailwind-3.4.17.js` 返回 200/407279；`dashboard.html` 已引用本地路径；后台目录无 CDN 引用残留。
- 备注：401 根因是管理端 token 已过期或未登录，重新登录即可；`/favicon.ico` 404 不影响功能。

## 2026-11-30｜收费视频模型仅限已充值用户

- 模块：新增 `backend/middleware/videoPaidOnly.js`；`backend/server.js` 挂载；`components/VideoGenerator.tsx`
- 变更：
  1. 后端中间件在 `/api/ph8`、`/api/ph8/openai/v1`、`/api/ph8-openai` 三处前置拦截 `POST /videos`：未登录、free、付费等级已过期一律 403 `VIDEO_PAID_ONLY`。
  2. 付费等级白名单：basic / pro / plus / beta / dev；过期后自动按 free 处理。
  3. 前端视频页对免费用户直接提示“仅对已充值用户开放，可开启魔法学校试用”，不发起请求。
  4. 魔法学校试用视频走 `/api/agnes/videos`，不受影响。
- 验证：`node --check` 通过；线上匿名 POST `/api/ph8/videos` 返回 403 JSON；`/api/agnes/status` 401 正常；前端 `index-IDCuqo51.js` 已含提示文案。
- 备注：部署时曾误传本地新版 ph8.js（服务器缺 `ph8BillingService` 导致起不来），已从 `/root/kb_backup_videogate/ph8.js` 还原，改用独立中间件方案。

## 2026-11-30｜魔法学校图片/视频强制水印

- 模块：`backend/services/agnesService.js`、`backend/routes/agnes.js`、`services/geminiVideoService.ts`、`services/agnesProvider.ts`、`components/ConversationView.tsx`
- 变更：
  1. 试用生图在服务端用 jimp 叠加 LOGOkbitwater（右下角、宽 15%）后再返回 base64，前端无法绕过；兼容 jimp v0/v1 API。
  2. 新增 `/api/agnes/videos/proxy` 同域视频代理（仅允许 agnes-ai.space/com），魔法学校视频 URL 改走代理，解决上游无 CORS 导致前端 ffmpeg 加水印失败的问题。
  3. 魔法学校图片已由后端带水印，对话页跳过客户端二次叠加，避免双水印。
- 验证：`node --check` 通过、`npm run build` 通过；服务器 jimp 合成实测 OK（127×126 Logo，输出 1.2MB PNG）；接口 401/400 正常；dist 已部署 `index-ueA4I_Cs.js`。
- 备注：水印策略为“试用强制、付费可去”，付费通道未改动。

## 2026-11-30｜魔法学校政策样式适配明暗主题

- 模块：`components/MagicSchoolPolicy.tsx`
- 变更：额度行改为淡紫底胶囊，链接与强调色用 `color-mix` 随主题自动加深；弹窗底色改用 `--bg-card`，关闭/刷新按钮去掉白色 hover 改为透明度；遮罩与阴影减轻，亮色模式下文字不再发白。
- 验证：`npm run build` 通过；dist 已部署，入口 `assets/index-BXZwDnAq.js`，首页 200。

## 2026-11-30｜魔法学校政策与额度展示（侧栏）

- 模块：新增 `components/MagicSchoolPolicy.tsx`；`components/Layout.tsx`
- 变更：魔法学校开启后，开关下方常驻一行「今日剩余 X 张图 · Y 秒视频 + 查看规则」；点开为中英双语政策卡片，含免费试用、图片/视频额度、视频规格、每日重置、失败退回、额度用尽引导；额度读取现有 `/api/agnes/status`，未登录提示登录，支持手动刷新。
- 验证：`npm run build` 通过；dist 已部署，入口 `assets/index-CzeXDbqI.js`，首页 200。
- 备注：额度文案取服务端 `imageLimit/videoLimit`，改环境变量后无需改代码。

## 2026-11-30｜修复生图 400：参考图被 HTML 转义

- 模块：`services/geminiImageService.ts`、`backend/services/agnesService.js`
- 变更：日志显示参考图实际值为 `data:image&#x2F;jpeg;base64,...`（斜杠被转义成 `&#x2F;`），后端校验不通过直接 400。前后端均增加实体还原（`&#x2F;`/`&#47;`/`&quot;`/`&#x3D;`/`&amp;`），后端先还原再校验并返回还原后的数组；前端对本地图统一压成 data URL，转换失败的图跳过。
- 验证：`node --check`、`npm run build` 通过；后端与 dist 已部署，`kbitai-api` 在线，首页 200。
- 备注：纯本地图（data/blob/相对路径）不再直接上送，避免再次出现 400。

## 2026-11-30｜修复魔法学校生图不解析草图（图生图打通）

- 模块：`services/geminiImageService.ts`、`services/agnesProvider.ts`、`backend/routes/agnes.js`、`backend/services/agnesService.js`
- 变更：
  - 根因：魔法分支此前只传提示词，`baseRefs/slotARefs/slotBRefs` 全部被丢弃，后端也不接收 `images`，草图没有到达 Agnes。
  - 前端：合并并去重底图、A/B 槽参考图，最多 4 张，压缩到 1024px JPEG 后作为图生图输入；按画幅映射输出尺寸（1:1/4:3/3:4/16:9/9:16/3:2/2:3/21:9）。
  - Provider：`generateAgnesImage` 增加 `images?: string[]` 并透传。
  - 后端路由：`/api/agnes/images/generations` 透传 `images`；服务层按官方规范放入 `extra_body.image`，限制最多 4 张、仅 Data URI 或 http(s) 地址、总量≤30,000,000 字符。
- 验证：`node --check` 两端文件通过；`npm run build` 通过；已上传前端 dist 与后端两文件，`pm2 restart kbitai-api` 在线；`/api/agnes/status` 返回 401（未登录符合预期）；首页 200。
- 备注：备份在服务器 `/root/kb_backup_20261130_sketch/`。上传体积限制 Nginx 50M、Express 50mb，足够 4 张参考图。

## 2026-11-30｜修复线上 CORS 与视频接口 404

- 模块：Nginx 站点配置、后端视频路由与服务、数据库
- 变更：
  - `api.kbitai.com.cn.conf`、`www.kbitai.com.cn.conf` 的 `Access-Control-Allow-Headers` 增加 `x-session-token`，用宝塔 Nginx 重载生效。
  - 上传 `routes/videoTasks.js`、`videoProjects.js`、`videoAssets.js` 与 8 个 `services/video*.js`，`server.js` 挂载 `/api/ph8/video-tasks|video-projects|video-assets`（先于通用 `/api/ph8`）。
  - 建立 `kbit_video_tasks`、`kbit_video_projects`、`kbit_video_scenes`、`kbit_video_assets`、`kbit_video_scene_assets`，并补画布坐标列。
  - 因服务端后端目录没有 `backend/` 层级，`../../config/video_capabilities.json` 解析到 `/www/wwwroot/config/`，已补建该目录并放置配置文件。
- 验证：`/api/agnes/status`、`/api/ph8/video-projects`、`/api/ph8/video-tasks` 均返回 401 JSON；`/api/ph8/user-info` 返回 200；预检响应已包含 `x-session-token`。
- 备注：Nginx 配置备份在 `/root/kb_backup_nginx/`。

## 2026-11-30｜设置 Agnes 试用每日额度

- 模块：服务器 `/www/wwwroot/api.kbitai.com.cn/.env`
- 变更：`AGNES_TRIAL_DAILY_IMAGES=20`（每日 20 张）、`AGNES_TRIAL_DAILY_VIDEO_SECONDS=40`（每日 40 秒，约 8 条 5 秒视频）。
- 验证：`pm2 restart kbitai-api --update-env` 后进程在线，`/api/agnes/status` 返回 401 JSON（未登录）。
- 备注：额度按用户、按自然日重置；当日超额返回 429。

## 2026-11-30｜P4 部署：Agnes 试用通道上线

- 模块：后端 `routes/agnes.js`、`services/agnesService.js`、`services/agnesKeyPool.js`、`services/trialQuotaService.js`、`services/taskQueueService.js`、`server.js`、`.env`；前端 `dist`
- 变更：
  - 后端 5 个文件上传到 `/www/wwwroot/api.kbitai.com.cn`，`server.js` 增加 `/api/agnes` 挂载。
  - `.env` 追加 6 个 `AGNES_*` 变量，`AGNES_ENABLED=true`；4 个 Key 均为 51 位。
  - 新建 `kbit_trial_quotas` 表；`kbit_usage_logs.feature` 枚举补 `trial_image`、`trial_video`。
  - 前端 189 个资源上传到 `/www/wwwroot/kbitai.com.cn/aitools/architect/`，入口为 `assets/index-BxSV4lq2.js`。
  - 备份原文件于服务器 `/root/kb_backup_202611301523`。
- 验证：`/api/agnes/status` 返回 401 JSON（未登录，符合预期）；首页 200；pm2 在线。
- 备注：`AGNES_TRIAL_DAILY_IMAGES` 与 `AGNES_TRIAL_DAILY_VIDEO_SECONDS` 当前为 0（不限量），上线试运营后需按运营策略收紧。

## 2026-11-30｜魔法学校视频补齐首帧/尾帧入口与参数收敛

- 模块：`components/video/VideoControlsPanel.tsx`、`components/VideoGenerator.tsx`
- 变更：
  - 魔法学校开启后，参考图区改为“首帧 / 尾帧”两个明确槽位，可只传首帧，也可两张都传做过渡；上传框改为单图选择。
  - 解除原引擎“最多 1 张图”的限制，魔法模式下实际按 2 张处理并传给后端 keyframe。
  - 时长只给 4s / 5s（移除 Auto 与 10s）；分辨率锁定 720P 并标注固定值。
  - 已选参考帧时隐藏画幅选择，提示“画幅跟随参考帧”；镜头固定与种子在魔法模式下隐藏。
  - 关闭开关后所有原控件与参数立即恢复，互不影响。
- 验证：`npm run build` 通过（6.80s）。
- 备注：后端 keyframe 协议为 `first_frame` / `last_frame`（至少一张、不带 aspect_ratio），P1 已实现。

## 2026-11-30｜补齐画布组件的亮色样式

- 模块：`src/styles/videoWorkbenchTokens.css`
- 变更：
  - 覆盖画布卡片与节点的深色十六进制底（`#16181d`、`#1a2030`、`#1a1a2e`），亮色下统一为白底。
  - 补 `bg-white/5`、`/6`、`/8`、`/10` 这类无括号白色透明底的亮色映射。
  - 画布点阵由白点改为深色点，亮色下可见。
  - Magic 锁定行的紫色文字在亮色下加深，避免看不清。
- 验证：`npm run build` 通过（7.54s）。
- 备注：仍走作用域映射，未改动任何组件结构。

## 2026-11-30｜视频页适配亮色模式，Magic 文案统一

- 模块：`src/styles/videoWorkbenchTokens.css`、`components/Layout.tsx`、`components/video/VideoControlsPanel.tsx`
- 变更：
  - 视频工作台增加 `.light-mode` 令牌与工具类映射：画布、面板、浮层、文字、边框、输入占位全部由深色转亮色，避免亮色模式下整页发暗。
  - 侧栏开关高亮标签由 `Agnes` 改为 `Magic`；视频引擎锁定行去掉 Agnes 字样，只保留 `Magic · 720P · 4/5s`。
- 验证：`npm run build` 通过（6.51s）。
- 备注：亮色适配采用作用域内统一映射，个别深色自定义色块若仍偏暗，可单独点名再修。

## 2026-11-30｜画布切换可用性修复与 Magic 模型冻结显示

- 模块：`components/VideoWorkbench.tsx`、`components/video/VideoControlsPanel.tsx`、`components/VideoGenerator.tsx`、`App.tsx`
- 变更：
  - 画布按钮不再在无项目时“禁用得像坏了”：点击后自动展开左侧项目面板并提示“请先选择或新建项目”，有项目时正常切换。
  - 顶栏新增 3 秒临时提示位，用于说明画布无法打开的原因。
  - 魔法学校开启后，视频引擎选择冻结，不再显示 Seedance 下拉，改为锁定态 `Magic · Agnes · 720P · 4/5s`。
  - 顶部模型名在开关开启时统一显示 `Magic`。
- 验证：`npm run build` 通过（1827 模块，6.45s）。
- 备注：开关状态通过 `magicSchoolChannel` 订阅，切换后视频组件不重挂载。

## 2026-11-30｜清理未挂载的魔法学校弹窗与极简工作室

- 模块：`components/MagicSchool.tsx`、`components/video-studio/*`、`services/magicCanvasService.ts`、`components/VideoWorkbench.tsx`
- 变更：
  - 删除已不再挂载的魔法学校弹窗（11 个文件中的 1 个）与极简工作室整套组件、画布沉淀服务。
  - 移除 `VideoWorkbench` 为工作室跳转新增的 `initialView` 属性与副作用，恢复原组件接口。
  - 保留 `services/magicSchoolChannel.ts`、`agnesProvider.ts` 与注册表，开关与三链路切换不受影响。
- 验证：`npm run build` 通过（1827 模块，7.07s）。
- 备注：删除内容仍可从提交 `822ec9e` 回溯；后端上线（P4）尚未执行。

## 2026-11-30｜魔法学校改为全局开关，三链路静默切 Agnes

- 模块：`services/magicSchoolChannel.ts`（新增）、`components/Layout.tsx`、`App.tsx`、`services/chatService.ts`、`services/geminiImageService.ts`、`services/geminiVideoService.ts`
- 变更：
  - 侧栏“魔法学校”由按钮改为行内开关，开启高亮并显示 Agnes 标识；状态存 `magic-school-enabled`，刷新与跨标签页保持。
  - 移除魔法学校弹窗入口与视频页自动替换新工作室的逻辑，视频页固定使用原工作台，三个窗口不重挂载。
  - 对话：`sendChatMessage` / `sendChatMessageStream` 在开关开启时改调 `streamAgnesChat`，历史与回调不变。
  - 生图：`generateImage` 开关开启时改调 `generateAgnesImage`，返回同结构 `{ images, seeds }`；远程图转 dataURL，失败退回原地址。
  - 视频：`generateVideo` 开关开启时走 `createAgnesVideo` + 2 秒轮询，返回 `{ url, videoRef }`，进度回调沿用；超时/失败码与原链路一致。
  - 顶部模型名在开关开启时显示 `Agnes 3.0 · Trial`。
- 验证：`npm run build` 通过（1828 模块，6.67s，未使用的弹窗与工作室被 tree-shaking）。
- 备注：`MagicSchool.tsx` 与 `components/video-studio/*` 暂未挂载，文件保留待后续决定；Agnes 生图暂不携带参考图，视频首尾帧取前两张参考图。

## 2026-11-30｜画布沉淀、画布跳转与 Buffer 缺陷修复

- 模块：`services/magicCanvasService.ts`（新增）、`components/video-studio/*`、`components/VideoWorkbench.tsx`、`App.tsx`
- 变更：
  - 修复 `App.tsx` 初始化用 `Buffer.from(...).toString('base64')` 导致浏览器报 `Buffer is not defined`、用户等级与余额拿不到的问题，改为 `btoa(unescape(encodeURIComponent(...)))`。
  - 新增 `saveVideoToCanvas`：把工作室成片写入默认项目「魔法学校」，自动建项目/建分镜，params 带 mode、seconds、aspectRatio、url、videoId、channel。
  - 舞台成片操作区新增“存入画布”，保存中禁用并提示；成功/失败提示改为绿色/红色两种样式。
  - 顶栏新增“查看画布”：退出工作室并让 `VideoWorkbench` 直接打开画布视图（新增 `initialView` 属性，仅响应 nonce 变化）。
- 验证：`npm run build` 通过（1838 模块，6.45s）。
- 备注：线上 `/api/agnes/status` 仍为 404（curl 实测），魔法学校与工作室生成需等后端上线；`/api/ph8/*` 正常，画布沉淀可用。

## 2026-11-30｜P3：任务续跑、快捷键、错误文案与移动端收口

- 模块：`components/video-studio/*`（6 个文件）
- 变更：
  - 任务续跑：`useVideoTask` 抽出 `pollTask`；挂载时恢复上次结果，若为排队/生成中则自动继续轮询，实现“切页/刷新不中断”。
  - 取消语义明确：取消后任务标记为 idle 并写回历史，避免下次进入被误续跑。
  - 新增 `errorCode` 字段，失败原因不再只存中文原文；`describeStudioError` 按错误码输出中英双语可操作提示（队列满、限流、超时、登录失效、缺帧等）。
  - 空态示例文案改为按钮，点击一键填入提示词。
  - 快捷键：⌘/Ctrl + Enter 生成，Esc 收起菜单（抽屉原本已支持 Esc）。
  - 移动端收口：≤640px 时输入框 16px 防缩放、顶栏与输入坞收紧、胶片缩略图 84×50。
- 验证：`npm run build` 通过（1837 模块，7.63s）。
- 备注：P3 未提交后端改动；灰度仍为本地开关 `magic-school-video-ui`，截图走查与真机验证待部署后进行。

## 2026-11-30｜P2：视频工作室三区重构 + Agnes 通道接入

- 模块：`components/video-studio/*`（新增 8 个文件）、`App.tsx`、`components/MagicSchool.tsx`、`README.md`
- 变更：
  - 新增 `VideoStudio`：顶栏 + 单主舞台 + 底部输入坞 + 胶片条，生成按钮唯一，参数改为右侧抽屉（移动端底部抽屉）。
  - 新增 `ParamsDrawer`：模型规格行、文生视频/首尾帧分段切换、画幅与时长 chips；首尾帧模式隐藏画幅并提示画幅跟随图片。
  - 新增 `useVideoTask`：创建 → 2 秒轮询 → 完成/失败/超时，历史 12 条落 `localStorage`；单次轮询失败继续重试。
  - 新增 `useVideoDraft`：记住提示词、模式、画幅、时长与首尾帧。
  - `App.tsx` 增加灰度开关 `magic-school-video-ui`：开启时视频页渲染 `VideoStudio`，关闭回原 `VideoWorkbench`，旧 UI 完整保留。
  - `MagicSchool` 视频页签新增“进入视频工作室 / Open Video Studio”，点击写入开关并跳转视频页。
  - README 模块说明补充视频工作室。
- 验证：`npm run build` 通过（1837 模块，6.42s）；旧工作台代码零改动。
- 备注：工作室依赖后端 `/api/agnes/status`，未部署前会提示登录或额度不可用；水印与画布沉淀未纳入 P2。

## 2026-11-30｜P1-1～P1-3：模型注册表、Provider 适配层、对话流式与首尾帧

- 模块：`config/models.registry.ts`（新增）、`services/agnesProvider.ts`（新增）、`services/apiService.ts`、`services/chatService.ts`、`services/geminiCore.ts`、`backend/services/agnesService.js`、`backend/routes/agnes.js`
- 变更：
  - P1-1 新增统一模型注册表，集中 `KBIT_MODEL_MAPPING` 与魔法学校模型能力；三个服务删除本地重复映射，改为引用注册表。
  - P1-2 新增前端 Provider 适配层：状态、文生图、视频创建/轮询、流式对话统一入口；统一 `AgnesError` 错误码解析，Key 不在前端出现。
  - P1-3 后端新增 `POST /api/agnes/chat/completions`（SSE，`data: {delta}` + `[DONE]`）；上游不支持流式时自动降级非流式；客户端断开即中止上游请求。
  - P1-3 视频创建支持 `mode=text|keyframe`；keyframe 传 `first_frame` / `last_frame`（至少一张），不传 `aspect_ratio`；`/status` 补充 `chatModels`、`defaultChatModel`、`videoModes`。
  - 修复：`mapUpstreamError` 原以 `status && code` 判断业务错误，axios 1.x 自带这两个字段导致错误未映射（队列满显示 ERR_BAD_RESPONSE）；改为 `isAgnesError` 标记判断。
- 验证：
  - 对话流式实测通过：`agnes-3.0-flash` 返回 18 段增量、3.25s，内容正常。
  - keyframe 实测通过参数校验（进入上游队列，返回 `video_queue_full`，已正确映射为 `AGNES_VIDEO_QUEUE_FULL`）。
  - `node --check` 三个后端文件通过；`npm run build` 通过（1827 模块，6.59s）。
- 备注：Provider 尚未接入魔法学校 UI（P2 视频重构时接入）；后端未部署，服务器 `.env` 需 `AGNES_ENABLED=true`。

## 2026-11-30｜魔法学校方案 V1.2 审批通过，确认 D1–D4 决策

- 模块：`DOCS/魔法学校功能优化方案.md`
- 变更：
  - 文档状态由“待审批”更新为“已审批通过（2026-11-30），可启动 P1”。
  - 6.1 由待确认决策改为已确认结论：D1 应用内模式切换、D2 文生视频 + 首尾帧、D3 按日额度（图片按张/视频按秒）、D4 画布保留但降级。
  - D2 扩展带来的范围变化：视频接口 Body 增加 `mode: text|keyframe` 与 `firstFrame`/`lastFrame`（keyframe 需首尾帧同时提供）；能力矩阵“图片输入”改为“首尾帧（待 P1 实测）”；模型映射参数改为 `mode=text/keyframe`。
  - 补充 D2 落地约束：P1 必须先实测 keyframe 连通性，失败则本期回落 text 模式，不影响其余开发。
- 验证：文档结构完整，五部分（现状/目标/实施/验收/排期）齐备；已提交 `fe30eb3`。
- 备注：Gitee 与 GitHub 均已推送成功；尚未开始 P1 代码改动。

## 2026-11-30｜魔法学校新增 Agnes 视频试用

- 模块：`backend/services/agnesService.js`、`backend/services/trialQuotaService.js`、`backend/services/taskQueueService.js`、`backend/routes/agnes.js`、`components/MagicSchool.tsx`
- 变更：
  - 新增 `POST /api/agnes/videos` 与 `GET /api/agnes/videos/:videoId`，仅开放 `agnes-video-2.5-flash`，固定 720P、4/5 秒、text 模式。
  - 试用额度按秒累加，创建失败自动退回；视频创建走独立单并发队列，队列满返回 `AGNES_VIDEO_QUEUE_FULL` 并退避重试。
  - 状态接口补充视频模型、时长、画幅和视频队列信息。
  - 魔法学校面板新增“图片 / 视频”页签：视频支持画幅与时长选择、2 秒轮询进度、完成后播放/下载，中英双语。
- 验证：参数实测已进入上游视频队列（返回 `video_queue_full`，未报参数错误）；`npm run build` 通过（1826 模块，7.53s）。
- 备注：免费视频队列容量紧张，提示用户稍后重试；未部署。

## 2026-11-30｜取消内测门槛，开放直接注册与魔法学校入口

- 模块：`backend/controllers/authController.js`、`backend/server.js`、`backend/routes/invite.js`、`components/InviteVerify.tsx`、`components/MagicSchool.tsx`、`components/Layout.tsx`、`App.tsx`、`components/SettingsPanel.tsx`、`components/PasswordReset.tsx`、主站 `index.html`、`index01.html`、`aitools/index.html`
- 变更：
  - 新增 `POST /api/auth/register`：无需邀请码，权益与内测注册一致（beta 等级、每日 200 积分、赠送 1000 积分、10 天有效期）。
  - 注册页改为首屏直接注册；促销链接 `?invite=CODE` / `?code=CODE` 仍走邀请码注册；登录页保留。
  - 修复邀请码注册响应的未定义变量报错，去掉与赠送积分重复的充值调用，积分日志类型改为 `bonus`。
  - 侧栏新增“魔法学校”入口与图片试用面板：读取 `/api/agnes/status`，调用 `/api/agnes/images/generations`，支持模型、尺寸、数量与额度展示，中英双语。
  - 主站三处“内测中/Beta”改为“已上线/Live”，CTA 链接统一到 `/aitools/architect/`。
- 验证：`npm run build` 通过（1826 模块，7.51s）。
- 备注：线上需在服务器 `.env` 设置 `AGNES_ENABLED=true` 并重启 `kbitai-api`，魔法学校入口才可生成；未部署。

## 2026-11-30｜Agnes 学习试用通道（图片）

- 模块：`backend/services/agnesService.js`、`backend/services/trialQuotaService.js`、`backend/routes/agnes.js`、`backend/server.js`、`database/agnes_trial.sql`
- 变更：新增 Agnes 图片试用接口 `/api/agnes/images/generations` 和状态接口 `/api/agnes/status`；新增每日额度表 `kbit_trial_quotas`；试用调用写入 `trial_image` 用量，费用 0；功能开关 `AGNES_ENABLED` 默认关闭。
- 验证：Agnes 图片实测成功（约 11.2 秒，返回 URL）；参数校验通过；无登录返回 401；伪造 session 因本地数据库未启动返回 503。
- 备注：本地 MySQL 未启动，额度与完整路由联调待服务器环境；`server.js` 本地启动受原有缺失依赖 `jimp` 影响，与本次改动无关；视频通道因 `503 video_queue_full` 暂不接入。

## 2026-11-30｜本地环境修复与 T1 端到端联调

- 模块：`database/schema.sql`、`database/agnes_trial.sql`、本地 MySQL（WSL2 Ubuntu-22.04）
- 变更：
  - `kbit_usage_logs.feature` 枚举新增 `trial_image`、`trial_video`，同步更新 `schema.sql` 与 Agnes 迁移脚本，避免试用用量写入被截断。
  - 本地库补执行 `database/add_nickname_email_to_usage.sql`（`user_nickname`、`user_email`）。
- 验证：
  - Windows 侧 `127.0.0.1:3306` 可连，`.env` 账号连通，15 张表。
  - `/api/agnes/status` 200；首张图片 200（约 11 秒）；额度耗尽后 429；`kbit_trial_quotas.image_count` 正确累加。
  - `kbit_usage_logs` 已写入 `feature=trial_image`、`channel_id=agnes`、`points_cost=0`、`status=success`。
  - `jimp` 依赖确认可加载。
- 备注：WSL2 无前台进程会自动关机导致 MySQL 停止，已注册 Windows 登录自启任务 `KbitMySQLKeepAlive`（`conhost --headless` 拉起 `wsl ... sleep infinity`）常驻。本地库缺 `monitoring_logs`、`system_metrics` 两张监控表，仅产生告警日志，不影响业务。

## 2026-11-30｜魔法学校取消每日额度限制

- 模块：`backend/services/trialQuotaService.js`、`backend/.env.example`、`DOCS/视频功能升级改造计划.md`
- 变更：`AGNES_TRIAL_DAILY_IMAGES` / `AGNES_TRIAL_DAILY_VIDEO_SECONDS` 改为 `0 = 不限额度`（默认 0）；不限额度时只累加 `kbit_trial_quotas` 用量用于统计，不再做上限校验；状态接口返回 `imageUnlimited: true`、`imageLimit: null`。需要收紧时把环境变量改成正数即可恢复每日上限。
- 验证：`/api/agnes/status` 返回 `imageUnlimited=true`；连续两次生图均 200（此前超额会 429），`image_count` 正常累加。
- 备注：不限额度后仍受上游免费 Key 的 RPM 限制，触发 429 时按既有 `AGNES_RATE_LIMITED` 提示退避重试。

## 2026-11-30｜生图接口并发排队与节流

- 模块：`backend/services/taskQueueService.js`（新增）、`backend/routes/agnes.js`、`backend/.env.example`、`DOCS/视频功能升级改造计划.md`
- 变更：新增进程内 FIFO 队列，支持并发上限、最小发起间隔、队列上限、排队超时，以及上游 429/繁忙的指数退避重试；`/api/agnes/images/generations` 改为排队执行，额度在真正开始生成时才占用，队列满或超时不会消耗次数；`/api/agnes/status` 返回队列运行状态。默认并发 2、间隔 1.5 秒、队列 50、排队超时 120 秒、重试 2 次，均可用 `AGNES_IMAGE_*` 环境变量调整。
- 验证：队列单元测试通过（并发峰值 2、队列满 `QUEUE_FULL`、排队超时 `QUEUE_TIMEOUT` 约 1 秒、限流重试成功）；真实链路状态接口返回队列信息，生图 200（约 10.7 秒）。
- 备注：队列为进程内实现，PM2 多实例部署时各实例独立计数；如需全局并发控制，后续可改为 Redis 队列。

## 2026-11-30｜Agnes 多 Key 池

- 模块：`backend/services/agnesKeyPool.js`（新增）、`backend/services/agnesService.js`、`backend/routes/agnes.js`、`backend/.env.example`、`DOCS/视频功能升级改造计划.md`
- 变更：新增 Key 池，`AGNES_API_KEYS` 逗号分隔（留空回退 `AGNES_API_KEY`）；按在途请求最少轮询；429 指数冷却（默认 60 秒起、最高 10 分钟）并自动换 Key 重试；401/403 摘除失效 Key；全部冷却时快速返回 `AGNES_BUSY`（503，带 `retryAfterSec`）。`/api/agnes/status` 增加 `keys` 统计（仅数量与脱敏信息）。
- 验证：离线测试通过（3 Key 轮询 1→2→3、429 后换 Key、401 摘除、冷却到期恢复、全冷却 `AGNES_BUSY` 0 秒返回）；真实单 Key 回归 `/status` 200、生图 200（约 10.7 秒）。
- 备注：同一账号多 Key 的 RPM 通常不叠加，跨账号 Key 才能提升吞吐；`AGNES_KEY_*` 可调冷却与等待参数。

## 2026-11-30｜P0 4.1 视频模型能力单一事实来源

- 模块：`config/video_capabilities.json`（新增）、`services/videoCapabilities.ts`（新增）、`backend/services/videoCapabilities.js`（新增）、`services/geminiService.ts`、`backend/routes/ph8.js`
- 变更：把各视频模型的比例、时长、分辨率、素材上限、功能开关和计费估算集中到一份 JSON；前端控件与请求构造、后端校验共用同一份定义。删除 `getVideoModelCapabilities` 中重复的硬编码能力表，以及请求构造里 `ratio === '9:16' ? ... : '16:9'` 的静默改写，改为按配置校验，不支持时返回 `VIDEO_RATIO_UNSUPPORTED` 等明确错误。后端在 POST `/videos` 转发前再次校验，防止绕过前端。
- 验证：`npm run build` 通过；`npm run lint` 仅剩未跟踪的嵌套目录 `architect/backend/debug_ph8_server.js` 既有报错；后端单元校验：`doubao-seedance-2-0 + 4:3` 返回 `VIDEO_RATIO_UNSUPPORTED`，合法参数返回 null。
- 备注：`multi_image` 与 `reference_video` 仍标为 false，上游真实协议未确认前不伪造多图/参考视频；界面仍保留上传入口，但只提交模型支持数量的首图。收紧上传入口属于 UI 变更，待评审。配置中的 SeeDance 远端模型 ID 与当前 `gateway_config.json` 一致。

## 2026-11-30｜P0 4.4 视频按任务幂等结算

- 模块：`backend/services/ph8TokenService.js`、`backend/routes/ph8.js`、`database/video_p0_settlement.sql`（新增）、`database/schema.sql`
- 变更：创建阶段先按估算扣费，成功后把“已扣金额”回写到使用日志；完成阶段不再全额重复扣费，改为 `delta = 实际 - 已扣`，正数补扣、负数退款、零不动作。结算通过 `settled_at` 幂等标记和 `SELECT ... FOR UPDATE` 保证同一任务只结算一次；日志、余额变动在同一事务内提交。新增 `refundBalanceOn`（先冲回当日额度，再回补总积分）、`settleVideoUsage`、`markVideoCharged`。
- 验证：本地测试三次结算：已扣 0.2/实际 0.35 → 补扣 0.15；重复相同请求 → `already_settled` 余额不变；已扣 0.3/实际 0.1 → 退款 0.2；相等 → 无变动。日志 `settlement_status` 分别为 `settled_topup` / `settled_refund` / `settled_no_change`。
- 备注：本地 `kbit_users` 缺少代码依赖的 `total_points`、`daily_quota`、`daily_used`、`daily_reset_at`、`total_earned` 字段，已按生产口径本地补齐以便联调（未改仓库脚本）；生产上线前需确认这些字段存在后再执行 `database/video_p0_settlement.sql`。

## 2026-11-30｜P0 4.5 收紧下载身份、额度与水印

- 模块：`backend/routes/usage.js`、`components/VideoGenerator.tsx`、`database/video_p0_settlement.sql`
- 变更：下载权限接口只接受服务端解析的 Session，删除请求体 `userId` 兜底；无有效 Session 返回 401。下载审计改用独立 `video_download` 类型，不再和 `video_gen` 混算；前端移除“后端校验失败就本地放行”的降级分支。水印处理失败时明确提示并终止，不再回退下载原片。
- 验证：无 Session、仅伪造请求体 `userId=1` 均返回 401；携带测试用户 Session 返回 `allowed: true`，写入 `feature=video_download` 记录（测试记录已清理）。
- 备注：Session 仍是前端 localStorage 的 base64 结构，本次只做到“只信服务端解析结果、不接受请求体身份”。更强的防伪需后端签发并校验 JWT，涉及登录链路改造，留待后续专项。

## 2026-11-30｜P0 4.3 任务状态与“停止等待”语义

- 模块：`services/geminiService.ts`、`components/VideoGenerator.tsx`
- 变更：
  - 新增 `VideoTaskError`，上游 `failed` 与轮询超时属于终态，不再被轮询内部的通用 `catch` 当成“继续重试”，避免失败任务一直显示生成中。
  - 超时错误保留任务 ID（`taskId`）与错误码 `VIDEO_TASK_TIMEOUT`，文案改为“结果暂未确定”，不再直接判定上游失败。
  - 用户中止时统一抛出 `AbortError` + `VIDEO_STOPPED`，界面不再误报“视频生成失败”。
  - 生成按钮文案由“取消生成”改为“停止等待”（仅文字，无布局变化），符合上游不支持取消的真实能力。
  - 结果未知时把任务 ID 写入 `ARCHITECT_VIDEO_PENDING_TASK`，为 P1-A 历史恢复预留入口。
- 验证：`npm run build` 通过；两处视频网关轮询分支都已修正终态穿透逻辑。
- 备注：上游没有取消接口，P0 只做到“停止本地等待”，不会宣称任务已取消；真正的任务恢复仍依赖 P1-A 服务端任务台账。

## 2026-11-30｜P0 4.6 拆分：下载策略独立成模块

- 模块：`services/videoDownloadPolicy.ts`（新增）、`components/VideoGenerator.tsx`
- 变更：把下载额度计算、当日次数读写、无水印下载授权请求从组件中抽出，组件只保留界面反馈；顺带删除组件内失效的本地降级分支。
- 验证：`npm run build` 通过。
- 备注：`VideoGenerator.tsx` 仍约 1078 行，超过 800 行阈值。完整拆分需要把生成流程抽成任务 Hook、把视图拆成子组件，属于 JSX 结构调整，按项目规则需单独评审并做页面回归后再继续。

## 2026-11-30｜P0 4.6 拆分：生成任务 Hook

- 模块：`hooks/useVideoGenerationTask.ts`（新增）、`components/VideoGenerator.tsx`
- 变更：把提交、进度文案、停止等待、水印调度、错误提示、任务 ID 留存、费用日志查询整体搬到 `useVideoGenerationTask`；组件只保留结果落库、`setVideoUrl`/`setLastVideoRef`、`onVideoGenerated` 回写和本地状态保存。JSX、样式、文案与状态名均未改动。
- 验证：`npm run build` 通过（1792 modules，产物正常）；`VideoGenerator.tsx` 由 1078 行降到 955 行，Hook 163 行。
- 备注：剩余体积主要来自上传/参数/预览等 JSX。按确认的方案，本批只拆逻辑 Hook，视图子组件拆分留待后续单独评审，避免改动 DOM 结构。




## 2026-11-30｜P0 4.6 拆分：下载与视频恢复服务

- 模块：`services/videoDownloadManager.ts`（新增）、`services/videoRestoreService.ts`（新增）、`components/VideoGenerator.tsx`
- 变更：把下载（无水印授权、带水印下载、水印失败不回退原片、多语言确认文案）抽到 `videoDownloadManager`；把“用任务 ID 换回视频地址”抽到 `videoRestoreService`。组件只保留按钮事件与提示状态，界面与文案未改动。
- 验证：`npm run build` 通过；组件由 955 行降到 840 行。
- 备注：水印失败时仍提示“无法生成无水印版本”，不会偷偷给出原片，避免绕过水印。

## 2026-11-30｜P0 4.6 拆分：工作台存储、时长推算与资源预加载

- 模块：`services/videoWorkbenchStorage.ts`（新增）、`services/videoDurationUtils.ts`（新增）、`services/videoPreloadService.ts`（新增）、`components/VideoGenerator.tsx`
- 变更：
  - 工作台快照的读取、blob 失效清理、待恢复标记、300ms 防抖写入抽到 `videoWorkbenchStorage`，组件只把结果写进 state。
  - 时长文案解析与“自动时长”推算抽到 `videoDurationUtils`。
  - FFmpeg/Logo 延时预加载抽到 `videoPreloadService`，仍保持动态 import，避免 WASM 加载失败拖垮组件。
- 验证：`npm run build` 通过（1797 modules，水印服务仍为独立 chunk）；`VideoGenerator.tsx` 840 行降到 791 行，低于 800 行阈值，JSX、样式、文案与状态名均未改动。
- 备注：视图子组件拆分仍未执行（按已确认方案留待单独评审）；P0 4.2 多图/参考视频仍等待上游协议确认。

## 2026-11-30｜P1-A 服务端视频任务台账

- 模块：`database/video_tasks_p1a.sql`（新增）、`database/schema.sql`、`backend/services/videoTaskService.js`（新增）、`backend/routes/videoTasks.js`（新增）、`backend/server.js`、`backend/routes/ph8.js`
- 变更：
  - 新增 `kbit_video_tasks` 台账表：内部任务 ID、用户、客户端请求 ID、上游任务 ID、模型、参数摘要、素材数量、状态、进度、错误码、结果地址、费用与结算状态、时间与版本号；上游任务 ID 唯一，`(user_id, client_request_id)` 唯一防重复提交。
  - 新增任务服务：创建（幂等）、回写上游 ID、挂接使用日志、按上游 ID 更新状态/结果、结算回写、按用户查询列表与详情。
  - 新增只读接口 `GET /api/ph8/video-tasks`、`GET /api/ph8/video-tasks/:taskId`，身份只从 `x-session-token` 解析，无身份 401，跨用户查不到数据；路由挂载在通用 `/api/ph8` 之前，避免被 `/videos/:id` 抢占。
  - 现有视频链路接入台账：POST 创建成功后写入任务并记录上游 ID；GET 轮询同步排队/进行中/成功/失败状态与结果地址；结算完成后回写实际费用与结算状态。台账写入失败只告警，不影响原有生成与计费。
- 验证：本地 MySQL 建表成功；服务层测试通过（创建、同客户端请求 ID 复用同一任务、状态 42%→成功、结果地址与费用回写、跨用户查询为空、列表正常）；接口烟测通过（无 Session 401、有效 Session 200、不存在任务 404）。
- 备注：前端尚未接入新接口（按“先做纯后端”执行），刷新恢复仍走原 localStorage 方案；P1-A 前端任务列表与恢复需单独做 UI 评审。Session 仍为前端 base64 结构，本次只保证“只信服务端解析结果”，签名校验留待登录链路专项。

## 2026-11-30｜P1-A 前端视频任务列表与断页恢复

- 模块：`services/videoTaskApi.ts`（新增）、`hooks/useVideoTaskList.ts`（新增）、`components/VideoTaskList.tsx`（新增）、`components/VideoGenerator.tsx`、`services/geminiService.ts`、`vite.config.ts`
- 变更：
  - 新增任务 API：列表 `/api/ph8/video-tasks`、详情 `/{taskId}`、上游探活 `/api/ph8/openai/v1/videos/{id}`；身份用 `x-session-token`，地址与 `videoRestoreService` 一致（dev 走 `/aitools/architect`，生产走同域）。
  - 新增 `useVideoTaskList`：首次加载任务列表；对未结束任务每 8 秒“先探活上游→再读台账”，断网静默重试；任务成功回调一次用于恢复；首次加载若当前无视频且近 30 分钟有已完成任务则自动恢复。
  - 新增 `VideoTaskList` 折叠区块，放在 Review 确认的“生成面板底部”，默认收起，不改变现有按钮/参数布局；含状态徽标、进度条、失败原因、手动刷新与恢复按钮，中英双语。
  - 生成请求补 `client_request_id`（`generateVideo` 每次调用生成一次，覆盖内部重试），后端按「用户 + ID」幂等，避免网络重试重复建任务。
  - `VideoGenerator` 接入恢复回调：优先用 `videoRef`/`upstreamTaskId` 重新取流，失败回退 `resultUrl`；正在生成时不打断当前任务。
  - `vite.config.ts` 增加 `/aitools/architect/api/ph8/video-tasks` 专用代理指向 `api.kbitai.com.cn`，排在通用 `/api/ph8` 之前，避免被 wellai 通配捕获。
- 验证：`npm run build` 通过（1800 模块，仅原有大 chunk 提示）；未部署。
- 备注：后端路由与建表脚本尚未上线，生产环境需先部署后端并执行 `database/video_tasks_p1a.sql`，前端任务列表才会返回数据；未部署时列表自动降级为空并提示“暂不可用”，不影响生成主流程。

## 2026-11-30｜P1-B 数据与后端（项目 / 分镜 / 可复用资产）

- 模块：`database/video_projects_p1b.sql`（新增）、`database/schema.sql`、`backend/services/videoWorkbenchUtils.js`、`videoProjectService.js`、`videoSceneService.js`、`videoAssetService.js`、`backend/routes/videoProjects.js`、`videoAssets.js`、`backend/server.js`、`vite.config.ts`
- 变更：
  - 新增 4 张表：`kbit_video_projects`（项目）、`kbit_video_scenes`（分镜）、`kbit_video_assets`（可复用资产，软删除）、`kbit_video_scene_assets`（分镜引用资产关系）。主键用 BIGINT，与任务台账既有 `project_id/storyboard_id` 类型对齐；资产只存存储引用，拒绝 Base64。
  - 新增服务层：项目 CRUD/归档、分镜 CRUD/重排（版本号自增）、资产登记/更新/软删除/引用与取消引用；所有读写都带 `user_id` 条件，跨用户访问返回 404。
  - 新增路由：`/api/ph8/video-projects`（含 `/:projectId/scenes`、`/scenes/reorder`）、`/api/ph8/video-assets`（含 `/scene/:sceneId`、`/:assetId/link`）；身份复用 P1-A 的 Session 解析，挂在通用 `/api/ph8` 之前。
  - `vite.config.ts` 增加 `video-projects`、`video-assets` 开发代理，指向 `api.kbitai.com.cn`。
  - 本轮不动 UI（按评审结论，前端后续采用三栏布局）。
- 验证：`node --check` 全部通过；本地 MySQL 冒烟测试全部通过（建表、项目隔离、分镜自动排序/重排/版本号、资产 Base64 拦截、引用关系、软删除可追踪、删除分镜）；`npm run build` 通过。
- 备注：生产需部署后端并执行 `database/video_projects_p1b.sql`；本轮未部署。

## 2026-11-30｜P1-B 前端三栏工作台（项目/分镜、资产）

- 模块：`services/videoWorkbenchApi.ts`（新增）、`components/ProjectScenePanel.tsx`（新增）、`components/AssetPanel.tsx`（新增）、`components/VideoWorkbench.tsx`（新增）、`components/VideoGenerator.tsx`、`services/videoTaskApi.ts`、`App.tsx`
- 变更：
  - 新增工作台 API 客户端：项目/分镜 CRUD、分镜重排、资产登记/软删除/关联与取消关联，统一用 `x-session-token`。
  - 新增三栏布局 `VideoWorkbench`：左侧项目/分镜（浏览、新建、上下移、删除、点击分镜应用提示词），中间保持原 `VideoGenerator` 不变，右侧资产库（按 URL 登记、关联到选中分镜、取消关联、删除）。小屏隐藏左右栏，主面板全宽，保持原行为。
  - `VideoGenerator` 仅新增可选 `appliedPrompt` 属性与一个 effect，用于应用分镜提示词；不改内部布局与控件。
  - `videoTaskApi` 导出 `getApiBase`/`getSessionToken` 供工作台 API 复用。
  - `App.tsx` 的 video 标签页改为挂载 `VideoWorkbench`，`key={videoKey}` 改为 `resetKey`，重置时只重挂载生成面板。
- 验证：`npm run build` 通过（1804 模块，仅原有大 chunk 提示）；后端未上线时面板自动降级为空项目/空资产，不影响生成主流程。
- 备注：真实数据需先部署 P1-B 后端并执行建表脚本；本轮未部署。

## 2026-11-30｜P1-B 分镜保存当前生成参数

- 模块：`components/VideoGenerator.tsx`、`components/VideoWorkbench.tsx`、`components/ProjectScenePanel.tsx`
- 变更：
  - `VideoGenerator` 新增只读回调 `onDraftChange`，用 ref 持有回调，避免身份变化触发死循环；把当前提示词、模型与参数（比例/分辨率/时长/固定镜头/种子）同步给外层。
  - `VideoWorkbench` 用 `draftRef` 缓存最新草稿，并提供 `getDraft` 给左栏。
  - 左栏每个分镜悬停新增「保存当前参数」按钮，调用 `PATCH /scenes/:sceneId` 写入 prompt/model/params，并就地更新列表。
  - 不改现有布局与控件，仅在分镜行 hover 区增加一个图标按钮。
- 验证：`npm run build` 通过（1804 模块）。
- 备注：保存接口依赖 P1-B 后端与建表脚本上线；未上线时报错会在左栏底部提示。

## 2026-11-30｜P1-B 资产文件上传

- 模块：`backend/routes/upload.js`、`vite.config.ts`、`services/videoWorkbenchApi.ts`、`components/AssetPanel.tsx`
- 变更：
  - 后端新增 `POST /api/upload/asset` 与 `GET /api/upload/assets/:filename`，图片写入 `uploads/video-assets/` 持久子目录；原 `/api/upload/image` 的临时文件清理只扫描顶层目录，因此资产不会被 1 小时后删除。限制单张图片 ≤10MB，仍只接受 base64 图片。
  - `vite.config.ts` 增加 `/aitools/architect/api/upload` 开发代理，指向 `api.kbitai.com.cn`。
  - 前端新增 `uploadAssetImage(file)`：本地读为 data URL → 调上传接口 → 返回可直接使用的 URL。
  - 右侧资产栏标题行新增「上传图片」按钮（原「登记资产」保留）；上传成功后自动登记为 `reference_image`，若当前已选分镜则同时关联到该分镜。
- 验证：`node --check backend/routes/upload.js` 通过；`npm run build` 通过（1804 模块，仅原有大 chunk 提示）。
- 备注：上传接口需部署到 `api.kbitai.com.cn` 后生效；未部署时上传会在资产栏底部提示错误，不影响 URL 登记与既有功能。资产 URL 为绝对地址（`https://api.kbitai.com.cn/api/upload/assets/...`），可通过 `isSafeStorageRef` 校验。

## 2026-11-30｜P1-B 选中分镜与任务列表联动

- 模块：`components/VideoTaskList.tsx`、`components/VideoGenerator.tsx`、`components/VideoWorkbench.tsx`、`components/ProjectScenePanel.tsx`
- 变更：
  - 任务列表新增只读属性 `activeTaskId`：与当前选中分镜绑定的任务高亮并显示「当前分镜」徽标。
  - 任务列表新增 `onLinkToScene`：每行提供「关联到当前分镜」图标按钮，点击后把任务 ID 写入分镜（`PATCH /scenes/:sceneId` 的 `taskId` 字段，后端已支持），不自动改写，避免误绑。
  - `VideoWorkbench` 负责关联逻辑：写库成功后更新当前选中分镜，并递增 `refreshKey` 让左栏重新拉取分镜（保留选中项）。
  - `ProjectScenePanel` 新增 `refreshKey`，项目切换与外部刷新分开处理：只有切换项目才清空选中分镜。
- 验证：`npm run build` 通过（1804 模块，仅原有大 chunk 提示）。
- 备注：联动依赖 P1-B 后端与建表脚本上线；未上线时点击关联会在控制台提示失败，浏览与生成不受影响。关联动作由用户显式点击触发，不做“生成成功自动绑定”，避免恢复旧任务时覆盖当前分镜。

## 2026-11-30｜P1-B AI 导演（先计划后付费）

- 模块：`backend/services/videoPricing.js`（新增）、`backend/routes/ph8.js`、`backend/services/videoDirectorService.js`（新增）、`backend/routes/videoProjects.js`、`services/videoWorkbenchApi.ts`、`components/AIDirectorDialog.tsx`（新增）、`components/ProjectScenePanel.tsx`
- 变更：
  - 价格单一来源：把 `ph8.js` 内的 `PH8_MODEL_PRICING`、`calculateCostFromTokens`、`estimateCost` 原样抽到 `services/videoPricing.js`，`ph8.js` 改为 require 引用；计费行为与价格完全不变。
  - 新增 `videoDirectorService.planScenes()`：组装提示词 → 依次尝试 `gemini-2.5-flash`、`deepseek-chat`（可用者优先）→ 解析 JSON 数组 → 按 `config/video_capabilities.json` 校验并纠正引擎/比例/时长/分辨率 → 用 `videoPricing` 估算单镜头与总费用。全部模型失败时降级为规则拆分（按句/段切分大纲），返回 `degraded: true`。仅返回草案，不写库、不建任务、不扣视频费用。
  - `videoProjects.js` 新增 `POST /:projectId/plan-scenes`（`requireUser`，校验大纲非空、镜头数 1–12，缺省读项目大纲/风格）。
  - 前端 `videoWorkbenchApi` 新增 `planScenes()` 与 `PlannedScene`/`PlanScenesResult` 类型；`createScene` 支持 `estimatedCost` 透传。
  - 新增 `AIDirectorDialog`（约 520px 居中小窗）：填写大纲/风格/镜头数，生成草案后可逐条改提示词、删除、重新规划；底部显示「共 N 个镜头 · 预计总费用 X · 确认前不产生视频费用」；「保存为分镜」逐条调用现有创建分镜接口（状态 draft），不自动生成视频。
  - 左栏「项目 / 分镜」标题行新增「AI 导演」小按钮（与其他图标同尺寸），仅在选中项目时可用；不改其他布局与组件功能。
- 验证：`node --check` 通过（videoPricing / videoDirectorService / videoProjects / ph8）；`npm run build` 通过（1805 模块，仅原有大 chunk 提示）。
- 备注：真实规划需后端部署且配置 `PH8_API_KEY`；网关不可用时自动降级为规则拆分，界面仍可保存为分镜。本轮未部署。

## 2026-11-30｜P0 可靠性收尾（4.2 能力一致 + 4.6 拆分）

- 模块：`components/VideoGenerator.tsx`、`components/video/AssetSlot.tsx`（新增）、`components/video/VideoControlsPanel.tsx`（新增）、`components/video/VideoPreviewPanel.tsx`（新增）、`components/video/VideoWorkbenchHeader.tsx`（新增）
- 4.2 多图/参考视频与真实能力一致：
  - 按当前引擎 `resolveVideoCapability(remote_model)` 计算 `multiImageSupported / maxImages / referenceSupported`。
  - 图片位上限由固定 9 改为按能力（不支持多图时为 1），上传时按上限裁剪；新增一句说明「当前模型仅支持 1 张参考图」，不再出现“传了多张却只发第一张”的假象。
  - `features.reference_video=false` 时隐藏参考视频上传入口，改为一句「当前模型暂不支持参考视频」；`handleVideoUpload` 增加能力守卫。
  - `handleGenerate` 发送的素材统一改为 `effectiveAssets = assets.slice(0, maxImages)`，与界面所见一致。
- 4.6 拆分（纯视图抽取，DOM/样式/交互不变）：
  - `VideoGenerator.tsx` 由 852 行降至 489 行（≤500）。
  - 新增 `AssetSlot`（92）、`VideoControlsPanel`（341）、`VideoPreviewPanel`（172）、`VideoWorkbenchHeader`（约 37），均 ≤500。
- 顺带修复：`useVideoGenerationTask` 返回的 `setIsGenerating/setProgress/setStatusText` 原先未解构却被使用（运行时会 ReferenceError），已补入解构；`onBusyStateChange` 副作用移到 Hook 之后，避免提前引用 `isGenerating`。移除未使用的 `Ph8UsageService` 导入。
- 验证：`npm run build` 通过（1808 模块，仅原有大 chunk 提示）；`npx tsc --noEmit` 本次改动文件无新增类型错误（其余报错为 backend 的 debug_*.js，属既有）。
- 备注：4.4 幂等计费、4.5 下载身份/水印经审计已实现，本轮未改动；geminiService（2782 行）与 ph8.js（1746 行）的拆分留待下一批次。本轮未部署。

## 2026-11-30｜P0 4.6 拆分：geminiService 门面化

- 模块：`services/geminiService.ts`、`services/geminiCore.ts`（新增）、`services/geminiImageUtils.ts`（新增）、`services/geminiImagePrompt.ts`（新增）、`services/geminiImageService.ts`（新增）、`services/geminiVideoService.ts`（新增）、`services/geminiChatService.ts`（新增）
- 变更：
  - 把 2782 行的 `geminiService.ts` 按职责拆为：核心工具（用户/代理/重试/网关模式/模型映射/Token 回调/错误格式化）、图像工具（压缩/裁剪/水印）、图像提示词构建（放大/语义遮盖/供体受体/基因重组/常规/建筑渲染）、图像生成、视频生成、文本与结构化输出。
  - `geminiService.ts` 改为薄门面，仅聚合导出；`GeminiService` 方法名、参数、返回值以及 `DEFAULT_SYSTEM_PRESETS`、`MASTER_STYLES`、`getCurrentUserId`、`getProxiedUrl`、`getNextApiKey`、`ImageGenerationConfig`、`EnhancedPrompt`、`TokenUsage` 均保持原样，调用方无需改动。
  - 逻辑等价迁移：提示词、默认值、模型分流、重试与降级分支、日志文案均未改动；网关状态 `useThirdPartyGateway` 改为单一来源，供各子模块共享。
- 验证：`npm run build` 通过（1815 模块，仅原有大 chunk 提示）；`npx tsc --noEmit` 与 gemini 相关文件无任何报错（剩余 11 条均在 `architect/backend/debug_ph8_server.js`、`monitor_ph8.js`，属既有）。
- 行数：core 503、imageUtils 155、imagePrompt 522、imageService 605、videoService 600、chatService 516、门面 84，均 ≤800。
- 备注：本轮未部署；`backend/routes/ph8.js`（1746 行）的计费拆分留待后续单独批次。

## 2026-11-30｜P0 4.6 拆分：ph8.js 计费逻辑服务化

- 模块：`backend/routes/ph8.js`、`backend/services/ph8BillingService.js`（新增）、`backend/services/ph8ResponseBillingService.js`（新增）、`backend/services/ph8VideoBillingService.js`（新增）、`backend/services/ph8RequestContext.js`（新增）
- 变更：
  - 计费相关代码整体移出路由：用量解析、用户信息、余额预检、图像计费（`/images/generations` 与 `/v1/images/generations` 两个历史变体）、JSON/二进制响应记账、代理失败/超时记账。
  - 视频计费独立成模块：POST（任务创建）按估算 token 扣费并回写已扣金额 + 写任务台账；GET（轮询完成）按真实 usage 幂等结算（只补差额/退款）。
  - 路由公共上下文（日志、脱敏、认证放行、请求类型/模型推断、用户解析、HTML 解码、日志脱敏）抽到 `ph8RequestContext.js`。
  - `ph8.js` 由 1746 行降至 691 行，只保留路由编排；新模块 465 / 214 / 382 / 264 行，均 ≤500。
  - 计费口径、金额、错误码、事务与幂等语义保持不变；接口路径与响应结构不变；未改前端。
- 重要说明（历史行为保留）：通配路由的通用 JSON 分支原代码引用了未声明的 `totalTokens`，运行到 `recordUsage` 前必然抛 `ReferenceError`，该分支实际从未记账/扣费。本轮按“等价迁移”原则复刻该结果并加注释，未擅自修复；如需恢复该分支计费（会改变实际扣费），须单独评审。
- 验证：`node --check` 通过（ph8.js 及 4 个新服务）；`node -e require('./backend/routes/ph8.js')` 模块加载成功（仅因未加载 .env 出现既有的 DB 环境变量 FATAL 提示，不影响语法/引用校验）。
- 备注：本轮未部署，仅提交代码；部署时需同步上传 4 个新服务文件与 `routes/ph8.js`，并重启 `kbitai-api`。

## 2026-11-30｜修复 ph8 通配路由 JSON 记账的 totalTokens 未声明问题

- 模块：`backend/services/ph8ResponseBillingService.js`、`backend/routes/ph8.js`
- 变更：
  - `billJsonResponse()` 原引用未声明的 `totalTokens`，调用 `recordUsage` 前必抛 `ReferenceError`，导致通配路由 JSON 响应从未记账/扣费。现改为 `usage.totalTokens`，并补齐该分支完整逻辑（用户解析、费用兜底、扣费、API 日志）。
  - 视频 POST 计费完成后补 `return`，避免落入通用 JSON 记账造成重复记录（与原注释“不再走下面的通用JSON处理，避免重复记账”一致）。
- 影响：通配路由的 JSON 响应将恢复设计行为——按 PH8 返回费用或图像 token 估算正常写入用量并扣费。
- 验证：`node --check` 通过；`require('./backend/routes/ph8.js')` 加载成功；`ph8.js` 706 行、`ph8ResponseBillingService.js` 319 行。
- 备注：本轮未部署。

## 2026-11-30｜P2 轻量分镜画布（第一批）

- 模块：`components/VideoWorkbench.tsx`、`components/ProjectScenePanel.tsx`、`components/video/canvas/StoryboardCanvas.tsx`（新增）、`components/video/canvas/SceneNode.tsx`（新增）、`components/video/canvas/SceneLinkLayer.tsx`（新增）、`hooks/useSceneCanvasLayout.ts`（新增）、`services/videoCanvasStorage.ts`（新增）、`services/videoWorkbenchApi.ts`、`backend/services/videoSceneService.js`、`backend/routes/videoProjects.js`、`database/video_canvas_p2.sql`（新增）、`database/schema.sql`
- 变更：
  - 数据：分镜表新增 `canvas_x`/`canvas_y` 两列，空值表示按 `order_index` 自动排布；新增 `database/video_canvas_p2.sql` 增量脚本，`schema.sql` 同步。
  - 后端：分镜序列化补 `canvasX`/`canvasY`；新增 `updateScenePositions()` 与 `PATCH /:projectId/scenes/positions`，只写坐标、不递增 `version`，避免拖拽触发全量刷新；该路由注册在 `/:sceneId` 之前。
  - 前端：中栏顶部新增「生成 / 画布」切换，生成面板保持挂载（hidden）不丢状态；画布按 order_index 自动顺序连线，支持节点拖拽排布（800ms 防抖保存）、滚轮缩放、背景平移、缩放/平移按项目存 localStorage、点击选中（同步左侧高亮与右侧资产）、双击载入生成面板、失败/状态标签、删除二次确认。
  - 新增模块均 ≤500 行：StoryboardCanvas 约 340、SceneNode 约 120、SceneLinkLayer 约 48、useSceneCanvasLayout 约 52、videoCanvasStorage 约 44。
- 验证：`node --check` 后端两个文件通过；`npx tsc --noEmit` 新增/改动文件无报错（仅既有 `backend/debug_ph8_server.js`、`monitor_ph8.js` 报错）；`npm run build` 通过（1820 模块，仅原有大 chunk 提示）。
- 备注：第一批不做批量运行、自由连线、返修与成片，留待第二批评审；画布视图下底部任务列表随生成面板一并隐藏；本轮未部署，上线需执行 `video_canvas_p2.sql` 并上传前后端文件。

## 2026-11-30｜本地联调修复：视频接口代理与公共图片目录

- 模块：`vite.config.ts`
- 变更：
  - 开发代理 `/aitools/architect/api/ph8/video-tasks|video-projects|video-assets` 由生产 `https://api.kbitai.com.cn` 临时改为本地 `http://localhost:3001`（生产尚未部署这些路由，本地联调必须指向本地后端）；生产构建不受影响。
  - `publicDir` 与 `serve-public-dir` 插件路径由 `../public` 修正为 `../../public`（真实公共资源目录为 `kbitai_com_cn/public`，原路径不存在导致 Logo/图标 404）。
- 验证：经 3000 端口访问 `/aitools/architect/api/ph8/video-projects` 返回 401（已到本地后端，非 404）；`/public/archi01.png`、`/public/LOGOkbitwater.png` 均 200。
- 备注：本次仅开发环境配置，未改业务代码；上线时生产代理仍走 `api.kbitai.com.cn`，需在部署后把这三条代理目标还原。

## 2026-11-30｜修复 AI 导演弹窗无法输入文字

- 模块：`components/AIDirectorDialog.tsx`
- 现象：弹窗内输入框点击后无光标，鼠标显示画布抓手，双击会选中画布空状态文字「No scenes...」，即点击被画布层截获。
- 原因：弹窗渲染在工作台左栏内部，受左栏层叠上下文限制，画布层压在其上。
- 变更：弹窗改用 `createPortal` 挂载到 `document.body`，层级由 `z-50` 提至 `z-[120]`；DOM 结构与样式未变。
- 验证：Vite HMR 更新无报错；tsc 对该文件无新增错误。
- 备注：仅前端组件调整，未涉及业务逻辑。上线时随 dist 一并发布。

## 2026-11-30｜新增视频工作台接口自测脚本

- 模块：`backend/scripts/selftest_video_workbench.js`（新增，约 200 行）
- 用途：本地后端启动后一条命令自测，覆盖鉴权、项目/分镜 CRUD、排序、画布坐标保存与持久化、跨用户隔离、任务/资产接口冒烟、归档与数据清理。
- 运行：`cd backend && node scripts/selftest_video_workbench.js`；`TEST_WITH_PLAN=1` 可额外验证 AI 导演规划。
- 结果：22 项全部通过。其中 AI 导演返回 `degraded=true`，经实测网关返回 429 Insufficient balance（额度不足）与 404 model `deepseek-chat` 不存在，属账号/模型配置问题，非代码问题。
- 备注：脚本使用 `selftest-*` 虚拟用户，测试结束自动清理数据，不影响真实用户。

## 2026-11-30｜修复 AI 导演模型配置

- 模块：`backend/services/videoDirectorService.js`
- 问题：默认模型列表中的 `deepseek-chat` 在 wellai 网关上不存在（实测 404）。网关 `/v1/models` 中的正确名称为 `deepseek-v3.2` 等。
- 变更：默认模型列表改为 `gemini-2.5-flash,deepseek-v3.2`；降级日志补充最后失败原因。
- 实测：`gemini-2.5-flash` 与 `deepseek-v3.2` 均返回 429 Insufficient balance（账户额度不足），模型名已正确，剩余为账号余额问题，需充值或更换可用密钥。
- 验证：自测脚本 22 项全部通过（AI 导演为规则拆分兜底，属预期）。
- 备注：若服务器 `.env` 设置了 `PH8_PLAN_MODELS`，需同步改为有效模型名，否则会覆盖默认值。

## 2026-11-30｜AI 导演改用 Agnes 文本模型（优先通道）

- 模块：`backend/services/videoDirectorService.js`、`vite.config.ts`、`backend/scripts/selftest_video_workbench.js`
- 变更：
  - 新增 Agnes `chat/completions` 调用（OpenAI 兼容），复用现有 Agnes Key 池（429 冷却换 Key、401/403 摘除），默认模型 `agnes-3.0-flash`，可用 `AGNES_PLAN_MODELS` 覆盖。
  - 规划模型优先级：Agnes 文本模型 → wellai 网关（gemini-2.5-flash、deepseek-v3.2）→ 规则拆分兜底。
  - Agnes 超时默认 90s（`AGNES_PLAN_TIMEOUT_MS`），超时自动重试一次；单次输出上限 2500 tokens（`AGNES_PLAN_MAX_TOKENS`）。
  - 开发代理 `/api/ph8/video-projects` 超时由 30s 提升至 120s，容纳规划耗时。
  - 自测脚本打印实际使用模型名。
- 实测：连续两次自测 22 项全通过，AI 导演 `model=agnes-3.0-flash, degraded=false`；此前偶发 45s 超时已由 90s 超时+重试覆盖。
- 备注：生产部署时需确认服务器 `.env` 存在 `AGNES_API_KEYS`，并保证 Nginx 对规划接口的读超时不低于 120s。

## 2026-11-30｜视频工作台 P0：布局骨架与设计令牌

- 模块：`components/VideoWorkbench.tsx`、`components/video/canvas/StoryboardCanvas.tsx`、`src/styles/videoWorkbenchTokens.css`（新增）
- 变更：
  - VideoWorkbench 改为「顶栏 + 主工作区 + 可折叠浮动面板」骨架：顶栏承载视图切换与面板开关；左大纲、右资产改为浮层，不再占画布宽度；面板开关状态本地记忆（video-ui-panels-v1）。
  - 生成面板保持常驻挂载，桌面端按面板开关动态留白，避免浮层遮挡。
  - StoryboardCanvas 新增 `fill` 属性，画布在画布视图下满高显示；默认仍为 560px 卡片形态，原调用方不受影响。
  - 新增作用域设计令牌（.video-workbench），统一画布、面板、描边、文字层级等颜色与圆角。
- 验证：`tsc --noEmit` 改动文件零报错；`npm run build` 通过。
- 备注：P0 仅调整布局与样式，未改动接口、计费、生成逻辑；小屏面板以遮罩抽屉呈现，Escape 关闭等交互留待 P1。

## 2026-11-30｜视频工作台 P1：画布手势与性能优化

- 模块：`components/video/canvas/StoryboardCanvas.tsx`、`SceneNode.tsx`、新增 `CanvasToolbar.tsx`、`hooks/useCanvasKeyboard.ts`、`hooks/useSceneCanvasLayout.ts`
- 手势：
  - 平移：空格 + 左键拖拽 / 鼠标中键拖拽；普通滚轮平移画布，Ctrl/⌘ + 滚轮以光标为锚点缩放（0.25–2.5）。
  - 框选：空白处左键拖拽框选，选中后左侧/右侧同步首个分镜；Delete 批量删除（二次确认），Esc 取消选中，`0` 适配视图。
  - 外部选中与画布多选兼容：多选时不会被单选中状态覆盖。
- 性能：
  - 拖拽期间只写节点 DOM translate，不触发 React 状态更新；松手后一次性提交坐标并防抖保存。
  - 节点超过 80 个时按视口裁剪渲染；视口尺寸用 ResizeObserver 跟踪。
  - 缩放层级语义：≤60% 概览（隐藏元信息与操作、省 2 行渲染），60–120% 编辑，≥120% 展示提示词摘要。
  - 键盘/工具条逻辑拆分为独立模块，StoryboardCanvas 保持单文件 <600 行。
- 验证：`tsc --noEmit` 改动文件零报错；`npm run build` 通过。
- 备注：交互语义有变化——空白左键拖拽由“平移”改为“框选”，平移改为空格/中键；首次进入无保存视图时自动适配内容。

## 2026-11-30｜视频工作台 P2-A：右侧检查器三页签与任务坞

- 模块：`components/VideoWorkbench.tsx`、`components/video/SceneInspector.tsx`（新增）、`components/VideoGenerator.tsx`
- 变更：
  - 右侧浮层改为「属性 / 资产 / 任务」三页签；属性页签支持编辑分镜标题与提示词、查看状态/模型/预估费用/关联任务，并可一键载入生成面板。
  - 画布视图左下新增「任务坞」入口，点击打开右侧任务页签；任务坞内复用 VideoTaskList，恢复任务时通过 restoreRequest 桥接给生成面板的同一套恢复逻辑，并自动切回生成视图。
  - 资产面板收纳到「资产」页签，原有能力不变。
- 验证：`npm run build` 通过；`tsc` 仅存在既有的 backend/debug 脚本报错，改动文件无类型错误。
- 备注：浮动播放器尚未抽出，仍复用生成面板内播放器；P2 剩余项为「画布浮动小窗 + 剧场模式」。

## 2026-11-30｜视频工作台 P2-B：画布浮动播放器与剧场模式

- 模块：`components/video/FloatingPlayer.tsx`（新增）、`components/VideoWorkbench.tsx`、`DOCS/视频工作台UI重构计划.md`
- 变更：
  - 画布视图下，选中「已关联任务且生成成功」的分镜时自动弹出浮动播放器，展示任务视频，不占用画布布局。
  - 播放器支持拖动、关闭、放大为全屏剧场模式（Esc 退出剧场），右侧面板展开时自动向左避让。
  - 播放器关闭后记住该任务，避免同一分镜反复自动弹出。
- 验证：`npm run build` 通过；改动文件 `tsc` 无报错，仅剩既有 backend/debug 脚本报错。
- 备注：播放器数据来自分镜关联任务（scene.taskId）；未关联任务的分镜不会自动弹出，可先在任务坞关联后再选中。

## 2026-11-30｜视频工作台 P2-C：画布任务坞常驻状态条

- 模块：`components/video/TaskDock.tsx`（新增）、`components/VideoWorkbench.tsx`
- 变更：
  - 画布底部改为常驻任务坞：显示任务总数、进行中、已完成数量，进行中有脉冲提示。
  - 展开后列出最近 20 个任务及状态/进度，成功任务可直接播放（联动浮动播放器）或关联当前选中分镜。
  - 任务坞每 15 秒静默刷新，仅在画布视图挂载；后端未部署时自动降级为空。
- 验证：`npm run build` 通过；改动文件无类型错误。
- 备注：原「任务坞」入口按钮已由状态条替代；右侧「任务」页签保留。

## 2026-11-30｜视频工作台 P3：响应式、触屏手势与可访问性收尾

- 模块：`components/VideoWorkbench.tsx`、`components/video/canvas/StoryboardCanvas.tsx`、`SceneNode.tsx`、`CanvasToolbar.tsx`、`components/video/TaskDock.tsx`、`FloatingPlayer.tsx`、`src/styles/videoWorkbenchTokens.css`
- 变更：
  - 布局：工作台根节点改为 flex 列 + 100dvh（兼容移动端地址栏），主区自适应用剩余高度；顶栏窄屏显示「生成/画布」短标签，避免溢出。
  - 触屏：画布单指拖动平移、双指捏合缩放（0.25–2.5，以双指中点为锚），触摸时禁用页面滚动；画布与任务坞/播放器均限制最大宽度适配手机。
  - 可访问性：统一 focus-visible 焦点环；分镜节点支持 Tab 聚焦、Enter 选中并带 aria-label/aria-pressed；画布工具按钮补 aria-label；坐标保存状态加 aria-live。
  - 空/加载态：任务坞首次加载显示加载中，空数据不再一直转圈；画布操作提示在手机隐藏。
- 验证：`npm run build` 通过；改动文件无类型错误。
- 备注：移动端定位为「查看 + 轻编辑」，框选依赖鼠标/键盘；触摸手势为平移与缩放。

## 2026-11-30｜视频工作台 P3 收尾：断点自动收起、触控热区与语义化

- 模块：`components/VideoWorkbench.tsx`、`components/video/TaskDock.tsx`、`FloatingPlayer.tsx`、`canvas/CanvasToolbar.tsx`、`src/styles/videoWorkbenchTokens.css`
- 变更：
  - 断点行为：窗口 <1024 自动收起两侧浮层，<1280 收起右侧；变宽不强制打开，保留用户选择。
  - 触屏热区：pointer:coarse 下图标按钮 34px、画布工具按钮 32px，桌面保持紧凑。
  - 语义化：检查器页签使用 tablist/tab/tabpanel 与 aria-selected；视图切换 aria-pressed；任务坞 aria-expanded/aria-controls；剧场模式 dialog/aria-modal；图标按钮补 aria-label。
  - 动效偏好：prefers-reduced-motion 下关闭动画与过渡。
- 验证：`npm run build` 通过；改动文件无类型错误。

## 2026-11-30｜视频工作台 P3 补充：剧场模式隔离与对比度

- 模块：`components/video/FloatingPlayer.tsx`、`hooks/useCanvasKeyboard.ts`、`components/VideoWorkbench.tsx`、`canvas/StoryboardCanvas.tsx`
- 变更：
  - 剧场模式打开时设置 body 标记，画布快捷键与工作台 F/Esc 快捷键暂停响应；打开后自动聚焦关闭按钮。
  - 画布底部提示文字与空态辅助文字提高一档对比度。
- 验证：`npm run build` 通过。

## 2026-11-30｜画布顺序连播 + 一键拼接导出 MP4

- 模块：`components/video/canvas/StoryboardCanvas.tsx`、`canvas/CanvasToolbar.tsx`、`components/video/FloatingPlayer.tsx`、`components/VideoWorkbench.tsx`、`services/videoExportService.ts`（新增）、`backend/routes/videoMerge.js`（新增）、`backend/server.js`
- 变更：
  - 画布工具条新增「连播」「导出」：按画布分镜顺序收集已关联任务的成片，未完成/失败自动跳过。
  - 浮动播放器支持 playlist，播完自动接下一段，标题显示 1/n 进度；单条播放逻辑不变。
  - 导出走后端 FFmpeg：逐段下载 → 统一 1280x720/30fps/立体声 → concat → 可选水印 → 以文件流回传并触发浏览器下载。
  - 水印策略：会员等级（basic/pro/plus/beta/dev）默认无水印，其余自动加水印；限制 2-20 段、单段 300MB、总计 800MB、并发 2。
  - 后端自动定位宝塔 FFmpeg（/www/server/ffmpeg/ffmpeg-6.1），修复全局 HTML 转义导致 URL 变实体的问题。
- 验证：`npm run build` 通过；服务器 node --check 通过；实测两段 3s+2s 素材合并为 5.04s、1280x720、含音轨、带水印，HTTP 200。
- 备注：未改动服务器已有 watermark.js；新增挂载行插在 server.js 的 /api/watermark 之后。

## 2026-11-30｜导出水印改为按会员权限自选

- 模块：`components/VideoWorkbench.tsx`、`services/videoExportService.ts`、`backend/routes/videoMerge.js`
- 变更：
  - 前端：pro/plus/admin/dev 会员点击「导出」先弹出水印选择（带水印 / 无水印 / 取消）；其他用户直接导出带水印版本。
  - 前端：导出请求携带 `x-session-token`，供后端校验权限。
  - 后端：根据会话解析用户并查 `kbit_users.user_tier`，无权限时强制加水印，防止绕过前端参数。
  - 无水印权限列表与无水印下载权限对齐：pro / plus / admin / dev（basic 不具备）。
- 验证：无 token 请求 watermark=false 与 true 输出文件完全一致（强制水印）；plus 会员 watermark=false 输出为无水印版本（109599 → 89139 字节）。HTTP 200。
- 备注：线上入口 assets/index-Cln-ySBB.js；服务器已重启 kbitai-api。

## 2026-11-30｜导出改为后台异步任务 + 进度条

- 模块：`backend/services/videoExportJobService.js`（新增）、`backend/routes/videoMerge.js`、`services/videoExportService.ts`、`components/VideoWorkbench.tsx`、`database/video_export_jobs.sql`（新增）
- 变更：
  - 后端：拼接导出从同步回传改为任务模式：`POST /api/video-merge/jobs` 立即返回 jobId（202），`GET /jobs/:id` 返回 status/progress/total/done，`GET /jobs/:id/download` 下载成片。
  - 后端：任务状态落库 `kbit_video_export_jobs`，内存队列 + 最多 2 个并发，同一用户仅允许 1 个进行中；进度按段推进（5%→90%，合并 91%，水印 95%，完成 100%）。
  - 后端：导出文件存 `os.tmpdir()/kbitai-exports`，24 小时后自动清理；服务重启时遗留任务标记失败。
  - 前端：提交任务后每 1.5 秒轮询，底部浮层进度条显示百分比与「已完成 x/y 段」；完成后自动下载，刷新页面可从 localStorage 恢复轮询。
- 验证：匿名 watermark=false 强制水印（DB watermark=1，79742 字节）；plus 会员 watermark=false 无水印（76606 字节）；两段测试片合成 4.06 秒、1280x720，下载 HTTP 200；空参数返回 400。
- 备注：线上入口 `assets/index-CYWopR0L.js`；服务器已建表并重启 kbitai-api；旧同步接口已替换，旧缓存页面需刷新。

## 2026-11-30｜新增《对标大厂：差距与优化计划》文档

- 模块：`DOCS/optimization-plan-2026-11-30.md`（新增）
- 变更：以剪映/CapCut、即梦、可灵、腾讯智影、Runway/Pika 为参照，输出能力矩阵、P0–P2 差距清单、三期实施计划、优先级矩阵、技术落点与验收指标；与既有《视频功能升级改造计划》《视频工作台 UI 重构计划》互相引用，不另起体系。
- 验证：仅文档，不改代码；未触发构建与部署。

## 2026-11-30｜导出 P0 优化：持久化恢复、真实进度、取消/重试

- 模块：`backend/services/videoExportJobService.js`、`backend/routes/videoMerge.js`、`database/video_export_jobs.sql`、`services/videoExportService.ts`、`components/VideoWorkbench.tsx`、`DOCS/optimization-plan-2026-11-30.md`
- 变更：
  - 任务持久化：源地址写入 `urls_json`，服务重启自动恢复未完成任务，最多自动重试 2 次；已完成的段原子落盘（临时文件改名）并跳过，避免把半成品当完成段。
  - 真实进度：解析 FFmpeg `-progress` 的 `out_time_ms`，按“下载 20 / 转码 65 / 合并 10 / 水印 5”加权写库；前端显示阶段文案与预计剩余时间。
  - 任务控制：新增 `DELETE /jobs/:id` 取消（终止 FFmpeg 与下载连接）、`POST /jobs/:id/retry` 重试；进度条增加取消/重试/关闭。
  - 磁盘保护：导出盘可用空间低于 2GB 拒绝新任务并返回 503。
  - 任务表新增 `stage / urls_json / retry_count`，SQL 支持重复执行。
- 验证：正常导出阶段 14%→56%→94%→100%，成片 16.05s/1280x720；取消后状态 cancelled 且资源释放；重试可完成；重启恢复 retry_count=1 且输出完整 16.05s（修复前半成品导致 13.05s 的问题）；空参数 400。
- 备注：线上入口 `assets/index-CpxhW_tq.js`；P0 剩余「登录令牌签名」「独立数据盘+告警」未做，已在计划文档标注。

## 2026-11-30｜导出目录独立化 + 磁盘告警

- 模块：`backend/services/videoExportJobService.js`、`backend/routes/videoMerge.js`、`DOCS/optimization-plan-2026-11-30.md`
- 变更：
  - 导出目录改为 `EXPORT_DIR` 配置，生产指向 `/www/kbitai-export-data`（未配置时回落系统临时目录）；启动自动创建。
  - 健康状态：`<5GB` 告警、`<2GB` 拒绝新任务；每 30 分钟巡检一次，启动 5 秒后首检。
  - 告警通道：写错误日志 + 邮件（`ALERT_EMAIL`，缺省用 `SMTP_FROM`），同一级别 6 小时内不重复发送。
  - 新增 `GET /api/video-merge/health`，返回 status/free/total/阈值，供外部监控探活。
- 验证：健康检查 ok（14.15GB / 41.88GB）；实际导出落盘 `/www/kbitai-export-data/<jobId>`，`/tmp/kbitai-exports` 已无新文件；下载 200，成片 6.06s/1280x720。
- 备注：服务器仅一块 40G 系统盘，暂无独立物理数据盘；后续挂盘只需修改 `EXPORT_DIR` 并重启，无需改代码。

## 2026-11-30｜P0-2 会话签名令牌，防止伪造会员身份绕过水印

- 模块：`backend/services/sessionToken.js`（新增）、`backend/controllers/authController.js`、`backend/routes/invite.js`、`backend/services/videoExportJobService.js`、`components/InviteVerify.tsx`、`services/videoExportService.ts`
- 变更：
  - 登录/注册返回 HMAC-SHA256 签名令牌（`SESSION_SECRET`，长度校验 + 恒定时间比较），前端存入会话 `exportToken` 字段。
  - 导出请求新增 `x-export-token`；无水印权限只认签名令牌，旧 Base64 会话一律强制水印。
  - 任务归属优先使用签名身份，旧会话仍可访问自己的历史任务（任务 ID 不可猜测）。
  - 其他业务接口继续使用原 `x-session-token`，互不影响。
- 验证：plus 用户签名令牌导出 142,348 字节（无水印）；同一用户旧令牌/篡改令牌均为 147,178 字节（强制水印）；登录返回令牌两段、长度 126；8.06s/720p 正常；健康检查 ok。
- 备注：部署前已登录的用户需重新登录一次才能恢复无水印导出；注册会自动带上令牌。测试账号与任务已清理。

## 2026-11-30｜P1 导出规格 / 历史 / 每日配额

- 模块：`backend/services/videoExportSpec.js`（新增）、`backend/services/videoExportJobService.js`、`backend/routes/videoMerge.js`、`database/video_export_jobs.sql`、`services/videoExportService.ts`、`components/video/ExportOptionsModal.tsx`（新增）、`components/VideoWorkbench.tsx`
- 变更：
  - 规格：任务表新增 `resolution`/`aspect`/`bitrate_kbps`/`fps`（幂等 ALTER）；白名单校验 720P/1080P × 16:9/9:16/1:1，码率 2.5M/4M/6M，帧率 30；free/basic 最高 720P，pro/plus 及以上可 1080P。
  - 归一化滤镜按规格参数化（缩放+补边），码率改用 `-b:v`/`-maxrate`/`-bufsize`；重试与重启恢复沿用原规格。
  - 历史：`GET /api/video-merge/jobs?limit=20` 按任务归属返回最近记录（状态/规格/大小/时间），支持重新下载或重试。
  - 配额：`GET /api/video-merge/usage` 返回当日剩余；free/basic/pro/plus 每日 3/10/20/20 次，超限 429；失败/取消不计入额度。
  - UI：导出弹窗扩展为规格选择 + 配额显示 + 最近记录，水印选择逻辑不变；非会员也会进入弹窗（自动带水印），主画布布局未改。
- 验证：匿名 1080P 返回 403；720P 竖屏 9:16 4M 导出成功，ffprobe 输出 720x1280 / 30fps；历史接口返回规格与文件大小；usage limit=3、remaining=3；`npm run build` 通过；线上入口 `assets/index-Dz6GBfiP.js`、`assets/index-CzC3Z7NH.css` 均 200。
- 备注：旧任务缺规格字段时按 720P/16:9 兼容；规格与配额逻辑拆分到 `videoExportSpec.js` 子模块，主服务文件降至 766 行；测试任务、测试片段与导出文件已清理。

## 2026-11-30｜P1-5 监控指标与告警

- 模块：`backend/services/videoExportMonitor.js`（新增）、`backend/services/videoExportJobService.js`、`backend/routes/videoMerge.js`、`database/video_export_jobs.sql`、`services/videoExportService.ts`、`components/video/ExportOptionsModal.tsx`
- 变更：
  - 任务表新增 `duration_ms`、`failed_segment`、`error_stage`（幂等 ALTER），任务结束记录本次执行耗时；失败时记录第几段、哪个阶段，错误文案形如「第 2/2 段：下载失败 HTTP 404」。
  - 新增 `GET /api/video-merge/stats?days=7`：成功率、平均/P95 耗时、平均文件大小、失败原因 Top 5、队列长度、处理中数量、磁盘水位。
  - 连续失败告警：30 分钟内失败 ≥3 次发送邮件（1 小时内不重复），磁盘告警逻辑迁入监控模块。
  - 导出弹窗历史标题旁显示「近 7 天成功率 · 平均耗时」，不改主布局。
  - 磁盘检查、失败告警、指标统计拆分为 `videoExportMonitor.js`，主服务文件 716 行。
- 验证：成功任务 duration_ms=1387、无失败段；坏地址任务 failed_segment=2、error_stage=downloading、错误含段号；stats 返回 successRate=50、avgDurationMs=1387、topErrors 正确；usage used=1（失败不计额度）；前端首页与新资源均 200。
- 备注：监控指标以 JSON 接口输出，可直接被外部监控抓取；测试任务、测试片段与导出文件已清理。

## 2026-11-30｜P1-5 补充：接入现有监控与有效成功率

- 模块：`backend/services/videoExportMonitor.js`、`backend/services/videoExportJobService.js`、`backend/services/monitoringService.js`、`backend/routes/videoMerge.js`、`database/video_export_jobs.sql`、`services/videoExportService.ts`、`components/video/ExportOptionsModal.tsx`
- 变更：
  - 导出结果接入现有监控中间件：任务结束写入 `monitoring_logs`（endpoint=`video-merge:export:分辨率`，含耗时、成功标记、错误信息），并累计导出指标。
  - 新增失败分类 `error_type`：`source` 源文件失效（404/超时/非法地址等）与 `system` 系统故障（FFmpeg/存储等）。
  - 指标新增 `successRateExcludingSource`、`sourceFailed`、`systemFailed`，目标口径排除源文件失效。
  - 告警：连续系统失败 3 次/30 分钟保持邮件；新增成功率低于 95%（近 20 个有效样本）邮件告警，6 小时去重；源文件失效不触发运维告警。
  - 导出弹窗成功率改用有效成功率口径，并显示源文件失效次数。
- 验证：成功任务 error_type 为空；404 任务为 source、坏视频为 system；stats 返回 successRate=33.3、successRateExcludingSource=50、sourceFailed=1、systemFailed=1；`monitoring_logs` 新增 3 条导出记录；线上前端资源与接口均正常。
- 备注：测试任务、监控记录、测试片段与导出文件已清理。

## 2026-11-30｜P1-2 背景音乐（BGM）上线

- 模块：`backend/services/videoExportBgm.js`（新增）、`backend/services/videoExportJobService.js`、`backend/routes/videoMerge.js`、`database/video_export_jobs.sql`、`services/videoExportService.ts`、`components/video/ExportOptionsModal.tsx`、`components/VideoWorkbench.tsx`
- 变更：
  - 新增 `POST /api/video-merge/bgm`：用户自行上传 mp3/m4a/wav（≤20MB），按任务归属隔离存放，24 小时后随导出文件清理；不提供曲库以规避版权。
  - 任务表新增 `bgm_path / bgm_name / bgm_volume`（幂等 ALTER）；创建任务可携带 `bgm: { id, volume }`，提交时校验文件归属与有效期。
  - FFmpeg 混音：BGM 循环铺满全片，默认 30% 音量，结尾 2 秒淡出，原声保留（amix normalize=0）；视频流直接拷贝不重编码，新增 `mixing` 阶段。
  - 导出弹窗新增「背景音乐」：选择/更换/移除、10%-60% 音量滑杆、版权提示；上传中禁用导出按钮；不改画布主布局。
  - 历史任务重试/服务重启恢复时沿用原 BGM；文件过期则按无 BGM 重试并回写数据库。
- 验证：线上匿名上传 BGM 成功；创建含 BGM 任务 → done，成片 ffprobe 同时含 video/audio，时长 3.97s；数据库 `bgm_name=p12_bgm.mp3`、`bgm_volume=30`；前端首页与 `assets/index-CYa61zYa.js` 均 200；PM2 online。
- 备注：测试任务、测试片段、BGM 文件与导出目录已清理；远端 assets 仅保留当前构建产物。

## 2026-11-30｜P1-2 段间转场上线

- 模块：`backend/services/videoExportSpec.js`、`backend/services/videoExportJobService.js`、`database/video_export_jobs.sql`、`services/videoExportService.ts`、`components/video/ExportOptionsModal.tsx`
- 变更：
  - 新增转场选项 `none / fade / dissolve`（默认 none），0.5 秒时长，仅 2 段及以上生效。
  - 拼接阶段分流：none 继续用 concat 直接拷贝；有转场时用 `xfade` 视频 + `acrossfade` 音频链式合成，重新编码并按规格码率输出，进度按实际时长上报。
  - 任务表新增 `transition`（幂等 ALTER）；创建/重试/恢复均回传转场类型。
  - 导出弹窗新增「转场」三选一，默认无转场；不改变主画布布局。
- 验证：线上创建 2×2 秒片段 + fade 转场 → done，成片时长 3.54 秒（4s - 0.5s 转场），ffprobe 含 video/audio，DB `transition=fade`；前端 `assets/index-Cnl2GUGm.js` 与页面均 200；PM2 online。
- 备注：测试任务、片段、导出目录已清理；远端 assets 仅保留本次构建文件。

## 2026-11-30｜P1-2 SRT 字幕烧录上线

- 模块：`backend/services/videoExportSubtitle.js`（新增）、`backend/services/videoExportJobService.js`、`backend/routes/videoMerge.js`、`database/video_export_jobs.sql`、`services/videoExportService.ts`、`components/video/ExportOptionsModal.tsx`、`components/VideoWorkbench.tsx`
- 变更：
  - 新增 `POST /api/video-merge/subtitle`：接收 SRT（≤512KB、24 小时有效），按归属隔离保存；因 SRT 的 `-->` 会被全局 SQL 注入中间件误判，前端统一 base64 传输、后端解码。
  - 任务表新增 `subtitle_path / subtitle_name`（幂等 ALTER）；创建、重试、重启恢复均保留字幕。
  - 合成顺序：拼接/转场 → 烧录字幕 → 水印 → BGM；字幕用 libass，底部居中白字黑边，服务器字体 `assets/fonts/NotoSansSC-Regular.otf`（Noto Sans SC），英文/中文均可正常显示。
  - 进度权重调整：每段 80，拼接 10，字幕/水印/BGM 各 5，避免新增阶段后进度越界。
  - 导出弹窗新增「字幕」选择/更换/移除；不改主画布布局。
  - 修复字幕引入的回归：水印阶段输入输出曾指向同一文件，改为独立输出 `output_wm.mp4`。
- 验证：线上上传 SRT → 创建任务（subtitle=true）→ done；成片 4.06s、含 video/audio，截图正常；libass 日志确认 `fontselect: (Noto Sans SC, 400, 0) -> NotoSansSC-Regular`；前端 `assets/index-hJe6cxS1.js` 与页面均 200；PM2 online。
- 备注：测试任务、字幕、片段与导出目录已清理；远端 assets 仅保留本次构建文件。

## 2026-11-30｜P1-2 封面（自动首帧 / 自定义图）上线

- 模块：`backend/services/videoExportCover.js`（新增）、`backend/services/videoExportJobService.js`、`backend/routes/videoMerge.js`、`database/video_export_jobs.sql`、`services/videoExportService.ts`、`components/video/ExportOptionsModal.tsx`、`components/VideoWorkbench.tsx`
- 变更：
  - 新增 `POST /api/video-merge/cover`：jpg / png / webp，≤5MB，按归属隔离保存，24 小时有效；新增 `GET /api/video-merge/jobs/:id/cover` 下载封面（需任务归属一致）。
  - 任务表新增 `cover_path / cover_source`（幂等 ALTER）；`cover_source` 为 auto（默认首帧）或 upload（用户图片）。
  - 成片完成后生成封面：自动模式截取成片 0.5 秒处首帧（截不到则退回第一帧），上传模式按图片等比缩放至宽 1280 以内，统一输出 cover.jpg；封面生成失败不影响成片下载。
  - 导出弹窗新增「封面」：默认自动首帧，可上传图片、更换或恢复默认；历史记录新增「封面 / Cover」下载按钮；不改主画布布局。
  - 重试/服务重启恢复时沿用用户上传的封面；上传文件过期则回到自动首帧。
- 验证：线上上传 800×450 测试图 → 创建任务 → done，封面下载 200（JPEG ffd8ff，800×450）；不传封面 → done，自动首帧封面 200（1280×720）；任务 `coverSource` 分别 upload/auto；PM2 online。
- 备注：测试任务、测试片段、封面与导出目录已清理，任务表计数 0；远端 assets 仅保留本次构建产物。

## 2026-11-30｜P1-2 片头片尾（用户上传）上线

- 模块：`backend/services/videoExportEdge.js`（新增）、`backend/services/videoExportJobService.js`、`backend/routes/videoMerge.js`、`database/video_export_jobs.sql`、`services/videoExportService.ts`、`components/video/ExportOptionsModal.tsx`、`components/VideoWorkbench.tsx`
- 变更：
  - 新增 `POST /api/video-merge/edge`：mp4 / mov / m4v / webm，≤30MB，按归属隔离保存，24 小时有效。
  - 任务表新增 `intro_path / intro_name / outro_path / outro_name`（幂等 ALTER）。
  - 创建任务时用 ffprobe 校验片头片尾时长，超过 15 秒直接返回 400，不进入队列。
  - 拼接流程：片头先统一规格（分辨率/比例/帧率/立体声）排最前，普通片段按画布顺序，片尾排最后；转场模式下同样按该顺序处理。
  - 进度权重把片头片尾计入（每段 80），断点续传跳过已成型文件；重试/重启恢复时沿用未过期的片头片尾。
  - 导出弹窗新增「片头片尾」区块：分别上传、更换、移除；主画布布局未动。
- 验证：线上 3 秒片头 + 2 个片段（3s/2s）+ 2 秒片尾 → done，成片时长 10.03s、1280×720、含音轨；`intro_name/outro_name` 正确落库，封面同时生成；20 秒片头创建任务返回 400「片头不能超过 15 秒」。
- 备注：测试任务、测试片段、_edges/_covers 文件已清理，任务表计数 0；已删除线上 `assets/*.map` 避免源码公开。

## 2026-11-30｜P1-3 批量导出（多项目）上线

- 模块：`components/video/BatchExportModal.tsx`（新增）、`components/ProjectScenePanel.tsx`、`components/VideoWorkbench.tsx`、`components/video/ExportOptionsModal.tsx`
- 变更：
  - 左侧项目下拉框旁新增「批量导出」小按钮（Layers 图标），仅新增入口，不改面板其他布局。
  - 新增批量导出弹窗：列出项目与可导出分镜数（task_id 非空），仅 ≥2 段的项目可勾选，单次最多 5 个；支持分辨率/比例/码率/转场，不含 BGM/字幕/封面/片头尾。
  - 提交时逐个项目复用 `getVideoTask` 过滤成片，再调用现有 `POST /api/video-merge/jobs`，每个项目一个独立任务；配额按次在后端扣减，队列仍由后端 `MAX_ACTIVE=2` 控制。
  - 提交完成后提示「已提交 N 个导出任务」并打开现有导出记录（新增 `historyOnly` 只读模式），可查看进度并下载；不新建任务中心。
- 验证：`npm run lint` 仅剩既有 `architect/backend/debug_ph8_server.js` 等脚本报错（与本次无关）；清空 dist 后 `npm run build` 成功；已上传前端，线上 `index-BZx0ah9M.js` 含批量导出文案，首页与资源 200。
- 备注：线上数据库目前仅 1 个项目且 0 个分镜关联成片，无法执行真实批量导出（需先生成成片），端到端导出待有可播放分镜后复测；本次未写入任何测试数据。

## 2026-11-30 21:15｜P1-2 遗留：片头片尾模板化生成上线

- 模块：`backend/services/videoExportEdgeTemplate.js`（新增）、`backend/routes/videoMerge.js`、`services/videoExportService.ts`、`components/video/EdgeTemplatePanel.tsx`（新增）、`components/video/ExportOptionsModal.tsx`
- 变更：
  - 新增 `POST /api/video-merge/edge-template`：内置黑金/商务蓝/米白三款标题卡，填写主标题（≤20 字）与副标题（≤30 字），服务端生成 3 秒 1280×720、30fps、含静音音轨的视频，带 0.4 秒淡入淡出。
  - 生成文件写入 `_edges` 目录，元数据结构与上传一致，直接复用片头/片尾引用、15 秒校验与 24 小时清理；按用户哈希隔离，文本只写入 ASS 文件，不经过 shell。
  - 服务器 FFmpeg 6.1 静态版不含 drawtext，改用现有 libass 字幕链路渲染文字，字体复用 `assets/fonts/NotoSansSC-Regular.otf`。
  - 导出弹窗片头片尾区块下新增「用模板生成」折叠入口，生成成功后自动填入片头或片尾；未改动弹窗其他布局。
- 验证：`npm run lint` 无新增错误，清空 dist 后构建成功；线上实测生成「黑金片头 · 测试标题」，ffprobe 显示 1280×720、30fps、3.000s、视频+音频、24KB；重启后接口空参数返回 400「未知模板」（路由生效）；前端上传 14 个文件，线上 `index-BO_HFIJd.js` 含模板文案，无 `.map`，API health 200。
- 备注：补充验证 `resolveEdge('codex-test-owner', id)` 返回非空（元数据与文件校验通过），生成产物可直接参与导出；测试 ass/mp4/json 已全部删除，`_edges` 目录为空。部署脚本曾在 ffprobe 采集阶段卡住，原因是服务模块自带清理定时器使独立 node 脚本不退出，测试脚本需显式 `process.exit(0)`；已终止旧进程并分步重跑。

## 2026-11-30 21:35｜P1-3 遗留：多任务跨页面恢复上线

- 模块：`components/VideoWorkbench.tsx`、`components/video/BatchExportModal.tsx`、`DOCS/optimization-plan-2026-11-30.md`
- 变更：
  - 新增 `video-export-jobs-v2` 多任务缓存（最多 10 个，末位为主任务），自动兼容读取旧版 `video-export-job-v1`，写入时同步旧键。
  - 刷新/切页后恢复全部未完成导出：主任务沿用原有 1.5s 进度卡轮询，其余任务每 3.5s 后台轮询；任一任务完成即自动下载并移出列表，失败/取消提示后移出；主任务完成后自动接续下一个任务。
  - 批量导出回调新增 `jobIds`，提交后写入任务列表并接管进度；同一任务用下载标记防止重复下载。
  - 底部进度卡新增一行「另有 N 个任务进行中 · 查看记录」，点击打开现有导出记录弹窗；未改动其他布局。
- 验证：`npm run lint` 仅剩既有 `architect/backend/debug_ph8_server.js` 等脚本报错（与本次无关）；清空 dist 后构建成功；已上传前端（不含 `.map`），线上 `index-BDJHV2dr.js` 含 `video-export-jobs-v2` 与「另有 / 查看记录」文案，资源 200，`.map` 请求回落首页（无源码泄露），API health 200。
- 备注：真实多任务端到端仍受线上项目成片数量限制；刷新恢复、后台下载与失败移出逻辑已按代码路径覆盖。

## 2026-11-30 21:50｜P2 合规模块：成片隐式 AI 标识（元数据）

- 模块：`backend/services/videoExportJobService.js`、`DOCS/optimization-plan-2026-11-30.md`
- 变更：
  - 导出收尾新增元数据步骤：所有成片（含会员无水印）统一由 FFmpeg 无损重封装，写入 `title=AI Generated Content`、`software`、`comment`（AIGC + 生成服务 + 内容编号 jobId + 生成时间）、`description`，并使用 `-movflags +faststart+use_metadata_tags` 保证自定义字段落盘。
  - 元数据写入失败仅告警，不阻断导出；成功后删除中间文件，数据库 `file_path` 指向最终文件。
  - 按用户决定暂不做画面「AI生成」显式文字标识与隐形溯源水印。
- 验证：`node --check` 通过；服务器用同一 FFmpeg 6.1 命令实测，ffprobe 可读取 title/software/comment/description；已上传后端并 `pm2 restart kbitai-api`，服务 online、API health 200，线上文件含新增步骤。
- 备注：显式标识属于监管要求的一部分，后续如需补齐只需在现有 libass 链路加角标，不影响本次元数据方案。

## 2026-11-30 21:55｜P2 暂缓事项归档

- 模块：`DOCS/P2-暂缓事项-2026-11-30.md`（新增）、`DOCS/optimization-plan-2026-11-30.md`
- 变更：将 P2 未完成的 10 项（显式 AI 标识、隐形溯源水印、版权校验、对象存储/CDN/分享、硬件编码、并行转码、平台预设、智能创作、多端协作、HEVC/AV1/HDR）整理为暂缓清单，记录现状、暂缓原因、重启触发条件与预估成本；优化计划 P2 章节增加指向链接。
- 验证：仅文档变更，无代码影响。
- 备注：后续按「合规信号 / 导出规模 / 付费需求 / 单位成本」触发评估，不按竞品对标盲目启动。

## 2026-11-30 22:20｜修复批量导出被单任务限制拦截

- 模块：`backend/services/videoExportJobService.js`
- 变更：同一用户由「只允许 1 个进行中任务」改为「最多 5 个排队/处理中」，全局并发仍由 `MAX_ACTIVE=2` 控制；创建与重试统一走新的上限校验。
- 原因：批量导出逐个项目提交时，第 2 个起被 429 拒绝，实际只能提交第 1 个；多任务跨页面恢复也因此不会出现多任务。
- 验证：`node --check` 通过；服务端冒烟测试同账号连续提交 6 个任务，前 5 个受理、第 6 个返回 429，测试数据已清理；已上传后端并重启，PM2 online、API health 200。
- 备注：每日配额仍按次扣减（free 3 次/日），批量最多 5 个但受当日配额约束。

## 2026-11-30 22:45｜上线检查核对与 API 证书续签修复

- 模块：`DOCS/DEPLOY.md`、`DOCS/视频工作台UI重构计划.md`、`DOCS/视频功能升级改造计划.md`、服务器 Nginx 配置
- 变更：
  - 同步文档状态：视频功能升级计划标记 P0/P1-A/P1-B/P2 已完成，P3 暂缓；UI 计划清理重复进度行，P3 改为待验收。
  - 核对上线清单：深链 200、旧地址 301、`nginx -t`、PM2 开机自启、前端域与 API 域证书均通过。
  - 修复 API 站点 ACME 验证 403：`location ~ /\.` 拦截了 `/.well-known/acme-challenge/`，新增例外目录并重载；手动触发续签成功，证书有效期更新至 2027-02-28。
- 未通过：
  - `admins` 表 admin 账号仍可使用默认密码登录。
  - 未配置数据库定期备份，最近备份为 2026-04-09。
  - JWT_SECRET 与本地开发环境相同。
  - 前端 assets 未配置长期缓存头（文件名已带哈希）。
- 备注：管理员密码、数据库备份、密钥轮换需确认后执行；API 证书后续由宝塔每日 17:07 自动续签。

## 2026-11-30 23:50｜管理员密码、JWT 密钥与数据库备份整改

- 模块：服务器 `admins` 表、服务器 `.env`、`/www/server/backup/kbitai_db_backup.sh`、`backend/create-admin.js`、`DOCS/DEPLOY.md`
- 变更：
  - admin 账号密码轮换为随机强密码，已验证新密码可登录、旧默认密码失效（密码不入库、不写入日志）。
  - 线上 JWT_SECRET 轮换为 64 位随机值，与本地开发环境不同；PM2 已重启，health 200。注意：旧登录态全部失效，需重新登录。
  - 新增数据库备份脚本：每日 03:30 `mysqldump --single-transaction` 全库 gzip 备份至 `/www/backup/database/mysql/kbitai0302/`，保留 7 天；已手动执行一次，产出约 6.5MB。
  - `create-admin.js` 移除硬编码默认密码，改为 `ADMIN_PASSWORD` 环境变量或命令行参数，且要求至少 12 位。
- 备注：上线检查清单仅剩「前端 assets 长期缓存头」一项部分通过（文件名已带哈希，影响较小）。

## 2026-12-01 06:07｜前端静态资源缓存策略

- 模块：服务器 `www.kbitai.com.cn.conf`、`deploy/www.kbitai.com.cn.conf`、`DOCS/DEPLOY.md`
- 变更：`/aitools/architect/assets/` 增加一年 `Cache-Control: public, immutable`（带哈希文件名，发版即换名）；`index.html` 增加 `Cache-Control: no-cache`，保证发版后立即生效。本地 deploy 参考配置同步更新。
- 验证：`nginx -t` 通过并重载；JS 资源返回 `max-age=31536000` + `immutable`，HTML 返回 `no-cache`，深链 200。
- 备注：上线检查清单全部通过。

## 2026-12-01 08:20｜主站「首席图像架构师」展示卡文案调整

- 模块：主站 `index.html`（路径 `e:\works\Aidev\Kbitai绝对安全\kbitai_com_cn\index.html`，服务器 `/www/wwwroot/kbitai.com.cn/index.html`）
- 变更：将展示卡 badge 由「已上线 / Live」改为「魔法学校 · 内测中 / Magic School · Beta」；描述段末尾追加「魔法学校内测开放中，会员体系筹备中，内测期间免费体验 / Magic School beta is open; membership in the works — free during beta.」。HTML 默认文本与 zh/en 双语翻译同步更新，未改动布局与功能。
- 验证：源站 `127.0.0.1` 与公网 `https://www.kbitai.com.cn/` 均返回新文案（含中英）；仅改文案，无需前端构建。

## 2026-12-09｜Studio P0 地基（统一画布数字工作室 · 纯 BYOK）

- 模块：`database/studio_p0.sql`、`backend/providers/*`、`backend/services/keyVault.js|providerRegistry.js|jobRunner.js|studioAuth.js`、`backend/routes/providers.js|keys.js|jobs.js|studio.js`、`backend/server.js`、`backend/.env.example`、`src/studio/*`、`index.tsx`
- 变更：
  - 新增 5 张表（厂商注册表、用户密钥、项目空间、画布快照、统一任务），只增不改；附 8 个内置厂商种子数据。
  - 新增 Provider 适配层：OpenAI 兼容 / Google Gemini / Anthropic 三种协议，统一错误码（密钥无效、余额不足、限流、模型不存在等）。
  - 新增 Key Vault：AES-256-GCM 加密，主密钥取 `STUDIO_MASTER_KEY`，未配置时用 `JWT_SECRET` 派生并告警；密钥接口只返回掩码。
  - 新增统一任务协议：`POST /api/jobs` → `GET /api/jobs/:id` → SSE `/:id/stream`，进程内并发 2，重启后悬挂任务标记失败。
  - 新增项目与画布快照接口；新增 `#/studio` 前端入口，旧界面完全保留。
- 验证：新增后端文件 `node --check` 全部通过；`npm run build` 成功（1837 模块）。
- 备注：数据库迁移与上传**未执行**，等用户明确指令；P0 联调需先迁移表结构并配置 `STUDIO_MASTER_KEY`。P1（tldraw 无限画布、五类卡片）待 P0 验收后开始。

## 2026-12-09｜Studio P1 无限画布 + 五类卡片

- 模块：`src/studio/canvas/StudioCanvas.tsx`、`src/studio/canvas/cardJobs.ts`、`src/studio/cards/{types.ts,CardBody.tsx,StudioCardShape.tsx}`、`src/studio/StudioApp.tsx`、`src/studio/api/studioClient.ts`、`index.tsx`、`vite.config.ts`
- 变更：
  - 引入 tldraw 5.7.0（免费版，保留官方标识），画布成为 Studio 主界面；Studio 入口改为懒加载，旧界面首屏不加载画布代码（主包约 1.0MB，Studio 独立分包约 1.9MB）。
  - 新增统一卡片形状 `studio-card`，按 kind 渲染对话 / 图片 / 视频 / PPT / HTML 五类；卡片 props 全部为字符串数字，快照可序列化。
  - 卡片创建后自动走统一任务协议，SSE + 5 秒轮询兜底；选中其他卡片或用箭头连线即作为本次生成的参考输入（文本参考、视频首帧参考）。
  - PPT：先由对话模型产出大纲 JSON，再本地导出 PPTX；HTML：先由对话模型产出单文件页面，再本地打包。
  - 旧的 P0 卡片流面板 `WorkspacePanel.tsx` 已由画布取代并删除。
- 后端：`backend/services/{studioAssets.js,studioExport.js,jobRunner.js}`、`backend/providers/{google.js,http.js,index.js}`、`backend/routes/jobs.js`、`backend/server.js`、`backend/.env.example`
  - 任务类型扩展到 chat / image / video / ppt / html；PPT / HTML 为本地导出，无需上游密钥。
  - 图片结果落盘为固定 URL，避免 base64 撑大任务表与画布快照；产物统一存放 `backend/uploads/studio`，经 `/api/upload/studio/*` 访问。
  - 视频接入 Google Veo（predictLongRunning + 轮询 + 下载落盘），其他协议明确报错；新增依赖 pptxgenjs（backend）。
  - 新增环境变量 `STUDIO_PUBLIC_BASE`（产物对外基地址，默认 `https://api.kbitai.com.cn`）。
  - 本地 Vite 代理新增 studio 相关接口指向 `http://localhost:3001`。
- 验证：新增/修改后端文件 `node --check` 通过；`npm run build` 成功，代码分割生效。
- 备注：仍未上传服务器、未迁移数据库、未重启 PM2、未重载 Nginx。P1 已知限制：图生图需各家 edit 接口，当前仅视频支持首帧参考；PPT 样式为通用深色封面 + 白底内容页，模板化留到 P4。

## 2026-12-09｜P1.5 自定义视频网关 + 图生图 + 双语主题

- 模块：`backend/providers/{openaiCompatible.js,http.js,google.js,catalog.js}`、`backend/services/jobRunner.js`、`src/studio/ui/{i18n.ts,theme.tsx}`、`src/studio/{StudioApp.tsx,panels/ModelMarketPanel.tsx,canvas/StudioCanvas.tsx,canvas/cardJobs.ts,cards/CardBody.tsx,cards/types.ts,api/studioClient.ts}`
- 变更：
  - 视频：OpenAI 兼容适配器新增 `video`，兼容 `/videos`（Sora 风格）与 `/video/generations`（国内聚合网关）两套路径；自定义厂商可勾选「视频」能力标签，内置目录补充 Sora 2 / Sora 2 Pro、Veo 3 / Veo 2。
  - 图生图：OpenAI 兼容适配器在收到参考图时走 `/images/edits`（multipart）；Gemini/Imagen 明确提示暂不支持；画布上选中或连线图片卡即自动作为参考图。
  - 双语：新增 `ui/i18n.ts`（中/英文案表），界面全部文案走统一字典，语言选择持久化。
  - 主题：新增 `ui/theme.tsx`（light / dark / system），顶栏可切换并持久化；tldraw 通过 `user.updateUserPreferences({ colorScheme })` 同步配色。
  - 模型市场新增「自定义厂商」表单（名称 / Base URL / 模型 ID / 能力勾选），提交后自动刷新。
  - `http.js` 新增 `requestForm`（multipart 请求），`studioClient.createCustomProvider` 支持模型能力声明。
- 验证：相关后端文件 `node --check` 通过；`npm run build` 成功（主包 1.05MB，Studio 分包 1.90MB）。
- 备注：未上传服务器、未迁移数据库、未重启 PM2、未重载 Nginx。图生图当前仅 OpenAI 兼容协议；Google 图生图待其 edit 接口稳定后再接。

## 2026-12-09｜Studio 视觉稿 v3（Google / Material 3 风格）

- 模块：`design/studio-google.html`（新增）、`design/shot-light.png`、`design/shot-dark.png`
- 变更：
  - 按 Material 3 语义色板做一版纯静态视觉稿：中性表面四级（surface / surface-2 / surface-3 / surface-sunk）、单一强调蓝（亮 #0b57d0、暗 #a8c7fa）、三级阴影、12/16/24/28 圆角、8pt 间距、5 档字号（11/12/13/14/16）。
  - 去掉现有实现里的极光径向渐变、玻璃拟态、渐变按钮与渐变标题字；状态只靠色阶与细描边表达。
  - 骨架改为「左侧图标栏 72px + 顶栏 56px + 满高画布 + 右侧检查器 340px + 状态条 30px」；画布内含简报 / 图片 / 视频 / 交付物四类卡片、底部输入条与缩放控件。
  - 亮暗两套共用同一套 CSS 变量，主题用 `data-theme` 切换；卡片选中、视图分段、检查器页签、比例选择均有交互。
- 验证：本地 `file://` 在 1600×1000 下截图核对亮暗两套，版式、对比度与卡片状态正常。
- 备注：仅视觉稿，未改 `src/studio` 现有代码与线上入口；确认方向后再把 CSS 变量与组件原语落到 React。

## 2026-12-09｜Studio UI v3：深色专业工具风落地（B 方案）

- 模块：`src/studio/ui/tokens.css`（新增）、`src/studio/ui/theme.tsx`、`src/studio/ui/studio.css`、`src/studio/ui/i18n.ts`、`src/studio/StudioApp.tsx`、`src/studio/canvas/StudioCanvas.tsx`、`src/studio/cards/CardBody.tsx`、`src/studio/cards/StudioCardShape.tsx`、`src/studio/panels/ModelMarketPanel.tsx`、`design/studio-v3-*.png`
- 变更：
  - 新增令牌层 `tokens.css`：中性表面四级 + 单一强调蓝（暗 `#8ab4f8` / 亮 `#0b57d0`）、三级阴影、10/14/20 三档圆角、五档字号；删除极光径向渐变、玻璃拟态、渐变按钮与渐变标题；默认主题改为 dark，亮色仍可选。
  - `theme.tsx` 的 Palette 改为语义类名（`s-surface` / `s-text-2` / `s-primary` …），组件不再写死色值；亮暗由 `.studio-root[data-theme]` 切换。
  - `StudioApp` 重做外壳：64px 图标栏 + 56px 应用栏（标题 / BYOK / 连接状态 / 返回旧版 / 保存）+ 满高画布 + 340px 检查器 + 30px 状态条；状态文案 6 秒后自动回到「厂商 · 模型」。
  - 画布：透出 Studio 点阵底；隐藏 tldraw 自带工具条与页面菜单，避免与底部输入条抢位；选中色改为 Studio 强调色；输入条重做为「类型切换 + 文本 + 发送」。
  - 卡片：改为「标题行（类型图标 + 标题 + 状态）/ 内容区」结构，标题取提示词前 26 字；修复 tldraw v5 `getIndicatorPath` 缺失导致的渲染崩溃（原 `indicator()` 在 v5 不再被调用）。
  - 模型市场：厂商瓦片、密钥区、模型列表统一到新令牌；自定义厂商与密钥操作逻辑不变。
- 验证：`tsc --noEmit` 仅剩 `architect/` 旧副本的既有报错（本次文件零错误）；`vite build` 成功（Studio 分包 1.91MB）；本地 dev 在 1600×1000 下截图核对暗色 / 亮色、卡片生成与状态回填。
- 备注：tldraw 免费版固定显示 “Get a license for production” 水印，商用需购买 licenseKey；本轮未部署，旧界面 `App.tsx` 尚未套用这套令牌。

## 2026-12-09｜全应用换皮（第一批：全局皮肤 + 外壳 + 首页）

- 模块：`src/styles/skin.css`（新增）、`index.tsx`、`components/Layout.tsx`、`components/ConversationView.tsx`、`components/UnifiedInput.tsx`、`design/legacy-skin-*.png`
- 变更：
  - 新增全局皮肤层：覆盖 Tailwind v4 调色板变量（white / slate / gray / indigo / emerald / amber / rose）与旧主题变量（`--theme-primary`、`--bg-*`、`--text-*`、`--border-*`），旧界面 35 个组件不改代码即统一到深色专业工具风；亮色同步一套映射。
  - 去掉渐变标题字（`.text-gradient-theme` 改纯色）、渐变按钮压成实心强调色、旧发光阴影收敛为一级阴影、滚动条统一。
  - `Layout`：侧栏 240px，去模糊与投影；品牌区改小头像 + 13px 标题；新建对话改为中性实心按钮；魔法学校去紫色改强调蓝；公司信息区收紧。
  - `ConversationView`：删除欢迎页两层径向光晕与 logo 光晕，logo 改 56px 圆角方块，标题 20px / 600，模式按钮改 36px 中性描边。
  - `UnifiedInput`：输入面板圆角 16、去大阴影、聚焦描边改强调色。
- 验证：`vite build` 通过；本地 dev 截图核对聊天首页、图像生成、视频工作台三屏；暗色为主，亮色变量已备好。
- 备注：按用户要求只在本地开发，未部署、未推远端。第二批待做：聊天气泡、生成结果卡、设置面板、视频工作台字号与间距细化。

## 2026-12-09｜全应用换皮（第二批：气泡、工作台令牌、输入区）

- 模块：`components/ConversationView.tsx`、`components/UnifiedInput.tsx`、`src/styles/videoWorkbenchTokens.css`、`src/styles/skin.css`
- 变更：
  - 气泡：头像缩到 32px 并去渐变，用户头像改强调色淡底；气泡改 14px 圆角、13.5px 正文 / 1.65 行高，用户淡蓝底、助手卡片底，去掉 `card-hover` 位移与双层阴影。
  - 视频工作台令牌对齐新色板（背景 / 描边 / 三级文字 / 强调 / 语义色），面板阴影收敛为一级；10px 标签统一提到 11px，次级文字对比度提高。
  - 输入区宽度 `max-w-5xl` → `max-w-4xl`，全局 placeholder 颜色提到 `text-tertiary`。
- 验证：`vite build` 通过；本地聊天首页截图确认输入区宽度与占位文字对比度；视频工作台只改令牌数值，未动组件结构。
- 备注：设置面板仍有 6 套旧主题色（indigo / ocean / forest / sunset / minimal），与新的单强调色冲突，建议下一步收敛为「暗 / 亮」两套再加一个强调色选项；重绘与设置面板尚未逐项走查。

## 2026-12-09｜主题收敛为亮 / 暗 / 随系统 + Studio 升级开发计划

- 模块：`types.ts`、`App.tsx`、`components/Layout.tsx`、`components/SettingsPanel.tsx`、`i18n/locales.ts`、`DOCS/Studio升级开发计划-2026-12-09.md`（新增）
- 变更：
  - `AppTheme` 收敛为 `light | dark | system`；新增 `resolveThemeMode` / `applyThemeToDocument`，统一写 `data-theme` 与旧版 `dark` / `light-mode` 类，兼容 Tailwind 与旧组件。
  - 设置面板 6 套配色改为三张卡片（明亮 / 暗黑 / 随系统），删除独立亮暗开关；侧栏快速切换按当前实际显示切到相反一档；system 下监听系统明暗变化。
  - 旧存档里的 indigo / ocean / forest / sunset / minimal 自动回落 dark。
  - 新增《Studio 升级开发计划》：六条要求 → 画布/知识/员工/任务单四层模型，P0–P4 分期、数据模型、接口、验收与 8 个待拍板决策。
- 验证：本次改动文件 `tsc` 零错误；`vite build` 通过；本地设置面板截图确认三档主题。
- 备注：按用户要求只在本地开发，未部署、未推远端；计划文档第 9 节列出 8 个决策点，确认后再进入 P0 实施。

## 2026-12-09｜UI 换皮第三批：设置面板、图片结果、重绘弹窗

- 模块：`components/SettingsPanel.tsx`、`components/ConversationView.tsx`、`components/InpaintEditor.tsx`
- 变更：
  - 设置面板：弹窗 88vh / 圆角 18 / 去背景模糊与重阴影；标题 15px、副标题 12px、图标 32px；左侧导航 208px、行高 36px，选中态改为强调色淡底；内容区内边距 32→24、分组间距 32→24。
  - 主题预览：2px 描边改 1px，色块与按钮缩到 36px / 12px 字号，进度条去掉发光。
  - 图片结果：主图容器与图片统一 12px 圆角，去掉白 10% 描边与重阴影，操作栏间距收紧。
  - 重绘弹窗：硬编码 `#111111` 改语义底色，去背景模糊，圆角 16、阴影收敛，标题栏高度与描边统一。
- 验证：`vite build` 通过；本地截图核对设置面板（三档主题、字号、语言、重置按钮）。
- 备注：重绘弹窗依赖图片入口，未截图验证；语气提示条（amber）仍用旧样式，下批统一。

## 2026-12-09｜UI 换皮第四批：正文色块、代码块、提示条、搜索图

- 模块：`components/ConversationView.tsx`、`components/SettingsPanel.tsx`、`src/styles/skin.css`
- 变更：
  - 正文：删除“长段落铺主题色圆角块”的做法，改为纯文本（13.5px / 1.7），错误文案用语义红；这是此前最重的“AI 味”来源。
  - 代码块：圆角 12→10，头部改用 `--bg-tertiary`，代码文字从绿色改为正文色，复制按钮 hover 用中性底。
  - 提示条：新增 `.notice` / `.notice--warn` 统一组件样式，设置面板字号提示改用该类，去掉刺眼的 amber/10 大色块。
  - 搜索图缩略图：圆角 10、描边改语义色、hover 只换描边，去掉 amber 发光阴影。
- 验证：`vite build` 通过；本地设置面板截图确认提示条为“细描边 + 8% 底”的克制样式；代码块需真实消息触发，未截图。
- 备注：按用户要求本地开发，未部署、未推远端。剩余：视频工作台密度、移动端 390 宽走查。

## 2026-12-09｜UI 重设计计划 v4（Google / Apple 风格，去 AI 味）

- 模块：`DOCS/UI重设计计划-v4-2026-12-09.md`（新增）
- 内容：
  - 现状诊断 10 条：两套壳、首屏大空白、9–11px 小字、圆角与阴影失控、渐变/发光/emoji、侧栏塞官网内容、边框依赖、空态与列表同权、tldraw 默认 UI、信息架构缺位。
  - 参考基准：Google 的表面层级 / 导航栏 / 分段控件 / 状态层 / 8dp 网格；Apple 的大标题 / 发丝线 / 克制材质 / 留白 / 短动效；明确列出不学项。
  - 设计系统：6 档字号、4 档间距、3 档圆角、2 级阴影、单一强调色、12 个组件规格与四态。
  - 信息架构：Rail 64 + Topbar 56 + 主内容 + Inspector 360 + Dock 40；九类画布卡片与连线语义。
  - 6 屏线框（画布/知识/员工/任务/交付/设置）、与六条要求对应、亮暗策略、四档断点与可达性。
  - 分期：UI-0 令牌与组件 3 人日 → UI-1 壳 2 → UI-2 画布 4 → UI-3 四屏 6 → UI-4 经典版 3 → UI-5 主题响应式 2，共 20 人日。
  - 验收清单、代码落点、风险与 6 个待决策。
- 验证：仅文档，无代码改动。
- 备注：本计划取代此前逐屏换皮路线，现有 `tokens.css` / `skin.css` 可迁移复用；确认决策后从 UI-0 开始（先出 `#/kit` 预览页锁视觉）。

## 2026-12-09｜UI-0：设计系统令牌、组件原语与 #/kit 预览页

- 模块：`src/ui/tokens.css`（新增）、`src/ui/{Button,IconButton,Card,Chip,TextField,Tabs,Segmented,ListRow,Sheet,Dialog}.tsx`（新增）、`src/kit/KitPage.tsx`（新增）、`index.tsx`、`design/kit-{light,dark,sheet}.png`
- 变更：
  - 新增 v4 令牌：亮色优先、暗色同等规格；6 档字号（11/12/14/16/20/28）、4 档间距、3 档圆角、2 级阴影、单一强调色；全部 `kb-` 前缀，不覆盖旧皮肤。
  - 10 个组件原语：Button（primary/tonal/ghost/danger + loading/disabled）、IconButton、Card、Chip（5 种语气）、TextField、Tabs、Segmented、ListRow、Sheet、Dialog（Esc 关闭 + 遮罩 + portal）。
  - 新增 `#/kit` 预览页：颜色、字号、按钮、图标、Chip、表单、导航、列表与卡片、浮层、间距与圆角；顶部可切换亮/暗。
  - `index.tsx` 增加 `#/kit` 懒加载路由，旧入口不受影响。
- 验证：`vite build` 通过；本地 1600×1000 截图核对亮色、暗色与右侧 Sheet；内容区 1080 居中。
- 备注：本轮只建系统与预览，不改业务页面；下一步 UI-1 做应用壳（Rail / Topbar / Inspector / Dock），再把 Studio 与经典版接进去。

## 2026-12-09｜UI-1 应用壳：Rail / Topbar / Inspector / Dock，Studio 接入

- 模块：`src/shell/AppShell.tsx`（新增）、`src/shell/shell.css`（新增）、`src/ui/tokens.css`、`src/studio/StudioApp.tsx`、`design/shell-studio-{light,dark}.png`
- 变更：
  - 新增统一应用壳：64px Rail（图标 + 选中条 + 底部工具）+ 56px Topbar（标题/副标题/中部/操作插槽）+ 主内容 + 360px Inspector（可关）+ 40px Dock；<1280 时 Inspector 变覆盖层，<768 隐藏 Rail 与 Dock。
  - 令牌作用域扩展为 `:root, .kb-root` 与 `:root[data-theme=dark], .kb-root[data-theme=dark]`，壳内可独立切主题。
  - Studio 从自带 rail/topbar 迁到 AppShell：导航改为“画布 / 模型”，模型市场进 Inspector，保存与返回进 Topbar，厂商与模型进 Dock；业务逻辑（任务、画布、密钥）未改。
  - 登录提示条改为内联样式，避免依赖旧 `skin.css`。
- 验证：`vite build` 通过；本地 1600×1000 截图核对 Studio 亮/暗两套，Rail/Topbar/Inspector/Dock 均正常。
- 备注：经典版尚未接入同一壳（计划 UI-4）；tldraw 免费版水印仍在。

## 2026-12-09｜UI-2 画布卡片与属性检查器

- 模块：`src/studio/cards/CardBody.tsx`、`src/studio/cards/StudioCardShape.tsx`、`src/studio/canvas/StudioCanvas.tsx`、`src/studio/panels/CardInspector.tsx`（新增）、`src/studio/StudioApp.tsx`、`design/ui2-card-inspector.png`
- 变更：
  - 卡片改用 kb 令牌：标题行（类型图标 + 标题 + 状态点）、内容区、底部元信息（类型 / 字数）；圆角 12，状态用语义点色，错误块统一细描边。
  - 画布把选中卡片上报外壳：`onSelectionChange` 订阅 tldraw 的 document + session 两个作用域，任务回填后属性同步刷新。
  - 检查器拆为「属性 / 模型市场」两个页签：属性页显示类型、状态、提示词（可复制）、回答、错误与产物入口；选中卡片自动打开并切到属性页。
  - 卡片刻度与外壳统一：shape 圆角 14→12，与 `--kb-r2` 对齐。
- 验证：`vite build` 通过；本地 1600×1000 实测建卡 → 完成 → 选中 → 属性页同步，卡片与检查器视觉均使用新令牌。
- 备注：知识 / 员工 / 任务 / 交付四类新卡片依赖后端 P1–P2，放在 UI-3 与升级计划同步做；tldraw 水印仍在。

## 2026-12-09｜UI-3 四屏：知识 / 员工 / 任务 / 交付

- 模块：`src/studio/screens/{mock.ts,ScreenHeader.tsx,KnowledgeScreen.tsx,AgentsScreen.tsx,TasksScreen.tsx,DeliverablesScreen.tsx}`（新增）、`src/studio/StudioApp.tsx`、`design/ui3-{knowledge,agents,tasks,deliverables}.png`
- 变更：
  - Rail 扩展为 画布 / 知识 / 员工 / 任务 / 交付 / 模型 六个入口；前五个切换主内容，模型入口回到画布并打开检查器。
  - 知识库：左侧来源列表（类型图标、片段数、状态点），右侧详情、关键片段引用、技能开关。
  - 数字员工：5 个角色卡片，展示模型、知识域、启停开关与最近运行次数。
  - 任务单：四列看板（待拆解 / 进行中 / 待审核 / 已完成），卡片含标签、负责员工与预估成本。
  - 交付物：三列画廊，展示类型、版本、审核态与下载入口。
  - 数据全部为本地 mock，按钮点击只在 Dock 提示“接入 P1/P2 后可用”，不发请求。
  - 顶栏 BYOK 只在画布视图显示；任务卡负责员工名加省略号，避免撑破卡片。
- 验证：`vite build` 通过；本地 1600×1000 逐屏截图核对，Rail 选中态、标题、空态与暗色一致。
- 备注：四屏为版式与信息架构验收用，接口就绪后把 mock 换成真实数据；当前文案以中文为主，英文待随接口一起补。

## 2026-12-09｜UI-4 经典版接入应用壳（聊天 + 视频）

- 模块：`src/shell/AppShell.tsx`、`src/shell/shell.css`、`components/Layout.tsx`、`components/ConversationView.tsx`、`components/VideoWorkbench.tsx`、`design/ui4-{chat,video}-shell.png`
- 变更：
  - AppShell 新增可选 240px 侧栏插槽（`.app-sidebar`），<1024 自动隐藏；Studio 不传侧栏，行为不变。
  - `Layout` 外壳重写为 AppShell：Rail 放 对话 / 渲染 / 视频，底部 主题 / 设置 / 头像；顶栏显示标题、模型状态点与名称、余额；侧栏保留品牌、新建对话、魔法学校、会话树。
  - 按既定决策移除侧栏底部的口号、公司信息与 ICP 备案（信息保留在设置的“关于”页）。
  - `ConversationView` 与 `VideoWorkbench` 根节点由 `h-screen` 改为 `h-full`，适配壳内容区高度。
- 验证：`vite build` 通过；本地 1600×1000 截图核对聊天页与视频页，Rail 选中态、侧栏、顶栏、余额均正常。
- 备注：视频工作台自带一条顶栏（生成 / 画布切换），当前与壳顶栏形成双层，下一步把视图切换并入壳顶栏；魔法学校策略组件在侧栏内直接展开。

## 2026-12-09｜UI-5 亮暗、断点与视频工具栏收尾

- 模块：`src/styles/skin.css`、`src/shell/shell.css`、`components/VideoWorkbench.tsx`、`design/ui5-{chat-light,chat-1024,chat-390,video-toolbar,sidebar-light}.png`
- 变更：
  - 亮色补丁：旧组件里的 `text-white/9…2`、`bg-white/5…10`、`border-white/*`、`placeholder-white/*` 在 `html[data-theme=light]` 下统一翻成深色透明度，聊天侧栏、树、视频面板在亮色下可读。
  - 侧栏断点从 1023 提到 1100：1024 宽时自动收起 240px 会话栏，只留图标栏。
  - 视频工作台的上下文工具栏从 48 压到 44，背景与描边改用 kb 令牌，视图切换改成胶囊分段，去掉旧蓝紫高亮。
- 验证：`vite build` 通过；1600×1000 亮色聊天、1024 断点、390 移动端、视频页四处截图核对。
- 备注：移动端目前只隐藏图标栏与状态条，还没有底部 Tab 导航（计划 UI-5 内，但需要新增组件）；亮色下旧组件的逐屏对比度仍需一次抽查。

## 2026-12-09｜默认入口切到 Studio（经典版移到 #/classic）

- 模块：`index.tsx`、`src/studio/StudioApp.tsx`、`design/default-studio.png`
- 变更：
  - 路由默认进入 Studio，不再需要 `#/studio`；经典版保留在 `#/classic`（或 `?classic=1`）。
  - Studio 的“返回旧版”与登录提示链接改指 `#/classic`，避免跳回 Studio 形成死循环。
- 原因：用户反馈“UI 还是旧版”，本地默认页此前仍渲染经典版（Studio 藏在 `#/studio`），线上则完全未部署。
- 验证：`vite build` 通过；本地打开根路径直接进入 Studio 画布，经典版 `#/classic` 可回退。
- 备注：线上仍是旧版，需部署后才会变；经典版聊天正文（欢迎页、消息流、输入区）仍未重做，只是换了壳。

## 2026-12-09｜API Key 用量监控与报警（不做计费）

- 模块：`database/key_usage.sql`（新增）、`backend/services/keyUsageService.js`（新增）、`backend/routes/keys.js`、`backend/services/jobRunner.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/UsageScreen.tsx`（新增）、`src/studio/StudioApp.tsx`、`DOCS/Studio升级开发计划-2026-12-09.md`、`design/usage-monitor.png`
- 变更：
  - 新增 3 张表：每日用量（请求/错误/输入输出 token/累计耗时）、Key 阈值、告警记录；告警按「Key + 类型 + 天」去重。
  - `keyUsageService`：任务结束后记录用量；按阈值评估——token / 请求数 80% 提醒、100% 严重，错误率超阈值（当天请求 ≥5）提醒；全程 try/catch，监控失败不影响任务。
  - `jobRunner`：成功与失败都记账，失败计入错误数；本地导出（PPT/HTML）不计。
  - 接口：`GET /api/keys/usage/summary`、`PUT /api/keys/usage/limits`、`POST /api/keys/usage/alerts/:id/ack`。
  - 新界面「API 用量」：今日请求 / Token / 错误率汇总，按 Key 的用量条、近 7 天柱状、阈值编辑抽屉、报警列表与确认。
  - 升级计划第 9 节决策 6 改为「不做商业化、不做计费，只监控用量并报警」。
- 验证：后端三个文件 `node --check` 通过；`vite build` 通过；用量页用 mock 数据截图核对（告警、阈值、柱状图）。
- 备注：需先执行 `database/key_usage.sql`；当前报警只在站内展示，邮件通知未接；经典版不再重做。

## 2026-12-09｜P0 任务可靠性：取消 / 重试 / 重启恢复

- 模块：`database/job_reliability.sql`（新增）、`backend/services/jobRunner.js`、`backend/routes/jobs.js`、`src/studio/api/studioClient.ts`、`src/studio/cards/{types.ts,StudioCardShape.tsx}`、`src/studio/canvas/cardJobs.ts`、`src/studio/panels/CardInspector.tsx`
- 变更：
  - 任务表新增 `attempts`（可重复执行的迁移），最大尝试 3 次；新增 `(user_id,status,created_at)` 索引。
  - 取消：排队中直接置 `cancelled`；执行中打标，任务在下一个检查点终止（上游请求无法中断，结果不会写入）。
  - 重试：失败/取消的任务重置为 `queued` 并重新入队，超过 3 次拒绝。
  - 重启恢复：`running` 任务按尝试次数回到队列，只有超过上限才判失败；启动时把 `queued` 任务重新入队（上限 200）。
  - 接口：`POST /api/jobs/:jobId/cancel`、`POST /api/jobs/:jobId/retry`，含归属校验与状态码。
  - 卡片保存 `jobId`，检查器在“生成中”时提供“停止生成”，取消请求经接口生效，卡片随轮询落到失败/取消态。
- 验证：`node --check` 通过；`vite build` 通过；本轮未连真实 MySQL 做重启演练（需先执行迁移）。
- 备注：模型目录动态化（P0 剩余项）尚未做；重试入口暂未放到界面，接口已可用。经典版不动。

## 2026-12-09｜P0 模型目录动态化

- 模块：`backend/providers/{openaiCompatible,google,anthropic}.js`、`backend/services/modelCatalogService.js`（新增）、`backend/services/providerRegistry.js`、`backend/routes/providers.js`、`src/studio/api/studioClient.ts`、`src/studio/panels/ModelMarketPanel.tsx`
- 变更：
  - 三个协议适配器的 `testKey` 除 sample 外返回完整模型清单（上限 200）。
  - 新增模型目录服务：用用户自己的 Key 拉 `/models`，按模型 ID 推断能力（chat/vision/image/video/embedding），写入 `kbit_provider_registry.meta_json` 缓存。
  - 厂商列表优先使用已刷新的动态模型（`modelsSource: live`），未刷新时回落内置目录；`GET /api/providers` 不受影响。
  - 新增接口 `POST /api/providers/:providerKey/refresh-models`，含厂商不存在、未配置 Key、上游无模型、401、限流等错误码。
  - 模型市场密钥区新增「刷新模型」按钮，成功后提示更新数量并刷新列表。
- 验证：后端三个文件 `node --check` 通过；`vite build` 通过；未连真实上游 Key 实测（需你配置 Key 后点一次刷新）。
- 备注：内置目录仍是兜底；能力推断基于模型 ID 规则，个别模型可能标错，后续可在界面上手工改。P0 到此完成。

## 2026-12-09｜开发阶段：Agnes 免费模型接入 Studio（生图 / 视频）

- 模块：`backend/providers/catalog.js`、`backend/providers/agnes.js`（新增）、`backend/providers/index.js`、`backend/services/providerRegistry.js`、`backend/services/jobRunner.js`、`backend/routes/jobs.js`、`src/studio/api/studioClient.ts`、`src/studio/panels/ModelMarketPanel.tsx`
- 变更：
  - 厂商目录新增「Agnes 试用」：`agnes-image-2.5-flash` / `agnes-image-2.1-flash`（生图）、`agnes-video-2.5-flash`（视频，720P、4–5 秒），标记 `platform: true`。
  - 新增 Agnes 适配器：复用现有 `agnesService` 与多 Key 池，图片直接落盘为 b64 文件，视频提交后轮询到完成再下载。
  - 平台厂商不需要用户 Key：任务创建跳过密钥校验，执行时 `apiKey` 为空；厂商列表里显示「平台试用」且已配置。
  - 模型市场对平台厂商改为一句说明，不显示密钥输入框；其余厂商行为不变。
- 配置：服务器 / 本地后端 `.env` 需要 `AGNES_API_KEY` 或 `AGNES_API_KEYS`，重启后端后即可在模型市场选择「Agnes 试用」。
- 验证：相关后端文件 `node --check` 通过；`vite build` 通过；未在本机真实调用 Agnes（需配 Key 后建一张图片卡/视频卡实测）。
- 备注：Agnes 免费额度与队列有限，开发阶段用作默认通道；正式上线前需确认免费政策与限流。

## 2026-12-09｜P1 知识层：导入、切分、检索、技能

- 模块：`database/knowledge.sql`（新增）、`backend/services/knowledgeService.js`（新增）、`backend/routes/knowledge.js`（新增）、`backend/server.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/KnowledgeScreen.tsx`、`design/knowledge-real.png`
- 变更：
  - 三张表：来源、分块、技能；可重复执行。
  - 导入：单文件 ≤2MB，按内容 SHA-256 去重；段落优先切分，块 900 字、重叠 120，单来源上限 500 块。
  - 检索：关键词命中 + 来源标题加权，返回前 8 条片段与出处；空查询与超长查询有校验。
  - 技能：手动新建（风格/清单/模板），可启用/停用、删除；停用后不参与生成（预留注入点）。
  - 接口：`POST/GET/DELETE /api/knowledge/sources`、`GET /sources/:id`、`GET /search`、`GET/POST/PATCH/DELETE /skills`。
  - 知识页改为真实数据：资料列表、片段详情、搜索、技能开关与新建，空态与错误态齐备。
- 验证：`node --check` 通过；`vite build` 通过；用 mock 接口在 1600×1000 截图核对列表、片段、技能。
- 备注：当前只支持 txt / md / html / json / csv；PDF / DOCX 需要加解析依赖后再开；技能尚未自动注入生成上下文（下一步）。

## 2026-12-09｜P1 知识注入生成链路

- 模块：`backend/services/knowledgeService.js`、`backend/services/jobRunner.js`、`src/studio/canvas/cardJobs.ts`
- 变更：
  - 新增 `buildContext(userId, query)`：取启用技能（最多 6 条，每条 300 字）+ 关键词相关片段（默认 4 条，每条 500 字），总长上限 4000 字；任一步失败返回空上下文。
  - 对话类任务执行前自动注入：把上下文拼成一条 system 消息放在最前，标记「生成时必须遵守」；`useKnowledge: false` 可显式关闭；注入失败只告警，不影响任务。
  - 卡片侧：对话、PPT 大纲、HTML 页面三类任务默认带 `useKnowledge: true`；图片与视频暂不注入。
- 验证：`node --check` 通过；`vite build` 通过；需要真实知识表与启用技能后做一次对话实测。
- 备注：注入内容是纯文本提示，不做向量检索；PDF/DOCX 仍未支持；下一步可做“引用出处”标记与前端开关。

## 2026-12-09｜P1 知识层：PDF / DOCX 解析

- 模块：`backend/package.json`（新增依赖）、`backend/services/knowledgeService.js`、`backend/routes/knowledge.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/KnowledgeScreen.tsx`
- 变更：
  - 新增依赖 `pdf-parse@1.1.1`、`mammoth@1.8.0`（仅后端，本地已安装）。
  - 新增 `POST /api/knowledge/upload`（multipart，multer 内存存储，单文件 ≤10MB）：按扩展名解析 PDF / DOCX / HTML，再走原有切分入库流程。
  - 解析失败、空文本（扫描件/加密件）、格式不支持、超限都有明确错误码。
  - 知识页文件选择器加入 `.pdf` / `.docx`；PDF/DOCX 走上传接口，文本类保持前端直传。
  - 单文件上限从 2MB 放到 10MB。
- 验证：`node --check` 通过；`vite build` 通过；未用真实 PDF/DOCX 做端到端解析（需要你上传一份确认）。
- 备注：扫描版 PDF 没有文本层，会返回“没有解析出文本”；OCR 暂不做。部署时后端需要重新 `npm install`。

## 2026-12-09｜P1 本地目录导入（E:\media 只读、图片引用原路径）

- 模块：`database/knowledge_import.sql`（新增）、`backend/services/knowledgeImportService.js`（新增）、`backend/services/jobRunner.js`、`backend/routes/jobs.js`、`backend/.env.example`、`src/studio/api/studioClient.ts`、`src/studio/screens/KnowledgeScreen.tsx`
- 变更：
  - 新增增量清单表 `kbit_knowledge_import_files`（path + size + mtime）与图片资产表 `kbit_knowledge_assets`（只存原路径与说明，不复制文件）。
  - 新增目录导入服务：只读白名单 `IMPORT_ROOTS`（默认 `E:\media`），递归扫描并忽略 `.obsidian`、`_system`、`.git`、`node_modules` 等；md/txt/json/csv/html 走文本切分，pdf/docx 走解析，图片只登记。
  - md 笔记解析 `![[图片]]` 与 `![](路径)`，把图片登记为资产，说明取笔记文件名；图片不复制，引用原路径。
  - 单次最多处理 300 个新文件，未变化文件按 size+mtime 跳过，可重复执行续跑；超过 10MB 的文档记失败。
  - 新增任务类型 `knowledge_import`：不需要厂商与密钥，进度写回任务表，支持取消（任务级）。
  - 知识页新增「导入目录」按钮与对话框：填路径 → 开始导入 → 轮询显示进度与导入/跳过/失败/关联图片数；完成后自动刷新列表。
- 验证：`node --check` 通过；`vite build` 通过；未对 `E:\media\redbook` 真实跑（需要建表并启动后端）。
- 备注：17,142 个文件 / 约 2GB，第一次需分批多次点击（每次 300 个新文件）；缩略图与图像说明增强留到下一步。
- 补充：独立图片不占导入配额、不做清单写入，只有被笔记引用时才登记资产，避免 1.3 万张图把前几十次配额吃光。

## 2026-12-09｜P1 第 2 步：来源详情显示关联图片

- 模块：`backend/services/knowledgeService.js`、`backend/routes/knowledge.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/KnowledgeScreen.tsx`
- 变更：
  - `GET /api/knowledge/sources/:id` 返回值新增 `assets`（最多 60 张，含名称、说明、大小）。
  - 新增 `GET /api/knowledge/assets/:id/file`：校验归属与白名单目录后流式返回原图，`Cache-Control: private, max-age=86400`；路径越界、文件丢失、无权限分别报错。
  - 前端新增 `knowledgeAssetUrl(id)`（带 sessionToken 查询参数，img 标签可用）。
  - 知识来源详情新增「关联图片」网格：懒加载、4:3 裁切、说明取笔记文件名；无图时显示空态。
- 验证：后端 `node --check` 通过；`vite build` 通过；未接真实 vault 做图片加载测试。
- 备注：缩略图仍是原图直出，单张较大时首屏会慢；后续可加 jimp 压缩缓存。

## 2026-12-09｜P2 数字员工与任务单（拆解 / 看板 / 审核）

- 模块：`database/p2_agents_briefs.sql`（新增）、`backend/services/agentService.js`（新增）、`backend/services/briefService.js`（新增）、`backend/routes/agents.js`（新增）、`backend/routes/briefs.js`（新增）、`backend/server.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/{AgentsScreen,TasksScreen}.tsx`、`design/p2-{agents,tasks}.png`
- 变更：
  - 三张表：员工、任务单、任务项；可重复执行。
  - 员工：首次访问自动种入 5 个角色（策略 / 视觉 / 分镜 / 版式 / 前端），支持新建、启停、改提示词、删除。
  - 任务单：新建（标题 / 行业 / 甲方原文），模板化拆解为 7 个任务项并按角色分派；看板四列（待开始 / 进行中 / 待审核 / 已完成），支持开始、提交审核、通过、退回。
  - 接口：`/api/agents` CRUD、`/api/briefs` 列表/创建/详情/拆解、`/api/briefs/items/:id` 状态与审核更新。
  - 界面：员工卡片墙与新建弹窗；任务单列表 + 看板；状态文案中文化。
- 验证：后端 `node --check` 通过；`vite build` 通过；员工页与任务单页用 mock 数据截图核对。
- 备注：任务项“执行”还未接生成任务（下一批：执行 → 产物 → 自动回填）；拆解目前是固定模板，AI 拆解后续替换。

## 2026-12-09｜P2 任务项执行与产物回填

- 模块：`backend/services/briefService.js`、`backend/routes/briefs.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/TasksScreen.tsx`
- 变更：
  - `POST /api/briefs/items/:id/run`：按员工绑定的厂商/模型建对话任务；员工未绑定或没有 Key 时，自动回退到用户第一个可用的对话模型；都没有则返回 `NO_MODEL`。
  - 任务提示词 = 员工系统提示 + 任务单标题 + 甲方原文（截断 2000 字）+ 任务项指令；默认带知识注入（`useKnowledge: true`）。
  - `getBrief` 读取前自动同步执行中的任务项：任务成功 → `review` 并写入产物文本；失败/取消 → `failed` 并写入错误。
  - 前端「开始执行」按钮改为真实建任务；有执行中任务项时每 4 秒刷新一次看板；产物可点「查看产物」弹窗阅读。
- 验证：`node --check` 通过；`vite build` 通过；未接真实模型做端到端执行（需要配置 Key 或 Agnes 对话模型）。
- 备注：Agnes 试用通道不开放对话，任务执行需要用户自备对话 Key；后续可加“执行前确认预计用量”。

## 2026-12-09｜P2 AI 拆解任务单

- 模块：`backend/services/briefService.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/TasksScreen.tsx`
- 变更：
  - 新增 AI 拆解：优先用用户可用的对话模型，把标题、行业、交付物、甲方原文交给模型，输出 6–10 个任务项 JSON（标题 / 指令 / 角色 / 类型）。
  - 解析容错：去代码围栏、兼容 `{items:[]}` 与裸数组、校验标题、上限 12 项。
  - 失败回落：没有可用模型、任务失败、超时（60 秒）或 JSON 解析失败，自动用原固定模板，不阻塞用户。
  - 返回 `planSource`（ai / template / existing），前端提示“AI 拆解 N 项”或“已用模板拆解 N 项”。
- 验证：`node --check` 通过；`vite build` 通过；未接真实模型实测（需要对话 Key）。
- 备注：拆解请求同步等待最多 60 秒，本地可用；后续可改为后台任务 + 进度提示。

## 2026-12-09｜P3 任务项产物：PPTX / HTML 与交付物列表

- 模块：`database/p3_deliverables.sql`（新增）、`backend/services/deliverableService.js`（新增）、`backend/routes/deliverables.js`（新增）、`backend/server.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/{TasksScreen,DeliverablesScreen}.tsx`
- 变更：
  - 新增交付物表：标题、类型、文件地址、版本、审核状态、关联任务单/任务项。
  - 任务项文本 → 幻灯片：封面 + 按行分组（每页最多 4 条要点，最多 12 页）；文本 → HTML：标题 + 段落，深色单页模板。
  - 复用本地导出任务（ppt / html）生成文件；同步等待最多 30 秒，成功后写入交付物并自动递增版本。
  - 接口：`GET /api/deliverables`、`POST /api/deliverables/items/:id`（type=pptx|html）。
  - 任务卡片在待审核/已完成且已有文本产物时出现「PPTX」「HTML」按钮；交付物页改为真实数据，支持下载与审核状态展示。
- 验证：后端 `node --check` 通过；`vite build` 通过；未做端到端文件生成实测（需要先执行任务项）。
- 备注：文本转幻灯片是规则式切分，版式仍由现有本地模板决定；文件地址取决于 `STUDIO_PUBLIC_BASE` 配置。

## 2026-12-09｜P3 交付物：AI 分页与审核

- 模块：`backend/services/modelPicker.js`（新增）、`backend/services/{briefService,deliverableService}.js`、`backend/routes/deliverables.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/DeliverablesScreen.tsx`
- 变更：
  - 抽出 `modelPicker.chooseProvider`，任务执行与文件生成共用同一套模型选择（员工绑定优先，其次第一个可用对话模型）。
  - PPTX 生成前先让模型分页：8–12 页、每页 2–4 条要点、每条 ≤40 字，返回 JSON；解析失败或超时（60 秒）回落规则切分。
  - 生成结果显示分页来源（ai / rule）。
  - 交付物支持审核：`PATCH /api/deliverables/:id`（passed / rejected），卡片上提供通过/退回。
- 验证：`node --check` 通过；`vite build` 通过；未接真实模型实测分页效果。
- 备注：模型分页会多消耗一次对话调用，且请求同步等待；后续可把“生成 PPTX”整体挪到后台任务。

## 2026-12-09｜迁移与后端冒烟验证（修复两处 SQL）

- 模块：`database/key_usage.sql`、`database/p2_agents_briefs.sql`、`backend/services/deliverableService.js`
- 修复：
  - `p2_agents_briefs.sql` 的 `project_id` 少了一个反引号，导致 `kbit_briefs` 建表语法错误，已补。
  - `key_usage.sql` 里混入了一段来源不明的 `kbit_key_alert_deliveries`（含控制字符、字段残缺），与现有服务不匹配；整段删除，并按服务实际使用的字段重写三张表（`latency_ms`、`last_used_at`、`daily_tokens`、`daily_requests`、`error_rate_pct`、`alerts_enabled`）。
  - 交付物生成改为直接调用 `buildPptx` / `buildHtmlFile`，不再嵌套建任务，减少队列等待与死锁风险。
- 验证（本地 MySQL 8.0.46）：
  - 7 份迁移全部执行成功，`kbit_agents`、`kbit_briefs`、`kbit_brief_items`、`kbit_deliverables`、`kbit_knowledge_*` 均建表成功。
  - 后端启动成功，`/api/health` 返回 200；`/api/knowledge/sources`、`/api/agents` 未登录返回 401。
  - 目录导入冒烟：临时目录 2 个文本 + 1 张图，导入 2 个来源、1 条图片资产（说明取笔记名）、检索命中 1 条，随后清理。
- 备注：启动日志显示 `kbit_video_export_jobs` 表缺失（既有视频导出功能，不在本次范围）；Redis 已连接。

## 2026-12-09｜P4 项目入口：总图 / 设计条件 / 项目内工作

- 模块：`database/p4_projects.sql`（新增）、`backend/services/projectsService.js`（新增）、`backend/routes/projects.js`（新增）、`backend/server.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/ProjectsScreen.tsx`（新增）、`src/studio/StudioApp.tsx`、`src/studio/screens/TasksScreen.tsx`、`design/p4-projects.png`
- 变更：
  - 项目表补四列（可重复执行）：`design_conditions`、`master_plan_url`、`master_plan_name`、`master_plan_mime`。
  - 接口：`GET/POST /api/projects`、`GET/PATCH /api/projects/:id`、`POST /api/projects/:id/master-plan`（jpg/png/webp/pdf，≤10MB，存 studio 上传目录）。
  - 项目列表带任务单 / 资料 / 交付物计数；详情含最近任务单、总图预览与设计条件编辑。
  - 侧栏新增「项目」入口；项目详情可「在项目中工作」，顶栏显示当前项目并可一键退出。
  - 项目激活时新建任务单自动带 `project_id`，看板即属于该项目。
- 验证：`node --check` 通过；`vite build` 通过；`p4_projects.sql` 已在本地库执行成功；项目页用 mock 数据截图核对。
- 备注：知识库导入目录暂未带 `project_id`（项目资料计数会偏小）；总图上传已可用，PDF 以链接形式打开。

## 2026-12-09｜知识库绑定当前项目

- 模块：`backend/services/knowledgeImportService.js`、`backend/services/jobRunner.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/KnowledgeScreen.tsx`、`src/studio/StudioApp.tsx`
- 变更：
  - 目录导入任务接收 `projectId` 并写入来源；上传接口与文本导入同样带项目 ID。
  - 知识列表按当前项目过滤（`?projectId=`），检索也在项目范围内。
  - 切换项目时知识页自动清空选择并重新加载；项目「资料」计数随之准确。
- 验证：相关后端 `node --check` 通过；`vite build` 通过；未做真实导入（逻辑与已冒烟路径一致）。
- 备注：画布文档尚未绑定项目（下一步：保存/读取带 projectId，按项目切换画布）。

## 2026-12-09｜画布按项目隔离

- 模块：`src/studio/api/studioClient.ts`、`src/studio/canvas/StudioCanvas.tsx`、`src/studio/StudioApp.tsx`
- 变更：
  - `listDocuments` 支持 `projectId` 过滤；`saveDocument` 可带 `projectId`。
  - 画布保存时写入当前项目；最近文档记录按项目分开存（`studio-last-document-<id>`）。
  - 切换项目时重新加载该项目最近一次画布，并通过 `key` 重挂画布，避免串文档。
- 验证：`vite build` 通过；未做真实切换测试。
- 备注：切换项目会丢弃未保存的画布改动；后续可加“切换前自动保存”。

## 2026-12-09｜切换项目前自动保存画布

- 模块：`src/studio/StudioApp.tsx`
- 变更：新增 `switchProject`：在画布视图且已就绪时，切换项目（含退出项目）前先触发一次保存，保存失败也不阻塞切换；项目页与顶栏项目标识统一走同一入口。
- 验证：`vite build` 通过；未做真实切换测试。
- 备注：自动保存与立即重挂画布之间是串行等待，切项目会多几百毫秒。

## 2026-12-09｜术语更正：总图 → 现状地形图

- 模块：`src/studio/screens/ProjectsScreen.tsx`、`backend/routes/projects.js`、`backend/services/projectsService.js`、`src/studio/api/studioClient.ts`
- 变更：项目里的“总图”统一改为“现状地形图”（上传按钮、板块标题、空态、PDF 链接、错误提示）；空态补充“DWG 请先导出 PDF”。
- 备注：数据库列名仍是 `master_plan_*`（内部字段，前端已不出现“总图”字样），避免无谓迁移。

## 2026-12-09｜项目目录 + 地形图视觉解读

- 模块：`database/p5_project_site.sql`（新增）、`backend/services/visionService.js`（新增）、`backend/services/projectsService.js`、`backend/routes/projects.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/ProjectsScreen.tsx`
- 变更：
  - 项目表新增 `root_path`、`site_analysis`、`site_analysis_at`（可重复执行）。
  - 新建项目可填「项目目录」：创建/更新时校验目录存在且在 `IMPORT_ROOTS` 以内。
  - 项目详情显示目录，并提供「从目录导入资料」：后台创建 `knowledge_import` 任务，自动带上项目 ID。
  - 「AI 解读」：读取已上传的现状地形图（jpg/png/webp），按协议发送给视觉模型（Gemini inlineData / OpenAI image_url），输出边界、等高线与坡度、道路、周边与三条硬约束；结果写回项目，可一键「写入设计条件」。
  - 重新上传地形图会清空旧解读，避免错配。
- 验证：`node --check` 通过；`vite build` 通过；`p5_project_site.sql` 已在本地库执行成功；未接真实视觉 Key 实测。
- 备注：目前视觉解读只走 Google / OpenAI 协议（Claude 暂未接）；PDF 地形图不能直接读图，需图片版。

## 2026-12-09｜开发阶段视觉模型：OpenRouter Gemini 优先

- 模块：`backend/providers/catalog.js`、`backend/services/visionService.js`、`src/studio/screens/ProjectsScreen.tsx`
- 变更：
  - OpenRouter 目录补充 `google/gemini-2.5-flash`（识图），保留 2.0 Flash / GPT-4o / Claude。
  - `pickVision` 改为收集所有可用视觉模型后打分排序：OpenRouter +5、gemini +4、flash +1、Google 原生 +2、GPT-4o/Claude +1；开发阶段自动优先 OpenRouter Gemini Flash。
  - 地形图板块增加提示：AI 解读优先用 OpenRouter Gemini，需先在模型市场配置 Key。
- 验证：`node --check` 通过；`vite build` 通过；本机到 openrouter.ai:443 可达，但未用真实 Key 实测。
- 备注：OpenRouter 免费额度/模型可用性取决于账号；如失败会回落到其它视觉模型或报 NO_VISION_MODEL。

## 2026-12-09｜OpenRouter 视觉 Key 的 env 兜底

- 模块：`backend/services/visionService.js`、`backend/services/providerRegistry.js`、`backend/.env.example`
- 变更：
  - 用户没在模型市场配 OpenRouter 时，允许用 `OPENROUTER_API_KEY`（或 `OPENROUTER_KEY`）环境变量兜底，识图仍优先 Gemini Flash。
  - 厂商状态接口把 env 兜底显示为已配置（hint=env），界面不再提示缺 Key。
  - `.env.example` 增加 `OPENROUTER_API_KEY` 说明。
- 验证：`node --check` 通过；未用有效 Key 实测。
- 备注：用户提供的 `sk-...` Key 经 OpenRouter `/api/v1/key` 验证为 401（非 OpenRouter Key，形如 `sk-or-v1-...` 才有效）。

## 2026-12-09｜OpenRouter 免费识图接入并端到端验证

- 模块：`backend/providers/catalog.js`、`backend/providers/openaiCompatible.js`、`backend/services/visionService.js`、`src/studio/screens/ProjectsScreen.tsx`
- 变更：
  - OpenRouter 目录改为 `nvidia/nemotron-3.5-super-vl:free`（免费识图）、`openrouter/free`、Gemini 3.5 Flash（标注部分地区受限）、GPT-4o。
  - 识图打分：免费模型优先（Nemotron +10、free router +9、其他 free +7、OpenRouter +3）。
  - 推理型模型兼容：上游只返回 `reasoning` 时兜底作为文本，避免空输出；识图 maxTokens 提到 4000。
  - 已把有效 OpenRouter Key 写入本地 `backend/.env`（不入库），识图走 env 兜底。
- 验证：
  - `/api/v1/key` 200；
  - 付费 Gemini / GPT-4o 在本地区 403（模型地区限制），Gemini 2.5/2.0 已下架；
  - 免费 `nvidia/nemotron-3.5-super-vl:free` 识图成功；
  - `visionService.analyzeSite` 端到端通过：正确读出 120m×80m 红线、同心弧等高线、6m 道路、HOUSE 位置，并给出三条约束。
- 备注：Key 已在对话中暴露，建议轮换；轮换后只需改 `backend/.env` 的 `OPENROUTER_API_KEY`。

## 2026-12-09｜项目目录浏览器

- 模块：`backend/routes/projects.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/ProjectsScreen.tsx`
- 变更：
  - 新增 `GET /api/projects/browse?path=`：只读白名单目录，返回当前路径、上级、根目录与子目录（最多 200，忽略隐藏目录）；不传 path 时默认进入第一个允许根目录。
  - 新建项目弹窗的「项目目录」旁新增「浏览」：弹窗内逐级进入目录并「选择此目录」，与新建弹窗互斥切换，不叠加。
  - 项目详情目录行新增「更换目录」，同样用浏览器修改并保存。
- 验证：`node --check`、`vite build` 通过；目录浏览器用 mock 截图核对。
- 备注：浏览器只列目录，不列文件；根目录本身也可被选择。

## 2026-12-09｜路径放开到所有本地盘 + 新建文件夹

- 模块：`backend/services/pathPolicy.js`（新增）、`backend/services/knowledgeImportService.js`、`backend/routes/projects.js`、`backend/.env.example`、`src/studio/api/studioClient.ts`、`src/studio/screens/ProjectsScreen.tsx`
- 变更：
  - 路径策略独立：`IMPORT_ROOTS` 留空时允许所有本地固定盘（C/D/E…），填了才收紧到指定目录。
  - 目录浏览器支持直接输入任意路径「前往」，并新增「新建文件夹」（`POST /api/projects/mkdir`，名称做非法字符校验）。
  - 项目目录不再局限于 `E:\media`；新建与更换目录都可用。
  - `.env.example` 改为默认不限制。
- 验证：`node --check`、`vite build` 通过；`pathPolicy` 实测识别 C/D/E/H/Z 盘，`E:\media`、`C:\Windows` 均通过校验。
- 备注：这是本机开发应用，登录后可读到本机任意目录；如未来部署到公网，务必用 `IMPORT_ROOTS` 收紧，并关闭目录浏览接口。

## 2026-12-09｜一键启动 / 停止批处理

- 模块：`启动.bat`、`停止.bat`（新增）
- 变更：
  - `启动.bat`：用绝对路径 node 启动后端（3001）与 Vite（3000），等待后自动打开 Studio；两个黑窗口保持运行。
  - `停止.bat`：按端口 3000 / 3001 结束监听进程。
  - 批处理使用 GBK + CRLF（中文 Windows 双击不乱码），延迟用 ping 代替 timeout（避免重定向报错）。
- 验证：实际运行两个脚本，3000/3001 均能起来，停止后端口释放。
- 备注：若 node 路径变化，脚本会回退到 PATH 里的 `node`；Vite 用 `--strictPort`，端口占用会直接报错。

## 2026-12-09｜项目目录交互修复

- 模块：`启动.bat`、`src/studio/screens/ProjectsScreen.tsx`
- 变更：
  - 启动脚本先清理 3000/3001 旧进程再启动，避免旧后端占端口导致新接口不生效。
  - 目录浏览器报错改为**弹窗内显示**（原来只写状态栏），并提示「404 时用启动.bat 重启后端」。
  - 「新建文件夹」改为内联输入 + 创建/取消，不再依赖 `window.prompt`。
  - 增加盘符快捷入口（C:\ / D:\ / E:\ …），可直接跳转。
  - 路径输入支持回车前往；根目录本身可选择。
- 验证：`vite build` 通过；实际运行启动脚本，旧端口被清理、3000/3001 均能起来；停止脚本释放端口；`/api/projects/browse`、`/api/projects/mkdir` 路由存在（未登录 401）。
- 备注：排查时确认后端未重启是最常见原因，启动脚本已自动规避。

## 2026-12-09｜开发阶段免登录开关

- 模块：`backend/services/studioAuth.js`、`backend/.env.example`、`backend/.env`（本地，不入库）、`src/studio/api/studioClient.ts`、`backend/routes/projects.js`
- 变更：
  - 后端新增 `DEV_NO_AUTH=true` 开关：开启且无令牌（或令牌为 `dev-local`）时，以 `dev-local` 身份放行；关闭时仍走原鉴权。
  - 前端无会话时自动发送 `dev-local` 占位令牌；上传、图片地址同样使用。
  - 本地 `backend/.env` 已启用该开关；`.env.example` 标注生产必须关闭。
  - 目录浏览器隐藏 `$` 开头的系统目录。
- 验证：`/api/projects` 无令牌 200、`dev-local` 200；`/api/projects/browse` 200 并返回各盘符；`vite build` 通过。
- 备注：关闭登录只影响 Studio 系列接口；经典版与账号相关接口未改。上线前删除 `DEV_NO_AUTH` 或设为 false。

## 2026-12-09｜修复项目目录黑屏 + 简化新建项目

- 根因：`vite.config.ts` 的 dev 代理只登记了 providers/keys/jobs/studio 等路径，**没有 projects / knowledge / agents / briefs / deliverables**；这些请求被 Vite 回退成 `index.html`，前端拿到 HTML 当 JSON，目录列表为空、页面异常。
- 修复：
  - 补全 5 条本地代理（`/aitools/architect/api/{projects,knowledge,agents,briefs,deliverables}` → 3001，长超时）。
  - 新增全局 `ErrorBoundary`，渲染异常不再黑屏，显示错误堆栈与「重新加载」。
  - 目录浏览响应做空值归一化，避免字段缺失导致崩溃。
- 简化交互：
  - 「新建项目」只填名称与描述，创建后自动进入项目并切到画布。
  - 目录不再在创建时选择；项目详情里「项目目录」一行可「设置目录 / 更换目录」，浏览弹窗保留。
  - 项目详情始终显示目录状态（未设置时提示），不再隐藏入口。
- 验证：重启 Vite 后 `browse` 返回 JSON（C/D/E/H/Z 盘）；浏览器实测创建「冒烟项目」→ 自动进入画布，测试数据已清理。
- 备注：代理配置改动必须重启 Vite（启动.bat 会自动清端口重启）。

## 2026-12-09｜修复目录路径转义，重做新建项目交互

- 根因：`backend/middleware/validation.js` 对 `req.query` / `req.body` 统一做 `validator.escape`，反斜杠被转成 `&#x5C;`，导致所有带 `\` 的目录变成「目录不存在」。
- 修复：`SKIP_SANITIZE_KEYS` 增加 `path`、`rootPath`、`parent`，路径字段不再转义。
- 交互重做：
  - 项目页顶部两个入口：**新建项目**、**打开本地文件夹**。
  - 新建只填名称 + 可选说明 + 可选文件夹；创建后自动进入项目并切画布。
  - 「打开本地文件夹」先选目录，自动用文件夹名预填项目名（盘符根目录显示「E 盘项目」），确认后创建。
  - 文件夹选择抽成独立组件 `ProjectFolderDialog`：盘符、路径直达、逐级进入、上一级、新建文件夹、选择当前文件夹，单层弹窗。
  - 项目详情始终显示文件夹状态，可设置/更换/导入资料。
- 验证：`browse?path=E:\media` 返回 200 与子目录；UI 选 `E:\` 后新建弹窗预填「E 盘项目」与路径；`vite build` 通过。
- 备注：新建项目文件 361 行、选择器 167 行，均在 500 行内；README 尚未补 Studio 模块清单，下次一并更新。

## 2026-12-09｜改用 Windows 原生文件夹选择框

- 模块：`backend/services/nativeFolder.js`（新增）、`backend/routes/projects.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/ProjectsScreen.tsx`
- 变更：
  - 新增 `POST /api/projects/pick-folder`：后端用 PowerShell + WinForms `FolderBrowserDialog` 弹出系统选择框，返回所选路径；取消返回 `cancelled`。
  - 新增 `POST /api/projects/open-folder`：`explorer.exe` 打开项目文件夹。
  - 两个接口仅本机可调用（`127.0.0.1/::1`），或显式 `ALLOW_NATIVE_PICKER=true`。
  - UI：「打开本地文件夹」「选择文件夹」「更换」改为直接弹系统选择框；应用内目录浏览保留为「浏览」兜底（系统框不可用时自动回退）。
  - 项目详情新增「打开文件夹」（资源管理器）。
- 验证：`node --check`、`vite build` 通过；WinForms 程序集加载正常；系统弹窗未在无人值守时实际点击。
- 备注：系统选择框是阻塞式请求，最长等待 5 分钟；远程部署时该接口天然被拒。

## 2026-12-09｜文件夹选择改用现代资源管理器样式

- 模块：`backend/services/pick-folder.ps1`（新增）、`backend/services/nativeFolder.js`
- 变更：
  - 不再用旧式 WinForms 树形框，改为 `IFileOpenDialog`（FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST），即 Win10/11 资源管理器同款文件夹选择框。
  - PowerShell 脚本独立成文件，C# COM 互操作编译后调用；支持新建文件夹、地址栏、快速访问。
  - 选择结果通过 SIGDN_FILESYSPATH 取真实路径；取消返回空，前端不报错。
  - 脚本支持 `-TestOnly` 只编译不弹窗，便于排查。
- 验证：`-TestOnly` 返回 compiled；`node --check`、`vite build` 通过；实际弹窗未在无人值守时点击。
- 备注：必须重启后端生效；若系统组件异常，前端会自动回退到应用内浏览。

## 2026-12-09｜修复文件夹选择总是回退到应用内浏览

- 根因：`ProjectsScreen` 新增的 `pickProjectFolder` / `openProjectFolder` **没有 import**，点击时抛 `ReferenceError`，被 catch 吞掉后走了应用内浏览兜底。
- 修复：
  - 补上两个 API 的 import；删除临时的调试日志。
  - 认证：开发模式（`DEV_NO_AUTH=true`）下，令牌无效或解析异常也回落到 `dev-local`，避免旧会话把请求打成 500。
  - `allowNative` 增加 `req.hostname` 本机判断，兼容 Vite 代理。
- 验证：点击「选择文件夹」只保留「新建项目」弹窗，系统文件夹选择框进程实际拉起（已手动结束），不再回退。
- 备注：这次是低级遗漏，已加日志排查后定位；后续新增 API 会先跑类型检查。

## 2026-12-09｜后端未启动时的错误提示

- 模块：`src/studio/api/studioClient.ts`
- 变更：`request` 捕获 fetch 网络异常，抛出 `NETWORK_ERROR`，提示「无法连接后端，请先运行 启动.bat（后端 3001）」，不再显示裸的 `Failed to fetch`。
- 验证：重启服务后 `/api/projects` 200，页面正常加载；`vite build` 通过。
- 备注：用户看到 Failed to fetch 是因为我测试后停掉了服务，现已重新启动。

## 2026-12-09｜P4 行业模板（5 套）

- 模块：`backend/services/templateService.js`（新增）、`backend/services/projectsService.js`、`backend/services/briefService.js`、`backend/routes/projects.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/ProjectsScreen.tsx`
- 变更：
  - 新增 5 套模板：建筑/空间、品牌/营销、电商、教育、游戏；每套含任务项、角色与交付物，游戏只做文档/提案级。
  - 项目创建可带 `templateKey`，写入 `template_key`；项目详情显示模板名。
  - `GET /api/projects/templates` 返回模板摘要。
  - 任务单拆解：项目有模板时直接用模板任务（`planSource=template:<key>`），不再调 AI；无模板仍走 AI/兜底。
  - 拆解前先确保默认员工存在，模板任务能正确分派角色。
  - 新建项目弹窗增加模板选择（自由 + 5 套）。
- 验证：接口返回 5 套模板；建「模板冒烟」+ brief → 拆解得到 8 项、`template:architecture`、首项分派「策略顾问」；测试数据已清理；`vite build` 通过。
- 备注：模板任务为预置文本，后续可按项目内容让 AI 微调；README 仍待补 Studio 模块清单。

## 2026-12-09｜建筑模板端到端跑通（执行 → 交付）

- 模块：`backend/services/modelPicker.js`、`backend/routes/jobs.js`、`backend/services/jobRunner.js`、`backend/.env(.example)`
- 变更：
  - 开发阶段允许用 `OPENROUTER_API_KEY` 兜底对话任务：模型选择回落到 `openrouter/free`，任务创建与执行跳过用户 Key 校验。
  - `STUDIO_PUBLIC_BASE` 本地设为 `http://localhost:3001`，交付物链接不再指向生产域名。
- 验证（真实接口）：
  - 建建筑模板项目 → brief → 拆解 8 项（`template:architecture`）；
  - 执行首项「场地与约束」，OpenRouter 免费模型返回结果，状态进入 `review`；
  - 生成 PPTX v1，交付物列表可查；
  - 测试项目/任务单/交付物已清理，后端已重启加载新配置。
- 备注：免费模型速度一般，单任务约 20–60 秒；正式使用建议配付费 Key。

## 2026-12-09｜P4 收尾：四套模板验证 + README 同步

- 模块：`readme.md`、模板验证脚本（临时）
- 变更：
  - README 增加「数字工作室」中英双语章节：模块清单、行业模板、开发开关、本地启动。
  - 其余四套模板跑拆解验证：品牌 7 项、电商 7 项、教育 7 项、游戏 8 项，全部 `template:<key>` 且角色已分派。
  - 验证用项目已清理。
- 备注：P4 完成；下一步 P5（部署与验收准备），包括生产配置、迁移清单、安全检查。

## 2026-12-09｜P5 开始：验收与部署清单 + 冒烟脚本

- 模块：`DOCS/Studio-P5-验收与部署清单.md`（新增）、`tools/studio-smoke.mjs`（新增）、`readme.md`
- 变更：
  - 清单覆盖：上线必改配置、迁移顺序与备份、安全检查、8 步验收、回滚。
  - 冒烟脚本只读检查 7 个接口（health/providers/projects/templates/knowledge/agents/deliverables），失败即非 0 退出。
  - README 补充冒烟命令与清单链接。
- 验证：本机跑冒烟全部 PASS（7/7），响应均在 50ms 内。
- 备注：当前 `DEV_NO_AUTH=true`、`IMPORT_ROOTS` 为空，正式使用前必须按清单收紧。

## 2026-12-09｜P5 安全收口：路径默认收紧

- 模块：`backend/services/pathPolicy.js`、`backend/routes/projects.js`、`backend/.env.example`、`DOCS/Studio-P5-验收与部署清单.md`、`readme.md`
- 变更：
  - 路径默认只允许项目目录；全盘访问必须显式 `ALLOW_ANY_PATH=true`（本地 `.env` 已开启，生产删除）。
  - `browse / mkdir / pick-folder / open-folder` 增加本机与生产环境门禁：生产默认关闭，需 `ALLOW_LOCAL_FS=true`。
  - 清单与 README 补充两个新开关。
- 验证：无开关时默认根目录为项目目录；本地 `ALLOW_ANY_PATH=true` 下 `browse E:\media` 200；冒烟 7/7 PASS。
- 备注：安全默认不影响本地开发；上线按清单删 `ALLOW_ANY_PATH`、关 `DEV_NO_AUTH`。

## 2026-12-09｜P5 验收 8/8 通过

- 模块：`backend/services/keyUsageService.js`、`backend/services/jobRunner.js`、`DOCS/Studio-P5-验收记录-2026-12-09.md`（新增）
- 变更：
  - OpenRouter env Key 的调用按 `key_id=0` 记入用量；用量汇总补一条 `openrouter/env` 虚拟 Key。
  - `record` 允许 keyId 为 0，且不对虚拟 Key 做阈值评估，避免误报。
  - 新增验收记录（8 步结果、耗时、限制）。
- 验收结果：8/8 PASS，总耗时约 73 秒；创建项目、上传地形图、AI 解读、目录导入、模板拆解、任务执行、PPTX、用量全部通过。
- 清理：验收项目/任务/交付物已删；另清理 767 条孤立知识来源与 1131 条导入清单。
- 备注：验收用 `DEV_NO_AUTH=true`、`ALLOW_ANY_PATH=true`，生产按清单收紧。

## 2026-12-09｜真实案例跑通，修复无资料时的编造

- 模块：`backend/services/briefService.js`
- 真实数据：`E:\media\redbook\cases\2026-11-03_帕克城山地现代住宅鹿谷观景`（22 jpg + 2 txt + 1 json），导入 3 份资料（meta.json 56 段、案例介绍 11 段、英文原文 9 段）。
- 发现问题：项目没有地形图和设计条件时，执行任务会编造「退界 5m / 坡度 30° / 占地 40%」等资料中不存在的数值。
- 修复：
  - 执行任务时读取项目的设计条件与地形图解读并加入提示词；
  - 增加硬规则：只用已提供信息，缺失写「资料未提供，需补充」，禁止编造数值与规范条款；
  - 项目无地形图/设计条件时显式提示。
- 复测：同样任务输出全部改为「资料未提供，需补充」，并给出索取资料/踏勘/缺失清单三条行动建议。
- 遗留：案例图没有 md 引用，22 张图未登记为资产；meta.json 作为文本会带入较多冗余片段。

## 2026-12-09｜真实项目 001（Lindfield 独立住宅）跑通与修复

- 输入：`E:\test\project001\site.pdf`（2 页室内测绘：首层 / 下层）+ 甲方设计要求。
- 发现并修复：
  1. OpenRouter 推理模型把思维链当正文返回 → 请求加 `reasoning: { enabled: false }`，对话 maxTokens 提到 4096。
  2. 任务项尚未同步时生成交付物报 NO_OUTPUT → 交付物回退读取任务结果并回写任务项。
  3. 「禁止编造」规则误伤设计建议 → 区分为：事实缺失写「资料未提供」，设计建议可给但标注「建议值」且满足硬指标。
  4. 建筑模板新增「面积分配与房间表」任务，要求两层面积小计与总计等于 350㎡。
- 结果：
  - 面积表：一层 144㎡（客厅 32、餐厅 18、厨房 25、车库 36 等）+ 二层 206㎡（两套主卧套间、三间卧室、卫生间等）= 350㎡；
  - 覆盖 5 卧 5 卫、双主卧套间、大厨房连餐厅、双车位车库；
  - 交付物：面积表 PPTX、提案大纲 PPTX。
- 限制：该 PDF 是室内测绘，无红线、等高线、道路与周边信息，视觉模型正确返回「不可见」；地形高差与道路连接无法做实质设计，需补外部总图。
- 残余：免费模型设计深度有限；模板大纲仍偏要求复述。
- 追加：为满足 5 卫，模板要求逐个列出卫生间；v4 面积表合计 350㎡（140+140）、5 卧、双主卧套间、厨房连餐厅、双车位，但卫生间文字说 5 个、表格实际列出 6 个（2 主卫 + 3 全卫 + 1 客卫），说明仍需人工核对或换更强模型。

## 2026-12-09｜付费模型接入与程序化面积表

- 模型：OpenRouter 付费通道中 GPT-4o / Gemini 在本地区 403；DeepSeek、Qwen、Llama 可用，默认改用 deepseek/deepseek-chat。
- 修复：
easoning: { enabled: false } 关闭推理输出；对话 maxTokens 4096。
- 新增 reaProgramService：面积分配表由程序计算，不再让模型做加法；kind=program 的任务直接生成，不调模型。
- 任务执行时把本项目已完成的任务内容作为上下文，后续提案大纲能引用面积表。
- 结果：面积表 175+175=350㎡，5 卧、5 卫（主卫 2 + 公卫/客卫 3）、双主卧套间、厨房 30 + 餐厅 20、双车位车库 40；提案大纲引用面积数据并标注缺失场地信息。
- 交付物：面积表 PPTX、提案大纲 PPTX（brief 23）。
- 限制：PDF 仍为室内测绘，无红线/等高线/道路；真正的场地设计与图纸深化无法只靠文本模型完成。

## 2026-12-09｜复核 site.pdf 的高程与红线

- 高程：红色小字确为 FL/CRL 标注；局部放大可读出首层 FL≈90.57–90.77、下层 FL≈88.75–88.96，竖向高差约 1.8–2.0 m。
- 红线：全图彩色像素扫描仅命中红色文字标注，未发现连续红色边界线；图中也无可读等高线与道路。
- 已把上述测绘事实写入项目 18 的设计条件，后续任务会带上高程信息。
- 视觉提示词增加「FL/CRL 高程、红线是否存在」要求，并对重复数值做去重；免费视觉模型仍不稳定，会出现漏读。
- 备注：若红线在另一份图或黑色图层，请补图；否则只能按现状建筑外轮廓作为拆除边界。

## 2026-12-09｜换成正确 site.pdf，场地条件落位

- 新图：1 页 A3 总平面；红线为 Lot 4 DP 6678 用地边界，面积 1103.7㎡；东侧 Chelmsford Avenue，西侧 Trafalgar Ave.，南侧 Driveway；散点标高约 53.1–54.9m，南北高差约 1.8m。
- 识图复核：模型读出红色边界、道路、邻建（Lot 5 No.22）、车库与泳池；等高线仅示意。
- 项目 18 设计条件已更新为正确场地事实；旧测绘摘要已替换。
- 新增校验：designConditions/rawInput/instruction/content 跳过 HTML 转义，避免路径与斜杠被改写。
- 重跑结果（brief 24）：场地约束 5 条、面积表 350㎡、12 页提案大纲（含总图落位 A/B、竖向策略）；交付物 PPTX 两份。
- 备注：退界、完整等高线、邻建间距与道路开口仍需甲方补充。

## 2026-12-09｜新增总图落位与平面功能关系

- 模板：建筑模板新增「总图落位」「平面功能关系」两项，共 11 项。
- 总图落位：给出两个方案（北侧集中式 / 西侧错动），含退距、占地、车库与车道、竖向处理建议。
- 平面功能关系：首层 175㎡（门厅/客厅/餐厨/车库/服务）、二层 175㎡（双主卧套间/3 次卧/家庭厅），含流线与采光。
- 问题：模型另立一套房间面积，与面积表不一致；已在提示词加硬规则「已有面积表时名称/数量/面积必须一致」。重试后对齐 175+175、5 卧、3 次卧，次卧面积仍有 15 与 12 的小偏差，需人工核对。
- 交付物：面积表、总图落位、平面功能关系、提案大纲各一份 PPTX（brief 25）。

## 2026-12-10｜平面功能关系改为程序生成

- 新增 planRelationService，由 getProgram() 推导平面关系，房间名称/面积与面积表逐项一致，不再调用模型。
- reaProgramService 重构出 getProgram()，面积表与平面关系共用同一份数据。
- 修复：项目设计条件曾被 PATCH 覆盖，甲方要求（350㎡/5卧5卫/钢木石/坡屋顶）丢失；已恢复为「要求 + 场地事实」。
- 修复：siteAnalysis 残留旧图错误描述（红色文字为尺寸标注），已改为人工核对版场地摘要。
- 重跑 brief 26：面积表 175+175、平面关系逐项一致、总图两方案（A 15×10 靠北、B L 型围合）、12 页大纲含钢木石与竖向处理。
- 遗留：大纲第 12 页编造了「单方造价约 /㎡」，属事实性内容，需人工删除或后续加校验。

## 2026-12-10｜金额类事实校验

- 新增 actGuardService.guardMoney：对话输出里的金额/单价（元、$、¥，可带 /㎡）若未出现在任务输入资料中，替换为「〔待核实〕」并附校验说明。
- 接入 jobRunner 的 chat 分支（仅 useKnowledge 的 studio 任务），不影响普通对话。
- 单测：建议单方造价约 /㎡ → 建议单方造价约 〔待核实〕 + 校验提示。
- 重跑大纲（brief 26）后不再出现造价数字；仍有「主卧套间 26㎡」与面积表 33㎡ 的小偏差，需继续收敛。

## 2026-12-10｜提案大纲模板化

- 新增 outlineService.buildOutline：由面积程序 + 场地摘要生成 12 页大纲，引用面积表原值，不调用模型。
- riefService 的 outline 分支接入，提案大纲 现为即时生成。
- 结果：350㎡、175+175、主卧套间 33㎡、次卧 12㎡、车库 40㎡，与面积表完全一致；不再出现造价等编造数值。
- 遗留：第 3 页现状场地仍引用视觉模型的「等高线未绘制」，与图上淡等高线略有不符，需人工修正 siteAnalysis。

## 2026-12-10｜材料/版式模板化、总图 SVG、场地描述修正

- 新增 materialService（5 种主材+构造做法）与 slidesService（12 页版式系统），接入 materials / slides 分支，即时生成。
- 新增 siteDiagramService：生成总图 SVG（红线、住宅 15×10、车库 6×7、车道、庭院、指北针、退界标注），已保存为 site-18.svg 并可访问。
- projectsService.update 支持 siteAnalysis 字段；场地摘要改为人工核对版（含淡等高线、散点标高）。
- 重跑 brief 26：材料与构造、版式细化、提案大纲均即时生成并出 PPTX；大纲 P3 已引用新场地摘要。
- 备注：SVG 为关系示意，不作施工图；退界与规范仍需补充。

## 2026-12-10｜PPTX 封面嵌入总图

- uildPptx 支持 imagePath，封面右上角按 contain 放置总图。
- deliverableService 生成 PPTX 时自动查找 uploads/studio/site-<projectId>.png，存在则嵌入。
- 生成 site-18.png（Pillow 绘制：红线、住宅、车库、车道、道路、退界、指北针），对应 SVG 版本。
- 验证：交付物 deliverable-216-1796864675891.pptx 内含 ppt/media/image-1-1.png，文件 178KB。

## 2026-12-10｜总图落位程序化，六项任务全部确定性生成

- 新增 siteLayoutService：按 350㎡/两层反推基底 175㎡，给出方案 A（17.5×10 靠北）与方案 B（L 型 130+45），含退界、车库、车道、竖向与尺寸校核。
- riefService 增加 site 分支，总图落位 改为即时生成，不再调用模型。
- 至此面积表、平面关系、总图落位、材料、版式、大纲六项全部程序/模板生成，模型只用于非结构性文案。
- 重跑 brief 26：总图两方案均 175㎡/层、合计 350㎡，与面积表一致；交付物已重出并带封面总图。
- 收尾：车库统一为 6m×6.7m（40㎡），与面积表一致；总图落位已重出。

## 2026-12-10｜固化测试脚本、清理交付物历史

- 新增 	ools/studio-tests.mjs：21 项回归（面积合计/房卫数量/车库 40㎡/平面一致性/总图校核/大纲引用/材料/版式/金额校验/健康检查），失败非 0 退出。
- package.json 增加 	est:studio 与 	est:smoke 脚本；README 补充命令。
- 清理 dev-local 交付物历史：按 item_id 只保留最新版本，删除 14 条旧记录与对应文件，剩余 6 份。

## 2026-12-14｜P6：剩余内容任务模板化 + HTML 提案页 + WSL 数据库启动修复

- 新增 contentService：场地约束（5 条，去重取行）、概念叙事、主视觉 3 张、审核清单，均程序生成。
- 新增 proposalPageService：单文件 HTML 提案页（内嵌总图 SVG、面积表、平面/材料/待确认）。
- 新增 generatedContentService 统一按 kind 分发；riefService 改为 KINDS.has(kind)，research/strategy/visual/page/review 全部即时生成。
- 交付物 HTML：createFromItem 支持直接使用任务项 HTML 文本；实测 200、6.3KB、含 SVG。
- 启动器：启动.bat 增加 WSL 保活与 MySQL 启动（WSL 空闲会停，需常驻进程）。
- 测试：新增 5 项（场地 5 条、叙事、主视觉 3 张、提案页 SVG、验收 5 卧 5 卫），共 27 项全部通过。
- 备注：MySQL 在 WSL 内，Windows 端口转发依赖 WSL 运行；保活进程已加入启动器。

## 2026-12-14｜P6 剩余：图片资产导入 + 交付物版本切换

- 知识导入：独立图片（无 md 引用）按目录登记为「图片 · 目录名」来源，资产逐张入库，单目录上限 60 张；清单状态用 imported + kind=image 去重。实测案例目录 22 张全部入库，failed 0。
- 交付物：list 返回 itemId；前端按 itemId 分组，同一条目多版本显示 v 按钮，可切换查看/下载；审核针对当前选中版本。
- 前端已重新构建；回归 27 项全部通过。

## 2026-12-14｜P7：运行队列、取消/重试、错误提示

- 任务单页新增「运行队列」卡片：最近 10 个任务，状态/进度/错误，执行中每 4 秒刷新；支持取消与失败重试。
- listJobs 客户端接口；列表接口去掉 output 文本，3 条记录响应从数十 KB 降到 ~950 字节。
- 新增 describeJobError/describeError：常见错误码（EMPTY_OUTPUT/KEY_NOT_CONFIGURED/RATE_LIMIT/PATH_* 等）映射为可操作中文提示。
- 知识导入进度 
emaining 修正为 total-imported-skipped-failed。
- 说明：用量页已有阈值与告警，本轮不重复实现。

## 2026-12-15｜P8-1：项目参数化，去掉写死的用地与房间

- 新增 projectParamsService：从设计条件/场地摘要解析 建筑面积、层数、卧室、卫浴、车位、用地面积、用地尺寸、标高区间、高差、±0.00；支持 siteParams 显式覆盖。
- 数据库 kbit_studio_projects 新增 site_params 字段（database/p8_params.sql），GET/PATCH 支持。
- reaProgramService 支持 bedrooms/bathrooms/cars/floors，房间表动态生成并仍保证合计；默认 350/5/5/2 输出与之前一致。
- 总图、SVG、大纲、提案页、概念叙事、审核清单全部改为读参数，不再写死 40×27.6m、1.8m、54.3m、5 卧 5 卫、双车位。
- 验证：Lindfield（350/5/5/2/1103.7/40×27.6/1.8/54.3）输出与之前一致；新建 280㎡/4 卧/3 卫/单车位/600㎡/高差 3m 测试项目全部生成正确，测试数据已清理。回归测试 29 项全部通过。

## 2026-12-15｜P8-3：几何雏形与平面/剖面/立面示意

- 新增 geometryService：按面积表把房间拼成两层矩形布局（走廊带 + 两排房间），给出建筑宽深。
- 新增 drawingService：输出一层/二层平面、剖面、立面 SVG（房间标签+面积、标高、坡屋顶、材质带），并可保存为 drawing-<项目>-*.svg。
- 建筑模板新增「图纸生成」任务（kind=drawings）；HTML 提案页内嵌平面/剖面/立面与总图共 5 张 SVG。
- 修复：briefService 项目查询补 id，图纸文件链接可正确按项目命名。
- 验证：Lindfield 生成 17.5×10m 两层示意，4 个 SVG 文件 200；HTML 提案页含 5 个 SVG；回归 31 项全部通过。
- 备注：矩形拼合为面积示意，不是真实开间与门窗深化。

## 2026-12-15｜P9：结构化技能、绑定执行与使用统计

- 数据库：kbit_knowledge_skills 新增 trigger_kind/role_key/rules_json/procedure_json/tools_json/examples_json/source_refs/status/version/usage_count/pass_count；新增 kbit_skill_runs 表（database/p9_skills.sql）。
- 新增 skillService：技能 CRUD、默认 3 条技能（面积分配校核/总图退界校核/汇报版式规范）、按任务类型与角色匹配、规则校验（contains/notContains/regex/min）、使用统计与通过率。
- knowledgeService 技能读写委托 skillService；uildContext 只注入命中任务的已发布技能并附校验提示。
- 程序生成任务（KINDS）完成后自动应用匹配技能的规则，在产物末尾追加「技能校验」；模型任务通过 skillKind/skillRole 只注入相关技能。
- 验证：面积表产物出现「面积分配校核：通过」；失败规则检出并计数；回归 33 项全部通过。
- 备注：技能高级字段（规则/绑定）目前走 API，知识页 UI 仍只有名称/类型/内容，下一步补编辑器。

## 2026-12-15｜P9 收尾：技能编辑器与资料抽取

- 前端：新建技能对话框新增 类型/绑定任务/绑定角色/校验规则（每行 类型: 内容 | 失败提示 或 JSON 数组）；技能卡片显示绑定、草稿状态、使用/通过次数，草稿可一键发布。
- 新增 skillExtractionService：读取资料片段 → DeepSeek 提炼候选技能（名称/类型/内容/绑定/规则/步骤/工具）→ 以草稿保存并记录 sourceRefs。
- 新增接口 POST /api/knowledge/skills/extract；知识页可从资料抽取候选技能。
- 实测：从「案例介绍.txt」抽出草稿技能（template/site/5 条规则），验证后已删除。前端已重新构建；回归 33 项通过。
- 备注：抽取质量取决于资料与模型；草稿需人工发布后才参与执行。

## 2026-12-15｜P10：方向确认、研究员先例、一键执行

- 数据库：kbit_briefs 新增 direction_status（none/proposed/approved）与 direction_text（database/p10_orchestration.sql）。
- 方向：proposeDirection 根据项目参数生成两方向 + 材料 + 待确认问题；decideDirection 确认/退回；方向为 proposed 时执行任务项会被拒绝（DIRECTION_PENDING）。
- 研究员：新增默认员工 
esearcher，模板新增「案例与先例研究」（kind=precedent）；precedentService 用关键词分词检索知识库，给出命中片段，无命中直接说明不编造。
- 一键执行：
unAll 按序执行全部待办项（程序任务即时、模型任务等待最多 90 秒并同步状态）。
- 前端：任务单页新增方向卡片（生成/确认/一键执行）与状态提示；错误提示增加 DIRECTION_PENDING。
- 验证：新建 13 项任务单 → 生成方向 → 未确认执行被拒 → 确认后 13/13 done；先例检索命中知识资料。回归测试通过。
- 备注：runAll 目前串行；画布主工作台与节点编排未做。
## 2026-12-15｜P10 验收（9/9）与草图输入

- 验收：真实项目新建任务单 13 项 → 生成方向 → 未确认执行被拒 → 确认 → 一键执行 13/13 done；先例命中 4 条；技能校验生效；HTML 交付含 5 张 SVG；方向状态回读正确。
- 草图：`kbit_studio_projects.sketches_json`（database/p10_sketches.sql）；新增接口 上传 / AI 解读 / 删除（POST /:id/sketches、/:index/analyze、DELETE）。
- `visionService.analyzeSketch`：识读手绘草图的图面类型、空间体量、流线、文字标注与建议。
- 草图进入生成：模型任务注入「用户草图」摘要；方向建议包含草图要点；大纲 P2 引用草图摘要；HTML 提案页展示草图与解读。
- 前端：项目页新增「用户草图」卡片（上传、缩略图、AI 解读、删除）。
- 实测：上传测试草图 → 解读出客厅/厨房餐厅/车库/庭院与箭头、文字标注 → 页面含草图区块；随后清理测试草图。回归测试通过。
- 备注：草图按图片输入并识读；暂未做「在画布上手绘并直接转为草图」的入口。
## 2026-12-15｜P11 第一批：媒体原子能力与出图面板

- 新增 `mediaService`：7 个操作 —— 文生图、草图转效果图、线稿上色、总平上色、总平转鸟瞰、照片改造、高清增强，外加反推提示词。
- 通道顺序可配：Agnes → Pollinations（免费兜底，512×384、约 45 秒 1 张、带小水印）→ 用户自有图像 Key（OpenAI/Google）；Pollinations 402 会自动按 Retry after 等待重试。
- 草图类操作：先视觉识图得到描述，再拼入提示词出图；Agnes 通道会直接传参考图。
- 新增接口：`GET /api/media/operations`、`POST /api/media/generate`、`POST /api/media/reverse-prompt`。
- 项目页新增「AI 出图」面板（类型、参考图、尺寸、要求、结果预览）。
- 实测：文生图 6–14 秒成功；草图转效果图约 47 秒成功；Pollinations 可用；Agnes 试用 Key 反复返回空结果或 ECONNREFUSED（不稳定）。
- 备注：免费通道画质有限且带水印；正式效果图建议配置图像 Key 或本地 ComfyUI。OpenRouter 图像模型在本地区 403 被拒。
## 2026-12-15｜P11 剩余：图片入项目素材库并进交付/额度控制

- 数据库：`kbit_project_media`（项目图片素材）、`kbit_media_usage`（每日出图计数）（database/p11_media.sql）。
- 出图时带 `projectId` 会把图片存入项目素材库；新增 `GET /api/media/project/:id`。
- 额度：`MEDIA_DAILY_IMAGES`（默认 60）按日计数，超出返回 MEDIA_QUOTA_EXCEEDED；可 `MEDIA_PREFER_USER_KEY=true` 让自有 Key 优先。
- 交付：HTML 提案页新增「效果图」图集；PPTX 自动追加效果图页（每张一页），封面仍带总图。
- 前端：AI 出图面板展示「项目图片库」，出图后自动刷新。
- 实测：出图入库 1 张 → HTML 含效果图 → PPTX 含封面图 + 效果图 2 个媒体文件；测试通过。
## 2026-12-15｜P12 第一批：项目素材与草图自动成画布节点

- `StudioCanvas` 挂载时同步项目素材：项目图片库（`/api/media/project/:id`）与用户草图，去重后以 image 卡片节点自动落到画布，并触发自动保存。
- 节点标题含操作类型/编号（如「text-to-image · #12」）或「草图 N · 文件名」，卡片 prompt 保留生成要求或草图解读文本。
- 已构建前端；下一步：节点连线/依赖、斜杠命令、Agent 画布操作接口、媒体生成走统一队列。
## 2026-12-15｜P12 第二批：媒体进队列与斜杠命令

- 媒体生成写入任务队列（`kbit_jobs` type=media，状态/输出/失败原因），运行队列面板可见。
- 画布输入支持斜杠命令：`/生成 /草图 /线稿 /上色 /鸟瞰 /高清 /改造`，直接走媒体通道生成并回填图片卡片；选中或用箭头连到上游图片卡片时自动作为参考图。
- 实测：媒体生成后 `/api/jobs` 最新记录为 `media:succeeded:text-to-image`。
- 备注：媒体任务目前仅记录队列状态，取消按钮对其无效；节点自动连线与 Agent 画布 API 未做。
## 2026-12-15｜P12 收尾：自动连线与画布图谱 API

- 媒体记录新增 `reference_url`（database/p12_canvas.sql），生成时保存参考图来源。
- 新增 `GET /api/media/project/:id/graph`：返回画布语义图谱（草图/图片节点 + 参考关系边），供 Agent 读写画布。
- 画布同步：按参考关系自动创建箭头并绑定两端卡片（去重，不重复连线）；节点与已有卡片按 URL 对齐。
- 修复：`referenceUrl/imageUrl/url` 不再被校验层转义，避免参考 URL 变 `&#x2F;`。
- 实测：带参考图生成 → 图谱出现 1 条参考边；前端构建通过；回归测试通过。
## 2026-12-15｜P13 第一批：三档预算与整套交付打包

- 新增 `budgetService`：按面积 × 单方造价（基础 3500 / 品质 5500 / 豪华 8000，可用 BUDGET_UNIT_PRICES 改）生成三档概算与分项占比，并落 CSV 文件；新增任务「三档预算概算」（kind=budget）。
- 新增 `zipService`（无依赖 store-only ZIP）与 `projectExportService`：打包最新交付物、效果图、图纸 SVG、预算 CSV 与 manifest.json。
- 新增接口 `POST /api/projects/:id/export`；项目页新增「导出交付包」按钮。
- 实测：项目 18 导出 16 个文件（manifest + 3 图 + 4 图纸 + 7 交付物 + 1 预算 CSV），zip 校验通过。
- 备注：预算为估算口径（土建 45%/装修 35%/机电 12%/景观 8%，不含土地、税费、设计费）；参考图外部搜集与自动归档尚未做。
## 2026-12-15｜P13 第二批：参考图搜集、总平上色/鸟瞰任务、自动归档

- 新增任务「参考图搜集」（kind=references）：从知识库图片资产收集参考图，复制入项目素材库并按 caption 去重。
- 新增任务「总平上色与鸟瞰」（kind=mediaplan）：以项目现状图为参考，调用媒体服务生成总平上色与鸟瞰并入库。
- 媒体生成成功后，若项目设置了本地目录，自动归档到 `<项目目录>/studio-output/images/效果图-<操作>-<时间戳>-<序号>.<ext>`。
- 模板现有 16 项任务（新任务单自动包含 references / mediaplan / budget）。
- 实测：参考图搜集命中 6 张；总平上色与鸟瞰各生成 1 张并入库；项目目录已出现归档图片。回归测试通过。
## 2026-12-15｜P14 第一批：分镜脚本、视频生成与视频入交付

- 新增 `storyboardService` + 任务「分镜脚本」（kind=storyboard）：6 个镜头（场景/镜头/机位/运镜/时长/提示词），新模板共 17 项。
- 新增 `videoService` + `POST /api/media/video`：支持文生视频与首帧参考（Agnes 试用通道 agnes-video-2.5-flash，轮询进度、落盘 mp4、写入项目素材库、记录媒体任务队列），机位/镜头/运镜参数拼入提示词。
- 前端 AI 出图面板新增「AI 视频」区（机位、时长、首帧参考、要求、视频预览）。
- HTML 提案页效果图区支持 mp4 视频标签；画布同步跳过视频（避免图片卡片报错）。
- 实测：分镜脚本 6 镜头生成正常；视频请求返回「免费视频排队已满，请稍后重试」，任务队列记录 media:failed:video（上游配额限制，稍后重试）。
- 备注：PPTX 暂未内嵌视频；自定义视频 Key 通道未接。
## 2026-12-15｜开发期模型策略：免费模型跑闭环，付费后置

- 对话默认模型切到 `openrouter/free`（`OPENROUTER_DEFAULT_MODEL`），代码兜底同样为免费优先；实测免费对话返回正常。
- 当前开发链路全免费：识图 = OpenRouter 免费 Nemotron；对话 = openrouter/free；出图 = Pollinations 免费（45 秒 1 张）；视频 = Agnes 免费队列；图生图/上色/鸟瞰走同一套免费通道。
- 付费升级点保留：OPENROUTER_DEFAULT_MODEL、MEDIA_PREFER_USER_KEY / 用户图像 Key（OpenAI/Google）、AGNES_VIDEO_MODEL、MEDIA_VISION_MODEL，后续换 Key 即可，不改代码。
## 2026-12-15｜免费通道稳定性：视频队列重试与批量出图

- 视频提交遇到 `AGNES_VIDEO_QUEUE_FULL / 429 / 排队` 时按 `VIDEO_QUEUE_RETRIES`（默认 3）与 `VIDEO_QUEUE_RETRY_MS`（默认 20 秒递增）自动等待重试，并更新队列进度。
- AI 出图面板新增「数量」（1–3 张），批量出图按 Pollinations 限流自动排队等待。
- 已构建前端；视频真实重试会等待较久，未在本轮强制等待验收。
## 2026-12-15｜免费闭环实测与补偿

- 用项目 18 新建 17 项任务单并一键执行：60 秒内 17/17 完成（含参考图搜集、总平上色与鸟瞰、分镜脚本、三档预算、项目落地页）。
- 总平上色本次由 Agnes 返回远端图并成功；已补充逻辑：Agnes 返回 url 时下载到本地素材目录（下载失败才保留远端地址）。
- 一键执行改为同时重跑 status=todo/failed 的任务；无任务时返回空结果。
- 测试数据任务单 34 已清理；回归测试通过。
## 2026-12-15｜P15：Studio 外部 Skill / Agent API

- 新增 `kbit_studio_api_tokens`（database/p15_studio_api.sql），token 仅存 SHA-256，支持生成/列出/撤销，`X-Studio-Api-Key` 或 Bearer 鉴权。
- 新增 `/api/studio-api`：manifest、capabilities、projects/CRUD+graph、media/generate、media/video、briefs（创建/拆解/一键执行/单项执行/交付物）、jobs 查询，共 15 个端点。
- 实测：建 token → manifest 15 端点 / 能力 5 模板 7 操作 4 机位 → 项目列表 4 / 图谱 7 节点 5 边 / 任务单 12 项 → 无 Key 401、错 Key 401、撤销后 401。
- 新增文档 `DOCS/studio-api.md`（中英双语、curl 示例）。
- 备注：token 目前单用户全权限（scopes 预留），暂未做设置页 UI；外部 Agent 推荐流程见文档。
## 2026-12-15｜UI 实机查看与画布问题修复

- 启动 Vite 实机查看：画布、项目列表、项目详情（AI 出图/视频面板）、任务单（运行队列）、产物弹窗。
- 发现并修复：Vite 开发代理缺少 `/aitools/architect/api/media` 与 `/api/studio-api`，导致项目素材接口返回 HTML、画布同步拿到 0 张图 → 已补代理。
- 发现并修复：保存画布时校验层对 tldraw 快照做 SQL 注入正则匹配误报 403 → 含 snapshot 的请求跳过该匹配。
- 画布：同步节点后自动 zoomToFit；画布头部显示当前项目名；素材同步异常会在状态栏提示。
- 调整画布保存逻辑：同步后直接调用保存接口（避免同步回调丢失），保存失败会提示。
- 截图存放：design/ui-shots/（01 画布、02 项目列表、03 项目详情、04 AI 出图、05 任务单队列、06 产物、09 画布节点）。
- 备注：画布保存接口已可写入；但仍需复核“项目关联保存”和 StrictMode 下自动保存时机。
## 2026-12-15｜知识库测试（E:\test\know）与 P0 收尾

- 导入 E:\test\know 5 篇案例 Markdown 为全局知识库（知识源共 10 条）。
- 知识检索：由整句 LIKE 改为分词 OR 检索并按命中词数打分；实测「农舍 坡屋顶 材料」命中 8 条，首条为奥斯汀北欧风现代农舍。
- 先例任务：关键词集合取自项目条件与环境（农舍/坡屋顶/钢/石材/两层等），逐词检索合并去重排序；实测命中 4 条 E:\test\know 案例。
- 模型面板新增「外部 Agent API」：生成（仅显示一次）、复制、列出、撤销 token；对应 /api/studio-api/tokens。
- 画布自动保存复核：项目 18 画布保存成功，doc id=4 且 project_id=18，节点 8 个；此前 403 根因是快照被 SQL 注入正则误判，已修复。
- 截图：design/ui-shots/10-token-panel.png。
## 2026-12-15｜P1：PPTX 嵌入视频 + 媒体任务运行状态

- PPTX 导出支持视频：读取项目素材库中 operation=video 的本地 mp4，追加视频页并 addMedia；图片查询排除视频。
- 修复媒体路径 split('?')[0] 遗漏导致图片/视频列表被异常清空的问题。
- 实测（测试视频）：PPTX 内出现 6 张效果图 + 1 个 mp4（ppt/media/media-8-1.mp4）并有视频 slide；测试后已清理测试视频。
- 媒体任务 mediaplan 执行期间状态置为 running，异常置 failed，便于任务单看板显示。
- 真实视频重试实测：约 182 秒后仍失败（Agnes 免费队列/通道不可用），接口返回 502；重试逻辑按预期工作。
## 2026-12-15｜P2：画布节点重跑/删除与快照转义修复

- 检查器「属性」新增「重跑此节点」「删除节点」：图片节点重跑走媒体服务（保留操作类型，参考图取选中/连线输入）；对话/PPT/HTML/视频节点重跑走原任务编排；删除后自动保存。
- 修复画布重复节点的根因：校验层对 snapshot 对象内部仍做 HTML 转义（imagesJson 被转成 &quot;、URL 被转成 &#x2F;），导致按 URL 去重失效；改为整棵 snapshot 跳过清理。
- 重建项目 18 画布：7 卡片 + 3 连线，imagesJson 存储干净；重复打开不再叠加。
- 实测：删除节点后形状减少、Ctrl+Z 可撤销；选中卡片后检查器出现重跑/删除按钮。
- 截图：design/ui-shots/12-canvas-clean.png、13-node-actions.png。
- 备注：画布删除节点后，若项目素材仍在，下次同步会重新加入（当前同步策略）；重跑图片的参考图取选中或箭头关联的节点。
## 2026-12-15｜画布忽略清单：删除不再被同步拉回

- 新表 `kbit_canvas_ignored`（database/p12_canvas_ignored.sql），记录项目内被画布删除素材的 URL。
- 媒体服务新增 listIgnoredMedia / ignoreMedia / clearIgnoredMedia；接口 GET/POST/DELETE `/api/media/project/:id/ignored`。
- 画布：同步节点时过滤忽略列表；「删除节点」同时忽略该卡片图片 URL；视频节点不再作为图片卡片同步。
- 图片库面板：显示「已忽略 N 个画布删除的素材」+ 恢复全部。
- 实测：忽略接口 POST/GET/DELETE 正常（1 → 1 → 0）；前端构建通过；回归测试通过。
## 2026-12-15｜画布批量重跑图片节点

- 抽出 `canvas/mediaRerun.ts` 统一图片节点重跑（操作类型推断、参考图取选中/连线输入、状态回填）。
- 画布顶部新增「重跑全部图片」：串行重跑画布上全部图片节点（受免费通道限流，会较慢），按钮显示重跑中状态；完成后状态栏汇报数量。
- 单选重跑复用同一 helper；构建通过，回归测试通过。
- 备注：本机全局画布存在历史图片节点，免费通道下批量重跑耗时较长，本轮只验证按钮触发/运行态，未等全部跑完。
## 2026-12-15｜画布只重跑失败图片

- 画布顶部新增「重跑失败图片」：仅筛选 status=failed 的图片节点，串行重跑并汇报完成数量。
- `runImageBatch` 统一全部/失败两种批量模式，避免重复逻辑。
- 前端构建通过；回归测试通过。
## 2026-12-15｜端到端 UI 验收（任务单 38，项目 18）

- 在 UI 中：选择新任务单 → 生成方向建议 → 确认方向 → 一键执行：17/17 项全部进入待审核。
- 产物检查：先例任务命中 E:\test\know 新案例；参考图任务提示知识库无图片；总平上色（Agnes 本地落盘）与鸟瞰（Pollinations）均入库；预算 CSV 生成。
- 交付：项目落地页 HTML、提案大纲 PPTX 生成并在「交付物」页展示；知识库页显示 5 篇新案例（10 个资料源）。
- 清理测试任务单 38 与其交付记录；截图：design/ui-shots/14-deliverables.png、15-knowledge.png。
- 结论：项目 → 任务单 → 方向 → 执行 → 交付 → 知识库 的 UI 链路本轮未发现新阻塞问题。
## 2026-12-15｜交付内容完善：分镜与预算进入 HTML / PPTX

- `storyboardService` 导出镜头数据 SHOTS；`budgetService` 新增 computeBudget（保留 buildBudget 与 CSV）。
- HTML 提案页新增「分镜脚本」表与「三档预算概算」表（含估算口径说明），视频区沿用已实现的 video 标签。
- PPTX：在生成任何 PPTX 时自动追加同任务单中已完成的分镜脚本与三档预算（排除当前任务项，按任务顺序）；带图片与视频页。
- 实测：新任务单运行分镜/预算/落地页/大纲后，HTML 含分镜与预算；PPTX 共 27 页且包含分镜脚本与三档预算；测试任务单已清理；回归测试通过。
- 备注：旧任务单的「项目落地页」产物是当时生成并存储的 HTML，需要重新运行该任务才能看到新板块。
## 2026-12-15｜音频/配乐节点（本地合成 WAV）

- 新增 `audioService`：本地合成环境配乐（calm / warm / modern，5–60 秒，22.05kHz mono WAV），无需 Key；记录媒体任务队列，入库 operation=audio；接口 POST /api/media/audio 与外部 API /projects/:id/media/audio。
- 前端：AI 出图面板新增「AI 配乐」区（氛围/时长/备注/试听）；项目图片库按图片/视频/音频分别渲染；画布音频节点（新卡片类型 audio，支持播放、删除忽略、连线去重）；HTML 提案页效果图区支持 <audio>。
- 实测：WAV 8 秒 22050Hz 校验通过；图谱 audio 节点 2 个；HTML 同时含 audio/分镜/预算；回归测试通过。
- 备注：属环境和弦合成配乐，不是 AI 演唱或语音旁白；PPTX 暂不内嵌音频。
## 2026-12-16｜文档：目标架构说明 v0.1（待批准）

- 新增 `DOCS/建筑数字工作室目标架构说明-v0.1.md`：领域对象/状态机、模块边界、关键时序、资料本地隔离与模型出口网关、同意与回退策略、目录授权撤销、Skills 生命周期、画布投影、现有代码映射、迁移回滚、A–F 阶段验收。
- 采纳默认策略：项目资料默认不出本机；云调用逐任务告知（范围/服务商/模型/费用）并记录；Agnes 优先、OpenRouter 回退需提示；四个审批门（条件/方向/最终交付/技能发布）。
- 核对：`E:\test\knowlage` 存在（5 篇 md）；`E:\test\know` 已不存在，统一以 knowlage 为准。
- 本轮仅新增文档，未修改业务代码与数据库。
## 2026-12-16｜完善开发计划：目标使用效果 + 阶段 B 实施任务包

- `DOCS/建筑数字工作室目标架构说明-v0.1.md` 新增：
  - 附录 A「目标使用效果与端到端工作流程（体验基线）」：典型项目 10 步、四条主线界面、人机分工、体验验收锚点、边界；
  - 附录 B「阶段 B 实施任务包与里程碑」：B-01..B-09 任务包（范围/复用/完成定义/回滚点）、M0–M6 里程碑、8 条验收脚本、体验指标、四份批准后草案。
- 讨论稿参考资料补充指向目标架构说明。
- 本轮只改文档，未改业务代码。
## 2026-12-16｜完整开发计划文档集与开工自查

- 新增 `DOCS/开发计划/` 00–05：开发总计划（目标/范围/术语/阶段 A–F/阶段 B 工作包 B-01..B-09/里程碑/变更控制）、数据模型与迁移 DDL 草案、API 契约草案、UI 线框与交互草案、测试计划与阶段 B 8 条验收脚本、开工检查与风险登记。
- 自查：设计 Brief 与现有任务单（kbit_briefs）命名冲突已用术语表/新表 kbit_design_brief* 隔离；拟新增表名与现有 kbit_* 无碰撞；现有 kbit_brief_items.status 为 ENUM 需迁移扩展；E:\test\project001\site.pdf 与 E:\test\knowlage 存在；2026-12-16 回归测试全部通过、前端构建成功。
- 结论：具备开工条件（有条件）——需先做备份、功能分支隔离无关改动、测试库隔离、功能开关；默认策略/命名等确认项见 05 号文档。
- 本轮仅新增/更新文档，未改业务代码、未改数据库。
## 2026-12-16｜阶段 B 开工：准备 + 迭代 1（B-01 迁移底座 / B-06 网关骨架）

- 分支 `feat/studio-stage-b`；备份 `backend/backups/2026-12-16-stageb-pre/`（库 718KB + uploads 17MB，已 gitignore）；测试库 `kbitai0302_test_stageb`（克隆自 43 表）。
- 修复本机 MySQL `caching_sha2_password` 新连接认证：`db.js` 增加 `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` 开关（默认关闭，本机 .env 开启，.env.example 注明）。
- B-01：新增 `database/migrations/b01_001_core_domain.sql`（17 张/组新表）、`backend/scripts/migrate-b01.js`（幂等建表/加列/扩 ENUM/按行事务回填）；测试库 dry-run→实跑→复跑；主库备份后实跑两次（11 条媒体→11 Artifact 版本）；任务状态枚举扩展；不删旧表/不 DROP。
- B-06 骨架：`featureFlags.js`、`egressGateway.js`（preview/consent/assert/list/revoke + 调用列表）、`routes/consents.js` 挂载 /api；HTTP 实测 preview→grant→list→calls→revoke；现有调用点尚未接入，盘点见 DOCS/开发计划/B-06-外部调用盘点.md。
- 测试：`tools/stage-b-tests.mjs` 27 通过 0 失败（测试库）；`tools/studio-tests.mjs` 全部通过；后端已重启。
- 进度记录：DOCS/开发计划/进度记录.md。
## 2026-12-16｜阶段 B 迭代 2：B-06 网关接入（媒体/视频/任务/视觉）+ 调用记录

- `egressGateway` 新增 startModelCall/finishModelCall/recordModelCall；缺少项目上下文时按 CONSENT_REQUIRED 拒绝提示。
- 接入：`mediaService`（Agnes/Pollinations/用户 Key/OpenRouter 视觉描述）、`videoService`、`jobRunner`（chat/image/video）、`visionService`（现状图/草图）；调用前 `assertEgress`，调用写 `kbit_model_calls`；CONSENT_REQUIRED 不落回退。
- 传入 projectId：`briefService`（任务 chat、AI 拆解）、`deliverableService`（AI 分页）、前端 `cardJobs`/`StudioCanvas`；`/api/media`、`/api/projects` 返回 428/403 含 preview details。
- 校验层对 `scopeSummary/dataSummary/model/provider` 跳过转义（修复 slash 被转成 &#x2F;、对象 scope 字符串化导致同意匹配失败）。
- Pollinations：`NODE_ENV=production` 默认关闭（需显式 MEDIA_POLLINATIONS=true），开发环境保持。
- 验证：开启网关 HTTP 端到端（428 → grant → 200 出图 → model_calls 记录 → revoke → 428），验后关闭开关并清理测试产物；`stage-b-tests` 30/30、`studio-tests` 全过、前端构建通过。
- 未接入：skillExtraction/videoDirector/geminiService/旧搜索；前端同意弹窗待做。
## 2026-12-16｜阶段 B 迭代 3：B-02 设计 Brief + G1 + 最小 UI / 同意弹窗

- 新增 `backend/services/designBriefService.js`、`backend/routes/designBrief.js` 并挂载 `/api`；项目页新增 `DesignBriefPanel`。
- B-02：字段抽取（含中文层数）、缺项列举、版本化草稿/确认锁定/修订、G1 review + audit、项目权限与版本冲突、修订后受影响任务列表。
- G1 门禁：`STUDIO_V2_DESIGN_BRIEF=true` 时 `startItem` / `proposeDirection` / `runAll` 未确认返回 `GATE_PENDING`；`briefs` 路由映射 409。
- 同意弹窗：`StudioError` 携带 details；新增 `ConsentDialog` 并接入媒体面板图片/视频；428 后展示范围/费用/警告，仅本次 15 分钟/本项目本用途/取消并自动重试。
- 测试：新增 `tools/stage-b-brief-tests.mjs`（29 通过 0 失败）；stage-b 30/30；studio-tests 全过；前端构建通过；后端路由实测 200。
- 未完成：B-03；其他调用入口弹窗；同意管理页；剩余外部调用接入网关。
## 2026-12-16｜阶段 B 迭代 4：B-03 方向 + G2

- 新增 `backend/services/directionService.js`、`backend/routes/directions.js` 并挂载 `/api`；项目页新增 `DirectionsPanel`。
- 方向基于 G1 确认 Brief 版本生成 3 个候选，含比较字段与风险；选定=G2（review g2 + audit），重选保留历史（superseded_by），否决/归档；Brief 修订后旧 G2 失效。
- `startItem`/`runAll` 在 DESIGN_BRIEF 开关下增加 G2 门禁（GATE_PENDING details.gate=g2）。
- 测试：新增 `tools/stage-b-direction-tests.mjs` 26/26；回归 stage-b 30、brief 29、studio-tests 全过；构建通过；HTTP 路由实测 200。
- 未完成：任务单/画布与 v2 G1/G2 对接；B-04+；其他外部调用/同意管理页。
## 2026-12-16｜阶段 B 迭代 5：B-04 TaskRun 状态机与依赖

- 新增 `backend/services/taskRunService.js`、`backend/routes/taskRuns.js`；以 kbit_brief_items 过渡承载 Task。
- 运行历史/幂等/重试新 run/输入快照/输出与费用；依赖添加删除、成环/自依赖/跨项目校验；依赖未完成生成 blocked run；取消仅 queued/running 且不误改已完成；读取时同步 job 状态。
- G1/G2 门禁接入新 TaskRun API（DESIGN_BRIEF 开关）；新增 `staleService`，Brief/方向变更标记任务 stale。
- 新增幂等迁移 `migrate-b04.js`（kbit_task_runs.job_id + 索引），已应用测试库与主库。
- 测试：新增 stage-b-task-tests 20/20；回归 30/29/26 + studio-tests 全过；后端重启正常。
- 未完成：TaskRun 前端 UI；B-05 队列恢复；B-07 投影；独立 Task 表迁移。
## 2026-12-16｜阶段 B 迭代 6：TaskRun 前端 UI + B-05 最小重启恢复

- 新增 `src/studio/panels/TaskRunPanel.tsx` 并接入 TasksScreen：运行历史、发起运行/取消/重试、依赖增删，4 秒轮询。
- studioClient 新增 TaskRun/依赖 API（listTaskRuns/startTaskRun/cancelTaskRun/retryTaskRun/listTaskDependencies/addTaskDependency/removeTaskDependency）。
- jobRunner.recoverInterruptedJobs：running → failed(SERVER_RESTART) 不自动重跑；queued 去重后重新入队并执行。
- 新增 `tools/stage-b-queue-tests.mjs` 5/5；前端构建通过；全部回归通过；后端重启正常。
- 未完成：完整 B-05（心跳/超时/调度/续跑）、B-07 投影、B-08、B-09。
## 2026-12-16｜阶段 B 迭代 7：B-06 技能抽取接入网关

- skillExtractionService：extractSkillFromSource 增加 assertEgress(purpose=skill_extract) + start/finishModelCall（含失败）；projectId 优先请求值否则资料来源 project_id。
- routes/knowledge.js：透传 projectId，428/403 返回 details；客户端 extractSkill 支持 projectId。
- KnowledgeScreen：428 弹 ConsentDialog，授权后重试抽取。
- 构建通过；stage-b 30、studio-tests 全过；后端重启正常。
- 未完成：videoDirector/gemini/旧搜索等旧调用；同意管理页；其他入口同意弹窗。
## 2026-12-16｜阶段 B 迭代 8：同意管理页

- 新增 `src/studio/panels/ConsentPanel.tsx`，接入 ProjectsScreen：同意记录（状态/用途/服务商/费用/有效期）、撤销有效同意、最近模型调用列表，4 个新客户端 API。
- 前端构建通过；stage-b 30、studio-tests 全过。
- 未完成：画布/聊天入口同意弹窗、旧外部调用接入。
## 2026-12-16｜阶段 B 迭代 9：同意前置校验 + 全局同意接管

- egress preview 增加 projectId；jobRunner.createJob 创建前 assertEgress（非本地 chat/image/video）；routes/jobs、taskRuns、briefs 透传 428/403 details。
- 修复 routes/jobs.js 未定义 provider 的 500 bug（改为 providerRegistry.getProvider）。
- 前端 studioClient.request 428 全局事件 + ConsentGate（挂 StudioApp），同意后自动重试；新增 queue-tests 前置校验用例（6/6）。
- E2E：开网关 POST /api/jobs 返回 428（含 projectId/scope），未创建 job；验后关闭网关并重启。前端构建通过，全套回归通过。
- 未完成：旧外部调用、B-07/08/09。
## 2026-12-16｜阶段 B 迭代 10：B-08 交付版本与 G3

- 新增 backend/services/deliveryService.js、routes/delivery.js 并挂载；deliverableService 生成后追写 deliverable_versions 草稿+manifest。
- G3：部分/全部批准、final、review g3 + audit；新草稿使 G3 失效；无草稿不重复；权限/版本校验。
- 新增 migrate-b08.js 回填历史交付物（测试/主库各 17 条）；项目页新增 DeliveryPanel、客户端 fetchProjectDelivery/approveProjectG3。
- 测试：stage-b-delivery-tests 14/14；stage-b 30；studio-tests 全过；构建通过；HTTP 200 验证。
- 未完成：离线来源包下载、导出 G3 门禁、B-07 投影、旧外部调用、B-09。
## 2026-12-16｜阶段 B 迭代 11：B-07 投影过渡

- 新增 canvasProjectionService（projectSnapshot / getProjection）；画布读取接口在 CANVAS_PROJECTION 开关下用 job 事实重建 studio-card 状态/输出，布局不变；新增项目事实投影接口。
- 新增 tools/stage-b-projection-tests.mjs 10/10；stage-b 30、studio-tests 全过；开关实测 200（现有卡片无 jobId，projectedCards=0）。
- 未完成：ref_type/ref_id、任务/交付版本关联与切换、画布命令接口、完整 B-07/B-09。
## 2026-12-16｜阶段 B 迭代 12：B-09 试点链路验收脚本

- 新增 tools/stage-b-pilot-tests.mjs：测试库串起 G1→G2 门禁→TaskRun→外发同意（模拟记录）→交付版本→G3→审核/审计齐全，14/14。
- 外部媒体为模拟（未真实调用/未生成媒体），真实项目试点与浏览器 E2E 仍待做。
- 回归 stage-b 30、studio-tests 全过。
## 2026-12-16｜阶段 B 迭代 13：B-07 meta 引用与画布命令

- canvasProjectionService：投影支持 meta.studioRef（job/task/deliverable），保留 jobId 回退；新增 applyCommand（attach_ref/detach_ref，校验归属、只改引用不改布局）。
- cardJobs 创建 job 后写入 meta.studioRef；routes/studio.js 新增画布命令接口。
- 测试：projection 16/16；stage-b 30、studio-tests 全过；构建通过；后端重启。
- 未完成：前端关联入口、版本切换/跳转、画布完整命令语义、真实试点、旧外部调用。
## 2026-12-16｜阶段 B 迭代 14：B-07 检查器来源关联

- StudioCardData 增 shapeId/ref；StudioCanvas 上报 meta.studioRef 并新增 attachSelectedRef 动作；CardInspector 增加来源区（关联任务/交付版本/清除/查看来源），StudioApp 传入 projectId 与动作；studioClient 增 fetchCanvasProjection。
- 构建通过；stage-b 30、studio-tests 全过；未做浏览器 E2E。
## 2026-12-17｜阶段 B 迭代 15：B-09 真实试点（测试库）

- 新增 tools/stage-b-pilot-real-tests.mjs：真实导入 site.pdf+5 个 md（6 来源）、G1、3 方向/G2、TaskRun、真实 pollinations 图片（428 同意后重试）、真实 PPTX/HTML 文件、交付版本 manifest、G3 final，14/14（exit 0）。
- 测试后清理：所有测试行计数为 0，生成文件删除；MySQL WSL 重启后执行。
- 未做浏览器 E2E；PPTX AI 分页来源未单独核验；B-07 版本切换/旧外部调用仍未完成。
## 2026-12-17｜阶段 B 迭代 16：浏览器 E2E 冒烟

- 启动后端+Vite，浏览器验证项目页四面板、任务单页、TaskRunPanel 展开、画布检查器来源区（需先设置活动项目）。
- 发现 TasksScreen.renderItem 未定义 items 崩溃，修复为 detail?.items || []；刷新后正常。构建通过。
- 未触发 G1/G2/外发生成（已有真实服务级试点）；未改业务数据。
## 2026-12-17｜阶段 B 迭代 17：画布关联任务保存浏览器验证

- 备份 doc5 snapshot/version 后，在浏览器把任务 #12(id 231) 关联到卡片并自动保存；UI 显示 task/231，DB version 4→6 且 shape.meta.studioRef 落库，布局未变。
- 已恢复 doc5 原快照/version=4 并删除备份，刷新页面正常。
- 未测交付版本关联/清除/跳转/投影开关；未做浏览器全流程 B-09。
## 2026-12-17｜阶段 B 迭代 18：投影开关 HTTP E2E + B-09 验收报告

- 临时 doc 验证 CANVAS_PROJECTION：projectedCards=1、task 引用状态/文本投影、坐标不变、无引用卡片不动；删除临时文档并关闭开关。
- 新增 DOCS/开发计划/B-09-阶段B验收报告.md：任务包状态、测试矩阵、真实/浏览器试点证据、缺口与后续顺序。
- 未改业务代码。
## 2026-12-17｜阶段 B 迭代 19：导出 G3 门禁

- deliveryService.assertExportAllowed；routes/projects.js 导出在 DELIVERY_VERSIONS 开关下校验 G3，未通过返回 409 G3_REQUIRED（含 pendingDraftCount/versions）。
- 测试：delivery 18/18（新增导出拦截/放行场景）、projection 17/17（删除卡片不影响事实）；HTTP E2E 开开关 POST /api/projects/18/export → 409，验后关闭。
- 更新验收报告；未完成 B-07 剩余/旧外部调用/B-05 完整队列/浏览器 B-09。
## 2026-12-17｜阶段 B 迭代 20：TaskRun 引用与版本切换

- canvasProjectionService：projectSnapshot 支持 meta.studioRef.task_run；applyCommand 支持 task_run 并校验；getProjection 返回 taskTitle/taskKind。
- 类型/StudioCanvas/StudioApp/CardInspector 扩展 refType=task_run，检查器新增运行版本下拉（#runNo 任务标题 状态），查看来源支持 task_run。
- 测试 projection 19/19；stage-b 30、studio-tests 全过；构建 17.86s。
- 未完成：删除/忽略语义、新入口浏览器实测、投影开关浏览器验证、旧外部调用、B-05 完整队列、B-09 浏览器全流程。
## 2026-12-17｜阶段 B 迭代 21：运行版本关联与投影开关浏览器验证

- 临时任务运行(1) + 备份 doc5；浏览器检查器第三下拉选择运行版本并关联 → UI task_run/1，DB version 4→6 meta.studioRef 落库。
- 开 CANVAS_PROJECTION：GET doc5 projectedCards=1、卡片 succeeded 且 text=B07 运行版本 E2E 文本；浏览器无错误。清理：删除临时运行、恢复 doc5 v4、关开关重启。
- 未改业务代码；未完成交付版本关联/清除/跳转浏览器验证、删除忽略语义、B-05、旧外部调用、浏览器 B-09。
## 2026-12-17｜阶段 B 迭代 22：交付版本关联/来源跳转浏览器验证与保存竞态修复

- 浏览器：关联交付版本 17 → 查看来源跳转交付物页，成功。
- 发现 attachSelectedRef 延迟 400ms 保存在立即切视图时丢引用；改为立即保存后复测 DB meta.studioRef=deliverable/17 保存成功。
- 回归 stage-b 30、studio-tests 全过；构建 17.00s；已恢复 doc5 备份（version 5）。
- 未做：清除引用浏览器实测、删除/忽略语义、B-05、旧外部调用、浏览器 B-09。
## 2026-12-17｜阶段 B 迭代 23：清除引用浏览器验证与 meta 合并修复

- 发现 tldraw updateShape meta 合并导致 delete 键不清除；改为 studioRef=null。复测浏览器清除生效，DB studioRef=null 且其他形状引用保留；已恢复 doc5 v5。
- 构建 17.11s；stage-b 30、studio-tests 全过。
- 未完成：删除/忽略语义、投影开关默认关闭、B-05、旧外部调用、浏览器 B-09。
## 2026-12-17｜阶段 B 迭代 24：B-07 delete_card 命令

- canvasProjectionService.applyCommand 支持 delete_card：删除卡片及其 binding，仅改画布快照，不改后端事实；保存并版本递增。
- 测试 projection 20/20；stage-b 30、studio-tests 全过；后端重启。
- 确认旧外部调用在旧版 API 路径（非 Studio 主流程），写入验收报告风险项。
## 2026-12-17｜阶段 B 迭代 25：B-07 忽略语义验证与收尾

- projection 测试新增忽略媒体（只写忽略清单、媒体事实保留、恢复清空）→ 23/23。
- 验收报告 B-07 更新为完成（开关启用），高优先缺口改为 B-05/旧版 API 外部调用/浏览器 B-09；结论同步。仅测试与文档。
## 2026-12-17｜阶段 B 迭代 26：B-05 心跳与硬超时 watchdog

- migrate-b05：kbit_jobs.heartbeat_at + 索引（测试/主库）。
- jobRunner：执行包装器 15s 心跳；checkJobTimeouts 按类型硬超时（JOB_TIMEOUT）并防后续成功覆盖；retry 清超时标记；watchdog 60s unref。
- 测试新增 stage-b-timeout-tests 4/4；回归 stage-b 30、task 20、queue 6、studio-tests 全过；后端重启。
- B-05 仍未做优先级/持久队列/断点续跑。
## 2026-12-17｜阶段 B 迭代 27：旧版外部 API 统一保护

- 新增 legacyEgressGuard：EGRESS_GATEWAY 开启时旧 API 统一 403 EGRESS_BLOCKED；关闭保持旧行为；挂载到 ph8*、gateway、agnes、search、analyze 等。
- 测试 stage-b-legacy-egress 3/3；E2E 开 flag 各旧路径 403、关 flag 可达；stage-b 30、studio-tests 全过；后端重启。
- 验收报告 B-06 标为完成（开关启用）；剩余 B-05、浏览器 B-09。
## 2026-12-17｜阶段 B 迭代 28：B-05 任务优先级

- migrate-b05-priority：kbit_jobs.priority + 索引（测试/主库）。
- jobRunner 队列条目 {jobId,priority} 降序排序；createJob/routes jobs 接收 priority；retry/recover 按持久化优先级入队；getQueueSnapshot 导出；JOB_RUNNER_PAUSED 测试钩子。
- 新增 stage-b-priority-tests 4/4；回归 stage-b 30、task 20、queue 6、studio-tests 全过；后端重启。
- B-05 仍未做抢占/独立持久队列/断点续跑。
## 2026-12-17｜阶段 B 迭代 29：总收尾

- 全量测试+构建通过（30/29/26/20/6/4/4/23/18/14/14/3 + studio-tests；build 18.73s）。
- 验收报告更新后续顺序、生产开关/上线顺序、阶段 C 入口条件；无业务代码变更。
## 2026-12-17｜阶段 B 迭代 30：上线自检脚本

- 新增 backend/scripts/stageb-status.js（只读，--json）：开关/迁移/G1G2G3/队列/同意/旧版 API 模式。
- 主库实测输出 5 迁移、17 草稿、1 项目待 G3、开关全关、legacy allowed。
- 验收报告补运行方式；无业务代码变更。
## 2026-12-17｜阶段 B 迭代 31：浏览器全流程尝试与两处修复

- 发现 Vite 代理缺 design-briefs/directions/consents/tasks/task-runs，导致 G1 确认等 POST 404；补 vite.config.ts 后经代理 confirm 200。
- 修复 deliverableService HTML 回退使用 textToHtml；新增 stage-b-html-deliverable-tests 3/3。
- 临时项目 20、test001 Brief 已清理；flags 恢复关闭；构建 21.35s；html 3、delivery 18、stage-b 30、studio-tests 全过。
- 浏览器 B-09 全流程仍未完成，需从 G1 继续。
## 2026-12-17｜阶段 B 迭代 32：浏览器 B-09 全流程通过

- 临时项目 21 实测 G1→G2→同意弹窗+真实 pollinations 出图→任务→PPTX/HTML→G3；DB 同意1/图片调用1/G3 approved/2 final。
- 修复 G1→G2 自动刷新：DesignBriefPanel 发 studio:brief-updated，DirectionsPanel 监听重载；浏览器复测通过。
- 清理项目 21 行与文件、移除 flags 重启；构建 19.14s；stage-b 30、studio-tests 全过；报告 B-09 标为完成。
## 2026-12-17｜阶段 B 迭代 33：生产开关演练

- 临时全开 DESIGN_BRIEF/EGRESS_GATEWAY/DELIVERY_VERSIONS/CANVAS_PROJECTION 重启：/api/jobs 428、/api/analyze/image 403、/api/projects/18/export 409（17 草稿）、projection 200、document projectedCards=0；恢复关闭并重启。
- 验收报告记录演练结果；无代码变更。
## 2026-12-17｜阶段 B 迭代 34：B-05 队列抽取与收尾

- 新增 jobQueue.js（JobQueue 类）；jobRunner 改用；priority/queue/timeout 测试 4/6/4、stage-b 30、task 20、studio-tests 全过。
- 验收报告 B-01~B-09 全部完成；B-05 安全失败策略完成；高优先缺口改为可选项；后端重启。
## 2026-12-17｜阶段 C 迭代 35：阶段 C 计划草案

- 新增 DOCS/开发计划/C-00-阶段C计划草案.md：目标、现有能力映射、C-01~C-05、DoD、测试、默认决策、风险；建议先做目录授权 C-01。
- 未改业务代码/数据库。
## 2026-12-17｜阶段 C 迭代 36：C-01 目录授权

- flag SOURCE_GRANTS；migrate-c01 加 sources.grant_id（测试/主库）。
- sourceGrantService/routes；import-docs gating；knowledgeImportService excludes+grantId；knowledgeService ingest grantId、检索/列表/详情过滤；审计。
- 前端 SourceGrantsPanel + client + Vite proxy；测试 stage-c-grant 13/13；构建 20.66s；stage-b 30、studio-tests 全过；浏览器确认面板渲染。
- C-02/C-03 未开始；开关关闭保持旧行为。
## 2026-12-17｜阶段 C 迭代 37：C-02 引用定位

- search 结果加 citation；buildContext 加 citations/skills/reason 与来源标记；jobRunner applyKnowledge 带 citations/skills，chat output 写入；KnowledgeScreen 查看来源按钮；client 类型。
- 测试 stage-c-citation 6/6；grant 13/13；stage-b 30；studio-tests 全过；构建 20.15s；后端重启。
- C-03/C-04/C-05 未开始。
## 2026-12-17｜阶段 C 迭代 38：C-03 技能版本/G4

- flag SKILL_GOVERNANCE；新增 skillGovernanceService（recordInitialVersion/listVersions/createDraftVersion/approveVersion/rollbackVersion）；skillService create 草稿+版本，update 内容拦截、启停不涨版本。
- knowledge 路由 versions/approve/rollback；新增 stage-c-skill-governance-tests 11/11；C-01 13、C-02 6、stage-b 30、studio-tests 全过；后端重启。
- 候选审核与 UI 待补；C-04/C-05 未开始。
## 2026-12-17｜阶段 C 迭代 39：C-03 候选技能

- skillGovernanceService 新增 create/list/submit/reviewCandidate；抽取开关下写 candidate 返回 candidateId。
- knowledge 路由 skill-candidates；新增 stage-c-skill-candidates-tests 8/8；C-03 11、C-02 6、C-01 13、stage-b 30、studio-tests 全过；后端重启。
- UI 与 C-04/C-05 未开始。
## 2026-12-17｜阶段 C 迭代 40：C-03 UI

- 新增 SkillGovernancePanel（候选审核 + 版本/G4/回滚）；KnowledgeScreen 显示受治理开关控制，隐藏旧发布按钮；skill-governance 状态接口；client 类型/函数。
- 构建 19.41s；候选测试 8/8、治理 11/11、stage-b 30/30；临时开开关浏览器确认面板渲染，随后恢复关闭重启。C-03 标记完成；C-04/C-05 待做。
## 2026-12-17｜阶段 C 迭代 41：C-04 首批技能

- skillService.ensureDefaults 扩展 4 个 C-04 技能并 names 幂等；GET /skills 调 ensureDefaults；开关下默认技能草稿+版本。
- 新增 stage-c-c04-skills-tests 13/13；C-01 13、C-02 6、C-03 8/11、stage-b 30 全过；主库 dev-local 现有 7 技能；后端重启。C-05 待做。
## 2026-12-17｜阶段 C 迭代 42：C-05 验收

- 新增 stage-c-pilot-tests（真实 knowlage）20/20；浏览器临时项目 22 授权创建/撤销通过并清理；新增 C-05-阶段C验收报告.md，C-00 C-05 ✅；阶段 C 完成，可规划阶段 D。
## 2026-12-17｜阶段 D 迭代 43：阶段 D 计划草案

- 新增 D-00-阶段D计划草案.md（5 类员工、D-01~D-05、DoD、测试、默认决策、风险）；未改代码/数据库。
## 2026-12-17｜阶段 D 迭代 44：D-01 员工契约

- flag EMPLOYEES；employeeService 5 类契约 + 工具/技能/任务类型校验；routes/employees；agentService 加 reviewer 默认；AgentsScreen 契约展示；Vite proxy。
- 测试 stage-d-employee 11/11；C-05 20、stage-b 30；构建 17.94s；后端重启；API 实测 5 类 enabled=false。
## 2026-12-17｜阶段 D 迭代 45：D-02 协议

- migrate-d02 建 kbit_tool_calls；toolProtocolService（工具映射/白名单校验/请求拒绝收尾）；jobRunner createJob 校验+记录、execute finally 收尾；jobs 路由 403。
- 测试 stage-d-protocol 7/7；D-01 11、C-05 20、stage-b 30、studio-tests 全过；后端重启。UI/独立 provider 白名单未做；D-03/04/05 待做。
## 2026-12-17｜阶段 D 迭代 46：D-03 分支/反馈后端

- migrate-d03 加 kbit_task_feedback 与 brief_items.feedback_json；taskRunService 支持 directionId 校验与带方向重跑；feedbackService（add/list + 任务回写）；taskRuns 路由 feedback 与 directionId。
- 测试 stage-d-branch 7/7；D-02 7、D-01 11、C-05 20、stage-b 30、studio-tests 全过；后端重启。
- 画布反馈/UI、D-04/05 未完成。
## 2026-12-17｜阶段 D 迭代 47：D-03 UI

- TaskRunPanel 方向分支下拉、运行方向显示、反馈表单/列表；TasksScreen 传 projectId；client TaskRun.directionId、startTaskRun directionId、feedback 类型与函数。
- 构建 17.76s；画布反馈卡、D-04/05 未做；UI 未逐项浏览器点击。
## 2026-12-17｜阶段 D 迭代 48：D-04 质量/审核

- qualityService（task run/project checks）与 reviewService（queue/decideTaskItem）；routes quality/reviewQueue；Vite proxy；ReviewWorkbenchPanel 上项目页；client 类型/函数。
- 测试 stage-d-review 11/11；D-03 7、D-02 7、C-05 20、stage-b 30；构建 17.34s；后端重启；浏览器确认工作台渲染（未点击）。
## 2026-12-17｜阶段 D 迭代 49：D-05 验收

- 新增 stage-d-pilot-tests 10/10（员工协议/方向反馈/质量/审核）；浏览器确认员工页含校核员、任务单页正常；新增 D-05-阶段D验收报告.md，D-00 D-05 ✅；残留：画布反馈卡、来源跳转、五员工真跑。
## 2026-12-17｜阶段 D 迭代 50：补残留

- feedbackService 写画布反馈卡（最近文档，meta.feedback/text，版本+1）；新增 stage-d-canvas-feedback 6/6。
- reviewService 草稿交付返回 file_url；工作台“查看源文件”；employeeService 角色别名；briefService 任务绑定默认 agent 时传 employeeKey；构建 21.64s；D-03 ✅（接口/UI），D-04 仍 🟡。
## 2026-12-17｜阶段 D 迭代 51：D-04 任务跳转

- review queue 加 briefId；工作台“查看任务”发 studio:open-task；StudioApp 切任务页并传 focus；TasksScreen 自动选中任务单/滚动；浏览器验证通过；构建 17.42s；D-04 仍 🟡 审核记录来源跳转待补。
## 2026-12-17｜阶段 D 迭代 52：审核记录来源跳转

- reviewService 返回 skillId；ReviewWorkbenchPanel 查看来源（g1/g2/g3 滚动锚点、g4 open-skill）；ProjectsScreen 锚点；StudioApp open-skill；KnowledgeScreen/SkillGovernancePanel focusSkillId；构建 17.90s；D-04 ✅（点击验证待补）。
## 2026-12-17｜阶段 D 迭代 53：厂商白名单与画布验证

- employeeService allowedProviders/assertProviderAllowed；toolProtocol 校验 provider；jobRunner 传 providerKey；D-01 13/13、D-02 7/7、D-05 10/10。
- 临时项目 23 画布反馈卡 tldraw 前端加载通过（无报错，反馈卡文案出现），已清理；后端重启。剩余 UI 点击验证与五员工真跑。
## 2026-12-17｜阶段 D 迭代 54：浏览器逐项验证

- 临时项目 24：工作台通过/退回 DB 状态通过；审核来源跳转点击无错误；TaskRunPanel 方向下拉/方向显示/反馈提交 → DB note+feedback_json；已清理。
- 无代码变更；交付源文件链接未点击；五员工真跑未做。
## 2026-12-17｜阶段 D 迭代 55：源文件链接与五员工真跑

- 临时项目 25：工作台“查看源文件”点击新标签打开 HTML 成功，已清理。
- 测试库 OpenRouter 五员工链连续 5/5 succeeded（逐轮传结论），job/tool_calls 清理；新增 stage-d-employees-real-tests.mjs。D-05 报告更新；残余 employeeKey UI/G4 UI 点击/RBAC。
## 2026-12-17｜阶段 D 迭代 56：员工分派 UI

- briefService.updateItem 支持 agentId 校验/清空；客户 updateBriefItem；TasksScreen 任务项分派员工下拉（5 类契约 Agent）；浏览器验证 agent_id=7；临时项目 26 清理；构建 20.00s。
- 剩余：G4 治理 UI 点击验证、多用户 RBAC。
## 2026-12-17｜阶段 D 迭代 57：G4 技能治理 UI 验证

- 临时开 SKILL_GOVERNANCE：候选提交/批准→草稿技能 id10 v1；选技能创建 v2 草稿；G4 审批发布→ v2 published/review 7/g4 approved；回滚 v1；数据清理、开关恢复关闭重启。
- 多用户 RBAC 需单独立项（用户表无角色/组织）；文档更新。
## 2026-12-17｜阶段 D 迭代 58：RBAC 计划

- 新增 RBAC-00-多用户协作计划草案.md（角色矩阵、kbit_project_members、RBAC-01~05、审批人分离、测试/风险）；未改代码/数据库；D-05 报告引用该计划。
## 2026-12-17｜RBAC 迭代 59：RBAC-01

- migrate-rbac01 建 kbit_project_members 并回填 owner；rbacService 角色/成员 CRUD/最后 owner 保护；routes/rbac；projects.create 自动 owner；测试 rbac-role 15/15；后端重启；RBAC-02~05 待做。
## 2026-12-17｜RBAC 迭代 60：RBAC-02 项目访问

- flag STUDIO_V2_RBAC；projects list/get 成员化；routes/projects 加 /:id 守卫（view/edit/delete/export）；rbac-access 7/7、role 15/15；后端重启；剩余资源鉴权与写服务。
## 2026-12-17｜RBAC 迭代 61：RBAC-02 写服务

- projectsService update/setMasterPlan 支持 RBAC editor；测试 rbac-access 9/9；后端重启；其他资源鉴权待接。
## 2026-12-17｜RBAC 迭代 62：RBAC-03 任务审核

- reviewService RBAC 可见性（按项目成员）与新审核规则（owner/reviewer，禁止自审）；测试 rbac-review-separation 7/7、stage-d-review 11/11；后端重启；G4 审批分离待技能共享。
## 2026-12-17｜RBAC 迭代 63：RBAC-04 成员 UI

- listMembers 加 email/nickname（修 collation）；/api/rbac/status + Vite proxy；ProjectMembersPanel（邀请/角色/移除）；测试项目 27 浏览器邀请/移除通过并清理；flag 恢复关闭；构建 18.16s；角色点击与审核 UI 待补。
## 2026-12-17｜RBAC 迭代 64：审核 UI 提交人与双用户试点

- reviewService 返回 submitter/reviewer；ReviewWorkbenchPanel 显示提交人/审批人；新增 rbac-pilot-tests 9/9；修复测试 item id; 构建 18.10s；后端重启；剩余资源鉴权/G4/角色点击/浏览器双用户。
## 2026-12-17｜RBAC 迭代 65：G4 审批分离

- createSkill 支持 projectId；approveVersion RBAC 按项目角色并禁止技能 owner 自审，非 owner 更新用 ownerId；knowledge 路由错误映射；测试 rbac-g4-separation 6/6；C-03 治理 11/11；后端重启。
## 2026-12-17｜RBAC 迭代 66：角色变更 UI 验证

- 成员角色下拉 aria-label 带 userId；项目 28 浏览器改角色 editor→reviewer DB 确认；清理/恢复开关；构建 18.07s；RBAC-04 ✅。
## 2026-12-17｜RBAC 迭代 67：浏览器多用户会话

- 用 legacy token 切换 owner/editor/outsider：项目列表 owner/editor 1、outsider 0，无错误；项目 29/用户清理；RBAC 关闭重启；完整协同浏览器流程待 RBAC-02。
## 2026-12-17｜阶段 E 迭代 68：阶段 E 计划

- 新增 E-00-阶段E计划草案.md（风格标签/素材版本/汇报装配离线包/技能复盘退役/验收；E-01~E-05；默认决策/测试/风险）；未改代码；RBAC-02 列并行技术债。
## 2026-12-17｜阶段 E 迭代 69：E-01 标签后端

- migrate-e01 建 kbit_asset_tags；assetTagService（project_media/knowledge_asset、四类标签、许可、检索）；routes/assetTags；测试 stage-e-tags 8/8；后端重启；UI/代理待补。
## 2026-12-17｜阶段 E 迭代 70：E-01 标签 UI

- client 标签函数/类型；StyleTagsPanel（选素材/加标签/许可/删除/检索）；Vite /api/asset-tags；项目页挂载；浏览器验证添加/检索/删除；构建 17.88s。
## 2026-12-17｜阶段 E 迭代 71：E-02 素材版本后端

- artifactService（media 回填/list/get/create/addVersion/adoptVersion/addLink）；routes/artifacts；Vite proxy；测试 stage-e-assets 9/9；后端重启；版本 UI 待做。
## 2026-12-17｜阶段 E 迭代 72：E-02 版本 UI

- ArtifactsPanel（素材选择/版本列表/设为当前/新增版本）；client artifact API/类型；artifactService 解码 HTML 实体（fileUrl 等）；项目 31 浏览器新增版本成功、URL 修复验证并清理；构建 18.11s；E-02 ✅。
## 2026-12-17｜阶段 E 迭代 73：E-03 汇报装配后端

- migrate-e03 建 kbit_report_versions；reportService（assemble/updateSection/list/get/compare/exportReportZip）；routes/reports；Vite proxy；测试 stage-e-report 10/10；后端重启；UI 待做。
## 2026-12-17｜阶段 E 迭代 74：E-03 汇报 UI

- client report API/类型；ReportsPanel（装配/章节编辑/保存新版本/比较/导出）；项目页挂载；项目 32 浏览器验证通过并清理；构建 18.55s；E-03 ✅。
## 2026-12-17｜阶段 E 迭代 75：E-04 后端

- skillGovernance listSkillMetrics/retireSkill/restoreSkill；retroService.generateRetroCandidate；knowledge 指标/退役/恢复路由；reports/retro；测试 stage-e-retro 7/7；修复指标 JOIN collation；后端重启；UI 待做。
## 2026-12-17｜阶段 E 迭代 76：E-04 UI

- client metrics/retire/restore/retro API；SkillGovernancePanel 技能效果与退役卡；ReportsPanel 复盘按钮；项目 33 浏览器验证 retro 候选生成与指标面板；清理/开关恢复；构建 18.15s；E-04 ✅。
## 2026-12-17｜阶段 E 迭代 77：E-05 验收

- stage-e-pilot 13/13（真实 knowlage→标签→版本→装配/离线→指标/退役/复盘）；artifactService addLink 枚举校验；E 侧 47/47 + 回归通过；E-05 验收报告与 E-00 更新；后端重启。
## 2026-12-17｜RBAC 迭代 78：资源守卫

- rbacResourceGuard（/api 全局；briefs/directions/taskRuns/deliverables/knowledge/reports/artifacts；成员/viewer只读）；server 挂载；测试 rbac-resource-guard 16/16；后端重启；服务层成员可见性仍待改造。
## 2026-12-17｜RBAC 迭代 79：briefs 成员可见性

- briefService list/get/create/updateItem/planBrief 支持 RBAC 成员；syncRunningItems 按 brief_id；测试 rbac-brief-member 7/7；守卫回归 16/16；后端重启；startItem/runAll/delete/direction 仍 owner 逻辑。
## 2026-12-17｜RBAC 迭代 80：协同流程 e2e

- rbac-collab-flow 8/8（editor 提交→reviewer 队列带提交人/审批→viewer 只读/拒审；非成员队列空）；briefService updateItem RBAC 禁止 editor 置 done、禁止已完成回退；回归 7/7；后端重启。
## 2026-12-17｜RBAC 迭代 81：TaskRuns 成员可见性

- taskRunService loadTask/loadRun RBAC+requireWrite；listRuns/getRun/listDependencies 成员读；取消/重试/依赖写校验；测试 rbac-taskrun-member 9/9；后端重启；startTaskRun 执行仍 owner。
## 2026-12-17｜RBAC 迭代 82：浏览器 HTTP 协同链路

- editor 建单/plan/提交→reviewer 队列（提交人）/审批→viewer 只读→outsider 403；修复 reviewQueue 路由 RBAC/SELF_REVIEW 映射 403；项目 34 清理；开关恢复关闭重启；RBAC-05 验收（浏览器会话 HTTP）。
## 2026-12-17｜RBAC 迭代 83：Delivery 成员可见性

- deliveryService getDeliveryState/loadLatestG3/loadDraftVersions/approveG3 支持 RBAC（G3 owner/reviewer）；测试 rbac-delivery-member 5/5；E05 回归 13/13；后端重启；自审与其余服务待做。
## 2026-12-17｜RBAC 迭代 84：Knowledge 成员可见性

- knowledgeService listSources/getSource/getAsset/search 项目成员分支；非成员/非成员检索拒绝；测试 rbac-knowledge-member 8/8；E05 回归 13/13；后端重启；技能共享与 directions/canvas/jobs 待做。
## 2026-12-17｜RBAC 迭代 85：Canvas 文档成员可见性

- studio routes documents list/read/save/delete RBAC（成员可见、owner/editor 写、viewer 403；非成员 404）；测试 rbac-canvas-member 9/9（Express 临时端口 HTTP）；后端重启；投影/命令与 start/directions/jobs 待做。
## 2026-12-17｜RBAC 迭代 86：画布投影/命令

- canvasProjectionService getProjection/applyCommand RBAC；viewer 可读投影但命令 403；editor 引用 owner 任务/交付/运行；job 引用仍按用户；测试 rbac-projection-member 7/7；后端重启。
## 2026-12-17｜RBAC 迭代 87：Jobs 成员可见性

- jobs routes list JSON_EXTRACT projectId 成员过滤；get/stream canReadJob；create projectId owner/editor；测试 rbac-jobs-member 6/6；后端重启；cancel/retry 仍 owner。
## 2026-12-17｜RBAC 迭代 88：Directions 成员可见性

- designBrief loadProject/getBriefState/isG1Approved RBAC；directionService listState/loadDirection/generate/select/isG2Approved RBAC（写 owner/editor、stale owner）；测试 rbac-direction-member 7/7；修复 select useRbac；后端重启；G1 写入与 startItem 待做。
## 2026-12-17｜RBAC 迭代 89：DesignBrief G1 写入

- designBrief createDraft/loadBrief/getLatestVersion/updateBrief/confirmBrief/reviseBrief/listVersions RBAC；修订受影响任务项目范围；测试 rbac-designbrief-member 9/9；后端重启；startItem/runAll/技能共享/job cancel 待做。
## 2026-12-17｜RBAC 迭代 90：Jobs 取消/重试

- jobRunner canManageJob（owner 或项目 owner/editor）；cancel/retry 权限；jobs 测试扩到 10/10；后端重启；重试费用仍归 job owner；startItem/runAll/技能共享待做。
## 2026-12-17｜RBAC 迭代 91：项目技能共享

- skillService listSkills RBAC 含项目成员；任务匹配/应用生效；指标按 skill_id 汇总；编辑仍 owner；测试 rbac-skill-share 7/7；后端重启；startItem/runAll/版本与候选成员可见待做。
## 2026-12-17｜RBAC 迭代 92：技能版本/候选成员只读

- skillGovernance listVersions/listCandidates RBAC 成员读；测试 rbac-skill-version-member 5/5（修正清理列错）；后端重启；写/审仍 owner；startItem/runAll 待做。
## 2026-12-17｜RBAC 迭代 93：任务运行授权

- briefService authorizeItemRun/startItem/runAll RBAC（owner/editor，项目/agent/前序/媒体按成员读）；测试 rbac-run-authorization 8/8（stub modelPicker，不调外部模型）；后端重启；startTaskRun 的 item 状态 user_id 过滤与 provider key 归属待后续。
## 2026-12-17｜RBAC 迭代 94：startTaskRun 状态/上下文

- taskRunService currentContext RBAC 项目上下文；startTaskRun/cancelTaskRun 的 item 更新按 id；测试 run-authorization 扩到 9/9（editor 失败同步 owner item 状态）；后端重启；provider key 与技能候选审核角色待做。
## 2026-12-17｜RBAC 迭代 95：技能候选审核分离

- loadCandidate RBAC；submit 候选 owner/editor/创建人；review owner/reviewer 且创建人禁自审；创建技能归属候选创建人；guard 候选 review 白名单 reviewer；测试 rbac-skill-candidate-review 7/7；后端重启；provider key 与 G1/G2/G3 自审策略待做。
## 2026-12-17｜RBAC 迭代 96：全量验收

- 20 个 RBAC 脚本全量 169/169 通过（WSL MySQL 中途停止已重启恢复）；新增 RBAC-05-验收报告.md（测试矩阵、浏览器验证、非目标/遗留、运维备注）；RBAC-00 更新 RBAC-02/05 ✅；后端重启。
## 2026-12-17｜阶段 F 迭代 97：F-00 计划

- 新增 F-00-阶段F计划草案.md（评估顺序：F-01 真实项目试点 → F-02 图纸语义/评估 → F-04 CAD/BIM 评估 → F-06 行业模板；工作包/评估维度/默认决策）；下一步建议真实项目端到端试点。
## 2026-12-17｜阶段 F 迭代 98：暂缓 CAD/BIM/三维/几何分析

- 按用户决定更新 F-00：F-02/F-03/F-04 暂缓；重点 F-01 真实项目端到端试点与现有能力打磨；未改代码。
## 2026-12-17｜阶段 F 迭代 99：F-01 Lindfield 真实试点

- Lindfield（18）：G1 brief4、G2 方向6、任务单47、custom 任务473；openrouter/free run7 成功 9.1s/1966 tokens；审核、汇报v2、离线包19文件、复盘候选4；修复 startItem 解构 bug + 回归测试 4/4；F-01 报告。
## 2026-12-17｜阶段 F 迭代 100：模板任务默认模型

- startItem 模板 KINDS 有模型→chat，无模型/STUDIO_TEMPLATE_TASKS_LOCAL=true→本地；回归 f01-startitem-input 6/6；Lindfield research task456 run8 openrouter/free 9.1s/2180 tokens，汇报v3；F-01 报告更新。
## 2026-12-17｜阶段 F 迭代 101：run 元数据与汇报去重

- taskRunService startTaskRun/syncRun 回填 provider/model；主库回填3条；回归 f01-taskrun-metadata 3/3；reportService tasks 去重+摘要；stage-e-report 11/11；Lindfield 汇报v4（47→18条）；试点报告更新；后端重启。
## 2026-12-17｜阶段 F 迭代 102：G3 交付验收

- Lindfield 17 个交付版本全部 final，G3 approved（review11）；项目交付包 26 文件；汇报 v5 HTML/ZIP；F-01 报告第8节更新；无代码改动。
## 2026-12-17｜阶段 F 迭代 103：F-01 产出清单

- 新增 F-01-产出清单.md；核对 v5 HTML/离线包/项目包 200 与文件大小、G3/候选/回归 6/6+3/3+11/11；无代码改动。
## 2026-12-17｜阶段 F 迭代 104：F-01 测试收尾

- rbac-run-authorization 测试改用 custom 适配模板模型化，9/9；F01+E 全回归 57/57；决定候选保持草稿、历史数据保留；F-01 报告第9节。
## 2026-12-17｜阶段 F 迭代 105：F-01A 计划

- 新增 F-01A-完整方案生成与图文汇报计划.md（5 工作包：执行器/图片/交付整理/图文汇报/完整试点；顺序/默认决策/测试/风险）；F-00 更新；下一步 F-01A-01。
## 2026-12-17｜阶段 F 迭代 106：F-01A-01 批量执行器

- migrate-f01a 建 kbit_run_batches；batchService（start/execute/get/cancel/list；taskRunService 轮询；maxTasks/maxTokens/取消/结果）；routes/runBatches；测试 f01a-run-batch 6/6；后端重启；UI 待做。
## 2026-12-17｜阶段 F 迭代 107：F-01A-M1 指标校核

- metricsCheckService（面积表/Brief/总图/研究解析与 14 项校核；pass/warn/missing/fail）；修复合计段重复计入（350→700）bug；GET /projects/:id/metrics-check；report checks 章节；测试 12/12；Lindfield v7 pass11/warn2/missing1/fail0；report v7 HTML/ZIP；后端重启。
## 2026-12-17｜阶段 F 迭代 108：F-01A-02 图片生成入库

- visualMediaService（visual 任务生成图片→tag/backfill；失败 IMAGE_FAILED）；briefService visual 分支；mediaPlanService 打标回填；测试 f01a-media 6/6；Lindfield item461 run9 pollinations 图片 36.6KB、artifact 13/版本15、标签概念方案；后端重启。
## 2026-12-17｜阶段 F 迭代 109：F-01A-03 交付版本整理

- migrate-f01a-delivery 加 superseded；deliveryMaintenanceService get/select/regenerate；routes；guard；report 过滤 superseded；测试 8/8；Lindfield 7 current/10 superseded，G3保持，报告v8（9文件）；后端重启；完整重建待 F-01A-05。
## 2026-12-17｜阶段 F 迭代 110：F-01A-04 图文汇报

- reportService images/drawings、交付卡片、画廊、offline 资产/HTML URL 重写；测试 stage-e-report 13/13；Lindfield v9（10 图片+4 图纸+7 交付，离线22文件，v9 HTML）后端重启；外部 Agnes 图片未本地化。
## 2026-12-18｜阶段 F 迭代 111：F-01A-05 完整试点

- batch 跑完 13 待办（11 成功/2 失败；重试 site 成功；materials 3 次 provider terminated → 本地回退）；18 任务全部审核通过；重建 7 交付，G3 review12 通过；交付包36文件；图文汇报v11（12图/4图纸/7交付，离线24文件）；指标校核发现 LLM program 705㎡/缺分层与 site 缺尺寸 → fail/missing；F-01A 试点报告；后端正常。
## 2026-12-18｜阶段 F 迭代 112：结构化任务本地回退 + 最终 v12

- program/site/drawings/budget 本地确定性；f01-startitem-input 7/7；Lindfield 重跑4项、审核、7交付重建、G3 review13、交付包37；指标 pass11/warn2/missing1/fail0；最终图文 v12 HTML/ZIP 24；报告更新；后端正常。
## 2026-12-23｜Studio 视频流程编排（按参考项目重构视频流）

- 新增 src/studio/flow/：types / nodeTypes / store / runner / FlowCanvas / FlowNodeCard / FlowInspector / ParamFields / FlowScreen（均 <500 行，单一职责）。5 类节点（创意输入、分镜脚本、关键帧图片、视频生成、成果输出），类型化端口连线、拓扑排序、确认点模式（gated）与整段自动（auto）两种运行方式、运行前 plan 预演、节点版本号 + 保留 5 版历史、运行记录 20 条。
- 对齐参考项目 kbitai-arch-studio 语义：端口类型校验、一个输入端口只允许一条连线、只运行有连线的节点、done/awaiting/confirmed 默认复用、上游未确认则整条中断并记录 waiting_on、改参数或删除连线自动让下游失效。
- 生成动作复用现有 /api/jobs（图片 image、视频 video，首帧作为参考图；画幅与时长直传，运镜与负面词拼入提示词）；分镜节点本地拆分不调模型、0 费用。流程文档按项目保存在 localStorage（键 studio-video-flow-{projectId}），后端接口与数据表留到第二阶段。
- StudioApp 只加导航「视频流程」与一个视图分支，现有画布、检查器、卡片逻辑未改。npm run build 通过；tsc 除既有 backend 调试脚本报错外无新增错误；浏览器实测工具条、5 张节点卡、连线、右侧属性面板、底部预演提示均正常显示。

## 2026-12-23｜成果输出真合并（服务端 FFmpeg 拼接）

- 后端新增 `backend/services/videoConcat.js`：逐段下载公网视频 → 统一 1280x720 / 30fps / AAC 立体声（无音轨补静音）→ concat 流拷贝 → 写入 uploads/studio，返回可播放地址；单段上限 300MB、最多 20 段、临时目录自动清理。不走导出中心（不占每日导出配额、不加水印）。
- `backend/services/jobRunner.js`：新增本地任务类型 `video_merge`（SUPPORTED_TYPES / LOCAL_TYPES / 20 分钟超时），执行时把 FFmpeg 真实进度写回任务进度并推 SSE。
- `backend/routes/jobs.js`：`video_merge` 归为本地任务（不需要厂商与密钥），并校验 clips 不能为空。
- 前端 `src/studio/flow/runner.ts`：成果输出节点收集上游全部片段（视频节点的多分镜也全部按顺序拼接），调用 `video_merge` 任务，成功后把成片地址写入节点数据的 `videoUrl`；失败则节点标红并给出原因，片段清单保留。
- `src/studio/api/studioClient.ts` 任务类型补 `video_merge`；`FlowNodeCard.tsx` 仅把摘要文案改为「成片已合并 · N 段」。
- 验证：`node --check` 三个后端文件通过；`npm run build` 通过；`npx tsc --noEmit` 在 src/studio/flow 与 studioClient 无报错。
- 备注：本次未上传服务器；生效需上传 `backend/services/videoConcat.js`、`backend/services/jobRunner.js`、`backend/routes/jobs.js` 并 `pm2 restart kbitai-api`。未部署前运行成果输出节点会提示「该任务类型暂未开放」。

## 2026-12-23｜流程连线改拖拽、素材下拉给原因与备用地址

- 问题一（连线连不上）：端口圆点只有 10–12px，实测极易点到旁边节点，导致「端口类型不匹配」误报。
  - `FlowNodeCard.tsx`：输入/输出端口可点区域放大到 20px（视觉圆点不变），新增 `data-flow-port` / `data-flow-out` 标记，光标改十字。
  - `FlowCanvas.tsx`：新增拖拽连线——在输出圆点按下即出现虚线跟随光标，松手落在任意输入端口直接连好；未拖动则沿用原来的「点起点→点终点」方式；`onLink` 回调交给页面保存。
  - `FlowScreen.tsx` / `FlowInspector.tsx`：新增 `handleLink` 落线保存并提示「连线已保存」；面板占位文案改为说明两种连法。
- 问题二（选 asset 后没有图片可选）：素材来自当前项目，未打开项目时列表必然为空，原提示只有一句「还没有同类素材」，看不出原因。
  - `FlowScreen.tsx`：素材按 `operation` 精确分视频/图片，音频不再被当成图片；读取失败单独记 `assetError`。
  - `ParamFields.tsx`：素材为空时分三种提示（未打开项目 / 读取失败 / 项目确实没有），并在下拉下补一个「或直接粘贴素材地址」输入框，保证任何情况下都能填素材。
- 影响面：仅视频流程内的端口交互与素材字段；画布布局、其他面板与组件未改。
- 验证：`npm run build` 通过；`npx tsc --noEmit` 在本模块无报错；浏览器实测拖拽「分镜脚本 → 视频生成·分镜」出现「连线已保存」且画出橙色连线；「关键帧图片 → 图片来源 asset」显示「还没打开项目：先在左侧选择一个项目…」与粘贴地址输入框。

## 2026-12-23｜左侧导航栏加展开/收起

- 现象：Studio 左侧是 64px 纯图标栏，只能靠悬停提示认按钮，没有展开入口。
- `src/shell/AppShell.tsx`：新增可选 `railExpanded` / `onToggleRail`，品牌 K 下方加「展开导航 / 收起导航」按钮；导航项在展开时多渲染一个文字标签，收起时标签不占位。未传这两个属性的页面（如经典版）行为完全不变。
- `src/shell/shell.css`：`.app-shell--rail-expanded` 下侧栏宽 196px、导航项整行显示图标+文字，激活竖条位置同步调整，展开/收起带 0.16s 过渡。
- `src/studio/StudioApp.tsx`：`railExpanded` 状态写 localStorage（键 `studio-rail-expanded`），刷新后保持上次选择。
- 验证：`npm run build` 通过、tsc 无本模块报错；浏览器实测点「展开导航」后侧栏变宽并显示项目/画布/视频流程等文字，再点「收起导航」恢复窄栏。

## 2026-12-23｜视觉规则 v1 + 阶段 1 令牌归一

- 新增 `design/visual-rules.md`：色板、六级字号、间距/圆角/尺寸、组件规范、布局尺寸、图标、动效、可访问性、工程落地规则与 5 阶段迁移顺序（中英对照 + 10 条验收清单）。
- 盘点：全站存在三套样式来源——`src/ui/tokens.css`（--kb-*）、`src/studio/ui/tokens.css`（--s-*，与 kb 近似重复）、`src/styles/skin.css`（112 处写死色值）。
- 阶段 1（本次）：Studio 视觉零变化地合并令牌。
  - `src/ui/tokens.css`：补齐 `--kb-sunken / --kb-text-4 / --kb-e3 / --kb-grid`，并把浅色 `bg/surface-2/surface-3/line/line-strong/text-2/text-3/accent-soft` 与阴影对齐到 Studio 既有取值（Studio 侧像素不变，外壳与经典版仅 ±1 级中性色差异）。
  - `src/studio/ui/tokens.css`：删除重复色值，`--s-*` 全部改为 `var(--kb-*)`；字体改 `var(--kb-font)`；亮/暗切换交给同一元素上的 `data-theme`，不再维护第二套。
  - `design/visual-rules.md`：现状表与迁移表标记阶段 1 完成。
- 验证：`npm run build` 通过；浏览器实测 Studio 暗色/亮色背景、文字、边框、输入框均正常，无错色或对比度问题。





## 2026-12-23｜视觉规则阶段 2：skin.css 去写死色值

- 目标：把 `src/styles/skin.css` 里 112 处写死色值全部换成令牌，文件内 0 个 `#`。
- `src/ui/tokens.css`：
  - 新增「旧界面调色板梯度」段：`--kb-white/--kb-black`、中性梯度 `--kb-n-50…950`、强调梯度 `--kb-a-300/400/600/700` 与 `--kb-accent-light`、`--kb-violet-400/500/600`、`--kb-ok-light/strong`、`--kb-warn-light`、`--kb-err-light`、`--kb-shadow-ink`；浅色写基础段、暗色写暗色段。数值与旧 skin.css 完全一致，因此旧界面零色差。
  - 暗色选择器补 `html.dark:not([data-theme="light"])`：`index.html` 首屏只有 class="dark"（App 挂载前没有 data-theme），旧组件也靠这个类判暗色；`:not([data-theme="light"])` 避免 `#/kit` 预览页只改 data-theme 时被暗色覆盖。
- `src/styles/skin.css`：整文件重写为纯映射层，不再分亮/暗两套色值。
  - Tailwind `--color-*` 全部写成 `var(--kb-*)`（slate/gray→n 梯度，indigo/blue→强调色阶，purple→violet，emerald/amber/yellow/rose/red→ok/warn/err 深浅档）。
  - 旧变量 `--theme-*`、`--bg-*`、`--text-*`、`--border-*`、`--s-warn`、`--s-on-accent` 全部指向语义令牌；带透明度处改 `color-mix(in srgb, var(--kb-accent|--kb-text) X%, transparent)`；发光阴影收敛为 `var(--kb-e1)`；字体改 `var(--kb-font)`。
  - 删掉从未被引用的 `--theme-primary-rgb`（全仓 0 处 `var(--theme-primary-rgb)`）。
  - 亮色只保留 3 行差异：`--text-tertiary` 用 `--kb-text-4`（保持原来的 #7c838c 对比度）、光环 30%、发光 18%。
  - 顺带修正：亮色下 `--color-red-400/500` 以前继承了暗色的浅粉，现与 rose 同步。
  - 圆角 `--radius-*` 不是颜色，保持原值不动。
- `index.tsx`：显式 `import './src/ui/tokens.css'`（排在 index.css 之后、skin.css 之前），保证令牌层在经典版首屏一定存在，不只依赖 Studio 的懒加载 chunk。
- `design/visual-rules.md`：现状表与迁移表标记阶段 2 完成，新增 2.6「兼容梯度」说明梯度令牌的临时定位与阶段 4 删除计划。
- 验证：`npm run build` 通过（index CSS 335KB，已确认 `--kb-n-400` 与 `--color-slate-400: var(--kb-n-400)` 同时在主包）；浏览器实测经典版暗色 body `rgb(14,15,17)`、文字 `rgb(233,236,239)`，与改造前一致，无空白或透明。
- 备注：阶段 2 后色值只存在于 `src/ui/tokens.css`；阶段 4 清掉旧 Tailwind 类后可整段删除兼容梯度。

## 2026-12-23｜视觉规则阶段 3：清理临时字号

- 目标：全站不再出现 `text-[13px]` 这类散落像素字号，收敛为固定档位。
- `src/ui/tokens.css`：新增字号档位类 `.kb-fs-10/11/12/14/16/20/28`，**只设 font-size**，行高/字重/颜色继续由组件原有的 `leading-*`、`font-*`、`text-*` 决定，所以统一字号不会连带改布局。
- 全仓 36 个文件共 520 处替换（脚本按数值映射，0 处未命中）：8/8.5/9/9.5/10/10.5→10，11/11.5→11，12/12.5→12，13/13.5/14→14，15/16→16，20→20。10px 作为密集面板的微缩档（表格、角标、快捷键提示）。
- `src/styles/videoWorkbenchTokens.css`：原来靠属性选择器 `[class*="text-[10px]"]` 把工作台小字提到 11px，改为 `.video-workbench .kb-fs-10`，视觉效果不变且不再依赖类名字符串。
- `design/visual-rules.md`：第 3 节写明落档规则与 10px 微缩档定位；迁移表阶段 3 标记完成；第 13 节验收改为「字号只取七档」。
- 未动：`style={{ fontSize: `${n}px` }}` 这类运行时字号（图片/视频预览可调缩放，属于功能而非样式）；圆角与间距不在本阶段。
- 验证：全仓 `text-[Npx]` 残留 0；无 `kb-fs-*` 与 Tailwind 标准字号类同元素冲突；`npm run build` 通过；浏览器实测登录页 0 个横向溢出元素，标签 12px、标题正常。
- 备注：`components/ConversationView.tsx`、`components/UnifiedInput.tsx` 存在其他未提交改动，本次字号替换已写入这两个文件但未随本提交入库。

## 2026-12-23｜视觉规则阶段 4a：补齐缺失原语

- 盘点结论：第 6 节六条里，按钮/输入/卡片/Chip 原语齐全，缺下拉、多行、面板、加载、空状态、错误态、表格；全仓裸 <button> 472、<input> 90、<select> 45、<textarea> 20，说明后续替换空间很大。
- 新增 7 个原语（均 import './tokens.css'，只拼类名，不写色值）：
  - `Select`：原生 select 包装，标签/说明/错误位与 TextField 一致，箭头用 CSS 三角随主题变色。
  - `Textarea`：沿用输入框令牌，min-height 72、可纵向拖拽。
  - `Panel`：头部 56 固定 + 内容独立滚动 + 底部操作条，flush 时内容区不加内边距给表格用。
  - `Table` + `Th` + `Td`：行高 44（compact 34）、表头 12/500、num 列右对齐并等宽。
  - `Loading` / `EmptyState` / `ErrorState`：三种停顿态统一，错误块用错误色描边、正文保持中性色。
- `src/ui/tokens.css` 新增对应样式：`.kb-panel*`、`.kb-table*`、`.kb-empty*`、`.kb-loading*`、`.kb-error*`、`.kb-textarea`、`.kb-select*`、`.kb-field__hint--error`，全部走 --kb-* 令牌。
- 顺手统一：`TextField` 的错误提示改用 `.kb-field__hint--error`（原来内联 style）；`ListRow` 标题去掉内联 13px，回到 `.kb-body` 的 14px（阶段 3 漏网的内联字号）。
- `src/kit/KitPage.tsx`：新增「下拉与多行」「面板与表格」「状态」三节，作为新原语的可视验收页。
- 验证：`npm run build` 通过；浏览器实测 #/kit 三节正常渲染、select 有箭头、textarea 全宽、三列状态无裁剪、控制台无报错。首次验证发现数字列左对齐，已补 `.kb-table .kb-num { text-align: right }` 并复测通过。
- 备注：本批只加原语与预览，未改任何业务页面的视觉；下一步按页面分批把裸元素换原语。

## 2026-12-23｜视觉规则阶段 4b：Studio 面板裸控件换原语

- 范围：`src/studio/panels/` 下 11 个未迁移面板（ArtifactsPanel、ApiTokenPanel、DesignBriefPanel、ProjectFolderDialog、ProjectMembersPanel、ReportsPanel、ReviewWorkbenchPanel、SkillGovernancePanel、SourceGrantsPanel、StyleTagsPanel、TaskRunPanel）。
- 替换共 34 处：`<input class="kb-input">`→`TextField`、`<select class="kb-input">`→`Select`、`<textarea class="kb-input">`→`Textarea`、纯 × 图标按钮→`IconButton`（原类名已是 kb-icon-btn，外观不变）。
- 布局处理：`flex-1`／`min-w-[160px]`／`ml-auto`／`mt-1.5` 挂在原语包裹层 className；`height`（26/28/30/32）与 `width` 仍在 style 上作用于控件本身；内边距按规则删除，改用原语默认值。
- 特意保留：range、checkbox、页签、`<a>` 链接、kb-chip 盘符按钮、kb-row 目录行按钮、非草稿态只读文本单元格、`.s-*` 样式产物。
- `DesignBriefPanel` 草稿态字段由「label 内嵌 input」改为 `TextField`（label/hint 交给原语），避免 label 套 label；只读态结构原样保留。
- 验证：`npx tsc --noEmit` 仅剩既存 backend JS 报错，src 无新增错误；按要求未跑 build、未提交 git。
