/**
 * subagentWorkerNodeHandle — 真实 node:worker_threads 句柄与就绪握手
 *
 * 语义：
 * - worker 启动后必须发送就绪事件，主线程等待超时即终止并标记不健康；
 * - 退出/崩溃统一关闭 RPC 链路，让在途请求确定失败，绝不悬挂；
 * - 握手超时与退出均返回带 code 的错误，池据此拒绝等待者并补位。
 */

import { Worker } from 'node:worker_threads';
import { app } from 'electron';
import type { SubagentWorkerHandle } from './subagentWorkerPoolCore';
import { createSubagentWorkerBootstrap } from './subagentWorkerBootstrap';
import {
  createWorkerRpcLink,
  WORKER_RPC_READY_EVENT,
  type WorkerRpcFrame,
  type WorkerRpcLink,
} from './workerRpcCore';
import { SubagentWorkerError } from './workerErrorCore';
import { resolveSubagentWorkerEntryPath } from './subagentWorkerEntryPath';

/** worker 就绪握手超时（启动/模块加载的硬上限） */
export const SUBAGENT_WORKER_READY_TIMEOUT_MS = 10_000;

/** 真实 worker 句柄创建选项（测试可注入入口路径与握手超时） */
export interface NodeSubagentWorkerHandleOptions {
  /** worker 入口脚本路径（缺省按主进程产物目录解析） */
  entryPath?: string;
  /** 就绪握手超时（毫秒） */
  readyTimeoutMs?: number;
  /** 应用 userData 目录（测试可注入；缺省读取 Electron app） */
  userDataDir?: string;
}

/** 读取应用 userData 目录（未就绪/异常时返回 undefined，不阻断 worker 启动） */
function readAppUserDataDir(): string | undefined {
  try {
    return app.getPath('userData');
  } catch {
    return undefined;
  }
}

/** 真实 worker 句柄：包装 Worker 与 RPC 链路（等待就绪握手后才返回） */
export async function createNodeSubagentWorkerHandle(
  id: string,
  options: NodeSubagentWorkerHandleOptions = {},
): Promise<SubagentWorkerHandle> {
  const entryPath = options.entryPath ?? resolveSubagentWorkerEntryPath();
  const readyTimeoutMs = options.readyTimeoutMs ?? SUBAGENT_WORKER_READY_TIMEOUT_MS;
  // info 启动即注入 userData：worker 内线程链落盘优先显式目录，禁止回落 cwd
  const bootstrap = createSubagentWorkerBootstrap(options.userDataDir ?? readAppUserDataDir());
  const worker = new Worker(entryPath, {
    ...(bootstrap.userDataDir
      ? {
          workerData: bootstrap,
          env: { ...process.env, YUNA_USER_DATA_DIR: bootstrap.userDataDir },
        }
      : {}),
  });
  const exitHandlers = new Set<(reason: string) => void>();
  let closedReason: string | undefined;
  let healthy = true;
  let rejectReady: ((error: Error) => void) | undefined;
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  const link: WorkerRpcLink = createWorkerRpcLink(
    {
      send: (frame: WorkerRpcFrame) => worker.postMessage(frame),
      listen: (handler) => {
        worker.on('message', handler);
        return () => {
          worker.off('message', handler);
        };
      },
    },
    { name: id },
  );

  /** 就绪握手等待（成功、退出或超时三者先到先得） */
  const ready = new Promise<void>((resolve, reject) => {
    rejectReady = reject;
    const detach = link.onEvent((name) => {
      if (name !== WORKER_RPC_READY_EVENT) {
        return;
      }
      detach();
      if (readyTimer !== undefined) {
        clearTimeout(readyTimer);
        readyTimer = undefined;
      }
      resolve();
    });
    readyTimer = setTimeout(() => {
      detach();
      reject(
        new SubagentWorkerError(
          'WORKER_READY_TIMEOUT',
          `子代理 worker ${id} 就绪握手超时（${readyTimeoutMs}ms）`,
        ),
      );
    }, readyTimeoutMs);
    readyTimer.unref?.();
  });

  /** 统一退出处理：标记不健康、关闭链路让在途请求 reject，再通知退出监听者 */
  const handleExit = (reason: string): void => {
    healthy = false;
    if (closedReason !== undefined) {
      return;
    }
    closedReason = reason;
    if (readyTimer !== undefined) {
      clearTimeout(readyTimer);
      readyTimer = undefined;
    }
    link.close(reason);
    rejectReady?.(
      new SubagentWorkerError('WORKER_READY_TIMEOUT', `子代理 worker ${id} 已退出: ${reason}`),
    );
    for (const handler of [...exitHandlers]) {
      handler(reason);
    }
    exitHandlers.clear();
  };

  worker.on('error', (error) => {
    handleExit(error instanceof Error ? error.message : String(error));
  });
  worker.on('exit', (code) => {
    handleExit(`worker 退出，code=${code}`);
  });

  try {
    await ready;
  } catch (error) {
    healthy = false;
    handleExit(error instanceof Error ? error.message : String(error));
    await worker.terminate().catch(() => undefined);
    throw error;
  }

  return {
    id,
    call: (method, ...args) => link.call(method, ...args),
    notify: (method, ...args) => link.notify(method, ...args),
    handle: (method, handler) => link.handle(method, handler),
    unhandle: (method) => link.unhandle(method),
    onEvent: (handler) => link.onEvent(handler),
    onExit: (handler) => {
      exitHandlers.add(handler);
      return () => {
        exitHandlers.delete(handler);
      };
    },
    isHealthy: () => healthy,
    terminate: async (reason) => {
      handleExit(typeof reason === 'string' ? reason : 'worker 被终止');
      await worker.terminate();
    },
  };
}
