/**
 * autoRetryGateCore 测试。
 * 覆盖：重放安全门四条否决路径、预算边界、退避倍增/封顶/抖动区间。
 */
import { classifyProviderFailure } from '../../session/providerRefusalCore';
import {
  AUTO_RETRY_BACKOFF_CEILING_MS,
  AUTO_RETRY_BASE_DELAY_MS,
  computeTurnAutoRetryDelayMs,
  describeAutoRetryReason,
  IDE_TURN_AUTO_RETRY_MAX,
  shouldAutoRetryTurn,
} from '../autoRetryGateCore';

describe('shouldAutoRetryTurn 重放安全门', () => {
  const base = {
    aborted: false,
    hasVisibleOutput: false,
    retryable: true,
    usageLimit: false,
    attempt: 0,
  };

  it('无可见产出 + 瞬态可重试 → 放行', () => {
    expect(shouldAutoRetryTurn(base)).toBe(true);
  });

  it('已中止的轮次不重跑', () => {
    expect(shouldAutoRetryTurn({ ...base, aborted: true })).toBe(false);
  });

  it('已有可见产出绝不重放（防重复内容）', () => {
    expect(shouldAutoRetryTurn({ ...base, hasVisibleOutput: true })).toBe(false);
  });

  it('非瞬态错误（不可重试）不重跑', () => {
    expect(shouldAutoRetryTurn({ ...base, retryable: false })).toBe(false);
  });

  it('用量上限失败不参与同模型重跑', () => {
    expect(shouldAutoRetryTurn({ ...base, usageLimit: true })).toBe(false);
  });

  it('预算耗尽后不再重跑', () => {
    expect(shouldAutoRetryTurn({ ...base, attempt: IDE_TURN_AUTO_RETRY_MAX })).toBe(false);
    expect(shouldAutoRetryTurn({ ...base, attempt: IDE_TURN_AUTO_RETRY_MAX - 1 })).toBe(true);
  });
});

describe('shouldAutoRetryTurn provider 分类门控', () => {
  const base = {
    aborted: false,
    hasVisibleOutput: false,
    retryable: true,
    usageLimit: false,
    attempt: 0,
  };

  it('内容拒绝即使上游标记可重试也不重跑', () => {
    const providerFailure = classifyProviderFailure({ stopType: 'refusal' });
    expect(shouldAutoRetryTurn({ ...base, providerFailure })).toBe(false);
  });

  it('鉴权失败不参与同模型重跑', () => {
    const providerFailure = classifyProviderFailure({ status: 401 });
    expect(shouldAutoRetryTurn({ ...base, providerFailure })).toBe(false);
  });

  it('余额不足不参与同模型重跑', () => {
    const providerFailure = classifyProviderFailure({ message: 'insufficient balance' });
    expect(shouldAutoRetryTurn({ ...base, providerFailure })).toBe(false);
  });

  it('限流仍允许同模型退避重试', () => {
    const providerFailure = classifyProviderFailure({ status: 429 });
    expect(shouldAutoRetryTurn({ ...base, providerFailure })).toBe(true);
  });

  it('未知分类不额外否决既有可重试判定', () => {
    const providerFailure = classifyProviderFailure({ message: 'unexpected failure' });
    expect(shouldAutoRetryTurn({ ...base, providerFailure })).toBe(true);
  });

  it('签名内容拒绝即使可重试也不重跑', () => {
    expect(
      shouldAutoRetryTurn({ ...base, signedContentRejection: true }),
    ).toBe(false);
  });

  it('传输重试耗尽禁止同模型重放', () => {
    expect(
      shouldAutoRetryTurn({ ...base, transportRetriesExhausted: true }),
    ).toBe(false);
    expect(
      shouldAutoRetryTurn({ ...base, transportRetriesExhausted: false }),
    ).toBe(true);
  });
});

describe('describeAutoRetryReason 原因映射', () => {
  it('429/限流码判为限流', () => {
    expect(describeAutoRetryReason({ statusCode: 429 })).toBe('rate-limit');
    expect(describeAutoRetryReason({ code: 'AIRUNTIME_RATE_LIMIT' })).toBe('rate-limit');
  });

  it('网络错误码判为网络波动', () => {
    expect(describeAutoRetryReason({ code: 'AIRUNTIME_NETWORK_ERROR' })).toBe('network');
  });

  it('5xx 或服务端错误码判为服务端异常', () => {
    expect(describeAutoRetryReason({ statusCode: 503 })).toBe('server');
    expect(describeAutoRetryReason({ code: 'AIRUNTIME_SERVER_ERROR' })).toBe('server');
  });

  it('空闲超时判为请求超时', () => {
    expect(describeAutoRetryReason({ code: 'STREAM_IDLE_TIMEOUT' })).toBe('timeout');
    expect(describeAutoRetryReason({ code: 'AIRUNTIME_TIMEOUT' })).toBe('timeout');
  });

  it('未知特征回退为通用瞬态', () => {
    expect(describeAutoRetryReason({ statusCode: 400, code: 'WEIRD' })).toBe('transient');
    expect(describeAutoRetryReason({})).toBe('transient');
  });
});

describe('computeTurnAutoRetryDelayMs 退避', () => {
  it('首次失败按基数计算（抖动区间 375-500ms）', () => {
    const low = computeTurnAutoRetryDelayMs(0, () => 0);
    const high = computeTurnAutoRetryDelayMs(0, () => 1);
    expect(low).toBe(Math.round(AUTO_RETRY_BASE_DELAY_MS * 0.75));
    expect(high).toBe(AUTO_RETRY_BASE_DELAY_MS);
  });

  it('按 2 倍增长', () => {
    expect(computeTurnAutoRetryDelayMs(1, () => 0)).toBe(
      Math.round(AUTO_RETRY_BASE_DELAY_MS * 2 * 0.75),
    );
    expect(computeTurnAutoRetryDelayMs(2, () => 0)).toBe(
      Math.round(AUTO_RETRY_BASE_DELAY_MS * 4 * 0.75),
    );
  });

  it('增长封顶 8s 不再翻倍', () => {
    const capped = computeTurnAutoRetryDelayMs(10, () => 0);
    expect(capped).toBe(Math.round(AUTO_RETRY_BACKOFF_CEILING_MS * 0.75));
    expect(computeTurnAutoRetryDelayMs(10, () => 1)).toBe(AUTO_RETRY_BACKOFF_CEILING_MS);
  });

  it('抖动恒在 75%-100% 区间内', () => {
    for (const r of [0, 0.25, 0.5, 0.75, 1]) {
      const delay = computeTurnAutoRetryDelayMs(1, () => r);
      const growth = AUTO_RETRY_BASE_DELAY_MS * 2;
      expect(delay).toBeGreaterThanOrEqual(Math.round(growth * 0.75));
      expect(delay).toBeLessThanOrEqual(growth);
    }
  });
});
