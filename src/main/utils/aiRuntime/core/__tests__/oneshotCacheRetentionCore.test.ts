// info 一次性调用缓存保留策略单测：支持 provider 关闭写缓存、不支持 provider 安全回退
import type { AIAssistantRuntimeConfig } from '../types';
import {
  buildOneshotModelConfig,
  ONESHOT_CACHE_RETENTION,
  resolveOneshotCacheRetention,
  supportsOneshotCacheRetention,
} from '../oneshotCacheRetentionCore';

/** 构造测试用运行时配置 */
function buildConfig(
  overrides: Partial<AIAssistantRuntimeConfig> = {},
): AIAssistantRuntimeConfig {
  return {
    providerKey: 'test-provider',
    accountId: 'test-account',
    modelId: 'test-model',
    modelRef: 'test-provider/test-model',
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'test-key',
    apiProtocol: 'openai-completions',
    vendorId: 'custom',
    ...overrides,
  };
}

describe('oneshotCacheRetentionCore', () => {
  it('会话亲和端点（Morph）支持并注入 none', () => {
    const config = buildConfig({
      vendorId: 'morph',
      baseUrl: 'https://api.morphllm.com/v1',
    });

    expect(supportsOneshotCacheRetention(config)).toBe(true);
    const resolution = resolveOneshotCacheRetention(config);
    expect(resolution.supported).toBe(true);
    expect(resolution.unsupportedReason).toBeUndefined();
    expect(resolution.config.cacheRetention).toBe(ONESHOT_CACHE_RETENTION);
    // info 原配置不被就地修改
    expect(config.cacheRetention).toBeUndefined();
  });

  it('Anthropic 消息协议支持（一次性调用本就不注入 cache_control）', () => {
    const config = buildConfig({
      vendorId: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      apiProtocol: 'anthropic-messages',
    });

    expect(supportsOneshotCacheRetention(config)).toBe(true);
    expect(buildOneshotModelConfig(config).cacheRetention).toBe(ONESHOT_CACHE_RETENTION);
    expect(config.cacheRetention).toBeUndefined();
  });

  it('不支持关闭缓存的 provider 原样返回并记录原因', () => {
    const config = buildConfig({
      vendorId: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      apiProtocol: 'openai-completions',
    });

    expect(supportsOneshotCacheRetention(config)).toBe(false);
    const resolution = resolveOneshotCacheRetention(config);
    expect(resolution.supported).toBe(false);
    expect(resolution.config).toBe(config);
    expect(resolution.config.cacheRetention).toBeUndefined();
    expect(resolution.unsupportedReason).toBeTruthy();
  });

  it('Google Gemini 自动缓存协议不伪造关闭开关', () => {
    const config = buildConfig({
      vendorId: 'google',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiProtocol: 'google-gemini',
    });

    expect(supportsOneshotCacheRetention(config)).toBe(false);
    expect(buildOneshotModelConfig(config)).toBe(config);
  });
});
