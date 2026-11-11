/**
 * @jest-environment node
 */
// info 发现元数据解析纯核心单测：字段变体 / 部分缺失 / 非法值丢弃 / 价格换算 / 优先级

import {
  mergeDiscoveredModelMetadata,
  normalizeDiscoveredModelMetadata,
  parseDiscoveredModelMetadata,
  resolveModelMetadataPriority,
} from '../discoveredModelMetadataCore';

describe('parseDiscoveredModelMetadata 上下文窗口', () => {
  it('识别 context_length / context_window / max_model_len 变体', () => {
    expect(parseDiscoveredModelMetadata({ context_length: 128_000 }).contextWindow).toBe(128_000);
    expect(parseDiscoveredModelMetadata({ context_window: '200000' }).contextWindow).toBe(200_000);
    expect(parseDiscoveredModelMetadata({ max_model_len: 32_768 }).contextWindow).toBe(32_768);
    expect(parseDiscoveredModelMetadata({ max_context_length: 64_000 }).contextWindow).toBe(64_000);
  });

  it('多个变体同时存在时按优先级取首个合法值', () => {
    const metadata = parseDiscoveredModelMetadata({
      max_model_len: 32_768,
      context_window: 200_000,
      context_length: 128_000,
    });
    expect(metadata.contextWindow).toBe(128_000);
  });

  it('非法上下文值逐位丢弃', () => {
    expect(parseDiscoveredModelMetadata({ context_length: -1 }).contextWindow).toBeUndefined();
    expect(parseDiscoveredModelMetadata({ context_length: 0 }).contextWindow).toBeUndefined();
    expect(parseDiscoveredModelMetadata({ context_length: 'abc' }).contextWindow).toBeUndefined();
    expect(parseDiscoveredModelMetadata({ context_length: null }).contextWindow).toBeUndefined();
    expect(parseDiscoveredModelMetadata({ context_length: Number.NaN }).contextWindow).toBeUndefined();
  });
});

describe('parseDiscoveredModelMetadata 最大输出', () => {
  it('识别 max_output_tokens / max_completion_tokens / 顶层服务商字段', () => {
    expect(parseDiscoveredModelMetadata({ max_output_tokens: 8_192 }).maxOutputTokens).toBe(8_192);
    expect(parseDiscoveredModelMetadata({ max_completion_tokens: 16_384 }).maxOutputTokens).toBe(16_384);
    expect(
      parseDiscoveredModelMetadata({ top_provider: { max_completion_tokens: 32_000 } }).maxOutputTokens,
    ).toBe(32_000);
  });

  it('非法输出值丢弃', () => {
    expect(parseDiscoveredModelMetadata({ max_output_tokens: 0 }).maxOutputTokens).toBeUndefined();
    expect(parseDiscoveredModelMetadata({ max_output_tokens: -5 }).maxOutputTokens).toBeUndefined();
  });
});

describe('parseDiscoveredModelMetadata 能力位', () => {
  it('从 capabilities / architecture / 显式开关解析视觉能力', () => {
    expect(parseDiscoveredModelMetadata({ capabilities: { vision: true } }).supportsVision).toBe(true);
    expect(
      parseDiscoveredModelMetadata({ architecture: { input_modalities: ['text', 'image'] } })
        .supportsVision,
    ).toBe(true);
    expect(
      parseDiscoveredModelMetadata({ architecture: { modality: 'text+image->text' } }).supportsVision,
    ).toBe(true);
    expect(parseDiscoveredModelMetadata({ supports_vision: true }).supportsVision).toBe(true);
    expect(
      parseDiscoveredModelMetadata({ architecture: { input_modalities: ['text'] } }).supportsVision,
    ).toBe(false);
  });

  it('从 supported_parameters / capabilities 解析推理能力', () => {
    expect(
      parseDiscoveredModelMetadata({ supported_parameters: ['tools', 'reasoning'] })
        .supportsReasoning,
    ).toBe(true);
    expect(
      parseDiscoveredModelMetadata({ supported_parameters: ['reasoning_effort'] })
        .supportsReasoning,
    ).toBe(true);
    expect(parseDiscoveredModelMetadata({ capabilities: { reasoning: true } }).supportsReasoning).toBe(
      true,
    );
    expect(parseDiscoveredModelMetadata({ supports_reasoning: false }).supportsReasoning).toBe(false);
  });

  it('从 supported_parameters / capabilities / 显式开关解析工具调用能力', () => {
    expect(parseDiscoveredModelMetadata({ supported_parameters: ['tools'] }).supportsTools).toBe(true);
    expect(parseDiscoveredModelMetadata({ supported_parameters: ['tool_choice'] }).supportsTools).toBe(
      true,
    );
    expect(
      parseDiscoveredModelMetadata({ capabilities: { function_calling: true } }).supportsTools,
    ).toBe(true);
    expect(parseDiscoveredModelMetadata({ supports_function_calling: true }).supportsTools).toBe(true);
    expect(parseDiscoveredModelMetadata({ supported_parameters: ['temperature'] }).supportsTools).toBe(
      false,
    );
  });

  it('未提供能力位时不产生对应键', () => {
    const metadata = parseDiscoveredModelMetadata({ context_length: 1_000 });
    expect(metadata).toEqual({ contextWindow: 1_000 });
    expect('supportsVision' in metadata).toBe(false);
    expect('supportsReasoning' in metadata).toBe(false);
    expect('supportsTools' in metadata).toBe(false);
  });
});

describe('parseDiscoveredModelMetadata 单价', () => {
  it('OpenRouter 风格按 token 报价换算为每百万', () => {
    const metadata = parseDiscoveredModelMetadata({
      pricing: { prompt: '0.000001', completion: '0.000002' },
    });
    expect(metadata.pricing).toEqual({
      inputPerMillion: 1,
      outputPerMillion: 2,
    });
  });

  it('显式每百万报价优先于按 token 报价', () => {
    const metadata = parseDiscoveredModelMetadata({
      pricing: { input_per_million: 3, prompt: 0.000001, output_per_million: 5, completion: 0.000002 },
    });
    expect(metadata.pricing).toMatchObject({ inputPerMillion: 3, outputPerMillion: 5 });
  });

  it('识别按 token 的缓存读/写腿', () => {
    const metadata = parseDiscoveredModelMetadata({
      pricing: {
        input_cost_per_token: 0.000001,
        output_cost_per_token: 0.000002,
        cache_read_input_token_cost: 0.0000001,
        cache_creation_input_token_cost: 0.0000015,
      },
    });
    expect(metadata.pricing).toEqual({
      inputPerMillion: 1,
      outputPerMillion: 2,
      cacheReadPerMillion: 0.1,
      cacheWritePerMillion: 1.5,
    });
  });

  it('负数报价丢弃、零价保留（免费档）', () => {
    const metadata = parseDiscoveredModelMetadata({
      pricing: { prompt: -1, completion: 0, input_cache_read: -0.1 },
    });
    expect(metadata.pricing).toEqual({ outputPerMillion: 0 });
  });

  it('仅提供部分腿时只写已解析腿', () => {
    const metadata = parseDiscoveredModelMetadata({ pricing: { prompt: 0.000001 } });
    expect(metadata.pricing).toEqual({ inputPerMillion: 1 });
  });
});

describe('元数据优先级与持久化归一', () => {
  it('优先级：显式覆盖 > 发现值 > 既有推断（逐字段回退）', () => {
    const resolved = resolveModelMetadataPriority({
      override: { contextWindow: 999_999 },
      discovered: { contextWindow: 200_000, maxOutputTokens: 8_000, supportsVision: true },
      fallback: { contextWindow: 128_000, maxOutputTokens: 4_000, supportsVision: false, supportsTools: true },
    });
    expect(resolved).toEqual({
      contextWindow: 999_999,
      maxOutputTokens: 8_000,
      supportsVision: true,
      supportsTools: true,
    });
  });

  it('逐字段回退：发现值缺失时取既有推断值', () => {
    const resolved = resolveModelMetadataPriority({
      discovered: { contextWindow: 200_000 },
      fallback: { maxOutputTokens: 8_000, supportsReasoning: true },
    });
    expect(resolved).toEqual({
      contextWindow: 200_000,
      maxOutputTokens: 8_000,
      supportsReasoning: true,
    });
  });

  it('持久化归一：旧缓存无字段返回 undefined，非法字段丢弃', () => {
    expect(normalizeDiscoveredModelMetadata(undefined)).toBeUndefined();
    expect(normalizeDiscoveredModelMetadata(null)).toBeUndefined();
    expect(normalizeDiscoveredModelMetadata({})).toBeUndefined();
    expect(normalizeDiscoveredModelMetadata({ contextWindow: -1, supportsVision: 'yes' })).toBeUndefined();
  });

  it('持久化归一：合法字段原样保留', () => {
    expect(
      normalizeDiscoveredModelMetadata({
        contextWindow: 128_000,
        maxOutputTokens: 8_000,
        supportsVision: false,
        pricing: { inputPerMillion: 1, outputPerMillion: 2 },
      }),
    ).toEqual({
      contextWindow: 128_000,
      maxOutputTokens: 8_000,
      supportsVision: false,
      pricing: { inputPerMillion: 1, outputPerMillion: 2 },
    });
  });

  it('两次发现合并：本次字段优先，缺失字段沿用上次', () => {
    const merged = mergeDiscoveredModelMetadata(
      { contextWindow: 128_000, maxOutputTokens: 4_000, supportsVision: true },
      { contextWindow: 200_000 },
    );
    expect(merged).toEqual({
      contextWindow: 200_000,
      maxOutputTokens: 4_000,
      supportsVision: true,
    });
  });

  it('单价逐腿合并', () => {
    const merged = mergeDiscoveredModelMetadata(
      { pricing: { inputPerMillion: 1, outputPerMillion: 2 } },
      { pricing: { inputPerMillion: 3 } },
    );
    expect(merged?.pricing).toEqual({ inputPerMillion: 3, outputPerMillion: 2 });
  });
});
