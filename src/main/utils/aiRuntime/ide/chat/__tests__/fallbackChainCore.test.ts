/**
 * fallbackChainCore 测试 — 回退链解析 / 触发策略 / 候选选择
 */
import {
  DEFAULT_RETRY_FALLBACK_ON,
  RETRY_FALLBACK_MAX_ATTEMPTS,
  canAttemptFallback,
  normalizeFallbackChainList,
  normalizeFallbackChainMap,
  normalizeRetryFallbackOn,
  orderFallbackCandidates,
  pickFallbackModel,
  resolveFallbackChain,
  retryFallbackAdmits,
  shouldTriggerFallback,
} from '../fallbackChainCore';

describe('normalizeRetryFallbackOn', () => {
  it('合法值原样返回', () => {
    expect(normalizeRetryFallbackOn('any')).toBe('any');
    expect(normalizeRetryFallbackOn('usage-limit')).toBe('usage-limit');
    expect(normalizeRetryFallbackOn('except-usage-limit')).toBe('except-usage-limit');
  });

  it('非法值回退缺省', () => {
    expect(normalizeRetryFallbackOn(undefined)).toBe(DEFAULT_RETRY_FALLBACK_ON);
    expect(normalizeRetryFallbackOn('bogus')).toBe('any');
  });
});

describe('normalizeFallbackChainMap / normalizeFallbackChainList', () => {
  it('过滤空值与非字符串、去重、保序', () => {
    expect(normalizeFallbackChainList(['a', ' a ', '', 3, 'b', 'a', null])).toEqual(['a', 'b']);
  });

  it('非数组输入返回空数组', () => {
    expect(normalizeFallbackChainList(undefined)).toEqual([]);
    expect(normalizeFallbackChainList('a')).toEqual([]);
  });

  it('map 归一化丢弃空链与空键', () => {
    expect(
      normalizeFallbackChainMap({
        'entry-1': ['fb-1', 'fb-2'],
        '': ['x'],
        'entry-2': [],
        'entry-3': 'bad',
      }),
    ).toEqual({ 'entry-1': ['fb-1', 'fb-2'] });
  });
});

describe('resolveFallbackChain', () => {
  const chains = {
    'entry-1': ['fb-1'],
    'prov-1': ['fb-2'],
    default: ['fb-3'],
  };

  it('主模型条目 id 优先', () => {
    expect(resolveFallbackChain({ chains, modelId: 'entry-1', providerId: 'prov-1' })).toEqual(['fb-1']);
  });

  it('条目未命中回退提供商 id', () => {
    expect(resolveFallbackChain({ chains, modelId: 'entry-x', providerId: 'prov-1' })).toEqual(['fb-2']);
  });

  it('均未命中回退 default', () => {
    expect(resolveFallbackChain({ chains, modelId: 'entry-x', providerId: 'prov-x' })).toEqual(['fb-3']);
  });

  it('map 全未命中回退全局链', () => {
    expect(
      resolveFallbackChain({ chains: {}, globalChain: ['g-1'], modelId: 'entry-x' }),
    ).toEqual(['g-1']);
  });

  it('无任何配置返回空数组', () => {
    expect(resolveFallbackChain({ chains: {} })).toEqual([]);
  });
});

describe('orderFallbackCandidates', () => {
  it('当前模型在链中取其后的条目', () => {
    expect(orderFallbackCandidates(['a', 'b', 'c'], 'b')).toEqual(['c']);
  });

  it('当前模型不在链中返回整链', () => {
    expect(orderFallbackCandidates(['a', 'b'], 'x')).toEqual(['a', 'b']);
  });

  it('当前模型为链尾返回空（不环绕）', () => {
    expect(orderFallbackCandidates(['a', 'b'], 'b')).toEqual([]);
  });
});

describe('retryFallbackAdmits / shouldTriggerFallback', () => {
  it('any 全放行；usage-limit 仅用量上限；except-usage-limit 取反', () => {
    expect(retryFallbackAdmits('any', false)).toBe(true);
    expect(retryFallbackAdmits('usage-limit', true)).toBe(true);
    expect(retryFallbackAdmits('usage-limit', false)).toBe(false);
    expect(retryFallbackAdmits('except-usage-limit', false)).toBe(true);
    expect(retryFallbackAdmits('except-usage-limit', true)).toBe(false);
  });

  it('不可切换错误不触发', () => {
    expect(shouldTriggerFallback({ fallbackOn: 'any', retryable: false, usageLimit: false })).toBe(false);
  });

  it('可重试错误按策略触发', () => {
    expect(shouldTriggerFallback({ fallbackOn: 'any', retryable: true, usageLimit: false })).toBe(true);
    expect(
      shouldTriggerFallback({ fallbackOn: 'usage-limit', retryable: true, usageLimit: false }),
    ).toBe(false);
  });

  it('用量上限错误按策略触发', () => {
    expect(
      shouldTriggerFallback({ fallbackOn: 'usage-limit', retryable: false, usageLimit: true }),
    ).toBe(true);
  });

  it('签名内容拒绝禁止回退（即使带 usageLimit）', () => {
    expect(
      shouldTriggerFallback({
        fallbackOn: 'any',
        retryable: true,
        usageLimit: true,
        signedContentRejection: true,
      }),
    ).toBe(false);
  });

  it('传输重试耗尽允许回退链（即使 retryable=false）', () => {
    expect(
      shouldTriggerFallback({
        fallbackOn: 'any',
        retryable: false,
        usageLimit: false,
        retriesExhausted: true,
      }),
    ).toBe(true);
  });
});

describe('pickFallbackModel', () => {
  it('跳过已尝试模型取下一个', () => {
    expect(pickFallbackModel(['fb-1', 'fb-2', 'fb-3'], ['fb-1'])).toBe('fb-2');
  });

  it('全部已尝试返回 undefined', () => {
    expect(pickFallbackModel(['fb-1'], ['fb-1', 'fb-2'])).toBeUndefined();
  });

  it('空候选返回 undefined', () => {
    expect(pickFallbackModel([], [])).toBeUndefined();
  });
});

describe('canAttemptFallback', () => {
  it('未达上限允许、达上限阻断', () => {
    expect(canAttemptFallback(0)).toBe(true);
    expect(canAttemptFallback(RETRY_FALLBACK_MAX_ATTEMPTS - 1)).toBe(true);
    expect(canAttemptFallback(RETRY_FALLBACK_MAX_ATTEMPTS)).toBe(false);
  });
});
