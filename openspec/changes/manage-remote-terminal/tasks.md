# Tasks: manage-remote-terminal

## 1. 主进程 WebSocket 通信层

- [x] 1.1 在 `src/main/utils/nodeServer/consts/router.ts` 的 `NodeIPCServerUrl` 枚举新增 `/socket/remoteTerminal/*` 事件集（sessionCreate/sessionAttach/sessionDetach/sessionWrite/sessionResize/sessionClose/output/exit）
- [x] 1.2 在 `src/main/utils/nodeServer/router/index.ts` 的 `LogicStrategyPattern` 注册对应 handler 映射
- [x] 1.3 新建 `src/main/utils/nodeServer/server/remoteTerminal/` handler 目录，实现 sessionCreate/Attach/Detach/Write/Resize/Close 的 socket.io 事件处理（复用 registerSocket 自动注册机制）
- [x] 1.4 新建 `src/main/utils/remoteTerminal/manager.ts`：`RemoteTerminalManager` 单例（node-pty spawn + resolvePowerShellPath 对齐 terminalSessionManager；会话生命周期、输出缓冲 200KB、socket.io 客户端广播），并暴露 `execute(command)` 一次性执行接口（AI 预留）
- [x] 1.5 提取 shell 解析公共工具（resolvePowerShellPath 等）供 RemoteTerminalManager 与 terminalSessionManager 共用，不改动 terminalSessionManager 现有逻辑

## 2. 安全控制与配置存储

- [x] 2.1 新增外部终端访问配置 store（`StoreStorageKey.RemoteTerminalAccessStore`，仿 dlnaRemote connectionCode 模式）：`enabled`（默认 false）+ `ipWhitelist`（默认空=放行所有 IP）+ authVersion
- [x] 2.2 新增 WS token 会话管理（仿 dlnaRemote sessionManager）：TOTP 验证后颁发短时 token（TTL 对齐 6h），校验函数供 socket.io 握手与事件处理使用
- [x] 2.3 实现 `/socket/remoteTerminal/*` 事件前的统一安全校验（开关 + IP 白名单 + WS token），不满足拒绝建会话
- [x] 2.4 新增配置 CRUD 的 nodeServer 路由（NodeIPCServerUrl + handler + LogicStrategyPattern + `ManageApiWhitelist` 注册），凭证/token 不返回浏览器

## 3. 前端页面：UI 复刻与剥离

- [x] 3.1 创建 `features/manageRemote/pages/RemoteTerminal/` 目录结构（components/ hooks/ types/ utils/），从 terminalIntegration 拷贝 `types/terminalPane.ts`、`utils/terminalPane.ts`（原样保留）
- [x] 3.2 从 terminalIntegration 拷贝 `TerminalSessionView` 组件，剥离 AI（TerminalReadyHandle/onTerminalReady/inputLockedRef/SerializeAddon），将 6 处 IPC 调用 + 2 处事件订阅替换为 socket.io 消息收发
- [x] 3.3 拷贝 `TerminalPane`、`TerminalTabLayout`、`TerminalGridLayout`，剥离 AI props 穿透（onTerminalReady/onPaneAiToggle/AiFloatingButton 等）
- [x] 3.4 拷贝 `TerminalIntegrationTitleBar` 并适配：保留标签页/布局切换/新增按钮，移除窗口控制或改为页面内操作；剥离 AiFloatingButton
- [x] 3.5 新建页面根组件（`pages/RemoteTerminal/index.tsx`，仅组装）+ 状态逻辑（hooks/）：Pane 状态管理、socket.io 连接管理与重连、会话生命周期（sessionVersion 重挂载、10s 自动重启）
- [x] 3.6 样式落地：全部 styled-components，颜色走 Color.ts 令牌，主题对齐 manageRemote 现有 Provider 链（useUserThemeContext + ConfigProvider/XProvider）

## 4. 作业区域集成与配置 UI

- [x] 4.1 `features/manageRemote/consts/dock.ts` 新增 `DockInitMenuNames.RemoteTerminal` 枚举 + `DockInitMenuOptions` 条目（type: YuanApp）
- [x] 4.2 `components/ManageInternalAppWindow/index.tsx` 的 `renderInternalAppContent` 新增 case，并实现 `openedInternalApp.params` 透传
- [x] 4.3 新增"外部终端连接"配置 UI（参考 Security 设置页模式）：开关 Switch + IP 白名单列表编辑（增删 + 格式校验），useRequest 请求封装，保存 loading
- [x] 4.4 配置入口确定（复用 DockInitMenuNames.Settings 或菜单栏入口，build 阶段定）并注册
- [x] 4.5 前端联调验证：打开动画/关闭动画/布局切换/多 Pane 新建与关闭/会话重启 全流程可用

## 5. 质量验证

- [x] 5.1 变更文件 typecheck + eslint + lint 全通过（强制检查修改到的文件）
- [x] 5.2 浏览器端手工验证：socket.io 连接建立、命令输入输出回流、退出重启、断线重连
- [x] 5.3 安全验证：开关关闭拒绝、IP 白名单过滤（非白名单拒绝、空白名单放行）、无 WS token 拒绝
- [x] 5.4 代码规范自检：无 any、无内联样式、无硬编码颜色、中文注释、组件 ≤250 行/文件

## 6. 收尾

- [x] 6.1 更新 delta spec（如实现中发现漂移）
- [x] 6.2 实现 Review 窗口：用户确认实现符合意图
- [x] 6.3 完成分支处理与归档
