import type { ChatSession } from '../../stores/chat';

/** 一天毫秒数 */
const DAY_MS = 24 * 60 * 60 * 1000;

/** 会话时间分桶键 */
export type SessionBucketKey = 'today' | 'withinWeek' | 'withinMonth' | 'older';

/** 根据活跃时间计算会话分桶 */
export function getSessionBucket(
  activityMs: number,
  nowMs: number,
): SessionBucketKey {
  if (!activityMs || activityMs <= 0) return 'older';

  const now = new Date(nowMs);
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();

  if (activityMs >= startOfToday) return 'today';
  if (activityMs >= startOfToday - 7 * DAY_MS) return 'withinWeek';
  if (activityMs >= startOfToday - 30 * DAY_MS) return 'withinMonth';
  return 'older';
}

/** 从会话 key 中解析创建时间 */
function getSessionCreatedAtMsFromKey(sessionKey: string): number | undefined {
  const match = sessionKey.match(/(?:^|:)session-(\d{11,})(?=$|:)/);
  if (!match) return undefined;

  const createdAtMs = Number(match[1]);
  return Number.isFinite(createdAtMs) && createdAtMs > 0 ? createdAtMs : undefined;
}

/** 获取会话活跃时间 */
export function getSessionActivityMs(
  session: ChatSession,
  sessionLastActivity: Record<string, number>,
): number {
  const lastActivityMs = sessionLastActivity[session.key];
  if (Number.isFinite(lastActivityMs) && lastActivityMs > 0) {
    return lastActivityMs;
  }

  if (
    typeof session.updatedAt === 'number' &&
    Number.isFinite(session.updatedAt) &&
    session.updatedAt > 0
  ) {
    return session.updatedAt;
  }

  return getSessionCreatedAtMsFromKey(session.key) ?? 0;
}
