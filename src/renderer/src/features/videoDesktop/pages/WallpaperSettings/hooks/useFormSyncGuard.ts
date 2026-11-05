import { useCallback, useEffect, useMemo, useRef } from 'react';

// info 请求结算后兜底复位时长(ms)
const SKIP_SYNC_FALLBACK_MS = 3000;

// info 表单回灌守卫接口
type FormSyncGuard = {
  // info 标记下一次回灌跳过（请求发起前调用）
  markSkip: () => void;
  // info 请求失败时复位标记并清理定时器
  resetSkip: () => void;
  // info 消费跳过标记，返回本次回灌是否需要跳过
  consumeSkip: () => boolean;
  // info 请求结算后启动兜底定时器，避免标记遗留
  startFallback: () => void;
};

// info 表单回灌守卫：保存动作后的首次远端快照不覆盖表单未提交修改
export const useFormSyncGuard = (): FormSyncGuard => {
  // info 回灌跳过标记
  const skipRef = useRef(false);

  // info 兜底复位定时器
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // info 清理兜底定时器
  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // info 组件卸载时清理定时器
  useEffect(() => {
    return () => clearTimer();
  }, [clearTimer]);

  // info 标记下一次回灌跳过，不复位已消费的真实变更
  const markSkip = useCallback(() => {
    skipRef.current = true;
    clearTimer();
  }, [clearTimer]);

  // info 复位跳过标记并清理定时器
  const resetSkip = useCallback(() => {
    skipRef.current = false;
    clearTimer();
  }, [clearTimer]);

  // info 消费跳过标记：仅在标记存在时跳过本次回灌
  const consumeSkip = useCallback(() => {
    if (!skipRef.current) {
      return false;
    }
    skipRef.current = false;
    clearTimer();

    return true;
  }, [clearTimer]);

  // info 请求结算后启动兜底复位，避免远端未返回新配置时标记遗留
  const startFallback = useCallback(() => {
    clearTimer();
    timerRef.current = setTimeout(() => {
      skipRef.current = false;
      timerRef.current = null;
    }, SKIP_SYNC_FALLBACK_MS);
  }, [clearTimer]);

  // info 返回稳定的守卫方法集合
  return useMemo(
    () => ({ markSkip, resetSkip, consumeSkip, startFallback }),
    [markSkip, resetSkip, consumeSkip, startFallback],
  );
};
