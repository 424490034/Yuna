/**
 * 云模型共享逻辑测试：id、金额格式、错误判断与采样支持。
 */
import {
  cloudModelId,
  formatPerMillion,
  formatUsd,
  isCloudModelId,
  isFatalCloudError,
  isLocalInstance,
  isLocalModel,
  samplerSupport,
} from '../cloud';

describe('cloud', () => {
  it('云模型 id 与本地判断', () => {
    expect(cloudModelId('a/b')).toBe('openrouter/a/b');
    expect(isCloudModelId('openrouter/a/b')).toBe(true);
    expect(isCloudModelId('openrouter/a.gguf')).toBe(false);
    expect(isLocalInstance({})).toBe(true);
    expect(isLocalInstance({ host: 'x' })).toBe(false);
    expect(isLocalModel({})).toBe(true);
    expect(isLocalModel({ cloud: {} })).toBe(false);
  });

  it('金额格式与错误判断', () => {
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(10)).toBe('<$0.0001');
    expect(formatUsd(310_000)).toBe('$0.31');
    expect(formatUsd(12_500_000)).toBe('$12.50');
    expect(formatPerMillion(0)).toBe('Free');
    expect(isFatalCloudError('cloud_key')).toBe(true);
    expect(isFatalCloudError('cloud_error')).toBe(false);
  });

  it('采样支持判断', () => {
    const support = samplerSupport({ supported: ['temperature', 'top_p', 'seed'], reasoning: null });
    expect(support.temperature).toBe(true);
    expect(support.topK).toBe(false);
    expect(support.thinking).toBe(false);
    const thinking = samplerSupport({
      supported: ['reasoning_effort'],
      reasoning: { mandatory: false, efforts: ['low'], supportsMaxTokens: true },
    });
    expect(thinking.thinking).toBe(true);
    expect(thinking.thinkingOff).toBe(true);
    expect(thinking.reasoningEffort).toBe(true);
    expect(thinking.thinkingBudget).toBe(true);
  });
});
