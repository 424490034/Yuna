// info Yuna Browser Relay 单次启动判定：接管已有实例、端口冲突、启动异常与扩展等待
// info 通过上下文读写服务句柄，便于宿主核心单独验证重试与释放

import {
  createBrowserRelayFailureResult,
  createBrowserRelaySnapshotResult,
  isAddressInUseError,
  type BrowserRelayEnsureResult,
  type BrowserRelaySource,
  type RelayProbeSnapshot,
} from './browserRelayState';
import type {
  BrowserRelayHostDeps,
  BrowserRelayServerHandle,
} from './browserRelayHostTypes';

/** 单次启动结果 */
export interface BrowserRelayStartOutcome {
  /** 生命周期结果 */
  result: BrowserRelayEnsureResult;
  /** 是否值得重试 */
  retryable: boolean;
}

/** 单次启动上下文 */
export interface BrowserRelayStartContext {
  /** 探活/启动依赖 */
  deps: BrowserRelayHostDeps;
  /** 扩展连接等待窗口（毫秒） */
  connectWaitMs: number;
  /** 扩展连接轮询间隔（毫秒） */
  pollIntervalMs: number;
  /** 当前时间源 */
  now: () => number;
  /** 等待实现 */
  sleep: (ms: number) => Promise<void>;
  /** 读取当前服务句柄 */
  getServer: () => BrowserRelayServerHandle | null;
  /** 写入当前服务句柄 */
  setServer: (server: BrowserRelayServerHandle | null) => void;
  /** 停止并清空服务句柄 */
  stopServer: () => void;
  /** 是否已释放 */
  isDisposed: () => boolean;
}

/** 读取错误文案 */
function readErrorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 创建单次启动判定函数 */
export function createBrowserRelayStart(
  context: BrowserRelayStartContext,
): (attempt: number) => Promise<BrowserRelayStartOutcome> {
  const {
    deps,
    connectWaitMs,
    pollIntervalMs,
    now,
    sleep,
    getServer,
    setServer,
    stopServer,
    isDisposed,
  } = context;

  /** 等待扩展连接（仅新启动时执行） */
  const waitForExtension = async (
    initial: RelayProbeSnapshot,
  ): Promise<RelayProbeSnapshot> => {
    let snapshot = initial;
    const deadline = now() + connectWaitMs;
    while (!snapshot.connected && now() < deadline && !isDisposed()) {
      await sleep(pollIntervalMs);
      if (isDisposed()) {
        return snapshot;
      }
      snapshot = await deps.probe();
    }
    return snapshot;
  };

  return async (attempt: number): Promise<BrowserRelayStartOutcome> => {
    if (isDisposed()) {
      return {
        result: createBrowserRelayFailureResult('start-error', 'relay-disposed', attempt),
        retryable: false,
      };
    }

    let snapshot = await deps.probe();
    if (snapshot.running) {
      const source: BrowserRelaySource = getServer() ? 'started' : 'adopted';
      return {
        result: createBrowserRelaySnapshotResult(snapshot, source, attempt + 1),
        retryable: false,
      };
    }
    if (snapshot.reachable) {
      return {
        result: createBrowserRelayFailureResult(
          'port-conflict',
          'relay-port-in-use',
          attempt + 1,
        ),
        retryable: true,
      };
    }

    if (getServer()) {
      stopServer();
    }

    try {
      setServer(await deps.start());
    } catch (error) {
      const raced = await deps.probe();
      if (raced.running) {
        return {
          result: createBrowserRelaySnapshotResult(raced, 'adopted', attempt + 1),
          retryable: false,
        };
      }
      if (isAddressInUseError(error)) {
        return {
          result: createBrowserRelayFailureResult(
            'port-conflict',
            'relay-port-in-use',
            attempt + 1,
          ),
          retryable: true,
        };
      }
      return {
        result: createBrowserRelayFailureResult(
          'start-error',
          readErrorText(error),
          attempt + 1,
        ),
        retryable: true,
      };
    }

    if (isDisposed()) {
      stopServer();
      return {
        result: createBrowserRelayFailureResult('start-error', 'relay-disposed', attempt + 1),
        retryable: false,
      };
    }

    snapshot = await deps.probe();
    if (!snapshot.running) {
      stopServer();
      return {
        result: createBrowserRelayFailureResult(
          snapshot.reachable ? 'port-conflict' : 'start-error',
          'relay-not-listening',
          attempt + 1,
        ),
        retryable: true,
      };
    }

    const connectedSnapshot = await waitForExtension(snapshot);
    if (isDisposed()) {
      stopServer();
      return {
        result: createBrowserRelayFailureResult('start-error', 'relay-disposed', attempt + 1),
        retryable: false,
      };
    }
    return {
      result: createBrowserRelaySnapshotResult(connectedSnapshot, 'started', attempt + 1),
      retryable: false,
    };
  };
}
