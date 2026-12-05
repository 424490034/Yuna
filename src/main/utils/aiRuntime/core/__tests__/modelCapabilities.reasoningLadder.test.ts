/**
 * @jest-environment node
 */
// info 能力解析消费 reasoning 梯度：无元数据时按梯度适配、元数据思考阶梯优先

import { resolveModelCapabilities } from '../modelCapabilities';
import {
  clearDiscoveredModelRegistry,
  registerDiscoveredModelMetadata,
  registerDiscoveredReasoningLadder,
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

describe('resolveModelCapabilities × reasoning 梯度', () => {
  it('无元数据思考阶梯时按发现梯度适配档位与推理能力', () => {
    registerDiscoveredReasoningLadder('ladder-model', {
      efforts: ['low', 'high'],
      defaultEffort: 'high',
      requiresEffort: false,
      source: 'object',
    });

    const caps = resolveModelCapabilities('ladder-model', 'some-custom-vendor');
    expect(caps.supportsReasoning).toBe(true);
    expect(caps.supportedEfforts).toEqual(['low', 'high']);
    expect(caps.thinkingLadder).toMatchObject({
      mode: 'effort',
      efforts: ['low', 'high'],
      defaultLevel: 'high',
    });
  });

  it('强制思考梯度映射 reasoningRequired', () => {
    registerDiscoveredReasoningLadder('native-reasoning-model', {
      efforts: [],
      requiresEffort: true,
      source: 'native',
    });

    const caps = resolveModelCapabilities('native-reasoning-model', 'some-custom-vendor');
    expect(caps.reasoningRequired).toBe(true);
    expect(caps.thinkingLadder).toMatchObject({ mode: 'effort', efforts: [] });
  });

  it('元数据思考阶梯优先于发现梯度', () => {
    registerDiscoveredModelMetadata('prefer-model', {
      thinking: { mode: 'effort', efforts: ['minimal'], requiresEffort: true },
    });
    registerDiscoveredReasoningLadder('prefer-model', {
      efforts: ['low', 'high'],
      requiresEffort: false,
      source: 'object',
    });

    const caps = resolveModelCapabilities('prefer-model', 'some-custom-vendor');
    expect(caps.supportedEfforts).toEqual(['minimal']);
    expect(caps.reasoningRequired).toBe(true);
  });
});
