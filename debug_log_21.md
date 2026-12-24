# 调试日志

## 2026-12-24｜清理控制台三类报错：tldraw 多实例、字体 404/CORS、tldraw 中文缺词条

- 模块：`vite.config.ts`、`fonts.css`、`src/studio/canvas/StudioCanvas.tsx`
- 变更简述：
  1. **tldraw 多实例警告**（`@tldraw/store` 等 4 个包各出现两份 ES Module）
     - 原因：`StudioCardShape.tsx` 为了用 `HTMLContainer` 直接 `import from '@tldraw/editor'`，而 `tldraw` 主包在预构建时把 `@tldraw/store` 等内联了一份，于是同一份库被加载两遍。
     - 修复：`optimizeDeps.include` 加入 `tldraw` 与 7 个 `@tldraw/*` 子包，让 esbuild 一起预构建并抽公共 chunk；`resolve.dedupe` 同步补齐，确保只解析到一个物理副本。
     - 验证：`.vite/deps` 里 `__TLDRAW_LIBRARY_VERSIONS__` 只剩 **1 份**（改动前分散在多份里），各子包均从同一个共享 chunk 引入注册函数；StudioApp 包体积从 2722 kB 降到 2288 kB，说明重复代码确实被合掉了。
  2. **字体 404 与 CORS 报错**（`fonts.loli.net/s/inter/v18/...woff2` 全部 404）
     - 原因：`fonts.css` 里手写的 @font-face 指向 loli 镜像的 v18 旧路径，镜像已升级到 v21，旧文件被清理；文件取不到，自然也没有 `Access-Control-Allow-Origin`，于是浏览器同时报 404 和 CORS。
     - 修复：整段手写 @font-face（10 条、且 5 个字重共用同一个 300 字重文件）换成一条 `@import url('https://fonts.loli.net/css2?family=Inter...&family=Space+Grotesk...&display=swap')`，由镜像自动给出最新版本与正确字重。
     - 验证：`css2` 接口返回 200，字体文件 `access-control-allow-origin: *`；构建产物 CSS 里已带上该 @import。
  3. **tldraw 中文缺词条**（`action.toggle-tooltips`、`action.toggle-tooltips.menu`）
     - 原因：tldraw 自带的 zh-cn 语言包漏了这两条键，中文环境下必刷警告。
     - 修复：给 `<Tldraw>` 传入 `overrides.translations['zh-cn']` 补齐两条（"切换提示显示"/"显示提示"），不覆盖其它任何词条。
- 验证：
  - `npx tsc -p tsconfig.json --noEmit`：`src/`、`vite.config.ts` 零报错。
  - `npm run build` 成功（15 秒），产物 CSS 已无 v18 旧地址。
  - 本地 `vite` 起服务（3010 端口）页面返回 200，依赖预构建 32 个包、13 个共享 chunk。
- 备注：
  1. 未改任何业务逻辑，三处都只是构建配置、样式表与界面词条。
  2. 改了 `vite.config.ts` 的 `optimizeDeps`，下次启动 dev 时 Vite 会自动重新预构建；若仍看到旧警告，删掉 `node_modules/.vite` 再启动即可。
  3. `dist/assets/` 里还留着上一轮构建的旧 CSS（含 v18 字体地址），上传线上前会按部署流程清理未引用文件。
