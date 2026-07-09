export interface CronSessionKeyParts {
  agentId: string;
  jobId: string;
  runSessionId?: string;
}

export function parseCronSessionKey(sessionKey: string): CronSessionKeyParts | null {
  if (!sessionKey.startsWith('agent:')) return null;
  const parts = sessionKey.split(':');
  if (parts.length < 4 || parts[2] !== 'cron') return null;

  const agentId = parts[1] || 'main';
  const jobId = parts[3];
  if (!jobId) return null;

  if (parts.length === 4) {
    return { agentId, jobId };
  }

  if (parts.length === 6 && parts[4] === 'run' && parts[5]) {
    return { agentId, jobId, runSessionId: parts[5] };
  }

  return null;
}

export function isCronSessionKey(sessionKey: string): boolean {
  return parseCronSessionKey(sessionKey) != null;
}

/**
 * 判断两个会话 key 是否指向同一逻辑会话。
 * 普通 key 按严格相等匹配；cron key 还允许 base key 与其任意 run-scoped 变体互相匹配，
 * 使 Gateway 在 ...:run:<sessionId> 下推送的运行时事件能绑定到用户正在查看的 base cron 会话。
 */
export function sessionKeysAreEquivalent(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  if (a == null || b == null) return false;
  if (a === b) return true;
  const parsedA = parseCronSessionKey(a);
  const parsedB = parseCronSessionKey(b);
  if (!parsedA || !parsedB) return false;
  return parsedA.agentId === parsedB.agentId && parsedA.jobId === parsedB.jobId;
}

export function buildCronSessionHistoryPath(sessionKey: string, limit = 200): string {
  const params = new URLSearchParams({ sessionKey });
  if (Number.isFinite(limit) && limit > 0) {
    params.set('limit', String(Math.floor(limit)));
  }
  return `/api/cron/session-history?${params.toString()}`;
}
