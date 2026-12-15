import { useState, useEffect, useCallback, useRef } from 'react';
import { isExternalBrowserEnvironment, totpStatus, totpValidate } from '../apis/totp';
import { StorageKey } from '../consts/storage';
import { Storage } from '../utils/storage';

/** TOTP 鉴权状态 */
type TotpAuthState = {
  /** 是否正在检测中 */
  isChecking: boolean;
  /** 是否已验证通过 */
  isVerified: boolean;
  /** 是否已配置 TOTP 绑定 */
  hasActiveBinds: boolean;
};

/** 验证结果 */
type VerifyResult = {
  success: boolean;
  error?: string;
};

/**
 * TOTP 鉴权 Hook
 * 检测当前页面是否需要 TOTP 验证，并提供验证方法
 * 默认通过原则：未配置 TOTP 时自动跳过验证
 */
export const useTotpAuth = () => {
  const [state, setState] = useState<TotpAuthState>(() =>
    isExternalBrowserEnvironment()
      ? { isChecking: true, isVerified: false, hasActiveBinds: false }
      : { isChecking: false, isVerified: true, hasActiveBinds: false },
  );

  /** 引用防止重复请求 */
  const checkingRef = useRef(false);

  /** 检测 TOTP 状态 */
  const checkStatus = useCallback(async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;

    // info TOTP 门禁只约束外部浏览器访问：Electron 桌面内部窗口（下载中心/主应用）是本机可信
    //      上下文，不因已配置外部访问 TOTP 而要求二次验证
    if (!isExternalBrowserEnvironment()) {
      setState({ isChecking: false, isVerified: true, hasActiveBinds: false });
      checkingRef.current = false;
      return;
    }

    try {
      const res = await totpStatus();

      if (!res.data.hasActiveBinds) {
        // 未配置 TOTP 绑定，默认通过
        setState({ isChecking: false, isVerified: true, hasActiveBinds: false });
        return;
      }

      // 已配置 TOTP：totp_session 为 httpOnly Cookie，前端无法通过 document.cookie 读取，
      // 由服务端校验并返回 sessionValid 判断当前是否已验证
      // 会话有效且远程终端开关开启时，服务端随状态颁发新 WS token：先落盘再放行内容，
      // 确保 socket 连接携带新鲜 token，避免旧 token 失效导致 TOKEN_INVALID
      const wsToken = res.data?.wsToken;
      if (wsToken) {
        Storage.set(StorageKey.WsToken, wsToken);
      }
      setState({
        isChecking: false,
        isVerified: res.data.sessionValid,
        hasActiveBinds: true,
      });
    } catch {
      // 接口异常，默认通过（避免阻塞页面）
      setState({ isChecking: false, isVerified: true, hasActiveBinds: false });
    } finally {
      checkingRef.current = false;
    }
  }, []);

  /** 挂载时检测 */
  useEffect(() => {
    checkStatus();
  }, [checkStatus]);

  /** 提交 TOTP 验证码 */
  const verify = useCallback(async (token: string): Promise<VerifyResult> => {
    try {
      const res = await totpValidate({ token });

      // 外部终端开关开启时，服务端会返回 wsToken，存储供 socket.io 握手鉴权
      const wsToken = res.data?.wsToken;
      if (wsToken) {
        Storage.set(StorageKey.WsToken, wsToken);
      }

      setState((prev) => ({ ...prev, isVerified: true }));
      return { success: true };
    } catch (error) {
      const err = error as {
        response?: { data?: { message?: string }; status?: number };
      };

      // 401 = 验证码无效
      if (err.response?.status === 401) {
        return {
          success: false,
          error: err.response.data?.message || '验证码无效',
        };
      }

      return { success: false, error: '网络错误，请稍后重试' };
    }
  }, []);

  /** 重新检测 */
  const recheck = useCallback(() => {
    setState({ isChecking: true, isVerified: false, hasActiveBinds: false });
    checkStatus();
  }, [checkStatus]);

  return { ...state, verify, recheck };
};