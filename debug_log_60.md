# 调试日志

## 2026-12-25｜设计语言库面板中文硬编码清理

- 模块：`src/studio/panels/DesignLanguagePanel.tsx`（335 → 477 行）

### 一、改法

沿用已确立范式：顶部 `TEXT = { zh, en }`（62 键 × 2 语言），组件内 `const { lang } = useStudioUi(); const zh = lang === 'zh'; const s = TEXT[zh ? 'zh' : 'en'];`，带变量的句子就地按语言拼接。注释、类型定义保持中文原样。

### 二、覆盖范围（33 处）

- 面板标题、说明、新建按钮、加载中、空态
- 分组标签：本项目 / 公司默认 / 材质与构造 / 色彩体系 / 表达习惯
- 列表 Chip：项目级 / 公司级；三个图标按钮的可读标签（预览提示词 / 编辑 / 删除）
- 弹窗：标题、名称、作用域、继承、不继承、四个分组共 12 个字段的 label 与 placeholder
- 规则字段：必须出现（一行一条）、禁止出现（负向清单，一行一条）、验收规则
- 提示语：请先填写名称、已保存、保存失败、更新失败、预览失败、已删除、删除失败、加载失败、空预览提示
- 就地内联：删除确认 `window.confirm`、`继承 #id`、错误后缀、提示词前缀预览弹窗标题与说明（含 checks 条数）

### 三、验证

- `npx tsc --noEmit`：0 错误
- `npm run build`：通过，21.36s
- 中英文案表键对齐脚本核对：zh 62 / en 62，双向差集均为空
- 差异复核：删除行只有字符串字面量与 label 参数，事件处理函数（onClick/onChange）、状态逻辑、样式全部保留
- 未做带数据的浏览器实测（本地后端未启动），上线前建议在正式环境点开设计语言库面板确认

### 四、备注

1. 列表里的语言名称、后端返回的 `err.message` 属于服务端数据，不在本次硬编码范围内
2. 剩余面板中文量：`SkillGovernancePanel` 37、`DesignBriefPanel` 27、`ReportsPanel` 26、`ConsentDialog` 25、`ArtifactsPanel` 22、`DirectionsPanel` 20、`ConsentPanel` 20
