/**
 * 图片预算测试共用构造器 — providerImageBudgetCore / providerImageCountBudgetCore 单测共享
 * 提供图片块/文本块/工具结果块构造与消息级图片计数、字节统计工具。
 */
import type { ImageBudgetMessageLike } from '../../providerImageBudgetClampCore';

/** 构造 data URL 形态图片块（base64 载荷 size 字节） */
export function imagePart(size: number): Record<string, unknown> {
  return { type: 'image', image: `data:image/png;base64,${'A'.repeat(size)}` };
}

/** 构造纯文本块 */
export function textPart(text: string): Record<string, unknown> {
  return { type: 'text', text };
}

/** 构造仅含 file-data 图片的工具结果块（剔空后应补占位文本） */
export function bareToolResultPart(imageSize: number): Record<string, unknown> {
  return {
    type: 'tool-result',
    toolCallId: 'call-1',
    output: { type: 'content', value: [{ type: 'file-data', data: 'A'.repeat(imageSize), mediaType: 'image/png' }] },
  };
}

/** 构造带文本与 file-data 图片的工具结果块 */
export function toolResultPart(imageSize: number): Record<string, unknown> {
  return {
    type: 'tool-result',
    toolCallId: 'call-1',
    output: {
      type: 'content',
      value: [textPart('结果'), { type: 'file-data', data: 'A'.repeat(imageSize), mediaType: 'image/png' }],
    },
  };
}

/** 统计单条消息的图片块数量（image 块 + 工具结果内层 file-data） */
export function messageImageCount(message: ImageBudgetMessageLike | undefined): number {
  if (!message || !Array.isArray(message.content)) return 0;
  let count = 0;
  for (const part of message.content as ReadonlyArray<Record<string, unknown>>) {
    if (part.type === 'image') count += 1;
    if (part.type === 'tool-result' && part.output && typeof part.output === 'object') {
      const value = (part.output as Record<string, unknown>).value;
      if (Array.isArray(value)) {
        count += (value as ReadonlyArray<Record<string, unknown>>).filter((sub) => sub.type === 'file-data').length;
      }
    }
  }
  return count;
}

/** 统计消息数组图片块总数（assistant 输出图片不计） */
export function totalImageCount(messages: readonly ImageBudgetMessageLike[]): number {
  return messages.reduce(
    (sum, message) => (String(message.role) === 'assistant' ? sum : sum + messageImageCount(message)),
    0,
  );
}

/** 统计消息数组内全部图片 inline 字节（data URL 载荷 + file-data） */
export function totalImageBytes(messages: readonly ImageBudgetMessageLike[]): number {
  let total = 0;
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue;
    for (const part of message.content as ReadonlyArray<Record<string, unknown>>) {
      if (part.type === 'image' && typeof part.image === 'string' && part.image.startsWith('data:')) {
        total += part.image.length - part.image.indexOf(';base64,') - ';base64,'.length;
      }
      if (part.type === 'tool-result' && part.output && typeof part.output === 'object') {
        const value = (part.output as Record<string, unknown>).value;
        if (Array.isArray(value)) {
          for (const sub of value as ReadonlyArray<Record<string, unknown>>) {
            if (sub.type === 'file-data' && typeof sub.data === 'string') total += sub.data.length;
          }
        }
      }
    }
  }
  return total;
}
