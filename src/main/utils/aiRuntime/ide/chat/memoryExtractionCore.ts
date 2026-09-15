/**
 * memoryExtractionCore — 会话记忆抽取源纯核心（洋葱圈 Core 层）：
 * 抽取源裁剪：assistant 消息先展开为可读轨迹（structuredAssistantCore 的可读视图），
 * 再按预算从最新向前收取（对齐 Async clipText 语义），
 * 防止序列化 JSON 噪声挤占抽取源字符预算、导致模型无法提取记忆。
 */

import { flattenStructuredAssistantText } from './structuredAssistantCore';

/** 抽取源容量常量（对齐原版：≤12 条 / 16000 字符） */
export const MEMORY_SOURCE_MAX_MESSAGES = 12;
export const MEMORY_SOURCE_MAX_CHARS = 16_000;

/** 抽取源消息（自基线起的非系统消息，调用方传入落库原文） */
export type MemorySourceMessage = {
  role: 'user' | 'assistant';
  content: string;
};

/**
 * 抽取源裁剪纯函数：assistant 消息先展开为可读轨迹，再按字符预算从最新向前收取；
 * 超长消息超过剩余预算时截断保留前段而非整条丢弃，避免 JSON/工具噪声挤掉全部历史
 */
export function collectBaselineMemoryMessages(
  messages: MemorySourceMessage[],
  maxChars: number = MEMORY_SOURCE_MAX_CHARS,
  maxMessages: number = MEMORY_SOURCE_MAX_MESSAGES,
): MemorySourceMessage[] {
  // info assistant 统一展开（结构化 JSON → 可读轨迹）；user 消息本身为纯文本原样保留
  const expanded = messages.map((m) => ({
    role: m.role,
    content:
      m.role === 'assistant'
        ? flattenStructuredAssistantText(m.content)
        : m.content,
  }));
  const recent = expanded.slice(-maxMessages);
  const picked: MemorySourceMessage[] = [];
  let total = 0;
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const msg = recent[i];
    if (!msg) {
      continue;
    }
    const remaining = maxChars - total;
    if (remaining <= 0) {
      break;
    }
    // 超出剩余预算的消息截断保留前段（保留开头信息密度更高的部分）
    const content =
      msg.content.length > remaining
        ? `${msg.content.slice(0, remaining)}…（已截断）`
        : msg.content;
    total += content.length;
    picked.unshift({ role: msg.role, content });
  }
  return picked;
}
