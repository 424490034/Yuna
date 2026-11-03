/**
 * qqCommandDefaults — QQ / OneBot 命令 IO 默认实现
 *
 * 配置读取优先 SQLite、回落注册表内存；模型写入仅更新配置，不重启适配器，
 * 避免切换模型时打断当前回包与连接。
 */

import type { ChannelConfig } from './types';
import { readAccountId, readCustom, readJsonObject, readObject } from './qqCommandView';

// info 默认配置加载：SQLite 优先，回落注册表内存配置
export async function defaultLoadChannelConfig(
  channelType: string,
  accountId: string,
): Promise<ChannelConfig | null> {
  if (!accountId.trim()) {
    return null;
  }
  try {
    const { agentChannelService } = await import('../../../../data/services/AgentChannelService');
    const rows = await agentChannelService.listChannels({ type: channelType });
    const match = rows.find((item) => readAccountId(item.config) === accountId);
    if (match) {
      return match.config as unknown as ChannelConfig;
    }
  } catch {
    // info SQLite 不可用时回落注册表内存配置
  }
  try {
    const { channelAdapterRegistry } = await import('./ChannelAdapterRegistry');
    const configs = await channelAdapterRegistry.getChannelConfigs(channelType);
    return configs.find((item) => item.accountId === accountId) ?? null;
  } catch {
    // info 注册表不可用时视为无配置
    return null;
  }
}

// info 默认模型写入：仅更新 SQLite 配置，不重启适配器
export async function defaultSaveBotModel(params: {
  channelType: string;
  accountId: string;
  model: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const { agentChannelService } = await import('../../../../data/services/AgentChannelService');
    const rows = await agentChannelService.listChannels({ type: params.channelType });
    const match = rows.find((item) => readAccountId(item.config) === params.accountId);
    if (!match) {
      return { ok: false, error: '未找到当前 bot 的渠道配置' };
    }
    const config = { ...readObject(match.config) };
    const custom = readCustom(config as unknown as ChannelConfig);
    const meta = readJsonObject(custom.bot_meta);
    meta.model = params.model;
    custom.bot_meta = JSON.stringify(meta);
    config.custom = custom;
    await agentChannelService.updateChannel(match.id, { config });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
