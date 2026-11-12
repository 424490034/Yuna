// info Playwright CDP 桥接生命周期控制器：连接单飞、断开清理、失败可重试、释放后不再重连
// info 本文件不直接依赖 Electron/Playwright，便于单独验证重连与清理行为

/** 桥接连接状态 */
export type PlaywrightBridgeStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'failed'
  | 'disposed';

/** 桥接状态快照 */
export interface PlaywrightBridgeSnapshot {
  /** 当前状态 */
  status: PlaywrightBridgeStatus;
  /** 最近失败原因 */
  error?: string;
}

/** 控制器依赖 */
export interface PlaywrightBridgeControllerOptions<TSession> {
  /** 建立连接；回调用于通知控制器连接已断开 */
  connect: (onDisconnected: (session: TSession) => void) => Promise<TSession>;
  /** 释放连接（移除监听、清理在途映射、关闭底层连接） */
  release: (session: TSession) => void | Promise<void>;
}

/** 控制器接口 */
export interface PlaywrightBridgeController<TSession> {
  /** 读取当前连接（未连接返回 null） */
  getSession: () => TSession | null;
  /** 读取状态快照 */
  getSnapshot: () => PlaywrightBridgeSnapshot;
  /** 确保已连接（并发单飞） */
  ensure: () => Promise<TSession>;
  /** 标记连接断开（仅当前会话生效） */
  markDisconnected: (session: TSession) => void;
  /** 重置连接，允许后续按需重建 */
  reset: () => Promise<void>;
  /** 释放控制器；释放后不再连接 */
  dispose: () => Promise<void>;
}

/** 读取错误文案 */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 创建桥接生命周期控制器 */
export function createPlaywrightBridgeController<TSession>(
  options: PlaywrightBridgeControllerOptions<TSession>,
): PlaywrightBridgeController<TSession> {
  /** 当前连接 */
  let session: TSession | null = null;
  /** 并发单飞 Promise */
  let inflight: Promise<TSession> | null = null;
  /** 当前状态 */
  let status: PlaywrightBridgeStatus = 'idle';
  /** 最近失败原因 */
  let failure: string | undefined;
  /** 代际标记：释放后忽略迟到的连接 */
  let generation = 0;
  /** 是否已释放 */
  let disposed = false;

  /** 释放连接并吞掉异常 */
  const releaseSession = async (target: TSession): Promise<void> => {
    try {
      await options.release(target);
    } catch {
      // info 清理失败不阻断断开流程
    }
  };

  /** 标记连接断开并清理 */
  const markDisconnected = (target: TSession): void => {
    if (target !== session) {
      return;
    }
    session = null;
    status = 'disconnected';
    failure = undefined;
    void releaseSession(target);
  };

  /** 确保已连接（并发共享同一个单飞 Promise） */
  const ensure = (): Promise<TSession> => {
    if (disposed) {
      return Promise.reject(new Error('playwright-bridge-disposed'));
    }
    if (session) {
      return Promise.resolve(session);
    }
    if (inflight) {
      return inflight;
    }
    const startGeneration = generation;
    status = 'connecting';
    failure = undefined;

    const run = Promise.resolve()
      .then(() => options.connect(markDisconnected))
      .then(async (connected) => {
        if (disposed || startGeneration !== generation) {
          await releaseSession(connected);
          throw new Error('playwright-bridge-cancelled');
        }
        session = connected;
        status = 'connected';
        return connected;
      })
      .catch((error: unknown) => {
        if (!disposed && startGeneration === generation) {
          status = 'failed';
          failure = errorText(error);
        }
        throw error;
      })
      .finally(() => {
        if (inflight === run) {
          inflight = null;
        }
      });
    inflight = run;
    return run;
  };

  /** 读取状态快照 */
  const getSnapshot = (): PlaywrightBridgeSnapshot => ({
    status,
    ...(failure ? { error: failure } : {}),
  });

  /** 重置连接（保留后续重建能力） */
  const reset = async (): Promise<void> => {
    if (disposed) {
      return;
    }
    generation += 1;
    inflight = null;
    status = 'idle';
    failure = undefined;
    const current = session;
    session = null;
    if (current) {
      await releaseSession(current);
    }
  };

  /** 释放控制器 */
  const dispose = async (): Promise<void> => {
    if (disposed) {
      return;
    }
    disposed = true;
    generation += 1;
    status = 'disposed';
    failure = undefined;
    inflight = null;
    const current = session;
    session = null;
    if (current) {
      await releaseSession(current);
    }
  };

  return {
    getSession: () => session,
    getSnapshot,
    ensure,
    markDisconnected,
    reset,
    dispose,
  };
}
