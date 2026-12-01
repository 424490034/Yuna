// info Passes 调度骨架：2 秒心跳 + 并发合并（pumpAgain）+ setup 门 + 可中断
// info 独立于用户 cron 调度器（周期与职责不同），不可复用同一计时器

/** 心跳间隔（毫秒）：平衡「人感知不到延迟」与「能积累一批」 */
export const PASS_INTERVAL_MS = 2_000;

/** Pass 运行依赖（由 Runtime 注入） */
export interface PassesDeps {
  /** setup 是否已完成（未完成时不跑，排队等待重启） */
  configured(): boolean;
  /** 是否正在关闭（关闭中不跑） */
  closing(): boolean;
  /** 推进到期副作用 */
  kickEffects(): void | Promise<void>;
  /** 评估到期 Trigger 批次 */
  evaluateDue(): void | Promise<void>;
  /** 等待副作用完全空闲（idle 用） */
  effectsIdle?(): Promise<void>;
  /** 健康状态上报（失败设 error，后续成功恢复 ready） */
  reportHealth?: (state: { state: 'ready' | 'error'; detail: string; at: number }) => void;
}

/** Passes 调度器 */
export interface Passes {
  /** 请求跑一轮（并发请求自动合并为最多一次后续轮） */
  request(): void;
  /** 等待完全空闲（测试与优雅关停用） */
  idle(): Promise<void>;
  /** 启动心跳 */
  start(): void;
  /** 停止心跳（不等待进行中的轮次） */
  stop(): void;
  /** 是否已启动 */
  isRunning(): boolean;
  /** 累计执行的轮次（自检与单测用） */
  readonly passCount: number;
}

/**
 * 创建 Passes 调度器。
 * @param deps 运行依赖
 * @param intervalMs 心跳间隔（缺省 2 秒）
 * @returns 调度器
 */
export function createPasses(deps: PassesDeps, intervalMs = PASS_INTERVAL_MS): Passes {
  /** 当前进行中的轮次 */
  let pumping: Promise<void> | undefined;
  /** 已登记的后续轮（并发请求只登记一次） */
  let pumpAgain: Promise<void> | undefined;
  /** 心跳计时器 */
  let timer: ReturnType<typeof setInterval> | null = null;
  /** 累计轮次 */
  let passCount = 0;
  /** 最近一次上报的健康状态（用于只在 error → ready 时恢复） */
  let lastHealth: 'ready' | 'error' | undefined;

  /** 执行一轮：先推进副作用，再评估到期项 */
  const pumpOnce = async (): Promise<void> => {
    passCount += 1;
    await deps.kickEffects();
    if (deps.closing()) {
      return;
    }
    await deps.evaluateDue();
  };

  /** 跑一轮（含并发合并） */
  const pump = (): Promise<void> => {
    // info setup 未完成或正在关闭时不跑，排队的工作等 setup 完成后重启处理
    if (!deps.configured() || deps.closing()) {
      return Promise.resolve();
    }
    if (!pumping) {
      pumping = pumpOnce().finally(() => {
        pumping = undefined;
      });
      return pumping;
    }
    // info 期间的新请求只登记一次后续轮，避免 100 次请求跑 100 轮
    if (!pumpAgain) {
      const next = (): Promise<void> => {
        pumpAgain = undefined;
        return pump();
      };
      pumpAgain = pumping.then(next, next);
    }
    return pumpAgain;
  };

  return {
    request(): void {
      void pump().then(
        () => {
          if (deps.closing()) {
            return;
          }
          // info 仅在之前处于 error 时恢复为 ready，避免每轮心跳都重复上报
          if (lastHealth === 'error') {
            lastHealth = 'ready';
            deps.reportHealth?.({ state: 'ready', detail: 'Orchestrator is ready', at: Date.now() });
          }
        },
        (error: unknown) => {
          lastHealth = 'error';
          deps.reportHealth?.({
            state: 'error',
            detail: `A pass failed: ${String(error)}`,
            at: Date.now(),
          });
        },
      );
    },

    async idle(): Promise<void> {
      // info 循环等待：期间可能有新轮被登记，必须再次检查
      for (;;) {
        await Promise.allSettled([pumping, pumpAgain]);
        if (deps.effectsIdle) {
          await deps.effectsIdle();
        }
        if (!pumping && !pumpAgain) {
          return;
        }
      }
    },

    start(): void {
      if (timer) {
        return;
      }
      timer = setInterval(() => this.request(), intervalMs);
      // info 计时器不阻止进程退出
      if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
        (timer as unknown as { unref: () => void }).unref();
      }
    },

    stop(): void {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },

    isRunning(): boolean {
      return timer !== null;
    },

    get passCount(): number {
      return passCount;
    },
  };
}
