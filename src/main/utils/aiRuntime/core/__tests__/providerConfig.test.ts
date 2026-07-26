// info Provider 配置类型测试
// info 覆盖：ProviderConfig 接口结构、ProviderCapabilities、CompletionsResult

import type {
  CompletionsResult,
  ProviderCapabilities,
  ProviderConfig,
} from '../types/providerConfig';

describe('ProviderConfig', () => {
  // info ProviderConfig 接口应接受基础字段
  it('should accept basic config fields', () => {
    const config: ProviderConfig = {
      apiKey: 'sk-xxx',
      baseURL: 'https://api.openai.com/v1',
      headers: { 'X-Custom': 'val' },
    };
    expect(config.apiKey).toBe('sk-xxx');
    expect(config.baseURL).toBe('https://api.openai.com/v1');
    expect(config.headers?.['X-Custom']).toBe('val');
  });

  // info endpoint 字段可选
  it('should accept optional endpoint field', () => {
    const config: ProviderConfig = {
      apiKey: 'sk-xxx',
      baseURL: 'https://api.openai.com/v1',
      endpoint: 'chat/completions',
    };
    expect(config.endpoint).toBe('chat/completions');
  });

  // info 最小 ProviderConfig（仅 apiKey）
  it('should accept minimal config with only apiKey', () => {
    const config: ProviderConfig = {
      apiKey: 'sk-xxx',
    };
    expect(config.apiKey).toBe('sk-xxx');
    expect(config.baseURL).toBeUndefined();
  });
});

describe('ProviderCapabilities', () => {
  // info 所有能力标志可全部为 true
  it('should accept all flags true', () => {
    const caps: ProviderCapabilities = {
      enableReasoning: true,
      enableWebSearch: true,
      enableGenerateImage: true,
      enableUrlContext: true,
    };
    expect(caps.enableReasoning).toBe(true);
    expect(caps.enableWebSearch).toBe(true);
    expect(caps.enableGenerateImage).toBe(true);
    expect(caps.enableUrlContext).toBe(true);
  });

  // info 所有能力标志可全部为 false
  it('should accept all flags false', () => {
    const caps: ProviderCapabilities = {
      enableReasoning: false,
      enableWebSearch: false,
      enableGenerateImage: false,
      enableUrlContext: false,
    };
    expect(caps.enableReasoning).toBe(false);
  });
});

describe('CompletionsResult', () => {
  // info CompletionsResult 应包含 getText 函数
  it('should accept getText function', () => {
    const result: CompletionsResult = {
      getText: () => 'hello',
    };
    expect(result.getText()).toBe('hello');
  });

  // info usage 字段可选
  it('should accept optional usage', () => {
    const result: CompletionsResult = {
      getText: () => 'hello',
      usage: { totalTokens: 100 },
    };
    expect(result.usage?.totalTokens).toBe(100);
  });

  // info 无 usage 时为 undefined
  it('should have undefined usage when not provided', () => {
    const result: CompletionsResult = {
      getText: () => 'hello',
    };
    expect(result.usage).toBeUndefined();
  });
});
