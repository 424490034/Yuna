// info 终端嵌入会话的交互门降级：配置写审批/用户输入/错误上限/首包预警在抽屉无 UI，
// info 命中即写入可见失败提示并终止本轮，避免轮次无声挂起
import { useCallback, useRef } from 'react';

// info hook 输入
export interface UseYunaUnsupportedGatesParams {
  // info 追加可见失败提示
  notify: (label: string) => void;
  // info 终止指定线程的当前轮
  abortTurn: (threadId: string) => void;
  // info 读取当前线程 id
  currentThreadId: () => string | null;
}

// info hook 输出：四个交互门的 setter + 发送前复位
export interface YunaUnsupportedGatesApi {
  // info 配置写审批门
  setCfgApprovalRequest: (value: unknown) => void;
  // info 用户输入门（threadId + request）
  setRootUserInputRequest: (threadId: string, request: unknown) => void;
  // info 错误上限门
  setMistakeLimitRequest: (value: unknown) => void;
  // info 首包预警门
  setFirstChunkGateRequest: (value: unknown) => void;
  // info 新一轮发送前复位降级标记
  resetGateDegrade: () => void;
}

// info 交互门降级实现
export function useYunaUnsupportedGates(
  params: UseYunaUnsupportedGatesParams,
): YunaUnsupportedGatesApi {
  const { notify, abortTurn, currentThreadId } = params;
  // info 同一轮仅提示一次（避免重复事件刷屏）
  const degradedRef = useRef(false);

  // info 触发可见降级并终止本轮
  const degrade = useCallback(
    (label: string) => {
      if (degradedRef.current) {
        return;
      }
      degradedRef.current = true;
      notify(label);
      const threadId = currentThreadId();
      if (threadId) {
        abortTurn(threadId);
      }
    },
    [abortTurn, currentThreadId, notify],
  );

  // info 配置写审批：对象即命中，函数/null 为清理
  const setCfgApprovalRequest = useCallback(
    (value: unknown) => {
      if (value && typeof value === 'object') {
        degrade('配置写审批');
      }
    },
    [degrade],
  );

  // info 用户输入：request 对象即命中
  const setRootUserInputRequest = useCallback(
    (_threadId: string, request: unknown) => {
      if (request && typeof request === 'object') {
        degrade('用户输入');
      }
    },
    [degrade],
  );

  // info 错误上限门：对象即命中
  const setMistakeLimitRequest = useCallback(
    (value: unknown) => {
      if (value && typeof value === 'object') {
        degrade('错误上限确认');
      }
    },
    [degrade],
  );

  // info 首包预警门：对象即命中
  const setFirstChunkGateRequest = useCallback(
    (value: unknown) => {
      if (value && typeof value === 'object') {
        degrade('首包预警');
      }
    },
    [degrade],
  );

  // info 新一轮发送前复位
  const resetGateDegrade = useCallback(() => {
    degradedRef.current = false;
  }, []);

  return {
    setCfgApprovalRequest,
    setRootUserInputRequest,
    setMistakeLimitRequest,
    setFirstChunkGateRequest,
    resetGateDegrade,
  };
}
