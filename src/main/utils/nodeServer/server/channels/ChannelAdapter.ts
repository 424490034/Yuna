/**
 * info 渠道适配器抽象基类
 *
 * 统一连接生命周期：
 *   connect()
 *     ├─ checkReady() → true  → await performConnect(signal)    [阻塞]
 *     └─ checkReady() → false → performConnect(signal) in background [非阻塞]
 *
 *   disconnect()
 *     ├─ aborts any in-progress performConnect via AbortSignal
 *     └─ calls performDisconnect()
 *
 * 子类需实现三个钩子：
 *   - checkReady()         — 是否可以立即连接（如凭证已缓存）
 *   - performConnect(signal) — 执行实际连接（登录、二维码、WebSocket 等）
 *   - performDisconnect()  — 释放连接资源
 *
 * 参考：Cherry Studio ChannelAdapter
 */

import { EventEmitter } from 'events';

import type { ChannelConfig, ChannelType, InboundMessage, ChannelMessageEvent, ChannelCommandEvent, SendMessageOptions, ChannelLogLevel, ChannelStatusEvent } from './types';

/**
 * info 渠道配置，从配置映射
 */
type ChannelAdapterConfig = {
  channelId: string;
  channelType: ChannelType;
  agentId: string;
  config: ChannelConfig;
};

/**
 * info 渠道适配器抽象基类
 */
export abstract class ChannelAdapter extends EventEmitter {
  public readonly channelId: string;
  public readonly channelType: ChannelType;
  public readonly agentId: string;

  /**
   * info 该适配器可以发送通知/任务结果的 chat ID 列表
   * 从配置的 allowed_chat_ids 初始化
   */
  notifyChatIds: string[] = [];

  /**
   * info 连接中止控制器
   */
  private connectAbort: AbortController | null = null;

  /**
   * info 是否已连接
   */
  private _connected = false;

  /**
   * info 双目标日志 — 同时打印到控制台和 emit 到 UI 日志面板
   * 子类应使用 this.log.* 而不是模块级 console，这样渠道级详情会显示在渠道日志对话框中
   */
  protected readonly log: Record<ChannelLogLevel, (message: string, meta?: Record<string, unknown>) => void>;

  /**
   * info 构造函数
   */
  constructor(protected readonly config: ChannelAdapterConfig) {
    super();
    this.channelId = config.channelId;
    this.channelType = config.channelType;
    this.agentId = config.agentId;

    const baseMeta = { agentId: config.agentId, channelId: config.channelId };

    this.log = (['debug', 'info', 'warn', 'error'] as const).reduce(
      (acc, level) => {
        acc[level] = (message: string, meta?: Record<string, unknown>) => {
          const fullMeta = { ...baseMeta, ...meta };
          const errorDetail = meta?.error ? `: ${typeof meta.error === 'string' ? meta.error : String(meta.error)}` : '';
          const logMsg = `[Channel:${config.channelType}] ${message}${errorDetail}`;
          if (level === 'error') {
            console.error(logMsg, fullMeta);
          } else if (level === 'warn') {
            console.warn(logMsg, fullMeta);
          } else {
            console.log(logMsg, fullMeta);
          }
          this.emitLog(level, `${message}${errorDetail}`);
        };
        return acc;
      },
      {} as Record<ChannelLogLevel, (message: string, meta?: Record<string, unknown>) => void>,
    );
  }

  /**
   * info 是否已成功完成 performConnect 且尚未断开连接
   */
  get connected(): boolean {
    return this._connected;
  }

  /**
   * info 标记适配器为断开 — 当底层连接意外断开时调用
   * 子类应从错误处理程序调用（如 WebSocket 关闭、轮询失败）
   */
  protected markDisconnected(error?: string): void {
    this._connected = false;
    this.emitStatusChange(false, error);
  }

  /**
   * info 标记适配器为已连接 — 重连成功后调用
   * 具有自动重连逻辑的子类在连接重新建立后调用
   */
  protected markConnected(): void {
    this._connected = true;
    this.emitStatusChange(true);
  }

  /**
   * info 发射渠道日志事件
   */
  protected emitLog(level: ChannelLogLevel, message: string): void {
    this.emit('log', { timestamp: Date.now(), level, message, channelId: this.channelId });
  }

  /**
   * info 发射状态变更事件
   */
  private emitStatusChange(connected: boolean, error?: string): void {
    const event: ChannelStatusEvent = { channelId: this.channelId, connected };
    if (error) event.error = error;
    this.emit('statusChange', event);
  }

  /**
   * info 连接适配器。如果 checkReady() 返回 true，则 await performConnect。
   * 否则，在后台运行 performConnect，connect() 立即返回。
   *
   * 基类不设置 connected 状态，子类必须自己调用 markConnected() / markDisconnected()。
   */
  async connect(): Promise<void> {
    this.connectAbort = new AbortController();
    const signal = this.connectAbort.signal;

    const ready = await this.checkReady();
    if (ready) {
      await this.performConnect(signal);
    } else {
      this.performConnect(signal).catch((err) => {
        if (!signal.aborted) {
          this.markDisconnected(err instanceof Error ? err.message : String(err));
        }
      });
    }
  }

  /**
   * info 断开连接。中止任何进行中的连接，然后调用 performDisconnect。
   */
  async disconnect(): Promise<void> {
    if (this.connectAbort) {
      this.connectAbort.abort();
      this.connectAbort = null;
    }
    this._connected = false;
    await this.performDisconnect();
  }

  /**
   * info 检查适配器是否已经具备立即连接所需的一切
   * 返回 true 表示凭证/配置可用（如缓存 token 存在）
   * 返回 false 触发后台连接（如需二维码扫描）
   * 默认：true（大多数适配器立即连接或快速失败）
   */
  protected async checkReady(): Promise<boolean> {
    return true;
  }

  /**
   * info 执行实际连接。可能包括登录、二维码扫描、WebSocket 设置等。
   * 必须遵守 AbortSignal — 定期检查 signal.aborted，提前中止。
   */
  protected abstract performConnect(signal: AbortSignal): Promise<void>;

  /**
   * info 关闭连接，释放资源，停止轮询，关闭套接字
   */
  protected abstract performDisconnect(): Promise<void>;

  /**
   * info 发送文本消息到指定聊天
   */
  abstract sendMessage(chatId: string, text: string, opts?: SendMessageOptions): Promise<void>;

  /**
   * info 发送正在输入指示器
   */
  abstract sendTypingIndicator(chatId: string): Promise<void>;

  /**
   * info 流式传输过程中每次文本更新时调用
   * 适配器内部决定何时/如何刷新到平台（节流、互斥等）
   * @param fullText - 当前累积的完整响应文本
   */
  async onTextUpdate(_chatId: string, _fullText: string): Promise<void> {
    // 默认无操作，支持流式的适配器需要覆盖
  }

  /**
   * info 流完成时调用。适配器应完成流式 UI
   * （关闭流式卡片，发送最终消息等）
   * @returns true 如果适配器处理了最终投递（如更新卡片）
   *          false 表示调用者应该回退到 sendMessage()
   */
  async onStreamComplete(_chatId: string, _finalText: string): Promise<boolean> {
    return false;
  }

  /**
   * info 流出错时调用。适配器可以更新流式 UI 显示错误状态
   */
  async onStreamError(_chatId: string, _error: string): Promise<void> {
    // 默认无操作
  }

  /**
   * info 处理入站消息，发射 message 事件
   */
  emitInbound(message: InboundMessage): void {
    const event: ChannelMessageEvent = {
      chatId: message.externalChatId,
      userId: message.externalUserId,
      userName: message.senderName ?? 'Unknown',
      text: message.parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n'),
    };
    this.emit('message', event);
  }

  /**
   * info 发射命令事件
   */
  emitCommand(chatId: string, userId: string, userName: string, command: ChannelCommandEvent['command'], args?: string): void {
    const event: ChannelCommandEvent = {
      chatId,
      userId,
      userName,
      command,
      args,
    };
    this.emit('command', event);
  }

  // info 类型化 EventEmitter 覆盖
  override emit(event: 'message', data: ChannelMessageEvent): boolean;
  override emit(event: 'command', data: ChannelCommandEvent): boolean;
  override emit(event: 'qr', url: string): boolean;
  override emit(event: 'credentials', data: { appId: string; appSecret: string }): boolean;
  override emit(event: 'log', data: { timestamp: number; level: ChannelLogLevel; message: string; channelId: string }): boolean;
  override emit(event: 'statusChange', data: ChannelStatusEvent): boolean;
  override emit(event: string, ...args: unknown[]): boolean {
    return super.emit(event, ...args);
  }

  override on(event: 'message', listener: (data: ChannelMessageEvent) => void): this;
  override on(event: 'command', listener: (data: ChannelCommandEvent) => void): this;
  override on(event: 'qr', listener: (url: string) => void): this;
  override on(event: 'credentials', listener: (data: { appId: string; appSecret: string }) => void): this;
  override on(event: 'log', listener: (data: { timestamp: number; level: ChannelLogLevel; message: string; channelId: string }) => void): this;
  override on(event: 'statusChange', listener: (data: ChannelStatusEvent) => void): this;
  // info 实现签名 listener 参数必须用 any[]：
  // info on 的类型化重载 listener 为具体类型（如 (data: ChannelMessageEvent) => void），因函数参数逆变，实现签名需同时满足
  // info ①兼容所有重载 listener ②可透传基类 EventEmitter.on（基类签名即 (...args: any[]) => void）；
  // info unknown[] 仅满足②触发 TS2394，never[] 仅满足①触发 TS2345，唯有 any[] 能同时兼容（TS 类型系统限制，EventEmitter 类型化重载的标准模式）。
  // info 该实现签名仅供编译器内部校验，对外调用优先匹配上方具体重载；运行时原样透传 super.on，行为不变。
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- EventEmitter 类型化重载实现签名，TS 类型系统限制下无非 any 等价表达
  override on(event: string, listener: (...args: any[]) => void): this {
    return super.on(event, listener);
  }
}
