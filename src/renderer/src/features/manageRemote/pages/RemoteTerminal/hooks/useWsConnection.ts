import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { totpStatus } from '../../../../../apis/totp';
import { StorageKey } from '../../../../../consts/storage';
import { Storage } from '../../../../../utils/storage';

/** socket.io 连接 hook（携带 WS token，自动重连） */
export const useWsConnection = () => {
  /** socket 实例 */
  const socketRef = useRef<Socket | null>(null);
  /** 连接状态 */
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    // 从 TOTP 验证响应获取 WS token（登录时已存储）
    const wsToken = Storage.get<string>(StorageKey.WsToken) ?? '';
    const socket = io(window.location.origin, {
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
      query: { wsToken },
    });
    socketRef.current = socket;
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  /**
   * 刷新 WS token（令牌失效时调用）：
   * 通过 status 接口按有效会话补发新 token，落盘后绑定到当前 socket，无需断开重连
   */
  const refreshWsToken = useCallback(async (): Promise<boolean> => {
    try {
      const res = await totpStatus();
      const wsToken = res.data?.wsToken;
      if (!wsToken) {
        return false;
      }
      Storage.set(StorageKey.WsToken, wsToken);
      socketRef.current?.emit('auth:updateToken', { wsToken });
      return true;
    } catch {
      return false;
    }
  }, []);

  return { socketRef, connected, refreshWsToken };
};
