/**
 * mcpToolRefreshBarrier — MCP 工具列表刷新屏障
 *
 * 工具列表变更通知触发的异步刷新可能在工具调用返回后才落库；
 * 调用收尾前等待在途刷新结算，避免把本次调用新增的工具误判为全局增量。
 */

/** 默认等待上限（毫秒），防止刷新异常拖住调用收尾 */
const DEFAULT_REFRESH_WAIT_MS = 1500;

/** 工具刷新屏障 */
export interface McpToolRefreshBarrier {
  /**
   * 登记一次在途刷新，原样返回刷新 promise。
   * @param serverId 服务器 id
   * @param promise 刷新 promise
   */
  track<T>(serverId: string, promise: Promise<T>): Promise<T>;
  /**
   * 等待指定服务器的全部在途刷新结算；永不抛出。
   * @param serverId 服务器 id
   * @param timeoutMs 等待上限（毫秒，缺省 1500）
   */
  wait(serverId: string, timeoutMs?: number): Promise<void>;
}

/** 创建工具刷新屏障（进程内单实例由调用方持有） */
export function createMcpToolRefreshBarrier(): McpToolRefreshBarrier {
  // info 服务器 → 在途刷新结算 promise 集合
  const pending = new Map<string, Set<Promise<void>>>();

  return {
    track<T>(serverId: string, promise: Promise<T>): Promise<T> {
      // info 失败也视为已结算，等待方不承担刷新错误
      const settled = Promise.resolve(promise).then(
        () => undefined,
        () => undefined,
      );
      const group = pending.get(serverId) ?? new Set<Promise<void>>();
      group.add(settled);
      pending.set(serverId, group);
      void settled.then(() => {
        group.delete(settled);
        if (group.size === 0) pending.delete(serverId);
      });
      return promise;
    },

    async wait(serverId: string, timeoutMs = DEFAULT_REFRESH_WAIT_MS): Promise<void> {
      const group = pending.get(serverId);
      if (!group || group.size === 0) return;
      const all = Promise.all([...group]).then(() => undefined);
      if (!(timeoutMs > 0)) {
        await all;
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
        // info Node 计时器不阻止进程退出（测试与宿主共用）
        (timer as { unref?: () => void }).unref?.();
      });
      try {
        await Promise.race([all, timeout]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
  };
}
