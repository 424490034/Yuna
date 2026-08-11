import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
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

  return { socketRef, connected };
};
