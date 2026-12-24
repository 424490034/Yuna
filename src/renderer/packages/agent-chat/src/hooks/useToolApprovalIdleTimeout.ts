// info 工具审批空闲超时 hook：开启时倒计时，超时回调一次，任意输入可重置

import { useCallback, useEffect, useRef, useState } from 'react';
import { remainingApprovalSeconds } from '../utils/toolApprovalInteraction';

/** 空闲超时 hook 入参 */
export interface ToolApprovalIdleTimeoutParams {
  /** 审批 ID（切换即重新计时） */
  approvalId: string;
  /** 配置的超时时长（毫秒，0=关闭） */
  timeoutMs: number;
  /** 当前审批卡是否允许空闲超时 */
  eligible: boolean;
  /** 超时回调（仅触发一次） */
  onTimeout: () => void;
}

/** 空闲超时 hook 返回值 */
export interface ToolApprovalIdleTimeoutState {
  /** 剩余秒数（未启用时为 null） */
  remainingSeconds: number | null;
  /** 是否已超时（未启用时恒为 false） */
  expired: boolean;
  /** 重置倒计时（用户输入时调用） */
  reset: () => void;
}

/** 工具审批空闲倒计时 */
export function useToolApprovalIdleTimeout(
  params: ToolApprovalIdleTimeoutParams,
): ToolApprovalIdleTimeoutState {
  const { approvalId, timeoutMs, eligible } = params;
  // info 仅当资格成立且时长有效才启用
  const enabled = eligible && timeoutMs > 0;
  // info 回调放 ref，避免 effect 依赖函数引用
  const onTimeoutRef = useRef(params.onTimeout);
  onTimeoutRef.current = params.onTimeout;
  // info 重置纪元：每次自增重新布防
  const [epoch, setEpoch] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(
    enabled ? Math.ceil(timeoutMs / 1000) : null,
  );
  const [expired, setExpired] = useState(false);

  // info 重置倒计时（用户输入触发）
  const reset = useCallback(() => {
    setEpoch((current) => current + 1);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setRemainingSeconds(null);
      setExpired(false);
      return;
    }
    const deadline = Date.now() + timeoutMs;
    setExpired(false);
    setRemainingSeconds(remainingApprovalSeconds(deadline, Date.now()));
    // info 单次触发门闩：定时器与轮询同时到期时只回调一次
    let fired = false;
    const fire = (): void => {
      if (fired) {
        return;
      }
      fired = true;
      setRemainingSeconds(0);
      setExpired(true);
      onTimeoutRef.current();
    };
    const finalTimer = setTimeout(fire, timeoutMs);
    const tickTimer = setInterval(() => {
      if (fired) {
        return;
      }
      const nextRemaining = remainingApprovalSeconds(deadline, Date.now());
      setRemainingSeconds(nextRemaining);
      if (nextRemaining <= 0) {
        fire();
      }
    }, 1000);
    return () => {
      clearTimeout(finalTimer);
      clearInterval(tickTimer);
    };
  }, [approvalId, timeoutMs, enabled, epoch]);

  return {
    remainingSeconds: enabled ? remainingSeconds : null,
    expired: enabled && expired,
    reset,
  };
}
