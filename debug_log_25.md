# 调试日志

## 2026-12-24｜画布图片灯箱：生成结果可全屏放大观察

- 模块：`src/studio/cards/ImageLightbox.tsx`（新建 140 行）、`src/studio/cards/CardBody.tsx`（130 → 194 行）
- 变更简述：
  1. 图片卡右下角的图太小看不清，新增**悬停出现「放大」按钮**（鼠标移入图片右上角显示，移出隐藏，平时不占视觉）；点按钮或直接点图片都能打开。
  2. 新增 `ImageLightbox`：`createPortal` 到 `document.body`，绕开 tldraw 画布的缩放与裁剪，`position: fixed` + 高 z-index 实现真全屏，黑底、按原比例完整显示（`objectFit: contain`）。
  3. **左右切换**：打开时收集当前页所有图片卡，按"从上到下、从左到右"排序，键盘 ← → 或两侧箭头循环切换，方便横向比较同一批结果；顶部显示标题与「第几张 / 共几张」。
  4. **Esc 或点空白处关闭**；顶部提供「下载原图」，直接下原图不压缩。
  5. 显示该图的提示词（最多两行省略），看图时能对照当时写了什么。
- 验证：
  - `tsc --noEmit`：`src/` 零报错；
  - `npm run build` 成功（18.66s）；
  - dev 服务下 `CardBody.tsx` / `ImageLightbox.tsx` 模块编译均 200。
  - 浏览器自动化工具本轮崩溃（滚动操作后所有调用超时），未能完成点击级实测，需人工确认一次。
- 备注：
  1. 只做只读展示，不改任务数据、不改接口、不动画布快照结构；`CardBody` 从 `StudioCardShape` 内部使用 `useEditor()` 读取同页图片卡，未引入新的全局状态。
  2. 灯箱与卡片同一 React 树，关闭即卸载，无残留监听（`useEffect` 内已解绑 keydown）。

## 2026-12-24｜灯箱点击无效的修复（同日追加）

- 现象：卡片上点图片 / 点「放大」，灯箱不出现，控制台无报错。
- 定位手段：浏览器自动化子代理不可用（报 "does not support browser subagent isolation"），改为**用 CDP 直连无头 Chromium**做真机验证：
  1. `document.querySelector('.tl-html-container img').click()` → 灯箱**能**弹出，说明组件与渲染没问题；
  2. `Input.dispatchMouseEvent` 真实鼠标按下/抬起 → 旧版本不弹，说明点击在 tldraw 的画布事件层被吃掉（形状内部按钮的 pointerdown 会先被选择/拖拽逻辑接管）。
- 修复：
  1. 图片区容器与按钮都加 `onPointerDown` 阻止冒泡，避免被 tldraw 当成拖拽起手；
  2. 灯箱渲染位置从"卡片内部"上移到 `StudioCanvas`：卡片只 `window.dispatchEvent('studio:lightbox')`，画布统一 `setState` 并渲染 `<ImageLightbox/>`，卡片里不再持有灯箱状态，也不再受形状重渲染影响。
  3. 灯箱根节点加 `data-studio-lightbox="1"`，便于自动化验证。
- 验证结果（无头 Chromium 真机点击）：
  - 真实鼠标点击图片 → `REAL_CLICK_OPENED = true`
  - 顶部计数显示「masterplan-birdseye · #17 · 4 / 9」，说明 9 张图已收集
  - 点「下一张」→ 图片 src 变化（`CHANGED = true`）
  - Esc → 关闭（`ESC_CLOSED = true`）
  - 控制台无报错
- 备注：`tsc` 无新增报错；`npm run build` 成功（14.68s）。
