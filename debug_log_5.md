# 调试日志

## 2026-12-23｜E3 真蒙版局部重绘（纯后端，不动界面）

- 模块：`backend/providers/openaiCompatible.js`、`backend/providers/google.js`、`backend/providers/agnes.js`、`backend/providers/capability.js`、`backend/services/jobRunner.js`、`config/capability.matrix.json`、`config/capability.matrix.ts`、`backend/scripts/check-mask.js`（新建）
- 变更简述：
  1. **OpenAI 兼容协议接真蒙版**：`image()` 新增 `mask` 入参，`loadReferenceImage(url, filename)` 支持指定文件名；有蒙版时走 `/images/edits` 原生 `mask` 字段（透明区域即重绘范围，蒙版外像素由上游保持），**没有任何"整图重生成再贴回"的代码**。
  2. **缺原图直接拒绝**：只传蒙版不传原图抛 `BAD_REQUEST`「蒙版局部重绘必须同时提供原图」，不猜、不兜底。
  3. **不支持的厂商明确报错**：`google.js` 与 `agnes.js` 收到 `mask` 时抛 `MASK_UNSUPPORTED`，文案直接给替代方案（改用 `gpt-image-1`）。对应方案 E3 的降级策略 (a)：拒绝 + 建议，而不是静默整图重绘。
  4. **任务链路先校验再调用**：`jobRunner.runImage` 在调用上游前用 `capabilityMatrix.checkMask()` 过一遍，矩阵明确不支持就抛 `MASK_UNSUPPORTED`；矩阵无信息（自定义网关）则放行，由适配器最终裁决，避免误伤。
  5. **蒙版任务留痕**：`runImage` 返回 `masked`，任务 `output.masked = true`，配合 `output.compile` 可在 E5 溯源时区分「真蒙版重绘」与普通生成。
  6. **矩阵同步**：`gpt-image-1` 的 `mask` 由 `false` 改为 `true`（已接线），notes 注明「网关需实现 mask 参数，否则上游报错」；其余模型仍为 `false`，不虚报。前端 `capability.matrix.ts` 新增 `checkMask()`，供后续禁用局部重绘入口。
  7. **自检脚本**：`node backend/scripts/check-mask.js`，14 条断言覆盖矩阵声明、拒绝文案、适配器静态契约（真有 `mask` 字段、没有贴回痕迹）、任务链路透传顺序。
- 备注：
  1. **前端一行未改**。方案里「复用 `InpaintEditor.tsx` 接入 Studio 任务链路」属于界面接线，按你的要求不做；`InpaintEditor.tsx` 现有的蒙版绘制能力保持不变。
  2. 蒙版必须是 PNG、与原图同尺寸，这是 OpenAI `/images/edits` 的上游要求；当前不本地校验尺寸，交给上游报错，避免误伤其他兼容网关。
  3. 能力矩阵目前只有 `gpt-image-1` 声明支持蒙版，其他模型调用蒙版会被明确拒绝并提示换模型——这是有意为之，符合「不支持就拒绝」的方案要求。
  4. 验证：相关 JS 全部 `node --check` 通过；`check-mask.js` 14 项、`check-capability.js` 19 项（其中蒙版断言已更新）、`check-prompt-compiler.js` 26 项全 PASS；`npx tsc --noEmit` 仍为既有 11 条（全部来自 `architect/backend/*.js` 旧副本），新增代码零报错；`npm run build` 成功 18.40s。
  5. 后端未部署，线上仍是旧逻辑；需上传 `backend/providers/{openaiCompatible,google,agnes,capability}.js`、`backend/services/jobRunner.js`、`config/capability.matrix.json` 后 `pm2 restart kbitai-api`。
