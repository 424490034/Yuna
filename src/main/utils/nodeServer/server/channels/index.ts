import { channelAdapterRegistry } from './ChannelAdapterRegistry';
import type { ChannelConfig } from './types';
import { CHANNEL_TYPES, CHANNEL_NAMES, CHANNEL_META } from './types';
import { aiLogger } from '../../../logger';
// info 消息处理器（批处理 + 命令检测 + 会话管理）
import { channelMessageHandler } from './ChannelMessageHandler';
// info 新数据层服务
import { agentChannelService } from '../../../../data/services/AgentChannelService';
import { agentChannelWorkflowService } from '../../../../data/services/AgentChannelWorkflowService';
import { broadcastToAllWindows } from '../../utils/ipcBroadcast';
import { channelLogBuffer } from './ChannelLogBuffer';
import {
  buildOneBotWebhookMessage,
  verifyOneBotWebhook,
} from './qq/onebot/onebotWebhook';
import { parseOneBotConfig } from './qq/onebot/onebotAdapterCore';
import { resolveFeatureAccess } from './qq/onebot/onebotFeatureGateCore';

// info 重新导出供外部使用
export { channelAdapterRegistry } from './ChannelAdapterRegistry';
export { channelMessageDeduplicator } from './ChannelMessageDeduplicator';
export { channelNormalizer } from './ChannelNormalizer';
export { channelMessageHandler } from './ChannelMessageHandler';
export { channelLogBuffer } from './ChannelLogBuffer';
export { FlushController } from './FlushController';
export { splitMessage, FILE_EXTENSION_MIME_MAP } from './utils';
export {
  wrapExternalContent,
  sanitizeInvisibleChars,
  detectSuspiciousPatterns,
} from './security';
// info 渠道列表查询（优先从 SQLite 读取，合并运行时状态）
export const channelList = async (_params: {
  data: Record<string, unknown>;
}): Promise<{
  success: boolean;
  channels: unknown[];
  error?: string;
}> => {
  try {
    const dbChannels = await agentChannelService.listChannels();
    const typeMap = new Map<
      string,
      Array<{
        channelType: string;
        accountId: string;
        name: string;
        agentId?: string;
        status:
          'connected' | 'connecting' | 'degraded' | 'disconnected' | 'error';
        lastError?: string;
        enabled: boolean;
      }>
    >();

    for (const ch of dbChannels) {
      const config = ch.config as { accountId?: string };
      const accountId = config?.accountId || ch.id;
      const key = `${ch.type}:${accountId}`;
      const entry = channelAdapterRegistry.getAdapterEntry(key);

      const info = {
        channelType: ch.type,
        accountId,
        name: ch.name || accountId,
        agentId: ch.agentId ?? undefined,
        status: (entry ? 'connected' : 'disconnected') as
          'connected' | 'disconnected',
        enabled: ch.isActive,
      };

      const existing = typeMap.get(ch.type) || [];
      existing.push(info);
      typeMap.set(ch.type, existing);
    }

    const groups = Array.from(typeMap.entries()).map(
      ([channelType, accounts]) => {
        const overallStatus = accounts.some((a) => a.status === 'connected')
          ? 'connected'
          : 'disconnected';
        return { channelType, accounts, status: overallStatus };
      },
    );

    return { success: true, channels: groups };
  } catch (e) {
    aiLogger.error('渠道列表查询失败', e);
    // info 降级到旧 store
    try {
      return await channelAdapterRegistry.getChannelAccounts();
    } catch {
      return { success: false, channels: [], error: String(e) };
    }
  }
};

// info 渠道账号列表（优先从 SQLite 读取）
export const channelAccounts = async (params: {
  data: { channelType: string };
}): Promise<{
  success: boolean;
  accounts: unknown[];
  error?: string;
}> => {
  try {
    const channelType = params.data.channelType;
    // info 尝试从 SQLite 读取
    const dbChannels = await agentChannelService.listChannels({ type: channelType });
    if (dbChannels.length > 0) {
      return {
        success: true,
        accounts: dbChannels.map((c) => {
          const config = c.config as { accountId?: string };
          return {
            channelType: c.type,
            accountId: config?.accountId || c.id,
            name: c.name,
            agentId: c.agentId,
            enabled: c.isActive,
          };
        }),
      };
    }
    // info 降级到旧 store
    const configs = await channelAdapterRegistry.getChannelConfigs(channelType);
    return {
      success: true,
      accounts: configs.map((c) => ({
        channelType: c.channelType,
        accountId: c.accountId,
        name: c.accountId,
        agentId: c.agentId,
        enabled: c.enabled,
      })),
    };
  } catch (e) {
    aiLogger.error('渠道账号列表查询失败', e);
    return { success: false, accounts: [], error: String(e) };
  }
};

// info 渠道配置保存（支持 create/update 双模式）
export const channelConfig = async (params: {
  data: ChannelConfig;
}): Promise<{ success: boolean; error?: string }> => {
  try {
    const config = params.data;
    // info 查找是否已有相同 accountId 的渠道
    const existing = await agentChannelService.listChannels({
      type: config.channelType,
    });
    const match = existing.find(
      (c) =>
        (c.config as { accountId?: string })?.accountId === config.accountId,
    );

    if (match) {
      // info 更新已有渠道
      await agentChannelWorkflowService.updateChannel(match.id, {
        name: config.name || config.accountId,
        config: config as unknown as Record<string, unknown>,
        isActive: config.enabled,
        agentId: config.agentId ?? null,
      });
    } else {
      // info 创建新渠道
      await agentChannelWorkflowService.createChannel({
        type: config.channelType,
        name: config.name || config.accountId,
        config: config as unknown as Record<string, unknown>,
        isActive: config.enabled,
        agentId: config.agentId,
      });
    }
    // info 广播配置变更
    broadcastToAllWindows(null, 'channel.config_changed', {
      channelType: config.channelType,
      accountId: config.accountId,
    });
    return { success: true };
  } catch (e) {
    aiLogger.error('渠道配置保存失败', e);
    // info 降级到旧 store
    try {
      await channelAdapterRegistry.saveChannelConfig(params.data);
      return { success: true };
    } catch {
      return { success: false, error: String(e) };
    }
  }
};

// info 渠道删除（优先从 SQLite 删除，降级到旧 store）
export const channelDelete = async (params: {
  data: { channelType: string; accountId?: string };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    const { channelType, accountId } = params.data;
    if (accountId) {
      // info 删除单个账号
      const existing = await agentChannelService.listChannels({ type: channelType });
      const match = existing.find(
        (c) => (c.config as { accountId?: string })?.accountId === accountId,
      );
      if (match) {
        await agentChannelWorkflowService.deleteChannel(match.id);
      }
    } else {
      // info 删除整个渠道类型的所有账号
      const all = await agentChannelService.listChannels({ type: channelType });
      for (const ch of all) {
        await agentChannelWorkflowService.deleteChannel(ch.id);
      }
    }
    // info 广播配置变更
    broadcastToAllWindows(null, 'channel.config_changed', {
      channelType,
      accountId,
    });
    return { success: true };
  } catch (e) {
    aiLogger.error('渠道删除失败', e);
    // info 降级到旧 store
    try {
      await channelAdapterRegistry.deleteChannelConfig(
        params.data.channelType,
        params.data.accountId,
      );
      return { success: true };
    } catch {
      return { success: false, error: String(e) };
    }
  }
};

// info 渠道表单配置查询（优先从 SQLite 读取）
export const channelForm = async (params: {
  data: { channelType: string; accountId: string };
}): Promise<{
  success: boolean;
  values?: Record<string, string>;
  error?: string;
}> => {
  try {
    const { channelType, accountId } = params.data;
    // info 尝试从 SQLite 查找
    const dbChannels = await agentChannelService.listChannels({ type: channelType });
    const dbMatch = dbChannels.find(
      (c) => (c.config as { accountId?: string })?.accountId === accountId,
    );
    if (dbMatch) {
      const config = dbMatch.config as Record<string, unknown>;
      const values: Record<string, string> = {};
      for (const [key, val] of Object.entries(config)) {
        if (typeof val === 'string' || typeof val === 'boolean') {
          values[key] = String(val);
        }
      }
      return { success: true, values };
    }
    // info 降级到旧 store
    const values = channelAdapterRegistry.getChannelFormConfig(
      channelType,
      accountId,
    );
    return { success: true, values: values || {} };
  } catch (e) {
    aiLogger.error('������־��ѯʧ��', e);
    return { success: false, error: String(e) };
  }
};

// info OneBot webhook 推送入口：令牌鉴权后向指定会话发送文本
export const onebotWebhook = async (params: {
  requestBody: { body: Record<string, unknown> };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    const body = params.requestBody.body;
    const accountId = typeof body.accountId === 'string' ? body.accountId : '';
    const entry = channelAdapterRegistry.getAdapterEntry(`onebot:${accountId}`);
    if (!entry) {
      return { success: false, error: 'OneBot 账号未连接' };
    }
    const config = parseOneBotConfig(entry.config);
    const access = resolveFeatureAccess(config, 'member', 'operations.webhook');
    if (!access.allowed) {
      return { success: false, error: access.reason ?? 'webhook 未开启' };
    }
    const decision = verifyOneBotWebhook(
      {
        accountId,
        chatId: typeof body.chatId === 'string' ? body.chatId : undefined,
        text: typeof body.text === 'string' ? body.text : undefined,
        token: typeof body.token === 'string' ? body.token : undefined,
      },
      config,
    );
    if (!decision.ok) {
      return { success: false, error: decision.reason };
    }
    await entry.adapter.send(buildOneBotWebhookMessage(decision));
    return { success: true };
  } catch (e) {
    aiLogger.error('OneBot webhook 推送失败', e);
    return { success: false, error: String(e) };
  }
};

// info 渠道绑定 Agent（更新 SQLite 中的 agentId）
export const channelBinding = async (params: {
  data: { channelType: string; accountId: string; agentId: string };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    const { channelType, accountId, agentId } = params.data;
    const existing = await agentChannelService.listChannels({ type: channelType });
    const match = existing.find(
      (c) => (c.config as { accountId?: string })?.accountId === accountId,
    );
    if (match) {
      await agentChannelService.updateChannel(match.id, { agentId });
    } else {
      aiLogger.warn(
        `[channelBinding] 未找到匹配的渠道: ${channelType}/${accountId}`,
      );
    }
    // info 广播配置变更
    broadcastToAllWindows(null, 'channel.config_changed', {
      channelType,
      accountId,
    });
    return { success: true };
  } catch (e) {
    aiLogger.error('渠道绑定失败', e);
    return { success: false, error: String(e) };
  }
};

// info 渠道清除绑定（更新 SQLite 中的 agentId 为 null）
export const channelClearBinding = async (params: {
  data: { channelType: string; accountId: string };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    const { channelType, accountId } = params.data;
    const existing = await agentChannelService.listChannels({ type: channelType });
    const match = existing.find(
      (c) => (c.config as { accountId?: string })?.accountId === accountId,
    );
    if (match) {
      await agentChannelService.updateChannel(match.id, { agentId: null });
    }
    // info 广播配置变更
    broadcastToAllWindows(null, 'channel.config_changed', {
      channelType,
      accountId,
    });
    return { success: true };
  } catch (e) {
    aiLogger.error('渠道清除绑定失败', e);
    return { success: false, error: String(e) };
  }
};

// info 渠道类型列表
export const channelTypes = async (): Promise<{
  success: boolean;
  types: Array<{ type: string; name: string; description: string }>;
}> => {
  return {
    success: true,
    types: CHANNEL_TYPES.map((type) => ({
      type,
      name: CHANNEL_NAMES[type] || type,
      description: CHANNEL_META[type]?.description || '',
    })),
  };
};

// info 渠道 webhook 处理
export const channelWebhookHandler = async (params: {
  channelType: string;
  rawBody: unknown;
}): Promise<{ success: boolean; reply?: string; error?: string }> => {
  try {
    // info 查找适配器
    const configs = await channelAdapterRegistry.getChannelConfigs(
      params.channelType,
    );
    if (configs.length === 0) {
      return { success: false, error: '渠道未配置' };
    }

    // info 使用第一个启用的配置
    const config = configs.find((c) => c.enabled);
    if (!config) {
      return { success: false, error: '渠道未启用' };
    }

    // info 查找已启动的适配器实例
    const key = `${params.channelType}:${config.accountId}`;
    const entry = channelAdapterRegistry.getAdapterEntry(key);

    if (entry) {
      // info 使用适配器解析原始 webhook 数据
      const parsed = await entry.adapter.parseInbound(params.rawBody);
      if (parsed) {
        // info 调用消息处理器（去重 + 批处理 + 命令检测 + 会话管理 + 入站路由）
        await channelMessageHandler.handleIncoming(entry.adapter, parsed, config.accountId);
      }
    }

    return { success: true };
  } catch (e) {
    aiLogger.error('渠道 webhook 处理失败', e);
    return { success: false, error: String(e) };
  }
};

// info 渠道连接（启动适配器 — 优先从 SQLite 读取配置）
export const channelConnect = async (params: {
  data: { channelType: string; accountId: string };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    const { channelType, accountId } = params.data;
    // info 尝试从 SQLite 查找配置
    const dbChannels = await agentChannelService.listChannels({ type: channelType });
    const dbMatch = dbChannels.find(
      (c) => (c.config as { accountId?: string })?.accountId === accountId,
    );
    if (dbMatch) {
      const config = dbMatch.config as unknown as ChannelConfig;
      await channelAdapterRegistry.startChannel(config);
      // info 广播状态变更由 ChannelAdapterRegistry.startChannel 内部触发
      return { success: true };
    }
    // info 降级到旧 store
    const configs = await channelAdapterRegistry.getChannelConfigs(channelType);
    const config = configs.find((c) => c.accountId === accountId);
    if (!config) {
      return { success: false, error: '未找到渠道配置' };
    }
    await channelAdapterRegistry.startChannel(config);
    return { success: true };
  } catch (e) {
    aiLogger.error('渠道连接失败', e);
    return { success: false, error: String(e) };
  }
};

// info 渠道断开（停止适配器）
export const channelDisconnect = async (params: {
  data: { channelType: string; accountId: string };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    await channelAdapterRegistry.stopChannel(
      params.data.channelType,
      params.data.accountId,
    );
    return { success: true };
  } catch (e) {
    aiLogger.error('渠道断开失败', e);
    return { success: false, error: String(e) };
  }
};

// info 渠道日志查询（HTTP 分发形状：requestBody.body 携带业务参数）
export const channelLogs = async (params: {
  requestBody: { body: { channelType: string; accountId: string } };
}): Promise<{
  success: boolean;
  logs?: Array<{ timestamp: number; level: string; message: string }>;
  error?: string;
}> => {
  try {
    const { channelType, accountId } = params.requestBody.body;
    const channelId = `${channelType}:${accountId}`;
    const entries = channelLogBuffer.get(channelId);
    return {
      success: true,
      logs: entries.map((e: { timestamp: number; level: string; message: string }) => ({
        timestamp: e.timestamp,
        level: e.level,
        message: e.message,
      })),
    };
  } catch (e) {
    aiLogger.error('渠道日志查询失败', e);
    return { success: false, error: String(e) };
  }
};
