// info hooks 模块 barrel 导出
// info F14 AgentHooks 观察器系统核心模块

export { HooksRunner } from './HooksRunner';
export { TokenObserver } from './TokenObserver';
export { collectHooks, collectHooksFromFeatures } from './HooksCollector';
export { buildAgentChatHooks, createAssistantScope } from './buildAgentChatHooks';
export type { CollectedHooks, HooksCollectorConfig } from './HooksCollector';
export type { AgentChatHooksConfig } from './buildAgentChatHooks';

// info P1-3 工具循环终止追踪
export {
  createToolCallLimitStopCondition,
  trackSteerYieldStopCondition,
  stopOnTerminalToolFailure,
  getLastTerminalToolFailure,
  resolveToolLoopTerminalError,
  createToolLoopTerminationTracker,
  ToolLoopTerminalError,
} from './toolLoopTermination';
export type { TerminalToolFailure } from './toolLoopTermination';
export {
  markTrustedLocalToolTerminalFailure,
  getTrustedLocalToolTerminalFailure,
} from './localToolTerminalOutcome';
