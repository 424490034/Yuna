/**
 * guest 密钥预载核心：进房前预取房间密钥，带超时、去重、取消与错误分类。
 * 仅缓存派生后的密钥材料，不做任何明文日志或响应输出。
 */
import { createHash } from 'node:crypto';

/** 预取成功的房间密钥材料 */
export interface GuestKeyMaterial {
  key: Buffer;
  salt?: string;
  verifier?: string;
}
/** 探针错误分类 */
export type GuestKeyProbeErrorCode =
  | 'invalid-passphrase'
  | 'relay-invalid'
  | 'relay-unreachable'
  | 'unavailable'
  | 'unexpected';

/** 预载结果错误分类（含超时与取消） */
export type GuestKeyPreloadErrorCode = GuestKeyProbeErrorCode | 'timeout' | 'cancelled';

/** 预载请求入参 */
export interface GuestKeyPreloadInput {
  roomId: string;
  relayUrl: string;
  relayToken?: string;
  passphrase: string;
}

/** 预载探针错误 */
export class GuestKeyProbeError extends Error {
  /** 错误分类 */
  readonly code: GuestKeyProbeErrorCode;

  constructor(code: GuestKeyProbeErrorCode, message: string) {
    super(message);
    this.name = 'GuestKeyProbeError';
    this.code = code;
  }
}

/** 预取探针 */
export interface GuestKeyProbe {
  promise: Promise<GuestKeyMaterial>;
  cancel: () => void;
}

/** 探针工厂 */
export type GuestKeyProbeFactory = (input: GuestKeyPreloadInput) => GuestKeyProbe;

/** 预载结果 */
export type GuestKeyPreloadResult =
  | { ok: true; status: 'ready'; cached: boolean }
  | { ok: false; status: 'failed'; code: GuestKeyPreloadErrorCode; message: string };

/** 注入式定时器，便于确定性测试 */
export interface GuestKeyPreloadTimers {
  setTimeout: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  clearTimeout: (handle: ReturnType<typeof setTimeout>) => void;
}

/** 默认缓存有效期（5 分钟） */
export const GUEST_KEY_PRELOAD_TTL_MS = 5 * 60 * 1000;

/** 默认预取超时（10 秒） */
export const GUEST_KEY_PRELOAD_TIMEOUT_MS = 10_000;

/** 默认定时器 */
const DEFAULT_TIMERS: GuestKeyPreloadTimers = {
  setTimeout: (callback, delayMs) => {
    const timer = setTimeout(callback, delayMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    return timer;
  },
  clearTimeout: handle => {
    clearTimeout(handle);
  },
};

/** 进行中的预取条目 */
interface InFlightEntry {
  promise: Promise<GuestKeyPreloadResult>;
  settle: (result: GuestKeyPreloadResult) => void;
  cancelProbe: () => void;
}

/** 缓存条目 */
interface CacheEntry {
  material: GuestKeyMaterial;
  expiresAt: number;
}

/** 构造失败结果 */
export function guestKeyPreloadFailed(
  code: GuestKeyPreloadErrorCode,
  message: string,
): GuestKeyPreloadResult {
  return { ok: false, status: 'failed', code, message };
}

/** 构造成功结果 */
export function guestKeyPreloadReady(cached: boolean): GuestKeyPreloadResult {
  return { ok: true, status: 'ready', cached };
}
/** guest 密钥预载服务 */
export class GuestKeyPreloadService {
  private readonly probeFactory: GuestKeyProbeFactory;
  private readonly now: () => number;
  private readonly timers: GuestKeyPreloadTimers;
  private readonly ttlMs: number;
  private readonly timeoutMs: number;
  private readonly inFlight = new Map<string, InFlightEntry>();
  private readonly cache = new Map<string, CacheEntry>();
  constructor(options: {
    probeFactory: GuestKeyProbeFactory;
    now?: () => number;
    timers?: GuestKeyPreloadTimers;
    ttlMs?: number;
    timeoutMs?: number;
  }) {
    this.probeFactory = options.probeFactory;
    this.now = options.now ?? (() => Date.now());
    this.timers = options.timers ?? DEFAULT_TIMERS;
    this.ttlMs = options.ttlMs ?? GUEST_KEY_PRELOAD_TTL_MS;
    this.timeoutMs = options.timeoutMs ?? GUEST_KEY_PRELOAD_TIMEOUT_MS;
  }

  /** 预取密钥；相同凭证的并发请求复用同一 Promise */
  preload(input: GuestKeyPreloadInput): Promise<GuestKeyPreloadResult> {
    if (!input.roomId.trim() || !input.relayUrl.trim()) {
      return Promise.resolve(guestKeyPreloadFailed('relay-invalid', '缺少房间或 relay 地址'));
    }
    const passphrase = input.passphrase.trim();
    if (!passphrase) {
      return Promise.resolve(guestKeyPreloadReady(false));
    }
    const key = this.cacheKey(input, passphrase);
    if (this.readCache(key)) {
      return Promise.resolve(guestKeyPreloadReady(true));
    }
    const existing = this.inFlight.get(key);
    if (existing) {
      return existing.promise;
    }
    let resolveResult: (result: GuestKeyPreloadResult) => void = () => undefined;
    const promise = new Promise<GuestKeyPreloadResult>(resolve => {
      resolveResult = resolve;
    });
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const settle = (result: GuestKeyPreloadResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== null) {
        this.timers.clearTimeout(timer);
        timer = null;
      }
      this.inFlight.delete(key);
      resolveResult(result);
    };
    const probe = this.probeFactory({ ...input, passphrase });
    timer = this.timers.setTimeout(() => {
      probe.cancel();
      settle(guestKeyPreloadFailed('timeout', '预取协作密钥超时'));
    }, this.timeoutMs);
    this.inFlight.set(key, { promise, settle, cancelProbe: () => probe.cancel() });
    probe.promise.then(
      material => {
        this.cache.set(key, { material, expiresAt: this.now() + this.ttlMs });
        settle(guestKeyPreloadReady(false));
      },
      error => settle(this.toFailure(error)),
    );
    return promise;
  }

  /** 取消进行中的预取；返回是否确有请求被取消 */
  cancel(input: GuestKeyPreloadInput): boolean {
    const passphrase = input.passphrase.trim();
    if (!passphrase) {
      return false;
    }
    const entry = this.inFlight.get(this.cacheKey(input, passphrase));
    if (!entry) {
      return false;
    }
    entry.cancelProbe();
    entry.settle(guestKeyPreloadFailed('cancelled', '已取消预取协作密钥'));
    return true;
  }

  /** 取出并消费缓存密钥，供进房会话复用 */
  take(input: GuestKeyPreloadInput): GuestKeyMaterial | null {
    const passphrase = input.passphrase.trim();
    if (!passphrase) {
      return null;
    }
    const key = this.cacheKey(input, passphrase);
    const cached = this.readCache(key);
    if (!cached) {
      return null;
    }
    this.cache.delete(key);
    return cached.material;
  }

  /** 清理全部进行中请求与缓存 */
  dispose(): void {
    for (const [key, entry] of [...this.inFlight]) {
      entry.cancelProbe();
      entry.settle(guestKeyPreloadFailed('cancelled', '预取服务已关闭'));
      this.inFlight.delete(key);
    }
    this.cache.clear();
  }

  /** 读取未过期缓存，顺带清理过期项 */
  private readCache(key: string): CacheEntry | null {
    const entry = this.cache.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt <= this.now()) {
      this.cache.delete(key);
      return null;
    }
    return entry;
  }

  /** 由凭证生成缓存键（不保留明文） */
  private cacheKey(input: GuestKeyPreloadInput, passphrase: string): string {
    const material = `${input.relayUrl.trim()}\n${input.relayToken?.trim() ?? ''}\n${input.roomId.trim()}\n${passphrase}`;
    return createHash('sha256').update(material).digest('hex');
  }

  /** 将任意异常归类为预载失败 */
  private toFailure(error: unknown): GuestKeyPreloadResult {
    if (error instanceof GuestKeyProbeError) {
      return guestKeyPreloadFailed(error.code, error.message);
    }
    const message = error instanceof Error ? error.message : String(error);
    return guestKeyPreloadFailed('unexpected', message);
  }
}
