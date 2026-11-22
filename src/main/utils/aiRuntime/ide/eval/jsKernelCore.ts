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
import type { EvalToolBridge } from './evalToolBridgeTypes';
import type {
  EvalCellRequest,
  EvalCellResult,
  EvalKernelOptions,
  EvalOutputLimits,
} from './evalTypes';
import type { EvalPreludeHost } from './evalPreludeHostCore';
import { registerJsPreludeBridge } from './jsPreludeBridgeCore';
import type { JsPreludeBridgeHost } from './jsPreludeBridgeCore';
import { installJsPrelude, readJsConsole, resetJsConsole } from './jsPreludeCore';
import { registerJsToolBridge } from './jsToolBridgeCore';
import type { JsToolBridgeHost } from './jsToolBridgeCore';
import { loadQuickJsModule, loadQuickJsWasmBytes } from './quickJsLoader';

// JS 内核启动选项
export interface JsKernelOptions extends EvalKernelOptions {
  // 外部工具桥
  toolBridge?: EvalToolBridge;
  // 追加注入的 prelude 代码
  prelude?: string;
  // prelude 宿主，提供 __yuna_prelude__ 回调
  preludeHost?: EvalPreludeHost;
}

// 持久 JS 单元格内核
export interface JsKernel {
  runCell: (request: EvalCellRequest) => Promise<EvalCellResult>;
  dispose: () => void;
}

// 创建持久 JS 单元格内核
export async function createJsKernel(options: JsKernelOptions = {}): Promise<JsKernel> {
  const quickjs = loadQuickJsModule();
  const limits: EvalOutputLimits = resolveEvalLimits(options.outputLimits);
  const budget = createEvalBudget({
    perCellTimeoutMs: options.perCellTimeoutMs ?? 5000,
    totalBudgetMs: options.totalBudgetMs,
  });
  let activeBudget: EvalCellBudget | null = null;
  // 当前单元格取消信号
  let activeSignal: AbortSignal | undefined;
  let cellSequence = 0;
  let disposed = false;

  const vm = await quickjs.QuickJS.create({
    wasm: loadQuickJsWasmBytes(),
    memoryLimit: options.memoryLimitBytes ?? 32 * 1024 * 1024,
    interruptHandler: () => activeBudget?.shouldInterrupt() ?? false,
  });

  // 工具桥宿主注册，未启用时保持为 null
  let toolHost: JsToolBridgeHost | null = null;
  // prelude 桥宿主注册，未启用时保持为 null
  let preludeHost: JsPreludeBridgeHost | null = null;
  try {
    if (options.toolBridge) {
      toolHost = registerJsToolBridge({
        vm,
        bridge: options.toolBridge,
        getSignal: () => activeSignal,
      });
    }
    const activePreludeHost = options.preludeHost;
    if (activePreludeHost) {
      preludeHost = registerJsPreludeBridge({
        vm,
        dispatch: (namespace, parameters) => activePreludeHost.invoke(namespace, parameters),
        getSignal: () => activeSignal,
      });
    }
    installJsPrelude(vm, {
      withToolHelpers: Boolean(options.toolBridge),
      additional: options.prelude,
    });
  } catch (error) {
    preludeHost?.dispose();
    toolHost?.dispose();
    vm.dispose();
    throw error;
  }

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
    activeSignal = request.signal;
    const filename = request.filename ?? `<cell:${cellId}>`;
    let evaluation: JSValueHandle | null = null;

    try {
      const preStop = cellBudget.stopReason();
      if (preStop) {
        return buildStopResult(cellId, startedAt, preStop);
      }

      resetJsConsole(vm);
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
          const errorResult = buildErrorResult(cellId, startedAt, readHandleError(settled.error), limits);
          const logs = readJsConsole(vm);
          if (logs && errorResult.error) {
            errorResult.error.text = errorResult.error.text ? `${logs}\n${errorResult.error.text}` : logs;
          }
          return errorResult;
        } finally {
          settled.error.dispose();
        }
      }

      const completion = unwrapAsyncCompletion(settled.value);
      try {
        const kind = detectHandleKind(completion);
        const output = buildSuccessOutput(completion, kind, () => vm.dump(completion), limits);
        const logs = readJsConsole(vm);
        if (logs) {
          output.text = output.kind === 'undefined' ? logs : (output.text ? `${logs}\n${output.text}` : logs);
        }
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
      activeSignal = undefined;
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
    activeSignal = undefined;
    preludeHost?.dispose();
    toolHost?.dispose();
    budget.dispose();
    vm.dispose();
  };

  return { runCell, dispose };
}
