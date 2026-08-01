// info 前端同步操作重试机制
// info 支持指数退避重试、最大重试次数、重试条件判断

import { useCallback, useRef } from 'react';
import { SyncApiError } from './apiClient';

// info 重试配置
export interface RetryConfig {
  // info 最大重试次数
  maxRetries?: number;
  // info 初始延迟（毫秒）
  initialDelayMs?: number;
  // info 退避倍率
  backoffMultiplier?: number;
  // info 最大延迟（毫秒）
  maxDelayMs?: number;
  // info 可重试的错误码
  retryableErrors?: string[];
  // info 重试回调
  onRetry?: (attempt: number, error: Error) => void;
}

// info 默认重试配置
const DEFAULT_RETRY_CONFIG: Required<RetryConfig> = {
  maxRetries: 3,
  initialDelayMs: 1000,
  backoffMultiplier: 2,
  maxDelayMs: 30000,
  retryableErrors: ['INTERNAL_ERROR', 'TIMEOUT', 'RATE_LIMITED', 'NETWORK_ERROR'],
  onRetry: () => {},
};

// info 判断错误是否可重试
function isRetryableError(
  error: unknown,
  retryableErrors: string[],
): boolean {
  if (error instanceof SyncApiError) {
    return retryableErrors.includes(error.code);
  }
  // info 网络错误通常可重试
  return true;
}

// info 计算延迟（指数退避 + 随机抖动）
function calculateDelay(
  attempt: number,
  config: Required<RetryConfig>,
): number {
  const exponentialDelay = config.initialDelayMs * Math.pow(config.backoffMultiplier, attempt);
  // info 添加随机抖动（±20%）
  const jitter = exponentialDelay * (0.8 + Math.random() * 0.4);
  return Math.min(jitter, config.maxDelayMs);
}

// info 重试 Hook
export function useRetry(): {
  // info 带重试的执行函数
  executeWithRetry: <T>(
    fn: () => Promise<T>,
    config?: RetryConfig,
  ) => Promise<T>;
  // info 取消当前重试
  cancel: () => void;
} {
  // info 取消控制器
  const abortRef = useRef<AbortController | null>(null);

  // info 取消当前重试
  const cancel = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  // info 带重试的执行
  const executeWithRetry = useCallback(
    async <T>(fn: () => Promise<T>, config?: RetryConfig): Promise<T> => {
      const merged: Required<RetryConfig> = {
        ...DEFAULT_RETRY_CONFIG,
        ...config,
      };

      // info 创建取消控制器
      const abortController = new AbortController();
      abortRef.current = abortController;

      let lastError: unknown;

      for (let attempt = 0; attempt <= merged.maxRetries; attempt++) {
        // info 检查是否已取消
        if (abortController.signal.aborted) {
          throw new Error('操作已取消');
        }

        try {
          const result = await fn();
          // info 成功，清除取消控制器
          abortRef.current = null;
          return result;
        } catch (error) {
          lastError = error;

          // info 最后一次尝试失败，不再重试
          if (attempt === merged.maxRetries) {
            break;
          }

          // info 检查是否可重试
          if (!isRetryableError(error, merged.retryableErrors)) {
            break;
          }

          // info 计算延迟
          const delay = calculateDelay(attempt, merged);

          // info 触发重试回调
          merged.onRetry(attempt + 1, error instanceof Error ? error : new Error(String(error)));

          // info 等待后重试
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, delay);
            // info 取消时清除定时器
            const onAbort = () => {
              clearTimeout(timer);
              reject(new Error('操作已取消'));
            };
            abortController.signal.addEventListener('abort', onAbort, { once: true });
          });
        }
      }

      throw lastError;
    },
    [],
  );

  return { executeWithRetry, cancel };
}