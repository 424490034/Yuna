import { useCallback, useEffect, useRef } from 'react';
import type { Socket } from 'socket.io-client';
import { NodeIPCServerUrl } from '../../../../../consts/request';

/** 浼氳瘽杈撳嚭浜嬩欢璐熻浇 */
export type RemoteTerminalOutputEvent = {
  sessionId: string;
  data: string;
};

/** 浼氳瘽閫€鍑轰簨浠惰礋杞?*/
export type RemoteTerminalExitEvent = {
  sessionId: string;
  exitCode: number;
};

/** 杩滅▼缁堢浼氳瘽 hook锛坰ocket.io 鏀跺彂锛岄伒寰?registerSocket 鐨?emit 璇锋眰 + on 鍝嶅簲鍗忚锛?*/
export const useRemoteTerminalSession = (socket: Socket | null) => {
  /** 杈撳嚭鍥炶皟缂撳瓨 */
  const onOutputRef = useRef<(sessionId: string, data: string) => void>(() => {});
  /** 閫€鍑哄洖璋冪紦瀛?*/
  const onExitRef = useRef<(sessionId: string, exitCode: number) => void>(() => {});

  /** 娉ㄥ唽杈撳嚭鍥炶皟 */
  const registerOnOutput = useCallback((cb: (sessionId: string, data: string) => void) => {
    onOutputRef.current = cb;
  }, []);

  /** 娉ㄥ唽閫€鍑哄洖璋?*/
  const registerOnExit = useCallback((cb: (sessionId: string, exitCode: number) => void) => {
    onExitRef.current = cb;
  }, []);

  /** 鍒涘缓浼氳瘽锛坋mit 璇锋眰 + on 鍚屽悕鍝嶅簲锛?*/
  const createSession = useCallback(
    (params: { cwd?: string; cols: number; rows: number }): Promise<string> => {
      return new Promise((resolve, reject) => {
        if (!socket) {
          reject(new Error('socket not connected'));
          return;
        }
        const url = NodeIPCServerUrl.RemoteTerminalSessionCreate;
        const onResponse = (res: { sessionId?: string; code?: string }) => {
          socket.off(url, onResponse);
          if (res?.sessionId) {
            resolve(res.sessionId);
          } else {
            reject(new Error(res?.code || 'create session failed'));
          }
        };
        socket.on(url, onResponse);
        socket.emit(url, params);
      });
    },
    [socket],
  );

  /** 闄勭潃浼氳瘽锛堝竷灞€鍒囨崲閲嶆寕锛屽洖鏀惧揩鐓э級 */
  const attachSession = useCallback(
    (sessionId: string) => {
      socket?.emit(NodeIPCServerUrl.RemoteTerminalSessionAttach, { sessionId });
    },
    [socket],
  );

  /** 鍒嗙浼氳瘽锛堜笉閿€姣侊紝渚涢噸鎸傦級 */
  const detachSession = useCallback(
    (sessionId: string) => {
      socket?.emit(NodeIPCServerUrl.RemoteTerminalSessionDetach, { sessionId });
    },
    [socket],
  );

  /** 鍐欏叆杈撳叆 */
  const writeSession = useCallback(
    (sessionId: string, data: string) => {
      socket?.emit(NodeIPCServerUrl.RemoteTerminalSessionWrite, { sessionId, data });
    },
    [socket],
  );

  /** 璋冩暣灏哄 */
  const resizeSession = useCallback(
    (sessionId: string, cols: number, rows: number) => {
      socket?.emit(NodeIPCServerUrl.RemoteTerminalSessionResize, {
        sessionId,
        cols,
        rows,
      });
    },
    [socket],
  );

  /** 鍏抽棴浼氳瘽 */
  const closeSession = useCallback(
    (sessionId: string) => {
      socket?.emit(NodeIPCServerUrl.RemoteTerminalSessionClose, { sessionId });
    },
    [socket],
  );

  /** 鐩戝惉杈撳嚭涓庨€€鍑轰簨浠?*/
  useEffect(() => {
    if (!socket) {
      return;
    }
    const onOutput = (payload: RemoteTerminalOutputEvent) => {
      onOutputRef.current(payload.sessionId, payload.data);
    };
    const onExit = (payload: RemoteTerminalExitEvent) => {
      onExitRef.current(payload.sessionId, payload.exitCode);
    };
    socket.on(NodeIPCServerUrl.RemoteTerminalOutput, onOutput);
    socket.on(NodeIPCServerUrl.RemoteTerminalExit, onExit);
    return () => {
      socket.off(NodeIPCServerUrl.RemoteTerminalOutput, onOutput);
      socket.off(NodeIPCServerUrl.RemoteTerminalExit, onExit);
    };
  }, [socket]);

  return {
    createSession,
    attachSession,
    detachSession,
    writeSession,
    resizeSession,
    closeSession,
    registerOnOutput,
    registerOnExit,
  };
};

