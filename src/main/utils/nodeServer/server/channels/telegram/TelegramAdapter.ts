import { Telegraf, Context } from 'telegraf';
import { Input } from 'telegraf';
import { ChannelAdapter, type ChannelConfig, type ChannelHealth, type ChannelSendResult, type InboundMessage, type OutboundContent, type OutboundMessage } from '../types';
import { TELEGRAM_CAPABILITY } from '../types';
import { readFilePayload } from '../ChannelFileReplyCore';
import { buildChannelFileReplyTools } from '../channelFileReplyTools';
import { ingestAdapterMessage } from '../ChannelIngressBridge';
import { resolveLocalFakeEndpoint } from '../testChannelEndpoints';

// info Telegram Bot 适配器，继承 ChannelAdapter 抽象基类
export class TelegramAdapter extends ChannelAdapter {
  public readonly channelType = 'telegram';
  public readonly capabilities = TELEGRAM_CAPABILITY;

  // info telegraf 实例
  private bot: Telegraf | null = null;
  // info 渠道配置
  private config: ChannelConfig | null = null;
  // info 最近心跳时间
  private lastHeartbeat: number = Date.now();
  // info polling 是否已停止
  private pollingStopped = false;

  // info 启动 Telegram 适配器，使用 polling 方式
  async start(config: ChannelConfig): Promise<void> {
    this.config = config;
    if (!config.bot_token) {
      throw new Error('Telegram Bot Token is required');
    }
    // info 本地模拟：仅本机 http 端点可覆盖 Bot API Root，生产默认仍为官方地址
    const testApiRoot = resolveLocalFakeEndpoint('YUNA_TEST_TELEGRAM_API_ROOT');
    this.bot = new Telegraf(
      config.bot_token,
      testApiRoot ? { telegram: { apiRoot: testApiRoot } } : undefined,
    );
    this.pollingStopped = false;

    // info 注册文本消息处理器，解析后通过 emitInbound 触发基类处理器
    const accountId = config.accountId;
    this.bot.on('text', async (ctx: Context) => {
      const parsed = await this.parseInbound(ctx);
      if (parsed) {
        await ingestAdapterMessage(this, parsed, accountId);
      }
    });

    // info 注册图片消息处理器
    this.bot.on('photo', async (ctx: Context) => {
      const parsed = await this.parseInbound(ctx);
      if (parsed) {
        await ingestAdapterMessage(this, parsed, accountId);
      }
    });

    // info 注册文件消息处理器
    this.bot.on('document', async (ctx: Context) => {
      const parsed = await this.parseInbound(ctx);
      if (parsed) {
        await ingestAdapterMessage(this, parsed, accountId);
      }
    });

    // info 异步启动 polling
    this.bot.launch().then(() => {
      this.lastHeartbeat = Date.now();
    }).catch(() => {
      // info 启动失败忽略
    });
  }

  // info 停止 Telegram 适配器
  async stop(): Promise<void> {
    if (this.bot) {
      this.pollingStopped = true;
      this.bot.stop();
      this.bot = null;
    }
  }

  // info 将 Telegram message 转为统一 InboundMessage
  async parseInbound(raw: unknown): Promise<InboundMessage | null> {
    const ctx = raw as Context;
    const message = ctx.message;
    if (!message) return null;

    const chat = 'chat' in message ? message.chat : null;
    if (!chat) return null;

    const parts: InboundMessage['parts'] = [];

    // info 解析文本内容
    if ('text' in message && message.text) {
      parts.push({ type: 'text', text: message.text });
    }

    // info 解析图片内容
    if ('photo' in message && message.photo && message.photo.length > 0) {
      const photo = message.photo[message.photo.length - 1];
      try {
        const fileLink = await ctx.telegram.getFileLink(photo.file_id);
        parts.push({ type: 'image', url: fileLink.href, mimeType: 'image/jpeg' });
      } catch {
        // info 获取文件链接失败忽略
      }
    }

    // info 解析文件内容
    if ('document' in message && message.document) {
      try {
        const fileLink = await ctx.telegram.getFileLink(message.document.file_id);
        parts.push({
          type: 'file',
          url: fileLink.href,
          filename: message.document.file_name,
          mimeType: message.document.mime_type,
        });
      } catch {
        // info 获取文件链接失败忽略
      }
    }

    if (parts.length === 0) return null;

    const chatType = String(chat.type);
    const chatKind =
      chatType === 'private'
        ? 'direct'
        : chatType === 'channel'
          ? 'channel'
          : 'group';

    return {
      channelType: 'telegram',
      externalChatId: String(chat.id),
      externalMessageId: String(message.message_id),
      externalUserId: 'from' in message ? String(message.from.id) : 'unknown',
      senderName: 'from' in message ? message.from.first_name : undefined,
      parts,
      receivedAt: Date.now(),
      chatKind,
      rawMetadata: { chat },
    };
  }

  // info 发送消息到 Telegram chat
  async send(message: OutboundMessage): Promise<ChannelSendResult> {
    if (!this.bot) throw new Error('Telegram bot not started');

    const chatId = Number(message.externalChatId);

    // info 文件消息：sendDocument 上传本地文件（≤50MB，telegraf multipart）
    const filePayload = readFilePayload(message.content);
    if (filePayload) {
      const sent = await this.bot.telegram.sendDocument(
        chatId,
        Input.fromLocalFile(filePayload.absPath, filePayload.filename),
        message.replyToMessageId
          ? { reply_parameters: { message_id: Number(message.replyToMessageId) } }
          : undefined,
      );
      return {
        externalMessageId: String(sent.message_id),
        internalMessageId: String(sent.message_id),
        sentAt: Date.now(),
      };
    }

    const text = ('text' in message.content ? message.content.text : '').slice(0, this.capabilities.maxMessageLength);
    const sent = await this.bot.telegram.sendMessage(chatId, text, {
      parse_mode: 'HTML',
      reply_parameters: message.replyToMessageId ? { message_id: Number(message.replyToMessageId) } : undefined,
    });

    return {
      externalMessageId: String(sent.message_id),
      internalMessageId: String(sent.message_id),
      sentAt: Date.now(),
    };
  }

  // info 编辑已发送的消息（流式更新）
  async update(internalMessageId: string, content: OutboundContent): Promise<void> {
    if (!this.bot || !this.config) return;

    try {
      const chatId = Number(this.config.accountId);
      await this.bot.telegram.editMessageText(
        chatId,
        Number(internalMessageId),
        undefined,
        ('text' in content ? content.text : '').slice(0, this.capabilities.maxMessageLength),
        { parse_mode: 'HTML' },
      );
    } catch {
      // info 编辑失败忽略
    }
  }

  // info 构建当前会话 agent 工具集：文件回发工具（转换产物回发场景）
  buildAgentTools(_config: ChannelConfig, message: InboundMessage) {
    return buildChannelFileReplyTools({
      adapter: this,
      externalChatId: message.externalChatId,
      replyToMessageId: message.externalMessageId,
    });
  }

  // info 健康检查
  async healthCheck(): Promise<ChannelHealth> {
    if (!this.bot || this.pollingStopped) {
      return {
        healthy: false,
        detail: 'Bot not running',
        lastHeartbeatAt: this.lastHeartbeat,
      };
    }

    return {
      healthy: true,
      lastHeartbeatAt: this.lastHeartbeat,
    };
  }
}