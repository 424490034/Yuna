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
import { resolveDshRemoteMethod } from './cordisTypertFastPath';
import { hydrateDshRemoteCallArgs } from './services/dshActionCardBridge';
import {
  attachSharedRemoteStream,
  detachSharedRemoteStream,
  isSharedRemoteStreamEndpoint,
} from './dshSharedRemoteStream';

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

/** 运行中的流控制器（窗口 id → streamId → 中止器）：streamId 仅窗口内唯一，跨窗口同名流互不覆盖 */
const streamControllers = new Map<number, Map<string, AbortController>>();

/**
 * 取指定窗口的流控制器表（不存在则创建）
 *
 * @param senderId 渲染窗口 WebContents id
 * @returns 该窗口的 streamId → 中止器表
 */
function getSenderControllers(senderId: number): Map<string, AbortController> {
  let controllers = streamControllers.get(senderId);
  if (!controllers) {
    controllers = new Map<string, AbortController>();
    streamControllers.set(senderId, controllers);
  }
  return controllers;
}

/**
 * 仅当表内仍是本次控制器时移除条目（避免旧流收尾误删同窗口同名新流）
 *
 * @param senderId 渲染窗口 WebContents id
 * @param streamId 流 id
 * @param controller 本次流的中止器
 */
function releaseSenderController(senderId: number, streamId: string, controller: AbortController): void {
  const controllers = streamControllers.get(senderId);
  if (!controllers || controllers.get(streamId) !== controller) {
    return;
  }
  controllers.delete(streamId);
  if (controllers.size === 0) {
    streamControllers.delete(senderId);
  }
}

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
      const resolvedMethod = resolveDshRemoteMethod(ctx, service, namespace, method);
      if (!resolvedMethod) {
        return false;
      }
      if (isSharedRemoteStreamEndpoint(namespace, method)) {
        void (async () => {
          try {
            const hydratedArgs = await hydrateDshRemoteCallArgs(
              namespace,
              method,
              args,
              resolvedMethod.service ?? service,
            );
            attachSharedRemoteStream({
              sender,
              streamId,
              namespace,
              method,
              resolvedMethod,
              hydratedArgs,
            });
          } catch (error) {
            if (!sender.isDestroyed()) {
              sendFrame(sender, {
                streamId,
                done: true,
                error: wireError(error, 'gateway/remote-threw'),
              });
            }
          }
        })();
        return true;
      }
      const senderId = sender.id;
      const controllers = getSenderControllers(senderId);
      const controller = new AbortController();
      const previous = controllers.get(streamId);
      controllers.set(streamId, controller);
      if (previous) {
        // info 同一窗口重复 attach 同 id：中止旧流，避免遗留后台生成器
        previous.abort();
      }
      sender.once('destroyed', () => {
        controller.abort();
        releaseSenderController(senderId, streamId, controller);
      });
      void (async () => {
        try {
          const hydratedArgs = await hydrateDshRemoteCallArgs(
            namespace,
            method,
            args,
            resolvedMethod.service ?? service,
          );
          // info 官方描述符声明取消信号入参时补 controller.signal；未声明的不传，
          //      旧兼容路径（无描述符）维持末尾追加 signal 的既有行为
          const passSignal =
            resolvedMethod.cancellation === true || resolvedMethod.cancellation === undefined;
          const stream = passSignal
            ? resolvedMethod.fn(...hydratedArgs, controller.signal)
            : resolvedMethod.fn(...hydratedArgs);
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
          releaseSenderController(senderId, streamId, controller);
        }
      })();
      return true;
    },
  );

  ipcMain.handle(IpcMainKey.DshRemoteStreamDetach, (event: IpcMainInvokeEvent, streamId: unknown) => {
    if (typeof streamId !== 'string' || !streamId) {
      return false;
    }
    const sender = event.sender;
    if (!sender) {
      return false;
    }
    if (detachSharedRemoteStream(sender.id, streamId)) {
      return true;
    }
    const controller = streamControllers.get(sender.id)?.get(streamId);
    if (!controller) {
      return false;
    }
    controller.abort();
    releaseSenderController(sender.id, streamId, controller);
    return true;
  });
}
