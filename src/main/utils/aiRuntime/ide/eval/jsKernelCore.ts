import type { JSValueHandle } from 'quickjs-wasi';

import { createEvalBudget, waitForNextBudgetTick } from './evalBudgetCore';
import type { EvalCellBudget } from './evalBudgetCore';
import { resolveEvalLimits } from './evalLimitsCore';
import {
  buildErrorResult,
  buildHostErrorResult,
  buildStopResult,
  buildSuccessOutput,
  detectHandleKind,
  readHandleError,
  unwrapAsyncCompletion,
} from './evalResultCore';
import type {
  EvalCellRequest,
  EvalCellResult,
  EvalKernelOptions,
  EvalOutputLimits,
} from './evalTypes';
import { loadQuickJsModule, loadQuickJsWasmBytes } from './quickJsLoader';

// 持久 JS 单元格内核
export interface JsKernel {
  runCell: (request: EvalCellRequest) => Promise<EvalCellResult>;
  dispose: () => void;
}

// 创建持久 JS 单元格内核
export async function createJsKernel(options: EvalKernelOptions = {}): Promise<JsKernel> {
  const quickjs = loadQuickJsModule();
  const limits: EvalOutputLimits = resolveEvalLimits(options.outputLimits);
  const budget = createEvalBudget({
    perCellTimeoutMs: options.perCellTimeoutMs ?? 5000,
    totalBudgetMs: options.totalBudgetMs,
  });
  let activeBudget: EvalCellBudget | null = null;
  let cellSequence = 0;
  let disposed = false;

  const vm = await quickjs.QuickJS.create({
    wasm: loadQuickJsWasmBytes(),
    memoryLimit: options.memoryLimitBytes ?? 32 * 1024 * 1024,
    interruptHandler: () => activeBudget?.shouldInterrupt() ?? false,
  });

  // 执行单个单元格并保持全局状态
  const runCell = async (request: EvalCellRequest): Promise<EvalCellResult> => {
    if (disposed) {
      throw new Error('JS 内核已释放');
    }
    cellSequence += 1;
    const cellId = request.cellId ?? `cell-${cellSequence}`;
    const startedAt = Date.now();
    const cellBudget = budget.beginCell({
      cellId,
      timeoutMs: request.timeoutMs,
      signal: request.signal,
    });
    activeBudget = cellBudget;
    const filename = request.filename ?? `<cell:${cellId}>`;
    let evaluation: JSValueHandle | null = null;

    try {
      const preStop = cellBudget.stopReason();
      if (preStop) {
        return buildStopResult(cellId, startedAt, preStop);
      }

      evaluation = vm.evalCode(request.code, filename, quickjs.EvalFlags.ASYNC);

      // 排空微任务直到顶层 await 落定或预算停止
      if (evaluation.isPromise) {
        while (evaluation.promiseState === 0) {
          const stopReason = cellBudget.stopReason();
          if (stopReason) {
            return buildStopResult(cellId, startedAt, stopReason);
          }
          vm.executePendingJobs();
          if (evaluation.promiseState !== 0) {
            break;
          }
          await waitForNextBudgetTick();
        }
      }

      const settled = await vm.resolvePromise(evaluation);
      if ('error' in settled) {
        try {
          return buildErrorResult(cellId, startedAt, readHandleError(settled.error), limits);
        } finally {
          settled.error.dispose();
        }
      }

      const completion = unwrapAsyncCompletion(settled.value);
      try {
        const kind = detectHandleKind(completion);
        const output = buildSuccessOutput(completion, kind, () => vm.dump(completion), limits);
        return { cellId, status: 'ok', output, durationMs: Date.now() - startedAt };
      } finally {
        if (completion !== settled.value) {
          completion.dispose();
        }
        settled.value.dispose();
      }
    } catch (thrown) {
      const stopReason = cellBudget.stopReason();
      if (stopReason) {
        return buildStopResult(cellId, startedAt, stopReason);
      }
      return buildHostErrorResult(cellId, startedAt, thrown, limits);
    } finally {
      activeBudget = null;
      cellBudget.markFinished();
      evaluation?.dispose();
    }
  };

  // 释放 WASM VM 与会话预算
  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    activeBudget = null;
    budget.dispose();
    vm.dispose();
  };

  return { runCell, dispose };
}
