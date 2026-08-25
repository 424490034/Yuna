# Sync ClawX v0.5.3 — Design

## 同步策略

采用 **后端全量覆盖 + 前端重构跟随** 策略。

- **后端/共享层**：对每个 v0.5.2→v0.5.3 变更的 electron/shared 文件，以 v0.5.3 最终版本为基准覆盖 yuan 对应文件，仅调整路径导入与 electron 专属 API（nodeServer 适配）。若 yuan 该文件已有本地定制（中文注释、重构结构），保留定制、移植 v0.5.3 语义改动。
- **前端**：用户确认完整跟随 v0.5.3 前端重构。采用新 chat store + AcpTimeline 架构，删除 ExecutionGraph/Dreams/GeneratedFiles 等废弃功能，重建 yuan 集成。

## 文件映射

### 后端（electron/ → src/main/utils/openclaw/）

| ClawX v0.5.3 路径 | yuan 路径 | 操作 |
|---|---|---|
| electron/gateway/config-delivery.ts | gateway/config-delivery.ts | 新增 |
| electron/gateway/client.ts | gateway/client.ts | 覆盖 |
| electron/gateway/config-sync.ts | gateway/config-sync.ts | 覆盖(保留定制) |
| electron/gateway/event-dispatch.ts | gateway/event-dispatch.ts | 覆盖 |
| electron/gateway/manager.ts | gateway/manager.ts | 覆盖(保留定制) |
| electron/gateway/reload-policy.ts | gateway/reload-policy.ts | 覆盖 |
| electron/gateway/rpc-backpressure.ts | gateway/rpc-backpressure.ts | 覆盖 |
| electron/gateway/ws-trace.ts | gateway/ws-trace.ts | 新增 |
| electron/services/acp-chat-service.ts | services/acp/acp-chat-service.ts | 覆盖 |
| electron/services/providers/provider-runtime-sync.ts | services/providers/provider-runtime-sync.ts | 覆盖 |
| electron/services/providers/provider-validation.ts | services/providers/provider-validation.ts | 覆盖 |
| electron/services/attachment-access.ts | services/attachment-access.ts | 覆盖 |
| electron/shared/providers/model-capabilities.ts | shared/providers/model-capabilities.ts | 覆盖 |
| electron/shared/providers/registry.ts | shared/providers/registry.ts | 覆盖 |
| electron/utils/agent-config.ts | utils/agent-config.ts | 覆盖 |
| electron/utils/channel-config.ts | utils/channel-config.ts | 覆盖 |
| electron/utils/gateway-health.ts | utils/gateway-health.ts | 覆盖 |
| electron/utils/openclaw-auth.ts | utils/openclaw-auth.ts | 覆盖(保留定制) |
| electron/utils/openclaw-control-ui.ts | utils/openclaw-control-ui.ts | 覆盖 |
| electron/utils/openclaw-image-generation.ts | utils/openclaw-image-generation.ts | 覆盖 |
| electron/utils/openclaw-proxy.ts | utils/openclaw-proxy.ts | 覆盖 |
| electron/utils/plugin-install.ts | utils/plugin-install.ts | 覆盖 |
| electron/utils/skill-config.ts | utils/skill-config.ts | 覆盖 |
| electron/utils/wechat-login.ts | utils/wechat-login.ts | 覆盖 |

### 共享层（shared/ → src/main/utils/openclaw/shared/）

| ClawX 路径 | yuan 路径 | 操作 |
|---|---|---|
| shared/acp-chat/contract-assertions.ts | shared/acp-chat/contract-assertions.ts | 覆盖 |
| shared/chat/types.ts | shared/chat/types.ts | 覆盖 |
| shared/host-api/contract.ts | shared/host-api/contract.ts | 覆盖 |

### 特殊映射（服务拆分/架构差异）

| ClawX 路径 | yuan 路径 | 说明 |
|---|---|---|
| electron/services/cron-api.ts | nodeServer/server/openclaw/cron/*.ts | 拆分移植 cron.runs 语义 |
| electron/services/chat-api.ts(删除) | 检查 nodeServer 对应路由 | 语义移植 |
| electron/services/agents-api.ts / channels-api.ts / sessions-api.ts / files-api.ts / gateway-api.ts / providers-api.ts | nodeServer 对应路由 | 按需移植语义 |

### 前端（src/ → src/renderer/src/features/openclaw/）

| ClawX 路径 | yuan 路径 | 操作 |
|---|---|---|
| src/stores/chat.ts + chat/helpers | stores/chat.ts + stores/chat/* | 重写 |
| src/lib/acp/* | lib/acp/* | 覆盖/新增 |
| src/pages/Chat/AcpTimeline.tsx 等 | pages/Chat/* | 重构 |
| src/pages/Dreams/index.tsx | 删除 | 删除 |
| src/components/file-preview/GeneratedFilesPanel.tsx | 删除 | 删除 |
| src/lib/generated-files.ts | 删除 | 删除 |
| src/components/markdown/streamdown-config.ts | components/markdown/streamdown-config.ts | 新增 |

## 注意事项

1. **electron 专属 API 适配**：yuan 使用 nodeServer 通信，ClawX 的 `app.getPath()`/`BrowserWindow` 等需适配
2. **前端自研差异**：yuan 的 host-api/IPC 与 ClawX 不同，chat store 移植需适配 hostApi 接口
3. **删除文件**：ExecutionGraphCard/task-visualization/image-generation-status/ChatMessage/Dreams/GeneratedFilesPanel/generated-files/baseline-cache
4. **i18n/测试排除**：shared/i18n/*、locales/*、tests/* 不参与同步
