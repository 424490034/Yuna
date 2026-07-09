import type { InboundMessage, OutboundMessage, ChannelAdapter, ChannelCapability, StreamChunk } from './types';

// info 渠道消息归一化器
// info 将渠道消息与 AiRuntimeCore 的 YuanUIMessage 格式互转
class ChannelNormalizer {
  // info 将 InboundMessage 转为 YuanUIMessage[]（用于 AiRuntimeCore 输入）
  toYuanUIMessages(inbound: InboundMessage): Array<{ role: string; content: string | Array<{ type: string; [key: string]: unknown }> }> {
    const contentParts: Array<{ type: string; [key: string]: unknown }> = [];

    for (const part of inbound.parts) {
      if (part.type === 'text') {
        contentParts.push({ type: 'text', text: part.text });
      } else if (part.type === 'image') {
        contentParts.push({
          type: 'image',
          image: part.url,
          mimeType: part.mimeType || 'image/png',
        });
      } else if (part.type === 'file') {
        contentParts.push({
          type: 'file',
          url: part.url,
          filename: part.filename,
          mimeType: part.mimeType,
        });
      }
    }

    return [
      {
        role: 'user',
        content: contentParts.length === 1 && contentParts[0].type === 'text'
          ? (contentParts[0].text as string)
          : contentParts,
      },
    ];
  }

  // info 将 AI 流式 chunk 收集为 OutboundMessage
  fromChunks(
    chunks: StreamChunk[],
    adapter: ChannelAdapter,
    targetChatId: string,
  ): OutboundMessage {
    // info 收集所有文本增量
    const textParts: string[] = [];
    let hasError = false;
    let errorMessage = '';

    for (const chunk of chunks) {
      if (chunk.type === 'text-delta' && chunk.textDelta) {
        textParts.push(chunk.textDelta);
      } else if (chunk.type === 'error' && chunk.error) {
        hasError = true;
        errorMessage = chunk.error;
      }
    }

    const fullText = hasError ? errorMessage : textParts.join('');

    // info 按渠道能力选择内容格式
    const content = adapter.capabilities.supportsMarkdown
      ? { type: 'markdown' as const, text: fullText }
      : { type: 'text' as const, text: fullText };

    return {
      channelType: adapter.channelType,
      externalChatId: targetChatId,
      content,
      isStreaming: false,
    };
  }

  // info 按渠道长度限制切分消息
  splitByLength(text: string, maxLength: number): string[] {
    if (text.length <= maxLength) {
      return [text];
    }

    const parts: string[] = [];
    let remaining = text;

    while (remaining.length > 0) {
      if (remaining.length <= maxLength) {
        parts.push(remaining);
        break;
      }

      // info 在 maxLength 处找最近的换行符切分
      let splitIndex = remaining.lastIndexOf('\n', maxLength);
      if (splitIndex === -1 || splitIndex < maxLength / 2) {
        // info 找不到合适的换行符，按 maxLength 切分
        splitIndex = maxLength;
      }

      parts.push(remaining.slice(0, splitIndex));
      remaining = remaining.slice(splitIndex).trimStart();
    }

    return parts;
  }

  // info 检查能力降级
  checkCapabilityDegradation(
    inbound: InboundMessage,
    capabilities: ChannelCapability,
  ): {
    degraded: boolean;
    warnings: string[];
  } {
    const warnings: string[] = [];

    for (const part of inbound.parts) {
      if (part.type === 'image' && !capabilities.supportsImage) {
        warnings.push('该渠道不支持图片输入，图片将被忽略');
      }
      if (part.type === 'file' && !capabilities.supportsFile) {
        warnings.push('该渠道不支持文件附件，文件将被忽略');
      }
    }

    return {
      degraded: warnings.length > 0,
      warnings,
    };
  }
}

// info 单例导出
export const channelNormalizer = new ChannelNormalizer();