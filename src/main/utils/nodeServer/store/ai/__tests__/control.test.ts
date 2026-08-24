// info AIControlModel 初始化补齐逻辑测试
// info 聚焦纯函数 mergeAIControlDefaults：缺失字段补默认值，已有键（含下载源配置）一律保留

import { mergeAIControlDefaults } from '../control';

describe('mergeAIControlDefaults', () => {
  // info 空配置：补全所有默认字段并生成 createTime
  it('空配置补全默认字段', () => {
    const result = mergeAIControlDefaults(undefined);
    expect(result.apiKey).toBe('');
    expect(result.modelId).toBe('deepseek-v3.2');
    expect(result.maxSteps).toBe(15);
    expect(result.aiUrl).toBe('https://api.deepseek.com');
    expect(result.modelProvider).toBe('openai');
    expect(result.createTime).toBeGreaterThan(0);
  });

  // info 已有下载源配置：保留不被覆盖
  it('保留已有下载源配置不被覆盖', () => {
    const result = mergeAIControlDefaults({
      'feature.binary.install_settings': {
        npmRegistry: 'https://registry.npmmirror.com',
        githubMirror: 'https://ghfast.top',
        pipIndexUrl: 'https://mirrors.aliyun.com/pypi/simple/',
        githubToken: '',
        verifySignatures: false,
      },
    } as never);

    expect(result['feature.binary.install_settings']).toEqual({
      npmRegistry: 'https://registry.npmmirror.com',
      githubMirror: 'https://ghfast.top',
      pipIndexUrl: 'https://mirrors.aliyun.com/pypi/simple/',
      githubToken: '',
      verifySignatures: false,
    });
    // info 缺失字段仍补默认值
    expect(result.modelId).toBe('deepseek-v3.2');
  });

  // info 已有 apiKey/modelId：不被默认值覆盖
  it('保留用户已配置字段', () => {
    const result = mergeAIControlDefaults({
      apiKey: 'sk-custom',
      modelId: 'custom-model',
    } as never);

    expect(result.apiKey).toBe('sk-custom');
    expect(result.modelId).toBe('custom-model');
  });

  // info 部分缺失：仅补缺失项
  it('部分缺失仅补缺失字段', () => {
    const result = mergeAIControlDefaults({
      apiKey: '',
      imageModelId: 'custom-image',
    } as never);

    expect(result.apiKey).toBe('');
    expect(result.imageModelId).toBe('custom-image');
    expect(result.musicModelId).toBe('suno-v3');
  });
});
