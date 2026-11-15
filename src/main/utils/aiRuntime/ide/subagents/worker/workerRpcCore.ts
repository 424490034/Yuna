/**
 * workerRpcCore — 主线程与子代理 worker 线程之间的消息 RPC（纯逻辑层）
 *
 * 语义：
 * - call：请求/响应（按 id 关联），失败以错误帧回传；
 * - notify：单向通知（到达顺序与发送顺序一致）；
 * - event：流式事件（与 notify 共用同一通道，顺序保持）；
 * - cancel：调用方取消在途请求，对端收到 onCancel 回调；
 * - close：传输关闭或 worker 崩溃时，全部在途请求立即以明确错误 reject，绝不悬挂。
 *
 * 本模块不导入 worker_threads，主线程与 worker 使用同一实现，便于注入内存端点做单测。
 */

import {
  deserializeWorkerError,
  serializeWorkerError,
  WorkerRpcRemoteError,
  type WorkerRpcErrorPayload,
} from './workerErrorCore';
import { sanitizeWorkerPayload } from './workerPayloadCore';

// info 错误序列化/重建统一由 workerErrorCore 提供（保留结构化元数据）
export { deserializeWorkerError, serializeWorkerError, WorkerRpcRemoteError };
export type { WorkerRpcErrorPayload, WorkerRpcRemoteErrorOptions } from './workerErrorCore';

/** worker 就绪握手事件名（主线程据此判定启动成功） */
export const WORKER_RPC_READY_EVENT = 'worker-ready';

/** 轮次心跳事件名（worker 在 runTurn 期间周期上报） */
export const WORKER_RPC_HEARTBEAT_EVENT = 'turn-heartbeat';

/** 轮次心跳上报间隔（15 秒） */
export const WORKER_TURN_HEARTBEAT_INTERVAL_MS = 15_000;

/** 无心跳判定卡死的阈值（60 秒，长任务心跳不断即不误杀） */
export const WORKER_TURN_HEARTBEAT_TIMEOUT_MS = 60_000;

/** RPC 线上帧（请求 / 响应 / 通知 / 流事件 / 取消） */
export type WorkerRpcFrame =
  | { t: 'call'; id: number; m: string; a: unknown[] }
  | { t: 'ok'; id: number; v: unknown }
  | { t: 'err'; id: number; e: WorkerRpcErrorPayload }
  | { t: 'note'; m: string; a: unknown[] }
  | { t: 'event'; name: string; p: unknown }
  | { t: 'cancel'; id: number; reason?: string };

/** 传输端点（主线程侧 worker 包装 / worker 侧 parentPort 包装） */
export interface WorkerRpcEndpoint {
  /** 发送一帧 */
  send(frame: WorkerRpcFrame): void;
  /** 注册帧处理器，返回解绑函数 */
  listen(handler: (frame: WorkerRpcFrame) => void): () => void;
}

/** RPC 链路关闭错误（传输失败、worker 退出或显式关闭） */
export class WorkerRpcClosedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkerRpcClosedError';
  }
}

/** 链路创建选项 */
export interface WorkerRpcLinkOptions {
  /** 链路名称（日志/错误文案） */
  name: string;
  /** 对端取消回调（收到 cancel 帧时触发） */
  onCancel?: (id: number, reason: string | undefined) => void;
}

/** RPC 链路（双向同构） */
export interface WorkerRpcLink {
  /** 异步请求；传输关闭时返回明确错误 */
  call<T>(method: string, ...args: unknown[]): Promise<T>;
  /** 单向通知（关闭后静默丢弃） */
  notify(method: string, ...args: unknown[]): void;
  /** 注册请求处理器 */
  handle(method: string, handler: (...args: unknown[]) => unknown): void;
  /** 注销请求处理器（租约归还时清理宿主桥） */
  unhandle(method: string): void;
  /** 注册通知处理器 */
  onNotify(method: string, handler: (...args: unknown[]) => void): void;
  /** 注册流事件处理器，返回解绑函数 */
  onEvent(handler: (name: string, payload: unknown) => void): () => void;
  /** 发送流事件 */
  emitEvent(name: string, payload: unknown): void;
  /** 取消本端发起的在途请求（拒绝本地 promise 并通知对端） */
  cancel(id: number, reason?: string): void;
  /** 关闭链路：拒绝全部在途请求并解绑端点 */
  close(reason?: string): void;
  /** 链路是否已关闭 */
  readonly closed: boolean;
}

/** 在途请求结算器 */
interface PendingCall {
  resolve(value: unknown): void;
  reject(error: Error): void;
  method: string;
}

/** 请求处理器最小面（方法语法避免严格函数类型不兼容） */
interface RequestHandler {
  invoke(args: unknown[]): unknown;
}

/** 通知/事件处理器集合 */
interface NotifyHandler {
  invoke(args: unknown[]): void;
}

/** 错误帧构造（保留结构化字段） */
function toErrorPayload(error: unknown): WorkerRpcErrorPayload {
  return serializeWorkerError(error);
}

/** 由错误载荷重建错误实例（保留名称与结构化字段） */
function fromErrorPayload(payload: WorkerRpcErrorPayload): Error {
  return deserializeWorkerError(payload);
}

/**
 * 创建 RPC 链路。
 * @param endpoint 传输端点
 * @param options 链路名称与取消回调
 */
export function createWorkerRpcLink(
  endpoint: WorkerRpcEndpoint,
  options: WorkerRpcLinkOptions,
): WorkerRpcLink {
  const handlers = new Map<string, RequestHandler>();
  const notifyHandlers = new Map<string, NotifyHandler>();
  const eventHandlers = new Set<(name: string, payload: unknown) => void>();
  const pending = new Map<number, PendingCall>();
  let nextId = 1;
  let closeReason: string | undefined;

  /** 关闭链路并拒绝全部在途请求（幂等） */
  const close = (reason = 'closed'): void => {
    if (closeReason !== undefined) {
      return;
    }
    closeReason = reason;
    detach();
    const error = new WorkerRpcClosedError(`子代理 worker RPC 链路 ${options.name} 已关闭: ${reason}`);
    for (const item of pending.values()) {
      item.reject(error);
    }
    pending.clear();
    eventHandlers.clear();
  };

  /** 收到响应帧：按 id 结算在途请求 */
  const settle = (frame: Extract<WorkerRpcFrame, { t: 'ok' | 'err' }>): void => {
    const item = pending.get(frame.id);
    if (!item) {
      return;
    }
    pending.delete(frame.id);
    if (frame.t === 'ok') {
      item.resolve(frame.v);
    } else {
      item.reject(fromErrorPayload(frame.e));
    }
  };

  /** 分发请求帧：处理器同步或异步结果统一回帧 */
  const dispatchCall = (frame: Extract<WorkerRpcFrame, { t: 'call' }>): void => {
    const handler = handlers.get(frame.m);
    const fail = (error: unknown): void => {
      if (closeReason !== undefined) {
        return;
      }
      endpoint.send({ t: 'err', id: frame.id, e: toErrorPayload(error) });
    };
    if (!handler) {
      fail(new Error(`对端未注册 RPC 方法: ${frame.m}`));
      return;
    }
    let result: unknown;
    try {
      result = handler.invoke(frame.a);
    } catch (error) {
      fail(error);
      return;
    }
    Promise.resolve(result).then(
      (value) => {
        if (closeReason !== undefined) {
          return;
        }
        // info 响应跨线程必须可 structuredClone：函数/Symbol 剔除，安全化失败回明确错误
        let safeValue: unknown;
        try {
          safeValue = sanitizeWorkerPayload(value);
        } catch (error) {
          fail(
            new Error(
              `RPC 响应无法跨线程序列化: ${error instanceof Error ? error.message : String(error)}`,
            ),
          );
          return;
        }
        endpoint.send({ t: 'ok', id: frame.id, v: safeValue });
      },
      fail,
    );
  };

  /** 单一入口分发线上帧 */
  const receive = (frame: WorkerRpcFrame): void => {
    switch (frame.t) {
      case 'call':
        dispatchCall(frame);
        return;
      case 'ok':
      case 'err':
        settle(frame);
        return;
      case 'note': {
        const handler = notifyHandlers.get(frame.m);
        handler?.invoke(frame.a);
        return;
      }
      case 'event':
        for (const handler of eventHandlers) {
          handler(frame.name, frame.p);
        }
        return;
      case 'cancel':
        options.onCancel?.(frame.id, frame.reason);
        return;
    }
  };

  const detach = endpoint.listen(receive);

  return {
    call<T>(method: string, ...args: unknown[]): Promise<T> {
      if (closeReason !== undefined) {
        return Promise.reject(
          new WorkerRpcClosedError(`子代理 worker RPC 链路 ${options.name} 已关闭: ${closeReason}`),
        );
      }
      const id = nextId++;
      return new Promise<T>((resolve, reject) => {
        pending.set(id, {
          method,
          resolve: (value) => resolve(value as T),
          reject,
        });
        try {
          endpoint.send({ t: 'call', id, m: method, a: args });
        } catch (error) {
          pending.delete(id);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },
    notify(method, ...args) {
      if (closeReason !== undefined) {
        return;
      }
      endpoint.send({ t: 'note', m: method, a: args });
    },
    handle(method, handler) {
      handlers.set(method, { invoke: (args) => handler(...args) });
    },
    unhandle(method) {
      handlers.delete(method);
    },
    onNotify(method, handler) {
      notifyHandlers.set(method, { invoke: (args) => handler(...args) });
    },
    onEvent(handler) {
      eventHandlers.add(handler);
      return () => {
        eventHandlers.delete(handler);
      };
    },
    emitEvent(name, payload) {
      if (closeReason !== undefined) {
        return;
      }
      endpoint.send({ t: 'event', name, p: payload });
    },
    cancel(id, reason) {
      const item = pending.get(id);
      if (!item) {
        return;
      }
      pending.delete(id);
      item.reject(new WorkerRpcRemoteError(`请求 ${item.method} 已取消`, 'AbortError'));
      if (closeReason === undefined) {
        endpoint.send({ t: 'cancel', id, ...(reason ? { reason } : {}) });
      }
    },
    close,
    get closed() {
      return closeReason !== undefined;
    },
  };
}

/** 内存端点对：测试与同进程嵌入用（顺序即投递顺序） */
export function createInMemoryRpcPair(options?: {
  leftName?: string;
  rightName?: string;
  onLeftCancel?: (id: number, reason: string | undefined) => void;
  onRightCancel?: (id: number, reason: string | undefined) => void;
}): { left: WorkerRpcLink; right: WorkerRpcLink; close(reason?: string): void } {
  let leftHandler: ((frame: WorkerRpcFrame) => void) | undefined;
  let rightHandler: ((frame: WorkerRpcFrame) => void) | undefined;
  let closed = false;
  const leftEndpoint: WorkerRpcEndpoint = {
    send: (frame) => {
      if (!closed) {
        rightHandler?.(frame);
      }
    },
    listen: (handler) => {
      leftHandler = handler;
      return () => {
        if (leftHandler === handler) {
          leftHandler = undefined;
        }
      };
    },
  };
  const rightEndpoint: WorkerRpcEndpoint = {
    send: (frame) => {
      if (!closed) {
        leftHandler?.(frame);
      }
    },
    listen: (handler) => {
      rightHandler = handler;
      return () => {
        if (rightHandler === handler) {
          rightHandler = undefined;
        }
      };
    },
  };
  const left = createWorkerRpcLink(leftEndpoint, {
    name: options?.leftName ?? 'left',
    ...(options?.onLeftCancel ? { onCancel: options.onLeftCancel } : {}),
  });
  const right = createWorkerRpcLink(rightEndpoint, {
    name: options?.rightName ?? 'right',
    ...(options?.onRightCancel ? { onCancel: options.onRightCancel } : {}),
  });
  return {
    left,
    right,
    close(reason = 'closed') {
      closed = true;
      left.close(reason);
      right.close(reason);
    },
  };
}
