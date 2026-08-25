# Tasks

## Wave 1：共享层
- [x] 1.1 同步 model-capabilities.ts（v0.5.3 全量覆盖）
- [x] 1.2 同步 registry.ts（256000→262144）
- [x] 1.3 同步 shared/chat/types.ts（v0.5.3 全量覆盖）
- [x] 1.4 同步 host-api/contract.ts（移除 sendWithMedia/controlUi view、新增 entryKind/modelId）
- [x] 1.5 同步 acp-chat/contract-assertions.ts（移除 sendWithMedia、envelope 结构）

## Wave 2：utils（config-delivery CAS 迁移）
- [x] 2.1 同步 agent-config.ts（listAgentsSnapshotFromConfig、CAS 迁移、createAgent 回滚）
- [x] 2.2 同步 channel-config.ts（CAS 迁移、plugin mirror 同步）
- [x] 2.3 同步 gateway-health.ts（HEARTBEAT 阈值 4→10）
- [x] 2.4 同步 openclaw-auth.ts（CAS 迁移、secrets reload、sanitize 重构）
- [x] 2.5 同步 openclaw-control-ui.ts（移除 view 参数）
- [x] 2.6 同步 openclaw-image-generation.ts（CAS、plugin await、listAgentsSnapshotFromConfig）
- [x] 2.7 同步 openclaw-proxy.ts（CAS 迁移）
- [x] 2.8 同步 plugin-install.ts（CAS、async 化、ensure*PluginInstalled 返回 Promise）
- [x] 2.9 同步 skill-config.ts（CAS 迁移）
- [x] 2.10 同步 wechat-login.ts（config-delivery 读取、async routeTag）

## Wave 3：gateway
- [x] 3.1 新增 config-delivery.ts（CAS 配置写入层）
- [x] 3.2 同步 client.ts（v0.5.3 删除，迁移到 manager.rpc）
- [x] 3.3 同步 config-sync.ts（移除 syncTrustedOfficialPluginInstallRecord 调用、async 化）
- [x] 3.4 同步 event-dispatch.ts（agent-notification 去重）
- [x] 3.5 同步 manager.ts（移除 reload 机制、HEARTBEAT 4→10）
- [x] 3.6 同步 reload-policy.ts（v0.5.3 删除）
- [x] 3.7 同步 rpc-backpressure.ts（v0.5.3 删除）
- [x] 3.8 同步 ws-trace.ts（新增 + ws-client 钩子）

## Wave 4：services
- [x] 4.1 同步 acp-chat-service.ts（gatewayToken 注入、envelope 结构）
- [x] 4.2 同步 provider-runtime-sync.ts（移除 reload、_gatewayManager）
- [x] 4.3 同步 provider-validation.ts（modelId 探针）
- [x] 4.4 同步 attachment-access.ts（entryKind 目录支持）
- [x] 4.5 cron-api 语义移植（cron.runs 已接入 history.ts）
- [x] 4.6 chat-api 删除/语义移植
- [x] 4.7 特殊 services 语义移植（nodeServer bindings/dreaming/mcp/channels CAS 化）

## Wave 5：前端 chat store
- [x] 5.1 重写 stores/chat.ts（v0.5.3 会话目录架构 1377 行）
- [x] 5.2 同步 chat/ helpers（session-catalog 新增、删除 baseline-cache/helpers/history-transcript-*/runtime-send-actions）
- [x] 5.3 新增 chat-compat.ts（旧运行时 API 兼容层，供 yuan 跨功能 composer 使用）

## Wave 6：前端 Chat 页面
- [x] 6.1 移植 lib/acp/* timeline 架构（openclaw-media-compat/timeline-groups/timeline-types）
- [x] 6.2 重构 pages/Chat/*（AcpTimeline 等，v0.5.3 覆盖 + import 路径）
- [x] 6.3 同步 ChatToolbar/AcpMessageSegment(streamdown)/AcpImagePart/ChatInput
- [x] 6.4 新增 streamdown-config.ts + streamdown 依赖

## Wave 7：前端删除与其余
- [x] 7.1 删除 ExecutionGraphCard/task-visualization/image-generation-status/ChatMessage
- [x] 7.2 删除 Dreams/GeneratedFilesPanel/generated-files/baseline-cache（Dreams 前端不在 openclaw feature，已确认）
- [x] 7.3 移植 FilePreviewBody/MarkdownPreview/Sidebar/Cron/ProvidersSettings
- [x] 7.4 新增 streamdown-config.ts
- [x] 7.5 删除孤儿组件（ModelProviderSection/SessionGroupSection/toolbar-helpers/SessionRenameModal/SkillPicker）

## Wave 8：构建与验证
- [x] 8.1 typecheck 通过（全仓库 0 错误）
- [x] 8.2 lint 通过（关键变更文件 0 错误）
- [x] 8.3 vite build 通过（main/preload/client 全部构建成功）
- [x] 8.4 hostApi gateway/dialog/files.stagePaths/stageBuffer + stores 方法补齐
