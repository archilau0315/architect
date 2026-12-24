# 调试日志

## 2026-12-24｜修复 Studio 本地联调 500 与图片上传 404

- 模块：`src/studio/api/studioClient.ts`（前端）；本地后端启动方式
- 变更简述：
  1. **一批接口 500（providers / projects / studio/documents / studio-api/tokens / jobs）**
     - 原因：`vite.config.ts` 里这几条代理指向 `http://localhost:3001`，也就是**本地后端**；当时本地后端没启动，代理连不上，Vite 统一返回 500。
     - 处理：启动本地后端（`backend` 目录 `node server.js`）后，逐个实测：providers / projects / studio/documents / studio-api/tokens / jobs 全部 **200**。代码无需改动。
  2. **`/api/upload/asset` 404（附件上传图片失败）**
     - 排查：该路径在开发代理里指向线上 `https://api.kbitai.com.cn`。用 1x1 透明 PNG 实测：
       - `POST /api/upload/asset` → 404（线上后端版本较旧，没有这个路由）
       - `POST /api/upload/image` → 200，返回 `https://api.kbitai.com.cn/api/upload/files/xxx.png`
     - 处理：`uploadImageAsset` 改为**先试 `/asset`（持久目录），404 再退回 `/image`**，两条都失败才抛错并带上后端返回的原因。这样本地新版后端、线上旧版后端都能传成功，不需要先发版。
- 验证：
  - `tsc --noEmit`：`src/` 零报错。
  - 通过 Vite 代理实测两个上传接口，`/image` 返回 200 且给出公网地址（模型可访问）。
- 备注：
  1. tldraw 的 `missing messages for keys` 警告仍在，属上游语言包缺词条、仅开发模式打印，不影响功能。
  2. `/asset` 是持久目录、`/image` 会被后端定时清理，等后端下次发版后会自动走回持久目录，前端无需再改。
