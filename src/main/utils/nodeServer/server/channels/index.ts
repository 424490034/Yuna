import { channelAdapterRegistry } from './ChannelAdapterRegistry';
import { channelSessionMapper } from './ChannelSessionMapper';
import { channelMessageDeduplicator } from './ChannelMessageDeduplicator';
import type { ChannelConfig } from './types';
import { CHANNEL_TYPES, CHANNEL_NAMES, CHANNEL_META } from './types';
import { aiLogger } from '../../../logger';
// info 消息处理器（批处理 + 命令检测 + 会话管理）
import { channelMessageHandler } from './ChannelMessageHandler';

// info 重新导出供外部使用
export { channelAdapterRegistry } from './ChannelAdapterRegistry';
export { channelSessionMapper } from './ChannelSessionMapper';
export { channelMessageDeduplicator } from './ChannelMessageDeduplicator';
export { channelNormalizer } from './ChannelNormalizer';
export { channelMessageHandler } from './ChannelMessageHandler';
export { channelLogBuffer } from './ChannelLogBuffer';
export { FlushController } from './FlushController';
export { splitMessage, FILE_EXTENSION_MIME_MAP } from './utils';
export { wrapExternalContent, sanitizeInvisibleChars, detectSuspiciousPatterns } from './security';

// info 渠道列表查询
export const channelList = async (_params: { data: Record<string, unknown> }): Promise<{
  success: boolean;
  channels: unknown[];
  error?: string;
}> => {
  try {
    const result = await channelAdapterRegistry.getChannelAccounts();
    return result;
  } catch (e) {
    aiLogger.error('渠道列表查询失败', e);
    return { success: false, channels: [], error: String(e) };
  }
};

// info 渠道账号列表
export const channelAccounts = async (params: { data: { channelType: string } }): Promise<{
  success: boolean;
  accounts: unknown[];
  error?: string;
}> => {
  try {
    const configs = await channelAdapterRegistry.getChannelConfigs(params.data.channelType);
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

// info 渠道配置保存
export const channelConfig = async (params: {
  data: ChannelConfig;
}): Promise<{ success: boolean; error?: string }> => {
  try {
    await channelAdapterRegistry.saveChannelConfig(params.data);
    return { success: true };
  } catch (e) {
    aiLogger.error('渠道配置保存失败', e);
    return { success: false, error: String(e) };
  }
};

// info 渠道删除
export const channelDelete = async (params: {
  data: { channelType: string; accountId?: string };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    await channelAdapterRegistry.deleteChannelConfig(
      params.data.channelType,
      params.data.accountId,
    );
    return { success: true };
  } catch (e) {
    aiLogger.error('渠道删除失败', e);
    return { success: false, error: String(e) };
  }
};

// info 渠道表单配置查询
export const channelForm = async (params: {
  data: { channelType: string; accountId: string };
}): Promise<{ success: boolean; values?: Record<string, string>; error?: string }> => {
  try {
    const values = channelAdapterRegistry.getChannelFormConfig(
      params.data.channelType,
      params.data.accountId,
    );
    return { success: true, values: values || {} };
  } catch (e) {
    aiLogger.error('渠道表单配置查询失败', e);
    return { success: false, error: String(e) };
  }
};

// info 渠道绑定 Agent
export const channelBinding = async (params: {
  data: { channelType: string; accountId: string; agentId: string };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    const configs = await channelAdapterRegistry.getChannelConfigs(params.data.channelType);
    const config = configs.find((c) => c.accountId === params.data.accountId);
    if (config) {
      config.agentId = params.data.agentId;
      await channelAdapterRegistry.saveChannelConfig(config);
    }
    return { success: true };
  } catch (e) {
    aiLogger.error('渠道绑定失败', e);
    return { success: false, error: String(e) };
  }
};

// info 渠道清除绑定
export const channelClearBinding = async (params: {
  data: { channelType: string; accountId: string };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    const configs = await channelAdapterRegistry.getChannelConfigs(params.data.channelType);
    const config = configs.find((c) => c.accountId === params.data.accountId);
    if (config) {
      config.agentId = undefined;
      await channelAdapterRegistry.saveChannelConfig(config);
    }
    return { success: true };
  } catch (e) {
    aiLogger.error('渠道清除绑定失败', e);
    return { success: false, error: String(e) };
  }
};

// info 渠道会话列表
export const channelSessions = async (params: {
  data: { channelType: string };
}): Promise<{ success: boolean; sessions: unknown[]; error?: string }> => {
  try {
    const sessions = channelSessionMapper.listByChannel(params.data.channelType);
    return { success: true, sessions };
  } catch (e) {
    aiLogger.error('渠道会话列表查询失败', e);
    return { success: false, sessions: [], error: String(e) };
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
    // info 消息去重
    const msgId = (params.rawBody as Record<string, unknown>)?.message_id as string;
    if (msgId && channelMessageDeduplicator.checkAndMark(msgId)) {
      return { success: true };
    }

    // info 查找适配器
    const configs = await channelAdapterRegistry.getChannelConfigs(params.channelType);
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
        // info 调用消息处理器（批处理 + 命令检测 + 会话管理 + 入站路由）
        await channelMessageHandler.handleIncoming(entry.adapter, parsed);
      }
    }

    return { success: true };
  } catch (e) {
    aiLogger.error('渠道 webhook 处理失败', e);
    return { success: false, error: String(e) };
  }
};

// info 渠道连接（启动适配器）
export const channelConnect = async (params: {
  data: { channelType: string; accountId: string };
}): Promise<{ success: boolean; error?: string }> => {
  try {
    const configs = await channelAdapterRegistry.getChannelConfigs(params.data.channelType);
    const config = configs.find((c) => c.accountId === params.data.accountId);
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
    await channelAdapterRegistry.stopChannel(params.data.channelType, params.data.accountId);
    return { success: true };
  } catch (e) {
    aiLogger.error('渠道断开失败', e);
    return { success: false, error: String(e) };
  }
};