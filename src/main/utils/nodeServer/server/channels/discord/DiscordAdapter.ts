import { Client, GatewayIntentBits, TextChannel, Message } from 'discord.js';
import { ChannelAdapter, type ChannelConfig, type ChannelHealth, type ChannelSendResult, type InboundMessage, type OutboundContent, type OutboundMessage } from '../types';
import { DISCORD_CAPABILITY } from '../types';
import { ingestAdapterMessage } from '../ChannelIngressBridge';

// info Discord Bot 适配器，继承 ChannelAdapter 抽象基类
export class DiscordAdapter extends ChannelAdapter {
  public readonly channelType = 'discord';
  public readonly capabilities = DISCORD_CAPABILITY;

  // info discord.js 客户端实例
  private client: Client | null = null;
  // info 渠道配置
  private config: ChannelConfig | null = null;
  // info 最近心跳时间
  private lastHeartbeat: number = Date.now();

  // info 启动 Discord 适配器，使用 token 登录
  async start(config: ChannelConfig): Promise<void> {
    this.config = config;
    this.client = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
      ],
    });

    // info 注册消息创建事件，解析后通过 emitInbound 触发基类处理器
    this.client.on('messageCreate', async (message: Message) => {
      if (message.author.bot) return;
      const parsed = await this.parseInbound(message);
      if (parsed) {
        await ingestAdapterMessage(this, parsed, config.accountId);
      }
    });

    // info 注册 ready 事件，更新心跳
    this.client.on('ready', () => {
      this.lastHeartbeat = Date.now();
    });

    await this.client.login(config.bot_token);
    this.lastHeartbeat = Date.now();
  }

  // info 停止 Discord 适配器，销毁客户端
  async stop(): Promise<void> {
    if (this.client) {
      this.client.destroy();
      this.client = null;
    }
  }

  // info 将 Discord Message 转为统一 InboundMessage
  async parseInbound(raw: unknown): Promise<InboundMessage | null> {
    const msg = raw as Message;
    if (!msg.content && msg.attachments.size === 0) return null;

    const parts: InboundMessage['parts'] = [];

    if (msg.content) {
      parts.push({ type: 'text', text: msg.content });
    }

    msg.attachments.forEach((attachment) => {
      if (attachment.contentType?.startsWith('image/')) {
        parts.push({ type: 'image', url: attachment.url, mimeType: attachment.contentType || undefined });
      } else {
        parts.push({ type: 'file', url: attachment.url, filename: attachment.name, mimeType: attachment.contentType || undefined });
      }
    });

    return {
      channelType: 'discord',
      externalChatId: msg.channelId,
      externalMessageId: msg.id,
      externalUserId: msg.author.id,
      senderName: msg.author.username,
      parts,
      receivedAt: Date.now(),
      rawMetadata: { guildId: msg.guildId },
    };
  }

  // info 发送消息到 Discord channel
  async send(message: OutboundMessage): Promise<ChannelSendResult> {
    if (!this.client) throw new Error('Discord client not started');

    const channel = await this.client.channels.fetch(message.externalChatId) as TextChannel;
    if (!channel) throw new Error('Channel not found');

    const text = 'text' in message.content ? message.content.text : '';
    const sent = await channel.send({ content: text.slice(0, this.capabilities.maxMessageLength) });

    return {
      externalMessageId: sent.id,
      internalMessageId: sent.id,
      sentAt: Date.now(),
    };
  }

  // info 编辑已发送的消息（流式更新）
  async update(internalMessageId: string, content: OutboundContent): Promise<void> {
    if (!this.client || !this.config) return;

    try {
      const channel = await this.client.channels.fetch(this.config.accountId) as TextChannel;
      if (!channel) return;

      const msg = await channel.messages.fetch(internalMessageId);
      if (msg) {
        const editText = 'text' in content ? content.text : '';
        await msg.edit(editText.slice(0, this.capabilities.maxMessageLength));
      }
    } catch {
      // info 编辑失败忽略
    }
  }

  // info 健康检查
  async healthCheck(): Promise<ChannelHealth> {
    return {
      healthy: this.client?.isReady() ?? false,
      lastHeartbeatAt: this.lastHeartbeat,
    };
  }
}