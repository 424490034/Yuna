# Delta Spec: UI Design — 消息列表模型回复展示

## 一、Process/Result 双区展示架构

### Requirement: Process 内容折叠展示

模型回复中的过程内容（思维链、工具调用、MCP、Skills、子智能体）必须归入可折叠的 Process 组，不得与最终回复文本平铺混排。

**验收场景**：

- **Given** 模型回复包含 reasoning + tool-call + text 三种 parts
- **When** 消息渲染完成
- **Then** reasoning 和 tool-call 在 Process 折叠组内（默认折叠），text 在折叠组下方始终可见

- **Given** Process 折叠组处于折叠状态
- **When** 用户点击折叠组标题
- **Then** 展开显示完整的思维链和工具调用过程

- **Given** 消息正在流式中
- **When** Process 组有活跃的工具调用
- **Then** 标题动态显示当前工具活动描述 + 实时计时器

- **Given** 消息流式完成
- **When** 状态从 active 切换到 completed
- **Then** Process 组自动折叠为摘要标题（"已处理 · Xs · 共 N 步"）

### Requirement: Result 内容始终展示

最终回复文本（text）、翻译、文件附件、错误、引用来源必须始终展示在 Process 折叠组下方，不得被折叠。

**验收场景**：

- **Given** 模型回复包含 text part
- **When** Process 组折叠
- **Then** text 内容在折叠组下方完整可见

- **Given** 模型回复包含 error part
- **When** 消息渲染
- **Then** 错误块在 Result 区展示，不归入 Process 折叠组

### Requirement: AskUserQuestion 工具特殊处理

AskUserQuestion 工具调用归入 Result 区（始终展示），因为它需要用户交互，不应被折叠。

**验收场景**：

- **Given** 模型回复包含 AskUserQuestion tool-call
- **When** 消息渲染
- **Then** AskUserQuestion 卡片在 Result 区展示，不在 Process 折叠组内

## 二、主题适配

### Requirement: Markdown 主题 class 自动选择

SafeMarkdown 组件必须根据当前用户主题（浅色/深色）自动选择 `x-markdown-light` 或 `x-markdown-dark` class，不得由调用方手动传入（消除反转 bug 可能）。

**验收场景**：

- **Given** 用户切换到深色主题
- **When** 消息 Markdown 渲染
- **Then** 使用 `x-markdown-dark` class，内容深色背景浅色文字

- **Given** 用户切换到浅色主题
- **When** 消息 Markdown 渲染
- **Then** 使用 `x-markdown-light` class，内容浅色背景深色文字

### Requirement: 颜色 token 强制使用

消息展示层所有颜色必须使用 CSS 变量 token（`var(--xxx)`），禁止硬编码颜色值（`#52c41a`/`#ff4d4f`/`#1890ff` 等）。

**验收场景**：

- **Given** SubagentBlock 渲染成功状态
- **When** 浅色和深色主题切换
- **Then** 状态颜色使用 `var(--success)` 自动适配

## 三、设计规范

### Requirement: 圆角 token 统一

消息组件所有圆角必须使用 `Radius.ts` 的 token（Small=6px / Medium=8px / Large=10px），禁止硬编码 `border-radius` 值。

### Requirement: 间距 token 统一

消息组件 block 间垂直间距必须使用 `Spacing.ts` 的 token（XS=4px / SM=8px / MD=12px），禁止零散 margin 值。

### Requirement: 边框宽度统一

所有边框使用 `1px solid var(--border-color)`，禁止使用 `0.5px`（不同 DPR 行为不可预测）。
