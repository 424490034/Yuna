// info ClaudeCodeAgent 实例注册表
// info 按 agentId 维护活跃的 ClaudeCodeAgent 实例，供权限模式热更新（reconcile）使用
// info 解决 Feature Agent 每次 new ClaudeCodeAgent 导致热切换不可达的问题

import { agentDataService } from '../../../../data/services/AgentService';
import { ClaudeCodeAgent } from './ClaudeCodeAgent';
import { normalizeClaudePermissionMode } from './normalizeClaudePermissionMode';

// info 注册表（agentId → ClaudeCodeAgent 实例）
const agentRegistry = new Map<string, ClaudeCodeAgent>();

// info 读取 agent 配置中的内层 Claude 权限子模式（非法值或缺失时降级到 default）
export async function readClaudePermissionMode(agentId: string): Promise<string> {
  const agent = await agentDataService.getAgent(agentId);
  return normalizeClaudePermissionMode(
    agent?.configuration?.claude_permission_mode,
  );
}

// info 获取或创建 agent 实例
// info sessionId 以 agentId 派生（claude_code_<agentId>），保证同一 agent 复用同一连接
export function getOrCreateClaudeCodeAgent(agentId: string): ClaudeCodeAgent {
  let agent = agentRegistry.get(agentId);
  if (!agent) {
    agent = new ClaudeCodeAgent(`claude_code_${agentId}`);
    agentRegistry.set(agentId, agent);
  }
  return agent;
}

// info 获取 agent 实例（不存在返回 undefined）
export function getClaudeCodeAgent(
  agentId: string,
): ClaudeCodeAgent | undefined {
  return agentRegistry.get(agentId);
}
