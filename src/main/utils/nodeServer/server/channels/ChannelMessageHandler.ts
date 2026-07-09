import type {
  ChannelAdapter,
  InboundMessage,
  OutboundContent,
  ChannelCommandEvent,
} from './types';
import { wrapExternalContent } from './security/ExternalContentGuard';
import { channelSessionMapper } from './ChannelSessionMapper';

// info 消息批处理延迟（毫秒），IM 用户常连续发送多条短消息，去抖避免重复触发
const MESSAGE_BATCH_DELAY_MS = 8000;

// info 会话追踪最大条目数
const SESSION_TRACKER_MAX_SIZE = 500;

// info 斜杠命令列表
const SLASH_COMMANDS = [
  { name: 'new', description: '创建新会话' },
  { name: 'compact', description: '压缩当前会话上下文' },
  { name: 'help', description: '显示可用命令' },
  { name: 'whoami', description: '显示当前聊天 ID' },
] as const;

// info 检测文本是否为斜杠命令
function detectCommand(text: string): ChannelCommandEvent['command'] | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) return null;

  const match = trimmed.match(/^\/(\w+)/);
  if (!match) return null;

  const cmd = match[1].toLowerCase();
  if (
    cmd === 'new' ||
    cmd === 'compact' ||
    cmd === 'help' ||
    cmd === 'whoami'
  ) {
    return cmd as ChannelCommandEvent['command'];
  }
  return null;
}

// info 批处理项
type PendingBatch = {
  adapter: ChannelAdapter;
  messages: InboundMessage[];
  timer: ReturnType<typeof setTimeout>;
  resolvers: Array<{
    resolve: () => void;
    reject: (err: unknown) => void;
  }>;
};

/**
 * info 渠道消息处理器
 *
 * 负责消息批处理、命令处理、会话追踪、流式响应、安全包装。
 * 参考：Cherry Studio ChannelMessageHandler
 */
export class ChannelMessageHandler {
  private static instance: ChannelMessageHandler | null = null;

  // info 会话追踪：`${channelType}:${externalChatId}` → sessionId
  private readonly sessionTracker = new Map<string, string>();
  // info 待处理的批处理
  private readonly pendingBatches = new Map<string, PendingBatch>();
  // info 每个 chat 的串行队列
  private readonly chatQueues = new Map<string, Promise<void>>();
  // info 活跃的会话 ID 集合（用于 abort 管理）
  private readonly activeAbortControllers = new Map<string, AbortController>();

  static getInstance(): ChannelMessageHandler {
    if (!ChannelMessageHandler.instance) {
      ChannelMessageHandler.instance = new ChannelMessageHandler();
    }
    return ChannelMessageHandler.instance;
  }

  // info 处理入站消息（带批处理去抖和命令检测）
  handleIncoming(
    adapter: ChannelAdapter,
    message: InboundMessage,
  ): Promise<void> {
    const batchKey = `${adapter.channelType}:${message.externalChatId}`;

    return new Promise<void>((resolve, reject) => {
      const existing = this.pendingBatches.get(batchKey);
      if (existing) {
        existing.messages.push(message);
        existing.resolvers.push({ resolve, reject });
        clearTimeout(existing.timer);
        existing.timer = setTimeout(
          () => this.flushBatch(batchKey),
          MESSAGE_BATCH_DELAY_MS,
        );
        return;
      }

      const batch: PendingBatch = {
        adapter,
        messages: [message],
        timer: setTimeout(
          () => this.flushBatch(batchKey),
          MESSAGE_BATCH_DELAY_MS,
        ),
        resolvers: [{ resolve, reject }],
      };
      this.pendingBatches.set(batchKey, batch);
    });
  }

  // info 刷新批处理
  private flushBatch(batchKey: string): void {
    const batch = this.pendingBatches.get(batchKey);
    if (!batch) return;
    this.pendingBatches.delete(batchKey);

    const merged = this.mergeMessages(batch.messages);
    const { resolvers } = batch;

    if (batch.messages.length > 1) {
      console.log(
        `[ChannelMessageHandler] 刷新合并消息批次: ${batchKey}, 消息数: ${batch.messages.length}`,
      );
    }

    const prev = this.chatQueues.get(batchKey) ?? Promise.resolve();
    const current = prev
      .then(() => this.processIncoming(batch.adapter, merged))
      .then(
        () => resolvers.forEach((r) => r.resolve()),
        (err) => resolvers.forEach((r) => r.reject(err)),
      )
      .finally(() => {
        if (this.chatQueues.get(batchKey) === settled) {
          this.chatQueues.delete(batchKey);
        }
      });

    const settled = current.catch((err) => {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error(
        `[ChannelMessageHandler] 消息处理失败: ${batchKey}`,
        errMsg,
      );

      // info 尽量通知用户
      try {
        const chatId = merged.externalChatId;
        if (batch.adapter && chatId) {
          const errorContent: OutboundContent = {
            type: 'text',
            text: '⚠️ 处理消息时发生错误，请稍后重试。',
          };
          batch.adapter
            .send({
              channelType: batch.adapter.channelType,
              externalChatId: chatId,
              content: errorContent,
              isStreaming: false,
            })
            .catch(() => {});
        }
      } catch {
        // info 不中断队列
      }
    });
    this.chatQueues.set(batchKey, settled);
  }

  // info 合并多条消息
  private mergeMessages(messages: InboundMessage[]): InboundMessage {
    if (messages.length === 1) return messages[0];

    const first = messages[0];
    const allParts = messages.flatMap((m) => m.parts);

    return {
      channelType: first.channelType,
      externalChatId: first.externalChatId,
      externalMessageId: messages[messages.length - 1].externalMessageId,
      externalUserId: first.externalUserId,
      senderName: first.senderName,
      parts: allParts,
      receivedAt: Date.now(),
      rawMetadata: first.rawMetadata,
    };
  }

  // info 处理单条入站消息
  private async processIncoming(
    adapter: ChannelAdapter,
    message: InboundMessage,
  ): Promise<void> {
    try {
      // info 提取文本内容
      const textParts = message.parts
        .filter((p) => p.type === 'text')
        .map((p) => p.text);
      const combinedText = textParts.join('\n');

      // info 检测是否为斜杠命令
      const command = detectCommand(combinedText);
      if (command) {
        await this.handleCommand(adapter, {
          chatId: message.externalChatId,
          userId: message.externalUserId,
          userName: message.senderName ?? 'Unknown',
          command,
          args: combinedText.replace(/^\/\w+\s*/, '').trim() || undefined,
        });
        return;
      }

      // info 安全包装外部内容
      const securedContent = wrapExternalContent(combinedText, {
        chatId: message.externalChatId,
        userId: message.externalUserId,
        userName: message.senderName ?? 'Unknown',
        channelType: adapter.channelType,
      });

      // info 解析或创建会话（预留，后续接入 AiRuntime 时使用）
      const _sessionId = await channelSessionMapper.resolve(
        adapter.channelType,
        message.externalChatId,
      );

      // info 触发流式响应（通过已注册的入站处理器）
      const wrappedMessage: InboundMessage = {
        ...message,
        parts: [{ type: 'text', text: securedContent }],
      };

      await adapter.emitInbound(wrappedMessage);
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      console.error('[ChannelMessageHandler] 处理消息失败:', errMsg);

      // info 尝试通知适配器流式错误
      try {
        await adapter.onStreamError(message.externalChatId, errMsg);
      } catch {
        // info 忽略
      }

      throw error;
    }
  }

  /**
   * info 处理斜杠命令
   * 参考：Cherry Studio ChannelMessageHandler.handleCommand
   */
  async handleCommand(
    adapter: ChannelAdapter,
    command: ChannelCommandEvent,
  ): Promise<void> {
    try {
      const chatId = command.chatId;

      switch (command.command) {
        case 'new': {
          // info 创建新会话
          const newSessionId = await channelSessionMapper.reset(
            adapter.channelType,
            chatId,
          );
          const trackerKey = `${adapter.channelType}:${chatId}`;
          this.sessionTracker.set(trackerKey, newSessionId);
          this.evictSessionTracker();

          const newContent: OutboundContent = {
            type: 'text',
            text: '已创建新会话。',
          };
          await adapter.send({
            channelType: adapter.channelType,
            externalChatId: chatId,
            content: newContent,
            isStreaming: false,
          });
          break;
        }
        case 'compact': {
          // info 压缩会话（预留）
          const compactContent: OutboundContent = {
            type: 'text',
            text: '会话已压缩。',
          };
          await adapter.send({
            channelType: adapter.channelType,
            externalChatId: chatId,
            content: compactContent,
            isStreaming: false,
          });
          break;
        }
        case 'help': {
          // info 显示帮助
          const helpText = [
            '可用命令：',
            ...SLASH_COMMANDS.map((cmd) => `/${cmd.name} - ${cmd.description}`),
          ].join('\n');
          const helpContent: OutboundContent = { type: 'text', text: helpText };
          await adapter.send({
            channelType: adapter.channelType,
            externalChatId: chatId,
            content: helpContent,
            isStreaming: false,
          });
          break;
        }
        case 'whoami': {
          // info 显示当前聊天 ID
          const whoamiText = [
            `当前聊天 ID: \`${chatId}\``,
            '',
            '将此值添加到允许列表中即可接收通知。',
          ].join('\n');
          const whoamiContent: OutboundContent = {
            type: 'text',
            text: whoamiText,
          };
          await adapter.send({
            channelType: adapter.channelType,
            externalChatId: chatId,
            content: whoamiContent,
            isStreaming: false,
          });
          break;
        }
      }
    } catch (error) {
      console.error(
        '[ChannelMessageHandler] 命令处理失败:',
        command.command,
        error,
      );
      try {
        const errorContent: OutboundContent = {
          type: 'text',
          text: '⚠️ 命令处理失败，请稍后重试。',
        };
        await adapter.send({
          channelType: adapter.channelType,
          externalChatId: command.chatId,
          content: errorContent,
          isStreaming: false,
        });
      } catch {
        // info 忽略
      }
    }
  }

  // info 清理指定渠道的会话追踪
  clearSessionTracker(channelType: string): void {
    // info 中止活跃流
    for (const [key, sessionId] of this.sessionTracker) {
      if (key.startsWith(`${channelType}:`)) {
        this.sessionTracker.delete(key);
        this.abortSession(sessionId);
      }
    }
    for (const [key, batch] of this.pendingBatches) {
      if (key.startsWith(`${channelType}:`)) {
        clearTimeout(batch.timer);
        this.pendingBatches.delete(key);
        batch.resolvers.forEach((r) =>
          r.reject(new Error('Channel removed; batch discarded')),
        );
      }
    }
    for (const key of this.chatQueues.keys()) {
      if (key.startsWith(`${channelType}:`)) {
        this.chatQueues.delete(key);
      }
    }
  }

  // info 中止指定会话的活跃流
  abortSession(sessionId: string): boolean {
    const controller = this.activeAbortControllers.get(sessionId);
    if (!controller) return false;
    controller.abort();
    this.activeAbortControllers.delete(sessionId);
    return true;
  }

  // info 驱逐最旧的会话追踪条目
  private evictSessionTracker(): void {
    if (this.sessionTracker.size <= SESSION_TRACKER_MAX_SIZE) return;
    const excess = this.sessionTracker.size - SESSION_TRACKER_MAX_SIZE;
    const iter = this.sessionTracker.keys();
    for (let i = 0; i < excess; i++) {
      const { value } = iter.next();
      if (value) this.sessionTracker.delete(value);
    }
  }
}

// info 单例导出
export const channelMessageHandler = ChannelMessageHandler.getInstance();
