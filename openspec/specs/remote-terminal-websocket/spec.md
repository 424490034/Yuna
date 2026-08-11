## ADDED Requirements

### Requirement: WebSocket 终端通道

系统 SHALL 提供外部浏览器 manageRemote 页面与本机主进程之间的 WebSocket 终端通道，基于 nodeServer 内建的 socket.io 基础设施，以 `/socket/remoteTerminal/*` 事件集承载本机命令行会话数据流。

#### Scenario: 连接 nodeServer

- **WHEN** manageRemote 页面初始化远程终端功能
- **THEN** 页面通过 socket.io-client 连接当前 nodeServer（`io(location.origin)`，同源自动携带 TOTP cookie），并注册 `/socket/remoteTerminal/*` 事件的收发

### Requirement: 本机终端会话创建

系统 SHALL 支持通过 WebSocket 创建**本机**命令行会话，复用 node-pty 能力（对齐 terminalSessionManager 的 shell 解析逻辑），携带初始工作目录与终端尺寸。

#### Scenario: 创建会话成功

- **WHEN** 页面发送 `sessionCreate` 事件（含 cwd、终端尺寸），且安全校验通过
- **THEN** 主进程在**本机**建立命令行会话（Windows PowerShell / 非 win32 bash），并返回唯一 sessionId

#### Scenario: 创建会话失败

- **WHEN** shell 启动失败或安全校验未通过
- **THEN** 主进程返回错误信息，页面展示失败状态

### Requirement: 会话输入与尺寸调整

系统 SHALL 支持通过 WebSocket 向已创建会话发送终端输入增量与调整终端尺寸。

#### Scenario: 写入输入

- **WHEN** 用户在 xterm 中输入字符，页面发送 `sessionWrite` 事件（含 sessionId 与数据增量）
- **THEN** 主进程将该增量写入本机会话的命令输入流

#### Scenario: 调整尺寸

- **WHEN** 页面检测到终端容器尺寸变化，发送 `sessionResize` 事件（含 sessionId、cols、rows）
- **THEN** 主进程将新尺寸同步至本机会话

### Requirement: 会话输出与退出推送

系统 SHALL 通过 WebSocket 将本机会话的输出增量与退出事件推送回页面。

#### Scenario: 输出回流

- **WHEN** 本机命令产生输出
- **THEN** 主进程通过 WebSocket `output` 事件将增量推送给页面，页面渲染至 xterm

#### Scenario: 进程退出

- **WHEN** 本机命令进程退出
- **THEN** 主进程通过 WebSocket `exit` 事件推送退出码，页面触发会话重启逻辑

### Requirement: 会话附着与分离

系统 SHALL 支持会话的 attach/detach，保证 Tab/Grid 布局切换或页面重挂载不丢失本机会话。

#### Scenario: 布局切换保持会话

- **WHEN** 用户在 Tab 与 Grid 布局间切换
- **THEN** 页面发送 `sessionAttach`/`sessionDetach` 事件，本机会话保持存活，切换后重新附着恢复输出

#### Scenario: 会话关闭

- **WHEN** 用户关闭终端 Pane
- **THEN** 页面发送 `sessionClose` 事件，主进程终止本机会话并释放资源

### Requirement: 本机命令执行管理

系统 SHALL 提供 `RemoteTerminalManager`（单例）管理本机命令行会话生命周期，并暴露 `execute(command)` 一次性执行接口供未来 AI skill 层调用（本期不接入 AI）。

#### Scenario: 会话生命周期管理

- **WHEN** 浏览器会话创建/写入/调整/关闭
- **THEN** RemoteTerminalManager 统一管理 PTY 生命周期、输出缓冲（对齐 200KB 上限）与多客户端广播

#### Scenario: 一次性执行预留

- **WHEN** 未来 AI skill 层调用 `execute(command)`
- **THEN** 返回 `{ exitCode, output }`，本期仅预留接口不实现调用方

### Requirement: 外部连接安全校验

系统 SHALL 在 `/socket/remoteTerminal/*` 事件处理前执行安全校验：外部终端开关（enabled）+ IP 白名单 + WS token，任一不满足则拒绝建立会话。

#### Scenario: 开关关闭拒绝

- **WHEN** "允许外部终端连接"开关关闭
- **THEN** 拒绝所有外部终端会话创建请求，返回安全校验失败

#### Scenario: IP 白名单过滤

- **WHEN** 开关开启但请求来源 IP 不在白名单内（白名单非空时）
- **THEN** 拒绝会话创建；白名单为空（默认）时放行所有 IP

#### Scenario: WS token 校验

- **WHEN** socket.io 连接未携带有效 WS token（TOTP 验证后颁发，TTL 对齐 6h）
- **THEN** 拒绝终端相关事件处理

### Requirement: 外部终端连接配置

系统 SHALL 提供"允许外部终端连接"配置项（开关 + IP 白名单，默认支持所有 IP），配置持久化于主进程 store，并通过 manageRemote 设置入口管理。

#### Scenario: 配置查询与更新

- **WHEN** 用户在设置入口切换开关或编辑 IP 白名单
- **THEN** 配置经 `/manage-api` 端点（ManageApiWhitelist 注册）持久化，页面通过 useRequest 读写

#### Scenario: 凭证与配置不暴露

- **WHEN** 外部浏览器访问配置接口
- **THEN** 仅返回开关与白名单等非敏感字段，WS token 等敏感信息由主进程持有
