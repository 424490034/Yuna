/**
 * Agent 配置服务
 * 负责加载绑定的 Agent 配置（systemPrompt、tools 等）
 *
 * 参考 cherry-studio 的 AgentService 模式：
 * - 渠道绑定 agentId，通过本服务查询 Agent 配置
 * - 配置存储于独立的 agent 表
 */
import { agentDataService } from '../../../data/services/AgentService';
import type { AnyAgentTool } from '../../ai/tools/_shared/toolTypes';

// info Agent 配置
export interface AgentConfig {
  systemPrompt?: string;
  tools?: AnyAgentTool[];
  disabledTools?: string[];
  model?: string | null;
  planModel?: string | null;
  smallModel?: string | null;
  mcps?: string[];
  permissionMode?: string;
  configuration?: Record<string, unknown>;
}

// info Agent 配置服务
class AgentService {
  /**
   * 获取 Agent 配置
   * 从 agent 表查询完整配置
   */
  getAgentConfig(agentId: string): AgentConfig | null {
    try {
      const agent = agentDataService.getAgent(agentId);
      if (!agent) {
        return null;
      }

      return {
        systemPrompt: agent.instructions?.trim() || undefined,
        tools: undefined,
        disabledTools: agent.disabledTools?.length ? agent.disabledTools : undefined,
        model: agent.model || undefined,
        planModel: agent.planModel || undefined,
        smallModel: agent.smallModel || undefined,
        mcps: agent.mcps ?? [],
        permissionMode: (agent.configuration?.permissionMode as string) || 'plan',
        configuration: agent.configuration,
      };
    } catch (_err) {
      return null;
    }
  }
}

export const agentService = new AgentService();