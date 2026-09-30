// info 渠道 bot 运行时上下文解析（洋葱圈适配层：botRuntimeCore + 渠道配置 + Agent 配置装配）
// info 纯逻辑集中在 botRuntimeCore，本文件只负责跨模块 IO 装配（SQLite 配置查询 / Agent 配置加载）
import type { ChannelConfig } from './types';
import {
  createEmptyBotRuntimeProfile,
  resolveBotRuntimeProfile,
  type BotRuntimeProfile,
} from '../../../aiRuntime/ide/chat/botRuntimeCore';
import { aiLogger } from '../../../logger';

/** 渠道配置候选来源 */
type ChannelConfigCandidates = {
  /** channelAdapterRegistry（提供启动期从 electron-store 恢复的内存配置） */
  registry: { getChannelConfigs: (channelType: string) => Promise<ChannelConfig[]> };
  /** agentChannelService（惰性注入，避免顶层拉入 knex） */
  loadChannelService: () => Promise<{
    listChannels: (filters: { type: string }) => Promise<
      Array<{ config: unknown; agentId?: string | null }>
    >;
  }>;
  /** 渠道类型 */
  channelType: string;
};

/**
 * 汇总渠道下的全部启用配置候选。
 *
 * 来源合并：channelAdapterRegistry 内存配置（启动期恢复项）
 * + SQLite agentChannel 表（Bots 面板写入项）。同 accountId 以 SQLite 为准
 * （面板是最新写入方），内存独有项追加在后。
 */
export async function collectEnabledChannelConfigs(
  args: ChannelConfigCandidates,
): Promise<ChannelConfig[]> {
  const { registry, loadChannelService, channelType } = args;
  const byAccountId = new Map<string, ChannelConfig>();

  try {
    const configs = await registry.getChannelConfigs(channelType);
    for (const config of configs) {
      if (config?.enabled && config.accountId) {
        byAccountId.set(config.accountId, config);
      }
    }
  } catch (err) {
    aiLogger.warn(
      `[channelBotContext] 读取内存渠道配置失败: ${String(err)}`,
    );
  }

  try {
    const service = await loadChannelService();
    const rows = await service.listChannels({ type: channelType });
    for (const row of rows) {
      const config = row.config as ChannelConfig | undefined;
      if (config?.enabled && config.accountId) {
        byAccountId.set(config.accountId, config);
      }
    }
  } catch (err) {
    aiLogger.warn(
      `[channelBotContext] 读取渠道持久化配置失败: ${String(err)}`,
    );
  }

  return Array.from(byAccountId.values());
}

/**
 * 解析渠道 bot 运行时档案。
 *
 * @param config 已选定的渠道配置（通常为拥有运行中适配器的那一项）
 */
export async function resolveChannelBotProfile(args: {
  config: ChannelConfig;
}): Promise<{ config: ChannelConfig; profile: BotRuntimeProfile }> {
  const { config } = args;

  // info 已绑定 Agent 时取其权限档位，用于渠道无头门策略
  let permissionMode: unknown;
  const boundAgentId =
    typeof config.agentId === 'string' && config.agentId.trim() !== ''
      ? config.agentId.trim()
      : undefined;
  if (boundAgentId) {
    try {
      const { agentService } = await import('../../services/agentService');
      const agentConfig = await agentService.getAgentConfig(boundAgentId);
      permissionMode = agentConfig?.permissionMode;
    } catch (err) {
      aiLogger.warn(
        `[channelBotContext] 读取 Agent 权限档位失败: ${String(err)}`,
      );
    }
  }

  const profile = resolveBotRuntimeProfile(config, permissionMode);
  // info 绑定来源统一：配置列与 bot_meta 任一命中即生效（运行时按 profile.agentId 优先）
  if (!profile.agentId && boundAgentId) {
    profile.agentId = boundAgentId;
  }
  return { config, profile };
}

/**
 * 解析面板绑定的模型目录条目为运行时配置。
 * 未绑定或解析失败时返回 undefined，调用方据此走全局默认模型。
 */
export async function resolveChannelModelRuntimeConfig(modelId: string) {
  if (!modelId) {
    return undefined;
  }
  try {
    const { resolveIdeModelRuntimeConfig } = await import(
      '../../../aiRuntime/ide/chat/ideChatService'
    );
    const resolution = resolveIdeModelRuntimeConfig(modelId);
    if (!resolution.ok) {
      aiLogger.warn(
        `[channelBotContext] 解析绑定模型失败，回落全局默认: ${modelId} (${resolution.error})`,
      );
      return undefined;
    }
    return resolution.config;
  } catch (err) {
    aiLogger.warn(
      `[channelBotContext] 解析绑定模型异常，回落全局默认: ${String(err)}`,
    );
    return undefined;
  }
}

/** 无 bot_meta 且未绑定 Agent 的空档案（调用方兜底用） */
export { createEmptyBotRuntimeProfile };
