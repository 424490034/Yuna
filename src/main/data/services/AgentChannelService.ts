// info 渠道数据 CRUD 服务
// info 适配层：内部委托 agentStore（knex + ListModel 统一管理），对外签名与返回语义不变
import {
  agentStore,
  type AgentChannelRow,
  type CreateChannelInput,
  type ChannelListFilters,
} from '../../utils/nodeServer/store/ai/agentStore';

// info 公开的渠道实体类型
export type ChannelEntity = AgentChannelRow;

export type { AgentChannelRow, CreateChannelInput, ChannelListFilters } from '../../utils/nodeServer/store/ai/agentStore';

/**
 * AgentChannelService — 渠道数据 CRUD 服务
 *
 * 职责：
 * - 提供渠道配置的增删改查
 * - 管理渠道与任务的订阅关系
 * - 所有操作直接写入 SQLite（Knex + ListModel 统一存储）
 */
class AgentChannelService {
  // ──────────────── 渠道 CRUD ────────────────

  /** 创建渠道 */
  async createChannel(data: CreateChannelInput): Promise<AgentChannelRow> {
    return agentStore.createChannel(data);
  }

  /** 根据 ID 获取渠道 */
  async getChannel(id: string): Promise<AgentChannelRow | undefined> {
    return agentStore.getChannel(id);
  }

  /** 查询渠道列表 */
  async listChannels(filters?: ChannelListFilters): Promise<AgentChannelRow[]> {
    return agentStore.listChannels(filters);
  }

  /** 更新渠道 */
  async updateChannel(
    id: string,
    updates: Partial<Omit<AgentChannelRow, 'id' | 'createdAt'>>,
  ): Promise<AgentChannelRow | undefined> {
    return agentStore.updateChannel(id, updates);
  }

  /** 删除渠道 */
  async deleteChannel(id: string): Promise<AgentChannelRow | undefined> {
    return agentStore.deleteChannel(id);
  }

  // ──────────────── 任务订阅 ────────────────

  /** 订阅任务 */
  async subscribeToTask(channelId: string, taskId: string): Promise<void> {
    return agentStore.subscribeToTask(channelId, taskId);
  }

  /** 取消订阅任务 */
  async unsubscribeFromTask(channelId: string, taskId: string): Promise<void> {
    return agentStore.unsubscribeFromTask(channelId, taskId);
  }

  /** 替换任务订阅列表（全量替换） */
  async replaceTaskSubscriptions(channelId: string, taskIds: string[]): Promise<void> {
    return agentStore.replaceTaskSubscriptions(channelId, taskIds);
  }

  /** 获取订阅了指定任务的所有渠道 */
  async getSubscribedChannels(taskId: string): Promise<AgentChannelRow[]> {
    return agentStore.getSubscribedChannels(taskId);
  }

  /** 获取渠道订阅的所有任务 ID */
  async getSubscribedTasks(channelId: string): Promise<string[]> {
    return agentStore.getSubscribedTasks(channelId);
  }
}

export const agentChannelService = new AgentChannelService();
