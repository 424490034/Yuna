/**
 * modelFactory 接入单测：新 Provider 无凭据时在请求前被门控拦截
 */
import { createLanguageModel } from '../../../../../aiRuntime/core/modelFactory';
import type { AIAssistantRuntimeConfig } from '../../../../../aiRuntime/core/types';

/** 构造新 Provider 的最小配置（apiKey 为空） */
function buildConfig(vendorId: string): AIAssistantRuntimeConfig {
  return {
    providerKey: vendorId,
    accountId: `${vendorId}-account`,
    vendorId,
    modelId: 'test-model',
    modelRef: `${vendorId}/test-model`,
    baseUrl: '',
    apiKey: '',
    apiProtocol: 'openai-completions',
  };
}

describe('modelFactory 新 Provider 凭据门控', () => {
  it('Kiro 无凭据时抛出可读错误，不进入模型创建', () => {
    const saved = process.env.KIRO_API_KEY;
    delete process.env.KIRO_API_KEY;
    try {
      expect(() => createLanguageModel(buildConfig('kiro'))).toThrow(/Kiro/);
    } finally {
      if (saved === undefined) {
        delete process.env.KIRO_API_KEY;
      } else {
        process.env.KIRO_API_KEY = saved;
      }
    }
  });

  it('既有 Provider 不受新门控影响', () => {
    const config: AIAssistantRuntimeConfig = {
      ...buildConfig('custom'),
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test',
      compatContext: {
        providerKey: 'custom',
        vendorId: 'custom',
        modelId: 'test-model',
        apiProtocol: 'openai-completions',
        baseUrl: 'https://api.openai.com/v1',
        family: 'openai',
      },
    };
    expect(() => createLanguageModel(config)).not.toThrow(/缺少可用凭据/);
  });
});
