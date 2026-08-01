// info 实体引用上下文构建器
// info 构建 @ 引用实体的提示文本，获取会话历史记录并格式化为模型可读的上下文块
// info 基于 Cherry Studio entityReferenceContext.ts 设计迁移

// info 引用转录条目
export interface ReferenceTranscriptEntry {
  role: string;
  text: string;
}

// info 实体引用目标类型
export type EntityReferenceTarget =
  | { entityType: 'topic'; id: string; name: string }
  | { entityType: 'session'; id: string; name: string; agentId: string | null };

// info 引用上下文最大字符数
export const REFERENCE_CONTEXT_MAX_TOTAL_CHARS = 8000;

// info 单条消息最大字符数
export const REFERENCE_CONTEXT_MAX_MESSAGE_CHARS = 2000;

// info 引用上下文最大消息数
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const REFERENCE_CONTEXT_MAX_MESSAGES = 200;

// info 纯格式化函数：将转录条目列表格式化为带上限的上下文块
// info 仅保留 user/assistant 条目，按时间倒序取最新消息，控制在字符预算内
export function buildEntityReferencePromptText(options: {
  name: string;
  entityType: 'topic' | 'session';
  entries: readonly ReferenceTranscriptEntry[];
  maxTotalChars?: number;
  maxMessageChars?: number;
}): string {
  const maxTotal = options.maxTotalChars ?? REFERENCE_CONTEXT_MAX_TOTAL_CHARS;
  const maxPerMessage = options.maxMessageChars ?? REFERENCE_CONTEXT_MAX_MESSAGE_CHARS;
  const usable = options.entries.filter(
    (entry) => (entry.role === 'user' || entry.role === 'assistant') && entry.text.trim().length > 0,
  );

  const kept: string[] = [];
  let used = 0;
  for (let index = usable.length - 1; index >= 0; index--) {
    const entry = usable[index];
    const text = entry.text.length > maxPerMessage ? `${entry.text.slice(0, maxPerMessage)}…` : entry.text;
    const block = `[${entry.role}]\n${text}`;
    if (kept.length > 0 && used + block.length > maxTotal) break;
    kept.unshift(block);
    used += block.length + 2;
  }

  const openTag = `<referenced-conversation type="${options.entityType}" name="${options.name.replace(/"/g, "'")}">`;
  const body = kept.length > 0 ? kept.join('\n\n') : '[empty]';
  const note =
    kept.length < usable.length ? `\n[showing the ${kept.length} most recent of ${usable.length} messages]\n` : '\n';
  return `${openTag}${note}${body}\n</referenced-conversation>`;
}

// info 获取引用实体的提示文本
// info 从 topic 或 agent session 获取最新消息，格式化为模型可读的上下文块
// info TODO: 接入真实的消息获取 API（getTopicMessages / getAgentSessionMessagesForExport）
export async function fetchEntityReferencePromptText(
  target: EntityReferenceTarget,
  options: { maxTotalChars?: number } = {},
): Promise<string> {
  // info TODO: 接入真实的消息获取 API
  // info 当前返回占位文本，后续需连接 topic/session 的消息查询接口
  const messages: ReferenceTranscriptEntry[] = [];

  const maxTotalChars = Math.min(
    options.maxTotalChars ?? REFERENCE_CONTEXT_MAX_TOTAL_CHARS,
    REFERENCE_CONTEXT_MAX_TOTAL_CHARS,
  );
  return buildEntityReferencePromptText({
    name: target.name,
    entityType: target.entityType,
    entries: messages,
    maxTotalChars,
    maxMessageChars: Math.min(maxTotalChars, REFERENCE_CONTEXT_MAX_MESSAGE_CHARS),
  });
}