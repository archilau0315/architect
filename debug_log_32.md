# 调试日志

## 2026-12-24｜P2 比例真对齐（出图比例按底图/画幅精确匹配）

- 模块：`backend/services/airun/executors/sizing.js`、`image.js`、`redraw.js`、`backend/providers/capability.js`、`config/capability.matrix.json`、`src/studio/canvas/composer.ts`
- 根因：
  1. 能力矩阵把 Agnes 试用图片模型写成「只支持 1024x1024 / 1024x768 / 768x1024 三档」，出图执行器只能在这三档里挑最接近的一档
  2. 结果 16:9 底图（1.778）被塞进 4:3（1.333），比例误差 25%，轮廓必然被模型重排
- 实测结论（关键）：**Agnes 上游其实接受任意比例尺寸**。传 `1536x864` 回 `1312x736`（1.783）；传 1600×900 底图做图生图，回 `1538x863`（1.782），误差仅 0.2%。三档限制是我们自己写死在矩阵里的，不是上游限制
- 变更简述：
  1. 矩阵：`agnes-image-2.5-flash` / `2.1-flash` 的 `sizes` 置 `null`，新增 `freeSize: true`，notes 记录实测数据
  2. `capability.js`：能力对象透出 `freeSize`；`clampImageRequest` 只对像素尺寸做收边，`16:9` 这类画幅不再被误改成第一档
  3. `sizing.js`：新增 `sizeFromRatio()`（长边 1536、16 的倍数、面积封顶 1536×1280、1:1 固定 1024×1024）与 `resolveImageShape()`，一条路径统一裁决
  4. `image.js`：改用 `resolveImageShape()`，替换原来的「挑最近一档」
  5. `redraw.js`：局部重绘按框选区域的比例出图，贴回时不再大幅缩放
  6. 前端：尺寸 Pill 从像素档改为画幅档「跟随底图 / 1:1 / 4:3 / 3:4 / 16:9 / 9:16」；`loadSettings()` 把老的像素值迁移成 `auto`
- 优先级规则（`resolveImageShape`）：
  | 顺序 | 模型能力 | 传什么 |
  |---|---|---|
  | 1 | 用户明确传像素尺寸 | 白名单内原样传，白名单外按比例近似 |
  | 2 | 声明 `aspectRatios`（Imagen / Gemini） | 挑最接近的画幅档 |
  | 3 | 声明 `sizes` 白名单（gpt-image-1 等） | 挑最接近的像素档 |
  | 4 | 标 `freeSize`（Agnes 实测） | 按比例算精确像素 |
  | 5 | 矩阵里没有该模型 | 保守三档，避免误伤自定义厂商 |
- 验证：
  | 项 | 结果 |
  |---|---|
  | 比例换算 | 1.778→1536x864、1.333→1536x1152、0.750→1152x1536、1.000→1024x1024 |
  | Agnes 真机图生图 | 1600×900 底图 → 输出 1538×863（1.782），误差 0.2% |
  | gpt-image-1 画幅 16:9 | → 1536×1024（该模型最近档 3:2） |
  | Imagen 画幅 16:9 | → aspectRatio `16:9`（不传 size） |
  | 线上后端自检 | 5 个文件语法 OK，矩阵 JSON OK，`resolveImageShape` 三例结果正确 |
  | pm2 | online，pid 361079，149.3MB |
  | 本地 UI | 画幅按钮 6 个：跟随底图 / 1:1 / 4:3 / 3:4 / 16:9 / 9:16；点 16:9 后 localStorage `size:"16:9"` |
  | 线上前端 | 首页 200，引用 `index-B2NJ1wKa.js`；新 chunk `StudioApp-CLA3p3j4.js` 200（2.30MB） |
- 备注：
  1. 线上能力矩阵真实路径是 `/www/wwwroot/config/capability.matrix.json`（不是后端目录下），因为 `providers/capability.js` 用 `../../config` 定位，部署时容易漏传，已记录
  2. 15:9、21:9 这类底图会按精确比例出图，长边封顶 1536，不会撑爆显存
  3. 模型仍可能为了构图自行微调，但请求侧的比例误差已从 25% 降到 1% 以内；如需 100% 像素级对齐，只能换支持画幅参数且实测稳定的通道
  4. 回滚：线上备份在 `/tmp/kb_backup_20261224140828`（4 个 js + 1 个 json）
