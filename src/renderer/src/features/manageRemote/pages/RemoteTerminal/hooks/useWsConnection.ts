import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { StorageKey } from '../../../../../consts/storage';
import { Storage } from '../../../../../utils/storage';

/** socket.io 杩炴帴 hook锛堟惡甯?WS token锛岃嚜鍔ㄩ噸杩烇級 */
export const useWsConnection = () => {
  /** socket 瀹炰緥 */
  const socketRef = useRef<Socket | null>(null);
  /** 杩炴帴鐘舵€?*/
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    // 浠?TOTP 楠岃瘉鍝嶅簲鑾峰彇 WS token锛堢櫥褰曟椂宸插瓨鍌級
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

