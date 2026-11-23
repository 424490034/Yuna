// info OAuth Device Code 轮询（RFC 8628 语义）：pending / slow_down / complete / failed
// info 时钟与 sleep 可注入，便于确定性测试；无凭据时由上层标记 skipped，不在此伪造结果

// info 单次轮询结果
export type OmpDeviceCodePollResult<T> =
  | { status: 'complete'; value: T }
  | { status: 'pending' }
  | { status: 'slow_down'; retryAfterMs?: number }
  | { status: 'failed'; message: string };

// info Device Code 错误类型
export type OmpDeviceCodeErrorKind = 'cancelled' | 'timeout' | 'failed';

// info Device Code 流程错误
export class OmpDeviceCodeError extends Error {
  constructor(
    message: string,
    readonly kind: OmpDeviceCodeErrorKind,
  ) {
    super(message);
    this.name = 'OmpDeviceCodeError';
  }
}

// info 轮询流程入参
export interface OmpDeviceCodeFlowOptions<T> {
  // info 单次轮询（signal 含调用方取消与过期信号）
  poll(signal?: AbortSignal): OmpDeviceCodePollResult<T> | Promise<OmpDeviceCodePollResult<T>>;
  // info 服务端要求的轮询间隔（秒，缺省 5）
  intervalSeconds?: number;
  // info 设备码有效期（秒，缺省无限）
  expiresInSeconds?: number;
  // info 调用方取消信号
  signal?: AbortSignal;
  // info 当前时间（缺省 Date.now）
  now?: () => number;
  // info sleep 注入（缺省 setTimeout）
  sleep?: (ms: number) => Promise<void>;
}

// info 最小轮询间隔
const MIN_INTERVAL_MS = 1_000;

// info slow_down 间隔增量
const SLOW_DOWN_INCREMENT_MS = 5_000;

// info 缺省间隔（秒）
const DEFAULT_INTERVAL_SECONDS = 5;

// info 取消错误
function cancelledError(): OmpDeviceCodeError {
  return new OmpDeviceCodeError('Login cancelled', 'cancelled');
}

// info 缺省 sleep
function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

// info 可中断 sleep（signal 取消时立即失败）
async function sleepAbortable(
  ms: number,
  signal: AbortSignal | undefined,
  sleep: (ms: number) => Promise<void>,
): Promise<void> {
  if (signal?.aborted) {
    throw cancelledError();
  }
  if (!signal) {
    await sleep(ms);
    return;
  }
  let onAbort: (() => void) | undefined;
  const abortPromise = new Promise<never>((_, reject) => {
    onAbort = () => reject(cancelledError());
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    await Promise.race([sleep(ms), abortPromise]);
  } finally {
    // info 移除监听并消费潜在取消拒绝，避免监听器累积与 unhandledRejection
    if (onAbort) {
      signal.removeEventListener('abort', onAbort);
    }
    void abortPromise.catch(() => undefined);
  }
}

// info 轮询 device code 直至完成、失败、超时或取消
export async function pollOmpDeviceCodeFlow<T>(
  options: OmpDeviceCodeFlowOptions<T>,
): Promise<T> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const deadline =
    typeof options.expiresInSeconds === 'number'
      ? now() + options.expiresInSeconds * 1000
      : Number.POSITIVE_INFINITY;
  let intervalMs = Math.max(
    MIN_INTERVAL_MS,
    Math.floor((options.intervalSeconds ?? DEFAULT_INTERVAL_SECONDS) * 1000),
  );
  let slowDownResponses = 0;

  while (now() < deadline) {
    if (options.signal?.aborted) {
      throw cancelledError();
    }
    const result = await options.poll(options.signal);
    if (options.signal?.aborted) {
      throw cancelledError();
    }
    if (result.status === 'complete') {
      return result.value;
    }
    if (result.status === 'failed') {
      throw new OmpDeviceCodeError(result.message, 'failed');
    }
    if (now() >= deadline) {
      break;
    }

    let waitMs = intervalMs;
    if (result.status === 'slow_down') {
      if (result.retryAfterMs === undefined) {
        slowDownResponses += 1;
        intervalMs = Math.max(MIN_INTERVAL_MS, intervalMs + SLOW_DOWN_INCREMENT_MS);
        waitMs = intervalMs;
      } else {
        waitMs = Math.max(intervalMs, result.retryAfterMs);
      }
    }

    const remainingMs = deadline - now();
    if (remainingMs <= 0) {
      break;
    }
    await sleepAbortable(Math.min(waitMs, remainingMs), options.signal, sleep);
  }

  throw new OmpDeviceCodeError(
    slowDownResponses > 0
      ? 'Device flow timed out after slow_down responses'
      : 'Device flow timed out',
    'timeout',
  );
}
