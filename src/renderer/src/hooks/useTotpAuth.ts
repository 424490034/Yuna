import { useState, useEffect, useCallback, useRef } from 'react';
import { totpStatus, totpValidate } from '../apis/totp';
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
  const [state, setState] = useState<TotpAuthState>({
    isChecking: true,
    isVerified: false,
    hasActiveBinds: false,
  });

  /** 引用防止重复请求 */
  const checkingRef = useRef(false);

  /** 检测 TOTP 状态 */
  const checkStatus = useCallback(async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;

    try {
      const res = await totpStatus();

      if (!res.data.hasActiveBinds) {
        // 未配置 TOTP 绑定，默认通过
        setState({ isChecking: false, isVerified: true, hasActiveBinds: false });
        return;
      }

      // 已配置 TOTP，检查 cookie 是否存在
      const hasCookie = document.cookie
        .split(';')
        .some((c) => c.trim().startsWith('totp_session='));

      setState({
        isChecking: false,
        isVerified: hasCookie,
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