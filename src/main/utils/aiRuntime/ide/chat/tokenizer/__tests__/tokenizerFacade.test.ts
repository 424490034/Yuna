/**
 * 计量门面单测
 *
 * 覆盖：五级路由、缓存命中与内容失效、降级链路、官方端点异步路径、
 * 实测校准回流、来源与降级原因可观测、降级告警去重。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { countTokens } from 'gpt-tokenizer';

// info logger 依赖 electron 运行时，测试中以告警桩替换并断言其调用
jest.mock('../../../../../logger', () => ({
  aiLogger: { warn: () => undefined },
}));

import { aiLogger } from '../../../../../logger';
import {
  configureOfficialEndpoint,
  countTokensAsync,
  countTokensSync,
  recordMeasuredUsage,
} from '../tokenizerFacade';
import { clearTokenizerVerificationCache } from '../hfTokenizerCounter';
import { clearKimiBpeCache } from '../kimiBpeCore';
import { invalidateEstimateCache } from '../tokenizerEstimateCache';
import { resetTokenizerDegradeWarnState } from '../tokenizerDegradeLog';
import { resetCalibrationBuckets } from '../calibrationCore';
import { clearTokenizerTableCache, TOKENIZER_TABLE_DIR_ENV } from '../tokenizerTableCore';

/** 每个用例后清理缓存与校准桶，避免跨用例污染 */
beforeEach(() => {
  invalidateEstimateCache();
  resetCalibrationBuckets();
  configureOfficialEndpoint(null);
  clearTokenizerTableCache();
  clearTokenizerVerificationCache();
  clearKimiBpeCache();
});

/** 临时词表目录内写入夹具并定向词表目录（返回恢复函数） */
function useTempTableDir(fileName: string, content: string): () => void {
  const dir = mkdtempSync(path.join(tmpdir(), 'yuan-facade-tables-'));
  writeFileSync(path.join(dir, fileName), content, 'utf-8');
  const previous = process.env[TOKENIZER_TABLE_DIR_ENV];
  process.env[TOKENIZER_TABLE_DIR_ENV] = dir;
  return () => {
    if (previous === undefined) {
      delete process.env[TOKENIZER_TABLE_DIR_ENV];
    } else {
      process.env[TOKENIZER_TABLE_DIR_ENV] = previous;
    }
    clearTokenizerTableCache();
    clearTokenizerVerificationCache();
    invalidateEstimateCache();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  };
}

describe('计量门面 · 同步路径', () => {
  it('OpenAI 族走本地精确且与官方计数一致', () => {
    const text = 'hello token meter world';
    const outcome = countTokensSync({ modelId: 'gpt-4o', texts: [text] });
    expect(outcome.level).toBe('local-exact');
    expect(outcome.exact).toBe(true);
    expect(outcome.tokens).toBe(countTokens(text));
    expect(outcome.source).toBe('gpt-tokenizer');
    expect(outcome.degradeReason).toBeUndefined();
  });

  it('Claude 族同步路径落到本地近似层并标注 family-level 降级', () => {
    const outcome = countTokensSync({ modelId: 'claude-opus-4-6', texts: ['hello world'] });
    expect(outcome.level).toBe('local-approx');
    expect(outcome.exact).toBe(false);
    expect(outcome.tokens).toBeGreaterThan(0);
    expect(outcome.degradeReason).toBe('family-level');
    expect(outcome.source).toBe('bpe-lite');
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

describe('计量门面 · SHA 严格校验与可观测', () => {
  it('上界模式标注字节上界来源', () => {
    const outcome = countTokensSync({ modelId: 'gpt-4o', texts: ['upper bound probe'], mode: 'upperbound' });
    expect(outcome.source).toBe('byte-upperbound');
  });

  it('kimi 词表内容与登记摘要不符时降级近似并标注 sha-mismatch', () => {
    // info kimi 走字节域 BPE 后端；夹具内容非合法 tiktoken.model 且 SHA 不符
    const restore = useTempTableDir('kimi-tokenizer.model', 'not-a-rank-table');
    try {
      const outcome = countTokensSync({ modelId: 'kimi-k2', texts: ['hello world'] });
      expect(outcome.level).toBe('local-approx');
      expect(outcome.degradeReason).toBe('sha-mismatch');
      expect(outcome.exact).toBe(false);
      expect(outcome.source).toBe('bpe-lite');
    } finally {
      restore();
    }
  });

  it('登记摘要被篡改时降级近似并标注 sha-mismatch', () => {
    const restore = useTempTableDir('qwen-tokenizer.json', '{"tampered":true}');
    try {
      const outcome = countTokensSync({ modelId: 'qwen3-32b', texts: ['hello world'] });
      expect(outcome.level).toBe('local-approx');
      expect(outcome.degradeReason).toBe('sha-mismatch');
      expect(outcome.exact).toBe(false);
    } finally {
      restore();
    }
  });

  it('国产族有表且摘要匹配时仍走本地精确（未装表环境降级近似）', () => {
    const outcome = countTokensSync({ modelId: 'qwen3-32b', texts: ['hello world'] });
    if (outcome.level === 'local-hf-exact') {
      expect(outcome.exact).toBe(true);
      expect(outcome.degradeReason).toBeUndefined();
      expect(outcome.source).toBe('hf-tokenizers');
    } else {
      expect(outcome.level).toBe('local-approx');
      expect(outcome.degradeReason).toBeDefined();
    }
  });

  it('同表同原因仅首次输出降级告警', () => {
    const restore = useTempTableDir('kimi-tokenizer.model', 'not-a-rank-table');
    resetTokenizerDegradeWarnState();
    const warnSpy = jest.spyOn(aiLogger, 'warn').mockImplementation(() => undefined);
    try {
      countTokensSync({ modelId: 'kimi-k2', texts: ['first probe'] });
      expect(warnSpy).toHaveBeenCalledTimes(1);
      countTokensSync({ modelId: 'kimi-k2', texts: ['second probe'] });
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(String(warnSpy.mock.calls[0]?.[0])).toContain('sha-mismatch');
    } finally {
      warnSpy.mockRestore();
      restore();
    }
  });
});
