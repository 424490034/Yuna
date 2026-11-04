/**
 * onebotWakeCore：省 token 唤醒评分与缓冲窗口。
 *
 * 低价值群消息只入缓冲不触发模型轮次，命中 @、回复、命令、提问、
 * 私聊或价值分达到阈值时再唤醒，并带上近期缓冲作为上下文。
 */

/** 缓冲条目 */
export interface OneBotWakeBufferEntry {
  /** 发送者 QQ */
  userId: string;
  /** 发送者昵称 */
  senderName: string;
  /** 消息文本 */
  text: string;
  /** 收到时间 */
  receivedAt: number;
}

/** 唤醒评分输入 */
export interface OneBotWakeInput {
  /** 消息文本 */
  text: string;
  /** 是否群聊 */
  isGroup: boolean;
  /** 是否 @ 机器人或命中别名 */
  mentioned: boolean;
  /** 是否回复某条消息 */
  isReply: boolean;
  /** 唤醒价值阈值 */
  threshold: number;
}

/** 唤醒原因 */
export type OneBotWakeReason =
  | 'mention'
  | 'reply'
  | 'private'
  | 'command'
  | 'question'
  | 'score'
  | 'buffer';

/** 唤醒决策 */
export interface OneBotWakeDecision {
  /** 是否唤醒 */
  wake: boolean;
  /** 价值分 */
  score: number;
  /** 决策原因 */
  reason: OneBotWakeReason;
}

/** 提问特征 */
const QUESTION_PATTERN = /[?？]|吗|呢|怎么|如何|为什么|什么|多少|哪里|哪个|谁|请问/;

/** 高价值关键词 */
const VALUE_KEYWORDS = [
  '帮助',
  '问题',
  '报错',
  '错误',
  '建议',
  '帮忙',
  '总结',
  '翻译',
  '查',
  '找',
  '写',
];

/** 计算消息价值分 */
export function scoreOneBotWake(input: OneBotWakeInput): number {
  const text = input.text.trim();
  if (!text) {
    return 0;
  }
  let score = 0;
  if (input.mentioned) {
    score += 100;
  }
  if (input.isReply) {
    score += 80;
  }
  if (!input.isGroup) {
    score += 60;
  }
  if (text.startsWith('/')) {
    score += 90;
  }
  if (QUESTION_PATTERN.test(text)) {
    score += 50;
  }
  if (text.length >= Math.max(1, input.threshold)) {
    score += 30;
  }
  let keywordHits = 0;
  for (const keyword of VALUE_KEYWORDS) {
    if (text.includes(keyword)) {
      keywordHits += 1;
    }
  }
  score += Math.min(40, keywordHits * 20);
  return score;
}

/** 决定是否唤醒模型 */
export function decideOneBotWake(input: OneBotWakeInput): OneBotWakeDecision {
  const score = scoreOneBotWake(input);
  const text = input.text.trim();
  if (input.mentioned) {
    return { wake: true, score, reason: 'mention' };
  }
  if (input.isReply) {
    return { wake: true, score, reason: 'reply' };
  }
  if (!input.isGroup) {
    return { wake: true, score, reason: 'private' };
  }
  if (text.startsWith('/')) {
    return { wake: true, score, reason: 'command' };
  }
  if (QUESTION_PATTERN.test(text)) {
    return { wake: true, score, reason: 'question' };
  }
  if (score >= input.threshold) {
    return { wake: true, score, reason: 'score' };
  }
  return { wake: false, score, reason: 'buffer' };
}

/** 按会话维护的唤醒缓冲 */
export class OneBotWakeBuffer {
  /** 会话到缓冲条目的映射 */
  private readonly buckets = new Map<string, OneBotWakeBufferEntry[]>();

  /** 单会话最大条数 */
  private readonly maxPerChat: number;

  /** 条目有效期 */
  private readonly ttlMs: number;

  constructor(maxPerChat = 20, ttlMs = 5 * 60 * 1000) {
    this.maxPerChat = maxPerChat;
    this.ttlMs = ttlMs;
  }

  /** 写入一条缓冲，超出上限时丢弃最旧条目 */
  push(chatId: string, entry: OneBotWakeBufferEntry): void {
    const list = this.buckets.get(chatId) ?? [];
    list.push(entry);
    while (list.length > this.maxPerChat) {
      list.shift();
    }
    this.buckets.set(chatId, list);
  }

  /** 取出并清空未过期缓冲 */
  take(chatId: string, now = Date.now()): OneBotWakeBufferEntry[] {
    const list = this.buckets.get(chatId) ?? [];
    this.buckets.delete(chatId);
    return list.filter((entry) => now - entry.receivedAt <= this.ttlMs);
  }

  /** 清空指定会话缓冲 */
  clear(chatId: string): void {
    this.buckets.delete(chatId);
  }
}

/** 把缓冲上下文拼到当前消息前面 */
export function withBufferedContext(
  text: string,
  entries: OneBotWakeBufferEntry[],
): string {
  if (entries.length === 0) {
    return text;
  }
  const lines = entries.map(
    (entry) => `${entry.senderName}: ${entry.text}`,
  );
  return `[近期未处理群消息]\n${lines.join('\n')}\n[当前消息]\n${text}`;
}
