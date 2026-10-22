/**
 * 消息历史变换（去重 + id 规范化）
 *
 * 口径：
 * - 相同 id 的重复消息只保留**最后一条**（后写覆盖，保证幂等重放）；
 * - 缺失 id 的消息按「角色 + 正文指纹」生成稳定 id；
 * - 顺序不变（只去重与补 id，不重排）。
 */

/** 可变换的消息最小形状 */
export interface TransformableMessage {
  /** 消息 id（缺省时自动生成） */
  id?: string;
  /** 角色 */
  role: string;
  /** 正文（字符串或结构化内容） */
  content: unknown;
}

/** 变换结论 */
export interface TransformMessagesResult<T extends TransformableMessage> {
  /** 变换后的消息序列 */
  messages: Array<T & { id: string }>;
  /** 被去重的消息数 */
  dedupedCount: number;
  /** 补齐 id 的消息数 */
  assignedIdCount: number;
}

/** 内容指纹（稳定序列化 + 滚动哈希） */
function contentFingerprint(content: unknown): string {
  let text: string;
  if (typeof content === 'string') {
    text = content;
  } else {
    try {
      text = JSON.stringify(content) ?? '';
    } catch {
      text = '';
    }
  }
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0;
  }
  return `${text.length}:${hash.toString(36)}`;
}

/**
 * 变换消息历史（去重 + 补 id）
 *
 * @param messages 原始消息序列
 * @returns 变换结论
 */
export function transformMessages<T extends TransformableMessage>(
  messages: readonly T[],
): TransformMessagesResult<T> {
  const byId = new Map<string, T & { id: string }>();
  let assignedIdCount = 0;
  let dedupedCount = 0;

  for (const message of messages) {
    let id = message.id?.trim() ?? '';
    if (!id) {
      id = `msg_${message.role}_${contentFingerprint(message.content)}`;
      assignedIdCount += 1;
    }
    if (byId.has(id)) {
      dedupedCount += 1;
    }
    byId.set(id, { ...message, id });
  }

  const result: Array<T & { id: string }> = [];
  for (const message of messages) {
    const id = message.id?.trim() || `msg_${message.role}_${contentFingerprint(message.content)}`;
    const current = byId.get(id);
    if (current && !result.includes(current)) {
      result.push(current);
    }
  }
  return { messages: result, dedupedCount, assignedIdCount };
}
