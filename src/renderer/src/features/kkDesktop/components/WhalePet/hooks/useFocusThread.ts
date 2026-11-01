import { useCallback, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { usePetDesktopFocusThread } from '../../../../../apis/ai/petDesktop';
import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';

/** 跳转控制器入参 */
export type FocusThreadOptions = {
  /** 设置引用（读取 clickToIde 开关） */
  settingsRef: MutableRefObject<PetSettings>;
  /** 跳转成功提示（可选；桌宠场景传空即可） */
  onSuccess?: () => void;
  /** 跳转失败提示 */
  onError?: (message: string) => void;
};

/** 跳转控制器返回值 */
export type FocusThreadController = {
  /** 请求跳转到指定会话线程（受 clickToIde 开关控制） */
  focusThread: (threadId: string) => void;
};

/** 桌宠点击气泡智能跳转 ide 会话控制器 */
export const useFocusThread = (options: FocusThreadOptions): FocusThreadController => {
  /** 设置引用 */
  const { settingsRef, onSuccess, onError } = options;
  /** 跳转请求 */
  const [, fetchFocus] = usePetDesktopFocusThread();
  /** 请求进行中标记（防重复点击） */
  const pendingRef = useRef(false);

  /** 请求跳转到指定会话线程 */
  const focusThread = useCallback(
    (threadId: string) => {
      // info 开关未开启、空线程 id、请求进行中时忽略点击
      if (!settingsRef.current.clickToIde || !threadId || pendingRef.current) {
        return;
      }
      pendingRef.current = true;
      void fetchFocus({ data: { threadId } })
        .then((response) => {
          const result = response?.data;
          if (result?.ok) {
            onSuccess?.();
          } else {
            onError?.(result?.error ?? 'focus-failed');
          }
        })
        .catch(() => {
          onError?.('focus-request-error');
        })
        .finally(() => {
          pendingRef.current = false;
        });
    },
    [fetchFocus, onError, onSuccess, settingsRef],
  );

  return { focusThread };
};
