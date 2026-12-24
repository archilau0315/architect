# 调试日志

## 2026-12-24｜视频排队兜底与错误提示（不加付费 Key）

- 模块：`backend/services/agnesService.js`、`src/studio/api/studioClient.ts`

### 一、做了什么

不加付费 Key，只针对"免费视频通道排队满"这一个现实问题做兜底和提示。

| 变更 | 位置 | 内容 |
|---|---|---|
| 队列满延后重试 | `agnesService.createVideo` | 命中 `AGNES_VIDEO_QUEUE_FULL` 时不再直接失败，先等 60 秒再试一次；只等一次，避免任务无限挂住。等待这一轮不消耗 Key 轮换次数（`attempt -= 1`），最后仍排不上才抛出原错误 |
| 延迟可配置 | 同上 | `AGNES_VIDEO_QUEUE_RETRY_MS`，默认 60000；设为 0 即关闭该兜底 |
| 错误提示改成能照做的动作 | `studioClient.ts` 的 `JOB_ERROR_HINTS` | 新增 9 个免费通道错误码的中文提示：排队满、限流、繁忙、超时、鉴权失败、上游失败、空结果、缺首尾帧、模型不在白名单 |

改动只在"失败处理"这一层，成功路径与请求参数一律未动；经典版走同一个 `createVideo`，因此同样受益。

### 二、验证

- `node --check backend/services/agnesService.js`：语法通过
- `npx tsc --noEmit`：0 条错误
- `npm run build`：通过（17.31s）
- **兜底实测**：生产跑一次真实视频任务，`elapsed = 65 s`（改动前是 30 秒内直接失败），说明确实等待了 60 秒并重试了一次；仍排队满，最终返回 `AGNES_VIDEO_QUEUE_FULL`，错误码与文案正常
- 测试任务记录已删除（`75fffb8c-…`）

### 三、部署

| 目标 | 结果 |
|---|---|
| 后端 `services/agnesService.js` | 已传并 `install -o www -g www -m 644`，`pm2 restart kbitai-api` 后 online（pid 393007） |
| 前端 dist | `rm -rf assets` 后重新解压，`chown www:www`；首页 200，实际引用的 `assets/index-SHbGrzPq.js` 200 |

### 四、备注

- 排队满时不会消耗额度，因此这次兜底重试没有额外成本
- 免费通道排队情况不可控，60 秒只是"给一次机会"，不是保证；要稳定出片仍需付费 Key（本次按决定不加）
- 观察到一个既有现象：`kbitai-api` 的 pm2 重启计数已达 326 次，后续值得单独查一下是否有频繁崩溃
