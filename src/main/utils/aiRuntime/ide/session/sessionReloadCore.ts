/**
 * 会话重载与续跑（进程重启后恢复活跃会话）
 *
 * 口径：
 * - 重启后从会话文件头读取元信息（标题 / 模型 / 更新时间），派生活跃度；
 * - 活跃会话（最近活动在窗口内）→ 可续跑；过期 → 只读保留（不自动续跑）；
 * - 续跑结论含恢复入口与所需最小上下文，由调用方决定是否立即续跑。
 */

/** 会话文件元信息（残留重启后可读的最小集合） */
export interface ReloadedSessionMeta {
  /** 会话 id */
  sessionId: string;
  /** 线程 id */
  threadId?: string;
  /** 标题 */
  title?: string;
  /** 模型 id */
  modelId?: string;
  /** 最近活动时间（毫秒） */
  lastActiveAt: number;
  /** 文件体积（字节） */
  sizeBytes?: number;
  /** 是否存在未投递的后台结果（重启对账优先补投） */
  hasUndeliveredResult?: boolean;
}

/** 续跑结论 */
export interface SessionResumePlan {
  /** 可续跑的会话 */
  resumable: ReloadedSessionMeta[];
  /** 只读保留的会话 */
  readOnly: ReloadedSessionMeta[];
  /** 丢弃的会话（文件损坏 / 无 id） */
  dropped: string[];
  /** 存在未投递后台结果的会话（只补投结果，不重跑命令） */
  pendingResults: ReloadedSessionMeta[];
  /** 逐条说明 */
  notes: string[];
}

/** 活跃窗口（缺省 24 小时） */
export const SESSION_RESUME_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * 规划重启后的会话续跑
 *
 * @param sessions 重启后可读的会话元信息
 * @param options 窗口与开关
 * @returns 续跑规划
 */
export function planSessionResume(
  sessions: readonly ReloadedSessionMeta[],
  options?: {
    windowMs?: number;
    now?: number;
    enabled?: boolean;
    /** 只把存在未投递结果的会话列为可续跑（无待补投递则只读保留，不自动重跑） */
    pendingResultsOnly?: boolean;
  },
): SessionResumePlan {
  const windowMs = options?.windowMs ?? SESSION_RESUME_WINDOW_MS;
  const now = options?.now ?? Date.now();
  const enabled = options?.enabled !== false;
  const pendingResultsOnly = options?.pendingResultsOnly === true;
  const resumable: ReloadedSessionMeta[] = [];
  const readOnly: ReloadedSessionMeta[] = [];
  const dropped: string[] = [];
  const pendingResults: ReloadedSessionMeta[] = [];
  const notes: string[] = [];

  for (const session of sessions) {
    if (!session.sessionId) {
      dropped.push('(missing-id)');
      notes.push('会话元信息缺少 id，已丢弃');
      continue;
    }
    if (!enabled) {
      readOnly.push(session);
      notes.push(`${session.sessionId}：续跑开关关闭，只读保留`);
      continue;
    }
    const hasPending = session.hasUndeliveredResult === true;
    if (pendingResultsOnly && !hasPending) {
      readOnly.push(session);
      notes.push(`${session.sessionId}：无未投递结果，只读保留（不自动重跑）`);
      continue;
    }
    const idleMs = now - session.lastActiveAt;
    if (idleMs <= windowMs) {
      resumable.push(session);
      if (hasPending) {
        pendingResults.push(session);
        notes.push(`${session.sessionId}：存在未投递结果，补投一次后继续`);
      } else {
        notes.push(`${session.sessionId}：活跃（空闲 ${Math.round(idleMs / 60_000)} 分钟），可续跑`);
      }
      continue;
    }
    readOnly.push(session);
    notes.push(`${session.sessionId}：超出活跃窗口，只读保留`);
  }

  return { resumable, readOnly, dropped, pendingResults, notes };
}

/**
 * 构造续跑所需的最小上下文描述
 *
 * @param session 会话元信息
 * @returns 续跑提示（供编排层注入）
 */
export function buildResumeHint(session: ReloadedSessionMeta): string {
  const parts = [`会话 ${session.sessionId}`];
  if (session.title) {
    parts.push(`标题：${session.title}`);
  }
  if (session.modelId) {
    parts.push(`模型：${session.modelId}`);
  }
  parts.push(`最近活动：${new Date(session.lastActiveAt).toISOString()}`);
  return parts.join('；');
}
