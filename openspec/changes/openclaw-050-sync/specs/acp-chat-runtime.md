# Delta Spec: acp-chat-runtime - ACP 聊天运行时

## 一、ACP 会话生命周期

### Requirement: 新建会话默认走 ACP

用户新建聊天会话时，必须通过 ACP（Agent Client Protocol）运行时创建，使用 `createIfMissing: true` 调用 `loadAcpSession`。

**验收场景**：

- **Given** 用户点击"新建聊天"
- **When** 会话初始化
- **Then** 调用 `loadAcpSession({ createIfMissing: true, ... })`，走 ACP timeline 渲染路径

- **Given** ACP 会话创建成功
- **When** 渲染会话
- **Then** 使用 `AcpTimeline.tsx` 及其子组件（`AcpAssistantTurn`、`AcpToolCallCard` 等）渲染

### Requirement: 历史会话按元数据判定

加载历史会话时，根据 `sessions-api` 返回的元数据判定走 ACP 还是 Gateway RPC。

**验收场景**：

- **Given** 历史会话元数据包含 `acpSessionId`
- **When** 加载该会话
- **Then** 走 ACP timeline 渲染路径

- **Given** 历史会话元数据无 `acpSessionId`
- **When** 加载该会话
- **Then** 走 Gateway RPC 渲染路径（`ExecutionGraphCard`）

### Requirement: sendWithMedia 走 Gateway RPC 兼容路径

包含媒体附件的消息发送（sendWithMedia）必须走 Gateway RPC 兼容路径，不走 ACP。

**验收场景**：

- **Given** 用户发送包含媒体附件的消息
- **When** 触发 sendWithMedia
- **Then** 走 `chat/sendWithMedia` Gateway RPC handler，不走 `acp/prompt`

## 二、ACP 事件推送

### Requirement: IPC 主路径推送 ACP 事件

ACP 事件（`acpSessionUpdate`、`acpPermissionRequest`）必须通过 IPC 主路径推送，复用 yuan-platform 现有 `HOST_EVENT_TO_IPC_CHANNEL` 机制。

**验收场景**：

- **Given** ACP 子进程产生 `session/update` 事件
- **When** `acp-chat-service` 接收并路由
- **Then** 通过 `mainWindow.webContents.send('acp:session-update', envelope)` 推送到渲染层

- **Given** ACP 子进程请求权限（`session/request_permission`）
- **When** `acp-chat-service` 接收
- **Then** 通过 `mainWindow.webContents.send('acp:permission-request', envelope)` 推送到渲染层

- **Given** 渲染层订阅 ACP 事件
- **When** 调用 `subscribeHostEvent('acp:session-update', handler)`
- **Then** 正确接收事件并处理（通过 `HOST_EVENT_TO_IPC_CHANNEL` 映射）

### Requirement: host-events 映射注册

`host-events.ts` 的 `HOST_EVENT_TO_IPC_CHANNEL` 必须新增 ACP 事件映射。

**验收场景**：

- **Given** `host-events.ts` 配置
- **When** 查询 `HOST_EVENT_TO_IPC_CHANNEL`
- **Then** 包含 `'acp:session-update': 'acp:session-update'` 和 `'acp:permission-request': 'acp:permission-request'`

## 三、ACP 子进程管理

### Requirement: 单进程共享模型

所有 ACP 会话共享一个 `openclaw acp` 子进程，通过 `activeSessionKey` 切换活跃会话（与 ClawX 0.5.0 一致）。

**验收场景**：

- **Given** 用户在会话 A 和会话 B 之间切换
- **When** 切换活跃会话
- **Then** 同一个 `openclaw acp` 子进程服务两个会话，通过 `loadSession` 切换 `activeSessionKey`

- **Given** 多个会话同时存在
- **When** 仅一个会话活跃
- **Then** 仅活跃会话接收 prompt，非活跃会话不消耗子进程资源

### Requirement: 懒启动

ACP 子进程在首次 `loadAcpSession` 时 fork，不预启动。

**验收场景**：

- **Given** nodeServer 启动
- **When** 无 ACP 会话请求
- **Then** 无 `openclaw acp` 子进程运行

- **Given** 首次 `loadAcpSession` 请求
- **When** `ensureConnection()` 检测 `connection` 为 null
- **Then** fork `openclaw acp` 子进程并初始化 `ClientSideConnection`

### Requirement: nodeServer 关闭时退出

nodeServer 关闭时必须 kill ACP 子进程，避免孤儿进程。

**验收场景**：

- **Given** ACP 子进程正在运行
- **When** nodeServer 关闭（`beforeExit` 或 `server.close`）
- **Then** 调用 `acpChatService.dispose()`，kill 子进程并清理 connection

- **Given** nodeServer 重启
- **When** 启动时检查
- **Then** 清理可能残留的孤儿 `openclaw acp` 进程

### Requirement: 崩溃懒重启

ACP 子进程意外退出时，清理 connection，下次 `loadSession` 时重新 fork（不自动恢复当前会话）。

**验收场景**：

- **Given** ACP 子进程正在运行
- **When** 子进程意外退出（崩溃、OOM）
- **Then** `child.on('exit')` 触发 `dropConnectionForChild`，清理 `connection` 和 `child`

- **Given** 子进程已退出，用户重试
- **When** 用户再次调用 `loadAcpSession`
- **Then** `ensureConnection()` 检测 `connection` 为 null，重新 fork 子进程

- **Given** 子进程崩溃
- **When** 渲染层接收错误
- **Then** 显示 `AcpErrorBanner.tsx` 错误横幅，用户手动重试

## 四、权限请求处理

### Requirement: 复用 yuan-platform approval 系统

ACP 权限请求必须复用 yuan-platform 独有的 `ExecApprovalDialog` 组件，不走 ClawX 的权限 UI。

**验收场景**：

- **Given** ACP 子进程请求权限
- **When** 渲染层接收 `acp:permission-request` 事件
- **Then** 触发 `useExecApproval` hook，显示 `ExecApprovalDialog`

- **Given** 用户在 `ExecApprovalDialog` 批准/拒绝
- **When** 用户点击批准或拒绝
- **Then** 调用 `respondAcpPermission` 传递响应给 ACP 子进程

## 五、nodeServer 路由

### Requirement: ACP 路由位置

ACP 路由必须位于 `src/main/utils/nodeServer/server/openclaw/acp/` 下，与现有 openclaw 路由聚合。

**验收场景**：

- **Given** nodeServer 路由配置
- **When** 查询 ACP 路由
- **Then** 存在 `loadSession/`、`sendPrompt/`、`cancelSession/`、`respondPermission/` handler

- **Given** `NodeIPCServerUrl` 枚举
- **When** 查询 ACP 接口声明
- **Then** 包含 `ACP_LOAD_SESSION`、`ACP_SEND_PROMPT`、`ACP_CANCEL_SESSION`、`ACP_RESPOND_PERMISSION`

### Requirement: 通信方式

ACP 路由统一采用 POST 通信（与 nodeServer 约定一致）。

**验收场景**：

- **Given** ACP 路由注册
- **When** 渲染层调用 ACP 接口
- **Then** 使用 `useRequest` hook + `method: 'post'` + `NodeIPCServerUrl.ACP_*`
