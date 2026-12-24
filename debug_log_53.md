# 调试日志

## 2026-12-24｜字号令牌收尾：全仓 `text-[Npx]` 清零

- 模块：`components/UnifiedInput.tsx`、`src/studio/canvas/ComposerBar.tsx`

### 一、改了什么

| 文件 | 处数 | 内容 |
|---|---|---|
| `components/UnifiedInput.tsx` | 27 | `text-[9/10/11/12/13/15px]` → `kb-fs-10/11/12/14/16`（此前已改好但未提交） |
| `src/studio/canvas/ComposerBar.tsx` | 2 | 「草图遵循」标签与档位数值两处 `text-[11px]` → `kb-fs-11` |

档位换算按 [design/visual-rules.md](file:///e:/works/Aidev/Kbitai%E7%BB%9D%E5%AF%B9%E5%AE%89%E5%85%A8/kbitai_com_cn/aitools/Architect/design/visual-rules.md#L126) 的固定规则：8/9/9.5/10/10.5→10，11/11.5→11，12/12.5→12，13/13.5/14→14，15/16→16。

因此有 4 处是「就近升档」而非等值替换，会各抬 1px：`9→10`（图片角色角标「供/受」）、`13→14`（比例锁按钮、模式切换按钮两处）、`15→16`（输入框正文）。这是既定规则下的预期变化，不是失误。

### 二、顺带带出的一处布局改动

`UnifiedInput` 外层容器 `max-w-4xl` → `max-w-3xl`（输入区最大宽度 896px → 768px），随本次一并提交。它与字号无关，属此前未提交的宽度微调；若不想保留，回退这一行即可，不影响其余 27 处字号。

### 三、验证

- `npx tsc --noEmit`：0 条错误
- `npm run build`：通过，15.55s，仅剩既有的 chunk 体积提示（StudioApp 2.31 MB / 主包 1.06 MB，与本次改动无关）
- 全仓 `.ts/.tsx` 检索 `text-[\d`：**0 处命中**（仅 `backend/admin/payments.html` 与历史文档里还有残留，前者是独立后台页、不走 tokens.css，本次不动）

### 四、备注

1. 涉及视觉效果：4 处 1px 微调 + 输入区变窄，其余纯类名替换无视觉变化
2. `components/ScreenshotCropper.tsx`、`src/studio/screens/ProjectsScreen.tsx`、`debug_log_1.md`、`debug_log_25.md` 在 `git status` 里显示为已修改，但 `git diff` 内容为空，属行尾（LF/CRLF）差异，本次不纳入提交
3. 后端未改动，无需重启 pm2；前端如需上线需重新部署 `dist`
