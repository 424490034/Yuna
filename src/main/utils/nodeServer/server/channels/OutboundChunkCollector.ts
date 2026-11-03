import type { ChannelAdapter, OutboundMessage, OutboundContent, StreamChunk } from './types';
import { sanitizeChannelOutput } from './security/OutputSanitizer';

// info 出站 chunk 收集器
// info 处理流式 chunk → 渠道消息的转换
class OutboundChunkCollector {
  // info 收集中的流式会话
  private activeStreams: Map<string, {
    // info 收集的 chunks
    chunks: StreamChunk[];
    // info 适配器引用
    adapter: ChannelAdapter;
    // info 目标 chatId
    targetChatId: string;
    // info 内部 messageId
    internalMessageId: string;
    // info 上次发送时间
    lastSentAt: number;
    // info 收集开始时间
    startedAt: number;
  }> = new Map();

  // info 生成流 key
  private streamKey(channelType: string, chatId: string): string {
    return `${channelType}:${chatId}`;
  }

  // info 开始收集流式消息
  // info 返回内部 messageId
  async startStream(
    adapter: ChannelAdapter,
    targetChatId: string,
    initialContent: OutboundContent,
  ): Promise<string> {
    const internalMessageId = `${adapter.channelType}-${targetChatId}-${Date.now()}`;

    // info 发送初始消息
    const result = await adapter.send({
      channelType: adapter.channelType,
      externalChatId: targetChatId,
      content: initialContent,
      isStreaming: true,
      internalMessageId,
    });

    this.activeStreams.set(this.streamKey(adapter.channelType, targetChatId), {
      chunks: [],
      adapter,
      targetChatId,
      internalMessageId: result.internalMessageId,
      lastSentAt: Date.now(),
      startedAt: Date.now(),
    });

    return result.internalMessageId;
  }

  // info 添加 chunk 到流
  addChunk(channelType: string, chatId: string, chunk: StreamChunk): void {
    const key = this.streamKey(channelType, chatId);
    const stream = this.activeStreams.get(key);

    if (!stream) {
      return;
    }

    // info 对文本 chunk 进行脱敏处理
    if (chunk.type === 'text-delta' && chunk.textDelta) {
      const sanitized = sanitizeChannelOutput(chunk.textDelta);
      chunk = { ...chunk, textDelta: sanitized.text };
    }

    stream.chunks.push(chunk);

    // info 按 throttle 间隔发送更新
    const now = Date.now();
    const throttleMs = stream.adapter.capabilities.streamThrottleMs;

    if (now - stream.lastSentAt >= throttleMs) {
      this.flushStreamUpdate(key);
    }
  }

  // info 刷新流更新
  private async flushStreamUpdate(streamKey: string): Promise<void> {
    const stream = this.activeStreams.get(streamKey);
    if (!stream || stream.chunks.length === 0) {
      return;
    }

    // info 收集所有文本增量
    const text = stream.chunks
      .filter((c) => c.type === 'text-delta' && c.textDelta)
      .map((c) => c.textDelta as string)
      .join('');

    if (text.length > 0) {
      const content: OutboundContent = stream.adapter.capabilities.supportsMarkdown
        ? { type: 'markdown', text }
        : { type: 'text', text };

      try {
        await stream.adapter.update(stream.internalMessageId, content);
      } catch {
        // info 更新失败不阻塞
      }
    }

    stream.lastSentAt = Date.now();
  }

  // info 完成流式收集
  async finishStream(channelType: string, chatId: string): Promise<OutboundMessage> {
    const key = this.streamKey(channelType, chatId);
    const stream = this.activeStreams.get(key);

    if (!stream) {
      return {
        channelType,
        externalChatId: chatId,
        content: { type: 'text', text: '' },
        isStreaming: false,
      };
    }

    // info 先刷新最后的更新
    await this.flushStreamUpdate(key);

    // info 收集所有文本
    const text = stream.chunks
      .filter((c) => c.type === 'text-delta' && c.textDelta)
      .map((c) => c.textDelta as string)
      .join('');

    // info 对最终文本进行脱敏处理
    const { text: sanitizedText } = sanitizeChannelOutput(text);

    const content: OutboundContent = stream.adapter.capabilities.supportsMarkdown
      ? { type: 'markdown', text: sanitizedText }
      : { type: 'text', text: sanitizedText };

    this.activeStreams.delete(key);

    return {
      channelType,
      externalChatId: chatId,
      content,
      isStreaming: false,
      internalMessageId: stream.internalMessageId,
    };
  }

  // info 收集并一次性发送（非流式渠道）
  async collectAndSend(
    chunks: StreamChunk[],
    adapter: ChannelAdapter,
    targetChatId: string,
    options: { suppressVoice?: boolean } = {},
  ): Promise<void> {
    const text = chunks
      .filter((c) => c.type === 'text-delta' && c.textDelta)
      .map((c) => c.textDelta as string)
      .join('');

    // info 对合并文本进行脱敏处理
    const { text: sanitizedText } = sanitizeChannelOutput(text);

    const content: OutboundContent = adapter.capabilities.supportsMarkdown
      ? { type: 'markdown', text: sanitizedText }
      : { type: 'text', text: sanitizedText };

    // info 切分优先委托适配器（结构感知），缺省退回按长度朴素切分
    const maxLength = adapter.capabilities.maxMessageLength;
    const textContent = content.text;
    const customParts = adapter.splitOutboundMessage?.(textContent);
    const parts =
      customParts ??
      (textContent.length > maxLength ? this.splitText(textContent, maxLength) : [textContent]);
    for (const part of parts) {
      await adapter.send({
        channelType: adapter.channelType,
        externalChatId: targetChatId,
        content: { ...content, text: part },
        isStreaming: false,
        ...(options.suppressVoice === true ? { suppressVoice: true } : {}),
      });
    }
  }

  // info 按长度切分文本
  private splitText(text: string, maxLength: number): string[] {
    const parts: string[] = [];
    let remaining = text;

    while (remaining.length > 0) {
      if (remaining.length <= maxLength) {
        parts.push(remaining);
        break;
      }

      let splitIndex = remaining.lastIndexOf('\n', maxLength);
      if (splitIndex === -1 || splitIndex < maxLength / 2) {
        splitIndex = maxLength;
      }

      parts.push(remaining.slice(0, splitIndex));
      remaining = remaining.slice(splitIndex).trimStart();
    }

    return parts;
  }
}

// info 单例导出
export const outboundChunkCollector = new OutboundChunkCollector();