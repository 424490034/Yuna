/**
 * modelFactory Anthropic SDK 路径版本覆盖接线单测
 *
 * 锁定 createAnthropic headers：未配置零注入（SDK 内置缺省不变）、
 * 配置 anthropicApiVersion 时覆盖 anthropic-version 头。
 */

// info 替身 @ai-sdk/anthropic：捕获 createAnthropic 选项并返回最小模型桩
jest.mock('@ai-sdk/anthropic', () => {
  const buildProvider = () => {
    const provider = (modelId: string) => ({
      modelId,
      provider: 'anthropic.messages',
      specificationVersion: 'v3',
      doGenerate: async () => ({ finishReason: 'stop', content: [], warnings: [] }),
      doStream: async () => {
        throw new Error('not used');
      },
    });
    return provider;
  };
  return { createAnthropic: jest.fn(buildProvider) };
});

// info 替身连接预热：单测内零网络行为
jest.mock('../connectionPrewarmCore', () => ({
  prewarmConnectionInBackground: () => {},
}));

import { createAnthropic } from '@ai-sdk/anthropic';
import { createLanguageModel } from '../modelFactory';
import type { AIAssistantRuntimeConfig } from '../types';

/** 构造 Anthropic 协议的最小运行时配置 */
function buildAnthropicConfig(overrides?: Partial<AIAssistantRuntimeConfig>): AIAssistantRuntimeConfig {
  return {
    providerKey: 'anthropic',
    accountId: 'acc-1',
    vendorId: 'anthropic',
    modelId: 'claude-opus-4-6',
    modelRef: 'anthropic/claude-opus-4-6',
    baseUrl: 'https://api.anthropic.com/v1',
    apiKey: 'sk-test',
    apiProtocol: 'anthropic-messages',
    compatContext: {
      providerKey: 'anthropic',
      vendorId: 'anthropic',
      modelId: 'claude-opus-4-6',
      apiProtocol: 'anthropic-messages',
      baseUrl: 'https://api.anthropic.com/v1',
      family: 'anthropic',
    },
    ...overrides,
  };
}

/** 读取最近一次 createAnthropic 调用的 headers 选项 */
function getCapturedHeaders(): Record<string, string> {
  const mocked = jest.mocked(createAnthropic);
  const lastCall = mocked.mock.calls[mocked.mock.calls.length - 1];
  return (lastCall?.[0] as { headers?: Record<string, string> }).headers ?? {};
}

describe('createLanguageModel anthropic 版本覆盖接线', () => {
  it('未配置版本时 createAnthropic 头零注入 anthropic-version', () => {
    createLanguageModel(buildAnthropicConfig());
    expect(getCapturedHeaders()['anthropic-version']).toBeUndefined();
  });

  it('配置 2026-10-21 覆盖时 createAnthropic 头携带覆盖版本', () => {
    createLanguageModel(buildAnthropicConfig({ anthropicApiVersion: '2026-10-21' }));
    expect(getCapturedHeaders()['anthropic-version']).toBe('2026-10-21');
  });

  it('非法版本配置时不注入 anthropic-version 头（回退 SDK 内置缺省）', () => {
    createLanguageModel(buildAnthropicConfig({ anthropicApiVersion: '2099-01-01' }));
    expect(getCapturedHeaders()['anthropic-version']).toBeUndefined();
  });
});
