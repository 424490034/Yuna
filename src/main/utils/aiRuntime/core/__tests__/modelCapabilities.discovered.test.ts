/**
 * @jest-environment node
 */
// info 能力解析接入发现元数据：发现值优先于模式规则，缺失字段逐位回退

import { resolveModelCapabilities } from '../modelCapabilities';
import {
  clearDiscoveredModelRegistry,
  registerDiscoveredModelMetadata,
} from '../../../aiHelper/ai/provider/discoveredModelRegistry';
import {
  ensureProviderModelCatalogHydrated,
  resetProviderModelCatalogHydrationForTest,
} from '../../../aiHelper/ai/provider/providerModelCatalogStore';

beforeEach(() => {
  // info 先完成一次性目录水合，再清空索引，避免注册值被水合清空
  resetProviderModelCatalogHydrationForTest();
  ensureProviderModelCatalogHydrated();
  clearDiscoveredModelRegistry();
});

afterEach(() => {
  clearDiscoveredModelRegistry();
});

describe('resolveModelCapabilities × 发现元数据', () => {
  it('未知模型使用发现到的上下文/输出/能力位', () => {
    registerDiscoveredModelMetadata('custom-model-xyz', {
      contextWindow: 999_999,
      maxOutputTokens: 12_345,
      supportsVision: true,
      supportsReasoning: true,
      supportsTools: false,
    });

    const caps = resolveModelCapabilities('custom-model-xyz', 'some-custom-vendor');
    expect(caps.contextWindow).toBe(999_999);
    expect(caps.maxOutputTokens).toBe(12_345);
    expect(caps.supportsVision).toBe(true);
    expect(caps.supportsReasoning).toBe(true);
    expect(caps.supportsTools).toBe(false);
  });

  it('发现值优先于模式规则，未提供字段沿用规则值', () => {
    registerDiscoveredModelMetadata('gpt-5', { supportsVision: false });

    const caps = resolveModelCapabilities('gpt-5', 'openai');
    expect(caps.supportsVision).toBe(false);
    // info 模式规则值保持：上下文窗口与推理能力未被发现值覆盖
    expect(caps.contextWindow).toBe(272_000);
    expect(caps.supportsReasoning).toBe(true);
  });

  it('无发现元数据时行为与既有模式推断一致', () => {
    const caps = resolveModelCapabilities('gpt-4o', 'openai');
    expect(caps.contextWindow).toBe(128_000);
    expect(caps.supportsVision).toBe(true);
  });

  it('命名空间模型 id 按纯模型名命中发现值', () => {
    registerDiscoveredModelMetadata('custom-model-xyz', { contextWindow: 55_555 });
    expect(resolveModelCapabilities('relay/custom-model-xyz', 'vendor').contextWindow).toBe(55_555);
  });

  it('发现能力标志与扩展上下文元数据映射到能力位', () => {
    registerDiscoveredModelMetadata('catalog-flag-model', {
      flags: {
        supportsComputerUse: true,
        hostedImage: true,
        imageModel: 'img-1',
        webSearchModel: 'search-1',
        omitMaxOutputTokens: true,
        requiresGlyphTokenization: true,
        toolSchemasInContext: true,
        requiresToolResultImageHoisting: true,
        supportsAssistantPrefill: true,
      },
      maxContextWindow: 2_000_000,
      contextWindowAuthoritative: true,
      longContextWindowUncapped: true,
    });

    const caps = resolveModelCapabilities('catalog-flag-model', 'some-custom-vendor');
    expect(caps.supportsComputerUse).toBe(true);
    expect(caps.hostedImage).toBe(true);
    expect(caps.imageModel).toBe('img-1');
    expect(caps.webSearchModel).toBe('search-1');
    expect(caps.omitMaxOutputTokens).toBe(true);
    expect(caps.requiresGlyphTokenization).toBe(true);
    expect(caps.toolSchemasInContext).toBe(true);
    expect(caps.requiresToolResultImageHoisting).toBe(true);
    expect(caps.supportsAssistantPrefill).toBe(true);
    expect(caps.maxContextWindow).toBe(2_000_000);
    expect(caps.contextWindowAuthoritative).toBe(true);
    expect(caps.longContextWindowUncapped).toBe(true);
  });

  it('发现思考阶梯映射可用档位与强制思考标记', () => {
    registerDiscoveredModelMetadata('catalog-thinking-model', {
      thinking: { mode: 'effort', efforts: ['low', 'high'], requiresEffort: true },
    });

    const caps = resolveModelCapabilities('catalog-thinking-model', 'some-custom-vendor');
    expect(caps.supportedEfforts).toEqual(['low', 'high']);
    expect(caps.reasoningRequired).toBe(true);
    expect(caps.thinkingLadder).toMatchObject({ mode: 'effort', efforts: ['low', 'high'] });
  });
});
