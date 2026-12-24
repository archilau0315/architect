# 调试日志

## 2026-12-24｜拆分统一 AI 运行内核 airun（jobRunner 1008 行 → 265 行）

- 模块：`backend/services/jobRunner.js` 新增 `backend/services/airun/*`（10 个文件）、`backend/scripts/lib/runnerSource.js`
- 变更简述：
  1. **先侦察再动手**：原打算新建 `services/airun/providers/{openai,anthropic,gemini}.js`，核查后发现 `backend/providers/` 适配层（index/openaiCompatible/google/anthropic/agnes/http/catalog/capability）早已完整，属重复造轮子，方案作废。真正超标的只有 `jobRunner.js`（1008 行，占比最大、职责最杂）。
  2. **拆分原则**：执行内核下沉到 `airun`，`jobRunner.js` 只留排队、并发、超时、创建/取消/重试，作为薄壳委托，**对外导出一个字不改**。
  3. 新增文件与职责：

     | 文件 | 行数 | 职责 |
     |------|------|------|
     | `airun/index.js` | 258 | 一次任务五步：装配输入 → 本地/厂商分流 → 出口校验 → 执行 → 落库广播 |
     | `airun/input.js` | 245 | 员工 / 设计语言 / 参考资产 / 知识与技能注入 + `shouldCompile` + 发送范围摘要 |
     | `airun/executors/image.js` | 87 | 出图：蒙版能力校验、参数收边、提示词编译、落盘 |
     | `airun/executors/local.js` | 104 | ppt / html / video_merge / knowledge_import 本地执行 |
     | `airun/executors/video.js` | 36 | 出片：进度回调 + 下载落盘 |
     | `airun/executors/text.js` | 33 | 文本：调适配器 + 资金数字校验 |
     | `airun/lifecycle.js` | 59 | 状态机：读写任务行、取消/超时标记、权限判断 |
     | `airun/usage.js` | 38 | Key 用量记账（异常不影响任务） |
     | `airun/progress.js` | 30 | SSE 订阅与进度广播 |
     | `jobRunner.js`（薄壳） | 265 | 队列、并发 2、心跳、看门狗、创建/取消/重试、启动恢复 |

  4. **行为零改动**：`runInner` 内部顺序、超时/取消判定、`cost_json`/`output_json` 结构、`egress` 出口校验与 `keyUsage` 记账、`completeLocal` 的 `billing: 'local'` 全部逐行搬移，未做任何"顺手优化"。
  5. 自检脚本原来直接读 `services/jobRunner.js` 源码做静态断言，拆分后代码换位置会误报。新增 `scripts/lib/runnerSource.js` 把「薄壳 + airun 全部子模块」拼成一份源码，5 个 check 脚本各改 1 行引用即可，断言内容一条未改。
- 验证：
  - `node --check` 全部 11 个文件通过。
  - 8 个自检脚本全绿：`check-agents` / `check-capability` / `check-deck` / `check-design-language` / `check-mask` / `check-prompt-compiler` / `check-reference-assets` / `check-variants`。
  - `require('./services/jobRunner')` 导出清单与拆分前完全一致：`createJob,getJob,cancelJob,retryJob,subscribe,emit,recoverInterruptedJobs,checkJobTimeouts,getQueueSnapshot,SUPPORTED_TYPES`。
  - 后端 `server.js` 实启动 8 秒未崩溃，`API Server running on port 3001`；`recoverInterruptedJobs` 报错是本地无 MySQL/Redis（既有环境限制，非本次改动）。
- 备注：
  1. 未改表结构、未改 API 路由、未改前端、未改任何业务文案。
  2. 单文件行数全部 ≤300，符合「≤500 行优先」规则；`airun` 内每个文件只做一件事。
  3. 线上尚未部署，本地验证通过后再统一上传（上线只需同步 `services/jobRunner.js` + 整个 `services/airun/` 目录，无需装依赖、无需重启表结构）。
