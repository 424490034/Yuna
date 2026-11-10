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
  QQ_CAPABILITY,
 } from '../types';
import { readFilePayload } from '../ChannelFileReplyCore';
import { buildChannelFileReplyTools } from '../channelFileReplyTools';
import { aiLogger } from '../../../../logger';
import { assertLatin1Headers } from '../../../../httpHeaderSafety';
import { ingestAdapterMessage } from '../ChannelIngressBridge';
import { splitQqMessage } from './qqMessageSplit';
import { maskQqId } from './onebot/onebotSecurityCore';

// info QQ Bot WebSocket 操作码
const OP_DISPATCH = 0;
const OP_HEARTBEAT = 1;
const OP_IDENTIFY = 2;
const OP_RESUME = 6;
const OP_RECONNECT = 7;
const OP_INVALID_SESSION = 9;
const OP_HELLO = 10;
const OP_HEARTBEAT_ACK = 11;

// info 事件 Intent 标志
const INTENTS = {
  PUBLIC_GUILD_MESSAGES: 1 << 30,
  DIRECT_MESSAGE: 1 << 12,
  GROUP_AND_C2C: 1 << 25,
};

// info QQ API 基础地址
const QQ_API_BASE = 'https://api.sgroup.qq.com';

// info 被动回复窗口 TTL（毫秒）
const QQ_PASSIVE_REPLY_TTL: Record<string, number> = {
  c2c: 60 * 60 * 1000,
  group: 5 * 60 * 1000,
  channel: 5 * 60 * 1000,
  dm: 5 * 60 * 1000,
};
const QQ_PASSIVE_REPLY_TTL_DEFAULT = 5 * 60 * 1000;
const QQ_MAX_PASSIVE_REPLIES = 5;
const QQ_MAX_PASSIVE_ENTRIES = 1000;

// info 重连策略
const RECONNECT_DELAYS = [1000, 2000, 5000, 10000, 30000, 60000];
const MAX_RECONNECT_ATTEMPTS = 100;
const STABLE_CONNECTION_THRESHOLD = 30_000;
const MAX_RAPID_DISCONNECTS = 3;

// info 内部类型
type QqTokenCache = { accessToken: string; expiresAt: number };
type QqAttachment = { content_type?: string; filename?: string; height?: number; width?: number; size?: number; url: string };
type QqMessage = {
  id: string;
  author: { id: string; user_openid?: string; member_openid?: string; username?: string };
  content: string;
  timestamp: string;
  channel_id?: string;
  guild_id?: string;
  group_id?: string;
  group_openid?: string;
  attachments?: QqAttachment[];
};
type PassiveReplyEntry = { chatId: string; receivedAt: number; seq: number };

// info 日志前缀
const LOG_PREFIX = '[QqAdapter]';

// info QQ 访问档位：open 全放行 / allowlist 走白名单（空=全拒）/ disabled 全拒
export type QqAccessMode = 'open' | 'allowlist' | 'disabled';

// info QQ 会话类型对应的访问策略（c2c 私聊 / group 群聊）
export type QqAccessPolicy = { c2c: QqAccessMode; group: QqAccessMode };

// info 合法档位集合
const QQ_ACCESS_MODES = new Set<string>(['open', 'allowlist', 'disabled']);

// info 归一档位：非法或缺失回落 allowlist（失败关闭，兼容既有空=全拒语义）
export function normalizeQqAccessMode(value: unknown): QqAccessMode {
  return typeof value === 'string' && QQ_ACCESS_MODES.has(value)
    ? (value as QqAccessMode)
    : 'allowlist';
}

// info 从 custom.qq_access 解析访问策略（缺省沿用历史语义 open/open，仅显式写入时启用三档）
export function parseQqAccessPolicy(custom?: Record<string, string>): QqAccessPolicy {
  const raw = custom?.qq_access;
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { c2c: 'open', group: 'open' };
  }
  let parsed: Record<string, unknown>;
  try {
    const value = JSON.parse(raw) as unknown;
    parsed = value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    // info JSON 损坏时回落 allowlist，避免误放行
    return { c2c: 'allowlist', group: 'allowlist' };
  }
  return {
    c2c: normalizeQqAccessMode(parsed.c2c),
    group: normalizeQqAccessMode(parsed.group),
  };
}

// info 从 custom.bot_meta 解析用户白名单（面板「允许用户」）
export function parseBotMetaUserIds(custom?: Record<string, string>): string[] {
  const raw = custom?.bot_meta;
  if (typeof raw !== 'string' || raw.trim() === '') {
    return [];
  }
  try {
    const meta = JSON.parse(raw) as Record<string, unknown>;
    const ids = meta.allowed_user_ids;
    return Array.isArray(ids)
      ? ids.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
      : [];
  } catch {
    return [];
  }
}

// info 单条消息放行判定：open 放行、disabled 拒绝、allowlist 命中会话/裸 id/用户白名单才放行
export function isQqAccessAllowed(input: {
  /** 当前会话类型档位 */
  mode: QqAccessMode;
  /** 合并后的白名单（会话 id + 用户 id） */
  allowedIds: string[];
  /** 带前缀会话 id（c2c:xxx / group:xxx） */
  chatId: string;
  /** 平台原始 id（user_openid / group_openid） */
  rawId?: string;
  /** 外部用户 id（白名单用户维度） */
  userId?: string;
}): boolean {
  if (input.mode === 'open') {
    return true;
  }
  if (input.mode === 'disabled') {
    return false;
  }
  const ids = input.allowedIds.filter((id) => id !== '');
  if (ids.length === 0) {
    return false;
  }
  const candidates = [input.chatId, input.rawId, input.userId];
  return candidates.some((id) => id !== undefined && id !== '' && ids.includes(id));
}


// info QQ Bot 适配器，继承 ChannelAdapter 抽象基类
export class QqAdapter extends ChannelAdapter {
  public readonly channelType = 'qq';
  public readonly capabilities = QQ_CAPABILITY;

  private ws: WebSocket | null = null;
  private config: ChannelConfig | null = null;
  private appId = '';
  private clientSecret = '';
  private allowedChatIds: string[] = [];
  private allowedUserIds: string[] = [];
  private accessPolicy: QqAccessPolicy = { c2c: 'allowlist', group: 'allowlist' };

  private tokenCache: QqTokenCache | null = null;
  private sessionId: string | null = null;
  private lastSeq: number | null = null;
  private heartbeatInterval: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private rapidDisconnects = 0;
  private connectedAt = 0;
  private isConnecting = false;
  private shouldStop = false;
  private lastHeartbeat: number = Date.now();

  private readonly passiveReplies = new Map<string, PassiveReplyEntry>();

  // info 启动 QQ 适配器
  async start(config: ChannelConfig): Promise<void> {
    this.config = config;
    if (!config.app_id || !config.client_secret) {
      throw new Error('QQ Bot AppID 和 ClientSecret 是必需的');
    }
    // info 凭据会作为 HTTP 头发送，含非 Latin-1 字符时底层会在 Headers.set 抛
    // info ByteString TypeError；该抛出位于同步构造路径且冒泡为未捕获异常，
    // info 因此在启动入口就拦下，改为可被调用方捕获的普通 Error
    assertLatin1Headers(
      { 'X-Union-Appid': config.app_id, Authorization: `QQBot ${config.client_secret}` },
      'QQ 渠道凭据非法',
    );
    this.appId = config.app_id;
    this.clientSecret = config.client_secret;
    this.allowedChatIds = config.allowed_chat_ids ?? [];
    // info 三档访问策略与用户白名单由面板写入 custom（qq_access / bot_meta）
    this.accessPolicy = parseQqAccessPolicy(config.custom);
    this.allowedUserIds = parseBotMetaUserIds(config.custom);

    this.shouldStop = false;
    await this.startGateway();
    aiLogger.info(`${LOG_PREFIX} QQ bot started`);
  }

  // info 停止 QQ 适配器
  async stop(): Promise<void> {
    this.shouldStop = true;
    this.cleanup();
    aiLogger.info(`${LOG_PREFIX} QQ bot stopped`);
  }

  // info 将 QQ 消息转为统一 InboundMessage
  async parseInbound(raw: unknown): Promise<InboundMessage | null> {
    const msg = raw as QqMessage;
    if (!msg || !msg.id) return null;

    const parts: InboundMessage['parts'] = [];
    const text = this.parseContent(msg.content);
    if (text) {
      parts.push({ type: 'text', text });
    }

    if (msg.attachments?.length) {
      for (const att of msg.attachments) {
        const url = att.url.startsWith('http') ? att.url : `https://${att.url}`;
        if (att.content_type?.startsWith('image/')) {
          parts.push({ type: 'image', url, mimeType: att.content_type });
        } else {
          parts.push({ type: 'file', url, filename: att.filename, mimeType: att.content_type });
        }
      }
    }

    if (parts.length === 0) return null;

    let chatId = '';
    let userId = '';
    let chatKind: InboundMessage['chatKind'] = 'unknown';

    if (msg.group_openid) {
      chatId = `group:${msg.group_openid}`;
      userId = msg.author.member_openid ?? msg.author.id;
      chatKind = 'group';
    } else if (msg.author.user_openid) {
      chatId = `c2c:${msg.author.user_openid}`;
      userId = msg.author.user_openid;
      chatKind = 'direct';
    } else if (msg.channel_id) {
      chatId = `channel:${msg.channel_id}`;
      userId = msg.author.id;
      chatKind = 'channel';
    } else if (msg.guild_id) {
      chatId = `dm:${msg.guild_id}`;
      userId = msg.author.id;
      chatKind = 'direct';
    } else {
      return null;
    }

    this.recordInbound(chatId, msg.id);

    return {
      channelType: 'qq',
      externalChatId: chatId,
      externalMessageId: msg.id,
      externalUserId: userId,
      senderName: msg.author.username ?? undefined,
      parts,
      receivedAt: Date.now(),
      chatKind,
    };
  }

  // info 发送消息到 QQ chat
  async send(message: OutboundMessage): Promise<ChannelSendResult> {
    // info 文件消息：QQ 官方 bot 富媒体接口需审核白名单，降级为文件路径提示文本
    const filePayload = readFilePayload(message.content);
    if (filePayload) {
      const filename = filePayload.filename ?? filePayload.absPath.slice(filePayload.absPath.lastIndexOf('\\') + 1).slice(filePayload.absPath.lastIndexOf('/') + 1);
      const notice = `[文件回发降级] QQ 官方 Bot 富媒体接口暂不可用，文件已保存：${filePayload.absPath}（${filename}）`;
      aiLogger.warn(`${LOG_PREFIX} 文件消息降级为文本提示（chatId=${message.externalChatId}）`);
      return this.send({ ...message, content: { type: 'text', text: notice } });
    }
    const text = 'text' in message.content ? message.content.text : '';
    // info 结构感知切分：代码块整块不切断，表格按行切，硬切兜底
    const chunks = splitQqMessage(text, this.capabilities.maxMessageLength);
    if (chunks.length === 0) {
      // info 上游已挡空文本，此处兜底告警，不抛错
      aiLogger.warn(`${LOG_PREFIX} 出站文本为空，跳过发送（chatId=${message.externalChatId}）`);
      return { externalMessageId: '', internalMessageId: '', sentAt: Date.now() };
    }
    const replyToMsgId = message.replyToMessageId;

    let lastResult: ChannelSendResult = {
      externalMessageId: '', internalMessageId: '', sentAt: Date.now(),
    };

    for (let i = 0; i < chunks.length; i++) {
      const result = await this.sendToChat(message.externalChatId, chunks[i], i === 0 ? replyToMsgId : undefined);
      if (i === 0) lastResult = result;
      if (i < chunks.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    return lastResult;
  }

  // info 编辑已发送的消息（QQ 不支持编辑消息）
  async update(_internalMessageId: string, _content: OutboundContent): Promise<void> {
    aiLogger.warn(`${LOG_PREFIX} QQ Bot does not support message editing`);
  }

  // info 构建当前会话 agent 工具集：文件回发工具（发送时经 send 降级为路径提示）
  buildAgentTools(_config: ChannelConfig, message: InboundMessage) {
    return buildChannelFileReplyTools({
      adapter: this,
      externalChatId: message.externalChatId,
      replyToMessageId: message.externalMessageId,
    });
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

  private async getAccessToken(): Promise<string> {
    if (this.tokenCache && Date.now() < this.tokenCache.expiresAt - 60000) {
      return this.tokenCache.accessToken;
    }

    const response = await net.fetch('https://bots.qq.com/app/getAppAccessToken', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId: this.appId, clientSecret: this.clientSecret }),
    });

    if (!response.ok) {
      throw new Error(`获取 QQ Access Token 失败: HTTP ${response.status}`);
    }

    const data = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token || !data.expires_in) {
      throw new Error(`QQ Token 响应无效: ${JSON.stringify(data)}`);
    }

    this.tokenCache = {
      accessToken: data.access_token,
      expiresAt: Date.now() + data.expires_in * 1000,
    };
    return data.access_token;
  }

  private async apiRequest(endpoint: string, options?: { method?: string; body?: Record<string, unknown> }): Promise<Response> {
    const token = await this.getAccessToken();
    // info 发送前兜底：确保请求头全部 Latin-1 安全，非法时抛可捕获 Error 而非掀翻主进程
    const headers = {
      Authorization: `QQBot ${token}`,
      'Content-Type': 'application/json',
      'X-Union-Appid': this.appId,
    };
    assertLatin1Headers(headers, 'QQ API 请求头非法');
    const response = await net.fetch(endpoint, {
      method: options?.method ?? 'GET',
      headers,
      ...(options?.body ? { body: JSON.stringify(options.body) } : {}),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(`QQ API 请求失败 ${endpoint}: HTTP ${response.status} - ${errorText}`);
    }
    return response;
  }

  private async getGatewayUrl(): Promise<string> {
    const response = await this.apiRequest(`${QQ_API_BASE}/gateway`);
    const data = (await response.json()) as { url: string };
    return data.url;
  }

  private async startGateway(): Promise<void> {
    if (this.isConnecting || this.shouldStop) return;
    this.isConnecting = true;

    try {
      this.cleanup();
      const gatewayUrl = await this.getGatewayUrl();
      aiLogger.info(`${LOG_PREFIX} 连接 QQ gateway`, { url: gatewayUrl });

      const ws = new WebSocket(gatewayUrl);
      this.ws = ws;

      ws.on('open', () => aiLogger.info('QQ WebSocket 已连接'));

      ws.on('message', (data: Buffer) => {
        this.handleWsMessage(data).catch((err) => {
          aiLogger.error('处理 WS 消息失败', { error: err instanceof Error ? err.message : String(err) });
        });
      });

      ws.on('close', (code, reason) => {
        this.lastHeartbeat = Date.now();
        aiLogger.warn(`WebSocket 关闭 (code=${code}, reason=${reason.toString()})`);
        this.scheduleReconnect();
      });

      ws.on('error', (err) => {
        aiLogger.error('QQ WebSocket 错误', { error: err.message });
      });
    } catch (error) {
      aiLogger.error('启动 QQ gateway 失败', {
        error: error instanceof Error ? error.message : String(error),
      });
      this.scheduleReconnect();
    } finally {
      this.isConnecting = false;
    }
  }

  private async handleWsMessage(data: Buffer): Promise<void> {
    let payload: { op: number; d?: unknown; s?: number; t?: string };
    try {
      payload = JSON.parse(data.toString());
    } catch {
      aiLogger.warn('QQ WebSocket 收到无效 JSON');
      return;
    }

    if (payload.s !== undefined && payload.s !== null) {
      this.lastSeq = payload.s;
    }

    switch (payload.op) {
      case OP_HELLO:
        await this.handleHello(payload.d as { heartbeat_interval: number });
        break;
      case OP_DISPATCH:
        if (payload.t) await this.handleDispatch(payload.t, payload.d);
        break;
      case OP_HEARTBEAT_ACK:
        this.lastHeartbeat = Date.now();
        break;
      case OP_RECONNECT:
        aiLogger.info('QQ gateway 请求重连');
        this.scheduleReconnect();
        break;
      case OP_INVALID_SESSION:
        aiLogger.warn('QQ session 无效');
        this.sessionId = null;
        this.lastSeq = null;
        this.scheduleReconnect();
        break;
    }
  }

  private async handleHello(data: { heartbeat_interval: number }): Promise<void> {
    this.heartbeatInterval = setInterval(() => {
      this.sendHeartbeat();
    }, data.heartbeat_interval);

    if (this.sessionId && this.lastSeq !== null) {
      await this.sendResume();
    } else {
      await this.sendIdentify();
    }
  }

  private async sendIdentify(): Promise<void> {
    const token = await this.getAccessToken();
    const intents = INTENTS.PUBLIC_GUILD_MESSAGES | INTENTS.DIRECT_MESSAGE | INTENTS.GROUP_AND_C2C;
    this.sendWs({ op: OP_IDENTIFY, d: { token: `QQBot ${token}`, intents, shard: [0, 1] } });
  }

  private async sendResume(): Promise<void> {
    const token = await this.getAccessToken();
    this.sendWs({ op: OP_RESUME, d: { token: `QQBot ${token}`, session_id: this.sessionId, seq: this.lastSeq } });
  }

  private sendHeartbeat(): void {
    this.sendWs({ op: OP_HEARTBEAT, d: this.lastSeq });
  }

  private sendWs(payload: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private async handleDispatch(eventType: string, data: unknown): Promise<void> {
    switch (eventType) {
      case 'READY': {
        const readyData = data as { session_id: string; user: { id: string; username: string } };
        this.sessionId = readyData.session_id;
        this.reconnectAttempts = 0;
        this.rapidDisconnects = 0;
        this.connectedAt = Date.now();
        this.lastHeartbeat = Date.now();
        aiLogger.info(`QQ Bot 就绪 (user: ${readyData.user.username})`);
        break;
      }
      case 'RESUMED':
        this.connectedAt = Date.now();
        this.lastHeartbeat = Date.now();
        aiLogger.info('QQ session 已恢复');
        break;
      case 'C2C_MESSAGE_CREATE':
        await this.handleC2CMessage(data as QqMessage);
        break;
      case 'GROUP_AT_MESSAGE_CREATE':
        await this.handleGroupMessage(data as QqMessage);
        break;
      case 'AT_MESSAGE_CREATE':
        await this.handleGuildMessage(data as QqMessage);
        break;
      case 'DIRECT_MESSAGE_CREATE':
        await this.handleDirectMessage(data as QqMessage);
        break;
    }
  }

  private async handleC2CMessage(msg: QqMessage): Promise<void> {
    const chatId = `c2c:${msg.author.user_openid}`;
    // info c2c 消息按 c2c 档位判定（open 放行 / allowlist 白名单 / disabled 全拒）
    if (!this.isAccessAllowed('c2c', chatId, msg.author.user_openid, msg.author.user_openid)) {
      aiLogger.info(
        `${LOG_PREFIX} c2c 访问被拒绝（chatId=${maskQqId(chatId)} userId=${maskQqId(msg.author.user_openid ?? '')}）`,
      );
      return;
    }
    const parsed = await this.parseInbound(msg);
    if (parsed) await ingestAdapterMessage(this, parsed, this.config?.accountId ?? '');
  }

  private async handleGroupMessage(msg: QqMessage): Promise<void> {
    const chatId = `group:${msg.group_openid}`;
    // info group 消息按 group 档位判定，用户维度取群成员 openid
    if (
      !this.isAccessAllowed(
        'group',
        chatId,
        msg.group_openid,
        msg.author.member_openid ?? msg.author.id
      )
    ) {
      const userId = msg.author.member_openid ?? msg.author.id;
      aiLogger.info(
        `${LOG_PREFIX} group 访问被拒绝（chatId=${maskQqId(chatId)} userId=${maskQqId(userId)}）`,
      );
      return;
    }
    const parsed = await this.parseInbound(msg);
    if (parsed) await ingestAdapterMessage(this, parsed, this.config?.accountId ?? '');
  }

  private async handleGuildMessage(msg: QqMessage): Promise<void> {
    const chatId = `channel:${msg.channel_id}`;
    if (!this.isAllowed(chatId, msg.channel_id)) return;
    const parsed = await this.parseInbound(msg);
    if (parsed) await ingestAdapterMessage(this, parsed, this.config?.accountId ?? '');
  }

  private async handleDirectMessage(msg: QqMessage): Promise<void> {
    const chatId = `dm:${msg.guild_id}`;
    if (!this.isAllowed(chatId, msg.guild_id)) return;
    const parsed = await this.parseInbound(msg);
    if (parsed) await ingestAdapterMessage(this, parsed, this.config?.accountId ?? '');
  }

  private recordInbound(chatId: string, msgId: string): void {
    this.passiveReplies.set(`${chatId}:${msgId}`, { chatId, receivedAt: Date.now(), seq: 0 });
    while (this.passiveReplies.size > QQ_MAX_PASSIVE_ENTRIES) {
      const oldest = this.passiveReplies.keys().next().value;
      if (oldest === undefined) break;
      this.passiveReplies.delete(oldest);
    }
  }

  // info 三档访问判定：会话 id 与用户白名单合并去重后交给纯函数
  private isAccessAllowed(
    kind: 'c2c' | 'group',
    chatId: string,
    rawId?: string,
    userId?: string
  ): boolean {
    return isQqAccessAllowed({
      mode: this.accessPolicy[kind],
      allowedIds: [...this.allowedChatIds, ...this.allowedUserIds],
      chatId,
      rawId,
      userId,
    });
  }

  private isAllowed(chatId: string, rawId?: string): boolean {
    if (this.allowedChatIds.length === 0) return true;
    return this.allowedChatIds.includes(chatId) || (rawId !== undefined && this.allowedChatIds.includes(rawId));
  }

  private parseContent(content: string): string {
    return content.replace(/<@!\d+>/g, '').trim();
  }

  private async sendToChat(chatId: string, text: string, replyToMsgId?: string): Promise<ChannelSendResult> {
    const [type, id] = chatId.split(':');
    let endpoint: string;
    const body: Record<string, unknown> = { markdown: { content: text }, msg_type: 2 };

    switch (type) {
      case 'c2c': endpoint = `${QQ_API_BASE}/v2/users/${id}/messages`; break;
      case 'group': endpoint = `${QQ_API_BASE}/v2/groups/${id}/messages`; break;
      case 'channel': endpoint = `${QQ_API_BASE}/channels/${id}/messages`; break;
      case 'dm': endpoint = `${QQ_API_BASE}/dms/${id}/messages`; break;
      default: throw new Error(`未知的聊天类型: ${type}`);
    }

    if (replyToMsgId) {
      const seq = this.nextPassiveSeq(chatId, type, replyToMsgId);
      if (seq !== undefined) {
        body.msg_id = replyToMsgId;
        if (type === 'group' || type === 'c2c') body.msg_seq = seq;
      }
    }

    const response = await this.apiRequest(endpoint, { method: 'POST', body });
    const result = (await response.json()) as { id?: string };
    return { externalMessageId: result.id ?? '', internalMessageId: result.id ?? '', sentAt: Date.now() };
  }

  // info 按 msg_id 精确查找被动回复窗口并分配 seq；窗口失效时降级为普通发送
  private nextPassiveSeq(chatId: string, type: string, msgId: string): number | undefined {
    const key = `${chatId}:${msgId}`;
    const entry = this.passiveReplies.get(key);
    if (!entry) {
      // info 无入站记录（窗口未建立或已被清理）：不带 msg_id/msg_seq 普通发送
      aiLogger.warn('QQ 未找到被动回复窗口记录，降级为普通发送', { chatId, msgId });
      return undefined;
    }
    const ttl = QQ_PASSIVE_REPLY_TTL[type] ?? QQ_PASSIVE_REPLY_TTL_DEFAULT;
    if (Date.now() - entry.receivedAt > ttl) {
      this.passiveReplies.delete(key);
      aiLogger.warn('QQ 被动回复窗口已过期，降级为普通发送', { chatId, msgId, ttl });
      return undefined;
    }
    if (entry.seq >= QQ_MAX_PASSIVE_REPLIES) {
      this.passiveReplies.delete(key);
      aiLogger.warn('QQ 被动回复次数已达上限（5次），降级为普通发送', { chatId, msgId });
      return undefined;
    }
    entry.seq += 1;
    return entry.seq;
  }

  private cleanup(): void {
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.heartbeatInterval) { clearInterval(this.heartbeatInterval); this.heartbeatInterval = null; }
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) this.ws.close();
      this.ws = null;
    }
    this.tokenCache = null;
  }

  private scheduleReconnect(): void {
    if (this.shouldStop) return;

    const connectionDuration = this.connectedAt > 0 ? Date.now() - this.connectedAt : 0;
    if (this.connectedAt > 0 && connectionDuration < STABLE_CONNECTION_THRESHOLD) {
      this.rapidDisconnects++;
      if (this.rapidDisconnects >= MAX_RAPID_DISCONNECTS && this.sessionId) {
        aiLogger.warn('检测到多次快速断连，重置 session', { rapidDisconnects: this.rapidDisconnects });
        this.sessionId = null;
        this.lastSeq = null;
        this.rapidDisconnects = 0;
      }
    } else if (connectionDuration >= STABLE_CONNECTION_THRESHOLD) {
      this.reconnectAttempts = 0;
      this.rapidDisconnects = 0;
    }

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
        this.startGateway().catch((err) => {
          aiLogger.error('重连失败', { error: err instanceof Error ? err.message : String(err) });
        });
      }
    }, delay);
  }
}