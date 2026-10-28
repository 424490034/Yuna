import { agentChannelService, type CreateChannelInput } from './AgentChannelService';
import type { AgentChannelRow } from '../../utils/nodeServer/store/ai/agentStore';
import { channelAdapterRegistry } from '../../utils/nodeServer/server/channels/ChannelAdapterRegistry';
import { validateChannelConfig } from '../../utils/nodeServer/server/channels/types';
import { aiLogger } from '../../utils/logger';

const logger = aiLogger;

/**
 * AgentChannelWorkflowService — 带同步回滚的业务编排服务
 *
 * 职责：
 * - 校验渠道配置（Zod Schema）
 * - 写入 SQLite（withWriteTx）
 * - 调用 ChannelManager 同步连接
 * - 连接失败时回滚数据库记录
 */
class AgentChannelWorkflowService {
  /**
   * 创建渠道（校验 → 写入 → 连接 → 回滚兜底）
   */
  async createChannel(data: CreateChannelInput): Promise<AgentChannelRow> {
    // info 1. 校验配置（Zod Schema）
    const validationResult = validateChannelConfig(data.config);
    if (!validationResult.success) {
      throw new Error(`渠道配置校验失败: ${validationResult.error}`);
    }

    // info 2. 写入 SQLite
    let channel: AgentChannelRow;
    try {
      channel = await agentChannelService.createChannel(data);
    } catch (err) {
      logger.error('[ChannelWorkflow] 创建渠道数据库记录失败:', err);
      throw new Error('创建渠道失败：数据库写入错误');
    }

    // info 3. 尝试连接渠道
    try {
      // info 将 DB 中的 config 转换为 ChannelAdapterRegistry 需要的格式
      const channelConfig = {
        ...validationResult.data,
        agentId: data.agentId,
        name: data.name,
        enabled: data.isActive ?? true,
      };

      await channelAdapterRegistry.startChannel(channelConfig as never);
      logger.info(`[ChannelWorkflow] 渠道连接成功: ${channel.id}`);
    } catch (err) {
      // info 4. 连接失败 → 回滚删除数据库记录
      logger.error(`[ChannelWorkflow] 渠道连接失败，回滚: ${channel.id}`, err);
      try {
        await agentChannelService.deleteChannel(channel.id);
      } catch (rollbackErr) {
        logger.error('[ChannelWorkflow] 回滚删除数据库记录失败:', rollbackErr);
      }
      throw new Error(`渠道连接失败: ${err instanceof Error ? err.message : String(err)}`);
    }

    return channel;
  }

  /**
   * 更新渠道（更新 → 重连 → 回滚兜底）
   */
  async updateChannel(
    id: string,
    updates: Partial<Omit<AgentChannelRow, 'id' | 'createdAt'>>,
  ): Promise<AgentChannelRow> {
    // info 1. 读取现有渠道
    const existing = await agentChannelService.getChannel(id);
    if (!existing) {
      throw new Error(`渠道不存在: ${id}`);
    }

    // info 2. 校验更新后的配置（如果有 config 变更）
    const newConfig = updates.config ?? existing.config;
    const validationResult = validateChannelConfig(newConfig);
    if (!validationResult.success) {
      throw new Error(`渠道配置校验失败: ${validationResult.error}`);
    }

    // info 3. 更新数据库
    let updated: AgentChannelRow | undefined;
    try {
      updated = await agentChannelService.updateChannel(id, updates);
      if (!updated) {
        throw new Error('数据库更新未返回数据');
      }
    } catch (err) {
      logger.error('[ChannelWorkflow] 更新渠道数据库记录失败:', err);
      throw new Error('更新渠道失败：数据库写入错误');
    }

    // info 4. 重新连接渠道（断开旧连接 + 启动新连接）
    try {
      const config = validationResult.data;
      // info 先停止旧连接
      await channelAdapterRegistry.stopChannel(config.channelType, config.accountId);
      // info 启动新连接
      if (updates.isActive !== false) {
        await channelAdapterRegistry.startChannel({
          ...config,
          agentId: updates.agentId ?? existing.agentId,
          name: updates.name ?? existing.name,
          enabled: true,
        } as never);
      }
    } catch (err) {
      // info 5. 重连失败 → 回滚数据库更新
      logger.error(`[ChannelWorkflow] 渠道重连失败，回滚: ${id}`, err);
      try {
        await agentChannelService.updateChannel(id, {
          config: existing.config,
          name: existing.name,
          agentId: existing.agentId ?? undefined,
          sessionId: existing.sessionId ?? undefined,
          workspace: existing.workspace,
          isActive: existing.isActive,
          activeChatIds: existing.activeChatIds ?? undefined,
          permissionMode: existing.permissionMode ?? undefined,
        });
      } catch (rollbackErr) {
        logger.error('[ChannelWorkflow] 回滚数据库更新失败:', rollbackErr);
      }
      throw new Error(`渠道重连失败: ${err instanceof Error ? err.message : String(err)}`);
    }

    return updated;
  }

  /**
   * 删除渠道（断开 → 删除）
   */
  async deleteChannel(id: string): Promise<void> {
    // info 1. 读取现有渠道
    const existing = await agentChannelService.getChannel(id);
    if (!existing) {
      throw new Error(`渠道不存在: ${id}`);
    }

    // info 2. 断开连接
    try {
      const config = existing.config as { accountId?: string };
      const accountId = config?.accountId;
      if (accountId) {
        await channelAdapterRegistry.stopChannel(existing.type, accountId);
      }
    } catch (err) {
      logger.error(`[ChannelWorkflow] 断开渠道连接失败: ${id}`, err);
      // info 断开失败不阻塞删除
    }

    // info 3. 删除数据库记录
    try {
      await agentChannelService.deleteChannel(id);
    } catch (err) {
      logger.error('[ChannelWorkflow] 删除渠道数据库记录失败:', err);
      throw new Error('删除渠道失败：数据库写入错误');
    }

    // info 4. 清理该账号的线程绑定（stopChannel 保留绑定，仅删除渠道时清理）
    const accountId = (existing.config as { accountId?: string })?.accountId;
    if (accountId) {
      try {
        const { channelThreadService } = await import(
          '../../utils/nodeServer/server/channels/threads/ChannelThreadService'
        );
        channelThreadService.deleteByAccount(existing.type, accountId);
      } catch (err) {
        logger.warn(`[ChannelWorkflow] 清理渠道线程绑定失败: ${id}`, err);
      }
    }
  }
}

export const agentChannelWorkflowService = new AgentChannelWorkflowService();