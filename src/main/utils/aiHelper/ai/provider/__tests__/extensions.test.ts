/**
 * @jest-environment node
 */
// info extensions.ts 单元测试
// info 覆盖 registerProviderExtensions 注册逻辑、幂等性、别名解析

import { ExtensionRegistry } from '../../../aiCore/core/providers/core/ExtensionRegistry';
import { ProviderExtension } from '../../../aiCore/core/providers/core/ProviderExtension';

import {
  registerProviderExtensions,
  additionalExtensions,
  GitHubCopilotProviderSettings,
  VoyageProviderSettings,
} from '../extensions';

// info 创建空 Registry 辅助函数
function createRegistry(): ExtensionRegistry {
  return new ExtensionRegistry();
}

describe('additionalExtensions', () => {
  it('包含 4 个扩展', () => {
    expect(additionalExtensions).toHaveLength(4);
  });

  it('包含正确的 provider 名称', () => {
    const names = additionalExtensions.map((ext) => ext.config.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'google-vertex-maas',
        'github-copilot',
        'ollama',
        'voyage',
      ]),
    );
  });
});

describe('registerProviderExtensions', () => {
  it('将 4 个扩展注册到 Registry', () => {
    const registry = createRegistry();

    registerProviderExtensions(registry);

    expect(registry.has('google-vertex-maas')).toBe(true);
    expect(registry.has('github-copilot')).toBe(true);
    expect(registry.has('ollama')).toBe(true);
    expect(registry.has('voyage')).toBe(true);
  });

  it('注册别名可正确解析', () => {
    const registry = createRegistry();

    registerProviderExtensions(registry);

    // info google-vertex-maas 别名
    expect(registry.has('vertexai-maas')).toBe(true);
    // info github-copilot 别名
    expect(registry.has('copilot')).toBe(true);
    expect(registry.has('github-copilot-openai-compatible')).toBe(true);
    // info voyage 别名
    expect(registry.has('voyageai')).toBe(true);
  });

  it('通过别名可获取对应 Extension', () => {
    const registry = createRegistry();

    registerProviderExtensions(registry);

    const extByAlias = registry.get('copilot');
    const extByName = registry.get('github-copilot');

    expect(extByAlias).toBeDefined();
    expect(extByName).toBeDefined();
    expect(extByAlias).toBe(extByName);
  });

  it('幂等 - 重复调用不抛出错误', () => {
    const registry = createRegistry();

    // info 第一次注册
    expect(() => registerProviderExtensions(registry)).not.toThrow();
    // info 第二次注册应跳过已存在的扩展
    expect(() => registerProviderExtensions(registry)).not.toThrow();

    // info 验证仍然只有 4 个扩展
    expect(registry.getAll()).toHaveLength(4);
  });

  it('返回传入的 Registry 实例（支持链式调用）', () => {
    const registry = createRegistry();

    const result = registerProviderExtensions(registry);

    expect(result).toBe(registry);
  });

  it('getAllProviderIds 包含所有名称和别名', () => {
    const registry = createRegistry();

    registerProviderExtensions(registry);

    const allIds = registry.getAllProviderIds();

    // info 4 个主名称 + 5 个别名
    expect(allIds).toEqual(
      expect.arrayContaining([
        'google-vertex-maas',
        'vertexai-maas',
        'github-copilot',
        'copilot',
        'github-copilot-openai-compatible',
        'ollama',
        'voyage',
        'voyageai',
      ]),
    );
  });

  it('不影响已注册的其他扩展', () => {
    const registry = createRegistry();

    // info 手动注册一个自定义扩展
    const customExt = ProviderExtension.create({
      name: 'custom-test-provider',
      create: () => ({}),
    });
    registry.register(customExt);

    // info 注册额外扩展
    registerProviderExtensions(registry);

    // info 原有扩展仍然存在
    expect(registry.has('custom-test-provider')).toBe(true);
    // info 新扩展也已注册
    expect(registry.has('ollama')).toBe(true);
  });
});

describe('Provider Extension 配置', () => {
  it('Google Vertex MaaS 配置正确', () => {
    const registry = createRegistry();
    registerProviderExtensions(registry);

    const ext = registry.get('google-vertex-maas');
    expect(ext).toBeDefined();
    expect(ext?.config.name).toBe('google-vertex-maas');
    expect(ext?.config.supportsImageGeneration).toBe(false);
  });

  it('GitHub Copilot 配置正确', () => {
    const registry = createRegistry();
    registerProviderExtensions(registry);

    const ext = registry.get('github-copilot');
    expect(ext).toBeDefined();
    expect(ext?.config.name).toBe('github-copilot');
    expect(ext?.config.supportsImageGeneration).toBe(false);
  });

  it('Ollama 配置正确', () => {
    const registry = createRegistry();
    registerProviderExtensions(registry);

    const ext = registry.get('ollama');
    expect(ext).toBeDefined();
    expect(ext?.config.name).toBe('ollama');
    expect(ext?.config.supportsImageGeneration).toBe(true);
  });

  it('Voyage 配置正确', () => {
    const registry = createRegistry();
    registerProviderExtensions(registry);

    const ext = registry.get('voyage');
    expect(ext).toBeDefined();
    expect(ext?.config.name).toBe('voyage');
    expect(ext?.config.supportsImageGeneration).toBe(false);
  });
});

describe('类型导出', () => {
  it('GitHubCopilotProviderSettings 类型可用', () => {
    const settings: GitHubCopilotProviderSettings = {
      apiKey: 'test-key',
      baseURL: 'https://example.com',
      headers: { 'X-Custom': 'value' },
    };

    expect(settings.apiKey).toBe('test-key');
  });

  it('VoyageProviderSettings 类型可用', () => {
    const settings: VoyageProviderSettings = {
      apiKey: 'test-key',
      baseURL: 'https://example.com',
    };

    expect(settings.apiKey).toBe('test-key');
  });
});
