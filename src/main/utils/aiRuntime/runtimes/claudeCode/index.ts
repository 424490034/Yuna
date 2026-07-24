// info Claude Code 运行时模块入口
// info 重新导出所有公共模块

export { buildClaudeCodeSessionSettings, buildEnvironment, discoverPlugins } from './settingsBuilder';
export { resolveClaudeExecutablePath } from './settingsBuilder';
export { buildMcpServers } from './settingsBuilder';
export { buildToolPermissions } from './settingsBuilder';
export { buildSystemPrompt } from './settingsBuilder';
export { deriveRouteFacts } from './settingsBuilder';
export { resolveApiGatewayRuntime } from './settingsBuilder';
export { buildMcpToolMetadata, adjustAllowedToolsForMcp, prepareClaudeCodeWorkspaceDirectory } from './settingsBuilder';
export type { RouteFacts, SessionSettingsParams } from './settingsBuilder';

export { createClaudeCodeQueryOptions, cleanupSession } from './queryOptions';
export type { QueryOptionsParams, StreamEventCallbacks } from './queryOptions';

export { ClaudeCodeRuntimeDriver } from './ClaudeCodeRuntimeDriver';
export type { RuntimeState, RuntimeDriverOptions, RuntimeEvent } from './ClaudeCodeRuntimeDriver';

export { ClaudeCodeStreamAdapter, convertSdkStreamToChunks } from './ClaudeCodeStreamAdapter';
export type { StreamAdapterOptions, ClaudeCodeStreamAdapterOptions, ChunkCallback } from './ClaudeCodeStreamAdapter';

export { ClaudeCodeAgent } from './ClaudeCodeAgent';
export type { ClaudeCodeChatParams, ClaudeCodeChatResult } from './ClaudeCodeAgent';

// info 工具审批注册表（单例）
export { toolApprovalRegistry } from './ToolApprovalRegistry';
export type { DispatchDecision } from './ToolApprovalRegistry';

// info 工具定义
export { listAgentToolDefinitions, buildToolPolicy, createCanUseToolCallback, buildPreToolUseHooks } from './agentTools';

// info 共享类型定义
export {
  getSteerHolder,
  removeSteerHolder,
  getActiveSteerSessionIds,
  getSteerHolderCount,
} from './types';
export type {
  AgentRuntimeUserInput,
  SteerHolder,
  PreToolUseHook,
  PreToolUseHookResult,
  ConnectionConfigFacts,
  ToolPolicyFacts,
  RuntimeEventType,
  RuntimeEventExt,
} from './types';

// info Steer 提醒工具
export { wrapSteerReminder, createSteerContextMessage, isSteerReminder } from './steerReminder';

// info 会话预热辅助
export {
  deriveConnectionConfig,
  rebuildSignature,
  isSameSignature,
  hasConnectionConfigChanged,
  logConnectionConfigChange,
  extractSystemPromptPrefix,
  resolveClaudeCodeThinkingOptions,
} from './agentSessionWarmup';