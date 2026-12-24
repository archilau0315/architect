# 调试日志

## 2026-12-24｜P1 控制轴滑杆上线（草图遵循强度可调）

- 模块：`src/studio/canvas/composer.ts`、`src/studio/canvas/ComposerBar.tsx`、`src/studio/canvas/cardJobs.ts`
- 变更简述：
  1. **问题根因**：草图遵循规则（锁轮廓 / 体量 / 开窗 / 构图）早在后端 `services/promptCompiler.js` 里写好，但前端从未传 `controlStrength`，永远按默认值走，用户在界面上没有调节入口
  2. `composer.ts`：`ComposerSettings` 增加 `controlStrength`（0-100），默认 `25`（保结构档）；新增导出 `controlTier()`，阈值 0-30 / 31-70 / 71-100 与后端 `promptCompiler` 完全一致；`loadSettings()` 用展开默认值合并，老 localStorage 自动补字段
  3. `ComposerBar.tsx`：图片档参数面板新增滑杆（min 0 / max 100 / step 5），右侧实时显示档位文案「保结构 / 平衡 / 可改形 · 数值」，中英双语
  4. `cardJobs.ts`：有底图时才带 `controlStrength: settings.controlStrength`，纯文生图不受影响
- 验证：
  | 项 | 结果 |
  |---|---|
  | 本地 UI（headless Chrome + CDP） | 点「图片」→ 开「参数设置」→ `input[type=range]` 1 个，min 0 / max 100 / step 5 / 初值 25 |
  | 初始文案 | 「草图遵循 保结构 · 25」 |
  | 拖到 80 | 「草图遵循 可改形 · 80」 |
  | localStorage | `{"size":"auto","n":1,"controlStrength":80,…}` 已持久化 |
  | 构建 | 清空 `dist` 重打包，8 个产物，`built in 17.62s`，无报错 |
  | 线上页面 | `https://www.kbitai.com.cn/aitools/architect/` 200，引用 `index-DoqBzAT6.js` / `index-DjGXkDmc.css` |
  | 线上新 chunk | `assets/StudioApp-CntQdsjO.js` 200，2.30 MB，内含「草图遵循」与 `controlStrength` |
- 备注：
  1. 滑杆只在「图片」类型下有，且只有挂了底图才真正影响出图；纯文字生图无参考图时后端忽略该字段
  2. 老的 `dist/assets` 里历史 hash 文件已随 `dist` 清空重建消失，不再有冗余产物
  3. 线上旧 chunk 文件未删除（无引用，不影响访问），如需彻底清理可后续统一清理 `assets/` 中未被 index.html 引用的文件
  4. 已知技术债仍在：`tsc` 85 条历史类型错误（tldraw 形状类型 + 缺 `vite-env.d.ts`），不影响构建运行，待单独立项
