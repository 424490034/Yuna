// 操作员创建的一次性配对码管理

import {
  formatPairingCode,
  generatePairingCode,
  normalizePairingCode,
  randomBytes,
} from '../../shared/secureBridge';
import {
  MAX_PENDING_PAIRING_CODES,
  PAIRING_CODE_MAX_ATTEMPTS,
  PAIRING_CODE_TTL_MS,
  PAIRING_FAILURE_LIMIT,
  PAIRING_FAILURE_WINDOW_MS,
  PAIRING_LOCKOUT_MS,
} from './protocol';

/** 待使用配对码记录 */
interface PendingEntry {
  /** 归一化后的八位配对码 */
  code: string;
  /** 过期时间 */
  expiresAt: number;
  /** 剩余尝试次数 */
  attemptsRemaining: number;
  /** 当前占用该配对码的会话 */
  claimedBy: string | null;
}

/** 创建配对码结果 */
export type PairingCodeCreateResult =
  | {
      ok: true;
      code: string;
      formattedCode: string;
      expiresAt: number;
      ttlSeconds: number;
    }
  | { ok: false; reason: 'busy' };

/** 占用配对码结果 */
export type PairingCodeBeginResult =
  | { ok: true; code: string; attemptsRemaining: number }
  | {
      ok: false;
      reason: 'unknown' | 'expired' | 'busy' | 'locked';
    };

/** 配对码服务选项 */
export interface PairingCodeServiceOptions {
  /** 注入时钟 */
  now?: () => number;
  /** 注入随机源 */
  random?: (length: number) => Uint8Array;
}

/** 一次性配对码服务 */
export class PairingCodeService {
  private readonly now: () => number;
  private readonly random: (length: number) => Uint8Array;
  private readonly pending = new Map<string, PendingEntry>();
  private failureTimes: number[] = [];
  private lockedUntil = 0;

  constructor(options: PairingCodeServiceOptions = {}) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? randomBytes;
  }

  /** 操作员创建配对码，最多同时存在三个 */
  create(): PairingCodeCreateResult {
    const current = this.now();
    this.sweep(current);
    if (this.pending.size >= MAX_PENDING_PAIRING_CODES) {
      return { ok: false, reason: 'busy' };
    }
    const code = this.generateUniqueCode();
    const expiresAt = current + PAIRING_CODE_TTL_MS;
    this.pending.set(code, {
      code,
      expiresAt,
      attemptsRemaining: PAIRING_CODE_MAX_ATTEMPTS,
      claimedBy: null,
    });
    return {
      ok: true,
      code,
      formattedCode: formatPairingCode(code),
      expiresAt,
      ttlSeconds: Math.floor(PAIRING_CODE_TTL_MS / 1000),
    };
  }

  /** 会话尝试占用配对码，成功后保持占用直到消费或释放 */
  begin(rawCode: string, claimId: string): PairingCodeBeginResult {
    const current = this.now();
    this.sweep(current);
    if (this.lockedUntil > current) {
      return { ok: false, reason: 'locked' };
    }
    const code = normalizePairingCode(rawCode);
    if (code === null) {
      this.recordGlobalFailure(current);
      return { ok: false, reason: 'unknown' };
    }
    const entry = this.pending.get(code);
    if (!entry) {
      this.recordGlobalFailure(current);
      return { ok: false, reason: 'unknown' };
    }
    if (entry.expiresAt <= current) {
      this.pending.delete(code);
      return { ok: false, reason: 'expired' };
    }
    if (entry.claimedBy !== null && entry.claimedBy !== claimId) {
      return { ok: false, reason: 'busy' };
    }
    entry.claimedBy = claimId;
    return {
      ok: true,
      code,
      attemptsRemaining: entry.attemptsRemaining,
    };
  }

  /** 记录一次确认失败并返回剩余次数 */
  claim(claimId: string): PairingCodeBeginResult {
    const current = this.now();
    this.sweep(current);
    if (this.lockedUntil > current) {
      return { ok: false, reason: 'locked' };
    }
    const entry = [...this.pending.values()].find(
      (item) =>
        item.expiresAt > current &&
        (item.claimedBy === null || item.claimedBy === claimId),
    );
    if (!entry) {
      this.recordGlobalFailure(current);
      return { ok: false, reason: 'unknown' };
    }
    entry.claimedBy = claimId;
    return {
      ok: true,
      code: entry.code,
      attemptsRemaining: entry.attemptsRemaining,
    };
  }

  recordAttemptFailure(code: string, claimId: string): number | null {
    const current = this.now();
    const entry = this.pending.get(code);
    if (!entry || entry.claimedBy !== claimId) {
      return null;
    }
    entry.attemptsRemaining -= 1;
    this.recordGlobalFailure(current);
    if (entry.attemptsRemaining <= 0) {
      this.pending.delete(code);
      return 0;
    }
    return entry.attemptsRemaining;
  }

  /** 配对成功后消费配对码 */
  consume(code: string, claimId: string): boolean {
    const entry = this.pending.get(code);
    if (!entry || entry.claimedBy !== claimId) {
      return false;
    }
    this.pending.delete(code);
    this.markSuccess();
    return true;
  }

  /** 会话结束时释放占用，但保留配对码直到过期 */
  release(code: string, claimId: string): void {
    const entry = this.pending.get(code);
    if (entry && entry.claimedBy === claimId) {
      entry.claimedBy = null;
    }
  }

  /** 当前待使用配对码数量 */
  pendingCount(): number {
    this.sweep(this.now());
    return this.pending.size;
  }

  /** 全局锁定剩余时间 */
  lockoutRemainingMs(): number {
    return Math.max(0, this.lockedUntil - this.now());
  }

  /** 生成当前不重复的配对码 */
  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 32; attempt += 1) {
      const code = generatePairingCode(this.random(5));
      if (!this.pending.has(code)) {
        return code;
      }
    }
    throw new Error('无法生成唯一配对码');
  }

  /** 记录全局失败并触发锁定 */
  private recordGlobalFailure(current: number): void {
    const cutoff = current - PAIRING_FAILURE_WINDOW_MS;
    this.failureTimes = this.failureTimes.filter((value) => value > cutoff);
    this.failureTimes.push(current);
    if (this.failureTimes.length >= PAIRING_FAILURE_LIMIT) {
      this.lockedUntil = current + PAIRING_LOCKOUT_MS;
      this.failureTimes = [];
    }
  }

  /** 配对成功重置全局失败计数 */
  private markSuccess(): void {
    this.failureTimes = [];
    this.lockedUntil = 0;
  }

  /** 清理过期配对码 */
  private sweep(current: number): void {
    for (const [code, entry] of this.pending) {
      if (entry.expiresAt <= current) {
        this.pending.delete(code);
      }
    }
  }
}
