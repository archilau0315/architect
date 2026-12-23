# 调试日志

## 2026-12-23｜E2.1 能力矩阵（单一真值源）+ 参数裁剪

- 模块：`config/capability.matrix.json`（新建）、`config/capability.matrix.ts`（新建）、`backend/providers/capability.js`（新建）、`backend/scripts/check-capability.js`（新建）、`backend/services/promptCompiler.js`、`backend/services/jobRunner.js`、`tsconfig.json`
- 变更简述：
  1. **矩阵数据只有一份**：`config/capability.matrix.json`，前端 `capability.matrix.ts` 与后端 `backend/providers/capability.js` 共读同一文件，任何一侧都不再单独维护模型能力。解决了「UI 能选、后端调不通」的双真值源问题（缺口 G4）。
  2. **能力字段**：`multiRef`（当前适配器真正能直传的参考图张数）、`mask`（真蒙版）、`controlAxis`（是否接受 0-100 强度语义）、`sizes`、`aspectRatios`、`maxN`、`maxResolution`；视频另有 `modes/seconds`。`null` 一律表示「不限制/未实测」，不写死。
  3. **不虚报原则**：`multiRef` 只填适配器代码里真能传的张数（openai 单图 `/images/edits`、agnes 单图、google 0 张），上游理论能力写在 `notes` 里，例如 `gpt-image-1` 标注「上游支持多图与蒙版，适配器尚未接线（留给 E3）」。
  4. **未声明模型不误伤**：`getCapability()` 查不到返回 `null`，`clampImageRequest()` 返回空补丁，`referenceLimit()` 返回 -1，调用方一律维持原行为。只有矩阵里明确声明过的模型才做启用/禁用与参数纠正。
  5. **参数裁剪**：`clampImageRequest` 把 `n/size/aspectRatio` 收进模型真实支持范围，并返回中文纠正说明（如「该模型不支持 512x512，已改用 1024x1024」）。`jobRunner.runImage` 已接：换模型不再因尺寸/张数不匹配直接报错；有纠正时写入任务 `output.adjustments`，用户可回溯。
  6. **与编译器打通**：`promptCompiler.compile` 新增可选入参 `inlineLimit`，优先用矩阵给的 `multiRef`，未传或 -1 时才按协议兜底。矩阵说 0 张就全部转文字约束，矩阵放宽到 1 张就恢复直传，不再有第二套硬编码。
  7. **配置**：`tsconfig.json` 增加 `resolveJsonModule: true`（唯一改动，用于前端 import 同一份 JSON）。
  8. **自检脚本**：`node backend/scripts/check-capability.js`，19 条断言覆盖命中/未命中、张数夹取、尺寸纠正、画幅纠正、合法参数不动、矩阵条目完整性与唯一性、与编译器联动。
- 备注：
  1. 本轮**仍未改任何 UI 组件**。矩阵的 TS 查询接口（`getCapability / supports / referenceLimit / clampImageRequest`）已就绪，下一步接线时只做「启用/禁用已有控件」，不新增控件版式。
  2. 矩阵里的数据全部来自代码事实或已验证配置，未验证的上游参数（如 sora、veo 的时长）留 `null`，不用猜测值填空。
  3. 验证：4 个 JS 文件 `node --check` 通过；`check-prompt-compiler.js` 26 项、`check-capability.js` 19 项全 PASS；`npx tsc --noEmit` 仍只有既有 11 条（全部来自 `architect/backend/*.js` 旧副本），新增的 `capability.matrix.ts` 零报错；`npm run build` 成功 18.28s，JSON 导入正常。
  4. 后端未部署，线上仍跑旧逻辑；需上传 `config/capability.matrix.json`、`backend/providers/capability.js`、`backend/services/{jobRunner,promptCompiler}.js` 后 `pm2 restart kbitai-api`。注意 `config/` 在前端构建产物里，部署前端时该 JSON 已被打进 bundle，无需单独上传到 public。
