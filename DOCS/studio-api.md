# Studio 外部 API / Studio External API (P15)

> 适用于外部 Skill、Agent 或脚本调用 KBITAI Studio。开发环境为本地 `http://127.0.0.1:3001`。
> For external skills, agents or scripts. Local base URL: `http://127.0.0.1:3001`.

## 1. 认证 / Auth

1. 在 Studio 会话（本地开发 `X-Session-Token: dev-local`；线上为登录态）调用：
   `POST /api/studio-api/tokens`，请求体 `{ "name": "my-agent" }`；
   返回 `{ id, prefix, token }`，**token 只显示这一次**。
2. 外部调用时带 `X-Studio-Api-Key: sk_studio_...`，或 `Authorization: Bearer sk_studio_...`。
3. 列出 / 撤销：`GET /api/studio-api/tokens`、`DELETE /api/studio-api/tokens/:id`（Studio 会话）。

所有 token 只保存 SHA-256 哈希；撤销后立即失效。

## 2. 发现能力 / Discover

- `GET /api/studio-api/manifest`：API 说明与全部端点。
- `GET /api/studio-api/capabilities`：任务模板、媒体操作、视频机位、预算单价。

## 3. 端点 / Endpoints

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/studio-api/projects` | 项目列表 |
| POST | `/api/studio-api/projects` | 新建项目（可带 `rootPath`，需白名单） |
| GET | `/api/studio-api/projects/:id` | 项目详情（含草图、参数） |
| GET | `/api/studio-api/projects/:id/graph` | 画布语义图谱（节点 + 参考边） |
| POST | `/api/studio-api/projects/:id/media/generate` | 出图（7 种操作） |
| POST | `/api/studio-api/projects/:id/media/video` | 生成视频（免费队列） |
| POST | `/api/studio-api/projects/:id/media/audio` | 生成配乐（本地合成 WAV） |
| GET | `/api/studio-api/briefs?projectId=` | 任务单列表 |
| POST | `/api/studio-api/briefs` | 新建任务单并拆任务 |
| GET | `/api/studio-api/briefs/:id` | 任务单详情与产物 |
| POST | `/api/studio-api/briefs/:id/plan` | 按模板拆解任务 |
| POST | `/api/studio-api/briefs/:id/run-all` | 执行待办/失败项 |
| POST | `/api/studio-api/briefs/:id/items/:itemId/run` | 运行单个任务项 |
| POST | `/api/studio-api/briefs/:id/items/:itemId/deliverables` | 生成交付物（`{type:'pptx'|'html'}`） |
| GET | `/api/studio-api/jobs/:jobId` | 任务状态（对话/媒体） |

## 4. 示例 / Examples

```bash
BASE=http://127.0.0.1:3001
# 1) 用 Studio 会话创建外部 token（仅开发环境示例）
curl -s -X POST $BASE/api/studio-api/tokens \
  -H "X-Session-Token: dev-local" -H "Content-Type: application/json" \
  -d '{"name":"my-agent"}'
# => {"id":1,"prefix":"sk_studio_...","token":"sk_studio_..."}

KEY=sk_studio_xxx
# 2) 发现能力
curl -s $BASE/api/studio-api/capabilities -H "X-Studio-Api-Key: $KEY"

# 3) 任务单：创建 → 拆解 → 一键执行
BRIEF=$(curl -s -X POST $BASE/api/studio-api/briefs -H "X-Studio-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"projectId":18,"title":"外部 Agent 提案"}' | jq -r .id)
curl -s -X POST $BASE/api/studio-api/briefs/$BRIEF/plan -H "X-Studio-Api-Key: $KEY"
curl -s -X POST $BASE/api/studio-api/briefs/$BRIEF/run-all -H "X-Studio-Api-Key: $KEY"

# 4) 出图 / 绘图入项目
curl -s -X POST $BASE/api/studio-api/projects/18/media/generate -H "X-Studio-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"operation":"text-to-image","prompt":"现代两层住宅，钢木石","size":"512x384"}'

# 5) 读取画布图谱
curl -s $BASE/api/studio-api/projects/18/graph -H "X-Studio-Api-Key: $KEY"
```

## 5. 说明 / Notes

- 媒体生成接口是同步返回（免费通道限流时可能等待 45 秒/张或更久）；超时/失败会返回 `error.code`。
- 对话型任务项 `POST .../run` 会返回 `jobId`，用 `GET /jobs/:jobId` 轮询；确定性任务一般立即进入 `review`。
- 免费视频队列可能返回 `VIDEO_FAILED`，服务端会按 `VIDEO_QUEUE_RETRIES` 自动等待重试。
- 外部 Agent 推荐流程：读 `capabilities` → 读 `graph` → 出图/视频 → 任务单 → 交付物。
- 当前 token 为单用户全权限（scopes 预留，尚未细分）。
