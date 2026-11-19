/**
 * providerConcurrencyCore — provider 级并发配额核心（纯逻辑层）
 *
 * 语义：按 provider（可细分到模型）维度统计在途请求数；超出配额时**排队等待**而不是报错，
 * 由调用方在拿到名额后再发起远端请求，从而把并发压力挡在本进程内，避免触发服务端限流响应。
 *
 * 零 IO：只维护计数与等待队列，不发起任何网络调用；等待者支持取消，会话结束可整体释放。
 */

/** 并发配额键（按 provider 维度） */
export interface ProviderQuotaKey {
  /** provider 标识 */
  providerId: string;
  /** 可选：模型维度细分 */
  modelId?: string;
}

/** 配额决策 */
export interface QuotaDecision {
  /** 是否放行（当前是否有空位可直接占用） */
  allowed: boolean;
  /** 是否需要排队（需要排队时为 true） */
  queued: boolean;
  /** 当前占用 */
  inFlight: number;
  /** 配额上限 */
  limit: number;
  /** 排队等待者数量 */
  waiting: number;
}

/** 配额核心 */
export interface ProviderQuotaCore {
  /** 设置某键的并发上限（<=0 视为不限） */
  setLimit(key: ProviderQuotaKey, limit: number): void;
  /** 读取上限（缺省 unlimited） */
  getLimit(key: ProviderQuotaKey): number;
  /** 申请一个名额（超限则排队，返回释放函数） */
  acquire(key: ProviderQuotaKey, signal?: AbortSignal): Promise<() => void>;
  /** 决策查询（不申请） */
  inspect(key: ProviderQuotaKey): QuotaDecision;
  /** 释放全部等待（会话结束等） */
  releaseAll(): void;
}

/** 不限流的上限表示 */
const UNLIMITED = Number.POSITIVE_INFINITY;

/** 等待者 */
interface QuotaWaiter {
  /** 放行回调 */
  resolve: (release: () => void) => void;
  /** 拒绝回调 */
  reject: (error: Error) => void;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 取消监听器（移除用） */
  onAbort?: () => void;
  /** 是否已结算 */
  settled: boolean;
}

/** 配额桶（同一归一化键下的计数与等待队列） */
interface QuotaBucket {
  /** 显式上限（<=0 视为不限） */
  limit: number;
  /** 在途占用数 */
  inFlight: number;
  /** 等待队列（先进先出） */
  waiters: QuotaWaiter[];
}

/** 构造取消错误 */
function createAbortError(): Error {
  const error = new Error('配额等待已取消');
  error.name = 'AbortError';
  return error;
}

/** 构造整体释放错误 */
function createReleasedError(): Error {
  const error = new Error('配额等待已被整体释放');
  error.name = 'QuotaReleasedError';
  return error;
}

/** 归一化配额键（provider 与 model 均去空白并转小写） */
function normalizeQuotaKey(key: ProviderQuotaKey): string {
  const provider = key.providerId.trim().toLowerCase();
  const model = key.modelId?.trim().toLowerCase();
  return model ? `${provider}\u0000${model}` : provider;
}

/** 创建 provider 级并发配额核心 */
export function createProviderQuotaCore(options?: { defaultLimit?: number }): ProviderQuotaCore {
  /** 缺省上限（<=0 视为不限） */
  const defaultLimit = options?.defaultLimit ?? 0;
  /** 配额桶表 */
  const buckets = new Map<string, QuotaBucket>();
  /** 代次计数（整体释放后自增，使历史释放句柄失效） */
  let epoch = 0;

  /** 取桶（不存在时创建） */
  function ensureBucket(key: ProviderQuotaKey): QuotaBucket {
    const id = normalizeQuotaKey(key);
    const existing = buckets.get(id);
    if (existing) {
      return existing;
    }
    const created: QuotaBucket = { limit: defaultLimit, inFlight: 0, waiters: [] };
    buckets.set(id, created);
    return created;
  }

  /** 计算有效上限（<=0 视为不限） */
  function effectiveLimit(bucket: QuotaBucket): number {
    return bucket.limit > 0 ? bucket.limit : UNLIMITED;
  }

  /** 构造释放句柄（幂等 + 代次校验） */
  function makeRelease(bucket: QuotaBucket): () => void {
    const issuedEpoch = epoch;
    let released = false;
    return () => {
      if (released || issuedEpoch !== epoch) {
        return;
      }
      released = true;
      bucket.inFlight = Math.max(0, bucket.inFlight - 1);
      drain(bucket);
    };
  }

  /** 放行某个等待者（占用递增并交出释放句柄） */
  function grant(bucket: QuotaBucket, waiter: QuotaWaiter): void {
    waiter.settled = true;
    detachAbort(waiter);
    bucket.inFlight += 1;
    waiter.resolve(makeRelease(bucket));
  }

  /** 摘除取消监听 */
  function detachAbort(waiter: QuotaWaiter): void {
    if (waiter.onAbort && waiter.signal) {
      waiter.signal.removeEventListener('abort', waiter.onAbort);
    }
  }

  /** 按先进先出排空等待队列 */
  function drain(bucket: QuotaBucket): void {
    const limit = effectiveLimit(bucket);
    while (bucket.waiters.length > 0 && bucket.inFlight < limit) {
      const waiter = bucket.waiters.shift();
      if (!waiter) {
        break;
      }
      if (waiter.settled) {
        continue;
      }
      grant(bucket, waiter);
    }
  }

  /** 申请一个名额（超限时排队等待，不抛错） */
  async function acquire(key: ProviderQuotaKey, signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) {
      throw createAbortError();
    }
    const bucket = ensureBucket(key);
    if (bucket.inFlight < effectiveLimit(bucket)) {
      bucket.inFlight += 1;
      return makeRelease(bucket);
    }
    return new Promise<() => void>((resolve, reject) => {
      const waiter: QuotaWaiter = { resolve, reject, signal, settled: false };
      if (signal) {
        waiter.onAbort = () => {
          if (waiter.settled) {
            return;
          }
          waiter.settled = true;
          const index = bucket.waiters.indexOf(waiter);
          if (index >= 0) {
            bucket.waiters.splice(index, 1);
          }
          reject(createAbortError());
        };
        signal.addEventListener('abort', waiter.onAbort, { once: true });
      }
      bucket.waiters.push(waiter);
    });
  }

  /** 设置某键的并发上限 */
  function setLimit(key: ProviderQuotaKey, limit: number): void {
    const bucket = ensureBucket(key);
    bucket.limit = Number.isFinite(limit) ? Math.trunc(limit) : 0;
    drain(bucket);
  }

  /** 读取某键的上限（不限时返回正无穷） */
  function getLimit(key: ProviderQuotaKey): number {
    const bucket = buckets.get(normalizeQuotaKey(key));
    const raw = bucket ? bucket.limit : defaultLimit;
    return raw > 0 ? raw : UNLIMITED;
  }

  /** 查询配额决策（不申请名额） */
  function inspect(key: ProviderQuotaKey): QuotaDecision {
    const bucket = buckets.get(normalizeQuotaKey(key));
    const inFlight = bucket?.inFlight ?? 0;
    const waiting = bucket?.waiters.length ?? 0;
    const limit = getLimit(key);
    const allowed = inFlight < limit;
    return { allowed, queued: !allowed, inFlight, limit, waiting };
  }

  /** 释放全部等待（会话结束等）：清空队列并作废在途名额 */
  function releaseAll(): void {
    epoch += 1;
    for (const bucket of buckets.values()) {
      const pending = bucket.waiters.splice(0);
      for (const waiter of pending) {
        if (waiter.settled) {
          continue;
        }
        waiter.settled = true;
        detachAbort(waiter);
        waiter.reject(createReleasedError());
      }
      bucket.inFlight = 0;
    }
  }

  return { setLimit, getLimit, acquire, inspect, releaseAll };
}

// ─── provider 信号量（原地调整 + 无限额度跟踪 + 窄括号） ───

/** provider 信号量 */
export interface ProviderSemaphore {
  /** 当前上限（`Infinity` 表示不限但仍占槽） */
  readonly limit: number;
  /** 当前占用 */
  readonly inFlight: number;
  /** 当前排队等待数 */
  readonly waiting: number;
  /** 历史峰值占用 */
  readonly peakInFlight: number;
  /** 累计获得名额次数 */
  readonly totalAcquired: number;
  /** 累计释放名额次数 */
  readonly totalReleased: number;
  /** 累计排队取消次数 */
  readonly totalCancelled: number;
  /** 申请一个名额（支持中止） */
  acquire(signal?: AbortSignal): Promise<void>;
  /** 释放一个名额 */
  release(): void;
  /** 原地调整上限（不替换实例，避免在途名额悬空） */
  resize(limit: number): void;
}

/** 信号量内部状态 */
interface SemaphoreState {
  /** 当前上限 */
  limit: number;
  /** 当前占用 */
  inFlight: number;
  /** 历史峰值占用 */
  peakInFlight: number;
  /** 累计获得名额次数 */
  totalAcquired: number;
  /** 累计释放名额次数 */
  totalReleased: number;
  /** 累计排队取消次数 */
  totalCancelled: number;
  /** 等待者队列 */
  waiters: Array<() => void>;
}

/** 归一化上限：非有限值或 <=0 视为不限（Infinity，但仍计数） */
function normalizeSemaphoreLimit(raw: number): number {
  const value = Number.isFinite(raw) ? Math.trunc(raw) : 0;
  return value > 0 ? value : Number.POSITIVE_INFINITY;
}

/**
 * 创建 provider 信号量
 *
 * @param initialLimit 初始上限
 * @returns 信号量实例
 */
export function createProviderSemaphore(initialLimit: number): ProviderSemaphore {
  const state: SemaphoreState = {
    limit: normalizeSemaphoreLimit(initialLimit),
    inFlight: 0,
    peakInFlight: 0,
    totalAcquired: 0,
    totalReleased: 0,
    totalCancelled: 0,
    waiters: [],
  };

  /** 记录获得名额（占用 + 峰值 + 累计） */
  const recordAcquire = (): void => {
    state.inFlight += 1;
    state.totalAcquired += 1;
    if (state.inFlight > state.peakInFlight) {
      state.peakInFlight = state.inFlight;
    }
  };

  /** 有空位时唤醒等待者（FIFO） */
  const drain = (): void => {
    while (state.waiters.length > 0 && state.inFlight < state.limit) {
      const next = state.waiters.shift();
      if (next) {
        recordAcquire();
        next();
      }
    }
  };

  return {
    /** 当前上限 */
    get limit(): number {
      return state.limit;
    },
    /** 当前占用 */
    get inFlight(): number {
      return state.inFlight;
    },
    /** 当前排队等待数 */
    get waiting(): number {
      return state.waiters.length;
    },
    /** 历史峰值占用 */
    get peakInFlight(): number {
      return state.peakInFlight;
    },
    /** 累计获得名额次数 */
    get totalAcquired(): number {
      return state.totalAcquired;
    },
    /** 累计释放名额次数 */
    get totalReleased(): number {
      return state.totalReleased;
    },
    /** 累计排队取消次数 */
    get totalCancelled(): number {
      return state.totalCancelled;
    },
    /** 申请一个名额 */
    acquire(signal?: AbortSignal): Promise<void> {
      if (signal?.aborted) {
        return Promise.reject(new Error('aborted'));
      }
      if (state.inFlight < state.limit) {
        recordAcquire();
        return Promise.resolve();
      }
      return new Promise<void>((resolve, reject) => {
        let settled = false;
        /** 清理中止监听 */
        const detach = (): void => {
          if (signal) {
            signal.removeEventListener('abort', onAbort);
          }
        };
        const grant = (): void => {
          if (settled) {
            return;
          }
          settled = true;
          detach();
          resolve();
        };
        const onAbort = (): void => {
          if (settled) {
            return;
          }
          settled = true;
          state.totalCancelled += 1;
          const index = state.waiters.indexOf(grant);
          if (index >= 0) {
            state.waiters.splice(index, 1);
          }
          reject(new Error('aborted'));
        };
        state.waiters.push(grant);
        if (signal) {
          signal.addEventListener('abort', onAbort, { once: true });
        }
      });
    },
    /** 释放一个名额 */
    release(): void {
      if (state.inFlight > 0) {
        state.inFlight -= 1;
        state.totalReleased += 1;
      }
      drain();
    },
    /** 原地调整上限 */
    resize(limit: number): void {
      state.limit = normalizeSemaphoreLimit(limit);
      drain();
    },
  };
}

/** 共享信号量表（按 provider 归一化键） */
const sharedProviderSemaphores = new Map<string, ProviderSemaphore>();

/**
 * 取得（或创建）某 provider 的共享信号量，并在上限变化时原地调整
 *
 * @param providerId 厂商标识
 * @param limit 目标上限
 * @returns 共享信号量
 */
export function getProviderSemaphore(providerId: string, limit: number): ProviderSemaphore {
  const key = providerId.trim().toLowerCase();
  const existing = sharedProviderSemaphores.get(key);
  const normalized = normalizeSemaphoreLimit(limit);
  if (existing) {
    if (existing.limit !== normalized) {
      existing.resize(normalized);
    }
    return existing;
  }
  const created = createProviderSemaphore(normalized);
  sharedProviderSemaphores.set(key, created);
  return created;
}

/** provider 并发快照 */
export interface ProviderConcurrencySnapshot {
  /** 归一化 provider 标识 */
  providerId: string;
  /** 当前上限（`Infinity` 表示不限） */
  limit: number;
  /** 当前占用 */
  inFlight: number;
  /** 当前排队等待数 */
  waiting: number;
  /** 历史峰值占用 */
  peakInFlight: number;
  /** 累计获得名额次数 */
  totalAcquired: number;
  /** 累计释放名额次数 */
  totalReleased: number;
  /** 累计排队取消次数 */
  totalCancelled: number;
}

/**
 * 读取 provider 并发快照（缺省读取全部 provider）
 *
 * @param providerId 可选厂商标识
 * @returns 快照列表（按标识稳定排序）
 */
export function getProviderConcurrencySnapshots(
  providerId?: string,
): ProviderConcurrencySnapshot[] {
  const entries = providerId
    ? [[providerId.trim().toLowerCase(), sharedProviderSemaphores.get(providerId.trim().toLowerCase())] as const]
    : [...sharedProviderSemaphores.entries()];
  const snapshots: ProviderConcurrencySnapshot[] = [];
  for (const [key, semaphore] of entries) {
    if (!semaphore) {
      continue;
    }
    snapshots.push({
      providerId: key,
      limit: semaphore.limit,
      inFlight: semaphore.inFlight,
      waiting: semaphore.waiting,
      peakInFlight: semaphore.peakInFlight,
      totalAcquired: semaphore.totalAcquired,
      totalReleased: semaphore.totalReleased,
      totalCancelled: semaphore.totalCancelled,
    });
  }
  return snapshots.sort((left, right) => left.providerId.localeCompare(right.providerId));
}

/** 重置并发状态（测试用：清空共享信号量与计数） */
export function resetProviderConcurrencyStateForTest(providerId?: string): void {
  if (providerId === undefined) {
    sharedProviderSemaphores.clear();
    return;
  }
  sharedProviderSemaphores.delete(providerId.trim().toLowerCase());
}

/** 窄括号包装入参 */
export interface ProviderConcurrencyBracket<T> {
  /** 厂商标识 */
  providerId: string;
  /** 并发上限（缺省不限） */
  limit?: number;
  /** 发起请求（运行结束即释放名额） */
  run: () => Promise<T>;
  /** 运行结束后的观测回调（不阻塞名额释放，避免派生树互相等待） */
  settled?: (value: T) => Promise<unknown>;
}

/**
 * 用 provider 信号量包住一次 LLM 请求
 *
 * 名额括号只覆盖「请求发出 → 流结算」；父代理在流结束后即释放名额，
 * 避免派生树宽度超过配额时互相等待造成死锁。
 *
 * @param input 括号入参
 * @returns 请求结果
 */
export async function withProviderConcurrency<T>(
  input: ProviderConcurrencyBracket<T>,
): Promise<T> {
  if (input.limit === undefined) {
    return input.run();
  }
  const semaphore = getProviderSemaphore(input.providerId, input.limit);
  await semaphore.acquire();
  let released = false;
  /** 幂等释放 */
  const release = (): void => {
    if (released) {
      return;
    }
    released = true;
    semaphore.release();
  };
  try {
    const value = await input.run();
    // info 运行结束立即释放：窄括号只覆盖一次请求，不持有整轮/派生树生命周期
    release();
    if (input.settled) {
      // info 结算回调只做观测，失败不影响已释放的名额
      void input.settled(value).catch(() => undefined);
    }
    return value;
  } catch (error) {
    release();
    throw error;
  }
}

/** 传输层 fetch 形状 */
export type ProviderFetchLike = (
  input: string | URL | globalThis.Request,
  init?: RequestInit,
) => Promise<Response>;

/** 全局并发上限环境变量 */
export const PROVIDER_CONCURRENCY_ENV = 'YUNA_PROVIDER_MAX_CONCURRENCY';

/** 缺省 provider 并发上限（未配置环境变量时生效） */
export const DEFAULT_PROVIDER_CONCURRENCY_LIMIT = 4;

/** 设置域配置的上限（环境变量优先；0/负值表示不限） */
let configuredDefaultLimit = DEFAULT_PROVIDER_CONCURRENCY_LIMIT;

/**
 * 设置设置域 provider 并发上限（环境变量未配置时生效）
 *
 * @param limit 上限（0 或负数表示不限）
 */
export function setConfiguredProviderConcurrencyLimit(limit: number): void {
  configuredDefaultLimit =
    Number.isFinite(limit) && limit > 0 ? Math.max(1, Math.floor(limit)) : 0;
}

/**
 * 读取 provider 并发上限
 *
 * 口径：`YUNA_PROVIDER_MAX_CONCURRENCY_<VENDOR>` 优先，其次全局 `YUNA_PROVIDER_MAX_CONCURRENCY`；
 * 再次取设置域配置；都未设置、非正数或非法值均视为不限。
 *
 * @param providerId 厂商标识
 * @returns 上限（undefined 表示不限）
 */
export function readProviderConcurrencyLimit(providerId: string): number | undefined {
  const key = providerId.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const scoped = key ? process.env[`${PROVIDER_CONCURRENCY_ENV}_${key}`] : undefined;
  const raw = scoped ?? process.env[PROVIDER_CONCURRENCY_ENV];
  if (raw === undefined) {
    return configuredDefaultLimit > 0 ? configuredDefaultLimit : undefined;
  }
  const parsed = Number(raw);
  // info 显式 0/负数/非法值：按不限处理（用户显式关闭限流）
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return undefined;
  }
  return Math.max(1, Math.floor(parsed));
}

/**
 * 给 provider 的 fetch 加并发闸门
 *
 * 名额覆盖「发起请求 → 响应体消费完毕」：流式响应在 body 结束或取消时释放，
 * 避免长连接占满配额；未配置上限时原样返回，零行为变化。
 *
 * @param providerId 厂商标识
 * @param baseFetch 原始 fetch
 * @param limitOverride 显式上限（缺省读环境变量）
 * @returns 包装后的 fetch
 */
export function withProviderConcurrencyFetch(
  providerId: string,
  baseFetch: ProviderFetchLike,
  limitOverride?: number,
): ProviderFetchLike {
  const limit = limitOverride ?? readProviderConcurrencyLimit(providerId);
  if (!limit) {
    return baseFetch;
  }
  const semaphore = getProviderSemaphore(providerId, limit);
  return async (input, init) => {
    // info 排队期可取消：透传请求中止信号
    await semaphore.acquire(init?.signal ?? undefined);
    let released = false;
    /** 幂等释放 */
    const release = (): void => {
      if (released) return;
      released = true;
      semaphore.release();
    };
    try {
      const response = await baseFetch(input, init);
      if (!response.body) {
        release();
        return response;
      }
      // info 透传字节并在流结束/取消时释放名额
      const reader = response.body.getReader();
      const limitedBody = new ReadableStream<Uint8Array>({
        pull: async (controller) => {
          try {
            const { done, value } = await reader.read();
            if (done) {
              release();
              controller.close();
              return;
            }
            controller.enqueue(value);
          } catch (error) {
            release();
            controller.error(error);
          }
        },
        cancel: async (reason) => {
          release();
          await reader.cancel(reason);
        },
      });
      return new Response(limitedBody, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } catch (error) {
      release();
      throw error;
    }
  };
}
