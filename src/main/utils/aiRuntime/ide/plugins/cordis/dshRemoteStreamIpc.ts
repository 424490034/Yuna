/**
 * dshRemoteStreamIpc — Host 服务远端流的 IPC 桥（主进程）。
 *
 * 渲染层 client 插件对 Host 服务流式 remote 端点（如 cuaAccess/sessionApps、
 * appCast/events、frameForwarding/events）的调用经本桥落到 cordis root ctx 上
 * 的服务实例 async generator：逐帧推送到发起窗口，取消/窗口销毁即中止生成器。
 */
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { IpcMainKey } from '../../../../../consts';
import { getRootCtx } from './cordisRuntime';
import { hydrateDshRemoteCallArgs } from './services/dshActionCardBridge';

/** 渲染层 attach 请求 */
interface DshRemoteStreamAttachRequest {
  /** 流 id（渲染层生成） */
  streamId?: unknown;
  /** 命名空间（如 cuaAccess） */
  namespace?: unknown;
  /** 方法名（如 sessionApps） */
  method?: unknown;
  /** 调用参数（不含取消信号） */
  args?: unknown;
}

/** 是否已注册（幂等） */
let registered = false;

/** 运行中的流控制器（streamId → 中止器） */
const streamControllers = new Map<string, AbortController>();

/** 向渲染窗口发送一帧（窗口销毁后丢弃） */
function sendFrame(sender: WebContents, payload: unknown): void {
  if (!sender.isDestroyed()) {
    sender.send(IpcMainKey.DshRemoteStreamFrame, payload);
  }
}

/** 归一错误为线上形态（保留 code/message） */
function wireError(error: unknown, fallbackCode: string): { code: string; message: string } {
  if (error && typeof error === 'object') {
    const record = error as { code?: unknown; message?: unknown };
    const code = typeof record.code === 'string' && record.code ? record.code : fallbackCode;
    const message =
      typeof record.message === 'string' && record.message
        ? record.message
        : error instanceof Error
          ? error.message
          : String(error);
    return { code, message };
  }
  return { code: fallbackCode, message: error instanceof Error ? error.message : String(error) };
}

/** 注册 dsh 远端流 IPC（attach / detach，幂等） */
export function registerDshRemoteStreamIpc(): void {
  if (registered) {
    return;
  }
  registered = true;

  ipcMain.handle(
    IpcMainKey.DshRemoteStreamAttach,
    (event: IpcMainInvokeEvent, request: DshRemoteStreamAttachRequest) => {
      const sender = event.sender;
      if (!sender || sender.isDestroyed()) {
        return false;
      }
      const streamId = typeof request?.streamId === 'string' ? request.streamId : '';
      const namespace = typeof request?.namespace === 'string' ? request.namespace : '';
      const method = typeof request?.method === 'string' ? request.method : '';
      const args = Array.isArray(request?.args) ? request.args : [];
      if (!streamId || !namespace || !method) {
        return false;
      }
      const ctx = getRootCtx();
      if (!ctx) {
        return false;
      }
      let service: unknown;
      try {
        service = ctx.get(namespace);
      } catch {
        service = undefined;
      }
      const fn = (service as Record<string, unknown> | undefined)?.[method];
      if (typeof fn !== 'function') {
        return false;
      }
      const controller = new AbortController();
      streamControllers.set(streamId, controller);
      sender.once('destroyed', () => {
        controller.abort();
        streamControllers.delete(streamId);
      });
      void (async () => {
        try {
          const hydratedArgs = await hydrateDshRemoteCallArgs(namespace, method, args, service);
          const stream = (fn as (...callArgs: unknown[]) => unknown).apply(service, [
            ...hydratedArgs,
            controller.signal,
          ]);
          let seq = 0;
          for await (const value of stream as AsyncIterable<unknown>) {
            if (controller.signal.aborted) {
              return;
            }
            sendFrame(sender, { streamId, seq, value });
            seq += 1;
          }
          if (!controller.signal.aborted) {
            sendFrame(sender, { streamId, done: true });
          }
        } catch (error) {
          if (!controller.signal.aborted) {
            sendFrame(sender, {
              streamId,
              done: true,
              error: wireError(error, 'gateway/remote-threw'),
            });
          }
        } finally {
          if (streamControllers.get(streamId) === controller) {
            streamControllers.delete(streamId);
          }
        }
      })();
      return true;
    },
  );

  ipcMain.handle(IpcMainKey.DshRemoteStreamDetach, (_event: IpcMainInvokeEvent, streamId: unknown) => {
    if (typeof streamId !== 'string' || !streamId) {
      return false;
    }
    const controller = streamControllers.get(streamId);
    if (!controller) {
      return false;
    }
    controller.abort();
    streamControllers.delete(streamId);
    return true;
  });
}
