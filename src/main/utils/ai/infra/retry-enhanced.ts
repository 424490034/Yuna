/**
 * 错误恢复和重试策略模块
 * 参考 openclaw 的 infra/retry.ts 和 infra/retry-policy.ts 实现
 */

/**
 * 重试配置
 */
export interface RetryConfig {
  attempts: number;
  minDelayMs: number;
  maxDelayMs: number;
  jitter: number;
}

/**
 * 重试选项
 */
export interface RetryOptions extends Partial<RetryConfig> {
  label?: string;
  shouldRetry?: (err: unknown, attempt: number) => boolean;
  retryAfterMs?: (err: unknown) => number | undefined;
  onRetry?: (info: RetryInfo) => void;
  // info 中止信号：重试等待期间感知 abort，立即停止重试
  abortSignal?: AbortSignal;
}

/**
 * 重试信息
 */
export interface RetryInfo {
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  err: unknown;
  label?: string;
}

/**
 * 退避策略
 */
export interface BackoffPolicy {
  initialMs: number;
  maxMs: number;
  factor: number;
  jitter: number;
}

/**
 * 默认重试配置
 */
export const DEFAULT_RETRY_CONFIG: RetryConfig = {
  attempts: 3,
  minDelayMs: 500,
  maxDelayMs: 30000,
  jitter: 0.1,
};

/**
 * 默认退避策略
 */
export const DEFAULT_BACKOFF_POLICY: BackoffPolicy = {
  initialMs: 500,
  maxMs: 30000,
  factor: 2,
  jitter: 0.1,
};

/**
 * 平台特定重试配置
 */
export const PLATFORM_RETRY_CONFIGS: Record<string, RetryConfig> = {
  discord: {
    attempts: 3,
    minDelayMs: 500,
    maxDelayMs: 30000,
    jitter: 0.1,
  },
  telegram: {
    attempts: 3,
    minDelayMs: 400,
    maxDelayMs: 30000,
    jitter: 0.1,
  },
  slack: {
    attempts: 3,
    minDelayMs: 500,
    maxDelayMs: 30000,
    jitter: 0.1,
  },
  openai: {
    attempts: 3,
    minDelayMs: 1000,
    maxDelayMs: 60000,
    jitter: 0.2,
  },
  anthropic: {
    attempts: 3,
    minDelayMs: 1000,
    maxDelayMs: 60000,
    jitter: 0.2,
  },
};

/**
 * 可恢复错误模式
 */
const RECOVERABLE_ERROR_PATTERNS = [
  /429/,
  /rate.?limit/i,
  /timeout/i,
  /ETIMEDOUT/,
  /ECONNRESET/,
  /ECONNREFUSED/,
  /ENOTFOUND/,
  /EAI_AGAIN/,
  /socket.?hang.?up/i,
  /network.?error/i,
  /service.?unavailable/i,
  /internal.?server.?error/i,
  /bad.?gateway/i,
  /gateway.?timeout/i,
  /overloaded/i,
  /capacity/i,
  /too.?many.?requests/i,
];

/**
 * 检查是否为可恢复错误
 * @param err 错误对象
 * @returns 是否可恢复
 */
export function isRecoverableError(err: unknown): boolean {
  if (err === null || err === undefined) {
    return false;
  }

  // 检查错误消息
  const message = err instanceof Error ? err.message : String(err);
  for (const pattern of RECOVERABLE_ERROR_PATTERNS) {
    if (pattern.test(message)) {
      return true;
    }
  }

  // 检查状态码
  const status = (err as { status?: number; statusCode?: number }).status ?? (err as { statusCode?: number }).statusCode;
  if (status !== undefined) {
    // 5xx 错误和 429 错误可重试
    if (status >= 500 || status === 429) {
      return true;
    }
  }

  // 检查错误代码
  const code = (err as { code?: string | number }).code;
  if (code !== undefined) {
    const codeStr = String(code);
    for (const pattern of RECOVERABLE_ERROR_PATTERNS) {
      if (pattern.test(codeStr)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * 从错误中提取重试等待时间
 * @param err 错误对象
 * @returns 重试等待时间（毫秒）或undefined
 */
export function extractRetryAfter(err: unknown): number | undefined {
  if (err === null || err === undefined) {
    return undefined;
  }

  // info B1: 检查 retryAfterMs 字段（毫秒，AiRuntimeError 等内部错误使用，无需二次换算）
  const retryAfterMs = (err as { retryAfterMs?: number }).retryAfterMs;
  if (typeof retryAfterMs === 'number' && retryAfterMs > 0) {
    return retryAfterMs;
  }

  // 检查 retryAfter 字段
  const retryAfter = (err as { retryAfter?: number }).retryAfter;
  if (typeof retryAfter === 'number' && retryAfter > 0) {
    return retryAfter * 1000;
  }

  // 检查 retry_after 字段（Telegram风格）
  const retryAfterUnderscore = (err as { retry_after?: number }).retry_after;
  if (typeof retryAfterUnderscore === 'number' && retryAfterUnderscore > 0) {
    return retryAfterUnderscore * 1000;
  }

  // 检查 headers['retry-after']
  const headers = (err as { headers?: Record<string, string> }).headers;
  if (headers) {
    const retryAfterHeader = headers['retry-after'] ?? headers['Retry-After'];
    if (retryAfterHeader) {
      const parsed = parseInt(retryAfterHeader, 10);
      if (!isNaN(parsed) && parsed > 0) {
        return parsed * 1000;
      }
    }
  }

  return undefined;
}

/**
 * 计算退避延迟
 * @param policy 退避策略
 * @param attempt 当前尝试次数
 * @returns 延迟时间（毫秒）
 */
export function computeBackoff(policy: BackoffPolicy, attempt: number): number {
  const base = policy.initialMs * Math.pow(policy.factor, Math.max(attempt - 1, 0));
  const jitterAmount = base * policy.jitter * Math.random();
  return Math.min(policy.maxMs, Math.round(base + jitterAmount));
}

/**
 * 应用抖动
 * @param delay 基础延迟
 * @param jitter 抖动因子
 * @returns 应用抖动后的延迟
 */
export function applyJitter(delay: number, jitter: number): number {
  const jitterAmount = delay * jitter * (Math.random() * 2 - 1);
  return Math.round(delay + jitterAmount);
}

/**
 * 延迟函数（支持中止信号，abort 时立即 reject）
 * @param ms 延迟毫秒数
 * @param signal 可选的中止信号
 */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('请求已中止'));
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      cleanup();
      reject(signal?.reason ?? new Error('请求已中止'));
    };
    const cleanup = (): void => {
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * 带重试的异步执行
 * @param fn 要执行的函数
 * @param options 重试选项
 * @returns 函数执行结果
 */
export async function retryAsync<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const config: RetryConfig = {
    attempts: options.attempts ?? DEFAULT_RETRY_CONFIG.attempts,
    minDelayMs: options.minDelayMs ?? DEFAULT_RETRY_CONFIG.minDelayMs,
    maxDelayMs: options.maxDelayMs ?? DEFAULT_RETRY_CONFIG.maxDelayMs,
    jitter: options.jitter ?? DEFAULT_RETRY_CONFIG.jitter,
  };

  const shouldRetry = options.shouldRetry ?? isRecoverableError;
  const retryAfterMs = options.retryAfterMs ?? extractRetryAfter;
  const abortSignal = options.abortSignal;

  let lastErr: unknown;

  for (let attempt = 1; attempt <= config.attempts; attempt++) {
    // info P1: 请求已中止则不再发起重试，立即抛出
    if (abortSignal?.aborted) {
      throw abortSignal.reason ?? new Error('请求已中止');
    }
    try {
      return await fn();
    } catch (err) {
      lastErr = err;

      // 检查是否应该重试
      if (attempt >= config.attempts || !shouldRetry(err, attempt)) {
        throw err;
      }

      // 计算延迟
      let delay = computeBackoff(
        {
          initialMs: config.minDelayMs,
          maxMs: config.maxDelayMs,
          factor: 2,
          jitter: config.jitter,
        },
        attempt,
      );

      // 如果服务器建议了重试时间，使用服务器建议（封顶到 maxDelayMs，避免无界挂起）
      const serverRetryAfter = retryAfterMs(err);
      if (serverRetryAfter !== undefined) {
        delay = Math.min(Math.max(delay, serverRetryAfter), config.maxDelayMs);
      }

      // 调用重试回调
      if (options.onRetry) {
        options.onRetry({
          attempt,
          maxAttempts: config.attempts,
          delayMs: delay,
          err,
          label: options.label,
        });
      }

      await sleep(delay, abortSignal);
    }
  }

  throw lastErr;
}

/**
 * 重试运行器
 */
export class RetryRunner {
  private config: RetryConfig;
  private shouldRetry: (err: unknown, attempt: number) => boolean;
  private retryAfterMs: (err: unknown) => number | undefined;
  private onRetry?: (info: RetryInfo) => void;

  constructor(config: Partial<RetryConfig> = {}) {
    this.config = { ...DEFAULT_RETRY_CONFIG, ...config };
    this.shouldRetry = isRecoverableError;
    this.retryAfterMs = extractRetryAfter;
  }

  /**
   * 设置重试条件判断
   */
  setShouldRetry(fn: (err: unknown, attempt: number) => boolean): this {
    this.shouldRetry = fn;
    return this;
  }

  /**
   * 设置重试时间提取
   */
  setRetryAfterMs(fn: (err: unknown) => number | undefined): this {
    this.retryAfterMs = fn;
    return this;
  }

  /**
   * 设置重试回调
   */
  setOnRetry(fn: (info: RetryInfo) => void): this {
    this.onRetry = fn;
    return this;
  }

  /**
   * 执行带重试的函数
   */
  async run<T>(fn: () => Promise<T>, label?: string): Promise<T> {
    return retryAsync(fn, {
      ...this.config,
      label,
      shouldRetry: this.shouldRetry,
      retryAfterMs: this.retryAfterMs,
      onRetry: this.onRetry,
    });
  }
}

/**
 * 创建重试运行器
 */
export function createRetryRunner(config?: Partial<RetryConfig>): RetryRunner {
  return new RetryRunner(config);
}

/**
 * 指数退避执行器
 */
export class ExponentialBackoffExecutor {
  private policy: BackoffPolicy;
  private attemptCount = 0;

  constructor(policy: Partial<BackoffPolicy> = {}) {
    this.policy = { ...DEFAULT_BACKOFF_POLICY, ...policy };
  }

  /**
   * 执行带指数退避的函数
   * info 首次尝试（attemptCount === 1）直接执行，避免无谓的初始延迟；
   * info 仅从第 2 次起应用退避延迟
   */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    const isFirstAttempt = this.attemptCount === 0;
    this.attemptCount++;
    if (!isFirstAttempt) {
      const delay = computeBackoff(this.policy, this.attemptCount);
      await sleep(delay);
    }
    return fn();
  }

  /**
   * 重置尝试计数
   */
  reset(): void {
    this.attemptCount = 0;
  }

  /**
   * 获取当前尝试次数
   */
  getAttemptCount(): number {
    return this.attemptCount;
  }

  /**
   * 获取下次延迟时间
   */
  getNextDelay(): number {
    return computeBackoff(this.policy, this.attemptCount + 1);
  }
}

/**
 * 熔断器状态
 */
export type CircuitState = 'closed' | 'open' | 'half-open';

/**
 * 熔断器配置
 */
export interface CircuitBreakerConfig {
  failureThreshold: number;
  successThreshold: number;
  timeout: number;
  resetTimeout: number;
  // info L9: 健康窗口阈值 — 连续成功 N 次后自动重置 lastFailureTime 和 successCount
  // info 让长时间稳定的连接在偶发失败时不被历史失败窗口拖累
  healthSuccessThreshold?: number;
}

/**
 * 默认熔断器配置
 */
export const DEFAULT_CIRCUIT_BREAKER_CONFIG: CircuitBreakerConfig = {
  failureThreshold: 5,
  successThreshold: 3,
  timeout: 30000,
  resetTimeout: 60000,
  healthSuccessThreshold: 10,
};

/**
 * 熔断器
 */
export class CircuitBreaker {
  private config: CircuitBreakerConfig;
  private state: CircuitState = 'closed';
  private failureCount = 0;
  private successCount = 0;
  private lastFailureTime = 0;
  // info L9: 连续成功计数（用于健康窗口判定）
  private consecutiveSuccesses = 0;
  // info L9: 上次自动重置时间戳（用于观察/监控）
  private lastHealthResetAt = 0;

  constructor(config: Partial<CircuitBreakerConfig> = {}) {
    this.config = { ...DEFAULT_CIRCUIT_BREAKER_CONFIG, ...config };
  }

  /**
   * 执行函数
   */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    // 检查是否应该尝试恢复
    if (this.state === 'open') {
      const now = Date.now();
      if (now - this.lastFailureTime >= this.config.resetTimeout) {
        this.state = 'half-open';
        this.successCount = 0;
      } else {
        throw new Error('Circuit breaker is open');
      }
    }

    try {
      const result = await fn();

      // 成功处理
      this.onSuccess();

      return result;
    } catch (err) {
      // 失败处理
      this.onFailure();
      throw err;
    }
  }

  /**
   * 成功处理
   */
  private onSuccess(): void {
    this.failureCount = 0;
    // info L9: 连续成功计数累加（失败时清零）
    this.consecutiveSuccesses++;

    if (this.state === 'half-open') {
      this.successCount++;
      if (this.successCount >= this.config.successThreshold) {
        this.state = 'closed';
        this.successCount = 0;
      }
    }

    // info L9: 健康窗口判定 — 连续成功达到阈值后自动重置历史失败窗口
    // info 让长时间稳定的连接在偶发失败时进入"清白"状态
    const healthThreshold = this.config.healthSuccessThreshold;
    if (
      healthThreshold !== undefined &&
      healthThreshold > 0 &&
      this.consecutiveSuccesses >= healthThreshold &&
      this.state === 'closed'
    ) {
      this.lastFailureTime = 0;
      this.successCount = 0;
      this.lastHealthResetAt = Date.now();
      this.consecutiveSuccesses = 0;
    }
  }

  /**
   * 失败处理
   */
  private onFailure(): void {
    this.failureCount++;
    this.lastFailureTime = Date.now();
    // info L9: 失败时清零连续成功计数
    this.consecutiveSuccesses = 0;

    if (this.state === 'half-open') {
      this.state = 'open';
    } else if (this.failureCount >= this.config.failureThreshold) {
      this.state = 'open';
    }
  }

  /**
   * 获取当前状态
   */
  getState(): CircuitState {
    return this.state;
  }

  /**
   * 重置熔断器
   */
  reset(): void {
    this.state = 'closed';
    this.failureCount = 0;
    this.successCount = 0;
    this.lastFailureTime = 0;
    this.consecutiveSuccesses = 0;
    this.lastHealthResetAt = 0;
  }

  /**
   * L9: 获取连续成功次数（监控/调试用）
   */
  getConsecutiveSuccesses(): number {
    return this.consecutiveSuccesses;
  }

  /**
   * L9: 获取上次健康窗口重置时间戳
   */
  getLastHealthResetAt(): number {
    return this.lastHealthResetAt;
  }

  /**
   * 是否允许请求
   */
  isAllowed(): boolean {
    if (this.state === 'closed') {
      return true;
    }
    if (this.state === 'half-open') {
      return true;
    }
    // open 状态检查是否可以尝试恢复
    const now = Date.now();
    return now - this.lastFailureTime >= this.config.resetTimeout;
  }
}

/**
 * 创建熔断器
 */
export function createCircuitBreaker(
  config?: Partial<CircuitBreakerConfig>,
): CircuitBreaker {
  return new CircuitBreaker(config);
}
