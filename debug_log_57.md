# 调试日志

## 2026-12-25｜英文模式下「重跑全部图片 / 重跑失败」仍是中文

- 模块：`src/studio/StudioApp.tsx`、`src/studio/canvas/StudioCanvas.tsx`

### 一、原因

顶部栏这两个按钮的文案是写死的中文，没有走语言判断。同一功能的状态提示、进度提示也同样写死。

### 二、改动

| 位置 | 改动前 | 改动后（英文模式） |
|---|---|---|
| StudioApp L395 顶部按钮 | `重跑全部图片` | `Rerun all images` |
| StudioApp L398 顶部按钮 | `重跑失败图片` | `Rerun failed` |
| StudioApp L396 按钮忙碌态 | `重跑中…` | `Rerunning…` |
| StudioApp L114 完成提示 | `批量重跑完成：N 张图片` | `Batch rerun finished: N image(s)` |
| StudioApp L114 完成提示（仅失败） | `失败图片重跑完成：N 张图片` | `Failed images rerun: N image(s)` |
| StudioApp L116 失败提示 | `批量重跑失败` | `Batch rerun failed` |
| StudioCanvas L312 进度提示 | `重跑图片 i/n` | `Rerunning image i/n` |

中文模式文案保持原样，未做任何改动。语言判断沿用项目既有写法 `lang === 'zh' ? 中文 : English`，没有新增 i18n 词条。

### 三、验证

- `npx tsc --noEmit`：0 错误
- 浏览器实测：点底部 EN 切英文 → 顶部栏显示 `Rerun all images` / `Rerun failed`，页面无「重跑全部图片」「重跑失败图片」中文残留，PASS

### 四、备注

右侧检查器面板（`CardInspector.tsx`）里仍有写死的中文，如「重跑此节点」「状态」等行标签，本次未动，等确认后再统一处理。
