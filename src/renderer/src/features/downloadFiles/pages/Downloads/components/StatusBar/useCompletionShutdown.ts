import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IpcMainKey } from '../../../../../../consts/ipcRenderer';
import {
  useCancelCompletionShutdown,
  useCompletionShutdownStateRequest,
  useSetCompletionShutdownEnabled,
} from './completionShutdownApi';
import type { CompletionShutdownState } from './types';

/** 监控事件最小结构 */
interface MonitorEventPayload {
  /** 事件类型 */
  type?: string;
  /** 事件数据 */
  data?: unknown;
}

/** 失败原因文案 */
const ERROR_TEXT: Record<
  NonNullable<CompletionShutdownState['error']>,
  string
> = {
  unavailable: '当前系统不支持自动关机',
  'prepare-failed': '关机准备失败',
  timeout: '关机准备超时',
  failed: '系统拒绝关机请求',
};

/**
 * 判断是否处于执行中的阶段
 * @param state 状态
 * @returns 是否激活
 */
const isActive = (state: CompletionShutdownState | null): boolean =>
  state !== null &&
  ['waiting', 'countdown', 'preparing'].includes(state.phase);

/**
 * 读取失败原因
 * @param state 状态
 * @returns 失败文案
 */
const failureText = (state: CompletionShutdownState): string => {
  const code = state.error ?? 'failed';
  return state.message?.trim() || ERROR_TEXT[code];
};

/**
 * 完成后关机菜单状态
 * @returns 状态、可操作性、倒计时文案与切换方法
 */
export const useCompletionShutdown = () => {
  const [state, setState] = useState<CompletionShutdownState | null>(null);
  const [pending, setPending] = useState(false);
  const [now, setNow] = useState(Date.now);
  const pendingRef = useRef(false);
  const [stateResult, fetchState] = useCompletionShutdownStateRequest();
  const [, fetchSetEnabled] = useSetCompletionShutdownEnabled();
  const [, fetchCancel] = useCancelCompletionShutdown();
  const desktop = Boolean(window.electron?.ipcRenderer);

  // 订阅主进程推送，并在窗口聚焦时校准一次
  useEffect(() => {
    if (!desktop) {
      return undefined;
    }
    let disposed = false;
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.Aria2MonitorEvent,
      (...args: unknown[]) => {
        const payload = args[0] as MonitorEventPayload | undefined;
        if (payload?.type !== 'completion-shutdown-updated') {
          return;
        }
        setState(payload.data as CompletionShutdownState);
      },
    );
    const refresh = () => {
      void fetchState()
        .then((response) => {
          if (!disposed && response?.data) {
            setState(response.data);
          }
        })
        .catch(() => undefined);
    };
    window.addEventListener('focus', refresh);
    refresh();
    return () => {
      disposed = true;
      unsubscribe?.();
      window.removeEventListener('focus', refresh);
    };
  }, [desktop, fetchState]);

  // 倒计时秒数刷新
  useEffect(() => {
    if (state?.phase !== 'countdown') {
      return undefined;
    }
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [state?.phase]);

  const active = isActive(state);
  const available = desktop && state?.supported === true;
  const seconds = useMemo(() => {
    if (state?.phase !== 'countdown' || state.deadline === null) {
      return null;
    }
    return Math.max(0, Math.ceil((state.deadline - now) / 1_000));
  }, [now, state]);

  const description = useMemo(() => {
    if (!desktop) {
      return '当前环境不支持完成后关机';
    }
    if (!state) {
      return stateResult.loading ? '正在读取完成后关机状态' : '完成后关机状态未知';
    }
    if (!state.supported) {
      return '当前系统不支持自动关机';
    }
    switch (state.phase) {
      case 'countdown':
        return `将在 ${seconds ?? 0} 秒后关机，可随时取消`;
      case 'preparing':
        return '正在保存会话并停止引擎…';
      case 'requested':
        return '已请求系统关机';
      case 'failed':
        return `关机失败：${failureText(state)}`;
      case 'waiting':
        return '等待所有下载任务完成';
      default:
        return '全部下载完成后自动关机';
    }
  }, [desktop, seconds, state, stateResult.loading]);

  // 切换开关：启用或取消
  const toggle = useCallback(async (): Promise<string | null> => {
    if (pendingRef.current || !available) {
      return null;
    }
    pendingRef.current = true;
    setPending(true);
    try {
      const response = active
        ? await fetchCancel()
        : await fetchSetEnabled({ data: { enabled: true } });
      const next = response?.data as CompletionShutdownState | undefined;
      if (next) {
        setState(next);
        if (next.phase === 'failed') {
          return `关机失败：${failureText(next)}`;
        }
      }
      return null;
    } catch (error) {
      return (error as Error).message || '完成后关机设置失败';
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }, [active, available, fetchCancel, fetchSetEnabled]);

  return {
    state,
    pending,
    active,
    available,
    description,
    toggle,
  };
};
