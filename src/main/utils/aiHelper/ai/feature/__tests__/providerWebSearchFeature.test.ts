/**
 * @jest-environment node
 */
// info Provider 原生网络搜索 Feature 单元测试
// info 覆盖 applies 门控（enableWebSearch + webSearchPluginConfig）与 configureContext 注入

import { providerWebSearchFeature } from '../providerWebSearchFeature';
import type { RequestScope } from '../scope';

// info 简化的插件形态
interface PluginLike {
  name: string;
  enforce?: string;
  configureContext?: (context: Record<string, unknown>) => void;
}

// info 构建测试用 RequestScope
function makeScope(overrides: {
  capabilities?: Record<string, unknown>;
} = {}): RequestScope {
  return {
    request: {},
    signal: undefined,
    model: {},
    provider: { id: 'openai' },
    assistant: undefined,
    capabilities: overrides.capabilities as never,
    sdkConfig: {
      providerId: 'openai',
      providerSettings: {},
      modelId: 'm1',
    },
    endpointType: undefined,
    aiSdkProviderId: 'openai-compatible',
    mcpToolIds: new Set<string>(),
  } as RequestScope;
}

// info 从 feature 取出插件
function getPlugin(scope: RequestScope): PluginLike {
  const plugins = providerWebSearchFeature.contributeModelAdapters!(scope);
  return plugins[0] as PluginLike;
}

describe('providerWebSearchFeature', () => {
  // info 标识符
  it('name 应为 provider-web-search', () => {
    expect(providerWebSearchFeature.name).toBe('provider-web-search');
  });

  // info enableWebSearch=true 且 config 存在时激活
  it('enableWebSearch 为 true 且 webSearchPluginConfig 存在时激活', () => {
    const scope = makeScope({
      capabilities: {
        enableWebSearch: true,
        webSearchPluginConfig: { provider: 'anthropic' },
      },
    });
    expect(providerWebSearchFeature.applies!(scope)).toBe(true);
  });

  // info enableWebSearch=false 不激活
  it('enableWebSearch 为 false 时不激活', () => {
    const scope = makeScope({
      capabilities: {
        enableWebSearch: false,
        webSearchPluginConfig: { provider: 'anthropic' },
      },
    });
    expect(providerWebSearchFeature.applies!(scope)).toBe(false);
  });

  // info 缺少 webSearchPluginConfig 不激活
  it('缺少 webSearchPluginConfig 时不激活', () => {
    const scope = makeScope({
      capabilities: { enableWebSearch: true },
    });
    expect(providerWebSearchFeature.applies!(scope)).toBe(false);
  });

  // info capabilities 为 undefined 不激活
  it('capabilities 为 undefined 时不激活', () => {
    const scope = makeScope({});
    expect(providerWebSearchFeature.applies!(scope)).toBe(false);
  });

  // info 返回单个前置插件
  it('contributeModelAdapters 返回单个前置插件', () => {
    const scope = makeScope({
      capabilities: {
        enableWebSearch: true,
        webSearchPluginConfig: { provider: 'gemini' },
      },
    });
    const plugins = providerWebSearchFeature.contributeModelAdapters!(scope);
    expect(plugins).toHaveLength(1);
    const plugin = plugins[0] as PluginLike;
    expect(plugin.name).toBe('provider-web-search');
    expect(plugin.enforce).toBe('pre');
  });

  // info configureContext 注入 webSearchPluginConfig 与 enableProviderWebSearch
  it('configureContext 注入 webSearchPluginConfig 与 enableProviderWebSearch', () => {
    const config = { provider: 'anthropic', maxResults: 5 };
    const scope = makeScope({
      capabilities: {
        enableWebSearch: true,
        webSearchPluginConfig: config,
      },
    });
    const plugin = getPlugin(scope);
    const ctx: Record<string, unknown> = {};
    plugin.configureContext!(ctx);
    expect(ctx.webSearchPluginConfig).toEqual(config);
    expect(ctx.enableProviderWebSearch).toBe(true);
  });

  // info config 为 undefined 时仅设置 enableProviderWebSearch
  it('config 为 undefined 时仅设置 enableProviderWebSearch', () => {
    // info 构造 config 缺失但 enableWebSearch 为真的场景（边界保护）
    const scope = makeScope({
      capabilities: {
        enableWebSearch: true,
        webSearchPluginConfig: undefined,
      },
    });
    // info applies 会因 config 缺失返回 false，但贡献器仍可手动调用验证边界
    const plugins = providerWebSearchFeature.contributeModelAdapters!(scope);
    const plugin = plugins[0] as PluginLike;
    const ctx: Record<string, unknown> = {};
    plugin.configureContext!(ctx);
    expect(ctx.enableProviderWebSearch).toBe(true);
    expect(ctx.webSearchPluginConfig).toBeUndefined();
  });
});
