import * as lark from '@larksuiteoapi/node-sdk';
import { ChannelAdapter, type ChannelConfig, type ChannelHealth, type ChannelSendResult, type InboundMessage, type OutboundContent, type OutboundMessage } from '../types';
import { FEISHU_CAPABILITY } from '../types';

// info 飞书 Bot 适配器，继承 ChannelAdapter 抽象基类
export class FeishuAdapter extends ChannelAdapter {
  public readonly channelType = 'feishu';
  public readonly capabilities = FEISHU_CAPABILITY;

  // info 飞书 SDK 客户端实例
  private client: lark.Client | null = null;
  // info 渠道配置
  private config: ChannelConfig | null = null;
  // info 最近心跳时间
  private lastHeartbeat: number = Date.now();

  // info 启动飞书适配器
  async start(config: ChannelConfig): Promise<void> {
    this.config = config;
    this.client = new lark.Client({
      appId: config.app_id || '',
      appSecret: config.app_secret || '',
    });
    this.lastHeartbeat = Date.now();
  }

  // info 停止飞书适配器
  async stop(): Promise<void> {
    this.client = null;
  }

  // info 将飞书事件转为统一 InboundMessage
  async parseInbound(raw: unknown): Promise<InboundMessage | null> {
    const event = raw as Record<string, unknown>;
    const header = event.header as Record<string, unknown> | undefined;
    const eventData = event.event as Record<string, unknown> | undefined;
    const message = eventData?.message as Record<string, unknown> | undefined;
    const sender = eventData?.sender as Record<string, unknown> | undefined;

    if (!header || !eventData || !message) return null;

    const eventType = header.event_type as string;
    if (eventType !== 'im.message.receive_v1') return null;

    const msgType = message.message_type as string;
    const content = JSON.parse((message.content as string) || '{}');
    const parts: InboundMessage['parts'] = [];

    // info 解析文本消息
    if (msgType === 'text') {
      parts.push({ type: 'text', text: (content.text as string) || '' });
    } else if (msgType === 'post') {
      // info 解析富文本消息
      const postContent = content.content as Array<Array<{ tag: string; text?: string }>>;
      if (postContent) {
        const text = postContent.flat().map(p => p.text || '').join('');
        parts.push({ type: 'text', text });
      }
    }

    if (parts.length === 0) return null;

    const chatKind =
      message.chat_type === 'p2p'
        ? 'direct'
        : message.chat_type === 'group' || message.chat_type === 'topic'
          ? 'group'
          : 'unknown';

    return {
      channelType: 'feishu',
      externalChatId: (message.chat_id as string) || '',
      externalMessageId: (message.message_id as string) || '',
      externalUserId: ((sender?.sender_id as Record<string, unknown> | undefined)?.open_id as string) || 'unknown',
      senderName: ((sender?.sender_id as Record<string, unknown> | undefined)?.open_id as string) || undefined,
      parts,
      receivedAt: Date.now(),
      rawMetadata: event,
      chatKind,
    };
  }

  // info 发送消息到飞书 chat
  async send(message: OutboundMessage): Promise<ChannelSendResult> {
    if (!this.client) throw new Error('Feishu client not started');

    const text = ('text' in message.content ? message.content.text : '').slice(0, this.capabilities.maxMessageLength);
    const result = await this.client.im.message.create({
      params: {
        receive_id_type: 'chat_id',
      },
      data: {
        receive_id: message.externalChatId,
        msg_type: 'text',
        content: JSON.stringify({ text }),
      },
    });

    const messageId = result?.data?.message_id || `${Date.now()}`;

    return {
      externalMessageId: messageId,
      internalMessageId: messageId,
      sentAt: Date.now(),
    };
  }

  // info 飞书不支持流式更新
  async update(_internalMessageId: string, _content: OutboundContent): Promise<void> {
    // info 飞书不支持流式消息更新
  }

  // info 健康检查
  async healthCheck(): Promise<ChannelHealth> {
    return {
      healthy: this.client !== null,
      lastHeartbeatAt: this.lastHeartbeat,
    };
  }
}