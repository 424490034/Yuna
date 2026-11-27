/**
 * subagentMidTurnCompactCore — 子代理请求预算耗尽前的轮内压缩（纯逻辑）。
 *
 * 保留最近消息与工具配对结构，只把较早的大段正文/工具结果替换为截断占位，
 * 为强制收尾腾出上下文空间，避免直接硬停把产出拦腰截断。
 */

import type { ModelMessage } from 'ai';

/** 轮内压缩选项 */
export interface SubagentMidTurnCompactOptions {
  /** 较早文本消息保留字符上限（缺省 1200） */
  maxTextChars?: number;
  /** 较早工具结果保留字符上限（缺省 600） */
  maxToolChars?: number;
  /** 尾部原样保留的消息条数（缺省 4） */
  keepRecent?: number;
}

/** 轮内压缩结果 */
export interface SubagentMidTurnCompactResult {
  /** 压缩后的消息（无改动时与原数组同引用） */
  messages: ModelMessage[];
  /** 被改写的消息/片段数 */
  compressedCount: number;
  /** 释放的字符数 */
  savedChars: number;
}

/**
 * 截断文本并标记省略量。
 * @param text 原文
 * @param maxChars 保留上限
 * @returns 截断文本与释放字符数
 */
function clipText(text: string, maxChars: number): { text: string; saved: number } {
  if (maxChars <= 0 || text.length <= maxChars) {
    return { text, saved: 0 };
  }
  const omitted = text.length - maxChars;
  return { text: `${text.slice(0, maxChars)}\n…[轮内压缩省略 ${omitted} 字符]`, saved: omitted };
}

/** 内容块最小形状 */
interface ContentPartLike {
  type?: string;
  text?: string;
  output?: unknown;
}

/**
 * 压缩 tool-result 载荷中的文本。
 * @param output 工具输出
 * @param maxChars 保留上限
 * @returns 压缩后的输出与释放字符数
 */
function clipToolOutput(
  output: unknown,
  maxChars: number,
): { output: unknown; saved: number } {
  if (typeof output === 'string') {
    const clipped = clipText(output, maxChars);
    return { output: clipped.text, saved: clipped.saved };
  }
  if (output && typeof output === 'object' && !Array.isArray(output)) {
    const record = output as Record<string, unknown>;
    if (typeof record.value === 'string') {
      const clipped = clipText(record.value, maxChars);
      if (clipped.saved > 0) {
        return { output: { ...record, value: clipped.text }, saved: clipped.saved };
      }
    }
  }
  return { output, saved: 0 };
}

/**
 * 轮内压缩子代理消息：尾部保留原样，较早的大段正文与工具结果截断。
 * @param messages 本步请求消息
 * @param options 保留上限
 * @returns 压缩结果
 */
export function compressSubagentMidTurnMessages(
  messages: ModelMessage[],
  options?: SubagentMidTurnCompactOptions,
): SubagentMidTurnCompactResult {
  const maxTextChars = Math.max(0, Math.floor(options?.maxTextChars ?? 1_200));
  const maxToolChars = Math.max(0, Math.floor(options?.maxToolChars ?? 600));
  const keepRecent = Math.max(0, Math.floor(options?.keepRecent ?? 4));
  const boundary = Math.max(0, messages.length - keepRecent);
  let compressedCount = 0;
  let savedChars = 0;
  let changed = false;
  const next = messages.map((message, index) => {
    if (index >= boundary || message.role === 'system') {
      return message;
    }
    if (typeof message.content === 'string') {
      const clipped = clipText(message.content, maxTextChars);
      if (clipped.saved === 0) {
        return message;
      }
      compressedCount += 1;
      savedChars += clipped.saved;
      changed = true;
      return { ...message, content: clipped.text } as ModelMessage;
    }
    if (!Array.isArray(message.content)) {
      return message;
    }
    let partChanged = false;
    const parts = message.content.map((part) => {
      const shaped = part as unknown as ContentPartLike;
      if (shaped.type === 'text' && typeof shaped.text === 'string') {
        const clipped = clipText(shaped.text, maxTextChars);
        if (clipped.saved > 0) {
          partChanged = true;
          savedChars += clipped.saved;
          return { ...shaped, text: clipped.text } as unknown as typeof part;
        }
      }
      if (shaped.type === 'tool-result') {
        const clipped = clipToolOutput(shaped.output, maxToolChars);
        if (clipped.saved > 0) {
          partChanged = true;
          savedChars += clipped.saved;
          return { ...shaped, output: clipped.output } as unknown as typeof part;
        }
      }
      return part;
    });
    if (!partChanged) {
      return message;
    }
    compressedCount += 1;
    changed = true;
    return { ...message, content: parts } as ModelMessage;
  });
  return {
    messages: changed ? next : messages,
    compressedCount,
    savedChars,
  };
}
