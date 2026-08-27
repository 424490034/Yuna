// info 前端统一状态反馈系统
// info 提供 useSyncOperation hook，管理异步操作的状态（loading/success/error）
// info 集成 Toast 通知、超时处理

// info 主题化反馈实例（message 跟随局部主题）
import { getAiSharedStatic } from '../providers/useAiSharedStatic';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ApiError, SyncOperationOptions, SyncOperationResult, SyncOperationState } from './types';

// info 同步操作 Hook
// info 封装异步操作，统一管理 loading/success/error 状态，提供 Toast 反馈
export function useSyncOperation<TData = void>(): {
  // info 当前操作状态
  state: SyncOperationState;
  // info 操作结果数据
  data: TData | undefined;
  // info 操作错误
  error: ApiError | undefined;
  // info 操作耗时（毫秒）
  duration: number | undefined;
  // info 是否正在执行
  isLoading: boolean;
  // info 执行异步操作
  execute: (
    operation: () => Promise<TData>,
    options?: SyncOperationOptions,
  ) => Promise<SyncOperationResult<TData>>;
  // info 重置状态
  reset: () => void;
} {
  const [state, setState] = useState<SyncOperationState>(SyncOperationState.IDLE);
  const [data, setData] = useState<TData | undefined>(undefined);
  const [error, setError] = useState<ApiError | undefined>(undefined);
  const [duration, setDuration] = useState<number | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);

  // info 重置状态
  const reset = useCallback(() => {
    setState(SyncOperationState.IDLE);
    setData(undefined);
    setError(undefined);
    setDuration(undefined);
  }, []);

  // info 执行异步操作
  const execute = useCallback(
    async (
      operation: () => Promise<TData>,
      options?: SyncOperationOptions,
    ): Promise<SyncOperationResult<TData>> => {
      // info 取消之前的操作
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const abortController = new AbortController();
      abortRef.current = abortController;

      // info 设置 loading 状态
      setState(SyncOperationState.LOADING);
      setError(undefined);
      const startTime = Date.now();

      try {
        // info 创建超时 Promise
        let resultPromise = operation();
        if (options?.timeoutMs) {
          const timeoutPromise = new Promise<never>((_, reject) => {
            setTimeout(() => {
              reject(new Error('操作超时'));
            }, options.timeoutMs);
          });
          resultPromise = Promise.race([resultPromise, timeoutPromise]) as Promise<TData>;
        }

        const result = await resultPromise;
        const elapsed = Date.now() - startTime;

        // info 检查是否已被取消
        if (abortController.signal.aborted) {
          return {
            state: SyncOperationState.IDLE,
            duration: elapsed,
          };
        }

        // info 成功
        setState(SyncOperationState.SUCCESS);
        setData(result);
        setDuration(elapsed);

        // info 显示成功 Toast
        if (!options?.silent && options?.successMessage) {
          getAiSharedStatic().message.success(options.successMessage);
        }

        return {
          state: SyncOperationState.SUCCESS,
          data: result,
          duration: elapsed,
        };
      } catch (err) {
        const elapsed = Date.now() - startTime;

        // info 检查是否已被取消
        if (abortController.signal.aborted) {
          return {
            state: SyncOperationState.IDLE,
            duration: elapsed,
          };
        }

        // info 提取错误信息
        const apiError: ApiError = {
          code: (err as { code?: string })?.code as ApiError['code'] ?? 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : '操作失败',
          details: err,
        };

        setState(SyncOperationState.ERROR);
        setError(apiError);
        setDuration(elapsed);

        // info 显示错误 Toast
        if (!options?.silent) {
          const prefix = options?.errorMessagePrefix ?? '操作失败';
          getAiSharedStatic().message.error(`${prefix}: ${apiError.message}`);
        }

        return {
          state: SyncOperationState.ERROR,
          error: apiError,
          duration: elapsed,
        };
      }
    },
    [],
  );

  return useMemo(
    () => ({
      state,
      data,
      error,
      duration,
      isLoading: state === SyncOperationState.LOADING,
      execute,
      reset,
    }),
    [state, data, error, duration, execute, reset],
  );
}