// 远程扩展 WebSocket 升级的预认证限流

import {
  UPGRADE_GLOBAL_ATTEMPT_LIMIT,
  UPGRADE_GLOBAL_LOCKOUT_MS,
  UPGRADE_IP_ATTEMPT_LIMIT,
  UPGRADE_IP_LOCKOUT_MS,
  UPGRADE_RATE_WINDOW_MS,
} from './protocol';

/** 单次升级尝试的限流结论 */
export interface BridgeUpgradeRateLimitVerdict {
  /** 是否放行本次升级 */
  allowed: boolean;
  /** 被拒绝时建议等待的毫秒数 */
  retryAfterMs: number;
}

/** 升级限流器可调参数 */
export interface BridgeUpgradeRateLimiterOptions {
  /** 滑动窗口时长（毫秒） */
  windowMs?: number;
  /** 单个 IP 窗口内允许的尝试次数 */
  ipLimit?: number;
  /** 全局窗口内允许的尝试次数 */
  globalLimit?: number;
  /** 单个 IP 超限后的锁定时长（毫秒） */
  ipLockoutMs?: number;
  /** 全局超限后的锁定时长（毫秒） */
  globalLockoutMs?: number;
}

/** 单个 IP 的限流记录 */
interface IpRateRecord {
  /** 窗口内的尝试时间戳 */
  attempts: number[];
  /** 锁定截止时间，0 表示未锁定 */
  lockedUntil: number;
}

/** 归一化客户端地址，空值统一归入 unknown */
const normalizeRemoteAddress = (value: string | null | undefined): string => {
  const trimmed = (value ?? '').trim().toLowerCase();
  return trimmed === '' ? 'unknown' : trimmed;
};

/** 远程扩展升级预认证限流器 */
export class BridgeUpgradeRateLimiter {
  /** 滑动窗口时长 */
  private readonly windowMs: number;
  /** 单个 IP 尝试上限 */
  private readonly ipLimit: number;
  /** 全局尝试上限 */
  private readonly globalLimit: number;
  /** 单个 IP 锁定时长 */
  private readonly ipLockoutMs: number;
  /** 全局锁定时长 */
  private readonly globalLockoutMs: number;
  /** 按 IP 维护的限流记录 */
  private readonly ipRecords = new Map<string, IpRateRecord>();
  /** 全局窗口内的尝试时间戳 */
  private globalAttempts: number[] = [];
  /** 全局锁定截止时间 */
  private globalLockedUntil = 0;

  constructor(options: BridgeUpgradeRateLimiterOptions = {}) {
    this.windowMs = options.windowMs ?? UPGRADE_RATE_WINDOW_MS;
    this.ipLimit = options.ipLimit ?? UPGRADE_IP_ATTEMPT_LIMIT;
    this.globalLimit = options.globalLimit ?? UPGRADE_GLOBAL_ATTEMPT_LIMIT;
    this.ipLockoutMs = options.ipLockoutMs ?? UPGRADE_IP_LOCKOUT_MS;
    this.globalLockoutMs = options.globalLockoutMs ?? UPGRADE_GLOBAL_LOCKOUT_MS;
  }

  /**
   * 判定一次升级尝试是否放行
   * @param ip 客户端地址，通常为 socket.remoteAddress
   * @param now 当前时间戳，可注入用于测试
   * @returns 限流结论
   */
  check(
    ip: string | null | undefined,
    now: number = Date.now(),
  ): BridgeUpgradeRateLimitVerdict {
    const address = normalizeRemoteAddress(ip);
    this.prune(now);

    // 全局锁定优先拒绝所有来源
    const globalRemaining = this.globalLockedUntil - now;
    const record = this.ipRecords.get(address);
    const ipRemaining = record === undefined ? 0 : record.lockedUntil - now;
    if (globalRemaining > 0 || ipRemaining > 0) {
      return {
        allowed: false,
        retryAfterMs: Math.max(globalRemaining, ipRemaining),
      };
    }

    // 全局窗口达到上限后触发全局锁定
    if (this.globalAttempts.length >= this.globalLimit) {
      this.globalLockedUntil = now + this.globalLockoutMs;
      this.globalAttempts = [];
      return { allowed: false, retryAfterMs: this.globalLockoutMs };
    }

    // 单个 IP 窗口达到上限后触发 IP 锁定
    const attempts = record?.attempts ?? [];
    if (attempts.length >= this.ipLimit) {
      this.ipRecords.set(address, {
        attempts: [],
        lockedUntil: now + this.ipLockoutMs,
      });
      return { allowed: false, retryAfterMs: this.ipLockoutMs };
    }

    // 记录本次尝试并放行
    attempts.push(now);
    this.globalAttempts.push(now);
    this.ipRecords.set(address, {
      attempts,
      lockedUntil: record?.lockedUntil ?? 0,
    });
    return { allowed: true, retryAfterMs: 0 };
  }

  /** 清理窗口外的尝试与已过期锁定，避免记录无限增长 */
  private prune(now: number): void {
    const cutoff = now - this.windowMs;
    this.globalAttempts = this.globalAttempts.filter(
      (timestamp) => timestamp > cutoff,
    );
    for (const [address, record] of this.ipRecords) {
      record.attempts = record.attempts.filter(
        (timestamp) => timestamp > cutoff,
      );
      if (record.lockedUntil <= now) {
        record.lockedUntil = 0;
      }
      if (record.attempts.length === 0 && record.lockedUntil === 0) {
        this.ipRecords.delete(address);
      }
    }
  }
}
