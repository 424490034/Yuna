// info 实体引用上下文构建器
// info 构建 @ 引用实体的提示文本，获取会话历史记录并格式化为模型可读的上下文块
// info 参考 entityReferenceContext.ts 设计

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

import { fetchTranscript } from '../../quickPanel/fetchTranscript';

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
export async function fetchEntityReferencePromptText(
  target: EntityReferenceTarget,
  options: { maxTotalChars?: number } = {},
): Promise<string> {
  try {
    const featureType = target.entityType === 'topic' ? 'topic' : 'agent';
    const transcript = await fetchTranscript(target.id, featureType);

    if (!transcript) {
      return buildEntityReferencePromptText({
        name: target.name,
        entityType: target.entityType,
        entries: [],
        maxTotalChars: Math.min(
          options.maxTotalChars ?? REFERENCE_CONTEXT_MAX_TOTAL_CHARS,
          REFERENCE_CONTEXT_MAX_TOTAL_CHARS,
        ),
      });
    }

    // 将 transcript preview 转换为 ReferenceTranscriptEntry
    const entries: ReferenceTranscriptEntry[] = transcript.preview
      .split('\n')
      .filter(line => line.trim().length > 0)
      .map((line) => {
        const role = line.startsWith('用户:') ? 'user' : 'assistant';
        const text = line.replace(/^(用户|AI):\s*/, '');
        return { role, text };
      });

    return buildEntityReferencePromptText({
      name: target.name,
      entityType: target.entityType,
      entries,
      maxTotalChars: Math.min(
        options.maxTotalChars ?? REFERENCE_CONTEXT_MAX_TOTAL_CHARS,
        REFERENCE_CONTEXT_MAX_TOTAL_CHARS,
      ),
    });
  } catch {
    // 加载失败时返回空上下文
    return buildEntityReferencePromptText({
      name: target.name,
      entityType: target.entityType,
      entries: [],
      maxTotalChars: Math.min(
        options.maxTotalChars ?? REFERENCE_CONTEXT_MAX_TOTAL_CHARS,
        REFERENCE_CONTEXT_MAX_TOTAL_CHARS,
      ),
    });
  }
}