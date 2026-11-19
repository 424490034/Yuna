import { createEvalBudget } from './evalBudgetCore';
import type { EvalCellBudget } from './evalBudgetCore';
import { buildHostErrorResult, buildStopResult } from './evalResultCore';
import { resolveEvalLimits } from './evalLimitsCore';
import { mapPythonCellFrame } from './pythonResultCore';
import type { PythonCellFrame } from './pythonResultCore';
import { createPythonWorker } from './pythonWorkerCore';
import type { PythonKernelOptions, PythonWorkerConnection } from './pythonWorkerCore';
import type {
  EvalCellRequest,
  EvalCellResult,
  EvalOutputLimits,
  EvalStopReason,
} from './evalTypes';

export type { PythonKernelOptions } from './pythonWorkerCore';

// 持久 Python 单元格内核
export interface PythonKernel {
  runCell: (request: EvalCellRequest) => Promise<EvalCellResult>;
  dispose: () => void;
  isAlive: () => boolean;
}

// 单元格等待结果
type CellOutcome =
  | { kind: 'frame'; frame: PythonCellFrame }
  | { kind: 'stop'; stopReason: EvalStopReason }
  | { kind: 'failed'; error: Error };

// 等待单元格的参数集合
interface WaitCellParams {
  connection: PythonWorkerConnection;
  cellId: string;
  code: string;
  budget: EvalCellBudget;
  remainingMs: number;
  signal?: AbortSignal;
}

// 等待单元格结果、超时或取消
async function waitForCell(params: WaitCellParams): Promise<CellOutcome> {
  let timer: NodeJS.Timeout | null = null;
  let onAbort: (() => void) | null = null;

  // 构造超时与取消停止信号
  const stop = new Promise<CellOutcome>((resolve) => {
    timer = setTimeout(() => {
      const reason = params.budget.stopReason() ?? 'cell-timeout';
      params.connection.terminate();
      resolve({ kind: 'stop', stopReason: reason });
    }, Math.max(1, params.remainingMs));
    onAbort = () => {
      params.connection.terminate();
      resolve({ kind: 'stop', stopReason: 'cancelled' });
    };
    if (params.signal?.aborted) {
      onAbort();
      return;
    }
    params.signal?.addEventListener('abort', onAbort, { once: true });
  });

  // 等待工作进程返回结果
  const reply = params.connection.send(params.cellId, params.code).then(
    (result): CellOutcome =>
      result.kind === 'frame'
        ? { kind: 'frame', frame: result.frame }
        : { kind: 'failed', error: result.error },
  );

  const outcome = await Promise.race([reply, stop]);
  if (timer) {
    clearTimeout(timer);
  }
  if (onAbort) {
    params.signal?.removeEventListener('abort', onAbort);
  }
  return outcome;
}

// 创建持久 Python 单元格内核
export async function createPythonKernel(
  options: PythonKernelOptions = {},
): Promise<PythonKernel> {
  const limits: EvalOutputLimits = resolveEvalLimits(options.outputLimits);
  const budget = createEvalBudget({
    perCellTimeoutMs: options.perCellTimeoutMs ?? 5000,
    totalBudgetMs: options.totalBudgetMs,
  });
  let connection: PythonWorkerConnection = await createPythonWorker(options);
  let disposed = false;
  let cellSequence = 0;
  let queue: Promise<void> = Promise.resolve();

  // 确保存在可用的工作进程，必要时重新创建
  const ensureConnection = async (): Promise<PythonWorkerConnection> => {
    if (connection.isAlive()) {
      return connection;
    }
    connection = await createPythonWorker(options);
    return connection;
  };

  // 执行单个单元格并保持解释器状态
  const executeCell = async (request: EvalCellRequest): Promise<EvalCellResult> => {
    if (disposed) {
      throw new Error('Python 内核已释放');
    }
    cellSequence += 1;
    const cellId = request.cellId ?? `py-cell-${cellSequence}`;
    const startedAt = Date.now();
    const cellBudget = budget.beginCell({
      cellId,
      timeoutMs: request.timeoutMs,
      signal: request.signal,
    });
    try {
      const preStop = cellBudget.stopReason();
      if (preStop) {
        return buildStopResult(cellId, startedAt, preStop);
      }
      const active = await ensureConnection();
      const outcome = await waitForCell({
        connection: active,
        cellId,
        code: request.code,
        budget: cellBudget,
        remainingMs: cellBudget.remainingMs(),
        signal: request.signal,
      });
      if (outcome.kind === 'stop') {
        return buildStopResult(cellId, startedAt, outcome.stopReason);
      }
      if (outcome.kind === 'failed') {
        throw outcome.error;
      }
      return mapPythonCellFrame(cellId, startedAt, outcome.frame, limits);
    } catch (thrown) {
      const stopReason = cellBudget.stopReason();
      if (stopReason) {
        return buildStopResult(cellId, startedAt, stopReason);
      }
      return buildHostErrorResult(cellId, startedAt, thrown, limits);
    } finally {
      cellBudget.markFinished();
    }
  };

  // 串行执行单元格，避免协议通道交叉
  const runCell = (request: EvalCellRequest): Promise<EvalCellResult> => {
    const task = queue.then(() => executeCell(request));
    queue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  };

  // 释放工作进程与预算资源
  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    connection.terminate();
    budget.dispose();
  };

  // 报告内核是否仍可执行单元格
  const isAlive = (): boolean => !disposed && connection.isAlive();

  return { runCell, dispose, isAlive };
}
