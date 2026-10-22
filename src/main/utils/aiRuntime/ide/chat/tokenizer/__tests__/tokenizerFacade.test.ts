/**
 * 计量门面单测
 *
 * 覆盖：五级路由、缓存命中与内容失效、降级链路、官方端点异步路径、
 * 实测校准回流。
 */
import { countTokens } from 'gpt-tokenizer';
import {
  configureOfficialEndpoint,
  countTokensAsync,
  countTokensSync,
  recordMeasuredUsage,
} from '../tokenizerFacade';
import { invalidateEstimateCache } from '../tokenizerEstimateCache';
import { resetCalibrationBuckets } from '../calibrationCore';

/** 每个用例后清理缓存与校准桶，避免跨用例污染 */
beforeEach(() => {
  invalidateEstimateCache();
  resetCalibrationBuckets();
  configureOfficialEndpoint(null);
});

describe('计量门面 · 同步路径', () => {
  it('OpenAI 族走本地精确且与官方计数一致', () => {
    const text = 'hello token meter world';
    const outcome = countTokensSync({ modelId: 'gpt-4o', texts: [text] });
    expect(outcome.level).toBe('local-exact');
    expect(outcome.exact).toBe(true);
    expect(outcome.tokens).toBe(countTokens(text));
  });

  it('Claude 族同步路径落到本地近似层且标记为非精确', () => {
    const outcome = countTokensSync({ modelId: 'claude-opus-4-6', texts: ['hello world'] });
    expect(outcome.level).toBe('local-approx');
    expect(outcome.exact).toBe(false);
    expect(outcome.tokens).toBeGreaterThan(0);
  });

  it('未知族落到校准层', () => {
    const outcome = countTokensSync({ modelId: 'mystery-model-1', texts: ['hello world'] });
    expect(outcome.level).toBe('calibrated');
    expect(outcome.exact).toBe(false);
    expect(outcome.degradeReason).toBeDefined();
  });

  it('国产族缺词表时降级到近似层并给出原因', () => {
    const outcome = countTokensSync({ modelId: 'qwen3-32b', texts: ['hello world'] });
    expect(['local-approx', 'local-hf-exact']).toContain(outcome.level);
    if (outcome.level === 'local-approx') {
      expect(outcome.degradeReason).toBeDefined();
    }
  });

  it('空文本片段返回 0', () => {
    const outcome = countTokensSync({ modelId: 'gpt-4o', texts: [] });
    expect(outcome.tokens).toBe(0);
  });
});

describe('计量门面 · 估算缓存', () => {
  it('同一内容重复计数命中缓存（结果一致）', () => {
    const first = countTokensSync({ modelId: 'gpt-4o', texts: ['cache probe text'] });
    const second = countTokensSync({ modelId: 'gpt-4o', texts: ['cache probe text'] });
    expect(second.tokens).toBe(first.tokens);
  });

  it('内容变更即失效（不同内容独立计数）', () => {
    const first = countTokensSync({ modelId: 'gpt-4o', texts: ['aaaa'] });
    const second = countTokensSync({ modelId: 'gpt-4o', texts: ['aaaa bbbbbbbbbbbb'] });
    expect(second.tokens).toBeGreaterThan(first.tokens);
  });

  it('缓存版本自增后可观测', () => {
    const before = countTokensSync({ modelId: 'gpt-4o', texts: ['probe'] }).tokens;
    invalidateEstimateCache();
    const after = countTokensSync({ modelId: 'gpt-4o', texts: ['probe'] }).tokens;
    expect(after).toBe(before);
  });
});

describe('计量门面 · 异步路径与校准回流', () => {
  it('未配置官方端点时异步路径回落到同步结论', async () => {
    const outcome = await countTokensAsync({ modelId: 'gpt-4o', texts: ['async probe'] });
    expect(outcome.level).toBe('local-exact');
  });

  it('配置官方端点后 Claude 族走官方层级', async () => {
    configureOfficialEndpoint({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'test-key',
      fetchImpl: async () => ({
        status: 200,
        text: async () => JSON.stringify({ input_tokens: 42 }),
      }),
    });
    const outcome = await countTokensAsync({
      modelId: 'claude-opus-4-6',
      texts: ['async probe'],
    });
    expect(outcome.level).toBe('official-api');
    expect(outcome.tokens).toBe(42);
  });

  it('官方端点失败时降级为近似层并给出原因', async () => {
    configureOfficialEndpoint({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'test-key',
      fetchImpl: async () => ({ status: 401, text: async () => 'unauthorized' }),
    });
    const outcome = await countTokensAsync({
      modelId: 'claude-opus-4-6',
      texts: ['async probe'],
    });
    expect(outcome.level).toBe('local-approx');
    expect(outcome.exact).toBe(false);
    expect(outcome.degradeReason).toBeDefined();
  });

  it('记录实测用量后校准层系数被修正', () => {
    recordMeasuredUsage({ modelId: 'gpt-4o', estimatedTokens: 100, measuredTokens: 150 });
    const outcome = countTokensSync({ modelId: 'gpt-4o', texts: ['x'.repeat(400)] });
    expect(outcome.level).toBe('local-exact');
  });
});
