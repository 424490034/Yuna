import { listAgentsSnapshot } from '../../openclaw/utils/agent-config';
import type { AgentSummary } from '../../openclaw/utils/agent-config';
import { ConfigService } from '../../nodeServer/server/ai/aiKK/services/configService';
import { AIKKChatError } from './gatewayError';

export interface AIKKResolvedAgent {
  /** 用户配置的 Agent ID */
  configuredAgentId: string | null;
  /** 实际使用的 Agent ID */
  effectiveAgentId: string;
  /** Agent 摘要 */
  agent: AgentSummary;
  /** 主会话 key */
  sessionKey: string;
}

/** 解析 aiKK 有效 Agent */
export const resolveAIKKAgent = async (agentId?: string): Promise<AIKKResolvedAgent> => {
  const config = ConfigService.getInstance().getConfig();
  const configuredAgentId = agentId || config.agentId || null;
  const snapshot = await listAgentsSnapshot();
  const effectiveAgentId = configuredAgentId ?? snapshot.defaultAgentId;

  if (!effectiveAgentId) {
    throw new AIKKChatError('AIKK_AGENT_NOT_FOUND', '未找到有效的 Agent');
  }

  const agent = snapshot.agents.find((item) => item.id === effectiveAgentId);
  if (!agent) {
    throw new AIKKChatError('AIKK_AGENT_NOT_FOUND', `未找到 Agent ${effectiveAgentId}`);
  }

  if (!agent.mainSessionKey) {
    throw new AIKKChatError(
      'AIKK_SESSION_KEY_NOT_FOUND',
      `未找到 Agent ${effectiveAgentId} 的 sessionKey`,
    );
  }

  return {
    configuredAgentId,
    effectiveAgentId,
    agent,
    sessionKey: agent.mainSessionKey,
  };
};
