/**
 * statsQueryCore — 统计重活查询的缓存/单飞/停止/超时内核（纯逻辑，无 IO）。
 *
 * 语义：
 * - 同 key 命中缓存直接返回，refresh=true 强制重算；
 * - 同 scope + key 的并发请求合并为一次执行，避免刷新抖动；
 * - 执行失败/超时/停止时优先回退旧缓存，无缓存才返回失败状态；
 * - stopScope 立即结算在途请求，不等待底层执行体自然结束。
 */

/** 查询结果状态 */
export type StatsQueryStatus =
  | 'fresh'
  | 'cached'
  | 'stale'
  | 'stopped'
  | 'timeout'
  | 'error';

/** 查询结果 */
export interface StatsQueryOutcome<T> {
  /** 结果状态 */
  status: StatsQueryStatus;
  /** 查询结果（失败/停止且无缓存时为 null） */
  result: T | null;
  /** 失败原因（error 状态） */
  error?: unknown;
}

/** 查询请求 */
export interface StatsQueryRequest<T> {
  /** 缓存键（区间/币种/数据版本等组合） */
  key: string;
  /** 调用方作用域（面板/窗口；停止时按作用域中止） */
  scope: string;
  /** 实际执行体（接收中止信号） */
  run: (signal: AbortSignal) => Promise<T>;
  /** 强制绕过缓存 */
  refresh?: boolean;
  /** 超时毫秒（缺省 8000） */
  timeoutMs?: number;
}

/** 默认查询超时 */
export const DEFAULT_STATS_QUERY_TIMEOUT_MS = 8000;

/** 在途请求记录 */
interface InflightEntry<T> {
  /** 请求键 */
  key: string;
  /** 作用域 */
  scope: string;
  /** 中止控制器 */
  controller: AbortController;
  /** 在途结果 */
  outcome: Promise<StatsQueryOutcome<T>>;
}

/**
 * 统计查询内核
 */
export class StatsQueryCore<T> {
  /** 最近成功结果缓存 */
  private readonly cache = new Map<string, T>();

  /** 在途请求（scope + key 维度） */
  private readonly inflight = new Map<string, InflightEntry<T>>();

  /**
   * 执行一次查询。
   * @param request 查询请求
   * @returns 查询结果
   */
  async query(request: StatsQueryRequest<T>): Promise<StatsQueryOutcome<T>> {
    const cached = this.cache.get(request.key);
    if (!request.refresh && cached !== undefined) {
      return { status: 'cached', result: cached };
    }
    const inflightId = `${request.scope}\u0000${request.key}\u0000${request.refresh ? '1' : '0'}`;
    const existing = this.inflight.get(inflightId);
    if (existing) {
      return existing.outcome;
    }
    const controller = new AbortController();
    const outcome = this.runWithGuards(request, controller, cached);
    const entry: InflightEntry<T> = {
      key: request.key,
      scope: request.scope,
      controller,
      outcome,
    };
    this.inflight.set(inflightId, entry);
    try {
      return await outcome;
    } finally {
      if (this.inflight.get(inflightId) === entry) {
        this.inflight.delete(inflightId);
      }
    }
  }

  /**
   * 中止某作用域的全部在途请求（立即结算）。
   * @param scope 作用域
   */
  stopScope(scope: string): void {
    for (const entry of this.inflight.values()) {
      if (entry.scope === scope) {
        entry.controller.abort('stopped');
      }
    }
  }

  /** 清空缓存（价目/数据版本变化后由宿主调用） */
  clearCache(): void {
    this.cache.clear();
  }

  /** 中止全部在途请求并清空缓存（退出清理） */
  dispose(): void {
    for (const entry of this.inflight.values()) {
      entry.controller.abort('stopped');
    }
    this.inflight.clear();
    this.cache.clear();
  }

  /**
   * 执行体与中止/超时守卫的竞争结算。
   * @param request 查询请求
   * @param controller 中止控制器
   * @param cached 旧缓存（可能为空）
   * @returns 查询结果
   */
  private runWithGuards(
    request: StatsQueryRequest<T>,
    controller: AbortController,
    cached: T | undefined,
  ): Promise<StatsQueryOutcome<T>> {
    const timeoutMs = Math.max(1, request.timeoutMs ?? DEFAULT_STATS_QUERY_TIMEOUT_MS);
    return new Promise<StatsQueryOutcome<T>>((resolve) => {
      /** 是否已结算 */
      let settled = false;
      /** 结算一次 */
      const settle = (outcome: StatsQueryOutcome<T>): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        controller.signal.removeEventListener('abort', onAbort);
        resolve(outcome);
      };
      /** 中止处理：有缓存回退 stale，否则按超时/停止区分 */
      const onAbort = (): void => {
        if (settled) {
          return;
        }
        if (cached !== undefined) {
          settle({ status: 'stale', result: cached });
          return;
        }
        settle({
          status: controller.signal.reason === 'timeout' ? 'timeout' : 'stopped',
          result: null,
        });
      };
      const timer = setTimeout(() => {
        controller.abort('timeout');
      }, timeoutMs);
      timer.unref?.();
      controller.signal.addEventListener('abort', onAbort, { once: true });
      // info 执行体必须自行响应中止信号（worker 侧负责终止线程）
      request.run(controller.signal).then(
        (result) => {
          if (settled) {
            return;
          }
          this.cache.set(request.key, result);
          settle({ status: 'fresh', result });
        },
        (error: unknown) => {
          if (settled) {
            return;
          }
          if (cached !== undefined) {
            settle({ status: 'stale', result: cached, error });
            return;
          }
          settle({ status: 'error', result: null, error });
        },
      );
    });
  }
}
