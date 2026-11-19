/** modelFactory opencode 网关会话头接线单测：必须按线程复用，禁止全部落到模块级兜底会话。 */
jest.mock('../nativeLanguageModel', () => ({
  createNativeLanguageModel: jest.fn((options: { modelId?: string }) => ({
    modelId: options.modelId ?? 'stub',
    provider: 'openai-completions',
    specificationVersion: 'v3',
    doGenerate: async () => ({ finishReason: 'stop', content: [], warnings: [] }),
    doStream: async () => {
      throw new Error('not used');
    },
  })),
}));

import { createNativeLanguageModel } from '../nativeLanguageModel';
import { createLanguageModel } from '../modelFactory';
import type { AIAssistantRuntimeConfig } from '../types';

/** 构造 opencode Go 网关的最小配置。 */
function buildConfig(sessionAffinityId: string): AIAssistantRuntimeConfig {
  return {
    providerKey: 'custom',
    accountId: 'acc-1',
    vendorId: 'custom',
    modelId: 'deepseek-v4.1-flash',
    modelRef: 'custom/deepseek-v4.1-flash',
    baseUrl: 'https://opencode.ai/zen/go',
    apiKey: 'sk-test',
    apiProtocol: 'openai-completions',
    sessionAffinityId,
    compatContext: {
      providerKey: 'custom',
      vendorId: 'custom',
      modelId: 'deepseek-v4.1-flash',
      apiProtocol: 'openai-completions',
      baseUrl: 'https://opencode.ai/zen/go',
      family: 'deepseek',
    },
  };
}

/** 读取最近一次 native model 的 headers。 */
function getCapturedHeaders(): Record<string, string> {
  const mocked = jest.mocked(createNativeLanguageModel);
  const lastCall = mocked.mock.calls[mocked.mock.calls.length - 1];
  return (lastCall?.[0] as { headers?: Record<string, string> }).headers ?? {};
}

describe('createLanguageModel opencode 会话头', () => {
  it('同一线程复用同一 x-opencode-session', () => {
    createLanguageModel(buildConfig('thread-session-a'));
    const first = getCapturedHeaders()['x-opencode-session'];
    createLanguageModel(buildConfig('thread-session-a'));
    const second = getCapturedHeaders()['x-opencode-session'];
    expect(first).toMatch(/^ses_/);
    expect(second).toBe(first);
  });

  it('不同线程生成不同 x-opencode-session', () => {
    createLanguageModel(buildConfig('thread-session-b'));
    const first = getCapturedHeaders()['x-opencode-session'];
    createLanguageModel(buildConfig('thread-session-c'));
    const second = getCapturedHeaders()['x-opencode-session'];
    expect(first).toMatch(/^ses_/);
    expect(second).toMatch(/^ses_/);
    expect(second).not.toBe(first);
  });
});
