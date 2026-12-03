/**
 * @jest-environment node
 */
// info Responses/Codex usage 缓存归属测试：
// info 验证缓存读取（cached_tokens）、缓存写入（TTL 桶 / cache_creation）与 noCache 归属
import {
  buildResponsesLanguageUsage,
  resolveResponsesCacheUsage,
} from '../responsesUsageCore';

describe('resolveResponsesCacheUsage', () => {
  // info 缓存读取从 input_tokens_details.cached_tokens 提取
  it('读取 input_tokens_details.cached_tokens 作为缓存读取', () => {
    const usage = resolveResponsesCacheUsage({
      input_tokens: 1000,
      input_tokens_details: { cached_tokens: 400 },
    });
    expect(usage.cacheRead).toBe(400);
    expect(usage.noCache).toBe(600);
  });

  // info 顶层 cache_read_input_tokens 作为缓存读取回退
  it('回退读取顶层 cache_read_input_tokens', () => {
    const usage = resolveResponsesCacheUsage({
      input_tokens: 1000,
      cache_read_input_tokens: 250,
    });
    expect(usage.cacheRead).toBe(250);
  });

  // info 仅报 cache_write_tokens_details TTL 桶时按桶求和计入缓存写入
  it('仅报 cache_write_tokens_details TTL 桶时求和为缓存写入', () => {
    const usage = resolveResponsesCacheUsage({
      input_tokens: 1000,
      cache_write_tokens_details: {
        ephemeral_5m_input_tokens: 120,
        ephemeral_1h_input_tokens: 80,
      },
    });
    expect(usage.cacheWrite).toBe(200);
    expect(usage.noCache).toBe(800);
  });

  // info cache_creation_input_tokens 作为缓存写入
  it('读取 cache_creation_input_tokens 作为缓存写入', () => {
    const usage = resolveResponsesCacheUsage({
      input_tokens: 1000,
      cache_creation_input_tokens: 300,
    });
    expect(usage.cacheWrite).toBe(300);
  });

  // info noCache 同时扣除读取与写入，且不为负
  it('noCache 同时扣除读取与写入', () => {
    const usage = resolveResponsesCacheUsage({
      input_tokens: 100,
      input_tokens_details: { cached_tokens: 60 },
      cache_creation_input_tokens: 80,
    });
    expect(usage.noCache).toBe(0);
  });

  // info 缺失字段返回空归属，不伪造 0
  it('缺失 usage 时返回空归属', () => {
    expect(resolveResponsesCacheUsage(undefined)).toEqual({});
    expect(resolveResponsesCacheUsage({})).toEqual({});
  });
});

describe('buildResponsesLanguageUsage', () => {
  // info 缓存读写映射到语言模型 usage
  it('缓存读写映射到 inputTokens.cacheRead/cacheWrite', () => {
    const usage = buildResponsesLanguageUsage({
      input_tokens: 1000,
      output_tokens: 200,
      input_tokens_details: { cached_tokens: 400 },
      cache_write_tokens_details: { ephemeral_5m_input_tokens: 100 },
      output_tokens_details: { reasoning_tokens: 50 },
    });
    expect(usage.inputTokens.total).toBe(1000);
    expect(usage.inputTokens.cacheRead).toBe(400);
    expect(usage.inputTokens.cacheWrite).toBe(100);
    expect(usage.inputTokens.noCache).toBe(500);
    expect(usage.outputTokens.reasoning).toBe(50);
  });

  // info 原始 usage 原样透传到 raw
  it('原始 usage 透传到 raw', () => {
    const raw = { input_tokens: 10, output_tokens: 2, seconds: 3.5 };
    const usage = buildResponsesLanguageUsage(raw);
    expect(usage.raw).toMatchObject({ seconds: 3.5 });
  });
});
