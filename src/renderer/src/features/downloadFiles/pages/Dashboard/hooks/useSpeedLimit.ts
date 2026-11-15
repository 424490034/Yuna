import { t } from '../../../i18n';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  useGetSpeedLimitState,
  useSetSpeedLimitTurtle,
} from '../../../../../apis/aria2/speedLimit';
import type { TurtleState } from '../../../../../apis/aria2/speedLimit';
import { useMessage } from '../../../../../hooks/useMessage';

/**
 * 限速设置 Hook
 * 读取真实限速状态并通过低速模式切换
 * @returns 限速状态与切换方法
 */
export const useSpeedLimit = () => {
  const [stateResult, refetch] = useGetSpeedLimitState();
  const [, setTurtle] = useSetSpeedLimitTurtle();
  const [pending, setPending] = useState(false);
  const message = useMessage();

  // 定时刷新状态，保证日程切换后磁贴同步
  useEffect(() => {
    const timer = setInterval(() => {
      void refetch().catch(() => {});
    }, 10_000);
    return () => clearInterval(timer);
  }, [refetch]);

  const state = stateResult.data;
  const turtle: TurtleState = state?.turtle ?? 'off';
  const limits = useMemo(
    () => ({
      download: state?.effective.download ?? 0,
      upload: state?.effective.upload ?? 0,
    }),
    [state?.effective.download, state?.effective.upload],
  );

  // 切换低速模式
  const toggle = useCallback(
    async (nextLimited: boolean) => {
      if (pending) {
        return;
      }
      setPending(true);
      try {
        await setTurtle({
          data: { turtle: nextLimited ? 'on' : 'off' },
        });
        await refetch();
      } catch (error) {
        message.error((error as Error).message || t("Failed to switch speed limit"));
      } finally {
        setPending(false);
      }
    },
    [message, pending, refetch, setTurtle],
  );

  return {
    limited: turtle !== 'off',
    toggle,
    turtle,
    reason: state?.activeReason ?? 'none',
    downloadLimit: limits.download,
    uploadLimit: limits.upload,
    loading: stateResult.loading || pending,
  };
};
