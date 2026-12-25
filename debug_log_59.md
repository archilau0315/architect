# 调试日志

## 2026-12-25｜MediaPanel、TaskRunPanel 中文硬编码清理

- 模块：`src/studio/panels/MediaPanel.tsx`（263 → 384 行）、`src/studio/panels/TaskRunPanel.tsx`（263 → 385 行）

### 一、改法

沿用 CardInspector 已确立的范式：

1. 文件顶部加 `TEXT = { zh, en }` 文案表；组件内 `const { lang } = useStudioUi(); const zh = lang === 'zh'; const s = TEXT[zh ? 'zh' : 'en'];`
2. 带变量的句子就地写 `zh ? \`中文 ${x}\` : \`English ${x}\``，不进文案表
3. 注释、类型定义、日志里的中文保持原样，只改渲染到界面上的文案

### 二、MediaPanel（55 个词条）

- 三个功能区标题与副标题：AI 出图 / AI 视频 / AI 配乐 → AI Images / AI Video / AI Music
- 表单标签：类型、参考图、尺寸、数量、生成要求、机位、时长、首帧参考、氛围、备注
- 选项：文生图→Text to image、蓝图演练各档位、1024×1024（方图）→1024×1024 (Square)、1 张/2 张（分批）→1 image/2 images (batched)、鸟瞰/街景人视/室内/细节四档机位、4/5/15/30/60 秒
- 按钮：生成图片、生成视频、生成配乐、恢复全部
- 提示语：先写一句生成要求、生成失败、已生成（通道）、已忽略 N 个画布删除的素材、项目图片库（最近 N 张）
- 草图下拉：`草图 N：名称` → `Sketch N: name`

### 三、TaskRunPanel（38 个词条）

- 结构：把原来带中文 `label` 的 `RUN_STATUS` 拆成「只留 tone 的 RUN_STATUS」+「状态键映射 STATUS_KEY」，由组件内 `statusLabel()` 按语言取词
- 状态词：排队中/执行中/成功/失败/已取消/阻塞/已完成/待审核/待开始 → Queued / Running / Succeeded / Failed / Cancelled / Blocked / Done / In review / Not started
- 按钮与操作：收起运行记录、发起新运行、重试、取消、添加依赖、移除依赖、提交反馈
- 下拉与占位：添加依赖任务…、自动方向（G2 选定）、人工反馈（会写回任务）
- 提示语：已移除依赖、已添加依赖、已发起新运行、反馈已写入任务、运行记录加载失败、操作失败
- 带变量句：`依赖 N`→`Dependencies N`、`方向：X`→`Direction: X`、`对运行 #N 反馈`→`Feedback on run #N`、`已基于 #N 重试为新运行`→`Retried as a new run from #N`

### 四、验证

- `npx tsc --noEmit`：0 错误
- `npm run build`：通过，16.09s
- 中英文案表键一致性脚本核对：MediaPanel 55/55、TaskRunPanel 38/38，无缺失键（避免英文模式下取到 undefined）
- 差异复核：删除行全部是字符串字面量替换，未删除任何事件、状态或样式逻辑
- 未做带数据的浏览器实测（本地后端未启动，面板拉不到运行记录与素材），上线前建议在正式环境点一遍素材面板与任务运行面板

### 五、备注

剩余面板中文量：`DesignLanguagePanel` 48、`SkillGovernancePanel` 37、`DesignBriefPanel` 27、`ReportsPanel` 26、`ConsentDialog` 25、`ArtifactsPanel` 22 等，可分批继续。
