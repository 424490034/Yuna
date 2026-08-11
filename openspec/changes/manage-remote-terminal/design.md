---
pulse_change: manage-remote-terminal
role: technical-design
canonical_spec: openspec
---

## Context

manageRemote 是浏览器端远程桌面外壳（`manage.html` + `manageEntry.tsx` 独立入口 + MemoryRouter），供**外部设备（手机/其他电脑）**通过浏览器访问本机 Yuna 的 nodeServer（TOTP 登录验证），其"作业区域"由 `ManageInternalAppWindow`（全屏覆盖层）承载，应用经 `consts/dock.ts` 注册、`renderInternalAppContent` switch 分发。

**核心目标（已与用户确认）**：打通"外部浏览器远程调用**本机**命令行指令"能力——浏览器 → WebSocket → 本机 PTY。UI 复刻 terminalIntegration（剥离 AI），交互等同 ManageInternalAppWindow 作业区域。

**关键现状约束（来自代码调研）**：
- nodeServer 内建 **socket.io**（`src/main/utils/nodeServer/io/index.ts`），任何以 `/socket/` 开头的 `NodeIPCServerUrl` 会被 `registerSocket` 自动注册为 socket.io 事件，CORS `*`，浏览器可直接连接。
- 本机终端基础设施完整：`terminalSessionManager`（`src/main/utils/terminalSession/manager.ts`，node-pty 单例）+ xterm 渲染层（terminalIntegration），但依赖 **Electron IPC**（`window.electron.terminalIntegration` + `ipcMain.handle` + `attachedWebContents` 广播），浏览器页面无此通道。
- **TOTP 认证机制已有**：`totpGateway` 中间件保护 `/manage` 与 `/manage-api`（内网 IP 放行 / `totp_session` cookie 校验 / `/auth/totp/*` 放行 / HTML 302 到 `/totp-login`、API 401）。认证 token 为 httpOnly cookie（TTL 6h），浏览器同源请求自动携带。
- **外部连接配置先例**：dlnaRemote 模块（`store/dlnaRemote/connectionCode.ts`：开关 + 配置持久化 + authVersion 失效；`server/dlnaRemote/sessionManager.ts`：连接码交换 6h accessToken）——与本需求"开关 + IP 白名单 + WS token"结构高度同构。
- **新增 API 接线链已明确**：`consts/router.ts` 加 NodeIPCServerUrl → `server/` 写 handler → `router/index.ts` LogicStrategyPattern spread →（若走 /manage-api）`consts/manageApi.ts` ManageApiWhitelist 加 URL。
- `openInternalApp` 已支持 `params` 但 `renderInternalAppContent` 未消费。

## Goals / Non-Goals

**Goals:**
- manageRemote 新增远程终端页面（`features/manageRemote/pages/`），UI 复刻 terminalIntegration 非 AI 部分，交互等同 ManageInternalAppWindow 作业区域（Dock 打开 → 全屏覆盖层 → 分发 → 关闭）。
- 打通外部浏览器 → WebSocket → **本机**命令行的指令通道（复用本机 PTY 能力）。
- 新增"允许外部终端连接"安全配置（开关 + IP 白名单，默认支持所有 IP），认证叠加 TOTP + WS token。
- 多 Pane（Tab/Grid）会话管理保留，xterm 渲染体验一致。
- 为后期 AI skill 远程调用本机命令预留执行抽象（不实现 AI）。
- 严格遵循 AGENTS.md：styled-components、Color.ts/FontSize.ts/FontWeight.ts 令牌、组件化（≤250 行/文件）、useRequest/usePageRequest、中文注释、禁止 any。

**Non-Goals:**
- **不接入 AI 功能**：TerminalAiDrawer、useTerminalIpc/TerminalReadyHandle、AI 会话 hooks、AiFloatingButton、SerializeAddon、`fetchTerminalAiStream` 全部不引入。
- 不改造本机 local terminal 的现有 IPC 链路（terminalIntegration/terminalSessionManager 保持原样，仅复用其 PTY 能力）。
- **不管理外部机器列表**（确认方向为"管理本机"，无远端机器 host/port/token 数据模型）。
- 不做文件传输、sftp、端口转发等超出命令行的能力。
- 不引入独立的远端终端 BrowserWindow（页面内嵌于 manageRemote 桌面壳）。
- 不重写 xterm 渲染层（复用现有组件与算法）。

## Decisions

### D1: WebSocket 架构 —— socket.io 桥（复用 nodeServer 既有机制）

**决策**：外部浏览器 manageRemote 页面用 socket.io-client 连接 nodeServer（`io(location.origin)`，cookie 自动携带），新增 `/socket/remoteTerminal/*` 事件集；主进程 handler 复用本机 PTY 能力执行命令。

**链路**：
```
外部浏览器(socket.io-client)
  → nodeServer /socket/remoteTerminal/* 事件（NodeIPCServerUrl + LogicStrategyPattern + server/remoteTerminal/ handlers）
  → RemoteTerminalManager（新，单例，包装 node-pty + resolvePowerShellPath）
  ← output/exit 事件反向推送
```

**备选**：浏览器直连其他机器 WS —— 否决（本次确认方向为管理本机）。

### D2: 命令执行 —— 本机 PTY（复用 terminalSessionManager 的底层能力）

**决策**：新建 `RemoteTerminalManager`（`src/main/utils/remoteTerminal/manager.ts`，单例），包装 node-pty 的 spawn 与 shell 解析逻辑（对齐 `terminalSessionManager` 的 `resolvePowerShellPath`：Windows PowerShell / 非 win32 bash），但广播目标为 socket.io 客户端（非 WebContents）。**不修改** terminalSessionManager（其 IPC/WebContents 模型保持原样，避免影响现有 local terminal）。

**备选**：直接复用 terminalSessionManager 并扩展 socket.io 广播 —— 否决。其广播模型绑定 `attachedWebContents`，扩展需改动多处复用代码，风险高（AGENTS.md：修改多处复用函数需询问用户）。独立 manager 更安全。

**AI 预留**：`RemoteTerminalManager` 暴露 `execute(command): Promise<{exitCode, output}>` 一次性执行接口，供未来 AI skill 层调用本机命令（本期不接 AI，仅预留接口）。

### D3: 页面组织 —— 作业区域应用 + pages 目录

**决策**：按用户要求页面代码放 `features/manageRemote/pages/` 下；按 AGENTS.md 组件化规则，页面目录内拆 `components/`、`hooks/`、`types/`、`utils/`。注册为作业区域应用：`consts/dock.ts` 增 `DockInitMenuNames.RemoteTerminal`（YuanApp 类型），`ManageInternalAppWindow/index.tsx` 的 `renderInternalAppContent` 增 case 并补 params 透传（D5）。

### D4: UI 复刻范围 —— 拷贝非 AI 部分到 manageRemote

**决策**：从 `terminalIntegration` 拷贝以下文件到新页面目录并剥离 AI：
- 组件：`TerminalSessionView`（xterm 核心，通信替换为 socket.io）、`TerminalPane`、`TerminalTabLayout`、`TerminalGridLayout`、`TerminalIntegrationTitleBar`（保留标签页/布局切换/新增；窗口控制按钮去除或改造）
- 数据/算法：`types/terminalPane.ts`、`utils/terminalPane.ts`
- 不拷贝：`TerminalAiDrawer`、`TerminalIntegrationToolbar`（死代码）、`TerminalIntegrationResizeHandles`（无边框窗口专用）、`TerminalPaneContextMenu`（与项目模块强耦合，可选后续）

**拷贝后必须处理**：
- 删除所有 `window.electron?.terminalIntegration.*` 调用（6 处命令 + 2 处事件订阅 → socket.io 消息）。
- 删除 AI 相关 import 与 props（`onTerminalReady`/`TerminalReadyHandle`/`inputLockedRef`/`SerializeAddon`/`AiFloatingButton`）。
- 主题：沿用 `useUserThemeContext` + `ConfigProvider`/`XProvider`（与 manageRemote 现有 Provider 链对齐）。

### D5: 作业区域 params 透传

**决策**：`openInternalApp(item, rect, params)` 已支持 params，但 `renderInternalAppContent` 未消费。本次补上透传：将 `openedInternalApp.params` 传给 `RemoteTerminal` 内容组件（本期无远端机器 id，可传默认 shell 等可选参数；为后续扩展保留通道）。

### D6: 会话生命周期 —— 复用 terminalIntegration 模式

**决策**：会话管理完全对齐 terminalIntegration：`TerminalPaneInfo` 模型、`sessionVersion` 重挂载、10s 自动重启、Tab/Grid 切换不丢会话、全新会话才执行初始指令。区别仅在：create/attach/write/resize/close 由 IPC 调用改为 `/socket/remoteTerminal/*` socket.io 消息，output/exit 改为 socket.io 推送。

### D7: 通信协议 —— 事件集定义

**决策**：新增 `NodeIPCServerUrl` 枚举（`/socket/remoteTerminal/...`）：
- `sessionCreate`（含 cwd、size）→ 返回 sessionId
- `sessionAttach` / `sessionDetach`（布局切换不丢会话）
- `sessionWrite`（xterm onData 增量）
- `sessionResize`（cols/rows）
- `sessionClose`
- 服务端 → 客户端：`output`（增量）、`exit`（退出码）

复用 socket.io 的"client emit url → logic 执行 → socket emit url response"模式（`registerSocket` 既有机制）。

### D8: 安全控制 —— 开关 + IP 白名单 + TOTP + WS token

**决策**：新增"允许外部终端连接"配置项（参考 `features/settings/pages/Security` 页面模式 + dlnaRemote 先例）：
- **配置存储**：仿 dlnaRemote 建独立 store（`StoreStorageKey.RemoteTerminalAccessStore`）或扩展 ManageSettings 模型，字段：`enabled`（开关，默认 false）+ `ipWhitelist`（IP 列表，**默认支持所有 IP**——空列表即放行全部，非空则仅允许列表内 IP）。
- **认证**：TOTP 已有（totpGateway + cookie）；**WS token** 仿 dlnaRemote `sessionManager`：TOTP 验证通过后颁发短时 WS token（TTL 6h，与 totp_session 对齐），socket.io 连接握手时携带 token 校验。
- **校验点**：`/socket/remoteTerminal/*` 事件处理前统一过校验（开关 enabled + IP 白名单 + WS token），不满足则拒绝建会话。
- **配置管理**：manageRemote 新增设置入口（复用 `DockInitMenuNames.Settings` 未渲染现状或菜单栏入口），页面模式参考 Security 设置页（Switch + 列表 + 表单）。
- **接线链**：NodeIPCServerUrl 枚举 + handler + LogicStrategyPattern + ManageApiWhitelist（配置 CRUD 走 /manage-api）。

### D9: 配置管理入口

**决策**：manageRemote 当前**无设置页**（设置分散在右键菜单与菜单栏）。本次新增"外部终端连接"配置 UI：
- 入口：复用 `DockInitMenuNames.Settings`（已定义未渲染）作为设置应用，或菜单栏新增入口（build 阶段按 UI 复杂度定）。
- UI 参考 `features/settings/pages/Security`：Switch（开关）+ IP 白名单列表编辑（增删 IP + 校验格式）。
- 配置读写走 `useRequest`（`/manage-api` 白名单新端点）。

## Risks / Trade-offs

- **外部开放本机命令行是敏感能力** → 开关默认关闭；开放时强制 TOTP + WS token + IP 白名单三层校验；配置 UI 明确警示文案。
- **socket.io 断线** → 复用 socket.io 自动重连；页面显示连接状态；会话由 RemoteTerminalManager 保活（对齐 terminalSessionManager 广播思想）。
- **终端高吞吐输出** → 输出缓冲对齐 terminalSessionManager 200KB 上限；socket.io 增量推送；xterm WebGL 渲染已有性能基础。
- **多 Pane 会话内存** → 对齐 terminalIntegration 现有行为（布局切换 attach/detach），无新增风险。
- **manageRemote 页面组件体积** → 严格 AGENTS.md ≤250 行/文件拆分。
- **独立 RemoteTerminalManager 与 terminalSessionManager 并存** → 共享 node-pty 底层库但互不干扰；本地终端行为零影响；两 manager 的 shell 解析逻辑抽公共工具函数复用。

## Migration Plan

1. open：本变更（proposal/design/tasks）→ guard open --apply（已完成）。
2. design：brainstorming 确认 D1-D9 → Design Doc → guard design --apply。
3. build：主进程（NodeIPCServerUrl + handler + RemoteTerminalManager + WS token 会话管理 + 配置 store/CRUD）→ 前端（页面拷贝+剥离 AI+socket.io 通信+作业区域注册+配置 UI）→ 联调。
4. verify：typecheck/eslint/lint + 手工验证外部浏览器终端输入输出 + 安全校验（开关关闭拒绝、白名单过滤、无 token 拒绝）。
5. archive：同步 delta spec → 归档。

回滚：新功能增量式，不触碰 terminalIntegration/terminalSessionManager 现有链路；移除 Dock 注册与 switch case 即可回退 UI，WS 事件与配置存储为新增不冲突。

## Open Questions

1. ~~远端机器形态~~（已确认：管理本机，无需外部机器通道）
2. ~~远端机器配置来源~~（已确认：不建机器列表，改为本机访问安全配置）
3. **配置入口形式**：Dock 新增设置图标（复用 DockInitMenuNames.Settings）vs 菜单栏入口？build 阶段定。
4. **IP 白名单匹配语义**：仅精确 IP，还是支持 CIDR/通配段？（建议首期精确 IP + 可扩展）
5. **WS token 颁发时机**：TOTP 验证成功后由 `/auth/totp/validate` 一并颁发，还是终端页首次建会话时单独换取？（建议前者，复用现有 validate 响应扩展）
