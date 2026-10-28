/**
 * ChannelMessageHandler — 渠道消息处理器
 *
 * 去重、批处理、命令与串行队列已下沉到 ChannelIngressCore；
 * 本类只负责安全包装、附件摄取、会话追踪与入站分发。
 */

import type {
  ChannelAdapter,
  ChannelCommandEvent,
  InboundMessage,
  InboundPart,
} from './types';
import { wrapExternalContent } from './security/ExternalContentGuard';
import { channelSessionMapper } from './ChannelSessionMapper';
import { ChannelIngressCore } from './ChannelIngressCore';
import {
  channelAttachmentIngestor,
  type ChannelAttachmentIngestor,
  type ChannelAttachmentRef,
} from './ChannelAttachmentIngestor';
// info 会话追踪最大条目数
const SESSION_TRACKER_MAX_SIZE = 500;
// info 处理器依赖（便于单测注入）
export interface ChannelMessageHandlerDeps {
  // info 统一入站核心
  ingress?: ChannelIngressCore;
  // info 附件摄取器
  ingestor?: ChannelAttachmentIngestor;
}

// info 内容准备结果
interface PreparedContent {
  // info 原始文本
  text: string;
  // info 附件失败降级文本
  failures: string[];
  // info 成功落盘的附件引用
  refs: ChannelAttachmentRef[];
}

// info 判断是否为待下载附件 part
function isAttachmentPart(
  part: InboundPart,
): part is Extract<InboundPart, { type: 'image' | 'file' }> {
  return part.type === 'image' || part.type === 'file';
}

// info 读取附件鉴权头（平台私有 URL 需要）
function resolveAttachmentHeaders(
  rawMetadata: Record<string, unknown> | undefined,
): Record<string, string> | undefined {
  const raw = rawMetadata?.attachmentHeaders;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string') headers[key] = value;
  }
  return Object.keys(headers).length > 0 ? headers : undefined;
}

/**
 * info 渠道消息处理器
 */
export class ChannelMessageHandler {
  // info 单例
  private static instance: ChannelMessageHandler | null = null;
  // info 会话追踪：`${channelType}:${externalChatId}` → sessionId
  private readonly sessionTracker = new Map<string, string>();
  // info 活跃会话的 abort 控制器
  private readonly activeAbortControllers = new Map<string, AbortController>();
  // info 统一入站核心
  private readonly ingress: ChannelIngressCore;
  // info 附件摄取器
  private readonly ingestor: ChannelAttachmentIngestor;

  constructor(deps: ChannelMessageHandlerDeps = {}) {
    this.ingress = deps.ingress ?? new ChannelIngressCore();
    this.ingestor = deps.ingestor ?? channelAttachmentIngestor;
  }

  // info 获取单例
  static getInstance(): ChannelMessageHandler {
    if (!ChannelMessageHandler.instance) {
      ChannelMessageHandler.instance = new ChannelMessageHandler();
    }
    return ChannelMessageHandler.instance;
  }

  // info 处理入站消息（去重 + 批处理 + 命令 + 附件 + 分发）
  handleIncoming(
    adapter: ChannelAdapter,
    message: InboundMessage,
    accountId = '',
  ): Promise<void> {
    return this.ingress.ingest(adapter, message, {
      accountId,
      dispatch: (currentAdapter, currentMessage) =>
        this.dispatchSafely(currentAdapter, currentMessage),
    });
  }

  // info 分发失败时通知用户并继续抛出，保持队列失败语义
  private async dispatchSafely(
    adapter: ChannelAdapter,
    message: InboundMessage,
  ): Promise<void> {
    try {
      await this.processIncoming(adapter, message);
    } catch (error) {
      const messageText =
        '[ChannelMessageHandler] 处理消息失败: ' +
        (error instanceof Error ? error.message : String(error));
      console.error(messageText);
      try {
        await adapter.send({
          channelType: adapter.channelType,
          externalChatId: message.externalChatId,
          content: { type: 'text', text: '⚠️ 处理消息时发生错误，请稍后重试。' },
          isStreaming: false,
        });
      } catch {
        // info 通知失败不阻塞队列
      }
      throw error;
    }
  }

  // info 包装外部内容并分发到适配器入站处理器
  private async processIncoming(
    adapter: ChannelAdapter,
    message: InboundMessage,
  ): Promise<void> {
    const prepared = await this.prepareContent(message);
    const text = [prepared.text, ...prepared.failures]
      .filter((item) => item.trim())
      .join('\n');
    if (!text.trim() && prepared.refs.length === 0) return;

    const securedContent = wrapExternalContent(text, {
      chatId: message.externalChatId,
      userId: message.externalUserId,
      userName: message.senderName ?? 'Unknown',
      channelType: adapter.channelType,
    });
    await channelSessionMapper.resolve(adapter.channelType, message.externalChatId);

    // info 保留原始附件 part，legacy 链路仍可统计附件数量
    const attachmentParts = message.parts.filter(isAttachmentPart);
    await adapter.emitInbound({
      ...message,
      parts: [{ type: 'text', text: securedContent }, ...attachmentParts],
      rawMetadata:
        prepared.refs.length > 0
          ? { ...message.rawMetadata, channelAttachments: prepared.refs }
          : message.rawMetadata,
    });
  }

  // info 提取文本并摄取图片 / 文件附件
  private async prepareContent(message: InboundMessage): Promise<PreparedContent> {
    const text = message.parts
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join('\n');
    const headers = resolveAttachmentHeaders(message.rawMetadata);
    const attachmentParts = message.parts.filter(isAttachmentPart);
    if (attachmentParts.length === 0) {
      return { text, failures: [], refs: [] };
    }

    const results = await this.ingestor.ingestMany(
      attachmentParts.map((part) => ({
        url: part.url,
        kind: part.type,
        name: part.type === 'file' ? part.filename : undefined,
        mimeType: part.mimeType,
        headers,
      })),
    );

    const failures: string[] = [];
    const refs: ChannelAttachmentRef[] = [];
    for (const result of results) {
      if (result.kind === 'text') {
        failures.push(result.text);
      } else {
        refs.push(result);
      }
    }
    return { text, failures, refs };
  }

  // info 兼容旧调用：直接执行斜杠命令
  async handleCommand(
    adapter: ChannelAdapter,
    command: ChannelCommandEvent,
    accountId = '',
  ): Promise<void> {
    const { executeChannelCommand } = await import('./ChannelCommandCore');
    await executeChannelCommand({
      adapter,
      channelType: adapter.channelType,
      accountId,
      chatId: command.chatId,
      userId: command.userId,
      userName: command.userName,
      command: command.command,
      args: command.args,
    });
  }

  // info 清理指定渠道的会话追踪与待处理批次
  clearSessionTracker(channelType: string): void {
    for (const [key, sessionId] of this.sessionTracker) {
      if (key.startsWith(`${channelType}:`)) {
        this.sessionTracker.delete(key);
        this.abortSession(sessionId);
      }
    }
    this.ingress.clearChannel(channelType);
  }

  // info 中止指定会话的活跃流
  abortSession(sessionId: string): boolean {
    const controller = this.activeAbortControllers.get(sessionId);
    if (!controller) return false;
    controller.abort();
    this.activeAbortControllers.delete(sessionId);
    return true;
  }

  // info 记录会话追踪并驱逐最旧条目
  rememberSession(channelType: string, chatId: string, sessionId: string): void {
    this.sessionTracker.set(`${channelType}:${chatId}`, sessionId);
    if (this.sessionTracker.size <= SESSION_TRACKER_MAX_SIZE) return;
    const excess = this.sessionTracker.size - SESSION_TRACKER_MAX_SIZE;
    const iterator = this.sessionTracker.keys();
    for (let index = 0; index < excess; index += 1) {
      const { value } = iterator.next();
      if (value) this.sessionTracker.delete(value);
    }
  }
}

// info 单例导出
export const channelMessageHandler = ChannelMessageHandler.getInstance();
