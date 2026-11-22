import type { EvalStopReason } from './evalTypes';

// Eval 预算创建参数
export interface EvalBudgetOptions {
  perCellTimeoutMs: number;
  totalBudgetMs?: number;
  signal?: AbortSignal;
  now?: () => number;
}

// 单个单元格的预算请求
export interface EvalCellBudgetRequest {
  cellId: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

// 单个单元格的预算控制面
export interface EvalCellBudget {
  cellId: string;
  startedAt: number;
  deadlineAt: number;
  remainingMs: () => number;
  shouldInterrupt: () => boolean;
  stopReason: () => EvalStopReason | null;
  isStopped: () => boolean;
  markFinished: () => void;
}

// 会话级预算控制面
export interface EvalBudget {
  beginCell: (request: EvalCellBudgetRequest) => EvalCellBudget;
  totalRemainingMs: () => number;
  dispose: () => void;
}

// 创建会话级预算，单元格截止时间取单 cell 与总预算的较小值
export function createEvalBudget(options: EvalBudgetOptions): EvalBudget {
  const now = options.now ?? Date.now;
  const createdAt = now();
  const totalDeadlineAt =
    typeof options.totalBudgetMs === 'number'
      ? createdAt + Math.max(0, options.totalBudgetMs)
      : null;
  const sessionSignal = options.signal;

  // 会话总预算剩余毫秒
  const totalRemainingMs = (): number => {
    if (totalDeadlineAt === null) {
      return Number.POSITIVE_INFINITY;
    }
    return Math.max(0, totalDeadlineAt - now());
  };

  // 开启一个单元格预算
  const beginCell = (request: EvalCellBudgetRequest): EvalCellBudget => {
    const startedAt = now();
    const timeoutMs =
      typeof request.timeoutMs === 'number' ? request.timeoutMs : options.perCellTimeoutMs;
    const cellDeadlineAt = startedAt + Math.max(0, timeoutMs);
    const deadlineAt =
      totalDeadlineAt === null ? cellDeadlineAt : Math.min(cellDeadlineAt, totalDeadlineAt);
    const signals = [sessionSignal, request.signal].filter(
      (signal): signal is AbortSignal => Boolean(signal),
    );
    let finished = false;

    // 计算当前停止原因，取消优先级最高
    const stopReason = (): EvalStopReason | null => {
      if (finished) {
        return null;
      }
      if (signals.some((signal) => signal.aborted)) {
        return 'cancelled';
      }
      if (totalDeadlineAt !== null && now() >= totalDeadlineAt) {
        return 'total-budget';
      }
      if (now() >= cellDeadlineAt) {
        return 'cell-timeout';
      }
      return null;
    };

    // 剩余时间，用于后续调度与诊断
    const remainingMs = (): number => {
      if (finished) {
        return 0;
      }
      return Math.max(0, deadlineAt - now());
    };

    // 是否应中断当前单元格执行
    const shouldInterrupt = (): boolean => stopReason() !== null;

    // 是否已经停止
    const isStopped = (): boolean => stopReason() !== null;

    // 标记单元格结束，避免结束后继续报告停止原因
    const markFinished = (): void => {
      finished = true;
    };

    return {
      cellId: request.cellId,
      startedAt,
      deadlineAt,
      remainingMs,
      shouldInterrupt,
      stopReason,
      isStopped,
      markFinished,
    };
  };

  // 会话预算不需要额外资源，保留显式释放入口
  const dispose = (): void => {
    // 当前实现不持有定时器或监听器，无需清理
  };

  return { beginCell, totalRemainingMs, dispose };
}

// 让出事件循环一次，避免异步等待时忙轮询且不创建定时器
export function waitForNextBudgetTick(): Promise<void> {
  return new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
}
