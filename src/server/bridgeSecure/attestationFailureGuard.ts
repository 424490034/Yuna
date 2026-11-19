// attestation 校验失败的窗口计数与来源锁定

/** 失败计数记录 */
interface FailureRecord {
  /** 窗口内失败时间戳 */
  failures: number[];
  /** 锁定截止时间 */
  lockedUntil: number;
}

/** attestation 失败限流器 */
export class AttestationFailureGuard {
  /** 按来源统计的失败记录 */
  private readonly records = new Map<string, FailureRecord>();

  constructor(
    private readonly windowMs: number,
    private readonly limit: number,
    private readonly lockoutMs: number,
  ) {}

  /** 判断来源是否处于锁定 */
  isLocked(origin: string, now: number): boolean {
    const record = this.records.get(origin);
    return record !== undefined && record.lockedUntil > now;
  }

  /** 记录一次失败，达到上限时锁定来源 */
  record(origin: string, now: number): void {
    const record = this.records.get(origin) ?? {
      failures: [],
      lockedUntil: 0,
    };
    record.failures.push(now);
    if (record.failures.length >= this.limit) {
      record.failures = [];
      record.lockedUntil = now + this.lockoutMs;
    }
    this.records.set(origin, record);
  }

  /** 成功后清除来源失败记录 */
  reset(origin: string): void {
    this.records.delete(origin);
  }

  /** 当前被锁定的来源数量 */
  lockedOrigins(now: number): number {
    let count = 0;
    for (const record of this.records.values()) {
      if (record.lockedUntil > now) {
        count += 1;
      }
    }
    return count;
  }

  /** 清理窗口外的失败与已过期锁定 */
  sweep(now: number): void {
    const cutoff = now - this.windowMs;
    for (const [origin, record] of this.records) {
      record.failures = record.failures.filter((at) => at > cutoff);
      if (record.lockedUntil <= now) {
        record.lockedUntil = 0;
      }
      if (record.failures.length === 0 && record.lockedUntil === 0) {
        this.records.delete(origin);
      }
    }
  }
}
