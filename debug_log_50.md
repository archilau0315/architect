# 调试日志

## 2026-12-24｜清理第一组无用文件（9 个）

- 范围：项目根目录临时产物 + 一个已下线功能的检查脚本 + 冗余文档

### 一、已删除

| 文件 | 大小 | 依据 |
|---|---|---|
| `.tmp-site.png` | 9 KB | 临时截图，无引用 |
| `.tmp-site-new.png` | 1.8 MB | 临时截图，无引用 |
| `.tmp-site-new-hi.png` | 1.3 MB | 临时截图，无引用 |
| `.tmp-survey-hi.png` | 837 KB | 临时截图，无引用 |
| `.tmp-vite.bat` | 1 KB | 本地启动调试脚本 |
| `.tmp-vite.log` | 135 KB | Vite 启动日志 |
| `.tmp-vite.err.log` | 0 B | 空日志 |
| `check_video_fix.sh` | 10 KB | 经典版视频修复检查，视频功能已整体下线 |
| `README.en.md` | 9 KB | `README.md` 已含中英双语（95 行英文），此文件冗余 |

合计释放约 **4.1 MB**。

### 二、误判纠正：modelsSlice 不是死代码

初次扫描判定 `src/store/modelsSlice.ts` 未注册，删除后 `tsc` 立刻报错：

```
src/store/index.ts(5,27): error TS2307: Cannot find module './modelsSlice'
```

复查 [store/index.ts](file:///e:/works/Aidev/Kbitai%E7%BB%9D%E5%AF%B9%E5%AE%89%E5%85%A8/kbitai_com_cn/aitools/Architect/src/store/index.ts#L13)：`models: modelsReducer` 确实注册在 store 里，只是名字不叫 `modelsSlice`，前一次检索被其它结果截断导致漏看。

已用 `git checkout -- src/store/modelsSlice.ts` 恢复，`tsc` 回到 0 错误。

### 三、本轮跳过、需单独决策

| 项 | 原因 |
|---|---|
| `components/VideoWorkbench.tsx` | 被 `App.tsx` L5 import、L813 使用，删除必须改 `App.tsx` 的 tab 分支。它属于经典版整块，应随经典版前端统一处理，不宜单删 |
| `pnpm-lock.yaml` / `package-lock.json` | 两个都存在：`node_modules` 里同时有 pnpm 的 `.modules.yaml` 和 npm 的 `.package-lock.json`，`pnpm-lock.yaml` 更新时间更近（12-14 对 12-09）。实际用哪个包管理器需确认后再删 |
| `backend/.tmp-e2e.cjs`、`.tmp-e2e2.cjs` | 未跟踪的临时脚本，归属不明 |
| `design/`、`output/` | 合计 14 MB，需确认是素材还是产物 |

### 四、验证

- `npx tsc --noEmit`：0 条错误
- 未改动任何业务逻辑，也不需要重新构建部署
