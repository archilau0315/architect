# 调试日志

## 2026-12-24｜接上「严格按底图轮廓/比例出图」的控制轴（A+B+C）

- 模块：
  - 新 `backend/services/airun/executors/sizing.js`（70 行）：按能力矩阵选尺寸
  - 改 `backend/services/airun/executors/image.js`：没手选尺寸时按底图比例自动选
  - 改 `backend/services/airun/executors/redraw.js`：尺寸改用能力矩阵（修潜在 400）
  - 改 `backend/services/promptCompiler.js`：参考图标注去重
  - 改 `src/studio/canvas/cardJobs.ts`、`composer.ts`、`ComposerBar.tsx`：接线 controlStrength / references / 尺寸「跟随底图」
- 变更简述：
  1. **A 控制轴接线**：有底图时自动传 `controlStrength: 25`（保结构档）。后端既有规则随即生效：
     「严格遵守参考图的建筑轮廓、体量关系、开窗位置与构图关系，只允许改变材质、色彩、光影与表现画风」
     负向约束含「建筑轮廓改变 / 窗洞位置偏移 / 新增构件 / 体量比例变化」。
  2. **B 结构参考图接线**：有底图时同时传 `references:[{role:'structure'}]` → 编译器走"结构图优先直传（inline）"。
  3. **C 比例自适应**：尺寸档新增「跟随底图」（现为默认）。后端读底图真实宽高比，在该模型**实际支持**的尺寸里选最接近的一档；用户手选尺寸时不覆盖。
  4. **附带修复**：`redraw` 原来硬编码 1536×1024，而能力矩阵里 Agnes 只支持 1024×1024 / 1024×768 / 768×1024，真实调用会 400；现统一走矩阵。参考图标注原为「结构｜结构」，已去重为「结构」。
- 验证：
  - 端到端（桩替换厂商，捕获真实请求）：1600×900 底图 + 不传 size →
    `SIZE=1024x768`（矩阵内最接近 16:9）、参考图 `data:image/png;base64,...` 直传、
    提示词含「控制强度 25/100 · 保结构」+「严格遵守参考图的建筑轮廓」+「体量比例变化」、参考图标注「参考图 1（结构）」。
  - 8 个自检脚本全绿（agents/capability/deck/design-language/mask/prompt-compiler/reference-assets/variants）。
  - `node --check` 全过；`tsc --noEmit` 无 `src/` 报错；`npm run build` 18.60s 成功。
- 备注：
  1. 能力矩阵里 Agnes 只声明 3 档尺寸（1:1 / 4:3 / 3:4），**16:9 底图无法精确对齐**，只能选最接近的 4:3。想真正 1:1 对齐比例，需要厂商支持该画幅（或换支持 aspectRatio 的通道，如 Google 系）。
  2. `controlStrength` 目前自动固定 25，未做 UI 滑杆；需要时可再加。
  3. 老调用方（不带底图、不带 controlStrength）行为不变：`shouldCompile` 仍返回 false，提示词原样发送。
