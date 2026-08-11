## Why

manageRemote（浏览器端远程桌面外壳，经 manage.html 独立入口加载，供外部设备通过浏览器访问本机 Yuna 的 nodeServer）目前只能查看/管理桌面，无法通过浏览器调用**本机命令行**。现有 terminalIntegration 的终端能力依赖 Electron IPC（`window.electron.terminalIntegration`）与主进程 PTY 会话，外部浏览器页面无 IPC 通道，无法直接复用。本次变更打通"外部浏览器远程调用**本机**命令行指令"能力：新增远程终端页面，UI 复刻 terminalIntegration（剥离 AI），前后端通信采用 WebSocket（nodeServer 已内建 socket.io，`/socket/*` 路由可自动注册），并配套外部连接安全控制（开关 + IP 白名单，认证 TOTP + WS token）。

## What Changes

- **新增远程终端页面**（`features/manageRemote/pages/` 下）：UI 复刻 terminalIntegration 的非 AI 部分（xterm.js 终端 + Tab/Grid 多 Pane 布局 + 标题栏标签页），交互逻辑等同 ManageInternalAppWindow 的"作业区域"模式（Dock 打开 → 全屏覆盖层 → switch 内容分发 → 关闭动画）。
- **通信层改为 WebSocket**：外部浏览器页面通过 socket.io-client 连接 nodeServer，新增 `/socket/remoteTerminal/*` 事件（NodeIPCServerUrl + LogicStrategyPattern + `server/remoteTerminal/` handlers）；主进程侧新建 RemoteTerminalManager 管理**本机** PTY 会话（复用 node-pty 能力）。
- **新增外部连接安全控制**：配置项"允许外部终端连接"（开关 + IP 白名单，默认支持所有 IP），认证叠加 TOTP（已有）+ WS token（仿 dlnaRemote 会话模式），配置 UI 参考 Security 设置页。
- **AI 功能不接入**：terminalIntegration 中的 AI 抽屉（TerminalAiDrawer）、AI IPC 桥（useTerminalIpc/TerminalReadyHandle）、AI 会话 hooks、AiFloatingButton、SerializeAddon 等全部剥离；RemoteTerminalManager 仅预留 `execute(command)` 接口供未来 AI skill 调用。
- **其他 UI 保留**：终端底色、xterm 配色、Pane 布局、会话重启等非 AI 行为原样保留。

## Capabilities

### New Capabilities

- `remote-terminal-websocket`: 外部浏览器 ↔ 本机主进程的 WebSocket 终端通道。定义 `/socket/remoteTerminal/*` 事件协议（session 创建/附着/写入/调整尺寸/关闭/输出/退出）、本机 PTY 会话管理（RemoteTerminalManager）、外部连接安全校验（开关 + IP 白名单 + WS token）。
- `manage-remote-terminal-ui`: manageRemote 远程终端页面。定义作业区域交互模式（Dock 注册、窗口分发）、UI 复刻范围（terminalIntegration 非 AI 部分）、多 Pane 会话管理、外部终端连接配置 UI、无 AI 功能约束。

### Modified Capabilities

- 无（本次为全新能力，不改动现有 spec 的 REQUIREMENTS）。

## Impact

- **渲染层**：`features/manageRemote/`（新增 `pages/` 页面、`consts/dock.ts` 注册、`components/ManageInternalAppWindow/index.tsx` 内容分发 switch + params 透传、设置入口）、复用 `terminalIntegration` 的组件与算法（拷贝到 manageRemote 后剥离 AI）、新增配置 UI（参考 `features/settings/pages/Security`）。
- **主进程**：`src/main/utils/nodeServer/`（`consts/router.ts` 增 NodeIPCServerUrl、`router/index.ts` 注册 LogicStrategyPattern、新增 `server/remoteTerminal/` handlers、`consts/manageApi.ts` 白名单注册配置端点）、新增 `src/main/utils/remoteTerminal/manager.ts`（RemoteTerminalManager）、新增配置 store 与 WS token 会话管理（仿 dlnaRemote）。
- **通信协议**：新增 `/socket/remoteTerminal/*` WebSocket 事件集；socket.io 握手校验 WS token。
- **数据持久化**：新增外部终端访问配置（electron-store，`StoreStorageKey.RemoteTerminalAccessStore`）。
- **依赖**：复用现有 `socket.io`/`socket.io-client`/`@xterm/xterm`/`@lydell/node-pty`，无新增依赖。
