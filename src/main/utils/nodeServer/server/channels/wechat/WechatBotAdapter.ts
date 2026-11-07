import { randomBytes, randomUUID } from 'node:crypto';
import {
  ChannelAdapter,
  type ChannelConfig,
  type ChannelHealth,
  type ChannelSendResult,
  type InboundMessage,
  type OutboundContent,
  type OutboundMessage,
  WECHAT_CAPABILITY,
} from '../types';
import { aiLogger } from '../../../../logger';
import { assertLatin1Headers } from '../../../../httpHeaderSafety';
import { ingestAdapterMessage } from '../ChannelIngressBridge';
import {
  buildWechatAuthHeaders,
  buildWechatGetConfigBody,
  buildWechatGetUpdatesBody,
  buildWechatTextSendBody,
  buildWechatTypingBody,
  classifyWechatPollFailure,
  normalizeWechatInboundMessage,
  resolveWechatNextPollTimeout,
  WECHAT_BACKOFF_DELAY_MS,
  WECHAT_BOT_BASE_URL,
  WECHAT_LONG_POLL_TIMEOUT_MS,
  WECHAT_MAX_CONSECUTIVE_FAILURES,
  WECHAT_STALE_TOKEN_COOLDOWN_MS,
  WECHAT_TYPING_OFF,
  WECHAT_TYPING_ON,
} from './wechatBotCore';
import {
  clearWechatSyncBuf,
  loadWechatContextTokens,
  loadWechatSyncBuf,
  saveWechatContextTokens,
  saveWechatSyncBuf,
} from './wechatBotStore';

// info 日志前缀
const LOG_PREFIX = '[WechatBotAdapter]';

// info 客户端超时兜底：在服务端长轮询超时之上留出余量，避免请求无限挂起
const CLIENT_TIMEOUT_MARGIN_MS = 5_000;

// info 普通接口超时（毫秒）
const API_TIMEOUT_MS = 15_000;

/** 微信机器人适配器：通过长轮询收发消息 */
export class WechatBotAdapter extends ChannelAdapter {
  public readonly channelType = 'wechat';
  public readonly capabilities = WECHAT_CAPABILITY;

  // info 渠道配置
  private config: ChannelConfig | null = null;
  // info 访问令牌
  private token = '';
  // info 服务端点
  private baseUrl = WECHAT_BOT_BASE_URL;
  // info 账号标识（= bot_id，用于游标与令牌索引）
  private accountId = '';
  // info 允许的会话白名单
  private allowedChatIds: string[] = [];
  // info 长轮询增量游标（启动时从磁盘恢复）
  private updatesBuf = '';
  // info 会话令牌：按用户 id 缓存，发送时必须原样回传
  private contextTokens = new Map<string, string>();
  // info 用户维度输入凭证（typing_ticket）
  private typingTickets = new Map<string, string>();
  // info 停止信号
  private stopped = true;
  // info 当前轮询的中止控制器
  private pollAbort: AbortController | null = null;
  // info 最近一次成功通信时间
  private lastHeartbeat = Date.now();
  // info 连续失败次数
  private consecutiveFailures = 0;
  // info 令牌失效冷却截止时间戳
  private staleTokenUntil = 0;

  // info 启动适配器
  async start(config: ChannelConfig): Promise<void> {
    if (!config.bot_token) {
      throw new Error('微信 Bot Token 未配置，请先扫码登录');
    }
    this.config = config;
    this.token = config.bot_token;
    this.baseUrl = config.base_url?.trim() || WECHAT_BOT_BASE_URL;
    this.accountId = String(config.accountId ?? '').trim();
    this.allowedChatIds = config.allowed_chat_ids ?? [];
    this.stopped = false;
    this.consecutiveFailures = 0;
    this.staleTokenUntil = 0;
    this.lastHeartbeat = Date.now();

    // info 恢复增量游标与历史会话令牌，避免重启后重复收消息 / 发送被拒
    this.updatesBuf = this.accountId ? await loadWechatSyncBuf(this.accountId) : '';
    this.contextTokens = new Map(
      Object.entries(this.accountId ? await loadWechatContextTokens(this.accountId) : {}),
    );
    if (this.updatesBuf) {
      aiLogger.info(`${LOG_PREFIX} 已恢复长轮询游标（${this.updatesBuf.length} 字节）`);
    }

    // info 告知服务端本端上线，便于服务端释放上一实例占用的登录态
    await this.notifyLifecycle('msg/notifystart');

    void this.pollLoop();
    aiLogger.info(`${LOG_PREFIX} 微信机器人已启动（账号 ${this.accountId || '未知'}）`);
  }

  // info 停止适配器
  async stop(): Promise<void> {
    if (this.stopped) {
      return;
    }
    this.stopped = true;
    this.pollAbort?.abort();
    this.pollAbort = null;
    this.config = null;
    // info 告知服务端本端下线；失败不阻塞停机
    try {
      await this.notifyLifecycle('msg/notifystop');
    } catch (err) {
      aiLogger.debug(`${LOG_PREFIX} 通知服务端下线失败（忽略）: ${String(err)}`);
    }
    aiLogger.info(`${LOG_PREFIX} 微信机器人已停止`);
  }

  // info 将微信消息转为统一 InboundMessage
  async parseInbound(raw: unknown): Promise<InboundMessage | null> {
    const normalized = normalizeWechatInboundMessage(raw);
    if (!normalized) {
      return null;
    }
    if (!this.isChatAllowed(normalized.userId, normalized.chatId)) {
      return null;
    }

    // info 记录会话令牌：后续回复必须原样回传，否则服务端拒收
    if (normalized.contextToken) {
      this.contextTokens.set(normalized.userId, normalized.contextToken);
    }

    return {
      channelType: 'wechat',
      // info 回复地址必须是发起方用户 id，不能用会话 id 替代
      externalChatId: normalized.userId,
      externalMessageId: normalized.messageId,
      externalUserId: normalized.userId,
      parts: [{ type: 'text', text: normalized.text }],
      receivedAt: Date.now(),
      chatKind: 'direct',
    };
  }

  // info 发送文本消息
  async send(message: OutboundMessage): Promise<ChannelSendResult> {
    if (!this.token) {
      throw new Error('微信适配器未启动或缺少访问令牌');
    }
    const clientId = randomUUID();
    const text = ('text' in message.content ? message.content.text : '').slice(
      0,
      WECHAT_CAPABILITY.maxMessageLength,
    );
    if (text) {
      await this.postJson(
        'ilink/bot/sendmessage',
        buildWechatTextSendBody({
          toUserId: message.externalChatId,
          text,
          clientId,
          contextToken: this.contextTokens.get(message.externalChatId),
        }),
      );
    }
    return { externalMessageId: clientId, internalMessageId: clientId, sentAt: Date.now() };
  }

  // info 微信不支持消息编辑（能力声明 supportsStreaming=false）
  async update(_internalMessageId: string, _content: OutboundContent): Promise<void> {
    aiLogger.debug(`${LOG_PREFIX} 微信渠道不支持消息编辑`);
  }

  // info 健康检查
  async healthCheck(): Promise<ChannelHealth> {
    const cooling = Date.now() < this.staleTokenUntil;
    return {
      healthy: !this.stopped && Boolean(this.token) && !cooling,
      detail: this.stopped
        ? 'adapter stopped'
        : cooling
          ? 'token stale, cooling down'
          : this.consecutiveFailures > 0
            ? `consecutive failures: ${this.consecutiveFailures}`
            : undefined,
      lastHeartbeatAt: this.lastHeartbeat,
    };
  }

  /** 发送输入状态（无票据时静默跳过） */
  async sendTyping(userId: string, typing: boolean): Promise<void> {
    const ticket = this.typingTickets.get(userId);
    if (!ticket) {
      return;
    }
    try {
      await this.postJson(
        'ilink/bot/sendtyping',
        buildWechatTypingBody({
          userId,
          typingTicket: ticket,
          status: typing ? WECHAT_TYPING_ON : WECHAT_TYPING_OFF,
        }),
      );
    } catch {
      // info 输入状态属尽力而为，失败不影响主流程
    }
  }

  // ─── 内部方法 ────────────────────────────────────────────────

  /** 会话白名单判定（空白名单放行全部） */
  private isChatAllowed(userId: string, chatId: string): boolean {
    if (this.allowedChatIds.length === 0) {
      return true;
    }
    return this.allowedChatIds.includes(userId) || this.allowedChatIds.includes(chatId);
  }

  /** 构造请求头（每次请求重新生成随机会话标识） */
  private buildHeaders(): Record<string, string> {
    return buildWechatAuthHeaders(this.token, randomBytes(4));
  }

  /** 发起 POST 请求并解析 JSON */
  private async postJson(
    endpoint: string,
    body: unknown,
    signal?: AbortSignal,
    timeoutMs = API_TIMEOUT_MS,
  ): Promise<Record<string, unknown>> {
    const base = this.baseUrl.endsWith('/') ? this.baseUrl : `${this.baseUrl}/`;
    const url = new URL(endpoint, base);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = (): void => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      // info 发送前兜底：请求头含非 Latin-1 字符时抛可捕获 Error，而非让底层抛 ByteString 掀翻主进程
      const headers = this.buildHeaders();
      assertLatin1Headers(headers, '微信渠道请求头非法');
      const response = await fetch(url.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const raw = await response.text();
      if (!response.ok) {
        throw new Error(`微信接口 ${endpoint} 失败: HTTP ${response.status} ${raw.slice(0, 200)}`);
      }
      try {
        return JSON.parse(raw) as Record<string, unknown>;
      } catch {
        throw new Error(`微信接口 ${endpoint} 响应非 JSON: ${raw.slice(0, 200)}`);
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  /** 告知服务端本端上线/下线 */
  private async notifyLifecycle(endpoint: string): Promise<void> {
    await this.postJson(`ilink/bot/${endpoint}`, { base_info: {} }, undefined, 10_000);
  }

  /** 拉取用户维度输入凭证（typing_ticket） */
  private async ensureTypingTicket(userId: string, contextToken: string): Promise<void> {
    if (this.typingTickets.has(userId)) {
      return;
    }
    try {
      const resp = await this.postJson(
        'ilink/bot/getconfig',
        buildWechatGetConfigBody({ userId, contextToken }),
      );
      const ticket = typeof resp.typing_ticket === 'string' ? resp.typing_ticket : '';
      if (ticket) {
        this.typingTickets.set(userId, ticket);
      }
    } catch {
      // info 输入凭证属增强能力，失败仅导致无「正在输入」提示
    }
  }

  /** 长轮询主循环 */
  private async pollLoop(): Promise<void> {
    let nextTimeoutMs = WECHAT_LONG_POLL_TIMEOUT_MS;
    while (!this.stopped) {
      // info 令牌失效冷却：命中后停止一切请求，等待冷却结束
      const coolingMs = this.staleTokenUntil - Date.now();
      if (coolingMs > 0) {
        await this.sleep(coolingMs);
        continue;
      }

      const controller = new AbortController();
      this.pollAbort = controller;
      try {
        const resp = await this.postJson(
          'ilink/bot/getupdates',
          buildWechatGetUpdatesBody(this.updatesBuf),
          controller.signal,
          nextTimeoutMs + CLIENT_TIMEOUT_MARGIN_MS,
        );
        this.lastHeartbeat = Date.now();
        nextTimeoutMs = resolveWechatNextPollTimeout(resp, nextTimeoutMs);

        const failure = classifyWechatPollFailure({
          response: resp,
          consecutiveFailures: this.consecutiveFailures,
          staleRemainingMs: this.staleTokenUntil - Date.now(),
        });
        if (failure) {
          this.consecutiveFailures += 1;
          if (failure.staleToken) {
            // info 令牌已失效：进入长冷却并清空游标，冷却结束后需重新扫码
            this.staleTokenUntil = Date.now() + WECHAT_STALE_TOKEN_COOLDOWN_MS;
            this.updatesBuf = '';
            if (this.accountId) {
              await clearWechatSyncBuf(this.accountId);
            }
            aiLogger.error(
              `${LOG_PREFIX} 令牌失效，暂停 ${Math.round(failure.waitMs / 60_000)} 分钟：${failure.reason}`,
            );
          } else if (this.consecutiveFailures >= WECHAT_MAX_CONSECUTIVE_FAILURES) {
            aiLogger.warn(
              `${LOG_PREFIX} 连续 ${this.consecutiveFailures} 次轮询失败，退避 ${failure.waitMs}ms：${failure.reason}`,
            );
          } else {
            aiLogger.warn(`${LOG_PREFIX} 轮询失败：${failure.reason}`);
          }
          await this.sleep(failure.waitMs);
          continue;
        }

        this.consecutiveFailures = 0;

        // info 游标必须落盘：重启后据此续拉，否则消息会重复或漏收
        const nextBuf = typeof resp.get_updates_buf === 'string' ? resp.get_updates_buf : '';
        if (nextBuf !== '' && nextBuf !== this.updatesBuf) {
          this.updatesBuf = nextBuf;
          if (this.accountId) {
            await saveWechatSyncBuf(this.accountId, nextBuf);
          }
        }

        const msgs = Array.isArray(resp.msgs) ? resp.msgs : [];
        for (const raw of msgs) {
          await this.dispatchOne(raw);
        }
      } catch (err) {
        if (this.stopped) {
          return;
        }
        // info 中止分两类：主动停机（退出循环）与客户端超时（正常续拉）
        if (err instanceof Error && err.name === 'AbortError') {
          continue;
        }
        this.consecutiveFailures += 1;
        const waitMs =
          this.consecutiveFailures >= WECHAT_MAX_CONSECUTIVE_FAILURES
            ? WECHAT_BACKOFF_DELAY_MS
            : 2_000;
        aiLogger.warn(
          `${LOG_PREFIX} 长轮询异常（第 ${this.consecutiveFailures} 次），${waitMs}ms 后重试：${
            err instanceof Error ? err.message : String(err)
          }`,
        );
        await this.sleep(waitMs);
      } finally {
        this.pollAbort = null;
      }
    }
  }

  /** 处理单条入站消息 */
  private async dispatchOne(raw: unknown): Promise<void> {
    try {
      const parsed = await this.parseInbound(raw);
      if (!parsed) {
        return;
      }
      // info 拉取输入凭证，使回复期间对端能看到「正在输入」
      const userId = parsed.externalUserId;
      await this.ensureTypingTicket(userId, this.contextTokens.get(userId) ?? '');
      await ingestAdapterMessage(this, parsed, this.accountId);
      // info 令牌与输入凭证均落盘，保证重启后仍能正确回复
      if (this.accountId) {
        await saveWechatContextTokens(this.accountId, Object.fromEntries(this.contextTokens));
      }
    } catch (err) {
      aiLogger.warn(`${LOG_PREFIX} 处理入站消息失败`, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /** 延时（停止后立即结束） */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (this.stopped) {
        resolve();
        return;
      }
      setTimeout(resolve, ms);
    });
  }
}
