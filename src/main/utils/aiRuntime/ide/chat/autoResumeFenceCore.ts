/**
 * autoResumeFenceCore — 用户中止闸门纯逻辑
 *
 * 语义：用户显式中止某会话后，该会话的一切「自主开轮」都被暂停
 * （目标续跑 / 通用续跑 / 后台结果兜底 / 常驻服务完成通知），
 * 直到用户再次显式发消息（或显式继续、显式启动目标）才解除。
 *
 * 纯内存表，无 IO；线程删除时由宿主显式清理。
 */

/** 闸门条目 */
export interface AutoResumeFenceEntry {
  /** 置位原因（诊断用） */
  reason: string;
  /** 置位时刻 */
  setAt: number;
}

/** 闸门句柄 */
export interface AutoResumeFence {
  /**
   * 置位（用户中止）。
   * @param threadId 线程 id
   * @param reason 原因
   * @param now 当前时刻
   */
  set(threadId: string, reason: string, now?: number): void;
  /**
   * 解除（用户显式发消息 / 显式继续 / 显式启动目标）。
   * @param threadId 线程 id
   * @returns 是否原本处于置位态
   */
  clear(threadId: string): boolean;
  /**
   * 查询是否处于置位态。
   * @param threadId 线程 id
   */
  isFenced(threadId: string): boolean;
  /**
   * 读取置位原因。
   * @param threadId 线程 id
   */
  reasonOf(threadId: string): string | null;
  /** 清空全部线程闸门（测试重置 / 应用退出） */
  clearAll(): void;
}

/** 构建闸门句柄（空 threadId 一律 no-op） */
export function createAutoResumeFence(): AutoResumeFence {
  const entries = new Map<string, AutoResumeFenceEntry>();
  return {
    set(threadId: string, reason: string, now = Date.now()): void {
      const key = threadId.trim();
      if (!key) {
        return;
      }
      entries.set(key, { reason, setAt: now });
    },
    clear(threadId: string): boolean {
      const key = threadId.trim();
      if (!key) {
        return false;
      }
      return entries.delete(key);
    },
    isFenced(threadId: string): boolean {
      const key = threadId.trim();
      return key ? entries.has(key) : false;
    },
    reasonOf(threadId: string): string | null {
      const key = threadId.trim();
      return key ? (entries.get(key)?.reason ?? null) : null;
    },
    clearAll(): void {
      entries.clear();
    },
  };
}
