import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import { useDLNARemoteExchangeSession, useDLNARemoteGetSession, useDLNARemoteRenewSession } from '../../../../../apis/dlna';
import type { InitialRemoteSession, RemoteSessionSnapshot } from '../types';
import {
  clearConnectionCodeUrl,
  getConnectionCodeFromUrl,
  isRenewLimitReached,
  RENEW_BEFORE_EXPIRE_MS,
} from '../utils/session';

/** 手机遥控器会话 Hook 参数 */
type UseRemoteSessionParams = {
  clearRemoteData: () => void;
  onInitialSession: (session: InitialRemoteSession) => Promise<void>;
};

/** 手机遥控器会话 Hook 返回 */
type UseRemoteSessionResult = {
  accessToken: string;
  expiresAt?: number;
  renewCount: number;
  canRenew: boolean;
  loading: boolean;
  isSessionReady: boolean;
  applySessionState: (session: RemoteSessionSnapshot) => void;
  handleSessionInvalid: (prompt?: string) => void;
  ensureSessionFresh: () => Promise<string | undefined>;
  refreshSession: (token: string) => Promise<RemoteSessionSnapshot | undefined>;
  connectByCode: (connectionCode: string) => Promise<boolean>;
};

/** 手机遥控器会话 Hook */
export const useRemoteSession = ({ clearRemoteData, onInitialSession }: UseRemoteSessionParams): UseRemoteSessionResult => {
  /** 当前访问令牌 */
  const [accessToken, setAccessToken] = useState('');

  /** 当前令牌过期时间 */
  const [expiresAt, setExpiresAt] = useState<number>();

  /** 当前令牌续期次数 */
  const [renewCount, setRenewCount] = useState(0);

  /** 当前令牌是否可续期 */
  const [canRenew, setCanRenew] = useState(true);

  /** 续期请求锁 */
  const renewingRef = useRef<Promise<string | undefined>>(undefined);

  /** 自动连接请求引用 */
  const connectByCodeRef = useRef<(connectionCode: string) => Promise<boolean>>(undefined);

  /** 会话保鲜函数引用 */
  const ensureSessionFreshRef = useRef<() => Promise<string | undefined>>(undefined);

  /** 交换会话请求 */
  const [exchangeState, exchangeSession] = useDLNARemoteExchangeSession();

  /** 查询会话请求 */
  const [getSessionState, getSession] = useDLNARemoteGetSession();

  /** 续期会话请求 */
  const [, renewSession] = useDLNARemoteRenewSession();

  /** 会话是否有效 */
  const isSessionReady = !!accessToken;

  /** 页面是否忙碌 */
  const loading = exchangeState.loading || getSessionState.loading;

  /** 记录会话状态 */
  const applySessionState = useCallback((session: RemoteSessionSnapshot) => {
    setAccessToken(session.accessToken);
    setExpiresAt(session.expiresAt);
    setRenewCount(session.renewCount);
    setCanRenew(session.canRenew);
  }, []);

  /** 处理遥控器会话失效 */
  const handleSessionInvalid = useCallback(
    (prompt = '会话已失效，请重新输入连接码') => {
      setAccessToken('');
      setExpiresAt(undefined);
      setRenewCount(0);
      setCanRenew(false);
      clearRemoteData();
      message.warning(prompt);
    },
    [clearRemoteData],
  );

  /** 刷新会话状态 */
  const refreshSession = useCallback(
    async (token: string) => {
      const sessionResponse = await getSession({ data: { accessToken: token } });
      if (!sessionResponse.data.valid || !sessionResponse.data.expiresAt) {
        handleSessionInvalid('会话已失效，请重新输入连接码');
        return undefined;
      }

      const nextSession = {
        accessToken: token,
        expiresAt: sessionResponse.data.expiresAt,
        renewCount: sessionResponse.data.renewCount ?? 0,
        canRenew: sessionResponse.data.canRenew ?? true,
      };
      applySessionState(nextSession);
      return nextSession;
    },
    [applySessionState, getSession, handleSessionInvalid],
  );

  /** 确保当前会话在操作前可用 */
  const ensureSessionFresh = useCallback(async () => {
    if (!accessToken || !expiresAt) {
      return undefined;
    }

    const remainingMs = expiresAt - Date.now();
    if (remainingMs <= 0) {
      handleSessionInvalid('会话已失效，请重新输入连接码');
      return undefined;
    }

    if (remainingMs > RENEW_BEFORE_EXPIRE_MS || !canRenew) {
      return accessToken;
    }

    if (renewingRef.current) {
      return renewingRef.current;
    }

    renewingRef.current = (async () => {
      const response = await renewSession({ data: { accessToken } });
      if (!response.data.valid) {
        if (isRenewLimitReached(response.data.errorCode)) {
          setCanRenew(false);
          setRenewCount(1);
          return accessToken;
        }

        handleSessionInvalid('会话已失效，请重新输入连接码');
        return undefined;
      }

      const nextSession = {
        accessToken: response.data.accessToken ?? accessToken,
        expiresAt: response.data.expiresAt ?? expiresAt,
        renewCount: response.data.renewCount ?? renewCount + 1,
        canRenew: response.data.canRenew ?? false,
      };

      applySessionState(nextSession);
      message.success('会话已自动续期');
      return nextSession.accessToken;
    })().finally(() => {
      renewingRef.current = undefined;
    });

    return renewingRef.current;
  }, [accessToken, applySessionState, canRenew, expiresAt, handleSessionInvalid, renewCount, renewSession]);

  /** 手动连接连接码 */
  const connectByCode = useCallback(
    async (connectionCode: string) => {
      const nextCode = connectionCode.trim();
      if (!nextCode) {
        message.warning('请输入 6 位连接码');
        return false;
      }

      try {
        clearConnectionCodeUrl();
        const response = await exchangeSession({ data: { connectionCode: nextCode } });
        const nextSession = {
          accessToken: response.data.accessToken,
          expiresAt: response.data.expiresAt,
          renewCount: response.data.renewCount ?? 0,
          canRenew: response.data.canRenew ?? true,
        };
        applySessionState(nextSession);
        await onInitialSession({
          accessToken: response.data.accessToken,
          selectedDeviceLocation: response.data.selectedDeviceLocation,
        });
        clearConnectionCodeUrl();
        return true;
      } catch {
        message.error('连接码无效或已过期');
        return false;
      }
    },
    [applySessionState, exchangeSession, onInitialSession],
  );

  /** 记录最新的自动连接函数引用 */
  connectByCodeRef.current = connectByCode;

  /** 从 URL 自动连接 */
  useEffect(() => {
    const connectionCode = getConnectionCodeFromUrl();
    if (!connectionCode || accessToken) {
      return;
    }

    void connectByCodeRef.current?.(connectionCode);
  }, [accessToken]);

  /** 同步会话保鲜函数引用 */
  ensureSessionFreshRef.current = ensureSessionFresh;

  /** 注册自动续期与最终失效定时器 */
  useEffect(() => {
    if (!accessToken || !expiresAt) {
      return undefined;
    }

    const timers: number[] = [];
    const expireDelay = Math.max(0, expiresAt - Date.now());
    const expireTimer = window.setTimeout(() => {
      void ensureSessionFreshRef.current?.();
    }, expireDelay);
    timers.push(expireTimer);

    if (canRenew) {
      const renewDelay = Math.max(0, expiresAt - Date.now() - RENEW_BEFORE_EXPIRE_MS);
      const renewTimer = window.setTimeout(() => {
        void ensureSessionFreshRef.current?.();
      }, renewDelay);
      timers.push(renewTimer);
    }

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [accessToken, canRenew, expiresAt]);

  return {
    accessToken,
    expiresAt,
    renewCount,
    canRenew,
    loading,
    isSessionReady,
    applySessionState,
    handleSessionInvalid,
    ensureSessionFresh,
    refreshSession,
    connectByCode,
  };
};
