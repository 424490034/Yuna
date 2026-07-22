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
import { WechatAdapter } from './wechat/WechatAdapter';
import { channelSessionMapper } from './ChannelSessionMapper';
import { store } from '../../store/basicsModel';
import { StoreStorageKey } from '../../../../consts';
import { aiLogger } from '../../../logger';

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
      token_path: config.token_path || '',
    };
  }

  // info 获取适配器注册表项（供 webhook handler 查找实例）
  getAdapterEntry(key: string): ChannelAdapterRegistryEntry | undefined {
    return this.adapters.get(key);
  }

  // info 初始化：加载持久化配置
  async init(): Promise<void> {
    await channelSessionMapper.init();

    // info 注册四个渠道适配器工厂
    this.registerAdapterFactory('discord', () => new DiscordAdapter());
    this.registerAdapterFactory('telegram', () => new TelegramAdapter());
    this.registerAdapterFactory('feishu', () => new FeishuAdapter());
    this.registerAdapterFactory('wechat', () => new WechatAdapter());

    // info 设置入站处理器 — 将渠道消息路由到 aiRuntime
    this.setInboundHandler(async (message) => {
      try {
        // info 提取文本内容
        const text = message.parts
          .filter((p) => p.type === 'text')
          .map((p) => p.text)
          .join('\n');
        if (!text.trim()) return;

        // info 解析或创建会话
        await channelSessionMapper.resolve(
          message.channelType,
          message.externalChatId,
        );

        // info 查找适配器实例
        const configs = this.configs.get(message.channelType) || [];
        const config = configs.find((c) => c.enabled);
        if (!config) {
          aiLogger.warn(
            `[ChannelRegistry] 无可用渠道配置: ${message.channelType}`,
          );
          return;
        }

        const key = this.entryKey(message.channelType, config.accountId);
        const entry = this.adapters.get(key);
        if (!entry) {
          aiLogger.warn(`[ChannelRegistry] 适配器未启动: ${key}`);
          return;
        }

        // info 动态导入 aiRuntime（避免循环依赖）
        const { SystemAiAgent } =
          await import('../../../aiRuntime/agents/SystemAiAgent');
        const agent = SystemAiAgent.getInstance();

        // info 查询绑定的 Agent 配置
        const systemPrompt =
          '你是一个通过消息渠道接入的 AI 助手。请简洁地回答用户问题。';
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- agentService 模块尚不存在，待实现后替换为精确类型
        const tools: any[] = [];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 会话上下文消息类型待 agentService 实现后确定
        let contextMessages: any[] | undefined;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- hooks 类型待 agentService 实现后确定
        let hooks: any | undefined;

        if (config.agentId) {
          try {
            // info agentService 模块尚不存在，待实现后启用 Agent 配置加载
            // 届时恢复以下代码:
            // const { agentService } = await import('../../services/agentService');
            // const agentConfig = await agentService.getAgentConfig(config.agentId);
            // if (agentConfig?.systemPrompt) { systemPrompt = agentConfig.systemPrompt; }
            // if (agentConfig?.tools) { tools = agentConfig.tools; }
            // hooks = SystemAiAgent.buildHooks().runner;
            aiLogger.debug(
              `[ChannelRegistry] Agent 配置加载暂不可用 (agentService 模块未实现): ${config.agentId}`,
            );
          } catch (err) {
            aiLogger.warn(`[ChannelRegistry] 加载 Agent 配置失败: ${err}`);
          }
        }

        // info 创建工具适配器
        const toolAdapter = agent.createToolAdapter(tools);

        // info 调用 streamChat（SystemAiAgent 内部已处理 assembleSystemPrompt）
        const { streamResult, collectResult } = await agent.streamChat(
          systemPrompt,
          text,
          toolAdapter,
          undefined, // signal
          contextMessages, // 历史上下文
          undefined, // runtimeConfigOverride
          tools, // rawTools
          hooks, // hooks
        );

        // info 使用 OutboundChunkCollector 进行流式输出
        const { outboundChunkCollector } =
          await import('./OutboundChunkCollector');

        const initialContent = entry.adapter.capabilities.supportsMarkdown
          ? { type: 'markdown' as const, text: '' }
          : { type: 'text' as const, text: '' };

        await outboundChunkCollector.startStream(
          entry.adapter,
          message.externalChatId,
          initialContent,
        );

        const fullStream = streamResult.fullStream;
        for await (const part of fullStream) {
          if (part.type === 'text-delta') {
            outboundChunkCollector.addChunk(
              message.channelType,
              message.externalChatId,
              { type: 'text-delta', textDelta: part.text },
            );
          }
        }

        await outboundChunkCollector.finishStream(
          message.channelType,
          message.externalChatId,
        );

        void collectResult();
      } catch (err) {
        aiLogger.error('[ChannelRegistry] 入站消息处理失败:', err);

        // info 流式失败时降级为非流式发送错误提示
        try {
          const key = this.entryKey(
            message.channelType,
            message.externalChatId,
          );
          const entry = this.adapters.get(key);
          if (entry) {
            await entry.adapter.send({
              channelType: message.channelType,
              externalChatId: message.externalChatId,
              content: {
                type: 'text',
                text: '抱歉，处理消息时出错了，请稍后重试。',
              },
              isStreaming: false,
            });
          }
        } catch {
          // info 发送错误提示也失败时，静默处理
        }
      }
    });

    const stored =
      store.get<Record<string, ChannelConfig[]>>(CHANNEL_CONFIGS_KEY);
    if (stored) {
      for (const [channelType, configs] of Object.entries(stored) as Array<
        [string, ChannelConfig[]]
      >) {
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
