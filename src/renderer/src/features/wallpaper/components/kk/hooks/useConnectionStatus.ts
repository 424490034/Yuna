import { useState, useCallback, useEffect, useRef } from 'react';
import { useAIKKPetStatus } from '../../../../../apis/ai/aiKK';

/** 连接状态检测 Hook - 10秒轮询连接状态 + 复活动画回调 */
export function useConnectionStatus(
  /** 连接状态变更回调 */
  onStatusChange: (connected: boolean) => void,
) {
  /** 连接状态 */
  const [isConnected, setIsConnected] = useState(false);
  /** 连接状态引用 */
  const connectedRef = useRef(false);
  /** 状态变更回调引用 */
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  /** 精灵球状态请求 */
  const [, fetchPetStatus] = useAIKKPetStatus();

  /** 检查连接状态 */
  const checkConnection = useCallback(async () => {
    try {
      /** 发起状态请求，从 AxiosResponse.data 获取实际数据 */
      const response = await fetchPetStatus();
      const connected = response?.data?.connected ?? false;
      const wasConnected = connectedRef.current;
      connectedRef.current = connected;
      setIsConnected(connected);

      /** 从断开到连接：触发复活动画 */
      if (!wasConnected && connected) {
        onStatusChangeRef.current(true);
      /** 从连接到断开：触发断开动画 */
      } else if (wasConnected && !connected) {
        onStatusChangeRef.current(false);
      }
    } catch {
      /** 请求异常时标记为断开 */
      if (connectedRef.current) {
        connectedRef.current = false;
        setIsConnected(false);
        onStatusChangeRef.current(false);
      }
    }
  }, [fetchPetStatus]);

  /** 初始化检查 + 定时轮询 */
  useEffect(() => {
    /** 初始标记为断开 */
    onStatusChangeRef.current(false);

    /** 延迟1.5秒后首次检查 */
    const initTimer = setTimeout(checkConnection, 1500);

    /** 每10秒轮询一次 */
    const pollTimer = setInterval(checkConnection, 10000);

    return () => {
      clearTimeout(initTimer);
      clearInterval(pollTimer);
    };
  }, [checkConnection]);

  return { isConnected };
}
