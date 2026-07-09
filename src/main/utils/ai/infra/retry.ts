/**
 * 退避策略配置
 */
export type BackoffPolicy = {
  /** 初始延迟毫秒 */
  initialMs: number;
  /** 最大延迟毫秒 */
  maxMs: number;
  /** 指数因子 */
  factor: number;
  /** 抖动系数 (0-1) */
  jitter: number;
};

/**
 * 重试配置
 */
export type RetryConfig = {
  /** 最大重试次数 */
  attempts?: number;
  /** 最小延迟 */
  minDelayMs?: number;
  /** 最大延迟 */
  maxDelayMs?: number;
  /** 抖动系数 */
  jitter?: number;
};

/**
 * 重试信息
 */
export type RetryInfo = {
  /** 当前尝试次数 */
  attempt: number;
  /** 最大尝试次数 */
  maxAttempts: number;
  /** 延迟时间（毫秒） */
  delayMs: number;
  /** 错误对象 */
  err: unknown;
  /** 标签 */
  label?: string;
};

/**
 * 重试选项
 */
export type RetryOptions = RetryConfig & {
  /** 标签，用于日志 */
  label?: string;
  /** 是否应该重试的判断函数 */
  shouldRetry?: (err: unknown, attempt: number) => boolean;
  /** 从错误中提取 Retry-After 时间的函数 */
  retryAfterMs?: (err: unknown) => number | undefined;
  /** 重试回调 */
  onRetry?: (info: RetryInfo) => void;
};

/**
 * 默认重试配置
 */
const DEFAULT_RETRY_CONFIG: Required<RetryConfig> = {
  attempts: 3,
  minDelayMs: 300,
  maxDelayMs: 30_000,
  jitter: 0,
};

/**
 * 计算退避延迟
 * 使用公式 base = initialMs * factor^(attempt-1)，加上抖动
 * @param policy 退避策略配置
 * @param attempt 当前尝试次数（从1开始）
 * @returns 延迟时间（毫秒）
 */
export function computeBackoff(policy: BackoffPolicy, attempt: number): number {
  const { initialMs, maxMs, factor, jitter } = policy;

  // 计算基础延迟：initialMs * factor^(attempt-1)
  const baseDelay = initialMs * Math.pow(factor, attempt - 1);

  // 限制最大延迟
  let delay = Math.min(baseDelay, maxMs);

  // 应用抖动
  if (jitter > 0) {
    const jitterAmount = delay * jitter;
    delay = delay + (Math.random() * 2 - 1) * jitterAmount;
  }

  // 确保延迟非负
  return Math.max(0, Math.floor(delay));
}

/**
 * 可中断睡眠
 * @param ms 睡眠时间（毫秒）
 * @param abortSignal 中断信号
 */
export async function sleepWithAbort(
  ms: number,
  abortSignal?: AbortSignal,
): Promise<void> {
  // 如果已经中止，直接抛出错误
  if (abortSignal?.aborted) {
    throw new DOMException('Sleep aborted', 'AbortError');
  }

  // 如果没有中断信号，使用普通睡眠
  if (!abortSignal) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // 带中断支持的睡眠
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      abortSignal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timeoutId);
      reject(new DOMException('Sleep aborted', 'AbortError'));
    };

    abortSignal.addEventListener('abort', onAbort);
  });
}

/**
 * 解析重试配置
 * @param defaults 默认配置
 * @param overrides 覆盖配置
 * @returns 完整的重试配置
 */
export function resolveRetryConfig(
  defaults?: Required<RetryConfig>,
  overrides?: RetryConfig,
): Required<RetryConfig> {
  const base = defaults ?? DEFAULT_RETRY_CONFIG;

  const attempts = Math.max(1, Math.round(overrides?.attempts ?? base.attempts));
  const minDelayMs = Math.max(0, Math.round(overrides?.minDelayMs ?? base.minDelayMs));
  const maxDelayMs = Math.max(minDelayMs, Math.round(overrides?.maxDelayMs ?? base.maxDelayMs));
  const jitter = Math.min(1, Math.max(0, overrides?.jitter ?? base.jitter));

  return { attempts, minDelayMs, maxDelayMs, jitter };
}

/**
 * 异步重试函数
 * @param fn 要执行的异步函数
 * @param attemptsOrOptions 最大重试次数或完整配置
 * @param initialDelayMs 初始延迟（简单模式下使用）
 * @returns 函数执行结果
 */
export async function retryAsync<T>(
  fn: () => Promise<T>,
  attemptsOrOptions?: number | RetryOptions,
  initialDelayMs?: number,
): Promise<T> {
  // 简单模式：只传数字
  if (typeof attemptsOrOptions === 'number') {
    const maxAttempts = Math.max(1, Math.round(attemptsOrOptions));
    const delayMs = initialDelayMs ?? DEFAULT_RETRY_CONFIG.minDelayMs;
    let lastErr: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;

        // 最后一次尝试，不再重试
        if (attempt >= maxAttempts) {
          break;
        }

        // 计算延迟：指数退避
        const delay = delayMs * Math.pow(2, attempt - 1);
        await sleepWithAbort(delay);
      }
    }

    throw lastErr ?? new Error('Retry failed');
  }

  // 完整模式：传配置对象
  const options = attemptsOrOptions ?? {};
  const resolved = resolveRetryConfig(DEFAULT_RETRY_CONFIG, options);

  const maxAttempts = resolved.attempts;
  const minDelayMs = resolved.minDelayMs;
  const maxDelayMs = resolved.maxDelayMs;
  const jitter = resolved.jitter;
  const shouldRetry = options.shouldRetry ?? (() => true);
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;

      // 达到最大尝试次数或不应重试，退出循环
      if (attempt >= maxAttempts || !shouldRetry(err, attempt)) {
        break;
      }

      // 支持 Retry-After 头
      const retryAfterMs = options.retryAfterMs?.(err);
      const hasRetryAfter =
        typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs);

      // 计算延迟
      let delay: number;
      if (hasRetryAfter) {
        // 使用 Retry-After 指定的延迟
        delay = Math.max(retryAfterMs, minDelayMs);
      } else {
        // 使用指数退避
        delay = minDelayMs * Math.pow(2, attempt - 1);
      }

      // 限制最大延迟
      delay = Math.min(delay, maxDelayMs);

      // 应用抖动
      if (jitter > 0) {
        const jitterAmount = delay * jitter;
        delay = delay + (Math.random() * 2 - 1) * jitterAmount;
      }

      // 确保延迟在合理范围内
      delay = Math.max(minDelayMs, Math.min(Math.floor(delay), maxDelayMs));

      // 调用重试回调
      options.onRetry?.({
        attempt,
        maxAttempts,
        delayMs: delay,
        err,
        label: options.label,
      });

      // 等待延迟
      await sleepWithAbort(delay);
    }
  }

  throw lastErr ?? new Error('Retry failed');
}
