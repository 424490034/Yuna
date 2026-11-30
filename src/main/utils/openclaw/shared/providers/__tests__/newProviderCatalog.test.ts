// info 新 provider 接入面测试：枚举、注册表定义与 glm-5.4 静态兜底

import {
  BUILTIN_PROVIDER_TYPES,
  type ProviderType,
} from '../types';
import {
  getProviderBackendConfig,
  getProviderDefaultModel,
  getProviderDefinition,
  getProviderEnvVar,
} from '../registry';

describe('新 provider 接入面', () => {
  it('refuseless/arkanecloud 同时进入内置与可建账户枚举', () => {
    const builtin = BUILTIN_PROVIDER_TYPES as readonly string[];
    expect(builtin).toContain('refuseless');
    expect(builtin).toContain('arkanecloud');
    const accountTypes: ProviderType[] = ['refuseless', 'arkanecloud'];
    expect(accountTypes).toHaveLength(2);
  });

  it('refuseless 注册表定义携带 key、基址与种子模型', () => {
    const definition = getProviderDefinition('refuseless');
    expect(definition).toMatchObject({
      envVar: 'REFUSELESS_API_KEY',
      defaultModelId: 'glm-5.3-abliterated',
      category: 'compatible',
    });
    const config = getProviderBackendConfig('refuseless');
    expect(config).toMatchObject({
      baseUrl: 'https://api.refuseless.com/v1',
      api: 'openai-completions',
      apiKeyEnv: 'REFUSELESS_API_KEY',
    });
    expect(config?.models?.map((model) => model.id)).toEqual(
      expect.arrayContaining([
        'glm-5.3-abliterated',
        'deepseek-v4.1-flash-abliterated',
        'kimi-k3.1-pro',
        'minimax-m3.1-flash',
        'gemma-4-26b-storyteller',
      ]),
    );
    expect(getProviderEnvVar('refuseless')).toBe('REFUSELESS_API_KEY');
  });

  it('arkanecloud 注册表定义按动态发现提供默认模型', () => {
    const definition = getProviderDefinition('arkanecloud');
    expect(definition).toMatchObject({
      envVar: 'ARKANECLOUD_API_KEY',
      defaultModelId: 'deepseek-ai/DeepSeek-V4-Flash',
      category: 'compatible',
    });
    expect(getProviderDefaultModel('arkanecloud')).toBe(
      'deepseek-ai/DeepSeek-V4-Flash',
    );
    expect(getProviderBackendConfig('arkanecloud')).toMatchObject({
      baseUrl: 'https://console.arkanecloud.com/api/v2',
      api: 'openai-completions',
    });
  });

  it('zai/zhipu 静态兜底补齐 glm-5.4（含视觉输入）', () => {
    for (const provider of ['zai', 'zai-global', 'zhipu']) {
      const models = getProviderBackendConfig(provider)?.models ?? [];
      const glm54 = models.find((model) => model.id === 'glm-5.4');
      expect(glm54).toBeDefined();
      expect(glm54).toMatchObject({
        reasoning: true,
        input: ['text', 'image'],
        contextWindow: 1000000,
      });
    }
  });

  it('静态目录不依赖凭据：未配置环境变量时新 provider 仍返回模型清单', () => {
    const previousRefuseless = process.env.REFUSELESS_API_KEY;
    const previousArkane = process.env.ARKANECLOUD_API_KEY;
    delete process.env.REFUSELESS_API_KEY;
    delete process.env.ARKANECLOUD_API_KEY;
    try {
      expect(getProviderBackendConfig('refuseless')?.models?.length).toBeGreaterThan(0);
      expect(getProviderDefaultModel('arkanecloud')).toBe('deepseek-ai/DeepSeek-V4-Flash');
      expect(getProviderBackendConfig('arkanecloud')).toBeDefined();
    } finally {
      if (previousRefuseless !== undefined) process.env.REFUSELESS_API_KEY = previousRefuseless;
      if (previousArkane !== undefined) process.env.ARKANECLOUD_API_KEY = previousArkane;
    }
  });
});
