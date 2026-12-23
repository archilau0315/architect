# 调试日志

## 2026-12-23｜E2.3 Prompt 编译器 + 控制轴（只做后端，不动 UI）

- 模块：`backend/services/promptCompiler.js`（新建）、`backend/services/jobRunner.js`、`backend/scripts/check-prompt-compiler.js`（新建）、`DOCS/AI能力改造方案-v1.0-2026-12-23.md`
- 变更简述：
  1. **新建 Prompt 编译器**（278 行）：输入 `{prompt, note, brief, skills, style, references[], controlStrength, protocol}`，输出 `{system, prompt, negative, referencePlan[], trace}`。纯函数、不连库、不读环境变量、不含时间戳，同一输入两次编译逐字节一致。
  2. **输入硬规则**：`prompt / note / brief / skills / style` 五类用户字段全部按段写入最终提示词，编译末尾逐项回查，缺一即抛 `PROMPT_INPUT_LOST`（带 `details.missing`），从代码层面堵住"补充说明只存库不进提示词"的老毛病。
  3. **控制轴翻译（E2.2）**：单一 `controlStrength 0-100` 分三档：0-30 保结构（锁轮廓/开窗/构图，只改材质色彩光影）、31-70 平衡、71-100 鼓励改形；非法值兜底 50，越界被夹到 0/100。强度数值与档位文案都写进提示词，便于溯源。
  4. **参考投递计划**：按 `role` 排序，结构图优先直传（`delivery: 'inline'`），超出协议能力的转文字约束（`described`），并写进提示词；无法直传时给出 `REFERENCE_TEXT_ONLY` 告警，**不静默丢弃**。协议直传上限：`openai`/`agnes` 1 张，`google`/`anthropic` 0 张，未知协议按 0 张保守处理。
  5. **negative 真正生效**：多数图片协议没有负向参数，编译器把负向词写成提示词里的 `【避免】不要出现：…`，同时保留 `negative` 字段供支持负向提示的模型使用。
  6. **落库可溯源**：`toStorable()` 去掉原始 url（base64 会撑大任务表），只留 `urlRef`（`data:image/png#指纹` 或 http 地址），保留编译器版本号 `promptCompiler@1`、32 位 `inputHash`、各字段长度与指纹、控制档位、参考投递清单。
  7. **接入点**：`jobRunner.runImage` 增加 `shouldCompile` 判定——只有出现 `controlStrength / note / brief / style / skills / references` 才编译，老调用方（只传 prompt）行为完全不变；无 `imageUrl` 时自动取投递计划里第一张 `inline` 参考图作为图生图输入；编译结果写入任务 `output.compile`。
  8. **自检脚本**：`node backend/scripts/check-prompt-compiler.js`，26 条断言覆盖「五个字段全部进提示词 / 结构图优先直传 / 换协议后仍完整且有降级告警 / 两次编译逐字节一致 / 落库不含 base64 / 控制轴六个边界值 + 非法值兜底 / 空诉求报错」。
  9. **文档同步**：修掉 §8 P0 表格与英文 Phasing 里残留的「删 3 个无引用文件」，改为「删 2 个（已完成）」并把 `architect/` 移出 tsconfig 标为暂缓。
- 备注：
  1. 本轮**只做 E2.3 编译器 + E2.2 控制轴的后端翻译**，不碰 UI、不碰经典版 `services/geminiImagePrompt.ts`；E2.1 能力矩阵（`config/capability.matrix.ts`）与 UI 驱动显隐留到下一片。
  2. `google` 协议目前仍不支持图生图（适配器里直接抛 `UNSUPPORTED_PROTOCOL`），所以编译器对多参考图只做"转文字约束 + 告警"，不假装能直传；真蒙版与多参考直传属 E3/E1。
  3. 前端尚未传 `note / brief / style / references / controlStrength`，所以线上现在走的还是原逻辑；等 E1 参考资产层与前端接线后再真正生效。
  4. 验证：三个文件 `node --check` 通过；自检脚本 26 项全 PASS；`npx tsc --noEmit` 仍是既有 11 条（全部来自 `architect/backend/*.js`，无新增）；`npm run build` 成功（18.52s）。
  5. 后端未部署，线上仍是旧逻辑；需上传 `promptCompiler.js` + `jobRunner.js` 后 `pm2 restart kbitai-api`。
