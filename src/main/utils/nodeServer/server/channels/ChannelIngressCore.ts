/**
 * ChannelIngressCore — 统一渠道入站核心
 *
 * 把去重、8 秒批处理、斜杠命令与串行队列从 webhook 处理器中抽出，
 * 供 webhook 与轮询型适配器共用；批处理后的消息仍交给调用方 dispatch。
 */

import type { ChannelAdapter, InboundMessage } from './types';
import {
  buildChannelDedupeKey,
  channelMessageDeduplicator,
} from './ChannelMessageDeduplicator';
import { detectSlashCommand, type ChannelCommandContext } from './ChannelCommandCore';

// info 消息批处理延迟（毫秒）
const DEFAULT_BATCH_DELAY_MS = 8000;

// info 批处理分发函数
export type ChannelIngressDispatch = (
  adapter: ChannelAdapter,
  message: InboundMessage,
) => Promise<void>;

// info 单次入站选项
export interface ChannelIngestOptions {
  // info 渠道账号
  accountId?: string;
  // info 批处理完成后的分发函数
  dispatch: ChannelIngressDispatch;
}

// info 统一入站核心选项
export interface ChannelIngressCoreOptions {
  // info 批处理延迟
  batchDelayMs?: number;
  // info 去重器
  deduplicator?: { checkAndMark(key: string): boolean };
  // info 命令执行器（返回 true 表示已处理，不再分发）
  commandExecutor?: (context: ChannelCommandContext) => Promise<boolean>;
}

// info 待处理批次
interface PendingBatch {
  // info 适配器
  adapter: ChannelAdapter;
  // info 待合并消息
  messages: InboundMessage[];
  // info 账号
  accountId: string;
  // info 批处理定时器
  timer: ReturnType<typeof setTimeout>;
  // info 消息完成回调
  resolvers: Array<{ resolve: () => void; reject: (error: unknown) => void }>;
  // info 分发函数
  dispatch: ChannelIngressDispatch;
}

// info 构造批处理隔离键：渠道 + 账号 + 聊天
export function buildChannelIngressBatchKey(params: {
  channelType: string;
  accountId?: string;
  externalChatId: string;
}): string {
  return `${params.channelType}:${params.accountId?.trim() || '_'}:${params.externalChatId}`;
}

// info 合并同一批次的多条消息
function mergeMessages(messages: InboundMessage[]): InboundMessage {
  if (messages.length === 1) return messages[0];
  const first = messages[0];
  const last = messages[messages.length - 1];
  return {
    channelType: first.channelType,
    externalChatId: first.externalChatId,
    externalMessageId: last.externalMessageId,
    externalUserId: first.externalUserId,
    senderName: first.senderName,
    parts: messages.flatMap((message) => message.parts),
    // info 保留批次首条消息的接收时间，延迟统计不因批处理合并而失真
    receivedAt: first.receivedAt,
    rawMetadata: first.rawMetadata,
  };
}

// info 合并文本 parts
function extractText(message: InboundMessage): string {
  return message.parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n');
}

/**
 * info 统一入站核心
 */
export class ChannelIngressCore {
  // info 批处理延迟
  private readonly batchDelayMs: number;
  // info 去重器
  private readonly deduplicator: { checkAndMark(key: string): boolean };
  // info 命令执行器（缺省时首次命中命令再懒加载）
  private readonly commandExecutor: ((context: ChannelCommandContext) => Promise<boolean>) | null;
  // info 待处理批次
  private readonly pendingBatches = new Map<string, PendingBatch>();
  // info 每个批处理键的串行队列
  private readonly queues = new Map<string, Promise<void>>();

  constructor(options: ChannelIngressCoreOptions = {}) {
    this.batchDelayMs = Math.max(0, options.batchDelayMs ?? DEFAULT_BATCH_DELAY_MS);
    this.deduplicator = options.deduplicator ?? channelMessageDeduplicator;
    this.commandExecutor = options.commandExecutor ?? null;
  }

  // info 去重后进入批处理，批处理完成时执行命令或分发
  ingest(
    adapter: ChannelAdapter,
    message: InboundMessage,
    options: ChannelIngestOptions,
  ): Promise<void> {
    const accountId = options.accountId?.trim() ?? '';
    const messageId = message.externalMessageId?.trim() ?? '';
    if (messageId) {
      const dedupeKey = buildChannelDedupeKey({
        channelType: adapter.channelType,
        accountId,
        externalMessageId: messageId,
      });
      if (this.deduplicator.checkAndMark(dedupeKey)) {
        return Promise.resolve();
      }
    }

    const batchKey = buildChannelIngressBatchKey({
      channelType: adapter.channelType,
      accountId,
      externalChatId: message.externalChatId,
    });

    return new Promise<void>((resolve, reject) => {
      const existing = this.pendingBatches.get(batchKey);
      if (existing) {
        existing.messages.push(message);
        existing.resolvers.push({ resolve, reject });
        clearTimeout(existing.timer);
        existing.timer = setTimeout(
          () => this.flushBatch(batchKey),
          this.batchDelayMs,
        );
        return;
      }

      this.pendingBatches.set(batchKey, {
        adapter,
        messages: [message],
        accountId,
        timer: setTimeout(() => this.flushBatch(batchKey), this.batchDelayMs),
        resolvers: [{ resolve, reject }],
        dispatch: options.dispatch,
      });
    });
  }

  // info 刷新批次：合并后按队列串行执行
  private flushBatch(batchKey: string): void {
    const batch = this.pendingBatches.get(batchKey);
    if (!batch) return;
    this.pendingBatches.delete(batchKey);

    const merged = mergeMessages(batch.messages);
    const { resolvers } = batch;
    const prev = this.queues.get(batchKey) ?? Promise.resolve();

    const run = prev.then(() =>
      this.route(batch.adapter, merged, batch.accountId, batch.dispatch),
    );
    const current = run.then(
      () => resolvers.forEach((item) => item.resolve()),
      (error) => {
        resolvers.forEach((item) => item.reject(error));
        throw error;
      },
    );
    const settled = current.catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[ChannelIngressCore] 批次处理失败: ${batchKey}`, message);
    });
    this.queues.set(batchKey, settled);
    void settled.then(() => {
      if (this.queues.get(batchKey) === settled) {
        this.queues.delete(batchKey);
      }
    });
  }

  // info 命令优先，未命中命令则交给调用方分发
  private async route(
    adapter: ChannelAdapter,
    message: InboundMessage,
    accountId: string,
    dispatch: ChannelIngressDispatch,
  ): Promise<void> {
    const command = detectSlashCommand(extractText(message));
    if (command) {
      const executor =
        this.commandExecutor ??
        (await import('./ChannelCommandCore')).executeChannelCommand;
      const handled = await executor({
        adapter,
        channelType: adapter.channelType,
        accountId,
        chatId: message.externalChatId,
        userId: message.externalUserId,
        userName: message.senderName ?? 'Unknown',
        command: command.command,
        args: command.args,
        receivedAt: message.receivedAt,
      });
      if (handled) return;
    }
    await dispatch(adapter, message);
  }

  // info 清理渠道的待处理批次与队列
  clearChannel(channelType: string, accountId?: string): void {
    const prefix = accountId
      ? `${channelType}:${accountId.trim() || '_'}:`
      : `${channelType}:`;
    for (const [key, batch] of this.pendingBatches) {
      if (!key.startsWith(prefix)) continue;
      clearTimeout(batch.timer);
      this.pendingBatches.delete(key);
      batch.resolvers.forEach((item) => item.reject(new Error('渠道已移除，批次已丢弃')));
    }
    for (const key of this.queues.keys()) {
      if (key.startsWith(prefix)) {
        this.queues.delete(key);
      }
    }
  }
}
