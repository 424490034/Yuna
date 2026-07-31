import { useEffect, useCallback, useRef } from 'react';
import { CreateTabParams, NewTabRequestData } from '../types';

/**
 * WebView 控制 Hook
 * 负责监听主进程发来的新标签页请求
 */
export const useWebViewControl = (createTab: (params?: CreateTabParams) => string | null | Promise<string | null>) => {
  const recentRequestRef = useRef<Map<string, number>>(new Map());
  const createTabRef = useRef(createTab);

  createTabRef.current = createTab;

  /**
   * 判断是否为后台打开
   */
  const isBackgroundDisposition = useCallback((_disposition: string) => {
    // info 所有新窗口/新 tab 均后台打开（foreground-tab 会导致当前会话销毁，中断 AI agent）
    return true;
  }, []);

  /**
   * 判断是否为重复请求
   */
  const isDuplicateRequest = useCallback((data: NewTabRequestData) => {
    const now = Date.now();
    const requestKey = `${data.url}-${data.disposition}`;
    const latestTime = recentRequestRef.current.get(requestKey);

    recentRequestRef.current.forEach((time, key) => {
      if (now - time > 500) {
        recentRequestRef.current.delete(key);
      }
    });

    if (latestTime && now - latestTime < 500) {
      return true;
    }

    recentRequestRef.current.set(requestKey, now);
    return false;
  }, []);

  /**
   * 处理新标签页请求
   */
  const handleNewTabRequest = useCallback(
    (data: NewTabRequestData) => {
      if (!data.url || isDuplicateRequest(data)) {
        return;
      }

      createTabRef.current({
        url: data.url,
        background: isBackgroundDisposition(data.disposition),
      });
    },
    [isBackgroundDisposition, isDuplicateRequest],
  );

  const handleNewTabRequestRef = useRef(handleNewTabRequest);

  handleNewTabRequestRef.current = handleNewTabRequest;

  /**
   * 监听主进程发来的新标签页请求
   */
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on<NewTabRequestData>(
      'edge:new-tab-request',
      (data) => handleNewTabRequestRef.current(data),
    );

    return () => {
      cleanup?.();
    };
  }, []);

  return {
    handleNewTabRequest,
  };
};
