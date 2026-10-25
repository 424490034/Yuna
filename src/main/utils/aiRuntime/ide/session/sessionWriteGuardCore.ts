/**
 * 会话级并发写保护
 *
 * 口径：
 * - 写入前读取「版本号 + 体积 + 修改时间」组成快照；
 * - 写入时校验快照未变化（乐观并发控制），变化则判定冲突并拒绝覆盖；
 * - 冲突结论可读（含期望值与实际值），由调用方决定重试还是合并。
 */

/** 会话写快照 */
export interface SessionWriteSnapshot {
  /** 会话 id */
  sessionId: string;
  /** 版本号（写入方自增） */
  version: number;
  /** 文件体积（字节） */
  sizeBytes: number;
  /** 修改时间（毫秒） */
  updatedAt: number;
}

/** 写入校验结论 */
export interface SessionWriteCheck {
  /** 是否允许写入 */
  allowed: boolean;
  /** 冲突原因码 */
  reason?: 'version-mismatch' | 'size-mismatch' | 'mtime-mismatch';
  /** 说明 */
  message?: string;
}

/**
 * 校验写入是否与当前快照一致
 *
 * @param expected 写入方持有的快照
 * @param current 当前实际快照（缺省表示文件不存在）
 * @returns 校验结论
 */
export function checkSessionWrite(
  expected: SessionWriteSnapshot,
  current: SessionWriteSnapshot | null,
): SessionWriteCheck {
  if (!current) {
    return { allowed: true };
  }
  if (expected.version >= 0 && current.version >= 0 && current.version !== expected.version) {
    return {
      allowed: false,
      reason: 'version-mismatch',
      message: `会话 ${expected.sessionId} 版本冲突：期望 ${expected.version}，实际 ${current.version}`,
    };
  }
  if (current.sizeBytes !== expected.sizeBytes) {
    return {
      allowed: false,
      reason: 'size-mismatch',
      message: `会话 ${expected.sessionId} 体积冲突：期望 ${expected.sizeBytes}，实际 ${current.sizeBytes}`,
    };
  }
  if (current.updatedAt !== expected.updatedAt) {
    return {
      allowed: false,
      reason: 'mtime-mismatch',
      message: `会话 ${expected.sessionId} 修改时间冲突：期望 ${expected.updatedAt}，实际 ${current.updatedAt}`,
    };
  }
  return { allowed: true };
}

/** 写守卫（按会话 id 记录最近快照） */
export interface SessionWriteGuard {
  /** 记录写前快照 */
  remember(snapshot: SessionWriteSnapshot): void;
  /** 写入前校验（未记录过快照时放行） */
  verify(snapshot: SessionWriteSnapshot, current: SessionWriteSnapshot | null): SessionWriteCheck;
  /** 写入成功后推进版本 */
  commit(snapshot: SessionWriteSnapshot): SessionWriteSnapshot;
  /** 清空记录 */
  clear(): void;
}

/**
 * 创建会话级写守卫
 *
 * @returns 写守卫实例
 */
export function createSessionWriteGuard(): SessionWriteGuard {
  const recorded = new Map<string, SessionWriteSnapshot>();
  return {
    /** 记录写前快照 */
    remember(snapshot: SessionWriteSnapshot): void {
      recorded.set(snapshot.sessionId, snapshot);
    },
    /** 写入前校验 */
    verify(snapshot: SessionWriteSnapshot, current: SessionWriteSnapshot | null): SessionWriteCheck {
      const baseline = recorded.get(snapshot.sessionId);
      if (!baseline) {
        return { allowed: true };
      }
      return checkSessionWrite(baseline, current);
    },
    /** 写入成功后推进版本 */
    commit(snapshot: SessionWriteSnapshot): SessionWriteSnapshot {
      const next: SessionWriteSnapshot = { ...snapshot, version: snapshot.version + 1 };
      recorded.set(snapshot.sessionId, next);
      return next;
    },
    /** 清空记录 */
    clear(): void {
      recorded.clear();
    },
  };
}
