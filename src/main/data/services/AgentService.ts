// info Agent 数据服务 — 提供 Agent 配置的 CRUD 操作
// info 适配层：内部委托 agentStore（knex + ListModel 统一管理），对外签名与返回语义不变
import { agentStore, type AgentRow, type InsertAgentRow } from '../../utils/nodeServer/store/ai/agentStore';

export type { AgentRow, InsertAgentRow } from '../../utils/nodeServer/store/ai/agentStore';

/**
 * Agent 数据服务 — 提供 Agent 配置的 CRUD 操作
 */
class AgentDataService {
  /**
   * 创建 Agent
   * info 允许调用方传入自定义 id（如 Feature Agent 的 featureType），不传时自动生成 uuid
   */
  async createAgent(
    data: Omit<InsertAgentRow, 'createdAt' | 'updatedAt'>,
  ): Promise<AgentRow> {
    // info 默认启用 Plan 模式
    const dataWithDefaults = {
      ...data,
      configuration: {
        ...data.configuration,
        permissionMode: data.configuration?.permissionMode ?? 'plan',
      },
    };
    return agentStore.createAgent(dataWithDefaults);
  }

  /**
   * 按 ID 获取 Agent
   */
  async getAgent(id: string): Promise<AgentRow | undefined> {
    return agentStore.getAgent(id);
  }

  /**
   * 查看所有 Agent 列表
   */
  async listAgents(): Promise<AgentRow[]> {
    return agentStore.listAgents();
  }

  /**
   * 更新 Agent
   */
  async updateAgent(
    id: string,
    data: Partial<Omit<InsertAgentRow, 'id' | 'createdAt' | 'updatedAt'>>,
  ): Promise<AgentRow | undefined> {
    return agentStore.updateAgent(id, data);
  }

  /**
   * 删除 Agent
   */
  async deleteAgent(id: string): Promise<AgentRow | undefined> {
    return agentStore.deleteAgent(id);
  }
}

export const agentDataService = new AgentDataService();
