import { t } from '../../../i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  const [pendingMode, setPendingMode] = useState<TurtleState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const message = useMessage();
  // 防止重复提交
  const pendingRef = useRef(false);

  // 定时刷新状态，保证日程切换后磁贴同步
  useEffect(() => {
    const timer = setInterval(() => {
      void refetch().catch(() => {});
    }, 10_000);
    return () => clearInterval(timer);
  }, [refetch]);

  const state = stateResult.data;
  // 是否已取得限速状态
  const ready = state !== undefined;
  const turtle: TurtleState = state?.turtle ?? 'off';
  const limits = useMemo(
    () => ({
      download: state?.effective.download ?? 0,
      upload: state?.effective.upload ?? 0,
    }),
    [state?.effective.download, state?.effective.upload],
  );

  // 切换限速模式并刷新状态
  const setMode = useCallback(
    async (mode: TurtleState) => {
      if (pendingRef.current || mode === turtle) {
        return;
      }
      pendingRef.current = true;
      setPendingMode(mode);
      setError(null);
      try {
        await setTurtle({ data: { turtle: mode } });
        await refetch();
      } catch (err) {
        const text =
          (err as Error).message || t('Failed to switch speed limit');
        setError(text);
        message.error(text);
      } finally {
        pendingRef.current = false;
        setPendingMode(null);
      }
    },
    [message, refetch, setTurtle, turtle],
  );

  // 切换低速模式
  const toggle = useCallback(
    (nextLimited: boolean) => setMode(nextLimited ? 'on' : 'off'),
    [setMode],
  );

  return {
    limited: turtle !== 'off',
    toggle,
    setMode,
    turtle,
    reason: state?.activeReason ?? 'none',
    downloadLimit: limits.download,
    uploadLimit: limits.upload,
    ready,
    loading: stateResult.loading || pendingMode !== null,
    pendingMode,
    error,
  };
};
