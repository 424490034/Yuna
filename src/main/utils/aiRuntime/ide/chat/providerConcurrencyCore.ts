/**
 * providerConcurrencyCore — provider 级并发配额核心（纯逻辑层）
 *
 * 语义：按 provider（可细分到模型）维度统计在途请求数；超出配额时**排队等待**而不是报错，
 * 由调用方在拿到名额后再发起上游请求，从而把并发压力挡在本进程内，避免触发上游限流响应。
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
