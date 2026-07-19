## 高层架构决策

### 决策 1：ACP 运行时适配 nodeServer 架构

**背景**：ClawX 使用 Electron IPC handlers（`ipcMain.handle`）暴露 ACP 接口，渲染层通过 `ipcRenderer.invoke` 调用。yuan-platform 采用 nodeServer（Express API）IPC 架构，渲染层通过 `useRequest` hook + `NodeIPCServerUrl` 枚举调用。

**决策**：在 `src/main/utils/nodeServer/server/openclaw/acp/` 下新建 ACP 路由 handlers，复用 ClawX `acp-chat-service.ts` 核心逻辑（子进程管理、SDK 连接、generation routing），但用 Express 路由替代 Electron IPC handlers。

**事件推送适配**：ClawX 通过 `ipcRenderer.on('acpSessionUpdate')` 推送事件。yuan-platform 采用以下方案：
- **会话更新事件（acpSessionUpdate）**：通过 nodeServer 的 SSE（Server-Sent Events）通道推送，渲染层用 `EventSource` 订阅
- **权限请求事件（acpPermissionRequest）**：同 SSE 通道，渲染层展示 `ExecApprovalDialog`（复用 yuan-platform 独有的 approval 系统）
- **复用现有 gateway 事件推送机制**：如 yuan-platform 已有 WebSocket 或 SSE 推送通道，优先复用

### 决策 2：ACP 子进程与 Gateway 进程并存

**背景**：ClawX 0.5.0 中 ACP 子进程（`openclaw acp`）与 Gateway 进程（`openclaw gateway`）并存。ACP 用于 Chat 聊天流，Gateway 用于其他 RPC（如 cron、dreaming、channels）。

**决策**：保留 yuan-platform 现有 Gateway 进程管理（`gateway/manager.ts`），新增 ACP 子进程管理（`services/acp/acp-chat-service.ts`）。两者共享：
- `openclaw-cli.ts` 的 CLI 安装逻辑
- `utils/store.ts` 的配置存储
- `services/providers/` 的 provider 服务

不共享：
- 进程生命周期（ACP 由 `acp-chat-service.ts` 管理，Gateway 由 `gateway/manager.ts` 管理）
- 通信协议（ACP 用 SDK stdio，Gateway 用 WS/HTTP）

### 决策 3：Chat 渲染路径双轨保留

**背景**：ClawX 0.5.0 的 `chat-api.ts` 保留了两套接口：旧 Gateway RPC（`chat.send`，用于 sendWithMedia 兼容）和新 ACP（`loadAcpSession`/`sendAcpPrompt`/`cancelAcpSession`/`respondAcpPermission`）。

**决策**：yuan-platform 同样保留双轨：
- **主路径**：ACP timeline（`AcpTimeline.tsx` + `acp-chat-session.ts` store + `lib/acp/reducer.ts`）
- **兼容路径**：Gateway RPC（现有 Chat 实现 + sendWithMedia）
- **切换策略**：新建会话默认走 ACP，旧会话和 sendWithMedia 走 Gateway RPC
- **不删除**：现有 `ExecutionGraphCard`、`ChatMessage` 等 Gateway 渲染组件保留，作为兼容路径

### 决策 4：workspace 权威性与 YuanX 上下文共存

**背景**：ClawX 0.5.0 引入 workspace 权威性规则（ACP cwd 为已绑定会话权威）。yuan-platform 的 `openclaw-workspace.ts` 已有 `YUANX_BEGIN/YUANX_END` 上下文注入逻辑。

**决策**：
- workspace 解析优先级与 ClawX 一致：已绑定会话 cwd > 全局 workspace > 默认 `~/.openclaw/workspace`
- `YUANX_BEGIN/YUANX_END` 上下文注入逻辑保留，作用于 workspace 引导文件（`AGENTS.md` 等）
- 新增 `lib/workspace-context.ts` 的 `resolveEffectiveWorkspace` 与 yuan-platform 现有 `openclaw-workspace.ts` 的 `resolveAllWorkspaceDirs` 协作，不冲突

### 决策 5：Provider 注册表对齐策略

**背景**：ClawX 0.5.0 更新了 provider 默认模型（OpenRouter、Anthropic）、新增 Z.AI、修复 fallbacks。

**决策**：
- 直接同步 `shared/providers/registry.ts`、`shared/providers/types.ts`、`shared/providers/model-capabilities.ts`
- Z.AI CN/Global 作为新 provider 加入注册表
- 默认模型变更（OpenRouter -> gpt-5.6-sol、Anthropic -> Claude Opus 4.8）同步
- agent model fallbacks 保留逻辑同步到 `services/providers/provider-service.ts`
- 自定义 provider contextWindow/compaction safeguard 同步到 `shared/providers/model-capabilities.ts`

### 决策 6：依赖引入策略

**背景**：`@agentclientprotocol/sdk` 目前仅作为 `acpx` 的间接依赖，需要提升为直接依赖。

**决策**：
- 在 yuan-platform `package.json` 的 `dependencies` 中新增 `@agentclientprotocol/sdk: "~0.17.0"`（与 ClawX 0.5.0 对齐）
- 保留 `acpx` 作为 OpenClaw runtime 插件（不删除）
- 验证版本兼容性：确保直接依赖版本与 acpx 间接依赖版本不冲突

## 数据流

### ACP Chat 数据流（主路径）

```
用户输入消息
    │
    ▼
ChatInput.tsx ──> useRequest(loadAcpSession) ──> nodeServer /openclaw/acp/load
    │                                                  │
    │                                                  ▼
    │                                          acp-chat-service.loadSession()
    │                                                  │
    │                                                  ▼
    │                                          openclaw acp 子进程 (stdio)
    │                                                  │
    │                                                  ▼
    │                                          session/update 事件
    │                                                  │
    │                                                  ▼
    │                                          acp-chat-service 路由信封
    │                                                  │
    │                                                  ▼
    │                                          nodeServer SSE 推送
    │                                                  │
    ▼                                                  ▼
useRequest(sendAcpPrompt) ──> nodeServer /openclaw/acp/prompt ──> acp-chat-service.sendPrompt()
    │                                                  │
    │                                                  ▼
    │                                          openclaw acp 子进程执行
    │                                                  │
    │                                                  ▼
    │                                          session/update (assistant turn)
    │                                                  │
    │                                                  ▼
    │                                          SSE 推送 acpSessionUpdate
    │                                                  │
    ▼                                                  ▼
acp-chat-session store <── EventSource 监听 ── nodeServer SSE
    │
    ▼
lib/acp/reducer.ts ──> ACP timeline 状态机
    │
    ▼
AcpTimeline.tsx ──> AcpAssistantTurn / AcpToolCallCard / AcpThoughtBlock / ...
```

### 权限请求数据流（复用 yuan-platform approval 系统）

```
openclaw acp 子进程 ──> session/request_permission
    │
    ▼
acp-chat-service ──> nodeServer SSE 推送 acpPermissionRequest
    │
    ▼
useExecApproval hook <── EventSource 监听
    │
    ▼
ExecApprovalDialog（yuan-platform 独有组件）
    │
    ▼
用户批准/拒绝 ──> useRequest(respondAcpPermission) ──> nodeServer /openclaw/acp/permission
    │
    ▼
acp-chat-service.respondPermission() ──> openclaw acp 子进程
```

### Workspace 解析数据流

```
会话加载
    │
    ▼
resolveEffectiveWorkspace(sessionId)
    │
    ├─ 已绑定会话？ ──> 从 ACP 元数据投影 workspacePath
    │
    ├─ 新建/未绑定？ ──> 全局 workspace（settings.workspace.current）
    │
    └─ 历史会话无 cwd？ ──> 默认 ~/.openclaw/workspace
    │
    ▼
有效 workspace 路径
    │
    ├─> composer 显示（ChatInput.tsx）
    ├─> sidebar 分组（session-buckets.ts）
    ├─> ArtifactPanel Workspace 标签（WorkspaceBrowserBody.tsx）
    ├─> ACP load/prompt 的 cwd 参数
    └─> 文件活动路径校验（acp-session-access-registry.ts）
```

## 方案选型

### ACP 事件推送：SSE vs WebSocket

| 方案 | 优势 | 劣势 | 选择 |
|------|------|------|------|
| SSE（Server-Sent Events） | 简单、HTTP 兼容、单向推送适合 | 单向（够用） | ✓ |
| WebSocket | 双向、低延迟 | yuan-platform 已有 Gateway WS，增加复杂度 | ✗ |

**选择 SSE**：ACP 事件是单向推送（Main -> Renderer），SSE 足够。如 yuan-platform 已有通用事件推送通道，优先复用。

### ACP 路由位置：nodeServer/openclaw/acp/ vs nodeServer/acp/

| 方案 | 优势 | 选择 |
|------|------|------|
| `nodeServer/openclaw/acp/` | 与现有 openclaw 路由聚合，职责清晰 | ✓ |
| `nodeServer/acp/` | 独立顶层 | ✗ |

**选择 `nodeServer/openclaw/acp/`**：ACP 是 openclaw 模块的一部分，路由聚合便于维护。

### Chat 兼容路径：保留 vs 删除旧 Gateway 渲染

| 方案 | 优势 | 劣势 | 选择 |
|------|------|------|------|
| 保留旧 Gateway 渲染 | sendWithMedia 兼容、旧会话可用 | 代码冗余 | ✓ |
| 删除旧 Gateway 渲染 | 代码简洁 | 兼容性风险 | ✗ |

**选择保留**：与 ClawX 0.5.0 策略一致，避免破坏现有功能。

## 非目标

- 不同步 ClawX 的 `electron/main/`、`electron/preload/`、`tests/`、`harness/`、`shared/i18n/`
- 不实现 Steer（中途打断）、Trace 面板、Classic Layout
- 不重构 yuan-platform 独有功能（approval、GroupChat、ControlPanel 等）
- 不修改 yuan-platform 的 nodeServer 核心架构（仅在 openclaw 子目录下新增路由）
