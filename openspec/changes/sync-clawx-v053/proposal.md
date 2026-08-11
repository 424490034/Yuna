## Why

ClawX 从 v0.5.2 升级到 v0.5.3，包含一次前端聊天架构的重大重构（chat store 重写、AcpTimeline 新架构、删除执行图/任务可视化/Dreams/GeneratedFiles）以及后端 config-delivery、openclaw-auth、agent-config、channel-config 等运行时适配更新。yuan-platform 的 openclaw 同步模块需跟进 v0.5.3，保持与 ClawX 当前版本一致，并配合 openclaw 运行时已升级至 2026.7.1。

## What Changes

### 后端（src/main/utils/openclaw/）

- **gateway/config-delivery.ts**（新增）— OpenClaw 配置 CAS 传递层（compare-and-swap + mutator 重放），取代直接写配置
- **gateway/client.ts / config-sync.ts / event-dispatch.ts / manager.ts / reload-policy.ts / rpc-backpressure.ts / ws-trace.ts**（修改）— Gateway 层 v0.5.3 适配
- **services/acp-chat-service.ts / provider-runtime-sync.ts / provider-validation.ts / attachment-access.ts**（修改）— 服务层适配
- **services/chat-api.ts**（删除）— ClawX 移除 chat API 服务
- **utils/agent-config.ts / channel-config.ts / openclaw-auth.ts / openclaw-control-ui.ts / openclaw-image-generation.ts / openclaw-proxy.ts / plugin-install.ts / skill-config.ts / wechat-login.ts / gateway-health.ts**（修改）— 工具层适配
- **shared/providers/model-capabilities.ts / registry.ts / chat/types.ts / host-api/contract.ts / acp-chat/contract-assertions.ts**（修改）— 共享层适配

### 前端（src/renderer/src/features/openclaw/）

- **stores/chat.ts**（重写）— 采用 v0.5.3 新 chat store 架构
- **lib/acp/*** — 采用 v0.5.3 timeline 架构（attachments/content-blocks/reducer/timeline-*/turn-timings 等）
- **pages/Chat/**（重构）— AcpTimeline 新架构；删除 ExecutionGraphCard/task-visualization/image-generation-status/ChatMessage
- **pages/Dreams/**（删除）— Dreams 页移除
- **components/file-preview/GeneratedFilesPanel + lib/generated-files.ts**（删除）— 生成文件面板移除
- **components/markdown/streamdown-config.ts**（新增）— 流式 markdown 配置
- **FilePreviewBody / MarkdownPreview / Sidebar / Cron / ProvidersSettings**（修改）— 独立适配

## Capabilities

### New Capabilities

无新增 capability。本次变更为纯代码同步。

### Modified Capabilities

无已有 capability 需要修改。

## Impact

- **后端**：src/main/utils/openclaw/ 下约 25 个文件，新增 config-delivery.ts
- **前端**：features/openclaw/ 下 chat store 重写 + Chat 页面重构 + 约 10 个文件删除
- **排除范围**：i18n 相关文件（shared/i18n/*、locales/*）、测试文件（tests/*）、harness 文档、GitHub workflows、README
