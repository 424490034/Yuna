/**
 * splitSummaryAbortCore — split-turn 兄弟摘要取消状态机（纯核心，无 IO）
 *
 * 口径：
 * - 任一兄弟请求失败，先把共享取消信号 abort（reason 为首次错误），再等待两路都 settle；
 * - 两路都停止后才把首次错误原样上抛，避免摘要请求比压缩本身活得更久；
 * - 调用方预取消时零请求，统一归一为压缩取消错误；
 * - 调用方信号与内部信号合并，调用方取消原因原样转发。
 */

import { CompactionAbortError } from './compactionAbortCore';

/** 兄弟取消门选项 */
export interface SplitSummaryAbortGateOptions {
  /** 调用方取消信号（可选） */
  signal?: AbortSignal;
}

/** 兄弟取消门 */
export interface SplitSummaryAbortGate {
  /** 供两路兄弟共享的取消信号 */
  readonly signal: AbortSignal;
  /** 是否已取消 */
  readonly aborted: boolean;
  /** 取消原因（未取消为 undefined） */
  readonly reason: unknown;
  /** 记录首次错误并取消（只生效一次） */
  abort(error: unknown): void;
  /** 释放父信号监听 */
  dispose(): void;
}

/** split-turn 两路摘要请求入参 */
export interface SplitSummaryPairInput<T> {
  /** 历史摘要请求 */
  history: (signal: AbortSignal) => Promise<T>;
  /** 当前轮前缀摘要请求 */
  turnPrefix: (signal: AbortSignal) => Promise<T>;
  /** 调用方取消信号（可选） */
  signal?: AbortSignal;
}

/** split-turn 两路摘要结果 */
export interface SplitSummaryPairResult<T> {
  /** 历史摘要 */
  history: T;
  /** 当前轮前缀摘要 */
  turnPrefix: T;
}

/** 归一为压缩取消错误（保留专用取消错误实例） */
function toCompactionAbort(reason: unknown): CompactionAbortError {
  return reason instanceof CompactionAbortError ? reason : new CompactionAbortError();
}

/**
 * 创建兄弟取消门
 *
 * @param options 调用方取消信号
 * @returns 共享取消信号与取消控制
 */
export function createSplitSummaryAbortGate(
  options: SplitSummaryAbortGateOptions = {},
): SplitSummaryAbortGate {
  const controller = new AbortController();
  const parent = options.signal;
  let disposed = false;
  const forwardParentAbort = (): void => {
    if (!controller.signal.aborted) {
      controller.abort(parent?.reason);
    }
  };
  if (parent) {
    if (parent.aborted) {
      forwardParentAbort();
    } else {
      parent.addEventListener('abort', forwardParentAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    get aborted(): boolean {
      return controller.signal.aborted;
    },
    get reason(): unknown {
      return controller.signal.aborted ? controller.signal.reason : undefined;
    },
    abort(error: unknown): void {
      if (!controller.signal.aborted) {
        controller.abort(error);
      }
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      if (parent) {
        parent.removeEventListener('abort', forwardParentAbort);
      }
    },
  };
}

/**
 * 并行执行 split-turn 两路摘要：首错取消兄弟、等待全部 settle 后上抛首错
 *
 * @param input 两路请求与调用方信号
 * @returns 两路结果
 */
export async function runSplitSummaryPair<T>(
  input: SplitSummaryPairInput<T>,
): Promise<SplitSummaryPairResult<T>> {
  const gate = createSplitSummaryAbortGate({ signal: input.signal });
  try {
    if (gate.aborted) {
      throw toCompactionAbort(gate.reason);
    }
    const historyPromise = Promise.resolve().then(() => input.history(gate.signal));
    const turnPrefixPromise = Promise.resolve().then(() => input.turnPrefix(gate.signal));
    try {
      const [history, turnPrefix] = await Promise.all([historyPromise, turnPrefixPromise]);
      return { history, turnPrefix };
    } catch (error) {
      gate.abort(error);
      await Promise.allSettled([historyPromise, turnPrefixPromise]);
      throw error;
    }
  } finally {
    gate.dispose();
  }
}
