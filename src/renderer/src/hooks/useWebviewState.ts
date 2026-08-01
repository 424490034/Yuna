// info WebView 状态 Hook
// info 提供 React 组件中管理 WebView 加载状态的 Hook
// info 基于 webviewStateManager 封装，支持状态订阅和自动清理

import { useCallback, useEffect, useState } from 'react';
import {
  getWebviewLoaded,
  onWebviewStateChange,
  setWebviewLoaded,
  clearWebviewState,
  waitForWebviewLoaded,
} from '../../utils/webviewStateManager';

// info useWebviewState 参数
interface UseWebviewStateOptions {
  // info WebView 的唯一标识（如 App ID）
  appId: string;
  // info 等待加载的超时时间（ms），默认 15000
  timeout?: number;
}

// info useWebviewState 返回值
interface UseWebviewStateReturn {
  // info 当前加载状态
  loaded: boolean;
  // info 设置加载状态
  setLoaded: (loaded: boolean) => void;
  // info 等待加载完成的 Promise
  waitForLoaded: () => Promise<boolean>;
  // info 清除当前 WebView 状态
  clear: () => void;
}

// info WebView 状态管理 Hook
// info 自动订阅状态变更，组件卸载时自动取消订阅
export function useWebviewState({
  appId,
  timeout = 15000,
}: UseWebviewStateOptions): UseWebviewStateReturn {
  // info 当前加载状态
  const [loaded, setLoadedState] = useState(() => getWebviewLoaded(appId));

  // info 订阅状态变更
  useEffect(() => {
    const unsubscribe = onWebviewStateChange(appId, (nextLoaded) => {
      setLoadedState(nextLoaded);
    });
    return () => {
      unsubscribe();
    };
  }, [appId]);

  // info 设置加载状态
  const setLoaded = useCallback(
    (nextLoaded: boolean) => {
      setWebviewLoaded(appId, nextLoaded);
    },
    [appId],
  );

  // info 等待加载完成
  const waitForLoaded = useCallback(() => {
    return waitForWebviewLoaded(appId, timeout);
  }, [appId, timeout]);

  // info 清除状态
  const clear = useCallback(() => {
    clearWebviewState(appId);
    setLoadedState(false);
  }, [appId]);

  return {
    loaded,
    setLoaded,
    waitForLoaded,
    clear,
  };
}