## ADDED Requirements

### Requirement: 远程终端页面入口

系统 SHALL 在 manageRemote 模块中提供远程终端页面，页面代码位于 `features/manageRemote/pages/` 下，并通过作业区域交互模式（Dock 注册 + `ManageInternalAppWindow` 分发）打开。

#### Scenario: Dock 图标打开

- **WHEN** 用户双击 Dock 中的远程终端图标（`DockInitMenuNames.RemoteTerminal`，YuanApp 类型）
- **THEN** 打开全屏覆盖层窗口并渲染远程终端页面，动画与关闭行为等同现有作业区域应用

#### Scenario: 携带参数打开

- **WHEN** `openInternalApp` 携带 `params`（如默认 shell 等可选参数）
- **THEN** `renderInternalAppContent` 将 params 透传给远程终端页面

#### Scenario: 关闭作业区域

- **WHEN** 用户点击窗口右上角关闭按钮
- **THEN** 关闭动画执行，`closeInternalApp` 清理状态，本机会话按关闭策略终止

### Requirement: UI 复刻 terminalIntegration 非 AI 部分

系统 SHALL 复刻 terminalIntegration 的非 AI UI 设计：xterm.js 终端渲染、Tab/Grid 双布局、多 Pane 会话管理、标题栏标签页，且不引入任何 AI 功能。

#### Scenario: xterm 终端渲染

- **WHEN** 远程终端页面加载
- **THEN** 使用 xterm.js（复用现有 termOptions 配色与 addons：fit/webgl/clipboard/image/progress/unicode11/web-links）渲染终端区域

#### Scenario: 多 Pane 与布局切换

- **WHEN** 用户新增终端 Pane 或在 Tab/Grid 布局间切换
- **THEN** 复用 terminalPane 模型与网格算法管理 Pane，切换不丢失会话，全新 Pane 建立独立本机会话

#### Scenario: 会话自动重启

- **WHEN** 本机进程退出
- **THEN** 触发 10s 自动重启逻辑（sessionVersion 重挂载），仅全新会话执行初始指令

### Requirement: AI 功能不接入

系统 SHALL 不接入 terminalIntegration 的任何 AI 能力。

#### Scenario: 无 AI 组件与依赖

- **WHEN** 页面代码包含 TerminalAiDrawer、useTerminalIpc/TerminalReadyHandle、AI 会话 hooks、AiFloatingButton、SerializeAddon 或 `fetchTerminalAiStream` 任一元素
- **THEN** 视为违反本需求，必须移除；页面仅保留终端渲染与会话管理能力

### Requirement: 外部终端连接配置 UI

系统 SHALL 在 manageRemote 提供"允许外部终端连接"配置 UI（开关 + IP 白名单编辑，默认支持所有 IP），页面模式参考 Security 设置页。

#### Scenario: 开关切换

- **WHEN** 用户切换"允许外部终端连接"开关
- **THEN** 配置经 useRequest 保存到主进程 store，页面显示保存状态与警示文案

#### Scenario: IP 白名单编辑

- **WHEN** 用户增删 IP 白名单条目
- **THEN** 校验 IP 格式后保存；白名单为空表示放行所有 IP；保存期间按钮显示 loading

### Requirement: 前端工程约束

系统 SHALL 遵循 AGENTS.md 前端规范：styled-components 样式（颜色走 Color.ts、字号走 FontSize.ts、字重走 FontWeight.ts）、组件化（单文件 ≤250 行）、useRequest/usePageRequest 请求封装、中文注释、禁止 any 类型。

#### Scenario: 代码规范检查

- **WHEN** 变更代码通过 eslint、tsc 与 typecheck
- **THEN** 无新增错误，样式均使用项目令牌而非硬编码颜色值
