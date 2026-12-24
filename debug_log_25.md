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
