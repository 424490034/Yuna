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

/** 目录恢复入参 */
export interface SessionCwdRecoveryInput {
  /** 会话记录的目录（缺失/移动前的原值） */
  recordedCwd?: string;
  /** 当前可用的工作目录（回落目标） */
  currentCwd?: string;
  /** 记录目录是否仍存在且可进入 */
  recordedAvailable: boolean;
}

/** 目录恢复结论 */
export interface SessionCwdRecovery {
  /** 本轮生效的工作目录 */
  cwd: string;
  /** 会话记录的原始目录 */
  recordedCwd: string;
  /** 记录目录是否缺失或不可进入 */
  directoryUnavailable: boolean;
  /** 是否发生了目录迁移（记录目录与回落目录不同） */
  relocated: boolean;
  /** 是否需要重建工作区索引（迁移时一次；同目录不重建） */
  rebuildIndex: boolean;
  /** 面向用户的提示文案（无迁移时缺省为 null） */
  warning: string | null;
}

/** 目录比较归一：统一斜杠、去尾斜杠、Windows 盘符路径忽略大小写 */
export function normalizeCwdForComparison(cwd: string): string {
  const trimmed = cwd.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (!trimmed) {
    return '';
  }
  // info 仅盘符路径按大小写不敏感处理：POSIX 路径保留大小写语义
  return /^[a-zA-Z]:/.test(trimmed) ? trimmed.toLowerCase() : trimmed;
}

/**
 * 解析会话目录恢复
 *
 * 记录目录可用时原地恢复（不重建索引）；缺失或不可进入时回落到当前工作目录，
 * 并在目录确实迁移时标记一次性索引重建。无当前目录可回落时返回 null，交由上层报错。
 *
 * @param input 恢复入参
 * @returns 恢复结论（无可恢复信息时为 null）
 */
export function resolveSessionCwdRecovery(
  input: SessionCwdRecoveryInput,
): SessionCwdRecovery | null {
  const recordedCwd = input.recordedCwd?.trim();
  if (!recordedCwd) {
    return null;
  }
  if (input.recordedAvailable) {
    return {
      cwd: recordedCwd,
      recordedCwd,
      directoryUnavailable: false,
      relocated: false,
      rebuildIndex: false,
      warning: null,
    };
  }
  const currentCwd = input.currentCwd?.trim();
  if (!currentCwd) {
    return null;
  }
  const relocated =
    normalizeCwdForComparison(recordedCwd) !== normalizeCwdForComparison(currentCwd);
  return {
    cwd: currentCwd,
    recordedCwd,
    directoryUnavailable: true,
    relocated,
    rebuildIndex: relocated,
    warning: relocated
      ? `会话目录 ${recordedCwd} 已缺失或无法进入，已在当前目录 ${currentCwd} 恢复并重建索引`
      : `会话目录 ${recordedCwd} 已缺失或无法进入，已在当前目录恢复`,
  };
}
