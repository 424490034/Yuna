// info Claude Code 运行时模块入口
// info 重新导出所有公共模块

export { buildClaudeCodeSessionSettings } from './settingsBuilder';
export { resolveClaudeExecutablePath } from './settingsBuilder';
export { buildMcpServers } from './settingsBuilder';
export { buildToolPermissions } from './settingsBuilder';
export { buildSystemPrompt } from './settingsBuilder';
export { deriveRouteFacts } from './settingsBuilder';
export { resolveApiGatewayRuntime } from './settingsBuilder';
export type { RouteFacts, SessionSettingsParams } from './settingsBuilder';

export { createClaudeCodeQueryOptions, cleanupSession } from './queryOptions';
export type { QueryOptionsParams, StreamEventCallbacks } from './queryOptions';

export { ClaudeCodeRuntimeDriver } from './ClaudeCodeRuntimeDriver';
export type { RuntimeState, RuntimeDriverOptions, RuntimeEvent } from './ClaudeCodeRuntimeDriver';

export { ClaudeCodeStreamAdapter, convertSdkStreamToChunks } from './ClaudeCodeStreamAdapter';
export type { StreamAdapterOptions, ChunkCallback } from './ClaudeCodeStreamAdapter';

export { ClaudeCodeAgent } from './ClaudeCodeAgent';
export type { ClaudeCodeChatParams, ClaudeCodeChatResult } from './ClaudeCodeAgent';

// info 工具审批注册表（单例）
export { toolApprovalRegistry } from './ToolApprovalRegistry';
export type { DispatchDecision } from './ToolApprovalRegistry';

// info 工具定义
export { listAgentToolDefinitions, buildToolPolicy, createCanUseToolCallback, buildPreToolUseHooks } from './agentTools';
export type { PreToolUseHook } from './agentTools';