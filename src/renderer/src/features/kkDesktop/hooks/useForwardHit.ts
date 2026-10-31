import { useCallback, useEffect, useRef } from 'react';
import { usePetDesktopForwardHit } from '../../../apis/ai/petDesktop';

/** 穿透切换最小间隔（毫秒，防抖动） */
const FORWARD_HIT_THROTTLE_MS = 50;

/** 穿透控制器 */
export type ForwardHitController = {
  /** 设置穿透状态（true=穿透，false=可交互；节流去重） */
  setForward: (forward: boolean) => void;
};

/** 鼠标穿透控制（经 nodeServer 调主进程 setIgnoreMouseEvents，50ms 节流 + 状态去重） */
export const useForwardHit = (): ForwardHitController => {
  /** 穿透设置请求 */
  const [, sendForwardHit] = usePetDesktopForwardHit();
  /** 当前穿透状态（去重） */
  const forwardStateRef = useRef<boolean | null>(null);
  /** 上次切换时间戳（节流） */
  const lastSwitchRef = useRef(0);
  /** 节流定时器（尾随执行） */
  const throttleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 卸载清理定时器 */
  useEffect(() => {
    return () => {
      if (throttleTimerRef.current) {
        clearTimeout(throttleTimerRef.current);
        throttleTimerRef.current = null;
      }
    };
  }, []);

  /** 设置穿透状态（状态相同直接忽略；间隔不足 50ms 时尾随节流） */
  const setForward = useCallback(
    (forward: boolean) => {
      if (forwardStateRef.current === forward) {
        return;
      }
      const now = Date.now();
      const elapsed = now - lastSwitchRef.current;
      const flush = () => {
        forwardStateRef.current = forward;
        lastSwitchRef.current = Date.now();
        void sendForwardHit({ data: { forward } }).catch(() => undefined);
      };
      if (elapsed >= FORWARD_HIT_THROTTLE_MS) {
        if (throttleTimerRef.current) {
          clearTimeout(throttleTimerRef.current);
          throttleTimerRef.current = null;
        }
        flush();
        return;
      }
      if (throttleTimerRef.current) {
        clearTimeout(throttleTimerRef.current);
      }
      throttleTimerRef.current = setTimeout(() => {
        throttleTimerRef.current = null;
        flush();
      }, FORWARD_HIT_THROTTLE_MS - elapsed);
    },
    [sendForwardHit],
  );

  return { setForward };
};
