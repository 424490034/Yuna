import { useEffect } from 'react';

/**
 * 页面定时刷新与清理
 * @param refresh 刷新函数
 * @param stopPolling 停止配对轮询
 */
export const useIntegrationRefresh = (
  refresh: () => Promise<void>,
  stopPolling: () => void,
): void => {
  // 首次加载并清理轮询
  useEffect(() => {
    void refresh();
    return () => {
      stopPolling();
    };
  }, [refresh, stopPolling]);

  // 定时刷新连接状态
  useEffect(() => {
    const timer = setInterval(() => {
      void refresh();
    }, 8000);
    return () => {
      clearInterval(timer);
    };
  }, [refresh]);
};
