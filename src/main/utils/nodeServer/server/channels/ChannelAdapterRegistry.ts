import type { ChannelAdapter, ChannelConfig, ChannelAdapterRegistryEntry, ChannelAccountInfo, ChannelAccountGroup, ChannelListResponse, InboundMessage } from './types';
import { channelSessionMapper } from './ChannelSessionMapper';
import { store } from '../../store/basicsModel';
import { StoreStorageKey } from '../../../../consts';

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
  private adapterFactories: Map<string, (config: ChannelConfig) => ChannelAdapter> = new Map();

  // info 注册适配器工厂
  registerAdapterFactory(channelType: string, factory: (config: ChannelConfig) => ChannelAdapter): void {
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
    // info 清理会话映射
    channelSessionMapper.deleteByChannel(channelType);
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
  async deleteChannelConfig(channelType: string, accountId?: string): Promise<void> {
    if (accountId) {
      // info 删除单个账号
      const existing = this.configs.get(channelType) || [];
      this.configs.set(channelType, existing.filter((c) => c.accountId !== accountId));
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

      const overallStatus: ChannelAccountGroup['status'] = accounts.length > 0
        ? accounts.some((a) => a.status === 'connected') ? 'connected' : 'disconnected'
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
  getChannelFormConfig(channelType: string, accountId: string): Record<string, string> | null {
    const configs = this.configs.get(channelType) || [];
    const config = configs.find((c) => c.accountId === accountId);
    if (!config) {
      return null;
    }
    return {
      token: config.token,
      appId: config.appId || '',
      appSecret: config.appSecret || '',
      verifyToken: config.verifyToken || '',
      encryptKey: config.encryptKey || '',
    };
  }

  // info 初始化：加载持久化配置
  async init(): Promise<void> {
    await channelSessionMapper.init();

    const stored = store.get<Record<string, ChannelConfig[]>>(CHANNEL_CONFIGS_KEY);
    if (stored) {
      for (const [channelType, configs] of Object.entries(stored) as Array<[string, ChannelConfig[]]>) {
        this.configs.set(channelType, configs);

        // info 启动已启用的渠道
        for (const config of configs) {
          if (config.enabled) {
            try {
              await this.startChannel(config);
            } catch {
              // info 启动失败不阻塞
            }
          }
        }
      }
    }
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