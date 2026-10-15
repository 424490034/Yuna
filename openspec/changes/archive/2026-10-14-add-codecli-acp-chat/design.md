# UI 设计产出: add-codecli-acp-chat（taste-skill 模式）

> 模式：taste-skill（用户选定，要求契合现有 IDE 主题体系）。本文件是 build 阶段前端任务的 UI 设计依据；完整设计见 [Design Doc §5.5](../../../docs/superpowers/specs/2026-10-13-codecli-acp-chat-design.md)。

## 1. 设计基调（拨杆值）

- Density: 6（对话面板内嵌组件，紧凑但不拥挤）
- Variance: 2（严格跟随既有 yuna 对话面板语言，零新视觉方向）
- Motion: 3（仅状态过渡动画 ≤120ms，遵循用户既有 reduce-motion 偏好）

## 2. Token 单一来源（强制）

| 类别 | 来源文件 | 使用规则 |
|---|---|---|
| 颜色 | `src/renderer/src/styles/Color.ts` | 禁止新造色值；缺语义色先补 token 再用 |
| 间距 | `styles/Spacing.ts` | 组件内边距/间隙全部取自 token |
| 圆角 | `styles/Radius.ts` | 卡片/徽标/按钮圆角取自 token |
| 字号/字重/字体 | `styles/FontSize.ts` / `FontWeight.ts` / `FontFamily.ts` | 徽标/卡片文案不新设字号字重 |

## 3. 组件样式语义映射

| 组件 | 取值映射 | 交互 |
|---|---|---|
| 连接状态徽标（会话头） | active=Primary / dormant=TextGray / recovering=MaxIcon / error=Error / connecting=PrimaryAlpha | 状态切换过渡 ≤120ms；dormant 态附"立即唤醒"文字按钮 |
| ACP 权限内联卡 | 卡底=CardBg、边=BorderColor；allow 系列=Primary、reject 系列=TextRed；always 选项次级样式（描边） | 四选项按钮横排（窄面板折两行）；请求期间按钮 loading；排队指示"第 N/N 个" |
| terminal_output command 卡 | 等宽字体（FontFamily mono）、深底浅字或 CardBg+边框、行折叠展开 | 默认收起显示首行摘要 |
| usage_bar（底栏） | 填充=PrimaryLight→Primary；无 total 时仅显示已用数值 | 缺数据整块隐藏，不占位 |
| plan_update 独立卡 | 复用既有 todo 卡视觉语言（AgentBottomTodoPanel 同款），独立于 yuna plan 模式状态 | 条目勾选只读（由 CLI 驱动） |
| Composer 二级选择器 | 复用 ComposerPlusMenu 既有子菜单结构（320px 宽、分组头、禁用态灰显） | disabledReason 引导文案直达对应设置 |
| CodeCli 设置卡 ACP 开关 | antd Switch + 说明文案；子开关"注入项目上下文"缩进二级 | 开关切换走 loading |

## 4. 反模式禁令

无 emoji；无纯黑 #000 与新硬编码色值；无霓虹/外发光阴影；无英文占位文案（文案中文、动作导向）；列表渲染必带 key；请求中交互元素强制 loading。

## 5. 实施注记

- 前端任务引用本文件章节号；实现 Review 时按本表逐项核对
- 样式实现强制 styled-components（AGENTS.md）；禁内联样式
