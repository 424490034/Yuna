## Why

AgentManager（智能体管理页，aiRuntime 体系，管理子智能体 Subagent）的**聊天功能从未接通**：AgentChatContent 使用废弃的旧版 Inputbar + mock 发送（setTimeout 假回复），且其会话管理传 `featureType='agent'` 调 `/ai/sessions/*` 打不通（该 featureType 在后端 AGENT_GETTERS 中未注册）。用户点击"聊天"进入的是一个空壳。

**关键架构事实（已查证）**：底层能力全部已就绪，缺口仅在前端接入层：
- 后端 `AgentSessionRuntimeService`（Claude Code 会话运行时）+ 7 个 AgentSession 端点（prewarm/begin-turn/enqueue-user-message/dispatch-approval/mark-turn-terminal/close-session/close-warm）已存在
- `AgentComposer` 组件（cherry-studio 移植，本次已修复全部 stub）已完整可用
- `useChatWithHistory.ts` 前端聊天运行时已存在

## What Changes

- **新建 `src/renderer/src/apis/aiRuntime/agentSession.ts`**：封装 7 个 AgentSession 端点为 API hooks（遵循项目 `apis/aiRuntime/<feature>.ts` + useRequest + NodeIPCServerUrl 约定）
- **新建 Agent 聊天运行时 hook**（对应 cherry-studio `useAgentChatRuntimeState`）：组装 `useChatWithHistory` + AgentSession API，提供 `sendMessage/stop/isStreaming/partsByMessageId`
- **新建 AgentComposer 挂载槽组件**（对应 cherry-studio `AgentComposerSlot`）：将 AgentComposer 接入聊天运行时（传 agentId/sessionId/sendMessage/stop/isStreaming）
- **改造 `AgentChatContent.tsx`**：
  - 替换废弃 `Inputbar` → `AgentComposerSlot`
  - mock `handleSubmit`（setTimeout 假回复）→ 真实 `sendMessage`
  - 会话管理改用 AgentSession API（替换失效的 featureType='agent' 调用）
- **修复 AgentManager 会话管理**：新建/切换/删除会话对接 AgentSession 端点

## Capabilities

### New Capabilities
- `agent-manager-chat`: AgentManager 页面聊天功能的完整激活——Agent 会话创建/切换、真实消息发送（Claude Code 运行时）、流式输出、AgentComposer 输入栏接入。

### Modified Capabilities
- `agent-composer`: AgentComposer 组件从"无消费者"状态变为被 AgentManager 聊天页实际消费，验证其完整可用性。

## Impact

- **新建文件**：`src/renderer/src/apis/aiRuntime/agentSession.ts`、Agent 聊天运行时 hook、AgentComposerSlot 组件
- **修改文件**：`src/renderer/src/features/ai/pages/AgentManager/components/AgentChatContent.tsx`
- **后端依赖**：AgentSessionRuntimeService + 7 个端点已存在，0 后端改动
- **无破坏性变更**：AgentManager 聊天是新增激活，不影响既有 CRUD
