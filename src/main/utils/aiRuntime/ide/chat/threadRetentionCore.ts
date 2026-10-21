/**
 * threadRetentionCore — 会话线程保留与降级纯核心（洋葱圈 Core 层）
 *
 * 语义（压缩而非丢弃）：超限线程不被删除，而是把消息正文
 * 降级为归档引用（保留条数、角色与时间序），完整原文写入归档文件，可随时回读。
 * 这样既压住常驻内存与落盘体积，又不丢用户历史。
 */

/** 保留的完整线程数（超出者降级为归档引用） */
export const THREAD_KEEP_FULL = 20;

/** 单线程消息字节上限（超出部分按最旧优先降级） */
export const THREAD_MESSAGE_BYTES_LIMIT = 8 * 1024 * 1024;

/** 降级后的正文占位文案 */
export const THREAD_DOWNGRADE_NOTICE = '[历史内容已归档]';

/** 线程视图（供保留判定） */
export interface ThreadRetentionView {
  /** 线程 id */
  id: string;
  /** 最近更新时间（毫秒） */
  updatedAt: number;
  /** 消息体字节估算 */
  bytes: number;
}

/** 消息视图（供降级计划） */
export interface ThreadMessageView {
  /** 消息 id */
  id: string;
  /** 角色 */
  role: string;
  /** 正文长度（字符） */
  contentLength: number;
}

/** 降级计划结果 */
export interface ThreadDowngradePlan {
  /** 是否需要降级 */
  downgrade: boolean;
  /** 需降级的消息下标集合（自最旧起） */
  downgradeIndexes: number[];
  /** 归档文件相对路径（降级时生成） */
  archiveRelPath: string;
  /** 降级后仍保留的正文总字符数 */
  retainedChars: number;
}

/** 判定应降级的线程 id（超出保留数时，最旧优先） */
export function selectThreadsToDowngrade(
  threads: readonly ThreadRetentionView[],
  keep: number = THREAD_KEEP_FULL,
): string[] {
  const sorted = [...threads].sort((a, b) => a.updatedAt - b.updatedAt);
  if (sorted.length <= keep) {
    return [];
  }
  return sorted.slice(0, sorted.length - keep).map((thread) => thread.id);
}

/**
 * 生成线程内消息降级计划：
 * 线程体量超限时，从最旧消息开始降级，直到剩余正文不超过限额；
 * 全部降级也不超过限额时（消息数极少但单条巨大），降级该线程全部消息。
 */
export function planThreadDowngrade(
  threadId: string,
  messages: readonly ThreadMessageView[],
  threadBytes: number,
  limitBytes: number = THREAD_MESSAGE_BYTES_LIMIT,
): ThreadDowngradePlan {
  const archiveRelPath = `.yuna/archives/${threadId}.json`;
  if (threadBytes <= limitBytes) {
    return { downgrade: false, downgradeIndexes: [], archiveRelPath, retainedChars: 0 };
  }
  const order = messages
    .map((message, index) => ({ index, length: message.contentLength }))
    .sort((a, b) => a.index - b.index);
  const downgradeIndexes: number[] = [];
  let remaining = threadBytes;
  for (const item of order) {
    if (remaining <= limitBytes) {
      break;
    }
    downgradeIndexes.push(item.index);
    remaining -= item.length;
  }
  const downgradeSet = new Set(downgradeIndexes);
  const retainedChars = messages
    .filter((_, index) => !downgradeSet.has(index))
    .reduce((sum, message) => sum + message.contentLength, 0);
  return { downgrade: downgradeIndexes.length > 0, downgradeIndexes, archiveRelPath, retainedChars };
}
