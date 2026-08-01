// info Webview 状态管理器
// info 与 cherry-studio 的 src/renderer/utils/webviewStateManager.ts 对齐
// info 管理 WebView 加载状态的全局状态，支持事件订阅

// info 全局 WebView 加载状态映射
const globalWebviewStates = new Map<string, boolean>();

// info 每个 App 的监听器集合
type WebviewStateListener = (loaded: boolean) => void;
const appListeners = new Map<string, Set<WebviewStateListener>>();

// info 触发状态变更通知
const emitState = (appId: string, loaded: boolean) => {
  const listeners = appListeners.get(appId);
  if (listeners && listeners.size) {
    listeners.forEach((cb) => {
      try {
        cb(loaded);
      } catch (_e) {
        // info 静默吞掉监听器错误，避免影响其他监听器
      }
    });
  }
};

// info 设置指定 App 的 WebView 加载状态
export const setWebviewLoaded = (appId: string, loaded: boolean) => {
  globalWebviewStates.set(appId, loaded);
  emitState(appId, loaded);
};

// info 获取指定 App 的 WebView 加载状态
export const getWebviewLoaded = (appId: string): boolean => {
  return globalWebviewStates.get(appId) || false;
};

// info 清除指定 App 的 WebView 状态
export const clearWebviewState = (appId: string) => {
  globalWebviewStates.delete(appId);
  // info 清除监听器，避免内存泄漏
  appListeners.delete(appId);
};

// info 清除所有 WebView 状态
export const clearAllWebviewStates = () => {
  globalWebviewStates.clear();
  appListeners.clear();
};

// info 获取所有已加载的 App ID 列表
export const getLoadedAppIds = (): string[] => {
  return Array.from(globalWebviewStates.entries())
    .filter(([, loaded]) => loaded)
    .map(([appId]) => appId);
};

// info 订阅指定 App 的 WebView 状态变更
// info 返回取消订阅函数
export const onWebviewStateChange = (
  appId: string,
  listener: WebviewStateListener,
): (() => void) => {
  let listeners = appListeners.get(appId);
  if (!listeners) {
    listeners = new Set<WebviewStateListener>();
    appListeners.set(appId, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      appListeners.delete(appId);
    }
  };
};

// info Promise 辅助：等待 WebView 加载完成
// info 可选的超时时间（ms），超时后 resolve(false)
export const waitForWebviewLoaded = (
  appId: string,
  timeout = 15000,
): Promise<boolean> => {
  if (getWebviewLoaded(appId)) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let done = false;
    const unsubscribe = onWebviewStateChange(appId, (loaded) => {
      if (!loaded) return;
      if (done) return;
      done = true;
      unsubscribe();
      resolve(true);
    });
    if (timeout > 0) {
      setTimeout(() => {
        if (done) return;
        done = true;
        unsubscribe();
        resolve(false);
      }, timeout);
    }
  });
};