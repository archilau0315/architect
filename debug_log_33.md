# 调试日志

## 2026-12-24｜P2 续：交付侧比例归一 + 修 jimp v1 兼容（线上比例探测一直返回 null）

- 模块：`backend/services/airun/executors/sizing.js`、`image.js`、`redraw.js`
- 本次解决两件事：

### 一、交付侧比例归一（0.2% → 0.01%）

上游即使接受目标尺寸，也会回 `1538x863` 这种近似值。新增 `fitBase64ToRatio()`：
- 偏差 ≤ 0.2%：不动，避免无意义重编码
- 偏差 0.2% ~ 5%：居中裁到目标比例，几乎不损失画面
- 偏差 > 5%：说明模型没按要求出图，硬裁会毁构图，只记录不改

`image.js` 落盘前逐张校正，并把结果写进 `adjustments`（「画面比例由 1538x863 校正为 1534x863」），前端可读。

实测：

| 输入 | 目标比例 | 输出 | 误差 | 动作 |
|---|---|---|---|---|
| 1538x863 | 16:9 | 1534x863 | 0.014% | 裁切 |
| 1312x736 | 16:9 | 1308x736 | 0.034% | 裁切 |
| 1536x864 | 16:9 | 1536x864 | 0.000% | 不动 |
| 1024x768 | 16:9 | 1024x768 | 25% | 跳过（会毁构图） |
| 1152x1536 | 3:4 | 1152x1536 | 0.000% | 不动 |

### 二、修 jimp v1 兼容（线上比例探测一直是 null）

- 现象：线上 `ratioOf(dataUri)` 恒返回 `null`，导致 `resolveImageShape` 拿不到底图比例，永远退回默认 1024x1024
- 根因：线上 `jimp` 是 **1.6.1**，`Jimp.read` / `JimpMime.png` 挂在命名空间的 `.Jimp` 上；`sizing.js` 与 `redraw.js` 还是 v0 写法 `const Jimp = require('jimp')`，`Jimp.read` 是 undefined，被 try/catch 静默吞掉
- 修法：统一改成 `const Jimp = JimpPkg.Jimp || JimpPkg`，PNG 常量用 `JimpMime.png || Jimp.MIME_PNG || 'image/png'`（与 `agnesService` 一致）
- 影响面：局部重绘 `redraw.js` 之前同样会走 `NOT_BITMAP` 分支，等于线上局部重绘必然失败；本次一并修好

- 验证：
  | 项 | 结果 |
  |---|---|
  | 线上 `ratioOf(16:9 底图)` | 1.7777777777777777（修前 null） |
  | 线上 `resolveImageShape` | `{"size":"1536x864","ratio":1.7778}` |
  | 线上 `fitBase64ToRatio` | 1600x900 底图对 16:9 → applied=false（本来就精确） |
  | 语法检查 | sizing / image / redraw 全部 OK |
  | pm2 | online，pid 363374 |
  | 前端 | 未改动，无需重发 |

- 备注（独立问题，未在本次处理）：
  1. **线上服务器到 `apihub.agnes-ai.com` 不可达**：curl 状态 `000`（超时/被阻断），`wellai.cc` 返回 200，出口 IP 47.93.210.248（北京阿里云）
  2. 因此线上真实出图链路无法端到端验证；本次改用「函数级自检 + 本地真机图生图」验证：本地 1600×900 底图 → 输出 1538×863（比例误差 0.2%），归一后 0.014%
  3. `uploads/studio` 目录为空，说明线上从未成功落盘过生成图；如需线上生图，需给后端加国内可达的中转地址或 HTTP 代理，等确认后再动
  4. 回滚备份：`/tmp/kb_backup2_20261224141955`
