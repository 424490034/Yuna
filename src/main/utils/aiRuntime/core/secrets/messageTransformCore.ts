/**
 * 入站消息凭据还原：只还原模型自己生成的可见内容。
 *
 * 口径：
 * - assistant 正文与模型撰写的压缩摘要可还原；
 * - user / toolResult / developer 等用户或工具来源的消息永不走还原，避免原文中的伪造占位被替换；
 * - thinking、签名与图片等不透明数据原样保留。
 */

/** 压缩提示元数据最小形状 */
export interface InboundCompactionMetaLike {
  /** 压缩来源：summary=模型摘要 */
  level?: string;
  /** 折叠态显示摘要 */
  displaySummary?: string;
}

/** 可还原消息最小形状 */
export interface InboundMessageLike {
  /** 消息角色 */
  role: string;
  /** 正文（字符串或结构化内容块） */
  content?: unknown;
  /** 压缩提示元数据（摘要消息携带） */
  meta?: {
    /** 压缩提示 */
    compaction?: InboundCompactionMetaLike;
  };
}

/** 文本内容块最小形状 */
interface TextBlockLike {
  /** 块类型 */
  type?: unknown;
  /** 文本 */
  text?: unknown;
}

/** 判定消息是否允许入站还原 */
export function isInboundRestorableMessage(message: InboundMessageLike): boolean {
  if (message.role === 'assistant') {
    return true;
  }
  const compaction = message.meta?.compaction;
  return compaction?.level === 'summary';
}

/** 还原字符串或内容块数组中的文本 */
function restoreContent(content: unknown, restore: (text: string) => string): unknown {
  if (typeof content === 'string') {
    return restore(content);
  }
  if (!Array.isArray(content)) {
    return content;
  }
  let changed = false;
  const blocks = content.map((block) => {
    if (
      block !== null &&
      typeof block === 'object' &&
      (block as TextBlockLike).type === 'text' &&
      typeof (block as TextBlockLike).text === 'string'
    ) {
      const current = (block as TextBlockLike).text as string;
      const restored = restore(current);
      if (restored === current) {
        return block;
      }
      changed = true;
      return { ...(block as object), text: restored };
    }
    return block;
  });
  return changed ? blocks : content;
}

/**
 * 按角色边界还原入站消息。
 *
 * @param messages 消息序列
 * @param restore 凭据占位还原函数
 * @returns 还原后的消息序列（无变化时返回原引用）
 */
export function restoreInboundMessages<T extends InboundMessageLike>(
  messages: readonly T[],
  restore: (text: string) => string,
): T[] {
  let changed = false;
  const next = messages.map((message) => {
    if (!isInboundRestorableMessage(message)) {
      return message;
    }
    const content = restoreContent(message.content, restore);
    const compaction = message.meta?.compaction;
    const nextDisplaySummary =
      compaction?.displaySummary === undefined ? undefined : restore(compaction.displaySummary);
    const contentChanged = content !== message.content;
    const summaryChanged =
      nextDisplaySummary !== undefined && nextDisplaySummary !== compaction?.displaySummary;
    if (!contentChanged && !summaryChanged) {
      return message;
    }
    changed = true;
    return {
      ...message,
      ...(contentChanged ? { content } : {}),
      ...(summaryChanged ? { meta: { ...message.meta, compaction: { ...compaction, displaySummary: nextDisplaySummary } } } : {}),
    } as T;
  });
  return changed ? next : (messages as T[]);
}
