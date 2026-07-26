## Why

`src/main/utils/aiRuntime/runtimes/claudeCode/` 是基于 `@anthropic-ai/claude-agent-sdk` 的 Claude Plan 模式运行时，与 `aiRuntime/core/` 的普通对话问答形成双轨制。经与参考实现深度对比，当前实现是一个功能性骨架，在配置丰富度、流式完整性、运行时健壮性三个层面存在 23 项真实缺失。

核心问题：
1. **配置丰富度不足**：系统提示词硬编码、连接配置无法热更新、API Key 不轮转
2. **流式完整性缺失**：MCP 工具结果、任务事件、providerMetadata、JSON 模式、多模态内容处理不完整
3. **运行时健壮性弱**：附件路由缺失、模型视觉能力不检测、会话级工具策略管理缺失

**版权合规**：参考实现采用 AGPLv3+附加条款，禁止二次开发。本变更采用净室实现，所有代码独立重写，仅参考功能行为，不复制代码、注释、命名约定。

## What Changes

### CRITICAL（3项，影响核心功能正确性）

- **C1 PromptBuilder 系统**：`settingsBuilder.ts` 新增 PromptBuilder，根据 agent 配置动态构建系统提示词（角色定义 + 工作区上下文 + 运行时工具指导 + 语言指令），替换硬编码静态模板
- **C2 ConnectionConfig 双层签名**：`agentSessionWarmup.ts` 分离 rebuild 签名（需要重连：cwd/model/route/skills/mcp/env）和 live 工具策略（可热更新：permissionMode/disabledTools/mcps）
- **C3 API Key 轮转**：`settingsBuilder.ts` 新增 API Key 轮转机制，支持多 Key 提供者 round-robin 轮转

### HIGH（6项，影响功能完整性）

- **H1 凭证指纹集成**：`agentSessionWarmup.ts` 将 `fingerprintCredentials` 集成到预热 key 计算
- **H2 MCP 工具结果标准化**：`ClaudeCodeStreamAdapter.ts` 新增 `mcp_tool_result`/`web_search_tool_result` 等标准化处理
- **H3 附件路由**：`ClaudeCodeRuntimeDriver.ts` 新增 `prepareChatMessages` 附件路由（fileEntryId/OCR降级/外部文件路径）
- **H4 模型视觉能力检测**：`ClaudeCodeRuntimeDriver.ts` 新增视觉能力检测，不支持视觉的模型不发送图片
- **H5 任务事件完整处理**：`ClaudeCodeStreamAdapter.ts` 补齐 `task_updated`/`task_notification` 事件和完整字段映射
- **H6 连接 pinning**：`agentSessionWarmup.ts` 新增 turn-scoped model 锁定

### MEDIUM（9项）

- **M1 JSON responseFormat**：`ClaudeCodeStreamAdapter.ts` 新增结构化 JSON 输出模式
- **M2 providerMetadata 构建**：`ClaudeCodeStreamAdapter.ts` 构建 claude-code providerMetadata
- **M3 MCP 非文本内容规范化**：`ClaudeCodeStreamAdapter.ts` 新增图片/audio/resource 规范化
- **M4 子代理父子关系**：`ClaudeCodeStreamAdapter.ts` 应用 parentToolCallId 关联
- **M5 Skill workspace 发现**：`settingsBuilder.ts` 主动发现 workspace `.claude/skills`
- **M6 ToolPolicySnapshot 会话级管理**：`agentTools.ts` 按 sessionId 管理多快照 + 热更新
- **M7 MCP init 日志**：`ClaudeCodeStreamAdapter.ts` 报告 MCP 连接问题
- **M8 redirect 附件拒绝**：`ClaudeCodeRuntimeDriver.ts` redirect 拒绝带附件的消息
- **M9 includePartialMessages**：`queryOptions.ts` 默认开启 includePartialMessages

### LOW（5项）

- **L1 不可用附件警告注入**
- **L2 toSdkTool 字段清理**（补齐 id/type）
- **L3 MCP 缓存 reconcile**
- **L4 resume-token 事件推送**
- **L5 result 消息 session_id 提取**

## Capabilities

### New Capabilities

- `claude-code-prompt-builder`: Claude Code 运行时动态系统提示词构建系统
- `claude-code-connection-config`: Claude Code 连接配置双层签名与热更新管理
- `claude-code-stream-completeness`: Claude Code 流式适配器完整性（MCP结果/任务事件/JSON模式/providerMetadata/多模态规范化）

### Modified Capabilities

- `claude-code-runtime`: 运行时驱动增强（附件路由/视觉检测/连接pinning/API Key轮转）

## Impact

- **改动文件**：`runtimes/claudeCode/` 下约 8 个源文件 + 对应测试
- **新增模块**：PromptBuilder（新文件）、ConnectionConfig 签名（增强现有）
- **依赖**：无新增外部依赖
- **风险**：净室实现需确保功能行为一致但不侵犯版权
