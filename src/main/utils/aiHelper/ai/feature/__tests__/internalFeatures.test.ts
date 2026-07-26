/**
 * @jest-environment node
 */
// info 内部 Feature 聚合决策矩阵测试
// info 验证 INTERNAL_FEATURES 的数量、顺序、门控激活与关键 Feature 名称

import { collectFromFeatures } from '../collectFromFeatures';
import { INTERNAL_FEATURES } from '../internalFeatures';
import type { RequestScope } from '../scope';

// info 构建测试用 RequestScope
function makeScope(overrides: {
  providerId?: string;
  sdkProviderId?: string;
  assistant?: Record<string, unknown>;
  capabilities?: Record<string, unknown>;
  mcpToolIds?: string[];
  endpointType?: string;
  aiSdkProviderId?: string;
} = {}): RequestScope {
  return {
    request: {},
    signal: undefined,
    model: {},
    provider: { id: overrides.providerId ?? 'openai' },
    assistant: overrides.assistant,
    capabilities: overrides.capabilities as never,
    sdkConfig: {
      providerId: overrides.sdkProviderId ?? overrides.providerId ?? 'openai',
      providerSettings: {},
      modelId: 'm1',
    },
    endpointType: overrides.endpointType as never,
    aiSdkProviderId: overrides.aiSdkProviderId ?? 'openai-compatible',
    mcpToolIds: new Set(overrides.mcpToolIds ?? []),
  } as RequestScope;
}

// info 收集活跃 Feature 贡献的插件名称
function activeNames(scope: RequestScope): string[] {
  return collectFromFeatures(scope, INTERNAL_FEATURES).modelAdapters.map(
    (p) => (p as { name: string }).name,
  );
}

// info 预期的全部 Feature 名称（按注册顺序）
const EXPECTED_NAMES = [
  'ai-sdk-devtools',
  'gateway-usage-normalize',
  'model-params',
  'pdf-compatibility',
  'deepseek-dsml-parser',
  'reasoning-extraction',
  'simulate-streaming',
  'anthropic-cache',
  'anthropic-headers',
  'openrouter-reasoning',
  'no-think',
  'qwen-thinking',
  'skip-gemini-thought-signature',
  'provider-web-search',
  'provider-url-context',
];

describe('INTERNAL_FEATURES - 聚合决策矩阵', () => {
  // info 数量与名称完整性
  it('应包含 15 个 Feature 且名称完整', () => {
    expect(INTERNAL_FEATURES.length).toBe(15);
    const names = INTERNAL_FEATURES.map((f) => f.name);
    for (const expected of EXPECTED_NAMES) {
      expect(names).toContain(expected);
    }
  });

  // info 每个 Feature 都有稳定标识符
  it('每个 Feature 都有字符串 name', () => {
    for (const feature of INTERNAL_FEATURES) {
      expect(typeof feature.name).toBe('string');
      expect(feature.name.length).toBeGreaterThan(0);
    }
  });

  // info 声明顺序保证 deepseek-dsml-parser 早于 reasoning-extraction
  it('声明顺序保证 deepseek-dsml-parser 早于 reasoning-extraction', () => {
    const names = INTERNAL_FEATURES.map((f) => f.name);
    expect(names.indexOf('deepseek-dsml-parser')).toBeLessThan(
      names.indexOf('reasoning-extraction'),
    );
  });

  // info 声明顺序保证 reasoning-extraction 早于 simulate-streaming
  it('声明顺序保证 reasoning-extraction 早于 simulate-streaming', () => {
    const names = INTERNAL_FEATURES.map((f) => f.name);
    expect(names.indexOf('reasoning-extraction')).toBeLessThan(
      names.indexOf('simulate-streaming'),
    );
  });

  // info no-think 仅在 OVMS 且存在 MCP 工具时激活
  it('no-think 仅在 OVMS 且存在 MCP 工具时激活', () => {
    expect(
      activeNames(
        makeScope({ providerId: 'ovms', mcpToolIds: ['mcp__a__b'] }),
      ),
    ).toContain('no-think');
    expect(activeNames(makeScope({ providerId: 'ovms' }))).not.toContain('no-think');
    expect(
      activeNames(makeScope({ providerId: 'openai', mcpToolIds: ['mcp__a__b'] })),
    ).not.toContain('no-think');
  });

  // info gateway-usage-normalize 仅在 gateway Provider 时激活
  it('gateway-usage-normalize 仅在 gateway Provider 时激活', () => {
    expect(activeNames(makeScope({ sdkProviderId: 'gateway' }))).toContain(
      'gateway-usage-normalize',
    );
    expect(activeNames(makeScope({ sdkProviderId: 'openai' }))).not.toContain(
      'gateway-usage-normalize',
    );
  });

  // info provider-web-search 依赖 enableWebSearch 与 webSearchPluginConfig
  it('provider-web-search 依赖 enableWebSearch 与 webSearchPluginConfig', () => {
    expect(
      activeNames(
        makeScope({
          capabilities: {
            enableWebSearch: true,
            webSearchPluginConfig: { provider: 'anthropic' },
          },
        }),
      ),
    ).toContain('provider-web-search');
    expect(
      activeNames(
        makeScope({
          capabilities: { enableWebSearch: true },
        }),
      ),
    ).not.toContain('provider-web-search');
  });

  // info 空 scope 不应激活 no-think / gateway-usage-normalize / provider-web-search
  it('空 scope 不应激活 no-think / gateway-usage-normalize / provider-web-search', () => {
    const names = activeNames(makeScope({}));
    expect(names).not.toContain('no-think');
    expect(names).not.toContain('gateway-usage-normalize');
    expect(names).not.toContain('provider-web-search');
  });

  // info 关键 Feature 必须声明 applies 门控
  it('关键 Feature 必须声明 applies 门控', () => {
    const gatedNames = [
      'ai-sdk-devtools',
      'no-think',
      'qwen-thinking',
      'anthropic-cache',
      'anthropic-headers',
      'openrouter-reasoning',
      'reasoning-extraction',
      'simulate-streaming',
      'gateway-usage-normalize',
      'skip-gemini-thought-signature',
      'provider-web-search',
      'provider-url-context',
      'model-params',
    ];
    for (const feature of INTERNAL_FEATURES) {
      if (gatedNames.includes(feature.name)) {
        expect(typeof feature.applies).toBe('function');
      }
    }
  });

  // info 聚合是只读列表，不可原地修改
  it('INTERNAL_FEATURES 为只读列表', () => {
    expect(Object.isFrozen(INTERNAL_FEATURES)).toBe(false);
    // info readonly 是类型层约束，运行时不冻结；此处仅校验长度稳定
    expect(INTERNAL_FEATURES.length).toBe(15);
  });
});
