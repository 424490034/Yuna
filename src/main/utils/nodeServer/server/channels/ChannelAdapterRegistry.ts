import type {
  ChannelAdapter,
  ChannelConfig,
  ChannelAdapterRegistryEntry,
  ChannelAccountInfo,
  ChannelAccountGroup,
  ChannelListResponse,
  InboundMessage,
} from './types';
// info 渠道适配器实现
import { DiscordAdapter } from './discord/DiscordAdapter';
import { TelegramAdapter } from './telegram/TelegramAdapter';
import { FeishuAdapter } from './feishu/FeishuAdapter';
import { WechatBotAdapter } from './wechat/WechatBotAdapter';
import { QqAdapter } from './qq/QqAdapter';
import { OneBotAdapter } from './qq/OneBotAdapter';
import { SlackAdapter } from './slack/SlackAdapter';
import { store } from '../../store/basicsModel';
import { StoreStorageKey } from '../../../../consts';
import { aiLogger } from '../../../logger';
import { broadcastToAllWindows } from '../../utils/ipcBroadcast';

// info 入站消息处理器类型
type InboundHandler = (message: InboundMessage) => Promise<void>;

// info 渠道配置存储 key
const CHANNEL_CONFIGS_KEY = StoreStorageKey.ChannelConfigsStore;

// info 渠道适配器注册表
class ChannelAdapterRegistry {
  // info 适配器实例映射
  private adapters: Map<string, ChannelAdapterRegistryEntry> = new Map();

  // info 渠道配置缓存
  private configs: Map<string, ChannelConfig[]> = new Map();

  // info 全局入站处理器
  private inboundHandler: InboundHandler | null = null;

  // info 注册适配器工厂
  private adapterFactories: Map<
    string,
    (config: ChannelConfig) => ChannelAdapter
  > = new Map();

  // info 注册适配器工厂
  registerAdapterFactory(
    channelType: string,
    factory: (config: ChannelConfig) => ChannelAdapter,
  ): void {
    this.adapterFactories.set(channelType, factory);
  }

  // info 设置全局入站处理器
  setInboundHandler(handler: InboundHandler): void {
    this.inboundHandler = handler;
  }

  // info 启动渠道
  async startChannel(config: ChannelConfig): Promise<void> {
    const factory = this.adapterFactories.get(config.channelType);
    if (!factory) {
      throw new Error(`未注册的渠道类型: ${config.channelType}`);
    }

    const key = this.entryKey(config.channelType, config.accountId);
    if (this.adapters.has(key)) {
      // info 已启动，先停止
      await this.stopChannel(config.channelType, config.accountId);
    }

    const adapter = factory(config);
    await adapter.start(config);

    // info 注册入站处理器
    if (this.inboundHandler) {
      adapter.onInbound(this.inboundHandler);
    }

    this.adapters.set(key, {
      adapter,
      config,
      startedAt: Date.now(),
    });

    // info 广播状态变更
    broadcastToAllWindows(null, 'channel.status_changed', {
      channelId: `${config.channelType}:${config.accountId}`,
      connected: true,
    });

    // info 持久化配置
    await this.persistConfigs();
  }

  // info 停止渠道
  async stopChannel(channelType: string, accountId: string): Promise<void> {
    const key = this.entryKey(channelType, accountId);
    const entry = this.adapters.get(key);
    if (entry) {
      try {
        await entry.adapter.stop();
      } catch {
        // info 停止失败不阻塞
      }
      this.adapters.delete(key);

      // info 广播状态变更
      broadcastToAllWindows(null, 'channel.status_changed', {
        channelId: `${channelType}:${accountId}`,
        connected: false,
      });
    }
  }

  // info 停止某渠道类型的所有适配器
  async stopChannelType(channelType: string): Promise<void> {
    for (const [key, entry] of this.adapters) {
      if (entry.config.channelType === channelType) {
        try {
          await entry.adapter.stop();
        } catch {
          // info 停止失败不阻塞
        }
        this.adapters.delete(key);
      }
    }
    // info 线程绑定独立于连接生命周期，停止渠道不清理
  }

  // info 获取渠道配置列表
  async getChannelConfigs(channelType: string): Promise<ChannelConfig[]> {
    return this.configs.get(channelType) || [];
  }

  // info 保存渠道配置
  async saveChannelConfig(config: ChannelConfig): Promise<void> {
    const existing = this.configs.get(config.channelType) || [];
    const index = existing.findIndex((c) => c.accountId === config.accountId);

    if (index >= 0) {
      existing[index] = config;
    } else {
      existing.push(config);
    }

    this.configs.set(config.channelType, existing);
    await this.persistConfigs();

    // info 如果启用，自动启动
    if (config.enabled) {
      await this.startChannel(config);
    }
  }

  // info 删除渠道配置
  async deleteChannelConfig(
    channelType: string,
    accountId?: string,
  ): Promise<void> {
    if (accountId) {
      // info 删除单个账号
      const existing = this.configs.get(channelType) || [];
      this.configs.set(
        channelType,
        existing.filter((c) => c.accountId !== accountId),
      );
      await this.stopChannel(channelType, accountId);
    } else {
      // info 删除整个渠道
      this.configs.delete(channelType);
      await this.stopChannelType(channelType);
    }
    await this.persistConfigs();
  }

  // info 获取渠道账号列表
  async getChannelAccounts(): Promise<ChannelListResponse> {
    const groups: ChannelAccountGroup[] = [];

    for (const [channelType, configs] of this.configs) {
      const accounts: ChannelAccountInfo[] = configs.map((config) => {
        const key = this.entryKey(channelType, config.accountId);
        const entry = this.adapters.get(key);
        return {
          channelType: config.channelType,
          accountId: config.accountId,
          name: config.accountId,
          agentId: config.agentId,
          status: entry ? 'connected' : 'disconnected',
          enabled: config.enabled,
        };
      });

      const overallStatus: ChannelAccountGroup['status'] =
        accounts.length > 0
          ? accounts.some((a) => a.status === 'connected')
            ? 'connected'
            : 'disconnected'
          : 'disconnected';

      groups.push({
        channelType,
        accounts,
        status: overallStatus,
      });
    }

    return {
      success: true,
      channels: groups,
    };
  }

  // info 获取渠道表单配置
  getChannelFormConfig(
    channelType: string,
    accountId: string,
  ): Record<string, string> | null {
    const configs = this.configs.get(channelType) || [];
    const config = configs.find((c) => c.accountId === accountId);
    if (!config) {
      return null;
    }
    return {
      bot_token: config.bot_token || '',
      app_id: config.app_id || '',
      app_secret: config.app_secret || '',
      verification_token: config.verification_token || '',
      encrypt_key: config.encrypt_key || '',
      app_token: config.app_token || '',
      client_secret: config.client_secret || '',
      base_url: config.base_url || '',
    };
  }

  // info 获取适配器注册表项（供 webhook handler 查找实例）
  getAdapterEntry(key: string): ChannelAdapterRegistryEntry | undefined {
    return this.adapters.get(key);
  }

  // info 初始化：加载持久化配置
  async init(): Promise<void> {
    // info 注册四个渠道适配器工厂
    this.registerAdapterFactory('discord', () => new DiscordAdapter());
    this.registerAdapterFactory('telegram', () => new TelegramAdapter());
    this.registerAdapterFactory('feishu', () => new FeishuAdapter());
    this.registerAdapterFactory('wechat', () => new WechatBotAdapter());
    this.registerAdapterFactory('qq', () => new QqAdapter());
    this.registerAdapterFactory('slack', () => new SlackAdapter());
    this.registerAdapterFactory('onebot', () => new OneBotAdapter());

    // info 设置入站处理器 — 将渠道消息路由到线程单轮执行器
    this.setInboundHandler(async (message) => {
      try {
        // info 解析渠道配置：汇总内存配置与 SQLite 持久化配置
        // info Bots 面板写入的配置只落 SQLite，内存 registry.configs 可能为空，故必须两路合并
        const { collectEnabledChannelConfigs } = await import(
          './channelBotContext'
        );
        const { agentChannelService } = await import(
          '../../../../data/services/AgentChannelService'
        );
        const candidates = await collectEnabledChannelConfigs({
          registry: this,
          loadChannelService: async () => agentChannelService,
          channelType: message.channelType,
        });
        if (candidates.length === 0) {
          aiLogger.warn(
            `[ChannelRegistry] 无可用渠道配置: ${message.channelType}`,
          );
          return;
        }

        // info 账号归属：优先取拥有运行中适配器的配置，保证回复走原路返回
        const activeConfig = candidates.find(
          (item) =>
            this.adapters.has(this.entryKey(message.channelType, item.accountId)),
        );
        const config = activeConfig ?? candidates[0];
        const key = this.entryKey(message.channelType, config.accountId);
        const entry = this.adapters.get(key);
        if (!entry) {
          aiLogger.warn(`[ChannelRegistry] 适配器未启动: ${key}`);
          return;
        }

        // info 渠道统一走线程单轮执行器
        const { channelTurnRunner } = await import('./ChannelTurnRunner');
        await channelTurnRunner.run({
          message,
          config,
          adapter: entry.adapter,
        });
      } catch (err) {
        aiLogger.error('[ChannelRegistry] 入站消息处理失败:', err);
      }
    });

    await this.restorePersistedChannels();
  }

  /**
   * 启动期恢复已配置渠道。
   *
   * 配置来源两处合并：electron-store 快照（历史兼容）+ SQLite agentChannel 表（面板写入主存储）。
   * 同 accountId 以 SQLite 为准；仅启动启用且已注册适配器工厂的项，单项失败不影响其余。
   */
  private async restorePersistedChannels(): Promise<void> {
    const { planChannelRestore } = await import('./channelRestoreCore');

    // info 读取 SQLite 全部渠道行（存储不可用时按空处理，降级为仅用 store 快照）
    let dbRows: Array<{
      type: string;
      isActive: boolean;
      config: unknown;
      agentId?: string | null;
    }> = [];
    try {
      const { agentChannelService } = await import(
        '../../../../data/services/AgentChannelService'
      );
      dbRows = (await agentChannelService.listChannels()) as unknown as typeof dbRows;
    } catch (err) {
      aiLogger.warn(
        `[ChannelRegistry] 读取渠道持久化配置失败，仅恢复 store 快照: ${String(err)}`,
      );
    }

    let stored: Record<string, unknown> | null = null;
    try {
      stored = store.get<Record<string, unknown>>(CHANNEL_CONFIGS_KEY) ?? null;
    } catch {
      stored = null;
    }

    const plan = planChannelRestore({
      stored,
      dbRows,
      supportedTypes: new Set(this.adapterFactories.keys()),
    });

    // info 灌入内存缓存（使 getChannelConfigs / getChannelAccounts 降级路径可用）
    const byType = new Map<string, ChannelConfig[]>();
    for (const config of plan.configs) {
      const typed = config as unknown as ChannelConfig;
      const list = byType.get(typed.channelType) ?? [];
      list.push(typed);
      byType.set(typed.channelType, list);
    }
    for (const [channelType, configs] of byType) {
      this.configs.set(channelType, configs);
    }

    if (plan.unsupportedSkipped > 0) {
      aiLogger.warn(
        `[ChannelRegistry] ${plan.unsupportedSkipped} 个渠道类型无适配器实现，已跳过启动`,
      );
    }
    if (plan.overridden > 0) {
      aiLogger.debug(
        `[ChannelRegistry] ${plan.overridden} 个渠道配置以 SQLite 记录覆盖 store 快照`,
      );
    }

    for (const config of plan.toStart) {
      const typed = config as unknown as ChannelConfig;
      try {
        await this.startChannel(typed);
      } catch (err) {
        // info 单个渠道启动失败（如凭据失效、网络不通）不阻塞其余渠道
        aiLogger.warn(
          `[ChannelRegistry] 渠道启动失败: ${typed.channelType}/${typed.accountId} - ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    aiLogger.info(
      `[ChannelRegistry] 渠道恢复完成：可启动 ${plan.toStart.length} 个，配置缓存 ${plan.configs.length} 个`,
    );
  }

  // info 持久化配置
  private async persistConfigs(): Promise<void> {
    const data: Record<string, ChannelConfig[]> = {};
    for (const [channelType, configs] of this.configs) {
      data[channelType] = configs;
    }
    store.set(CHANNEL_CONFIGS_KEY, data);
  }

  // info 生成注册表项 key
  private entryKey(channelType: string, accountId: string): string {
    return `${channelType}:${accountId}`;
  }
}

// info 单例导出
export const channelAdapterRegistry = new ChannelAdapterRegistry();
