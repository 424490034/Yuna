// info Provider 配置解析单元测试

import { resolveProviderConfig, getDefaultEndpointConfig } from '../config';
import { EndpointType } from '../extensions/types';
import type { ProviderDefinition } from '../extensions/types';

// info 创建测试用 Provider 定义
function createTestProvider(overrides: Partial<ProviderDefinition> = {}): ProviderDefinition {
  return {
    id: 'test-provider',
    name: 'Test Provider',
    defaultChatEndpoint: EndpointType.OPENAI_CHAT_COMPLETIONS,
    endpointConfigs: {
      [EndpointType.OPENAI_CHAT_COMPLETIONS]: {
        baseUrl: 'https://api.test.com/v1',
        adapterFamily: 'openai',
      },
    },
    ...overrides,
  };
}

describe('resolveProviderConfig', () => {
  // info 应正确解析基本配置
  it('should resolve basic provider config', () => {
    const provider = createTestProvider();
    const config = resolveProviderConfig(provider, 'gpt-4');

    expect(config.providerKey).toBe('test-provider');
    expect(config.modelId).toBe('gpt-4');
    expect(config.modelRef).toBe('test-provider/gpt-4');
    expect(config.baseUrl).toBe('https://api.test.com/v1');
    expect(config.vendorId).toBe('test-provider');
  });

  // info 默认端点类型应为 openai-completions
  it('should use openai-completions as default protocol', () => {
    const provider = createTestProvider();
    const config = resolveProviderConfig(provider, 'gpt-4');

    expect(config.apiProtocol).toBe('openai-completions');
  });

  // info anthropic 端点应映射为 anthropic-messages 协议
  it('should map anthropic endpoint to anthropic-messages protocol', () => {
    const provider = createTestProvider({
      defaultChatEndpoint: EndpointType.ANTHROPIC_MESSAGES,
      endpointConfigs: {
        [EndpointType.ANTHROPIC_MESSAGES]: {
          baseUrl: 'https://api.anthropic.com',
          adapterFamily: 'anthropic',
        },
      },
    });
    const config = resolveProviderConfig(provider, 'claude-3');

    expect(config.apiProtocol).toBe('anthropic-messages');
    expect(config.baseUrl).toBe('https://api.anthropic.com');
  });

  // info gemini 端点应映射为 google-gemini 协议
  it('should map gemini endpoint to google-gemini protocol', () => {
    const provider = createTestProvider({
      defaultChatEndpoint: EndpointType.GOOGLE_GEMINI,
    });
    const config = resolveProviderConfig(provider, 'gemini-pro');

    expect(config.apiProtocol).toBe('google-gemini');
  });

  // info openai-responses 端点应映射为 openai-responses 协议
  it('should map openai-responses endpoint to openai-responses protocol', () => {
    const provider = createTestProvider({
      defaultChatEndpoint: EndpointType.OPENAI_RESPONSES,
    });
    const config = resolveProviderConfig(provider, 'gpt-4o');

    expect(config.apiProtocol).toBe('openai-responses');
  });

  // info 未设置 endpointConfigs 时 baseUrl 应为空
  it('should return empty baseUrl when no endpoint configs', () => {
    const provider = createTestProvider({ endpointConfigs: undefined });
    const config = resolveProviderConfig(provider, 'gpt-4');

    expect(config.baseUrl).toBe('');
  });

  // info 未设置 defaultChatEndpoint 时应使用默认值
  it('should use default endpoint type when not specified', () => {
    const provider = createTestProvider({ defaultChatEndpoint: undefined });
    const config = resolveProviderConfig(provider, 'gpt-4');

    expect(config.apiProtocol).toBe('openai-completions');
  });
});

describe('getDefaultEndpointConfig', () => {
  // info 应返回正确的端点类型和 baseUrl
  it('should return correct endpoint type and baseUrl', () => {
    const provider = createTestProvider();
    const config = getDefaultEndpointConfig(provider);

    expect(config.endpointType).toBe(EndpointType.OPENAI_CHAT_COMPLETIONS);
    expect(config.baseUrl).toBe('https://api.test.com/v1');
    expect(config.adapterFamily).toBe('openai');
  });

  // info 未设置 endpointConfigs 时应返回空 baseUrl 和默认 adapterFamily
  it('should return empty baseUrl when no config', () => {
    const provider = createTestProvider({ endpointConfigs: undefined });
    const config = getDefaultEndpointConfig(provider);

    expect(config.baseUrl).toBe('');
    expect(config.adapterFamily).toBe('openai');
  });
});