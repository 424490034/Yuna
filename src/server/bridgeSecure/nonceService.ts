// 配对 nonce 的签发与一次性消费

import { randomBytes, toBase64Url } from '../../shared/secureBridge';
import {
  MAX_OUTSTANDING_NONCES,
  NONCE_BYTES,
  NONCE_TTL_MS,
} from './protocol';

/** nonce 服务选项 */
export interface NonceServiceOptions {
  /** 注入时钟 */
  now?: () => number;
  /** 注入随机源 */
  random?: (length: number) => Uint8Array;
  /** 有效期 */
  ttlMs?: number;
  /** 最大未消费数量 */
  maxOutstanding?: number;
}

/** nonce 签发结果 */
export type NonceIssueResult =
  | { ok: true; nonce: string; ttlSeconds: number }
  | { ok: false; reason: 'limited' };

/** 配对 nonce 服务 */
export class NonceService {
  private readonly now: () => number;
  private readonly random: (length: number) => Uint8Array;
  private readonly ttlMs: number;
  private readonly maxOutstanding: number;
  private readonly expiries = new Map<string, number>();

  constructor(options: NonceServiceOptions = {}) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? randomBytes;
    this.ttlMs = options.ttlMs ?? NONCE_TTL_MS;
    this.maxOutstanding = options.maxOutstanding ?? MAX_OUTSTANDING_NONCES;
  }

  /** 签发一次性 nonce，达到上限时拒绝 */
  issue(): NonceIssueResult {
    const current = this.now();
    this.sweep(current);
    if (this.expiries.size >= this.maxOutstanding) {
      return { ok: false, reason: 'limited' };
    }
    const nonce = toBase64Url(this.random(NONCE_BYTES));
    this.expiries.set(nonce, current + this.ttlMs);
    return { ok: true, nonce, ttlSeconds: Math.floor(this.ttlMs / 1000) };
  }

  /** 一次性消费 nonce，重复或过期均返回失败 */
  consume(nonce: string): boolean {
    const expiresAt = this.expiries.get(nonce);
    if (expiresAt === undefined) {
      return false;
    }
    this.expiries.delete(nonce);
    return expiresAt > this.now();
  }

  /** 当前未消费数量 */
  outstanding(): number {
    this.sweep(this.now());
    return this.expiries.size;
  }

  /** 清理过期的 nonce */
  private sweep(current: number): void {
    for (const [nonce, expiresAt] of this.expiries) {
      if (expiresAt <= current) {
        this.expiries.delete(nonce);
      }
    }
  }
}
