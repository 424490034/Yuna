// info Agent Session 模块入口
// info 管理 agent session 的完整生命周期

export {
  getAgentSessionRuntimeService,
  resetAgentSessionRuntimeService,
  AgentSessionRuntimeService,
} from './AgentSessionRuntimeService';

export type {
  AgentSessionRuntimeStatus,
  AgentSessionRuntimeTerminalStatus,
  BeginAgentSessionTurnInput,
  AgentSessionRuntimeEntry,
  AgentSessionTurn,
  AgentSessionRuntimeSnapshot,
} from './AgentSessionRuntimeService';

export {
  buildAgentSessionTopicId,
  extractAgentSessionId,
  isAgentSessionTopic,
} from './topic';

export { generateSessionId } from './startAgentSessionRun';