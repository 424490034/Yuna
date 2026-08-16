// info Claude 登录状态探测 hook（own-login 行内徽标数据源）
import { useEffect, useState } from 'react';
import { useCheckClaudeLogin as useCheckClaudeLoginRequest } from '../../../../../../../apis/aiRuntime/codeCli';

/** Claude 登录状态 hook：enabled 时探测一次并返回登录态 */
export function useCheckClaudeLogin(
  enabled: boolean,
): { loggedIn: boolean | null; refresh: () => void } {
  // info 登录探测请求触发函数（manual 模式，仅需 run）
  const [, run] = useCheckClaudeLoginRequest();
  // info 登录状态（null 未探测/不适用）
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);

  // info enabled 变化时探测（面板挂载/切到 claude own-login 时；探测逻辑在副作用内部，无回调依赖）
  useEffect(() => {
    if (!enabled) {
      setLoggedIn(null);
      return;
    }
    let cancelled = false;
    const probe = async (): Promise<void> => {
      try {
        const axiosRes = await run(undefined);
        if (!cancelled) setLoggedIn(axiosRes?.data?.data?.loggedIn ?? null);
      } catch {
        // info 探测失败静默为 null
        if (!cancelled) setLoggedIn(null);
      }
    };
    void probe();
    // info 卸载/参数变化时丢弃过期结果
    return () => {
      cancelled = true;
    };
  }, [enabled, run]);

  // info 手动刷新入口（enabled 时重放探测）
  const refresh = (): void => {
    if (!enabled) return;
    void run(undefined)
      .then((axiosRes) => {
        setLoggedIn(axiosRes?.data?.data?.loggedIn ?? null);
      })
      .catch(() => {
        // info 刷新失败静默
        setLoggedIn(null);
      });
  };

  return { loggedIn, refresh };
}
