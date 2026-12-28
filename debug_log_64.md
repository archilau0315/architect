# 调试日志

## 2026-12-28｜第 4 批：后台重构 + 最后一条免费通道（Pollinations）下线

- 模块：`backend/server.js`、`backend/controllers/adminController.js`、`backend/services/mediaService.js`、`backend/services/employeeService.js`、`backend/admin/*.html`

### 后台瘦身

- 侧栏去掉「支付订单」「内测申请」两项，导航只剩：仪表盘、用户管理、系统配置、使用日志
- 删除 `admin/payments.html`、`admin/beta.html` 两个页面文件
- `server.js` 删除 6 条后台路由：`/beta-requests`（查/批/拒）、`/payment-orders`（查/通过/拒），以及配套的定时积分重置任务
- 删掉不再使用的 require：`routes/beta`、`routes/payment`、`services/ph8TokenService`

### 用户详情换掉积分，改成密钥审计

- 新增接口 `GET /api/admin/users/:id/keys`（`adminController.getUserKeys`），读 `kbit_user_api_keys`
- 用户详情弹窗「积分信息」区块换成「自备 API Key」：显示厂商、Key 掩码、校验状态（已通过/失败/未校验）、最后校验时间、失败原因
- 编辑用户不再写入 `total_points` / `daily_quota`（前后端同步去掉）

### 用户端接口关闭

- `/api/payment`（充值下单）→ `410`
- `/api/beta`（内测申请）→ `410`

### Pollinations 免费出图通道下线

- 删除 `mediaService.js` 的 `generateViaPollinations()` 与 `generateViaAgnes()` 两个函数
- 出图调度从「agnes → pollinations → 用户 Key」简化为「只用用户 Key」
- 清掉 `employeeService.js` 里 `agnes`、`pollinations` 两个厂商白名单项
- 注释与厂商列表同步更新

### 备注

- 四个后端文件 `node --check` 通过；`mediaService` 可正常加载
- 5 个后台页面内联脚本语法检查通过
- 现在平台侧已无任何免费/代付模型通道，用户不配 Key 就无法生成——这是纯 BYOK 的预期行为
- 服务器 `.env` 里的 `AGNES_*`、`MEDIA_POLLINATIONS*`、`PH8_*` 均已无用，可删

## 2026-12-28｜魔法学校（Agnes 试用通道）彻底下线

- 模块：`backend/server.js`、`backend/providers/index.js`、`backend/providers/catalog.js`、`services/magicSchoolChannel.ts`、`components/Layout.tsx`、`components/InviteVerify.tsx`、`components/PasswordReset.tsx`、`components/SettingsPanel.tsx`、`src/studio/api/studioClient.ts`、`src/studio/panels/MediaPanel.tsx`

### 决策

产品已改纯 BYOK，平台不再承担任何模型费用。魔法学校是最后一个用服务端 Key 的免费通道（`AGNES_API_KEY`），一并淘汰。

### 后端断供

- `POST /api/agnes/*` 统一返回 `410 { error: 'MAGIC_SCHOOL_RETIRED' }`
- 从 `providers/index.js` 注销 `agnes` 适配器，从 `providers/catalog.js` 删除「Agnes 试用」厂商与 3 个模型，工作室厂商列表不再出现它
- 适配器与路由文件保留在磁盘（`providers/agnes.js`、`routes/agnes.js`、`services/agnesService.js`），不挂载

### 前端收敛

- `services/magicSchoolChannel.ts` 改成「死开关」：`isMagicSchoolEnabled()` 恒 false 并清掉历史 localStorage，`setMagicSchoolEnabled()` 不再生效。这样经典版里十几处 `magicSchoolEnabled` 分支自动走不到，不用逐个改
- `components/Layout.tsx` 删除侧栏「魔法学校」开关与政策弹窗，换成一行说明「模型费用由你自备的 Key 承担」
- 登录/注册/找回密码三处误导文案改掉（原文「注册即送 1000 积分，可试用魔法学校模型」已与现状不符）
- `src/studio/api/studioClient.ts` 删除 7 个 `AGNES_*` 错误码（中英各 7 条）
- `src/studio/panels/MediaPanel.tsx` 媒体面板文案去掉 Agnes 字样

### 备注

- `npx tsc --noEmit` 全量通过；三个后端文件 `node --check` 通过
- 服务器 `.env` 里的 `AGNES_API_KEY` / `AGNES_API_KEYS` 已无用，可删（下次改配置时顺手清）
- 免费图像通道 Pollinations 未在本轮范围内，保持原样

## 2026-12-28｜后台用户列表去掉积分列（批 3）

- 模块：`backend/admin/users.html`

### 改动

- 表头去掉「积分」「消耗积分」两列，剩余：ID、邮箱、昵称、等级、等级到期、状态、最后登录、操作
- 行模板同步删除 `total_earned / total_points`、`consumed_points` 两个单元格
- 空状态/加载中/加载失败四行的 `colspan` 从 10 改为 8，避免表格错位

### 备注

- 用户详情弹窗里的「总积分」「每日额度」输入框本次未动，仍可编辑；等第 4 批重构时一起处理
- `users.html` 内联脚本语法检查通过

## 2026-12-28｜转型纯 BYOK：开放注册 + 下线平台代付通道（批 1+2）

- 模块：`backend/server.js`、`backend/controllers/authController.js`、`src/services/quotaService.ts`（删除）

### 决策

产品改为「用户自备 API Key」单轨，老版本客户端不再维护。积分、等级、充值、订单审核随之失去意义。

### 批 1：开放邮箱注册

- `server.js` 补挂 `POST /api/auth/register`（接口 `authController.register` 早已写好，但一直没挂路由，前端无推广码注册实际是 404）
- 注册逻辑改为纯 BYOK：
  - 不再赠送 1000 积分，不再写 `point_logs`
  - 不再设 10 天试用期（`tier_expires_at` 留空）
  - 等级从 `beta` 改为 `free`
  - 补签 `sessionToken`（与登录同构），注册后可直接进数字工作室，不用再登录一次

### 批 2：下线平台代付通道

- `/api/ph8`、`/api/ph8-openai`（含原视频任务/项目/资产）、`/api/gateway` 统一返回：
  `410 { error: 'BYOK_ONLY', message: '平台代付通道已下线，请在数字工作室配置自己的 API Key' }`
- 删除三个不再使用的 require：`routes/ph8`、`routes/ph8Balance`、`routes/gateway`
- 删除 `middleware/videoPaidOnly` 的挂载（文件保留，避免误伤）
- 删除死代码 `src/services/quotaService.ts`（全仓唯一引用是它自己，前端已经不再调积分接口）

### 备注

- `ph8TokenService` 的 require 保留：后台订单审核代码还在用它，等第 4 批下线支付订单时一起清
- 路由文件 `routes/ph8.js`、`routes/gateway.js` 保留在磁盘上，未挂载，日后需要可恢复
- `node --check` 两个后端文件通过
- 影响：0.1.0 / 0.1.2 老客户端若还调用旧通道会收到 410，用户已确认淘汰老版本

## 2026-12-28｜后台管理角色校验（批 2：页面按钮与提示文案）

- 模块：`backend/admin/users.html`、`models.html`、`beta.html`、`payments.html`、`backend/controllers/adminController.js`

### 改动

- 四个后台页面读出 `admin_user.role`，按角色决定写操作入口是否出现：
  - `users.html`：非 super/admin 隐藏「编辑」「删除」，只剩「查看」；详情窗隐藏「保存修改」
  - `models.html`：系统配置页只给 super 显示「查看密钥 / 保存 / 删除 / 添加新密钥」，普通配置的输入框和开关对其它角色置灰（disabled）；提示文案「仅Dev可操作」改为「仅超级管理员可操作」
  - `beta.html`：内测审核按钮只给 super/admin，其它角色显示「无审核权限」
  - `payments.html`：订单「通过 / 拒绝」同上
- `models.html` 失败弹窗改为优先读 `data.message`（403 时显示中文而不是「FORBIDDEN」）
- `adminController.js` 里原有的三处角色判断改用同一个 `normalizeRole()`，避免 `super_admin` 被误判；配置写操作统一为 super（兼容 dev），提示文案改为「请联系超级管理员」
- `normalizeRole()` 增加 `dev → super` 映射：历史上页面把 dev 当最高权限，避免老账号被新校验误锁

### 备注

- 页面只是"看不见入口"，真正的拦截仍在接口层，改前端改不掉权限
- 用 `vm.Script` 抽检 7 个后台页面的内联脚本语法，全部通过；三个后端文件 `node --check` 通过

## 2026-12-28｜后台管理写接口加角色校验（批 1：仅接口层）

- 模块：`backend/middleware/adminAuth.js`、`backend/server.js`

### 背景

后台管理员表 `admins` 早有 `role` 字段，登录时也签进了 JWT，但所有 `/api/admin/*` 接口只验「是否登录」，没验「能干什么」——任何管理员账号都能改系统配置、删用户、审核订单。

### 改动

- `adminAuth.js` 新增 `requireRole(...roles)` 中间件与 `normalizeRole()`：
  - `super` 永远放行；`super_admin`、`dev` 统一归为 super
  - 角色为空按 `viewer` 处理；其它未识别角色不会被任何 `requireRole` 列表接受（等同只读）
  - 拒绝时返回 `403 { error: 'FORBIDDEN', message: '当前账号权限不足，请联系超级管理员' }`
- `server.js` 按角色给写接口挂闸：

| 接口 | 放行角色 |
|------|----------|
| `PUT/DELETE /users/:id` | super、admin |
| `POST/PUT/DELETE /configs` | 仅 super（含厂商密钥、模型开关） |
| `POST /beta-requests/:id/approve|reject` | super、admin |
| `POST /manual-send-invite` | super、admin |
| `POST /payment-orders/:id/verify|reject` | super、admin |

- 读接口（列表、仪表盘、日志、配置查询）本轮不动，operator / viewer 仍可查看
- `POST /change-password` 不放闸（改自己的密码，人人可用）

### 备注

- 后台页面写失败原本就读 `data.message` / `data.error`，403 时用户能看到中文提示；`models.html` 用 `data.error` 优先，会显示「FORBIDDEN」，如需更友好可在下一批改页面
- `node --check backend/server.js`、`node --check backend/middleware/adminAuth.js` 均通过
- 页面按钮显隐（operator/viewer 隐藏写操作入口）留待下一批

## 2026-12-28｜客户端启动自动检测新版本

- 模块：`electron/main.cjs`、`electron/preload.cjs`、`src/desktop/bridge.ts`、`src/desktop/UpdateNotice.tsx`、`src/studio/StudioApp.tsx`

### 方案（用户选 A：只提示，不静默自动安装）

- 主进程向 Release 接口问最新版本：先问 Gitee（国内可达），失败再问 GitHub，都由主进程发起，不受页面跨域限制
- 与 `app.getVersion()` 比较（`compareVersion` 只比数字段），有更新则取 Release 里的 `.exe` 直链
- 前端 `UpdateNotice` 弹窗提示当前版本与最新版本，按钮调用 `shell.openExternal` 打开下载
- 用户点「以后再说」记入 `kbit-update-skipped`，同一版本不再打扰

### 新增 IPC

- `desktop:checkUpdate` → `{ hasUpdate, current, latest, notes, downloadUrl }`
- `desktop:openExternal`（只放行 http/https）

### 备注

- 版本升到 0.1.2（含上一版登录窗修复），避免与 0.1.0 / 0.1.1 混淆
- `node --check` 与 `tsc --noEmit` 通过

## 2026-12-28｜修复桌面客户端无登录窗口（登录入口点了没反应）

- 模块：`src/studio/StudioApp.tsx`、`components/InviteVerify.tsx`

### 现象

客户端打开提示「请先登录」，但点「去登录」没有任何反应，看不到登录/注册窗口。

### 根因

- 工作室顶部提示里的链接是 `#/classic`，而路由只在启动时判断一次（`index.tsx`），改 hash 不会重新渲染 → 点击无效
- 桌面版从 `file://` 启动，用户没有其它入口进入登录页

### 改动

- 工作室内置登录浮层：检测到 `UNAUTHORIZED` 时自动弹出，横幅「去登录」改为按钮再次打开
- 复用现有 `InviteVerify`，新增 `initialMode` 属性，工作室弹出时默认停在「登录」页签
- 登录成功后写入会话并刷新页面，各页面带身份重新加载

### 验证（Electron + CDP 实测）

- 清空会话后启动：登录浮层自动出现，页面含「用户登录」「登录账号」及密码输入框
- `npx tsc --noEmit` 通过，`npm run build:desktop` 通过

## 2026-12-28｜天翼云息壤接入地址改为用户确认的 ai.ctaigw.cn

- 模块：`backend/providers/catalog.js`

### 改动

- 内置厂商「天翼云息壤」的 Base URL 由 `https://wishub-x6.ctyun.cn/v1` 改为用户确认的 `https://ai.ctaigw.cn/v1`

### 实测（同一个 AppKey，四个地址结果一致）

| 地址 | 裸模型名 | 组名前缀 `ForArchitect/模型名` |
|---|---|---|
| `wishub-x6.ctyun.cn/v1` | 模型未开通 | 该区域暂时不支持 |
| `ai.ctaigw.cn/v1` | 模型未开通 | 该区域暂时不支持 |
| `ai.ctaigw.cn/coding/v1` | 模型未开通 | 该区域暂时不支持 |
| `ai.ctaigw.cn/coding` | 模型未开通 | 该区域暂时不支持 |

### 结论

- 密钥与地址都没问题，是账号侧模型未开通（`model_not_activated`）；需在息壤控制台开通模型后才可调用
- 组名前缀写法能被平台识别（错误码由 `model_not_found` 变为 `model_unavailable_in_region`），说明服务组存在
- `wishub-x1/x2/x4/x7` 从本机 TLS 连不上（exit 35），`wishub-x5` 报 AppKey 不存在，均与本账号无关

## 2026-12-28｜接入天翼云息壤（MaaS）模型

- 模块：`backend/providers/ctyun.js`（新增）、`backend/providers/index.js`、`backend/providers/catalog.js`

### 改动

1. 新增 `ctyun` 协议适配器：复用 OpenAI 的对话结构，但自测与报错两处按天翼云的特例处理
2. `providers/index.js`：注册 `ctyun` → `./ctyun`
3. `providers/catalog.js`：新增内置厂商「天翼云息壤」，Base URL `https://wishub-x6.ctyun.cn/v1`，挂 11 个对话模型

### 踩坑

1. 用户给的 `https://ctxirang.ctyun.cn/maas/service/serviceGroup` 是控制台网页，不是接口地址，POST 一律 405
2. 真实网关是 `https://wishub-x6.ctyun.cn/v1`（OpenAI 兼容）。逐个探测 `wishub-x1..x10` 只有 x6 有响应
3. 该网关 `/models` 恒返回 `AppKey不存在，请使用正确的AppKey`，与密钥是否正确无关 → 自测改为「用目录里的模型做一次 1 token 对话」
4. 报错体把真实原因放在 `detail` 里（嵌套 JSON 字符串），通用适配器只能显示 `INVOKE_MODEL_ERROR` → 新增 `unwrapMessage()` 展开成中文原因

### 验证

- 两个 AppKey 均能通过鉴权，但**没有任何模型被开通/授权**：
  - `模型未开通`：DeepSeek-V3 / V3.1 / V3.2 / R1 / R1-0528 / Qwen3-32B / Qwen2.5-72B / GLM-5.1 / Kimi-K2 / Doubao-Seed-2.0-pro
  - `模型不存在`：GLM-4.5、GLM-4.6、MiniMax-M2、ERNIE-4.5、Qwen3-VL-235B-A22B 等
- 适配器实测：自测返回 `MODEL_NOT_ACTIVATED`，文案为「密钥可以通过鉴权，但目录里的模型在当前账号下未开通…（上游返回：模型未开通，请联系管理员）」
- 三个文件 `node --check` 通过

### 待办

- 用户需在息壤控制台「服务组」里开通至少一个模型（建议 `DeepSeek-V3`），开通后把 AppKey 填进项目密钥设置即可使用

## 2026-12-28｜NSIS 安装包打包成功（对齐 ArchiKen 方式）

- 模块：`electron-builder.yml`、`build/nsis-shortcuts.nsh`（新增）、`scripts/build-installer.cjs`（新增）、`package.json`

### 改动

1. `electron-builder.yml`：NSIS 可选安装目录、桌面 + 开始菜单快捷方式、中英安装界面、`runAfterFinish: false`
2. `build/nsis-shortcuts.nsh`：`customInstall` 宏把桌面/开始菜单快捷方式重建为带 `--no-sandbox`（不带参数本机启动即崩）
3. `scripts/build-installer.cjs`：临时英文目录输出（避免 NSIS 在中文路径写卸载器失败），产物拷回 `release/`
4. `package.json`：`name` 含中文与括号被 electron-builder 26 拒绝（Invalid name），改为 `chief-image-architect`；`dist:desktop` 改走新脚本

### 踩坑

1. 根目录 `node_modules` 与 electron-builder 依赖冲突 → 借用 ArchiKen 的 builder（`ELECTRON_BUILDER_CLI` 可覆盖）
2. 打包阶段联网下载 Electron 运行包被掐断：`Client network socket disconnected before secure TLS connection was established`
   → 加 `--config.electronDist=<项目>/node_modules/electron/dist`，直接用本地 Electron，全程不联网

### 产物

- `release/ChiefImageArchitect-Setup-0.1.0.exe`（149.1 MB）+ `.blockmap` + `latest.yml`（sha512 校验值齐全）
- 发布到 GitHub Release：`archilau0315/architect` 的 `v0.1.0`（Release 附件方式，超过 Git 单文件 100MB 上限，不入库）

### 备注

- 用户 Edge 打开 github.com 报 `NET::ERR_CERTIFICATE_TRANSPARENCY_REQUIRED`（本机 HTTPS 被拦截），内置浏览器可正常访问
- 安装实机验证未执行（用户取消了静默安装），快捷方式参数由 `.nsh` 保证，待用户安装后确认

## 2026-12-28｜PPT / HTML 生成不再限定页数

- 模块：画布 PPT 提示词、提案大纲/版式模板、交付物与方案册导出
- 背景：用户要求「生成的 PPT 或 html，不要限定页数」，经确认为全部放开（提示词 + 模板 + 导出截断 + 方案册上限）

### 改动清单

1. 提示词去页数（6 处）
   - `src/studio/canvas/cardJobs.ts`：画布 PPT 大纲「共 6-10 页」→「页数不限，按内容需要组织」
   - `backend/services/deliverableService.js`：「8–12 页幻灯片」→ 不限页数
   - `backend/services/briefService.js`、`templateService.js`：「给出 12 页提案页序」→ 不限页数
   - `backend/services/agentSeeds.js`、`skillService.js`：「按 P1–P12 编号」→「按 P1、P2… 顺序编号，页数不限」
2. 固定模板（2 处）
   - `backend/services/outlineService.js`：标题「提案大纲（12 页）」→ 按实际条目数动态显示，并注明可按需增删
   - `backend/services/slidesService.js`：标题「版式细化（12 页）」→「版式细化（页数不限）」，末尾补充页序仅为建议、可增删
3. 导出硬截断（2 处）
   - `backend/services/studioExport/legacy.js`：删除 `MAX_SLIDES = 30` 与 `.slice(0, MAX_SLIDES)`，模型给多少页就导出多少页
   - `backend/services/studioExport/deckSource.js`：删除 `MAX_PAGES = 30`、`MAX_DIRECTIONS = 8`；`loadProjectDirections` 去掉 SQL `LIMIT ?`，`pageCount` 不再 `Math.min` 截断；导出项同步去掉 `MAX_DIRECTIONS`
   - 保留 `MAX_COMPARE = 4`：它只是单页对比图的排版数量，不限制总页数

### 验证

- `node --check` 9 个后端改动文件全部通过
- `npx tsc --noEmit` 通过
- `backend/scripts/check-deck.js` 的页数断言（3 个方向 = 8 页）与本次改动兼容，无需调整

### 备注

- 后端需上传服务器并 `pm2 restart kbitai-api` 才生效；前端需重新 build 上传。部署等用户指令
- 桌面客户端若要用新提示词，需重跑 `npm run make:portable` 并重打 zip

## 2026-12-26｜图标最终方案：复制到 %LOCALAPPDATA% 再引用（已验证显示正常）

- 模块：`scripts/portable.cjs`

### 结论

用户实测：同一份 `app-icon.ico` 放在桌面能正常显示，放在 `release\portable\ChiefImageArchitect\` 下就读取失败 → 文件没问题，是该目录路径被外壳拒绝（安全软件对新下载目录的限制）。

### 处理

1. `Create-Shortcut.bat` 改为：先把 `app-icon.ico` 复制到 `%LOCALAPPDATA%\ChiefImageArchitect\app-icon.ico`，快捷方式引用该副本
2. 就地把桌面快捷方式指向该副本并刷新缓存 → **图标显示正常**
3. 重建绿色版（55 文件 / 339.4 MB）并重打 zip（145 MB，14:08）

## 2026-12-26｜改用 Pillow 生成标准 ico（ImageMagick 未安装）

- 模块：`scripts/make-icon.py`（新增）、`scripts/make-icon.ps1`（删除）、`scripts/portable.cjs`

### 背景

清缓存 + 重启资源管理器后图标仍空白，手写的 ico（PNG 帧版、位图帧版）都不被外壳渲染。

### 环境结论

- 本机无 ImageMagick：`magick` 不在 PATH，`C:\Program Files` 无相关目录，也没有 winget/scoop 可装
- 本机有 Python 3.14.3 + Pillow 12.2.0，Pillow 的 ICO 输出即标准格式

### 处理

1. 新增 `scripts/make-icon.py`：Pillow 生成 16/24/32/48/64/128/256 七尺寸 `app-icon.ico`（213,905 字节）
2. `portable.cjs` 改为调用 `python scripts/make-icon.py`，图标名 `app-icon.ico`，`Create-Shortcut.bat` 同步
3. 删除手写 ico 的 `make-icon.ps1`
4. 用 `[System.Drawing.Icon]::ExtractAssociatedIcon` 验证外壳可读取：识别为 32×32，像素 A=255 rgb=67,54,33
5. 重建快捷方式指向 `app-icon.ico`，重打 zip（145 MB，包内仅 `app-icon.ico`）

## 2026-12-26｜快捷方式图标仍空白：确认是图标缓存，改名 + 清缓存

- 模块：`scripts/portable.cjs`、`scripts/make-icon.ps1`

### 排查

1. 用 WPF `BitmapDecoder` 解析 `archi01.ico`：6 帧全部解码成功（64/32/48/128/16/256，Bgra32）→ 图标文件完全正常
2. 在快捷方式属性里手动选同一个 `archi01.ico`，图标仍不变 → 与文件内容无关
3. 结论：Windows 按「文件路径」缓存图标，同名覆盖不会失效

### 处理

1. 图标文件改名 `archi01.ico` → `app-logo.ico`（新路径绕开旧缓存），`portable.cjs` 生成与 `Create-Shortcut.bat` 引用同步改名
2. 停掉 explorer → 删除 `%LOCALAPPDATA%\IconCache.db` 与 `Microsoft\Windows\Explorer\iconcache_*.db`（清理后剩余 0）→ `ie4uinit.exe -ClearIconCache` → 重启 explorer → `ie4uinit.exe -show`
3. 重打 zip：含 `app-logo.ico`（241,612 字节）、`Create-Shortcut.bat`、`Start-ChiefImageArchitect.bat`，145 MB

## 2026-12-26｜桌面快捷方式图标不显示：改用位图帧 + 刷新图标缓存

- 模块：`scripts/make-icon.ps1`

### 排查

1. 解析 `archi01.ico`：6 帧结构正确、PNG 签名正常、`System.Drawing.Icon` 可加载、中心像素有颜色 → 文件本身没坏
2. 源图 `archi01.png` 为 844×844 带透明背景（四角 A=0），内容区不透明，属于正常 Logo
3. 判断问题在两点：小尺寸帧全用 PNG 压缩，部分外壳渲染为空白；以及 Windows 图标缓存未刷新

### 修复

1. `make-icon.ps1` 改为：16/32/48/64 用标准 32bpp 位图帧（BITMAPINFOHEADER + 自下而上 BGRA + AND 掩码），128/256 保留 PNG 帧
2. 就地重生成 `archi01.ico`（241,612 字节：256/128 PNG，64/48/32/16 BMP），32×32 帧中心 A=255，不透明正常
3. 重建桌面快捷方式（目标 `electron.exe`、参数 `. --no-sandbox`、图标 `archi01.ico,0`），执行 `ie4uinit.exe -show` 刷新图标缓存

### 备注

- 打包 zip 前必须先关闭客户端，否则 `locales/zh-CN.pak`、`Dictionaries/*.bdic` 被占用，`Compress-Archive` 会失败并删掉旧 zip

## 2026-12-26｜绿色版桌面快捷方式（带应用图标、目标带 --no-sandbox）

- 模块：`scripts/portable.cjs`、`scripts/make-icon.ps1`（新增）、`README.md`

### 变更

1. 新增 `scripts/make-icon.ps1`：把 `dist-desktop/archi01.png` 转成多尺寸 `.ico`（256/128/64/48/32/16，PNG 内嵌），供快捷方式取图标
2. `scripts/portable.cjs` 打包时自动生成 `archi01.ico`，并写出 `Create-Shortcut.bat`：按当前所在目录在桌面创建 `ChiefImageArchitect.lnk`（目标 `electron.exe`、参数 `. --no-sandbox`、图标 `archi01.ico`、工作目录为程序目录）
3. 快捷方式只能存绝对路径，因此做成「解压后运行一次」的脚本，换目录需重跑

### 踩坑

- `.ps1` 用 UTF-8 无 BOM + LF 时，PowerShell 5.1 解析 `param(...)` 报 `Unexpected token ')'` → 改为 UTF-8 带 BOM + CRLF
- 图标源图在 `dist-desktop/` 子目录而不是绿色版根目录，路径写错导致 `FromFile` 拿到空值、生成 1KB 空白图标 → 修正路径后图标 232KB

### 实测

| 项 | 结果 |
|---|---|
| 生成图标 | `archi01.ico`，232,490 字节，6 个尺寸 |
| 快捷方式目标 | `...\ChiefImageArchitect\electron.exe` |
| 快捷方式参数 | `. --no-sandbox` |
| 快捷方式图标 | `...\archi01.ico,0` |
| 双击快捷方式 | 启动成功，主进程 + 3 个子进程，窗口标题「首席图像架构师 / Chief Image Architect」 |

## 2026-12-26｜NSIS 安装包尝试与结论（暂以绿色版交付）

- 模块：`electron-builder.yml`（未改）、`package.json`、`debug_log_64.md`

### 过程

1. 根目录 `node_modules` 混用了新版依赖，electron-builder 起不来：`proper-lockfile` 需要 signal-exit 3.x 但被提升成 4.1.0（报 `onExit is not a function`）、`chalk` 是 5.x（报 `chalk.underline is not a function`）
2. 在 `%TEMP%\kbit-builder` 装了一套独立打包环境（electron-builder 26.18.0，走 npmmirror，需清空 HTTP_PROXY），并用 `--projectDir` 指向暂存目录规避项目 package.json 名称含中文（`Invalid name`）
3. 预置 Electron 缓存后成功产出 `release/win-unpacked`（含 `ChiefImageArchitect.exe`），但生成卸载程序时 NSIS 桩程序返回退出码 2
4. 定位：把同一个桩程序复制到 `%TEMP%` 再运行可正常写出卸载程序，说明是安全软件对“刚生成的可执行文件首次执行”的拦截；重试时又出现进程被杀（exit=null）

### 结论

- 打包后的 `ChiefImageArchitect.exe` 不带参数启动仍会崩（实测进程直接退出），必须带 `--no-sandbox`；而 NSIS 安装包生成的桌面快捷方式不带该参数，装完双击会崩
- 因此安装包方案暂缓，交付形态定为绿色版 + 带参数的启动器 `Start-ChiefImageArchitect.bat`
- 已清理未完成的 `release/win-unpacked`、`.nsis.7z`、残缺 Setup exe，避免误分发

## 2026-12-26｜桌面客户端绿色版打包与 file:// 资源路径修复

- 模块：`scripts/portable.cjs`（新增）、`vite.config.ts`、`package.json`

### 变更

1. 新增绿色版打包脚本 `scripts/portable.cjs`（`npm run make:portable`）：Electron 运行时 + `electron/` + `dist-desktop/` + `Start-ChiefImageArchitect.bat` 启动器，不依赖 electron-builder、不联网；只保留 `zh-CN.pak` / `en-US.pak` 两个语言包
2. `vite.config.ts` 新增构建期插件 `kbit-relative-public`（仅桌面模式生效）：把产物里的 `/public/xxx` 引用重写为 `./xxx`
3. `package.json` 新增 `make:portable` 脚本

### 原因与修复

- 桌面端从 `file://` 加载页面，`/public/archi01.png`、`/public/LOGOkbitwater.png`、`/public/tldraw-zh-cn.json`、`/public/payment_${ie}_qrcode.png` 会被解析到 `C:\public\` 而 ERR_FILE_NOT_FOUND → 构建期统一改成相对路径（正则兼容模板字符串拼接），重建后产物中 `/public/` 引用清零

### CDP 实测（绿色版 release\portable\ChiefImageArchitect）

| 项 | 结果 |
|---|---|
| 启动方式 | `electron.exe . --no-sandbox`（启动器已内置参数）|
| 页面 | `file:///.../dist-desktop/index.html`，标题正确 |
| 界面就绪 | 约 2 秒，无启动遮罩残留 |
| `window.kbitDesktop` | object |
| `__KBIT_API_BASE__` | https://api.kbitai.com.cn |
| 线上接口直连 | `/api/health` HTTP 200（file:// 下跨域正常）|
| 资源错误 | 修复前 2 条 ERR_FILE_NOT_FOUND，修复后为 0 |
| 剩余报错 | `/api/providers` 等 401，未登录的正常响应 |

### 产物

- 目录：`release/portable/ChiefImageArchitect`（53 个文件、339.2 MB）
- 压缩包：`release/ChiefImageArchitect-portable-0.1.0.zip`（144.7 MB）
- 分发说明：解压后双击 `Start-ChiefImageArchitect.bat`；不要直接双击 `electron.exe`（无参数会崩，退出码 0xC0000003）

### 备注

- `release/`、`dist-desktop/` 已在 `.gitignore` 中，产物不入库
- NSIS 安装包仍因缺少 `app-builder-bin`（需联网下载）未生成

## 2026-12-26｜桌面客户端实测与修复（dev:electron）

- 模块：`electron/main.cjs`、`electron/preload.cjs`、`electron/dev.cjs`、`package.json`

### 实测发现与修复

1. Electron 在本机启动即崩（退出码 `0xC0000003`），连 Archi_Ken 原有的 30.5.1 副本也一样 → Chromium 沙箱与本机 Windows 不兼容；`dev.cjs` 启动参数与 `main.cjs` 的 `app.commandLine.appendSwitch('no-sandbox')` 同时关闭沙箱后正常
2. `require.resolve('vite/bin/vite.js')` 被 vite 的 exports 限制 → 改为直接拼 `node_modules/vite/bin/vite.js`
3. 手工写入的 `local-sources.json` 带 UTF-8 BOM 导致 `JSON.parse` 失败、白名单为空 → `readRoots` 增加 BOM 兼容
4. `kbit-file://` 预览两种写法都不可用：Node 可读流不能作为 `Response` body（fetch 失败）、`net.fetch(file://)` 亦失败 → 改为 `fs.promises.readFile` 返回 Buffer，并按扩展名给 MIME，补 `access-control-allow-origin: *`
5. npm 官方源与 npmmirror 安装 Electron 均超时 → 直接解压本机 `electron-v44.10.2-win32-x64.zip` 到 `node_modules/electron/dist`，补 `index.js`/`path.txt`/`package.json`；`package.json` 依赖版本同步为 `^44.10.2`
6. 缓存目录写入 `AppData` 报“拒绝访问”，是本机运行环境的限制，不影响功能

### CDP 实测结果（dev 窗口）

| 项 | 结果 |
|---|---|
| `window.kbitDesktop` | object |
| `__KBIT_API_BASE__` | https://api.kbitai.com.cn |
| 白名单读取 | 正常 |
| 目录扫描 | 3 个文件 / 3 张图，中文文件名正常（鸟瞰、立面、夜景）|
| 越权目录扫描 | `not registered` |
| 图片读取 | 70 字节 |
| `kbit-file` 预览 | `img` 加载成功 |
| 越权读文件 | 被拒绝（路径不在已登记目录内）|

### 备注

- 待人工确认唯一一项：登录后在知识库点「本地素材库 → 添加本地目录」，确认弹出 Windows 资源管理器
- 沙箱关闭（`no-sandbox`）是当前机器的兼容措施，需在发布说明中注明

## 2026-12-26｜桌面客户端（薄壳）第一版

- 模块：`electron/main.cjs`、`electron/preload.cjs`、`electron-builder.yml`、`src/desktop/bridge.ts`、`src/desktop/localSources.ts`、`src/desktop/LocalSourceDialog.tsx`、`vite.config.ts`、`src/studio/api/studioClient.ts`、`src/studio/screens/KnowledgeScreen.tsx`、`package.json`

### 变更

1. 新增 Electron 薄客户端：主进程只做四件事——选目录、扫目录、读文件、资源管理器定位，其余全走线上 `api.kbitai.com.cn`
2. 本地素材库“只指向不复制”：目录路径登记在 `userData/local-sources.json`，渲染层 `kbit-local-sources-v1` 缓存图片清单（最多 400 条）
3. 安全约束：`readFile`/`scanDirectory` 仅允许已登记根目录内的路径；读文件上限 100MB
4. 新增 `kbit-file://` 协议用于本地缩略图预览，避免直接暴露 `file://`
5. 知识库新增「本地素材库」按钮，仅 `isDesktop()` 为真时显示；勾选图片后压缩上传（复用 `compressImage` + `uploadKnowledgeImages`）
6. `vite.config.ts` base 按 `KBIT_DESKTOP` 切换：桌面 `./`，网页 `/aitools/architect/`
7. `studioClient.apiBase()` 支持 preload 注入的 `__KBIT_API_BASE__`，桌面端固定连线上
8. `package.json` 新增 `main`、`dev:electron`、`build:desktop`、`dist:desktop` 与 electron/electron-builder 依赖
9. 不引入 concurrently/wait-on/cross-env：改用 `electron/dev.cjs` 自起 vite 并等待就绪，`build:desktop` 用 `vite build --mode desktop`，少三个包
10. 桌面产物独立到 `dist-desktop/`（`--outDir`），避免覆盖线上部署用的 `dist/`；`main.cjs` 与 electron-builder 同步指向该目录

### 备注

- 网页版行为不变（桌面入口与 IPC 全部由 `isDesktop()` 守住）
- 后端与数据库零改动
- 打包产物输出到 `release/`，首版不做代码签名与自动更新
- `npx tsc --noEmit`、`node --check` 三个 cjs 文件均通过
- `npm run build:desktop` 通过（17.00s，`dist-desktop/index.html` 引用 `./assets/...`）；`npm run build` 已恢复网页版 `dist`（引用 `/aitools/architect/assets/...`）
- npm 官方源与镜像均慢，Electron 二进制本机缓存已有 `electron-v33.4.11-win32-x64.zip`

## 2026-12-26｜知识库文件夹导入 + 图片压缩 + 413 修复

- 模块：`src/studio/screens/KnowledgeScreen.tsx`、`src/studio/screens/knowledgeFolderImport.ts`（新增）、`src/studio/utils/imageCompress.ts`（新增）、`src/studio/screens/knowledgeText.ts`、`backend/routes/knowledge.js`、Nginx 两个 vhost

### 变更

1. 「导入目录」原先填服务器路径，云端无效；改为点按钮弹出资源管理器选**本机文件夹**（`webkitdirectory`），选完自动分拣
2. 新增图片压缩：长边 1600、WebP 质量 0.8，小于 300KB 或压缩后更大则原样上传，失败回退原图
3. 文件夹导入编排独立成模块：文档逐个解析，图片每 20 张一批上传；单次最多 300 个文件、单文件 100MB，超限列出跳过原因
4. 后端单文件上限 20MB → 100MB，414/413 文案同步改 100MB
5. 单文件上传前先查体积，超 100MB 直接提示，不再等服务器返回 413
6. Nginx `client_max_body_size` 50M → 200M（api 站、www 站各一处），`nginx -t` 通过并 reload
7. 删除服务器路径输入框、`startDirImport`、作业轮询相关代码与文案

### 备注

- `npx tsc --noEmit`、`node --check` 通过
- 部署完成：前端 `index-DLJagPYG.js` 已上线；后端 4 个 js 覆盖并 `pm2 restart`；`api health 200`、上传接口未登录返回 401、Nginx 两处均 200M
- 备份：`/tmp/bak-fe-12260946.tgz`、`/tmp/bak-api-conf-12260946.conf`、`/tmp/bak-www-conf-12260946.conf`
- 压缩在浏览器端完成，服务器只存压缩图；PDF 仍不存原文

## 2026-12-25｜README 同步本轮功能

- 模块：`README.md`（15.8 KB，一文件内中英对照）

### 变更

1. 删掉指向不存在文件 `README.en.md` 的死链，改为「本文档中英双语，同文件对照」
2. 目录新增「数字工作室」入口
3. 核心特性新增「🧭 数字工作室」四条：项目制工作台、无限画布、视频流程、全站中英双语
4. 数字工作室标题去掉「（开发中）」；入口说明更新为：导航 Logo 可自定义（128×128 存本地）、主题仅亮/暗两态、`EN / 中` 切换语言并记在本地
5. 模块表补 7 行：素材与生成、视频流程、设计语言库、技能治理、同意与授权、模型市场、作品；数字员工描述改为内置五岗位 + 自定义、停用岗位保留
6. 新增「界面语言 / Interface language」小节：`TEXT = { zh, en }` 文案表、`useLang()` 订阅、`currentLang()` 供非 React 模块、不随语言切换的内容清单
7. 本地启动步骤修正重复编号（原有两个 2、两个 5）；补发布前必须删 `dist/` 的原因
8. 快速开始构建步骤改为「先 `rm -rf dist` 再 build」
9. 技术栈补设计令牌、tldraw 5.7、pptxgenjs
10. 项目结构补 `src/shell`、`src/studio/*`（screens / canvas / panels / flow / cards / api / ui）、`src/kit`

### 备注

- 本轮只改文档，无代码改动，不需要构建或重启
- README.md 按此前约定未纳入 Git 提交

## 2026-12-25｜设计语言弹窗可用性修复

- 模块：`src/ui/Dialog.tsx`、`src/studio/panels/DesignLanguagePanel.tsx`、新增 `src/studio/panels/DesignLanguageColorField.tsx`

### 变更

1. Dialog 弹窗改挂载在带 `data-theme` 的 `.kb-root` 容器里，主题就近从 `.app-shell` 读取：亮色页面不再弹暗色窗（此前 portal 到 body 只能继承 html 的暗色令牌）
2. 继承下拉改为「公司级 / 本项目」两组候选，排除自己与自己的下级，防止循环继承；当前父级不在候选里时也保留显示；无候选时给说明文案
3. 继承下拉不再因作用域是公司级而禁用；切换作用域时自动清掉不合适的项目级父级
4. 作用域未选项目时补一行提示：项目级要先在左上角选中项目
5. 色彩体系改为可视化取色：主色/辅色支持色板点选（10 个建筑常用色）、系统取色器、色号输入，实时色块预览；黑白灰标签改为「黑白灰比例」
6. 保存逻辑放宽：公司级语言也可以继承父级

### 备注

- 面板文件 500 行，取色控件已拆到独立子模块；`npx tsc --noEmit` 通过
- 仅前端改动，未执行构建与部署

## 2026-12-25｜知识库 PDF 导入失败原因被吞 & 解析加固

- 模块：`src/studio/screens/KnowledgeScreen.tsx`、`src/studio/api/studioClient.ts`、`backend/services/knowledgeService.js`、`backend/routes/knowledge.js`

### 变更

1. 修复失败提示被吞：`handleFiles` 中 `setError(failed)` 之后立刻 `await load()`，而 `load()` 首行 `setError('')`，React 合并更新后错误条永远为空。改为先刷新列表、再写失败原因
2. 逐文件反馈：导入时显示「正在解析 xxx.pdf…」，单文件成功提示带字数；服务器返回 200 但无资料编号时判为失败，不再假成功
3. PDF 依赖惰性加载：缺 `pdf-parse` 时返回 `PDF_PARSER_MISSING`「服务器未安装 PDF 解析组件，请执行 npm i pdf-parse」，不再抛 Cannot find module
4. PDF 诊断信息：返回页数与字符数；解析字符 < 50 且页数 > 0 时提示疑似扫描件需 OCR
5. 去重改为「用户 + 项目 + 内容」：同一份文件导进另一个项目不再静默复用旧记录
6. 上传体积上限 10MB → 20MB，与 Nginx 的 client_max_body_size 对齐；multer 超限错误单独处理为 413，不再落到 500
7. 错误响应优先使用服务端具体原因（`err.message`），修正文案里写错的「2MB」

### 备注

- `npx tsc --noEmit`、`node --check` 均通过
- 部署需同时更新前端 dist 与后端两个 js，并在服务器执行 `npm i pdf-parse`、`pm2 restart kbitai-api`

### 部署记录（2026-12-25 15:46）

- 前端：本地 `npm run build` → `dist` 打包上传，解压到 `/www/wwwroot/kbitai.com.cn/aitools/architect`，新包 `StudioApp-CNjXYyrO.js`
- 后端：`knowledgeService.js`、`routes/knowledge.js` 覆盖到 `/www/wwwroot/api.kbitai.com.cn`，`pm2 restart kbitai-api` 成功
- 服务器核实：`pdf-parse@1.1.1`、`mammoth@1.8.0` 本就已安装，本次补进 `package.json` 依赖，防止以后 npm install 丢失
- 属主：新文件统一 `www:www`
- 备份：`/tmp/backup-fe-12251546.tgz`、`/tmp/backup-knowledgeService-12251546.js`、`/tmp/backup-knowledge-route-12251546.js`
- 健康检查：`api.kbitai.com.cn/api/health` 200，站点 200，pm2 online

## 2026-12-26｜知识库方案 A：图片直接入库（效果图 + 图名供 AI 参考）

- 模块：`backend/services/knowledgeImageService.js`（新增）、`backend/services/knowledgeService.js`、`backend/services/referenceService.js`、`backend/routes/knowledge.js`、`src/studio/api/studioClient.ts`、`src/studio/screens/KnowledgeScreen.tsx`

### 变更

1. 新增图片入库服务：一批图片建一个「图集」来源（kind=images），图片落盘 `uploads/studio/<userId>/ki-<sourceId>-<序号>.<ext>`，资产表登记图名（caption = 文件名去扩展名）
2. 中文文件名 latin1→utf8 还原，避免图名乱码
3. 新路由 `POST /api/knowledge/upload-images`（multer array，单张 ≤20MB，一次最多 60 张）
4. 资产文件读取白名单附加 uploads/studio，自定义 IMPORT_ROOTS 时上传图也能访问
5. 删除来源时连带删除资产记录；物理文件只清 uploads/studio 内，外部引用图不动（修掉「删了资料参考图还能捞到孤儿图」的问题）
6. 参考图挑选从「最新 6 张」改为按图名匹配：项目名拆词 + 建筑类型词表（住宅/办公/滨水…）+ 可选 query，图名命中权重高于资料名；无命中退回最新；输出注明选图依据
7. 前端上传入口接受 jpg/jpeg/png/webp/gif，图片自动分拣成一批上传；成功提示「已导入 N 张图片（图名取文件名）」
8. 图集在列表/详情显示图片图标与「图集」标识，不再显示「0 片段」；图集详情隐藏片段卡片

### 备注

- `npx tsc --noEmit` 与四个后端文件 `node --check` 全部通过
- 图片资料不参与文本切块检索；选图走图名匹配（参考图搜集条目）
- 部署：前端重新 build 上传 dist；后端上传 4 个 js 后 `pm2 restart kbitai-api`；无需数据库变更
