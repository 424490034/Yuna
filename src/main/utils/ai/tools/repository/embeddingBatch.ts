// info 嵌入批处理工具：按 token 预算分批 + 有界并发执行
// info 用于索引阶段把大量分块合并成少量嵌入请求，降低往返次数与单请求体积

// info 单批 token 预算与条数上限
export interface EmbeddingBatchOptions {
  maxBatchTokens: number;
  maxBatchItems: number;
}

// info 单个中文字符的 token 预估权重（与分块估算口径接近）
const CJK_TOKEN_WEIGHT = 1.5;

// info 非中文字符的 token 预估权重（约 4 字符 1 token）
const OTHER_TOKEN_WEIGHT = 0.25;

// info 中文字符正则
const CJK_CHAR_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g;

// info 预估文本 token 数：中文按 1.5、其余按 0.25 加权后向上取整
export function estimateEmbeddingTokens(text: string): number {
  // info 统计中文字符数量
  const cjkCount = text.match(CJK_CHAR_REGEX)?.length ?? 0;
  // info 统计非中文字符数量
  const otherCount = Math.max(0, text.length - cjkCount);
  // info 加权求和并至少返回 1，避免空串产生 0 预算导致批失效
  return Math.max(1, Math.ceil(cjkCount * CJK_TOKEN_WEIGHT + otherCount * OTHER_TOKEN_WEIGHT));
}

// info 按 token 预算与条数上限把文本索引切分成批次
// info 单条文本自身超预算时独占一批，避免无限拆分破坏分块语义
export function planEmbeddingBatches(
  texts: readonly string[],
  options: EmbeddingBatchOptions,
): number[][] {
  // info 累计 token 上限（防御非法配置）
  const maxBatchTokens = Math.max(1, Math.floor(options.maxBatchTokens));
  // info 单批条数上限（防御非法配置）
  const maxBatchItems = Math.max(1, Math.floor(options.maxBatchItems));

  // info 产出批次（每批存文本索引）
  const batches: number[][] = [];
  // info 当前批索引集合
  let current: number[] = [];
  // info 当前批累计 token
  let currentTokens = 0;

  for (let index = 0; index < texts.length; index++) {
    // info 当前文本的预估 token（至少 1）
    const tokenCount = estimateEmbeddingTokens(texts[index]);
    // info 加入后会超出 token 预算
    const exceedsTokens = current.length > 0 && currentTokens + tokenCount > maxBatchTokens;
    // info 当前批已达条数上限
    const exceedsItems = current.length >= maxBatchItems;

    if (exceedsTokens || exceedsItems) {
      batches.push(current);
      current = [];
      currentTokens = 0;
    }

    current.push(index);
    currentTokens += tokenCount;
  }

  if (current.length > 0) {
    batches.push(current);
  }

  return batches;
}

// info 有界并发执行：最多 concurrency 个 worker 同时消费 items
// info worker 抛出的异常会向上传递，由调用方决定容错粒度
export async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  // info 并发度至少为 1
  const limit = Math.max(1, Math.floor(concurrency));
  // info 共享游标，避免提前切片复制
  let cursor = 0;

  // info 启动与并发度一致的 worker 池
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      // info 领取下一个任务索引并推进游标
      const index = cursor;
      cursor += 1;
      await worker(items[index]);
    }
  });

  await Promise.all(workers);
}

// info 重试策略：次数、基础退避、退避上限与抖动比例
export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitterRatio: number;
}

// info 重试执行选项
export interface RetryRunOptions {
  policy?: Partial<RetryPolicy>;
  signal?: AbortSignal;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

// info 默认嵌入重试策略：最多 3 次，250ms 起退避，抖动 ±30%
export const DEFAULT_EMBEDDING_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 250,
  maxDelayMs: 2000,
  jitterRatio: 0.3,
};

// info 收敛重试配置，防御非法值导致死循环或负延迟
export function resolveRetryPolicy(overrides?: Partial<RetryPolicy>): RetryPolicy {
  const maxAttempts = Math.max(
    1,
    Math.floor(overrides?.maxAttempts ?? DEFAULT_EMBEDDING_RETRY_POLICY.maxAttempts),
  );
  const baseDelayMs = Math.max(
    0,
    Math.floor(overrides?.baseDelayMs ?? DEFAULT_EMBEDDING_RETRY_POLICY.baseDelayMs),
  );
  const maxDelayMs = Math.max(
    baseDelayMs,
    Math.floor(overrides?.maxDelayMs ?? DEFAULT_EMBEDDING_RETRY_POLICY.maxDelayMs),
  );
  const jitterRatio = Math.min(
    1,
    Math.max(0, overrides?.jitterRatio ?? DEFAULT_EMBEDDING_RETRY_POLICY.jitterRatio),
  );
  return { maxAttempts, baseDelayMs, maxDelayMs, jitterRatio };
}

// info 计算第 attempt 次失败后的退避时长：指数增长、上限截断、按比例抖动
export function computeRetryDelayMs(
  attempt: number,
  policy: RetryPolicy,
  random: () => number = Math.random,
): number {
  // info 尝试序号至少为 1
  const normalizedAttempt = Math.max(1, Math.floor(attempt));
  const rawDelay = Math.min(
    policy.maxDelayMs,
    policy.baseDelayMs * 2 ** (normalizedAttempt - 1),
  );
  if (rawDelay <= 0) {
    return 0;
  }

  // info 抖动系数落在 [1 - ratio, 1 + ratio]
  const jitterRatio = Math.min(1, Math.max(0, policy.jitterRatio));
  const randomValue = Math.min(1, Math.max(0, random()));
  const factor = 1 - jitterRatio + randomValue * 2 * jitterRatio;
  return Math.max(0, Math.min(policy.maxDelayMs, Math.round(rawDelay * factor)));
}

// info 构造取消错误，统一 name 便于上层识别并停止重试
function createAbortError(): Error {
  const error = new Error('操作已取消');
  error.name = 'AbortError';
  return error;
}

// info 判断错误是否为取消
export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

// info 构造超时错误
function createTimeoutError(timeoutMs: number): Error {
  return new Error(`重试操作超时（${timeoutMs}ms）`);
}

// info 已取消信号直接拒绝，避免发起无意义请求
function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

// info 允许进程退出，不因休眠/超时定时器挂起
function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  const candidate = timer as unknown as { unref?: () => void };
  candidate.unref?.();
}

// info 默认休眠实现
function defaultSleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    unrefTimer(timer);
  });
}

// info 可被取消的休眠：取消时立即退出等待
async function sleepWithAbort(
  ms: number,
  signal: AbortSignal | undefined,
  sleepImpl: (ms: number) => Promise<void>,
): Promise<void> {
  if (ms <= 0) {
    return;
  }
  if (!signal) {
    await sleepImpl(ms);
    return;
  }
  if (signal.aborted) {
    throw createAbortError();
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    sleepImpl(ms).then(
      () => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve();
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

// info 执行单次尝试：支持外部取消与单次超时，任一触发即结束等待
async function runAttempt<T>(
  task: (attempt: number, signal: AbortSignal) => Promise<T>,
  attempt: number,
  options: RetryRunOptions,
): Promise<T> {
  throwIfAborted(options.signal);

  const attemptController = new AbortController();
  const externalSignal = options.signal;
  const linkAbort = (): void => attemptController.abort();
  externalSignal?.addEventListener('abort', linkAbort, { once: true });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let detachAbort: (() => void) | undefined;

  try {
    const contestants: Array<Promise<T>> = [task(attempt, attemptController.signal)];

    const timeoutMs = options.timeoutMs ?? 0;
    if (timeoutMs > 0) {
      contestants.push(
        new Promise<T>((_resolve, reject) => {
          timer = setTimeout(() => {
            attemptController.abort();
            reject(createTimeoutError(timeoutMs));
          }, timeoutMs);
          unrefTimer(timer);
        }),
      );
    }

    if (externalSignal) {
      contestants.push(
        new Promise<T>((_resolve, reject) => {
          if (externalSignal.aborted) {
            reject(createAbortError());
            return;
          }
          const onAbort = (): void => reject(createAbortError());
          externalSignal.addEventListener('abort', onAbort, { once: true });
          detachAbort = () => externalSignal.removeEventListener('abort', onAbort);
        }),
      );
    }

    return await Promise.race(contestants);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
    detachAbort?.();
    externalSignal?.removeEventListener('abort', linkAbort);
  }
}

// info 带重试执行：指数退避 + 抖动 + 上限，取消/超时立即退出
export async function runWithRetry<T>(
  task: (attempt: number, signal: AbortSignal) => Promise<T>,
  options: RetryRunOptions = {},
): Promise<T> {
  const policy = resolveRetryPolicy(options.policy);
  const random = options.random ?? Math.random;
  const sleepImpl = options.sleep ?? defaultSleep;

  let lastError: unknown;
  for (let attempt = 1; attempt <= policy.maxAttempts; attempt++) {
    throwIfAborted(options.signal);
    try {
      return await runAttempt(task, attempt, options);
    } catch (error) {
      lastError = error;
      // info 外部取消不重试；单次超时按普通失败处理
      if (options.signal?.aborted) {
        throw isAbortError(error) ? error : createAbortError();
      }
      if (attempt >= policy.maxAttempts) {
        throw error;
      }
      const delay = computeRetryDelayMs(attempt, policy, random);
      await sleepWithAbort(delay, options.signal, sleepImpl);
    }
  }

  throw lastError ?? new Error('重试失败');
}
