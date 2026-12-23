# KBITAI 视觉规则 v1 / Visual Rules v1

> 适用范围：Studio（`#/studio`）、经典工作台（`#/classic`）、工具页与后续新增页面。
> Scope: Studio, the classic workbench, tool pages and any new screen.
> 目标：把现有的三套样式来源收敛成一套令牌与一套组件规则，界面之间只允许「内容不同」，不允许「语言不同」。
> Goal: collapse today's three style sources into one token layer and one component spec.

---

## 0. 现状盘点 / Where we are

| 来源 Source | 位置 Path | 规模 Size | 状态 Status |
| --- | --- | --- | --- |
| 基础令牌 Base tokens | `src/ui/tokens.css` | `--kb-*` 约 68 个（含兼容梯度） | 唯一来源 / single source of truth |
| Studio 令牌 Studio tokens | `src/studio/ui/tokens.css` | `--s-*` 全部为别名 | 已归一（阶段 1 完成）/ aliased |
| 皮肤样式 Skin | `src/styles/skin.css` | 只做 `var()` 映射，0 写死色值 | 已归一（阶段 2 完成）/ mapped |

规则第一条：**只认 `--kb-*`**，`--s-*` 是别名，`skin.css` 只做映射，任何文件都不再出现写死色值。
Rule #1: `--kb-*` is the only source of truth; `--s-*` is an alias and `skin.css` only maps — no hardcoded colors anywhere.

---

## 1. 三条原则 / Three principles

1. **秩序先于装饰**：间距、字号、圆角只用规定档位，不出现「差 2px」的随手值。
   Order before decoration: spacing, type and radius use the defined steps only — no one-off 2px values.
2. **一个强调色**：全站只有一个主色承担交互，其余颜色只表达状态。
   One accent color: a single primary hue carries interaction; other colors only express status.
3. **安静的中性色**：背景、卡片、分隔线三档足够，靠层级和留白区分，而不是靠加色块。
   Quiet neutrals: three surface levels are enough; hierarchy comes from spacing and elevation, not extra tints.

---

## 2. 色彩 / Color

### 2.1 表面与线条 / Surfaces & lines

| 令牌 Token | 亮色 Light | 暗色 Dark | 用途 Usage |
| --- | --- | --- | --- |
| `--kb-bg` | `#f7f8fa` | `#0e0f11` | 页面底色 / page background |
| `--kb-surface` | `#ffffff` | `#15171a` | 卡片、面板 / cards, panels |
| `--kb-surface-2` | `#f2f4f7` | `#1c1f23` | 次级块、hover / secondary blocks, hover |
| `--kb-surface-3` | `#e9edf2` | `#262a2f` | 选中块、暗色选中 / selected blocks |
| `--kb-line` | `#e4e8ee` | `#272b31` | 1px 分隔线 / 1px dividers |
| `--kb-line-strong` | `#d3dae3` | `#3a4048` | 强调边框、卡片 hover / strong borders |

- 卡片只能用 `surface` + 1px `line`，禁止用阴影代替边框。
  Cards use `surface` + 1px `line`; shadows never replace borders.
- 同一屏最多出现 3 层表面（bg / surface / surface-2），第 4 层请改用留白。
  At most three surface levels per screen; the fourth case is solved with spacing.

### 2.2 文字 / Text

| 令牌 Token | 亮色 | 暗色 | 用途 |
| --- | --- | --- | --- |
| `--kb-text` | `#16181b` | `#e9ecef` | 标题、主数据 / titles, key data |
| `--kb-text-2` | `#4a5058` | `#b4bac1` | 正文、次级信息 / body, secondary |
| `--kb-text-3` | `#6e757e` | `#8a9199` | 说明、占位、时间 / hints, placeholder, meta |

- 一块内容最多 3 档文字色，禁止用透明度（`opacity`）制造第 4 档。
  Max three text colors per block; no opacity tricks for a fourth.

### 2.3 强调色 / Accent

| 令牌 | 亮色 | 暗色 | 用途 |
| --- | --- | --- | --- |
| `--kb-accent` | `#0b57d0` | `#8ab4f8` | 主按钮、选中、链接 / primary action, active, link |
| `--kb-accent-hover` | `#0842a0` | `#a9c8fb` | 悬停 / hover |
| `--kb-accent-soft` | `#e8f0fe` | `rgba(138,180,248,.14)` | 选中底、轻量按钮 / selected tint, tonal button |
| `--kb-on-accent` | `#ffffff` | `#0a1220` | 主色上的文字 / text on accent |

- 主色只用于「可点且当前重要」的元素；一屏主按钮不超过 1 个。
  Accent only on clickable, currently-important elements; at most one primary button per view.
- 用量比例 ≈ 中性 90% / 强调 10%；禁止用强调色做大面积背景。
  Ratio ≈ 90% neutral, 10% accent; never paint large areas with accent.

### 2.4 状态色 / Status

| 令牌 | 亮色 | 暗色 | 语义 |
| --- | --- | --- | --- |
| `--kb-ok` | `#177a3a` | `#63c384` | 成功、已连接 / success |
| `--kb-warn` | `#9a5b00` | `#e8b45f` | 待确认、需要注意 / pending, caution |
| `--kb-err` | `#b3261e` | `#e98b82` | 失败、删除 / error, destructive |

- 状态色不用于装饰；文字态用色值本身，块态用 `color-mix(… 12%, transparent)` 底色。
  Status colors are never decorative; text uses the hue, blocks use a 12% tint.

### 2.5 暗色 / Dark mode

- 暗色不是反相：表面越靠前越亮（`bg < surface < surface-2 < surface-3`），强调色改浅色值。
  Dark is not inverted: foreground surfaces get lighter; accent switches to its light value.
- 每个新组件必须同时给出亮/暗两套取值，只做一个视同未完成。
  Every component ships both themes; one-only counts as unfinished.
- 暗色同时认 `html.dark` 与 `data-theme="dark"`，首屏与旧组件不会错色。
  Dark matches both `html.dark` and `data-theme="dark"`, so first paint and legacy pages never fall back to light values.

### 2.6 兼容梯度 / Legacy ramp

旧组件里还有大量 `text-slate-400`、`bg-white`、`text-rose-400` 这类 Tailwind 类，没法直接换成语义令牌。
Old components still use Tailwind steps like `text-slate-400` or `bg-rose-400`; they cannot take semantic tokens directly.

- 这些色值集中在 `src/ui/tokens.css` 的「旧界面调色板梯度」段：`--kb-n-50…950`、`--kb-a-300…700`、`--kb-violet-*`、`--kb-ok-light/strong` 等。
  They all live in the legacy ramp section of `src/ui/tokens.css`.
- `src/styles/skin.css` 只写 `--color-slate-400: var(--kb-n-400)` 这类一行映射，不再写任何色值。
  `skin.css` only maps, e.g. `--color-slate-400: var(--kb-n-400)`.
- 新代码禁止引用梯度令牌；阶段 4 清完旧类后，这一段整段删除。
  New code must not reference the ramp; the whole section is deleted in phase 4.

---

## 3. 字体 / Typography

### 3.1 六级字号 / Six levels

| 类 Class | 字号/行高 | 字重 | 用途 |
| --- | --- | --- | --- |
| `.kb-display` | 28 / 36 | 600 | 页面大标题（少用） / page hero |
| `.kb-title` | 20 / 28 | 600 | 区块标题 / section title |
| `.kb-subtitle` | 16 / 24 | 500 | 卡片标题 / card title |
| `.kb-body` | 14 / 22 | 400 | 正文 / body |
| `.kb-label` | 12 / 18 | 500 | 字段名、按钮 / labels, buttons |
| `.kb-caption` | 11 / 16 | 400 | 说明、时间、计数 / meta |

- 字重只用 400 / 500 / 600；禁止 700 以上与斜体。
  Weights: 400/500/600 only; no 700+, no italics.
- 字号禁止自定义像素值（含 Tailwind 的 `text-[13px]` 之类）。落档规则固定：8/9/9.5/10/10.5→10，11/11.5→11，12/12.5→12，13/13.5/14→14，15/16→16，20→20。
  No ad-hoc pixel sizes; fixed folding rules: 8–10.5→10, 11–11.5→11, 12–12.5→12, 13–14→14, 15–16→16, 20→20.
- 10px 是密集面板的微缩档（表格、角标、快捷键提示），只在放不下时使用，正文与说明不得低于 11。
  10px is the compact step for dense tables and badges only; body and meta text never go below 11.
- 落地类为 `.kb-fs-10/11/12/14/16/20/28`：**只设 font-size**，行高、字重、颜色沿用组件原有类，避免统一字号时连带改布局。
  The utility classes `.kb-fs-*` set font-size only; line-height, weight and color stay with the component, so folding sizes never shifts layout.
- 数字用 `.kb-num`（等宽数字），表格与用量数字必须启用。
  Numbers use `.kb-num` (tabular); required in tables and usage metrics.
- 中英混排：中文与英文/数字之间保留自然空格，不在代码里插空格，由排版留白解决。
  CJK-Latin mixing: rely on spacing, don't inject literal spaces.

---

## 4. 间距、圆角、尺寸 / Spacing, radius, size

- 间距基数 4：可用 4 / 8 / 12 / 16 / 24 / 32 / 48，禁止 5、7、10、14 这类值。
  Base 4: allowed 4/8/12/16/24/32/48; no 5/7/10/14.
- 组件内边距：紧凑 8、常规 12、宽松 16；卡片统一 16。
  Padding: compact 8, normal 12, relaxed 16; cards always 16.
- 圆角三档：`--kb-r1` 8（按钮/输入）、`--kb-r2` 12（卡片/面板）、`--kb-r3` 16（对话框/大容器）；胶囊用 999。
  Radius: 8 controls, 12 cards, 16 dialogs, 999 pills.
- 控件高度：主按钮 36、紧凑按钮 32、输入 36、列表行 44、图标按钮 32×32。
  Sizes: primary 36, compact 32, input 36, row 44, icon button 32.
- 点击热区不小于 32×32；纯图标操作不小于 40×40。
  Hit area ≥32×32; icon-only actions ≥40×40.

---

## 5. 阴影与层级 / Elevation

| 令牌 | 用途 |
| --- | --- |
| `--kb-e1` | 悬浮元素、分段控件选中 / resting floating bits |
| `--kb-e2` | 弹窗、抽屉、菜单 / dialogs, sheets, menus |
| `--kb-e3` | 仅 Studio 模态（若确需第三档）/ Studio modal only |

- 页面内容区一律不用阴影，用 1px 边框分层。
  Content areas never use shadows; 1px borders do the layering.
- 禁止自定义阴影（含 Tailwind `shadow-lg`）。
  No custom shadows (including `shadow-lg`).

---

## 6. 组件规范 / Components

> 落点：原语全部在 `src/ui/`，样式只写在 `src/ui/tokens.css`。新页面引用原语，不再手写按钮/卡片/输入框类。
> Where: primitives live in `src/ui/`, styles only in `tokens.css`. New pages use primitives, never hand-rolled button/card/input classes.

| 规范 / Spec | 原语 / Primitive | 文件 / File |
|---|---|---|
| 6.1 按钮 | `Button` | `src/ui/Button.tsx` |
| 6.1 图标按钮 | `IconButton` | `src/ui/IconButton.tsx` |
| 6.2 单行输入 | `TextField` | `src/ui/TextField.tsx` |
| 6.2 下拉 | `Select` | `src/ui/Select.tsx` |
| 6.2 多行输入 | `Textarea` | `src/ui/Textarea.tsx` |
| 6.3 卡片 | `Card` | `src/ui/Card.tsx` |
| 6.3 面板（头 56 + 独立滚动） | `Panel` | `src/ui/Panel.tsx` |
| 6.4 胶囊 / 状态点 | `Chip` | `src/ui/Chip.tsx` |
| 6.5 加载 | `Loading` | `src/ui/Loading.tsx` |
| 6.5 空状态 | `EmptyState` | `src/ui/EmptyState.tsx` |
| 6.5 错误提示 | `ErrorState` | `src/ui/ErrorState.tsx` |
| 6.6 列表行 | `ListRow` | `src/ui/ListRow.tsx` |
| 6.6 表格 | `Table` + `Th` + `Td` | `src/ui/Table.tsx` |
| 浮层 | `Dialog` / `Sheet` | `src/ui/Dialog.tsx`、`Sheet.tsx` |
| 分段 / 页签 | `Segmented` / `Tabs` | `src/ui/Segmented.tsx`、`Tabs.tsx` |

### 6.1 按钮 / Buttons
- 四种语义：`primary`（主操作）、`tonal`（次主操作）、`ghost`（工具栏/取消）、`danger`（删除/失败重试）。
  Four intents: primary, tonal, ghost, danger.
- 高度 36（`--sm` 为 32），圆角 8，左右内边距 16/12，图标 16 + 间距 6。
  Height 36 (32 compact), radius 8, padding 16/12, icon 16 with 6 gap.
- 一个视图内主按钮最多 1 个；同组按钮高度必须一致。
  Max one primary per view; equal heights within a group.
- 禁用态统一 `opacity .45`，不换颜色。
  Disabled = opacity .45, no color swap.

### 6.2 输入 / Inputs
- 高度 36，边框 1px `line`，聚焦时边框变 `accent` 并加 3px `accent-soft` 光环。
  Height 36, 1px line, focus → accent border + 3px soft ring.
- 标签在上（12/500），说明在下（11），错误文案替换说明且用 `err` 色。
  Label above (12/500), hint below (11); error replaces hint in err color.
- 下拉与输入同高同圆角；不使用原生 `appearance` 差异样式。
  Selects match inputs in height and radius.

### 6.3 卡片与面板 / Cards & panels
- 卡片：`surface` + 1px `line` + 圆角 12 + 内边距 16；hover 只变边框色。
  Cards: surface + 1px line + r12 + p16; hover changes border only.
- 面板（检查器/抽屉）：圆角 12，头部 56 高，分隔线 1px，内容区独立滚动。
  Panels: r12, 56 header, 1px divider, independently scrolling body.

### 6.4 标记 / Chips & badges
- 高度 24，胶囊，字号 11/500；状态语义只取 ok/warn/err 三色。
  Height 24, pill, 11/500; status limited to ok/warn/err.
- 计数徽标用 `surface-3` 底 + `text-2`，不用强调色，除非是未读等需引起注意的。
  Counters use surface-3 + text-2 unless attention is required.

### 6.5 反馈 / Feedback
- 加载：局部用 14×14 转圈 + 文案；超过 1 秒的操作必须给进度。
  Loading: 14×14 spinner + text; any action >1s must show progress.
- 空状态：一句说明 + 一个下一步按钮，禁止只放插图。
  Empty state: one sentence + one next-step button; never illustration-only.
- 错误：说清「发生了什么 + 怎么办」，不用「操作失败」这类空话。
  Errors: state what happened and what to do next.

### 6.6 表格与列表 / Tables & lists
- 行高 44，表头 12/500 `text-3`，数字右对齐并等宽。
  Row 44, header 12/500 text-3, numbers right-aligned and tabular.
- 斑马纹禁用；用 1px 分隔线。
  No zebra stripes; use 1px dividers.

---

## 7. 布局 / Layout

| 区域 | 尺寸 | 说明 |
| --- | --- | --- |
| 左侧导航栏 Rail | 64（展开 196） | 图标栏默认，展开显示文字 / icon rail, expands to labels |
| 顶栏 Topbar | 56 | 标题 + 副标题 + 右侧操作 |
| 内容区 Content | 内边距 12 | 卡片间距 8 / 12 |
| 检查器 Inspector | 300 | 右侧抽屉，独立滚动 |
| 底栏 Dock | 32 | 状态与提示，字号 11 |

- 内容区栅格：移动 4 列、平板 8 列、桌面 12 列，间隔 12。
  Grid: 4 / 8 / 12 columns, 12 gutter.
- 断点：`<768` 隐藏 Rail 与 Dock；`<1024` 检查器改为覆盖式抽屉。
  Breakpoints: <768 hide rail/dock; <1024 inspector becomes overlay.
- 页面内只允许一个纵向滚动条（内容区），面板各自滚动。
  One vertical scrollbar per page; panels scroll internally.

---

## 8. 图标与图像 / Icons & imagery

- 统一 Lucide，尺寸 16（行内）/ 18（导航）/ 20（强调）/ 24（大按钮占位），描边 1.75。
  Lucide only: 16 inline, 18 nav, 20 emphasis, 24 large; stroke 1.75.
- 图标继承文字色，禁止给图标单上彩色；品牌 Logo 除外。
  Icons inherit text color; no per-icon colors except brand logos.
- Logo 三件套按项目规则引用（水印 / 公司 / 应用），不得拉伸、不得改色。
  Use the three official logos; never stretch or recolor.
- 图片容器固定比例（16:9 或 1:1），`object-fit: cover`，加载前用 `surface-2` 占位。
  Fixed aspect (16:9 / 1:1), `object-fit: cover`, `surface-2` placeholder.

---

## 9. 动效 / Motion

- 时长 180ms，曲线 `cubic-bezier(.2,0,0,1)`；抽屉/弹窗 200ms。
  Duration 180ms, easing `cubic-bezier(.2,0,0,1)`; overlays 200ms.
- 只动 `transform / opacity / background / color / border-color`，不动宽高与位置（布局跳动归零）。
  Animate transform/opacity/colors only — never width/height/position.
- 必须支持 `prefers-reduced-motion: reduce`。
  Must honor reduced-motion.

---

## 10. 可访问性 / Accessibility

- 正文对比度 ≥ 4.5:1，大字号 ≥ 3:1；暗色下同样校验。
  Body contrast ≥4.5:1, large text ≥3:1, both themes.
- 键盘焦点统一 `outline: 2px solid var(--kb-accent); outline-offset: 2px`。
  Uniform focus ring.
- 所有图标按钮必须有 `aria-label` 与 `title`。
  Every icon button needs `aria-label` + `title`.
- 颜色不能是唯一信息载体（状态另配文字或图标）。
  Color is never the only signal.

---

## 11. 工程落地 / Implementation rules

1. **令牌唯一**：`src/ui/tokens.css` 是唯一色值来源；`src/studio/ui/tokens.css` 的 `--s-*` 全部写成 `var(--kb-*)` 别名。
   Tokens live in one file; `--s-*` becomes aliases.
2. **组件原语优先**：新界面只用 `.kb-btn / .kb-input / .kb-card / .kb-chip / .kb-row / .kb-tabs / .kb-seg / .kb-dialog`，不自造按钮。
   Reuse the primitives; never hand-roll a button.
3. **Tailwind 只做布局**：允许 `flex/grid/gap/padding` 等，禁止 `text-[13px]`、`bg-[#fff]`、`shadow-*`、自定义圆角。
   Tailwind is for layout only; no arbitrary colors, sizes, radii, shadows.
4. **禁止新色**：新增语义先复用 ok/warn/err；确需新色必须在本文档登记后再用。
   No new colors without registering them here.
5. **中英双语同构**：同一位置两种语言只换文案，不换排版与尺寸。
   Both languages share identical layout and sizes.
6. **提交前自检**：亮/暗各截一张图，按第 12 节清单逐条过。
   Before merging: screenshot both themes and run the checklist.

---

## 12. 迁移顺序 / Migration order

| 阶段 | 做什么 | 验收 |
| --- | --- | --- |
| 1 ✅ | `--s-*` 改为 `--kb-*` 别名，Studio 视觉零变化 | 亮/暗截图与改造前一致（已完成） |
| 2 ✅ | `skin.css` 的 112 处写死色值替换为令牌 | 文件内 0 个 `#`；色值只在 `tokens.css`（已完成） |
| 3 ✅ | 清理 `text-[13px]`、`text-[11.5px]` 等临时字号到固定档位 | 全仓 0 处 `text-[Npx]`；只剩 10/11/12/14/16/20/28 七档（已完成） |
| 4 | 统一按钮/输入/卡片到原语，删除重复样式 | 组件清单见第 6 节；**4a 原语补齐已完成（Select/Textarea/Panel/Loading/EmptyState/ErrorState/Table），待逐页替换** |
| 5 | 回归 Studio、经典版、工具页三处 | 第 13 节清单全过 |

每一步单独提交，可回滚；阶段 1 不改任何视觉，只有代码层归一。
Each step is a separate, revertible commit; step 1 changes no pixels.

---

## 13. 验收清单 / Checklist

- [ ] 只使用 `--kb-*` 令牌，无写死色值 / only `--kb-*`, no hardcoded colors
- [ ] 字号只取 10/11/12/14/16/20/28，字重 400/500/600 / sizes limited to the seven steps, weights 400/500/600
- [ ] 间距为 4 的倍数，圆角为 8/12/16/999 / spacing multiples of 4
- [ ] 亮/暗双主题均验证 / both themes verified
- [ ] 主按钮每屏 ≤ 1 个 / ≤1 primary per view
- [ ] 状态色只表达状态 / status colors only for status
- [ ] 图标 16/18/20/24 且继承文字色 / icons sized and inherited
- [ ] 焦点环、aria-label、触控热区达标 / focus, labels, hit areas pass
- [ ] 动效 180ms 且尊重 reduced-motion / motion compliant
- [ ] 中英文切换后布局不跳动 / no layout shift between zh/en
