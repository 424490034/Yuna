import { createHash } from 'crypto';
import { ChannelAdapter, type ChannelConfig, type ChannelHealth, type ChannelSendResult, type InboundMessage, type OutboundContent, type OutboundMessage } from '../types';
import { WECHAT_CAPABILITY } from '../types';

// info 简单的 XML 解析函数，提取指定标签内容（支持 CDATA）
function extractXmlTag(xml: string, tag: string): string {
  const regex = new RegExp(`<${tag}><!\\[CDATA\\[(.*?)\\]\\]></${tag}>|<${tag}>(.*?)</${tag}>`, 's');
  const match = xml.match(regex);
  return match ? (match[1] || match[2] || '') : '';
}

// info 微信适配器，继承 ChannelAdapter 抽象基类
export class WechatAdapter extends ChannelAdapter {
  public readonly channelType = 'wechat';
  public readonly capabilities = WECHAT_CAPABILITY;

  // info 渠道配置
  private config: ChannelConfig | null = null;
  // info 最近心跳时间
  private lastHeartbeat: number = Date.now();
  // info access_token 缓存
  private accessToken: string | null = null;
  // info access_token 过期时间
  private accessTokenExpiresAt: number = 0;

  // info 启动微信适配器
  async start(config: ChannelConfig): Promise<void> {
    this.config = config;
    this.lastHeartbeat = Date.now();
  }

  // info 停止微信适配器
  async stop(): Promise<void> {
    this.config = null;
    this.accessToken = null;
  }

  // info 验证微信签名
  verifySignature(timestamp: string, nonce: string, signature: string): boolean {
    if (!this.config?.verification_token) return false;
    const arr = [this.config.verification_token, timestamp, nonce].sort();
    const str = arr.join('');
    const hash = createHash('sha1').update(str).digest('hex');
    return hash === signature;
  }

  // info 将微信 XML 消息转为统一 InboundMessage
  async parseInbound(raw: unknown): Promise<InboundMessage | null> {
    const xmlBody = typeof raw === 'string' ? raw : JSON.stringify(raw);

    const msgType = extractXmlTag(xmlBody, 'MsgType');
    if (msgType !== 'text') return null;

    const content = extractXmlTag(xmlBody, 'Content');
    const fromUser = extractXmlTag(xmlBody, 'FromUserName');
    const toUser = extractXmlTag(xmlBody, 'ToUserName');
    const msgId = extractXmlTag(xmlBody, 'MsgId');

    if (!content || !fromUser) return null;

    return {
      channelType: 'wechat',
      externalChatId: fromUser,
      externalMessageId: msgId || `${Date.now()}`,
      externalUserId: fromUser,
      parts: [{ type: 'text', text: content }],
      receivedAt: Date.now(),
      rawMetadata: { toUser },
    };
  }

  // info 获取微信 access_token（带缓存）
  private async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt) {
      return this.accessToken;
    }

    if (!this.config?.app_id || !this.config?.app_secret) {
      throw new Error('微信 app_id 或 app_secret 未配置');
    }

    const url = `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${this.config.app_id}&secret=${this.config.app_secret}`;
    const response = await fetch(url);
    const data = await response.json() as { access_token?: string; expires_in?: number };

    if (!data.access_token) {
      throw new Error('获取微信 access_token 失败');
    }

    this.accessToken = data.access_token;
    this.accessTokenExpiresAt = Date.now() + (data.expires_in || 7200) * 1000 - 60000;
    return this.accessToken;
  }

  // info 发送客服消息到微信用户
  async send(message: OutboundMessage): Promise<ChannelSendResult> {
    if (!this.config) throw new Error('微信适配器未启动');

    const text = ('text' in message.content ? message.content.text : '').slice(0, this.capabilities.maxMessageLength);
    const accessToken = await this.getAccessToken();

    const url = `https://api.weixin.qq.com/cgi-bin/message/custom/send?access_token=${accessToken}`;
    const body = JSON.stringify({
      touser: message.externalChatId,
      msgtype: 'text',
      text: { content: text },
    });

    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });

    const internalId = `wx-${Date.now()}`;

    return {
      externalMessageId: internalId,
      internalMessageId: internalId,
      sentAt: Date.now(),
    };
  }

  // info 微信不支持流式更新
  async update(_internalMessageId: string, _content: OutboundContent): Promise<void> {
    // info 微信不支持流式消息更新
  }

  // info 健康检查
  async healthCheck(): Promise<ChannelHealth> {
    return {
      healthy: this.config !== null,
      lastHeartbeatAt: this.lastHeartbeat,
    };
  }
}