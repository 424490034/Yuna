/**
 * @jest-environment node
 */

import {
  UPGRADE_GLOBAL_LOCKOUT_MS,
  UPGRADE_IP_ATTEMPT_LIMIT,
  UPGRADE_IP_LOCKOUT_MS,
} from '../protocol';
import { BridgeUpgradeRateLimiter } from '../upgradeRateLimiter';
import type { BridgeUpgradeRateLimiterOptions } from '../upgradeRateLimiter';

/** 测试基准时间，完全由入参驱动，不依赖真实时钟 */
const BASE_TIME = 1_000_000;

/** 构造测试用限流器，默认缩短滑动窗口 */
const createLimiter = (
  options: BridgeUpgradeRateLimiterOptions = {},
): BridgeUpgradeRateLimiter =>
  new BridgeUpgradeRateLimiter({ windowMs: 1000, ...options });

describe('升级预认证限流', () => {
  it('单 IP 达到上限前放行，超限后按锁定时长拒绝', () => {
    const limiter = new BridgeUpgradeRateLimiter();
    for (let index = 0; index < UPGRADE_IP_ATTEMPT_LIMIT; index += 1) {
      expect(limiter.check('203.0.113.7', BASE_TIME)).toEqual({
        allowed: true,
        retryAfterMs: 0,
      });
    }
    expect(limiter.check('203.0.113.7', BASE_TIME)).toEqual({
      allowed: false,
      retryAfterMs: UPGRADE_IP_LOCKOUT_MS,
    });
    expect(
      limiter.check('203.0.113.7', BASE_TIME + UPGRADE_IP_LOCKOUT_MS - 1),
    ).toEqual({ allowed: false, retryAfterMs: 1 });
    expect(
      limiter.check('203.0.113.7', BASE_TIME + UPGRADE_IP_LOCKOUT_MS),
    ).toEqual({ allowed: true, retryAfterMs: 0 });
  });

  it('不同 IP 的配额互不影响', () => {
    const limiter = createLimiter({ ipLimit: 2 });
    expect(limiter.check('198.51.100.1', BASE_TIME).allowed).toBe(true);
    expect(limiter.check('198.51.100.1', BASE_TIME).allowed).toBe(true);
    expect(limiter.check('198.51.100.1', BASE_TIME).allowed).toBe(false);
    expect(limiter.check('198.51.100.2', BASE_TIME).allowed).toBe(true);
    expect(limiter.check('198.51.100.2', BASE_TIME).allowed).toBe(true);
  });

  it('全局上限生效并锁定所有来源', () => {
    const limiter = createLimiter({ ipLimit: 5, globalLimit: 3 });
    expect(limiter.check('192.0.2.1', BASE_TIME).allowed).toBe(true);
    expect(limiter.check('192.0.2.2', BASE_TIME).allowed).toBe(true);
    expect(limiter.check('192.0.2.3', BASE_TIME).allowed).toBe(true);
    expect(limiter.check('192.0.2.4', BASE_TIME)).toEqual({
      allowed: false,
      retryAfterMs: UPGRADE_GLOBAL_LOCKOUT_MS,
    });
    expect(limiter.check('192.0.2.1', BASE_TIME + 1)).toEqual({
      allowed: false,
      retryAfterMs: UPGRADE_GLOBAL_LOCKOUT_MS - 1,
    });
    expect(
      limiter.check('192.0.2.5', BASE_TIME + UPGRADE_GLOBAL_LOCKOUT_MS),
    ).toEqual({ allowed: true, retryAfterMs: 0 });
  });

  it('滑动窗口过期后恢复放行', () => {
    const limiter = createLimiter({ ipLimit: 2, windowMs: 1000 });
    expect(limiter.check('203.0.113.9', BASE_TIME).allowed).toBe(true);
    expect(limiter.check('203.0.113.9', BASE_TIME + 600).allowed).toBe(true);
    // 最早一条尝试滑出窗口后重新放行
    expect(limiter.check('203.0.113.9', BASE_TIME + 1100).allowed).toBe(true);
  });

  it('空值与大小写归一化到同一记录', () => {
    const emptyLimiter = createLimiter({ ipLimit: 2 });
    expect(emptyLimiter.check('', BASE_TIME).allowed).toBe(true);
    expect(emptyLimiter.check('   ', BASE_TIME).allowed).toBe(true);
    expect(emptyLimiter.check(null, BASE_TIME).allowed).toBe(false);
    expect(emptyLimiter.check('unknown', BASE_TIME).allowed).toBe(false);

    const ipv6Limiter = createLimiter({ ipLimit: 2 });
    expect(ipv6Limiter.check('FE80::1', BASE_TIME).allowed).toBe(true);
    expect(ipv6Limiter.check('fe80::1', BASE_TIME).allowed).toBe(true);
    expect(ipv6Limiter.check(' fe80::1 ', BASE_TIME).allowed).toBe(false);
  });
});
