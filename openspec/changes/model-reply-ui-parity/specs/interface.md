# Delta Spec: Interface — 交互规范

## 一、Actions 按钮溢出处理

### Requirement: 横向滚动容器

模型回复底部的 Actions 操作按钮组必须使用横向滚动容器（HorizontalScrollContainer），按钮过多时横向滚动而非挤压换行。

**验收场景**：

- **Given** assistant 消息有 8 个操作按钮
- **When** 消息区域宽度不足以全部显示
- **Then** 按钮容器横向滚动，不换行不挤压

- **Given** Actions 按钮容器
- **When** 用户通过键盘 Tab 导航
- **Then** 每个按钮可正常聚焦，滚动容器自动跟随焦点

### Requirement: Hover 显隐

Actions 按钮默认隐藏（opacity: 0），仅在以下情况显示（opacity: 1）：
- 鼠标 hover 消息区域时
- 最新一条 assistant 消息（isLastAssistant）常驻显示

**验收场景**：

- **Given** 非 assistant 消息或非最新 assistant
- **When** 鼠标不 hover 消息区域
- **Then** Actions 按钮 opacity: 0 不可见

- **Given** 最新一条 assistant 消息
- **When** 页面加载
- **Then** Actions 按钮 opacity: 1 常驻可见

## 二、Process 折叠组交互

### Requirement: 折叠/展开交互

Process 折叠组支持点击标题切换折叠/展开状态。

**验收场景**：

- **Given** Process 组处于折叠状态
- **When** 用户点击标题
- **Then** 展开显示思维链 + 工具调用过程

- **Given** Process 组处于展开状态
- **When** 用户点击标题
- **Then** 折叠为摘要标题

### Requirement: 流式中默认展开

模型回复流式中（active），Process 组默认展开，用户可实时看到思考过程和工具调用状态。

### Requirement: 完成后自动折叠

模型回复流式完成（从 active 切换到 completed），Process 组自动折叠为摘要标题。用户手动展开后保持展开状态（local state）。
