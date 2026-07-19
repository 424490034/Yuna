# Delta Spec: openclaw-chat-ui-parity - Chat UI 对齐

## 一、Markdown 渲染

### Requirement: 代码块高亮修复

Markdown 代码块必须正确高亮，修复 PR #1176 的代码高亮问题。

**验收场景**：

- **Given** Markdown 内容包含 ` ```ts ` 代码块
- **When** 渲染代码块
- **Then** TypeScript 语法正确高亮

- **Given** Markdown 内容包含多种语言代码块（ts、python、bash 等）
- **When** 渲染代码块
- **Then** 每种语言按其语法规则正确高亮

## 二、自动滚动

### Requirement: chat follow-up 自动滚动

Chat follow-up（后续消息）必须自动滚动到底部，修复 PR #1177 的滚动问题。

**验收场景**：

- **Given** 用户在会话底部
- **When** 收到新的 assistant follow-up 消息
- **Then** 自动滚动到底部，显示新消息

- **Given** 用户滚动到历史消息（非底部）
- **When** 收到新消息
- **Then** 不自动滚动（避免打断用户阅读），但显示"新消息"提示

## 三、附件显示

### Requirement: 附件可用性显示

附件必须正确显示可用性状态，修复 PR #1171 的附件不可用问题。

**验收场景**：

- **Given** 消息包含附件
- **When** 附件可用
- **Then** 正常显示附件内容

- **Given** 消息包含附件
- **When** 附件不可用（文件不存在、权限不足）
- **Then** 显示友好提示，不崩溃

### Requirement: 文件路径显示

附件必须显示文件路径，修复 PR #1171 的文件路径显示问题。

**验收场景**：

- **Given** 消息包含文件附件
- **When** 渲染附件
- **Then** 显示完整文件路径（相对于 workspace）

### Requirement: 缓冲未完成流

未完成的流必须正确缓冲，修复 PR #1171 的缓冲问题。

**验收场景**：

- **Given** 流式响应未完成
- **When** 渲染中间状态
- **Then** 正确缓冲未完成的内容，不显示乱码

## 四、工具调用卡片样式

### Requirement: AcpToolCallCard 样式更新

`AcpToolCallCard.tsx` 必须按 PR #1169 更新样式。

**验收场景**：

- **Given** ACP timeline 渲染工具调用
- **When** 显示 `AcpToolCallCard`
- **Then** 样式与 PR #1169 一致（圆角、间距、颜色 token）

- **Given** AcpToolCallCard 渲染
- **When** 浅色和深色主题切换
- **Then** 颜色使用 CSS 变量 token，自动适配

## 五、空会话处理

### Requirement: 隐藏空新聊天

新建的空聊天必须隐藏，直到第一条消息发送，修复 PR #1162。

**验收场景**：

- **Given** 用户新建聊天
- **When** 未发送任何消息
- **Then** 该会话不在 Sidebar 列表中显示

- **Given** 用户新建聊天并发送第一条消息
- **When** 消息发送成功
- **Then** 该会话出现在 Sidebar 列表中

## 六、配置默认值

### Requirement: compaction reserveTokensFloor 默认 50000

compaction 的 `reserveTokensFloor` 默认值必须为 50000，按 PR #1154 设置。

**验收场景**：

- **Given** compaction 配置加载
- **When** 未显式设置 `reserveTokensFloor`
- **Then** 使用默认值 50000

- **Given** compaction 触发
- **When** 计算保留 token
- **Then** 至少保留 50000 token，避免上下文丢失

### Requirement: memorySearch 禁用兜底

无 user embedding config 时，memorySearch 必须禁用，按 PR #1148。

**验收场景**：

- **Given** 用户未配置 embedding
- **When** memorySearch 初始化
- **Then** memorySearch 禁用，不报错

- **Given** 用户配置了 embedding
- **When** memorySearch 初始化
- **Then** memorySearch 启用，正常工作

## 七、ACP 启动稳定性

### Requirement: 防止模型重载中断 ACP 启动

模型重载不得中断 ACP 启动，修复 PR #1178。

**验收场景**：

- **Given** ACP 子进程正在启动（initialize 阶段）
- **When** 触发模型重载（provider reload）
- **Then** ACP 启动不被中断，模型重载等待 ACP 启动完成或优雅处理

- **Given** ACP 启动完成
- **When** 模型重载
- **Then** ACP 正常运行，不受影响

## 八、Workspace 选择器样式

### Requirement: 隐藏禁用 workspace 选择器边框

禁用的 workspace 选择器必须隐藏边框，修复 PR #1174。

**验收场景**：

- **Given** workspace 选择器禁用（如已绑定会话）
- **When** 渲染选择器
- **Then** 无边框，视觉上不突兀

## 九、Workspace 重命名

### Requirement: 支持重命名导入的 workspaces

导入的 workspaces 必须支持重命名，按 PR #1179。

**验收场景**：

- **Given** 用户导入 workspace
- **When** 用户重命名 workspace
- **Then** workspace 显示名称更新，路径不变

## 十、预安装 Skills 清理

### Requirement: 移除未使用的预安装 skills

`preinstalled-manifest.json` 必须移除未使用的预安装 skills（`find-skills`、`tavily-search`、`self-improving-agent`），按 PR #1150。

**验收场景**：

- **Given** `preinstalled-manifest.json` 配置
- **When** 查询预安装 skills
- **Then** 不包含 `find-skills`、`tavily-search`、`self-improving-agent`

- **Given** yuan-platform 独有 skills
- **When** 查询预安装 skills
- **Then** 保留 `brave-web-search`、`computer-info`、`cron-info`、`desktop-wallpaper`、`share-folder` 等 yuan-platform 独有 skills
