import { net } from 'electron';
import WebSocket from 'ws';
import {
  ChannelAdapter,
  type ChannelConfig,
  type ChannelHealth,
  type ChannelSendResult,
  type InboundMessage,
  type OutboundContent,
  type OutboundMessage,
  SLACK_CAPABILITY,
} from '../types';
import { aiLogger } from '../../../../logger';
import { assertLatin1Headers } from '../../../../httpHeaderSafety';
import { toSlackMarkdown } from './slackMarkdown';
import { ingestAdapterMessage } from '../ChannelIngressBridge';

// info Slack API 基础地址
const SLACK_API_BASE = 'https://slack.com/api';
const SLACK_MAX_LENGTH = 4000;

// info 重连策略
const RECONNECT_DELAYS = [1000, 2000, 5000, 10000, 30000, 60000];
const MAX_RECONNECT_ATTEMPTS = 50;

// info Slack 内部类型
type SlackFile = { id: string; name: string; mimetype: string; size: number; url_private: string };

type SlackMessageEvent = {
  type: 'message';
  subtype?: string;
  channel: string;
  user?: string;
  text?: string;
  files?: SlackFile[];
  ts: string;
  channel_type?: string;
};

type SlackSocketEnvelope = {
  envelope_id: string;
  type: 'events_api' | 'slash_commands' | 'interactive' | 'hello' | 'disconnect';
  payload?: {
    event?: SlackMessageEvent;
    command?: string;
    text?: string;
    user_id?: string;
    user_name?: string;
    channel_id?: string;
  };
  retry_attempt?: number;
  retry_reason?: string;
};

// info Slack Bot 适配器，继承 ChannelAdapter 抽象基类
export class SlackAdapter extends ChannelAdapter {
  public readonly channelType = 'slack';
  public readonly capabilities = SLACK_CAPABILITY;

  private ws: WebSocket | null = null;
  private config: ChannelConfig | null = null;
  private botToken = '';
  private appToken = '';
  private allowedChannelIds: string[] = [];

  private botUserId: string | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private shouldStop = false;
  private lastHeartbeat: number = Date.now();

  private readonly userNameCache = new Map<string, string>();

  // info 启动 Slack 适配器
  async start(config: ChannelConfig): Promise<void> {
    this.config = config;
    if (!config.bot_token) throw new Error('Slack Bot Token (xoxb-...) 是必需的');
    if (!config.app_token) throw new Error('Slack App-Level Token (xapp-...) 是必需的');
    this.botToken = config.bot_token;
    this.appToken = config.app_token;
    this.allowedChannelIds = config.allowed_channel_ids ?? [];

    this.shouldStop = false;
    await this.fetchBotUserId();
    await this.startSocketMode();
    aiLogger.info('Slack bot started');
  }

  // info 停止 Slack 适配器
  async stop(): Promise<void> {
    this.shouldStop = true;
    this.cleanup();
    aiLogger.info('Slack bot stopped');
  }

  // info 将 Slack 消息转为统一 InboundMessage
  async parseInbound(raw: unknown): Promise<InboundMessage | null> {
    const event = raw as SlackMessageEvent;
    if (!event || event.type !== 'message') return null;
    if (event.subtype && event.subtype !== 'file_share') return null;
    if (event.user && this.botUserId && event.user === this.botUserId) return null;

    const rawText = event.text ?? '';
    const text = rawText.replace(/<@[A-Z0-9]+>/g, '').trim();
    const parts: InboundMessage['parts'] = [];

    if (text) {
      parts.push({ type: 'text', text });
    }

    if (event.files?.length) {
      for (const file of event.files) {
        if (file.mimetype?.startsWith('image/')) {
          parts.push({ type: 'image', url: file.url_private, mimeType: file.mimetype });
        } else {
          parts.push({ type: 'file', url: file.url_private, filename: file.name, mimeType: file.mimetype });
        }
      }
    }

    if (parts.length === 0) return null;

    return {
      channelType: 'slack',
      externalChatId: event.channel,
      externalMessageId: event.ts,
      externalUserId: event.user ?? '',
      senderName: event.user ? await this.resolveUserName(event.user) : undefined,
      parts,
      receivedAt: Date.now(),
      // info 私有文件下载需要 Bot Token 鉴权
      rawMetadata:
        event.files?.length && this.botToken
          ? { attachmentHeaders: { Authorization: `Bearer ${this.botToken}` } }
          : undefined,
    };
  }

  // info 发送消息到 Slack channel
  async send(message: OutboundMessage): Promise<ChannelSendResult> {
    const text = 'text' in message.content ? message.content.text : '';
    const mrkdwn = toSlackMarkdown(text);
    const chunks = this.splitMessage(mrkdwn, SLACK_MAX_LENGTH);

    let lastResult: ChannelSendResult = {
      externalMessageId: '', internalMessageId: '', sentAt: Date.now(),
    };

    for (let i = 0; i < chunks.length; i++) {
      const data = await this.apiRequest('chat.postMessage', {
        channel: message.externalChatId,
        text: chunks[i],
      }) as { ts?: string };
      if (i === 0) {
        lastResult = {
          externalMessageId: data.ts ?? '',
          internalMessageId: data.ts ?? '',
          sentAt: Date.now(),
        };
      }
      if (i < chunks.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    return lastResult;
  }

  // info 编辑已发送的消息（流式更新）
  async update(internalMessageId: string, content: OutboundContent): Promise<void> {
    if (!this.config) return;
    try {
      const text = 'text' in content ? content.text : '';
      const mrkdwn = toSlackMarkdown(text);
      const clipped = mrkdwn.length > SLACK_MAX_LENGTH
        ? mrkdwn.slice(0, SLACK_MAX_LENGTH - 3) + '...'
        : mrkdwn;
      await this.apiRequest('chat.update', {
        channel: this.config.accountId,
        ts: internalMessageId,
        text: clipped,
      });
    } catch {
      // info 编辑失败忽略
    }
  }

  // info 健康检查
  async healthCheck(): Promise<ChannelHealth> {
    const healthy = this.ws?.readyState === WebSocket.OPEN && !this.shouldStop;
    return {
      healthy,
      detail: healthy ? undefined : 'WebSocket not connected',
      lastHeartbeatAt: this.lastHeartbeat,
    };
  }

  // ─── 内部方法 ────────────────────────────────────────────────

  private async fetchBotUserId(): Promise<void> {
    try {
      const data = await this.apiRequest('auth.test', {}) as { user_id?: string };
      this.botUserId = data.user_id ?? null;
      aiLogger.info('Slack bot identity resolved', { botUserId: this.botUserId });
    } catch (error) {
      aiLogger.warn('Failed to resolve bot user ID', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async getSocketModeUrl(): Promise<string> {
    // info 发送前兜底：凭据含非 Latin-1 字符时抛可捕获 Error，而非让底层抛 ByteString 掀翻主进程
    const headers = {
      Authorization: `Bearer ${this.appToken}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    assertLatin1Headers(headers, 'Slack 凭据非法');
    const response = await net.fetch(`${SLACK_API_BASE}/apps.connections.open`, {
      method: 'POST',
      headers,
    });

    if (!response.ok) {
      throw new Error(`Socket Mode 连接失败: HTTP ${response.status}`);
    }

    const data = (await response.json()) as { ok: boolean; url?: string; error?: string };
    if (!data.ok || !data.url) {
      throw new Error(`Socket Mode 连接失败: ${data.error ?? 'no URL returned'}`);
    }
    return data.url;
  }

  private async startSocketMode(): Promise<void> {
    if (this.shouldStop) return;

    try {
      this.cleanup();
      const wsUrl = await this.getSocketModeUrl();
      aiLogger.info('Connecting to Slack Socket Mode');

      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.on('open', () => {
        aiLogger.info('Slack WebSocket connected');
        this.pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.ping();
        }, 30_000);
      });

      ws.on('message', (data: Buffer) => {
        this.handleSocketMessage(data).catch((err) => {
          aiLogger.error('处理 Socket Mode 消息失败', {
            error: err instanceof Error ? err.message : String(err),
          });
        });
      });

      ws.on('close', (code, reason) => {
        this.lastHeartbeat = Date.now();
        aiLogger.warn(`WebSocket 关闭 (code=${code}, reason=${reason.toString()})`);
        this.scheduleReconnect();
      });

      ws.on('error', (err) => {
        aiLogger.error('Slack WebSocket 错误', { error: err.message });
      });
    } catch (error) {
      aiLogger.error('启动 Slack Socket Mode 失败', {
        error: error instanceof Error ? error.message : String(error),
      });
      this.scheduleReconnect();
    }
  }

  private async handleSocketMessage(data: Buffer): Promise<void> {
    let envelope: SlackSocketEnvelope;
    try {
      envelope = JSON.parse(data.toString());
    } catch {
      return;
    }

    // info 立即确认 envelope（Slack 要求在 3 秒内 ACK）
    if (envelope.envelope_id) {
      this.sendWs({ envelope_id: envelope.envelope_id });
    }

    switch (envelope.type) {
      case 'hello':
        this.reconnectAttempts = 0;
        this.lastHeartbeat = Date.now();
        aiLogger.info('Slack Socket Mode hello received');
        break;
      case 'disconnect':
        aiLogger.info('Slack requested disconnect, will reconnect');
        this.ws?.close(1000, 'Server requested disconnect');
        break;
      case 'events_api':
        if (envelope.payload?.event) {
          await this.handleEvent(envelope.payload.event);
        }
        break;
    }
  }

  private async handleEvent(event: SlackMessageEvent): Promise<void> {
    if (event.type !== 'message') return;
    if (event.subtype && event.subtype !== 'file_share') return;
    if (event.user && this.botUserId && event.user === this.botUserId) return;

    const chatId = event.channel;
    if (!this.isAllowed(chatId)) return;

    // info 添加 👀 反应确认收到
    await this.addReaction(chatId, event.ts);

    const parsed = await this.parseInbound(event);
    if (parsed) {
      await ingestAdapterMessage(this, parsed, this.config?.accountId ?? '');
    }
  }

  private async addReaction(chatId: string, ts: string): Promise<void> {
    try {
      await this.apiRequest('reactions.add', { channel: chatId, name: 'eyes', timestamp: ts });
    } catch {
      // info 最佳尝试，失败不影响消息处理
    }
  }

  private isAllowed(chatId: string): boolean {
    if (this.allowedChannelIds.length === 0) return true;
    return this.allowedChannelIds.includes(chatId);
  }

  private async resolveUserName(userId: string): Promise<string> {
    if (!userId) return '';
    const cached = this.userNameCache.get(userId);
    if (cached) return cached;

    try {
      const data = await this.apiRequest('users.info', { user: userId }) as {
        user?: { real_name?: string; name?: string };
      };
      const name = data.user?.real_name || data.user?.name || userId;
      this.userNameCache.set(userId, name);
      return name;
    } catch {
      return userId;
    }
  }

  private async apiRequest(method: string, body: Record<string, unknown>): Promise<unknown> {
    // info 发送前兜底：同上，确保请求头全部 Latin-1 安全
    const headers = {
      Authorization: `Bearer ${this.botToken}`,
      'Content-Type': 'application/json; charset=utf-8',
    };
    assertLatin1Headers(headers, 'Slack 凭据非法');
    const response = await net.fetch(`${SLACK_API_BASE}/${method}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(`Slack API 错误 ${method}: HTTP ${response.status} - ${errorText}`);
    }

    const data = (await response.json()) as { ok: boolean; error?: string };
    if (!data.ok) {
      throw new Error(`Slack API 错误 ${method}: ${data.error ?? 'unknown error'}`);
    }
    return data;
  }

  private sendWs(payload: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private splitMessage(text: string, maxLength: number): string[] {
    if (text.length <= maxLength) return [text];
    const chunks: string[] = [];
    let start = 0;
    while (start < text.length) {
      let end = Math.min(start + maxLength, text.length);
      if (end < text.length) {
        while (end > start && (text.charCodeAt(end - 1) & 0xFC00) === 0xDC00) end--;
      }
      chunks.push(text.slice(start, end));
      start = end;
    }
    return chunks;
  }

  private cleanup(): void {
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) this.ws.close();
      this.ws = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.shouldStop) return;
    if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      aiLogger.error('达到最大重连次数，放弃重连');
      return;
    }

    const delay = RECONNECT_DELAYS[Math.min(this.reconnectAttempts, RECONNECT_DELAYS.length - 1)];
    this.reconnectAttempts++;
    aiLogger.info(`计划 ${delay}ms 后重连 (第 ${this.reconnectAttempts} 次)`);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.shouldStop) {
        this.startSocketMode().catch((err) => {
          aiLogger.error('重连失败', { error: err instanceof Error ? err.message : String(err) });
        });
      }
    }, delay);
  }
}