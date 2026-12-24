/**
 * dshHostRemoteStream — 渲染层消费 Host 服务远端流的 IPC 客户端。
 *
 * 官方 gateway 的流式 remote 端点由 Host 服务 async generator 提供；宿主禁止渲染层
 * 对 nodeServer 建立常驻 HTTP 长连接（Chromium 同口径连接池 6 条上限），故流帧统一经
 * Electron IPC 推送：
 *   1. 渲染层 invoke attach（streamId + namespace + method + args）
 *   2. 主进程调用 Host 服务生成器，逐帧 webContents.send 到渲染层
 *   3. 渲染层 signal 中止或消费结束时 invoke detach，主进程中止生成器
 *
 * 帧为 JSON 可序列化值；错误经 RemoteError 形态重建并抛出。
 */
import { IpcMainKey } from '../../../../../../../../main/consts';
import { DshRemoteError, normalizeDshRemoteError } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshRemoteError';

/** 主进程推送的流帧 */
interface DshStreamWireFrame {
  /** 流 id */
  streamId?: unknown;
  /** 帧类型：内容帧带 value；终局帧带 done */
  done?: unknown;
  /** 内容帧载荷 */
  value?: unknown;
  /** 终局错误（线上形态） */
  error?: unknown;
}

/** 渲染层 IPC 客户端消费面 */
interface DshRendererIpc {
  /** 订阅主进程推送 */
  on(channel: string, listener: (...args: unknown[]) => void): (() => void) | undefined;
  /** 调用主进程处理器 */
  invokeMessage(channel: string, args?: unknown[]): Promise<unknown>;
}

/** 流 id 序号（递增保唯一） */
let streamSequence = 0;

/**
 * 取渲染层 IPC 客户端（非 Electron 环境返回 undefined）
 *
 * @returns IPC 客户端
 */
function getRendererIpc(): DshRendererIpc | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  return window.electron?.ipcRenderer as DshRendererIpc | undefined;
}

/** 等待队列条目（值 / 终止） */
type StreamQueueItem =
  | { kind: 'value'; value: unknown }
  | { kind: 'end'; error?: Error };

/**
 * 打开一条 Host 服务远端流（官方 stream remote 端点的宿主 IPC 等价实现）
 *
 * @param namespace 命名空间（如 cuaAccess）
 * @param method 方法名（如 sessionApps）
 * @param args 调用参数（不含取消信号）
 * @param signal 取消信号
 * @returns 逐帧异步迭代器
 */
export async function * openDshHostRemoteStream(
  namespace: string,
  method: string,
  args: unknown[],
  signal: AbortSignal,
): AsyncIterable<unknown> {
  const ipc = getRendererIpc();
  if (!ipc) {
    throw new DshRemoteError('gateway/unavailable', 'dsh remote stream requires Electron IPC');
  }
  streamSequence += 1;
  const streamId = `${namespace}/${method}#${streamSequence}`;
  const queue: StreamQueueItem[] = [];
  /** 等待队列的消费者唤醒器 */
  let wake: (() => void) | undefined;
  /** 推送一条队列项并唤醒消费者 */
  const pushItem = (item: StreamQueueItem): void => {
    queue.push(item);
    const resolver = wake;
    wake = undefined;
    resolver?.();
  };
  const unsubscribe = ipc.on(IpcMainKey.DshRemoteStreamFrame, (...frameArgs: unknown[]) => {
    const frame = frameArgs[0] as DshStreamWireFrame | undefined;
    if (!frame || frame.streamId !== streamId) {
      return;
    }
    if (frame.done === true) {
      pushItem(
        frame.error !== undefined && frame.error !== null
          ? { kind: 'end', error: normalizeDshRemoteError(frame.error) }
          : { kind: 'end' },
      );
      return;
    }
    pushItem({ kind: 'value', value: frame.value });
  });
  /** 取消时唤醒等待并结束流 */
  const onAbort = (): void => {
    pushItem({ kind: 'end' });
  };
  if (signal.aborted) {
    unsubscribe?.();
    return;
  }
  signal.addEventListener('abort', onAbort, { once: true });
  let attached = false;
  try {
    const result = await ipc.invokeMessage(IpcMainKey.DshRemoteStreamAttach, [
      { streamId, namespace, method, args },
    ]);
    attached = result === true;
    if (!attached) {
      throw new DshRemoteError(
        'gateway/not-found',
        `dsh remote stream unavailable: ${namespace}/${method}`,
      );
    }
    while (!signal.aborted) {
      const item = queue.shift();
      if (item === undefined) {
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        continue;
      }
      if (item.kind === 'end') {
        if (item.error) {
          throw item.error;
        }
        return;
      }
      yield item.value;
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
    unsubscribe?.();
    if (attached) {
      void ipc.invokeMessage(IpcMainKey.DshRemoteStreamDetach, [streamId]).catch(() => undefined);
    }
  }
}
