// info ToolExecRuntime — 主进程侧 tool_exec 运行时
// info 职责：
//   1. 管理 worker 池（复用、失效重建、空闲回收）
//   2. 超时控制（setTimeout + worker.terminate()）
//   3. 消息分发（worker ↔ 主进程双向消息）
//   4. 工具调用代理（callTool → ToolCallProxy）
//   5. abort signal 联动（父级取消时终止 worker）

import type { Worker } from 'worker_threads';
import {
  TOOL_EXEC_CONSTANTS,
  type ToolExecErrorCode,
} from './constants';
import type {
  ToolExecRuntimeOptions,
  ToolExecContext,
  ExecResult,
  MainToWorkerMessage,
  WorkerToMainMessage,
} from './types';
import { WorkerPool } from './WorkerPool';
import { ToolCallProxy } from './ToolCallProxy';
import { aiLogger } from '../../../../../logger';

// info 主进程侧 tool_exec 运行时（单例模式由外部管理）
export class ToolExecRuntime {
  // info worker 池（容量 1，长期复用）
  private readonly pool: WorkerPool;

  // info 工具调用代理（处理 worker 的 callTool 请求）
  private readonly callProxy: ToolCallProxy;

  // info 默认执行超时时间
  private readonly timeoutMs: number;

  // info 运行时是否已 dispose
  private disposed = false;

  constructor(options?: ToolExecRuntimeOptions) {
    this.timeoutMs =
      options?.timeoutMs ?? TOOL_EXEC_CONSTANTS.EXECUTION_TIMEOUT_MS;
    this.pool = new WorkerPool({
      idleTimeoutMs: options?.pool?.idleTimeoutMs,
      resourceLimits: options?.pool?.resourceLimits,
    });
    this.callProxy = new ToolCallProxy();
  }

  // info 执行用户代码
  // info 流程：acquire worker → 发 exec 消息 → 监听结果/工具调用 → 超时兜底 → release
  async run(code: string, context: ToolExecContext): Promise<ExecResult> {
    if (this.disposed) {
      return {
        result: undefined,
        isError: true,
        error: 'ToolExecRuntime 已销毁，无法执行',
      };
    }

    const worker = await this.pool.acquire();
    const requestId = `exec_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2)}`;

    aiLogger.info(
      `[ToolExecRuntime] 开始执行 tool_exec: requestId=${requestId}, parentToolCallId=${context.parentToolCallId}`,
    );

    const result = await this.runWithTimeout(worker, code, requestId, context);

    // info 归还 worker（启动空闲回收计时）
    this.pool.release(worker);

    return result;
  }

  // info 销毁运行时（释放所有 worker）
  // info 应用退出时调用
  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    await this.pool.dispose();
    aiLogger.info('[ToolExecRuntime] 已销毁');
  }

  // info 带超时控制的执行核心
  // info 监听 worker 消息：result/error → 完成，callTool → 代理执行，log → 忽略（已通过 IPC）
  private runWithTimeout(
    worker: Worker,
    code: string,
    requestId: string,
    context: ToolExecContext,
  ): Promise<ExecResult> {
    return new Promise<ExecResult>((resolve) => {
      let finished = false;
      let timedOut = false;

      // info 完成统一收尾（清理所有监听器和定时器，标记 finished）
      const finalize = (output: ExecResult) => {
        if (finished) return;
        finished = true;
        clearTimeout(timeoutId);
        if (context.parentAbortSignal) {
          context.parentAbortSignal.removeEventListener('abort', onAbort);
        }
        worker.off('message', onMessage);
        worker.off('error', onError);
        worker.off('exit', onExit);
        resolve(output);
      };

      // info 超时定时器 — 兜底 terminate
      const timeoutId = setTimeout(() => {
        timedOut = true;
        aiLogger.warn(
          `[ToolExecRuntime] 执行超时 ${this.timeoutMs}ms，terminate worker`,
        );
        void (async () => {
          try {
            worker.postMessage({
              type: 'abort',
              requestId,
            } satisfies MainToWorkerMessage);
            // info 给 worker 一点时间清理，然后强制 terminate
            await new Promise((r) => setTimeout(r, 100));
            await worker.terminate();
          } catch {
            // info terminate 失败忽略
          }
          finalize({
            result: undefined,
            error: `tool_exec timed out after ${this.timeoutMs}ms`,
            isError: true,
          });
        })();
      }, this.timeoutMs);
      timeoutId.unref();

      // info 父级 abortSignal 联动
      const onAbort = () => {
        if (finished) return;
        aiLogger.info('[ToolExecRuntime] 父级 abortSignal 触发，终止执行');
        void worker.terminate();
        finalize({
          result: undefined,
          error: 'tool_exec aborted by parent signal',
          isError: true,
        });
      };

      // info worker 消息分发
      const onMessage = (msg: WorkerToMainMessage) => {
        if (finished) return;
        switch (msg.type) {
          case 'result':
            finalize({
              result: msg.result,
              logs: msg.logs,
              isError: false,
            });
            break;
          case 'error':
            finalize({
              result: undefined,
              error: msg.error,
              logs: msg.logs,
              isError: true,
            });
            break;
          case 'callTool':
            // info 代理工具调用（结果通过 worker.postMessage 回传）
            void this.callProxy.handleCallTool(msg, worker, context);
            break;
          case 'log':
            // info 日志已在 worker 内捕获，此处忽略避免重复处理
            break;
        }
      };

      const onError = (err: Error) => {
        finalize({
          result: undefined,
          error: err.message,
          isError: true,
        });
      };

      const onExit = (code: number) => {
        // info 超时路径已通过 terminate() 强制退出，不再重复上报 exit
        if (timedOut) return;
        if (finished) return;
        finalize({
          result: undefined,
          error: `tool_exec worker exited unexpectedly (code=${code})`,
          isError: true,
        });
      };

      // info 提前注册监听器，避免错过首次消息
      worker.on('message', onMessage);
      worker.on('error', onError);
      worker.on('exit', onExit);

      // info 父级 abortSignal 已触发则立即终止
      if (context.parentAbortSignal) {
        if (context.parentAbortSignal.aborted) {
          onAbort();
          return;
        }
        context.parentAbortSignal.addEventListener('abort', onAbort);
      }

      // info 发送 exec 消息启动执行
      worker.postMessage({
        type: 'exec',
        code,
        requestId,
      } satisfies MainToWorkerMessage);
    });
  }
}

// info 错误码 → 友好错误信息映射（供外部包装使用）
export function formatToolExecError(
  code: ToolExecErrorCode,
  detail?: string,
): string {
  const messages: Record<ToolExecErrorCode, string> = {
    TOOL_EXEC_TIMEOUT: `执行超时${detail ? `：${detail}` : ''}`,
    TOOL_EXEC_MODULE_NOT_ALLOWED: `禁止访问的模块${detail ? `：${detail}` : ''}`,
    TOOL_EXEC_TOOL_REQUIRES_APPROVAL: `工具需要审批，请在沙箱外调用${
      detail ? `：${detail}` : ''
    }`,
    TOOL_EXEC_TOOL_NOT_FOUND: `工具未注册${detail ? `：${detail}` : ''}`,
    TOOL_EXEC_OUTPUT_NOT_SERIALIZABLE: `输出不可序列化${
      detail ? `：${detail}` : ''
    }`,
    TOOL_EXEC_OUT_OF_MEMORY: `内存超限（OOM）${detail ? `：${detail}` : ''}`,
    TOOL_EXEC_WORKER_CRASHED: `worker 异常退出${detail ? `：${detail}` : ''}`,
    TOOL_EXEC_RUNTIME_ERROR: `运行时错误${detail ? `：${detail}` : ''}`,
    TOOL_EXEC_META_RECURSION_BLOCKED: `禁止递归调用 meta-tools`,
  };
  return messages[code];
}
