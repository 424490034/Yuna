import React, {
  useContext,
  useState,
  ReactNode,
  useEffect,
  useCallback,
} from 'react';
import { useDebouncedCallback } from 'use-debounce';
import { Socket } from 'socket.io-client';
import { DarkColor, WhiteColor } from '../styles/Color';
import { WebSocketIo } from '../utils/socket';
import { SocketSendKey } from '../consts/socket';
import { NodeIPCServerUrl } from '../consts/request';

type SocketProviderProps = {
  children: ReactNode;
};

export type ThemeColor = typeof DarkColor | typeof WhiteColor;

type SocketConfig = {
  socket: Socket;
  subscribe: <T>(
    sendKey: SocketSendKey | string,
    callback: (data: T) => void
  ) => void;
  send: <T>(sendKey: SocketSendKey | string, message?: T) => void;
  unsubscribe: <T>(
    sendKey: SocketSendKey | string,
    callback: (data: T) => void
  ) => void;
};

export type SendKey = SocketSendKey | string | NodeIPCServerUrl;

const InitialSocketConfig: SocketConfig = {
  socket: {} as Socket,
  subscribe: () => null,
  send: () => null,
  unsubscribe: () => null,
};

const SocketConfigContext = React.createContext(InitialSocketConfig);

export const SocketProvider = ({ children }: SocketProviderProps) => {
  const [, setWebSocketIo] = useState<WebSocketIo>();

  const [socket, setSocket] = useState<Socket>({} as Socket);

  const send = useCallback(
    function sendFunc<T>(sendKey: SendKey, value?: T) {
      socket?.emit?.(sendKey, value ?? '');
    },
    [socket]
  );

  const subscribe = useCallback(
    function sendFunc<T>(sendKey: SendKey, callback: (data: T) => void) {
      socket?.on?.(sendKey, callback);
    },
    [socket]
  );

  const debouncedConnect = useDebouncedCallback(
    () => {
      const webSocketIoClass = new WebSocketIo({
        onSuccess: setSocket,
      });

      setWebSocketIo(webSocketIoClass);
    },
    2000,
    {
      leading: false,
      trailing: true,
    }
  );

  const unsubscribe = useCallback(
    function unsubscribe<T>(sendKey: SendKey, callback: (data: T) => void) {
      socket?.off?.(sendKey, callback);
    },
    [socket]
  );

  const disConnect = useCallback(
    function unsubscribeFunc() {
      socket?.disconnect?.();
    },
    [socket]
  );

  useEffect(() => {
    debouncedConnect();

    return () => {
      disConnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <SocketConfigContext.Provider
      value={{ socket, subscribe, send, unsubscribe }}
    >
      {children}
    </SocketConfigContext.Provider>
  );
};

export const useSocketContext = () => useContext(SocketConfigContext);
