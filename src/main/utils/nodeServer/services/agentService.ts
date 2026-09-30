/**
 * Agent 配置服务
 * 负责加载绑定的 Agent 配置（systemPrompt、tools 等）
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
   * 数据源优先级：子智能体注册中心（设置面板管理的预置/自定义 Agent）
   * → agent 表（历史与 feature agent 记录）。
   * 两条来源统一归一到 AgentConfig，调用方（渠道绑定等）无需感知差异。
   */
  async getAgentConfig(agentId: string): Promise<AgentConfig | null> {
    const fromRegistry = await this.getSubagentConfig(agentId);
    if (fromRegistry) {
      return fromRegistry;
    }
    try {
      const agent = await agentDataService.getAgent(agentId);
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

  /**
   * 从子智能体注册中心读取配置（设置面板「智能体」管理的预置/自定义项）
   * 注册中心不可用时返回 null，由调用方回落到 agent 表。
   */
  private async getSubagentConfig(agentId: string): Promise<AgentConfig | null> {
    try {
      const { getSubagentRegistry } = await import(
        '../../aiRuntime/agents/subagents/SubagentRegistry'
      );
      const registry = getSubagentRegistry();
      await registry.load();
      const agent = registry.getById(agentId);
      if (!agent) {
        return null;
      }
      return {
        systemPrompt: agent.systemPrompt?.trim() || undefined,
        tools: undefined,
        disabledTools: agent.disabledTools?.length ? agent.disabledTools : undefined,
        model: agent.modelRef || undefined,
        planModel: agent.planModelRef || undefined,
        smallModel: agent.smallModelRef || undefined,
        mcps: agent.mcps ?? [],
        permissionMode: agent.permissionMode ?? 'default',
        configuration: undefined,
      };
    } catch (_err) {
      // info 注册中心不可用（非关键路径）时静默回落 agent 表
      return null;
    }
  }
}

export const agentService = new AgentService();