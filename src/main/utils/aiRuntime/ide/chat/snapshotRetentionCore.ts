/**
 * snapshotRetentionCore — 文件快照会话级保留判定纯核心（洋葱圈 Core 层）
 *
 * 背景：agent 写文件前的快照按会话累积（每条目含文件原文），长会话下快照存储
 * 无上限地增长。本核心按「会话数 + 总体积」双上限给出淘汰清单（最旧优先）。
 * 已结算快照（keep/revert）由既有 keepSnapshot 清除，不在此处理。
 */

/** 保留的快照会话数 */
export const SNAPSHOT_SESSION_KEEP = 20;

/** 快照总体积上限（字节） */
export const SNAPSHOT_TOTAL_BYTES_LIMIT = 16 * 1024 * 1024;

/** 会话体积视图 */
export interface SnapshotSessionView {
  /** 会话内最早条目时间（毫秒；用于最旧排序） */
  createdAt: number;
  /** 会话总体积（字节） */
  bytes: number;
}

/** 保留判定结果 */
export interface SnapshotRetentionPlan {
  /** 应淘汰的会话 id（最旧优先） */
  evictSessions: string[];
}

/**
 * 判定应淘汰的快照会话：
 * 按会话最早时间升序遍历，先满足会话数上限，再满足总体积上限；
 * 全部会话都超限时全部淘汰（此时保留已无意义）。
 */
export function planSnapshotRetention(
  sessions: Record<string, SnapshotSessionView>,
  keep: number = SNAPSHOT_SESSION_KEEP,
  totalBytesLimit: number = SNAPSHOT_TOTAL_BYTES_LIMIT,
): SnapshotRetentionPlan {
  const entries = Object.entries(sessions).sort((a, b) => a[1].createdAt - b[1].createdAt);
  const evictSessions: string[] = [];
  let remainingSessions = entries.length;
  let remainingBytes = entries.reduce((sum, [, view]) => sum + view.bytes, 0);
  for (const [id, view] of entries) {
    const overCount = remainingSessions > keep;
    const overBytes = remainingBytes > totalBytesLimit;
    if (!overCount && !overBytes) {
      break;
    }
    evictSessions.push(id);
    remainingSessions -= 1;
    remainingBytes -= view.bytes;
  }
  return { evictSessions };
}
