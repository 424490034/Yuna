/**
 * @jest-environment node
 */
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDeviceTokenStore } from '../auth/deviceTokenStore';
import { createPairingService } from '../auth/pairing';
import {
  createSlidingWindowRateLimiter,
} from '../middleware/rateLimit';
import type { SecurityConfig } from '../middleware/security';
import type { ServerConfig } from '../core/types';
import { request, startHarness } from './helpers/serverHarness';

/** 认证头 */
const AUTH = { authorization: 'Bearer secret-token' };

/** 安全配置覆盖 */
type SecurityOverrides = Partial<ServerConfig> & {
  security: SecurityConfig;
};

/**
 * 构造带安全配置的覆盖项
 * @param security 安全配置
 * @returns 覆盖项
 */
const withSecurity = (security: SecurityConfig): SecurityOverrides => ({
  security,
});

/** 构造安全配置 */
const buildSecurity = (
  patch: Partial<SecurityConfig['rateLimit']>,
): SecurityConfig => ({
  rateLimit: {
    enabled: true,
    login: { windowMs: 60000, max: 10, lockMs: 60000, maxFailures: 5 },
    pairing: { windowMs: 60000, max: 10, lockMs: 60000, maxFailures: 5 },
    mdxp: { windowMs: 60000, max: 10, lockMs: 60000, maxFailures: 5 },
    ...patch,
  },
  csrf: { enabled: true },
  publicBinding: { allowInsecure: false },
});

describe('滑动窗口限流器', () => {
  it('窗口内超限后拒绝，窗口滑出后恢复', () => {
    let now = 1000;
    const limiter = createSlidingWindowRateLimiter({
      windowMs: 1000,
      max: 2,
      lockMs: 5000,
      maxFailures: 3,
      now: () => now,
    });
    expect(limiter.attempt('a').allowed).toBe(true);
    expect(limiter.attempt('a').allowed).toBe(true);
    const limited = limiter.attempt('a');
    expect(limited.allowed).toBe(false);
    expect(limited.reason).toBe('rate');
    expect(limited.retryAfterMs).toBeGreaterThan(0);

    now = 2500;
    expect(limiter.attempt('a').allowed).toBe(true);
  });

  it('连续失败达到阈值后锁定，成功后解锁', () => {
    let now = 1000;
    const limiter = createSlidingWindowRateLimiter({
      windowMs: 60000,
      max: 100,
      lockMs: 5000,
      maxFailures: 2,
      now: () => now,
    });
    expect(limiter.recordFailure('b').allowed).toBe(true);
    expect(limiter.recordFailure('b').allowed).toBe(false);
    const locked = limiter.attempt('b');
    expect(locked.allowed).toBe(false);
    expect(locked.reason).toBe('locked');
    expect(locked.retryAfterMs).toBe(5000);

    now = 7000;
    expect(limiter.attempt('b').allowed).toBe(true);

    limiter.recordFailure('c');
    limiter.recordSuccess('c');
    limiter.recordFailure('c');
    expect(limiter.attempt('c').allowed).toBe(true);
  });

  it('键数量有上限，避免无界增长', () => {
    const limiter = createSlidingWindowRateLimiter({
      windowMs: 60000,
      max: 10,
      lockMs: 60000,
      maxFailures: 5,
      maxKeys: 3,
    });
    limiter.attempt('k1');
    limiter.attempt('k2');
    limiter.attempt('k3');
    limiter.attempt('k4');
    expect(limiter.size()).toBe(3);
  });

  it('关闭后始终放行', () => {
    const limiter = createSlidingWindowRateLimiter({
      windowMs: 1000,
      max: 1,
      lockMs: 1000,
      maxFailures: 1,
      enabled: false,
    });
    for (let index = 0; index < 20; index += 1) {
      expect(limiter.attempt('x').allowed).toBe(true);
    }
  });
});

describe('敏感入口限流与锁定', () => {
  let tempDir = '';
  let store: ReturnType<typeof createDeviceTokenStore>;
  let pairing: ReturnType<typeof createPairingService>;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-rate-limit-'));
    store = createDeviceTokenStore(path.join(tempDir, 'tokens.json'));
    store.load();
    pairing = createPairingService({ store });
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('登录入口超过阈值返回 429', async () => {
    const security = buildSecurity({
      login: { windowMs: 60000, max: 2, lockMs: 60000, maxFailures: 5 },
    });
    const harness = await startHarness(withSecurity(security));
    const body = { username: 'alice', password: 'wrong' };
    try {
      for (let index = 0; index < 2; index += 1) {
        const response = await request(harness.port, '/api/auth/ldap/login', {
          method: 'POST',
          body,
        });
        expect(response.status).toBe(404);
      }
      const limited = await request(harness.port, '/api/auth/ldap/login', {
        method: 'POST',
        body,
      });
      expect(limited.status).toBe(429);
      expect(
        (limited.body?.error as { code?: string } | undefined)?.code,
      ).toBe('RATE_LIMITED');
      expect(Number(limited.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('配对申请超过阈值返回 429', async () => {
    const security = buildSecurity({
      pairing: { windowMs: 60000, max: 2, lockMs: 60000, maxFailures: 5 },
    });
    const harness = await startHarness(withSecurity(security), {
      operatorToken: 'secret-token',
      deviceTokens: store,
      pairing,
    });
    try {
      for (let index = 0; index < 2; index += 1) {
        const response = await request(harness.port, '/api/auth/pair/request', {
          method: 'POST',
          body: { clientName: 'agent' },
        });
        expect(response.status).toBe(201);
      }
      const limited = await request(harness.port, '/api/auth/pair/request', {
        method: 'POST',
        body: { clientName: 'agent' },
      });
      expect(limited.status).toBe(429);
      expect(
        (limited.body?.error as { code?: string } | undefined)?.code,
      ).toBe('RATE_LIMITED');
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('配对轮询连续失败后进入锁定', async () => {
    const security = buildSecurity({
      pairing: { windowMs: 60000, max: 100, lockMs: 60000, maxFailures: 2 },
    });
    const harness = await startHarness(withSecurity(security), {
      operatorToken: 'secret-token',
      deviceTokens: store,
      pairing,
    });
    try {
      for (let index = 0; index < 2; index += 1) {
        const failed = await request(harness.port, '/api/auth/pair/poll', {
          method: 'POST',
          body: { requestId: 'missing-request' },
        });
        expect(failed.status).toBe(404);
      }
      const locked = await request(harness.port, '/api/auth/pair/poll', {
        method: 'POST',
        body: { requestId: 'missing-request' },
      });
      expect(locked.status).toBe(429);
      expect(
        (locked.body?.error as { code?: string } | undefined)?.code,
      ).toBe('RATE_LIMITED_LOCKED');
      expect(Number(locked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('MDXP 命令入口超过阈值返回 429', async () => {
    const security = buildSecurity({
      mdxp: { windowMs: 60000, max: 2, lockMs: 60000, maxFailures: 5 },
    });
    const harness = await startHarness(withSecurity(security), {
      operatorToken: 'secret-token',
      deviceTokens: store,
      pairing,
    });
    const body = { jsonrpc: '2.0', id: 1, method: 'system/ping', params: {} };
    try {
      for (let index = 0; index < 2; index += 1) {
        const response = await request(harness.port, '/mdxp', {
          method: 'POST',
          headers: AUTH,
          body,
        });
        expect(response.status).toBe(200);
      }
      const limited = await request(harness.port, '/mdxp', {
        method: 'POST',
        headers: AUTH,
        body,
      });
      expect(limited.status).toBe(429);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('普通任务轮询不受敏感入口限流影响', async () => {
    const harness = await startHarness();
    try {
      for (let index = 0; index < 40; index += 1) {
        const response = await request(harness.port, '/api/tasks', {
          headers: AUTH,
        });
        expect(response.status).toBe(200);
      }
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });
});
