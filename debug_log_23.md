# 调试日志

## 2026-12-24｜控制台清零：tldraw 中文语言包自托管、上传接口开发环境改序

- 模块：`src/studio/canvas/StudioCanvas.tsx`、`src/studio/api/studioClient.ts`、`public/tldraw-zh-cn.json`（站点公共目录）
- 变更简述：
  1. **tldraw 中文缺词条警告根除**
     - 原因：tldraw 从它自己的海外 CDN 拉 zh-cn.json，官方文件缺 `action.toggle-tooltips`、`action.toggle-tooltips.menu` 两条，下载后自检就打印警告。之前用 `overrides` 只能补运行时文案，压不住这条下载自检。
     - 处理：把该语言包（609 条，30KB）下载到站点公共目录 `public/tldraw-zh-cn.json` 并补上两条中文，再通过 `<Tldraw assetUrls={{ translations: { 'zh-cn': '/public/tldraw-zh-cn.json' } }} />` 指向自托管文件。
     - 附带收益：中文界面不再依赖 tldraw 海外 CDN，国内网络下不会退回英文。
  2. **`/api/upload/asset` 404 不再出现**
     - 原因：线上后端还是旧版，没有 `/asset` 路由；前端先试 `/asset` 就会先冒一次 404（随后退回 `/image` 是成功的，但控制台已经红了）。
     - 处理：开发环境改为**先走肯定存在的 `/api/upload/image`**，生产构建仍先走 `/asset`（持久目录）；并沿用"回复成功就记住可用接口"的本地缓存。
- 验证（浏览器实测，强制刷新后）：
  - 控制台仅剩 3 条正常消息（vite connecting / connected、React DevTools 提示），**无缺词条警告、无任何 404**；
  - 5 个网络请求全部 200，含 `/public/tldraw-zh-cn.json`；
  - 画布、对话栏、左侧导航、右侧检查器均正常。
- 备注：
  1. `tsc --noEmit`：`src/` 零报错。
  2. 语言包文件在站点公共目录（`kbitai_com_cn/public/tldraw-zh-cn.json`），**部署前端时要一起上传到服务器 `/www/wwwroot/kbitai.com.cn/public/`**，否则线上中文界面会退回英文。
  3. 等线上后端发出含 `/asset` 的版本后，可把开发环境也改回优先 `/asset`（持久目录不会被 1 小时清理任务删掉）。
