import type { ModelMessage } from 'ai';
import type {
  ChannelAdapter,
  ChannelConfig,
  ChannelAdapterRegistryEntry,
  ChannelAccountInfo,
  ChannelAccountGroup,
  ChannelListResponse,
  InboundMessage,
} from './types';
import type { AnyAgentTool } from '../../../../utils/ai/tools/_shared/toolTypes';
import type { HooksRunner } from '../../../../utils/aiHelper/aiRuntime/core/hooks';
// info 渠道适配器实现
import { DiscordAdapter } from './discord/DiscordAdapter';
import { TelegramAdapter } from './telegram/TelegramAdapter';
import { FeishuAdapter } from './feishu/FeishuAdapter';
import { WechatAdapter } from './wechat/WechatAdapter';
import { QqAdapter } from './qq/QqAdapter';
import { SlackAdapter } from './slack/SlackAdapter';
import { channelSessionMapper } from './ChannelSessionMapper';
import { CHANNEL_SECURITY_PROMPT } from './constants';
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
    this.registerAdapterFactory('qq', () => new QqAdapter());
    this.registerAdapterFactory('slack', () => new SlackAdapter());

    // info 设置入站处理器 — 将渠道消息路由到 aiRuntime
    this.setInboundHandler(async (message) => {
      let sessionId: string | undefined;

      try {
        // info 提取文本内容
        const text = message.parts
          .filter((p) => p.type === 'text')
          .map((p) => p.text)
          .join('\n');

        // info 处理附件（图片/文件）
        const imageParts = message.parts.filter((p) => p.type === 'image');
        const fileParts = message.parts.filter((p) => p.type === 'file');

        // info 如果有附件，在文本中追加引用
        let textWithAttachments = text;
        if (imageParts.length > 0) {
          textWithAttachments += `\n\n[用户发送了 ${imageParts.length} 张图片]`;
          // info 图片 URL 在 text 中已包含，不再重复
        }
        if (fileParts.length > 0) {
          textWithAttachments += `\n\n[用户发送了 ${fileParts.length} 个文件]`;
          const fileNames = fileParts
            .map((f) => {
              const p = f as { name?: string; url?: string };
              return p.name || p.url || '未知文件';
            })
            .join('\n');
          textWithAttachments += `\n${fileNames}`;
        }

        if (!textWithAttachments.trim()) return;

        // info 解析或创建会话
        sessionId = await channelSessionMapper.resolve(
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

        // info 将 sessionId 持久化关联到渠道记录
        try {
          const { agentChannelService } =
            await import('../../../../data/services/AgentChannelService');
          const channels = await agentChannelService.listChannels({
            type: message.channelType,
          });
          const channel = channels.find(
            (c: { config: Record<string, unknown> }) => {
              return c.config.accountId === config.accountId;
            },
          );
          if (channel) {
            await agentChannelService.updateChannel(channel.id, { sessionId });
          }
        } catch (_err) {
          // info 非关键操作，失败不影响消息处理
        }

        // info 动态导入 aiRuntime（避免循环依赖）
        const { SystemAiAgent } =
          await import('../../../aiRuntime/agents/SystemAiAgent');
        const agent = SystemAiAgent.getInstance();

        // info 查询绑定的 Agent 配置
        let systemPrompt =
          '你是一个通过消息渠道接入的 AI 助手。请简洁地回答用户问题。';

        // 注入渠道安全策略（作为最强防御层）
        systemPrompt = `${systemPrompt}\n\n${CHANNEL_SECURITY_PROMPT}`;

        let tools: AnyAgentTool[] = [];
        let contextMessages: ModelMessage[] | undefined;
        let hooks: HooksRunner | undefined;

        if (config.agentId) {
          try {
            // info 动态加载 Agent 配置
            const { agentService } =
              await import('../../services/agentService');
            const agentConfig = await agentService.getAgentConfig(config.agentId);
            if (agentConfig?.systemPrompt) {
              systemPrompt = `${agentConfig.systemPrompt}\n\n${CHANNEL_SECURITY_PROMPT}`;
            }
            if (agentConfig?.tools) {
              tools = agentConfig.tools;
            }
            hooks = SystemAiAgent.buildHooks().runner;
            aiLogger.debug(
              `[ChannelRegistry] 已加载 Agent 配置: ${config.agentId}`,
            );
          } catch (err) {
            aiLogger.warn(`[ChannelRegistry] 加载 Agent 配置失败: ${err}`);
          }
        }

        // info 确保 Agent 的 MCP 服务器已连接
        // info 非关键操作，失败不影响主流程
        if (config.agentId) {
          try {
            const { agentService: agSvc } =
              await import('../../services/agentService');
            const agentConfig = await agSvc.getAgentConfig(config.agentId);
            if (agentConfig?.mcps && agentConfig.mcps.length > 0) {
              const { channelMcpService } = await import('./ChannelMcpService');
              await channelMcpService.prepareForAgent(agentConfig.mcps);
            }
          } catch {
            // info MCP 准备失败不影响消息处理
          }
        }

        // info 创建工具适配器
        const toolAdapter = agent.createToolAdapter(tools);

        // info 渠道无头权限门（对齐 Async botRuntime readonly_auto 默认策略）：
        // info 无 UI 场景 shell/写类工具按规则引擎与三档策略判定，拒绝路径返回明确文案，
        // info 经 chatOptions 透传至 AiRuntimeCore 最终 ToolSet 包装层（覆盖内置+MCP+自定义工具）
        const { createChannelHeadlessGate } = await import(
          '../../../aiRuntime/ide/chat/channelHeadlessGateCore'
        );
        const { readIdeInteractionSettings } = await import(
          '../../../aiRuntime/ide/chat/ideChatService'
        );
        const headlessToolGate = createChannelHeadlessGate(
          readIdeInteractionSettings(),
        );

        // info 创建 AbortController 并注册会话运行时
        const { agentSessionRuntimeService } =
          await import('../../services/agentSessionRuntimeService');
        const abortController = new AbortController();
        agentSessionRuntimeService.registerSession(sessionId, abortController);

        // info 调用 streamChat（SystemAiAgent 内部已处理 assembleSystemPrompt）
        const { streamResult, collectResult } = await agent.streamChat(
          systemPrompt,
          textWithAttachments,
          toolAdapter,
          abortController.signal, // signal
          contextMessages, // 历史上下文
          undefined, // runtimeConfigOverride
          tools, // rawTools
          hooks, // hooks
          undefined, // permissionMode
          { headlessToolGate }, // chatOptions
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

        const collected = collectResult();
        // info 更新会话活跃时间
        agentSessionRuntimeService.touchSession(sessionId);

        await collected;
      } catch (err) {
        aiLogger.error('[ChannelRegistry] 入站消息处理失败:', err);

        // info 关闭会话运行时
        if (sessionId) {
          const { agentSessionRuntimeService } =
            await import('../../services/agentSessionRuntimeService');
          agentSessionRuntimeService.closeSession(sessionId);
        }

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
