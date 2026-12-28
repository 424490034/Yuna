/**
 * 语音讨论事件订阅客户端：Electron IPC 推送 + 指数退避重连（1s/2s/4s/8s 封顶 15s）。
 * 事件流走主进程 webContents.send 推送——attach 声明订阅（首帧回快照）、
 * 逐事件推送、detach 即退订；渲染层不建立按窗口常驻的 HTTP 长连接
 * （Chromium same-origin 连接池 6 条且全窗口共享，常驻流会挤占 /api/** 请求）。
 * 断线自动重连沿用；事件解析经 isDiscussionEvent 守卫，非法事件丢弃；
 * connect 幂等，disconnect 清待重连定时器。
 */

import { IpcMainKey } from '../../vendor/main/consts';
import { isDiscussionEvent } from '../../vendor/shared/ide/discussionSettings';
import type { DiscussionEvent } from '../../vendor/shared/ide/discussionSettings';

/** IPC 帧载荷（主进程推送） */
interface DiscussionIpcFrame {
  /** 订阅 id */
  streamId?: unknown;
  /** 讨论事件（内容帧） */
  event?: unknown;
  /** 终局错误（异常帧，正常订阅流不出现） */
  done?: unknown;
  error?: unknown;
}

/** 渲染层 IPC 客户端消费面 */
interface DiscussionRendererIpc {
  /** 订阅主进程推送 */
  on(channel: string, listener: (...args: unknown[]) => void): (() => void) | undefined;
  /** 调用主进程处理器 */
  invokeMessage(channel: string, args?: unknown[]): Promise<unknown>;
  /** 取消订阅主进程推送 */
  off(channel: string, listener: (...args: unknown[]) => void): void;
}

/** 退避基准间隔（毫秒） */
const RETRY_BASE_MS = 1000;

/** 退避封顶间隔（毫秒） */
const RETRY_CAP_MS = 15000;

/**
 * 取渲染层 IPC 客户端（非 Electron 环境返回 undefined）
 *
 * @returns IPC 客户端
 */
function getRendererIpc(): DiscussionRendererIpc | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  const candidate = (window as unknown as { electron?: { ipcRenderer?: DiscussionRendererIpc } }).electron?.ipcRenderer;
  return candidate;
}

/** 订阅 id 自增序号（窗口内唯一） */
let streamSequence = 0;

/** 创建语音讨论事件订阅（IPC 通道） */
export function createDiscussionSseClient(handlers: {
  /** 收到合法事件 */
  onEvent: (evt: DiscussionEvent) => void;
  /** 连接状态变化 */
  onStatus?: (connected: boolean) => void;
}): {
  /** 连接（幂等——已连接或待重连时忽略；带 sessionId 时首帧可回真实快照） */
  connect: (sessionId?: string) => void;
  /** 断开（清 pending 重连定时器，之后可再次 connect） */
  disconnect: () => void;
  /** 是否已连接 */
  isConnected: () => boolean;
} {
  /** 当前订阅 id（null 表示未订阅） */
  let streamId: string | null = null;
  /** 是否已连接 */
  let connected = false;
  /** 待重连定时器 */
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** 下次重连延迟（毫秒，指数退避） */
  let retryDelay = RETRY_BASE_MS;
  /** 手动断开标记（断开期间不重连不通知） */
  let manualClose = false;
  /** 最近一次连接携带的会话 id（断线重连沿用，保证首帧快照不丢） */
  let activeSessionId = '';
  /** IPC 帧监听取消函数（null 表示未注册） */
  let unsubscribeFrame: (() => void) | null = null;

  /** 更新连接状态（去重避免重复通知） */
  const setStatus = (next: boolean): void => {
    if (connected === next) {
      return;
    }
    connected = next;
    handlers.onStatus?.(next);
  };

  /** 退订 IPC 帧监听并清理订阅 id（不触发重连） */
  const teardown = (): void => {
    if (unsubscribeFrame) {
      unsubscribeFrame();
      unsubscribeFrame = null;
    }
    if (streamId) {
      void getRendererIpc()?.invokeMessage(IpcMainKey.DiscussionEventsDetach, [streamId]).catch(() => undefined);
      streamId = null;
    }
  };

  /** 调度退避重连（每次失败延迟翻倍，封顶 15s；沿用最近 sessionId） */
  const scheduleRetry = (): void => {
    if (manualClose || retryTimer) {
      return;
    }
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, RETRY_CAP_MS);
  };

  /** 处理主进程推送帧（归属守卫与事件解析语义与事件流端点一致） */
  const handleFrame = (...frameArgs: unknown[]): void => {
    const frame = frameArgs[0] as DiscussionIpcFrame | undefined;
    if (!frame || frame.streamId !== streamId) {
      return;
    }
    if (frame.done === true) {
      // info 订阅流异常终止：清理后按退避重连（手动断开除外）
      teardown();
      setStatus(false);
      scheduleRetry();
      return;
    }
    const evt = frame.event;
    if (!evt || typeof evt !== 'object') {
      return;
    }
    if (isDiscussionEvent(evt)) {
      handlers.onEvent(evt);
    }
  };

  /** 建立连接（同会话幂等；切换会话时退订旧订阅后重建） */
  const connect = (sessionId?: string): void => {
    const nextSessionId = sessionId !== undefined ? sessionId : activeSessionId;
    if (streamId || retryTimer) {
      // info 同会话幂等：已连接或已调度重连时不再重复建连
      if (nextSessionId === activeSessionId) {
        return;
      }
      // info 会话已切换：退订旧订阅并清掉旧会话的待重连定时器
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      teardown();
      setStatus(false);
    }
    const ipc = getRendererIpc();
    // info 非 Electron 环境（纯浏览器演示）：保持旧会话 id 记忆并静默失败，不建立连接
    if (!ipc) {
      activeSessionId = nextSessionId;
      manualClose = false;
      return;
    }
    activeSessionId = nextSessionId;
    manualClose = false;
    streamSequence += 1;
    const nextStreamId = `discussion#${streamSequence}`;
    streamId = nextStreamId;
    unsubscribeFrame = ipc.on(IpcMainKey.DiscussionEventsFrame, handleFrame) ?? null;
    void ipc
      .invokeMessage(IpcMainKey.DiscussionEventsAttach, [{ streamId: nextStreamId, sessionId: nextSessionId }])
      .then((attached) => {
        if (streamId !== nextStreamId) {
          // info attach 返回前订阅已被切换/断开：立即退订本次残留
          if (attached === true) {
            void ipc.invokeMessage(IpcMainKey.DiscussionEventsDetach, [nextStreamId]).catch(() => undefined);
          }
          return;
        }
        if (attached !== true) {
          teardown();
          setStatus(false);
          scheduleRetry();
          return;
        }
        // info 连接成功：退避复位
        retryDelay = RETRY_BASE_MS;
        setStatus(true);
      })
      .catch(() => {
        if (streamId !== nextStreamId) {
          return;
        }
        teardown();
        setStatus(false);
        scheduleRetry();
      });
  };

  /** 断开连接并清理待重连定时器 */
  const disconnect = (): void => {
    manualClose = true;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    teardown();
    setStatus(false);
  };

  /** 是否已连接 */
  const isConnected = (): boolean => connected;

  return { connect, disconnect, isConnected };
}
