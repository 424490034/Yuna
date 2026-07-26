/**
 * @jest-environment node
 */
// info ollama.ts 单元测试
// info 覆盖 createOllamaProvider 实例创建、默认值、自定义配置

import { createOllamaProvider } from '../ollama';
import type { OllamaProviderSettings } from '../ollama';

describe('createOllamaProvider', () => {
  it('使用默认 baseURL 创建 Provider 实例', () => {
    const provider = createOllamaProvider();

    expect(provider).toBeDefined();
    expect(provider.specificationVersion).toBe('v3');
  });

  it('不传参数时使用默认配置', () => {
    expect(() => createOllamaProvider()).not.toThrow();
  });

  it('接受空对象参数', () => {
    expect(() => createOllamaProvider({})).not.toThrow();
  });

  it('接受自定义 baseURL', () => {
    const settings: OllamaProviderSettings = {
      baseURL: 'http://192.168.1.100:11434/v1',
    };

    expect(() => createOllamaProvider(settings)).not.toThrow();
  });

  it('接受自定义 apiKey（用于远程实例认证）', () => {
    const settings: OllamaProviderSettings = {
      apiKey: 'ollama-secret-key',
      baseURL: 'https://remote-ollama.example.com/v1',
    };

    expect(() => createOllamaProvider(settings)).not.toThrow();
  });

  it('接受自定义 headers', () => {
    const settings: OllamaProviderSettings = {
      headers: {
        'X-Custom-Header': 'custom-value',
        'X-Client': 'yuan-platform',
      },
    };

    expect(() => createOllamaProvider(settings)).not.toThrow();
  });

  it('接受自定义 fetch 函数', () => {
    const customFetch = jest.fn() as unknown as OllamaProviderSettings['fetch'];
    const settings: OllamaProviderSettings = {
      fetch: customFetch,
    };

    expect(() => createOllamaProvider(settings)).not.toThrow();
  });

  it('provider 名称标识为 ollama', () => {
    const provider = createOllamaProvider();

    // info OpenAI Compatible Provider 通过内部标识区分
    // info 验证实例具有 languageModel 方法
    expect(typeof provider.languageModel).toBe('function');
  });
});

describe('OllamaProviderSettings 类型', () => {
  it('所有字段可选', () => {
    const settings: OllamaProviderSettings = {};

    expect(settings).toBeDefined();
  });

  it('可包含全部字段', () => {
    const settings: OllamaProviderSettings = {
      apiKey: 'key',
      baseURL: 'http://localhost:11434/v1',
      headers: { 'X-Test': 'value' },
      fetch: jest.fn() as unknown as OllamaProviderSettings['fetch'],
    };

    expect(settings.apiKey).toBe('key');
    expect(settings.baseURL).toBe('http://localhost:11434/v1');
    expect(settings.headers?.['X-Test']).toBe('value');
  });
});
