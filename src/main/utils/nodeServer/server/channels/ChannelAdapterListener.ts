// info ChannelAdapterListener — IM 渠道流式推送 sink
// info 将 StreamManager 的 text-delta / done / error / paused 事件分发到 IM 平台
// info 通过 FlushController 实现节流推送，通过 OutputSanitizer 完成敏感信息脱敏

import type {
  ChannelAdapter,
  OutboundContent,
  OutboundMessage,
} from './types';
import type {
  ListenerKind,
  StreamChunkPayload,
  StreamDonePayload,
  StreamErrorPayload,
  StreamListener,
} from '../../../aiRuntime/core/stream/types';
import { sanitizeChannelOutput } from './security/OutputSanitizer';
import { FlushController } from './FlushController';
import type { ChannelAdapterRegistryEntry } from './types';
import { aiLogger } from '../../../logger';

// info 默认流式推送节流间隔（毫秒）
const DEFAULT_STREAM_THROTTLE_MS = 200;

// info 健康检查轮询间隔（毫秒）
const HEALTH_POLL_INTERVAL_MS = 5000;

// info 暂停时附加的标记文本
const PAUSED_SUFFIX = '\n\n_(stopped)_';

// info ChannelAdapterListener 构造参数
export interface ChannelAdapterListenerOptions {
  // info 目标渠道适配器
  adapter: ChannelAdapter;
  // info 流话题 ID（StreamManager topicId）
  topicId: string;
  // info IM 平台的 chatId（如 Discord channelId、Telegram chatId）
  platformChatId: string;
  // info 可选节流控制器（不传则内部创建）
  flushController?: FlushController;
  // info 抑制通用错误消息（避免与任务失败摘要重复）
  suppressErrorMessage?: boolean;
  // info 被动回复目标 messageId（透传给 OutboundMessage.replyToMessageId）
  replyToMessageId?: string;
  // info 节流间隔（仅内部创建控制器时生效）
  throttleMs?: number;
}

// info IM 渠道流式 sink 监听器
export class ChannelAdapterListener implements StreamListener {
  // info 唯一标识
  readonly id: string;

  // info Listener 类型 — 显式契约，供 StreamManager 路由判断
  readonly kind: ListenerKind = 'channel';

  // info 目标渠道适配器
  private readonly adapter: ChannelAdapter;

  // info IM 平台 chatId
  private readonly platformChatId: string;

  // info 累积的文本内容
  private accumulatedText = '';

  // info 节流控制器
  private readonly flushController: FlushController;

  // info 节流间隔
  private readonly throttleMs: number;

  // info 是否抑制错误消息
  private readonly suppressErrorMessage: boolean;

  // info 被动回复目标 messageId
  private readonly replyToMessageId?: string;

  // info 当前是否存活（同步标志，由健康检查异步更新）
  private alive = true;

  // info 健康轮询定时器
  private healthTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: ChannelAdapterListenerOptions) {
    this.adapter = options.adapter;
    this.platformChatId = options.platformChatId;
    this.id = `channel:${options.adapter.channelType}:${options.platformChatId}`;
    this.suppressErrorMessage = options.suppressErrorMessage ?? false;
    this.replyToMessageId = options.replyToMessageId;
    this.throttleMs = options.throttleMs ?? DEFAULT_STREAM_THROTTLE_MS;
    this.flushController =
      options.flushController ?? new FlushController(this.flushAccumulated.bind(this));

    // info 启动后台健康检查轮询
    this.startHealthPolling();
  }

  // info 收到流式 chunk — 累积文本并触发节流推送
  onChunk(payload: StreamChunkPayload): void {
    const chunk = payload.chunk;
    if (chunk.type === 'text-delta' && chunk.content) {
      this.accumulatedText += chunk.content;
      // info 节流触发推送，错误回调静默处理，避免阻塞流主循环
      void this.flushController.throttledUpdate(this.throttleMs).catch(() => {});
    }
  }

  // info 手动触发一次节流刷写（测试 / 外部协调器使用）
  flushNow(): Promise<void> {
    return this.flushController.flush();
  }

  // info 流正常完成 — 投递已脱敏的最终文本
  async onDone(_payload: StreamDonePayload): Promise<void> {
    this.flushController.complete();
    this.flushController.cancelPendingFlush();
    await this.flushController.waitForFlush();

    const text = sanitizeChannelOutput(this.accumulatedText).text.trim();
    if (!text) {
      aiLogger.warn('[ChannelAdapterListener] onDone 文本为空，跳过投递');
      return;
    }

    try {
      const handled = await this.deliverFinal(text);
      if (!handled) {
        await this.deliver(text);
      }
    } catch (err) {
      aiLogger.error('[ChannelAdapterListener] onDone 投递失败', err);
    }
  }

  // info 流被暂停 — 投递最终文本并附加停止标记
  async onPaused(_payload: StreamDonePayload): Promise<void> {
    this.flushController.complete();
    this.flushController.cancelPendingFlush();
    await this.flushController.waitForFlush();

    const text = sanitizeChannelOutput(this.accumulatedText).text.trim();
    if (!text) {
      return;
    }

    try {
      const handled = await this.deliverFinal(text);
      if (!handled) {
        await this.deliver(text + PAUSED_SUFFIX);
      }
    } catch (err) {
      aiLogger.error('[ChannelAdapterListener] onPaused 投递失败', err);
    }
  }

  // info 流错误 — 投递错误提示（可选抑制）
  async onError(payload: StreamErrorPayload): Promise<void> {
    if (this.suppressErrorMessage) {
      return;
    }

    try {
      const message = payload.error.message ?? 'Unknown error';
      await this.deliver(`Error: ${message}`);
    } catch (err) {
      aiLogger.error('[ChannelAdapterListener] onError 投递失败', err);
    }
  }

  // info 是否存活
  isAlive(): boolean {
    return this.alive;
  }

  // info 销毁监听器（清理定时器）
  dispose(): void {
    this.stopHealthPolling();
  }

  // info 节流刷写回调 — 通过 onTextUpdate 推送当前累积文本
  private async flushAccumulated(): Promise<void> {
    // info 累积文本为空时跳过推送（避免无意义的渠道请求）
    if (this.accumulatedText.length === 0) {
      return;
    }
    // info 实时推送到 IM 渠道前先脱敏
    const { text } = sanitizeChannelOutput(this.accumulatedText);
    try {
      await this.adapter.onTextUpdate(this.platformChatId, text);
    } catch (err) {
      // info 推送失败不阻塞流主循环
      aiLogger.warn('[ChannelAdapterListener] onTextUpdate 失败', err);
    }
  }

  // info 投递最终文本到流式完成回调（返回 true 表示适配器已自行处理）
  private async deliverFinal(text: string): Promise<boolean> {
    try {
      return await this.adapter.onStreamComplete(this.platformChatId, text);
    } catch (err) {
      aiLogger.warn('[ChannelAdapterListener] onStreamComplete 失败', err);
      return false;
    }
  }

  // info 投递消息到 IM 渠道（透传 replyToMessageId）
  private async deliver(text: string): Promise<void> {
    const content: OutboundContent = this.adapter.capabilities.supportsMarkdown
      ? { type: 'markdown', text }
      : { type: 'text', text };

    const message: OutboundMessage = {
      channelType: this.adapter.channelType,
      externalChatId: this.platformChatId,
      content,
      isStreaming: false,
      ...(this.replyToMessageId !== undefined
        ? { replyToMessageId: this.replyToMessageId }
        : {}),
    };

    await this.adapter.send(message);
  }

  // info 启动健康检查轮询（异步更新 alive 标志）
  private startHealthPolling(): void {
    // info 立即检查一次
    void this.pollHealth();

    // info 周期性检查
    this.healthTimer = setInterval(() => {
      void this.pollHealth();
    }, HEALTH_POLL_INTERVAL_MS);
    // info unref 防止定时器阻止进程退出（与 StreamManager 内部定时器一致）
    this.healthTimer.unref?.();
  }

  // info 执行一次健康检查并更新 alive 标志
  private async pollHealth(): Promise<void> {
    try {
      const health = await this.adapter.healthCheck();
      this.alive = health.healthy;
    } catch {
      this.alive = false;
    }
  }

  // info 停止健康检查轮询
  private stopHealthPolling(): void {
    if (this.healthTimer) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
  }
}

// info 工厂函数的会话配置 — 描述本次流式推送的目标与行为
export interface ChannelListenerSessionConfig {
  // info StreamManager 话题 ID（用于 StreamListener 注册去重）
  topicId: string;
  // info IM 平台目标 chatId（Discord channelId / Telegram chatId 等）
  platformChatId: string;
  // info 被动回复目标 messageId（透传给 OutboundMessage.replyToMessageId）
  replyToMessageId?: string;
  // info 抑制通用错误消息（避免与任务失败摘要重复）
  suppressErrorMessage?: boolean;
  // info 自定义节流控制器（不传则内部按 throttleMs 创建）
  flushController?: FlushController;
  // info 节流间隔（毫秒，仅未传入 flushController 时生效）
  throttleMs?: number;
}

// info 适配器解析器类型 — 按 channelId 解析已注册的适配器
// info 抽象为接口以便测试注入，避免对全局单例的硬依赖
export interface ChannelAdapterResolver {
  // info 按 channelId（${channelType}:${accountId}）查找已注册的适配器
  resolve(channelId: string): ChannelAdapterRegistryEntry | undefined;
}

// info 默认解析器占位 — 由 setChannelAdapterResolver 在主进程启动时注入
// info 初始为 undefined，调用工厂前必须先注入；测试可直接传入 resolver 参数绕开
let defaultResolver: ChannelAdapterResolver | undefined;

/**
 * info 注入默认 ChannelAdapterResolver（主进程启动时调用一次）
 *
 * 主进程入口（如 main.ts / ChannelAdapterRegistry.init 完成后）通过此方法
 * 注入 registry 适配器，使后续 createChannelAdapterListener 调用无需显式传
 * resolver。测试可直接在 createChannelAdapterListener 第三个参数注入替身。
 */
export function setChannelAdapterResolver(
  resolver: ChannelAdapterResolver | undefined,
): void {
  defaultResolver = resolver;
}

/**
 * info 工厂函数 — 按 channelId 解析适配器并构造 ChannelAdapterListener
 *
 * channelId 沿用 `${channelType}:${accountId}` 格式（与 ChannelLogBuffer /
 * ChannelMessageHandler 一致）。若 resolver 未命中或未注入任何 resolver 都
 * 会抛错（fail-fast）。
 *
 * resolver 优先级：调用方显式传入 > setChannelAdapterResolver 注入的默认值。
 */
export function createChannelAdapterListener(
  channelId: string,
  sessionConfig: ChannelListenerSessionConfig,
  resolver?: ChannelAdapterResolver,
): ChannelAdapterListener {
  // info 解析适配器：优先使用调用方注入，其次使用全局默认 resolver
  const usedResolver = resolver ?? defaultResolver;
  if (!usedResolver) {
    const err = new Error(
      '[createChannelAdapterListener] 未注入 ChannelAdapterResolver，请先调用 setChannelAdapterResolver',
    );
    aiLogger.error(err.message);
    throw err;
  }

  const entry = usedResolver.resolve(channelId);
  if (!entry) {
    const err = new Error(
      `[createChannelAdapterListener] 渠道未注册或未启动: ${channelId}`,
    );
    aiLogger.error(err.message);
    throw err;
  }

  // info 委托给构造器完成组装
  return new ChannelAdapterListener({
    adapter: entry.adapter,
    topicId: sessionConfig.topicId,
    platformChatId: sessionConfig.platformChatId,
    replyToMessageId: sessionConfig.replyToMessageId,
    suppressErrorMessage: sessionConfig.suppressErrorMessage,
    flushController: sessionConfig.flushController,
    throttleMs: sessionConfig.throttleMs,
  });
}
