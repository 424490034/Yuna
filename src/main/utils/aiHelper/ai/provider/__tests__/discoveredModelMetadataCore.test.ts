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

describe('parseDiscoveredModelMetadata 长上下文与价格元数据', () => {
  it('解析长上下文分档（按 token 报价换算每百万）', () => {
    const metadata = parseDiscoveredModelMetadata({
      pricing: {
        prompt: 0.000001,
        completion: 0.000002,
        long_context: {
          input_threshold: 200_000,
          input: 0.000003,
          output: 0.000006,
          cache_read: 0.0000005,
        },
      },
    });
    expect(metadata.longContext).toEqual({
      inputThreshold: 200_000,
      inputPerMillion: 3,
      outputPerMillion: 6,
      cacheReadPerMillion: 0.5,
    });
  });

  it('长上下文分档缺阈值或必需腿时丢弃', () => {
    expect(
      parseDiscoveredModelMetadata({ pricing: { long_context: { input: 1, output: 2 } } }).longContext,
    ).toBeUndefined();
    expect(
      parseDiscoveredModelMetadata({ pricing: { long_context: { input_threshold: 1_000, input: 1 } } })
        .longContext,
    ).toBeUndefined();
  });

  it('解析服务档成本倍率（仅保留已知档位）', () => {
    const metadata = parseDiscoveredModelMetadata({
      service_tier_cost: { flex: 0.5, priority: 2, ultrafast: 6, bogus: 9, negative: -1 },
    });
    expect(metadata.serviceTierCost).toEqual({ flex: 0.5, priority: 2, ultrafast: 6 });
  });

  it('解析扩展上下文窗口与价格状态', () => {
    const metadata = parseDiscoveredModelMetadata({
      max_context_window: 1_000_000,
      context_window_authoritative: true,
      long_context_window_uncapped: true,
      pricing_status: 'free',
    });
    expect(metadata.maxContextWindow).toBe(1_000_000);
    expect(metadata.contextWindowAuthoritative).toBe(true);
    expect(metadata.longContextWindowUncapped).toBe(true);
    expect(metadata.pricingStatus).toBe('free');
  });
});

describe('parseDiscoveredModelMetadata 能力标志族', () => {
  it('从顶层与 capabilities 解析能力标志', () => {
    const metadata = parseDiscoveredModelMetadata({
      capabilities: {
        computer_use: true,
        hosted_image: true,
        tool_schemas_in_context: true,
      },
      supports_assistant_prefill: true,
      image_model: 'gpt-image-1',
      web_search_model: 'gpt-5-mini',
      omit_max_output_tokens: true,
      requires_glyph_tokenization: true,
      requires_tool_result_image_hoisting: true,
    });
    expect(metadata.flags).toEqual({
      supportsComputerUse: true,
      hostedImage: true,
      imageModel: 'gpt-image-1',
      webSearchModel: 'gpt-5-mini',
      omitMaxOutputTokens: true,
      requiresGlyphTokenization: true,
      toolSchemasInContext: true,
      requiresToolResultImageHoisting: true,
      supportsAssistantPrefill: true,
    });
  });

  it('未提供能力标志时不产生 flags 键', () => {
    expect('flags' in parseDiscoveredModelMetadata({ context_length: 1_000 })).toBe(false);
  });
});

describe('parseDiscoveredModelMetadata 思考阶梯', () => {
  it('解析 thinking 对象并归一开放档位', () => {
    const metadata = parseDiscoveredModelMetadata({
      thinking: {
        mode: 'anthropic-adaptive',
        efforts: ['low', 'HIGH', 'extra-high', 'off'],
        default_level: 'high',
        effort_map: { medium: 'high' },
        effort_routing: { high: 'claude-high', off: 'claude-off' },
        effort_budgets: { high: 16_000 },
        supports_display: true,
        prefix_binding: true,
        suppress_when_off: true,
        requires_effort: true,
        unverified: true,
      },
    });
    expect(metadata.thinking).toEqual({
      mode: 'anthropic-adaptive',
      efforts: ['low', 'high', 'xhigh'],
      defaultLevel: 'high',
      effortMap: { medium: 'high' },
      effortRouting: { high: 'claude-high', off: 'claude-off' },
      effortBudgets: { high: 16_000 },
      supportsDisplay: true,
      prefixBinding: true,
      suppressWhenOff: true,
      requiresEffort: true,
      unverified: true,
    });
  });

  it('从 reasoning_efforts 数组构建默认 effort 模式阶梯', () => {
    const metadata = parseDiscoveredModelMetadata({
      reasoning_efforts: ['minimal', 'medium'],
    });
    expect(metadata.thinking).toMatchObject({
      mode: 'effort',
      efforts: ['minimal', 'medium'],
    });
  });

  it('无思考信号时不产生 thinking 键', () => {
    expect('thinking' in parseDiscoveredModelMetadata({ context_length: 1_000 })).toBe(false);
  });
});

describe('元数据归一与合并（长上下文/服务档/能力标志/思考）', () => {
  it('持久化归一保留新增字段并丢弃非法子项', () => {
    const normalized = normalizeDiscoveredModelMetadata({
      longContext: {
        inputThreshold: 100_000,
        inputThresholdInclusive: true,
        inputPerMillion: 2,
        outputPerMillion: 4,
      },
      serviceTierCost: { flex: 0.5, bogus: 3 },
      flags: { supportsComputerUse: true, imageModel: 'img-1', hostedImage: 'yes' },
      thinking: { mode: 'effort', efforts: ['low', 'high'], defaultLevel: 'high' },
      maxContextWindow: 2_000_000,
      contextWindowAuthoritative: true,
      longContextWindowUncapped: true,
      pricingStatus: 'included',
    });
    expect(normalized).toEqual({
      longContext: {
        inputThreshold: 100_000,
        inputThresholdInclusive: true,
        inputPerMillion: 2,
        outputPerMillion: 4,
      },
      serviceTierCost: { flex: 0.5 },
      flags: { supportsComputerUse: true, imageModel: 'img-1' },
      thinking: { mode: 'effort', efforts: ['low', 'high'], defaultLevel: 'high' },
      maxContextWindow: 2_000_000,
      contextWindowAuthoritative: true,
      longContextWindowUncapped: true,
      pricingStatus: 'included',
    });
  });

  it('合并新增字段：本次优先、缺失沿用上次、映射逐键合并', () => {
    const merged = mergeDiscoveredModelMetadata(
      {
        serviceTierCost: { priority: 2 },
        flags: { supportsComputerUse: false, hostedImage: true },
        longContext: { inputThreshold: 1_000, inputPerMillion: 1, outputPerMillion: 2 },
        thinking: { mode: 'effort', efforts: ['low'], requiresEffort: false },
        maxContextWindow: 1_000,
      },
      {
        serviceTierCost: { flex: 0.5 },
        flags: { supportsComputerUse: true },
        longContext: { inputThreshold: 2_000, inputPerMillion: 3, outputPerMillion: 6 },
        thinking: { mode: 'budget', efforts: ['high'] },
        maxContextWindow: 2_000,
        contextWindowAuthoritative: true,
      },
    );
    expect(merged?.serviceTierCost).toEqual({ flex: 0.5, priority: 2 });
    expect(merged?.flags).toEqual({ supportsComputerUse: true, hostedImage: true });
    expect(merged?.longContext).toEqual({
      inputThreshold: 2_000,
      inputPerMillion: 3,
      outputPerMillion: 6,
    });
    expect(merged?.thinking).toMatchObject({
      mode: 'budget',
      efforts: ['high'],
      requiresEffort: false,
    });
    expect(merged?.maxContextWindow).toBe(2_000);
    expect(merged?.contextWindowAuthoritative).toBe(true);
  });
});

describe('long context multiplier tier', () => {
  it('parse multiplier form', () => {
    const metadata = parseDiscoveredModelMetadata({
      pricing: {
        long_context: {
          input_threshold: 272_000,
          multiplier: 2,
          output_multiplier: 1.5,
        },
      },
    });
    expect(metadata.longContext).toEqual({
      inputThreshold: 272_000,
      inputMultiplier: 2,
      outputMultiplier: 1.5,
    });
  });

  it('normalize multiplier form', () => {
    const normalized = normalizeDiscoveredModelMetadata({
      longContext: {
        inputThreshold: 272_000,
        inputMultiplier: 2,
        outputMultiplier: 1.5,
      },
    });
    expect(normalized?.longContext).toEqual({
      inputThreshold: 272_000,
      inputMultiplier: 2,
      outputMultiplier: 1.5,
    });
  });

  it('drop multiplier tier without threshold', () => {
    expect(
      normalizeDiscoveredModelMetadata({ longContext: { inputMultiplier: 2 } })?.longContext,
    ).toBeUndefined();
  });
});

describe('persistent thinking effort data', () => {
  it('keeps persistent in efforts and maps it to disabled wire value', () => {
    const metadata = parseDiscoveredModelMetadata({
      thinking: {
        mode: 'effort',
        efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'persistent'],
        effort_map: { persistent: 'disabled' },
      },
    });
    expect(metadata.thinking?.efforts).toContain('persistent');
    expect(metadata.thinking?.effortMap?.persistent).toBe('disabled');
  });
});
