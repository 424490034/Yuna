/**
 * @jest-environment node
 */
// info gateway.ts 单元测试
// info 覆盖 isGatewayGeminiImageModel 判定和 createGatewayProvider 实例创建

import { isGatewayGeminiImageModel, createGatewayProvider } from '../gateway';
import type { GatewayProviderSettings } from '../gateway';

describe('isGatewayGeminiImageModel', () => {
  it('匹配 gemini- 前缀且包含 image 的模型 ID', () => {
    expect(isGatewayGeminiImageModel('gemini-3-pro-image')).toBe(true);
    expect(isGatewayGeminiImageModel('gemini-2.5-flash-image')).toBe(true);
  });

  it('忽略大小写匹配', () => {
    expect(isGatewayGeminiImageModel('Gemini-3-Pro-Image')).toBe(true);
    expect(isGatewayGeminiImageModel('GEMINI-2.5-FLASH-IMAGE')).toBe(true);
  });

  it('剥离 google/ 路由前缀后匹配', () => {
    expect(isGatewayGeminiImageModel('google/gemini-3-pro-image')).toBe(true);
    expect(isGatewayGeminiImageModel('google/gemini-2.5-flash-image')).toBe(true);
  });

  it('非 gemini 模型返回 false', () => {
    expect(isGatewayGeminiImageModel('gpt-4o')).toBe(false);
    expect(isGatewayGeminiImageModel('claude-3-opus')).toBe(false);
    expect(isGatewayGeminiImageModel('dall-e-3')).toBe(false);
  });

  it('gemini 模型但不含 image 段返回 false', () => {
    expect(isGatewayGeminiImageModel('gemini-2.0-flash')).toBe(false);
    expect(isGatewayGeminiImageModel('gemini-1.5-pro')).toBe(false);
    expect(isGatewayGeminiImageModel('google/gemini-2.0-flash')).toBe(false);
  });

  it('imagen 模型返回 false（imagen 是原生图像模型，走原生路由）', () => {
    expect(isGatewayGeminiImageModel('imagen-3.0')).toBe(false);
    expect(isGatewayGeminiImageModel('google/imagen-3.0')).toBe(false);
  });

  it('空字符串返回 false', () => {
    expect(isGatewayGeminiImageModel('')).toBe(false);
  });
});

describe('createGatewayProvider', () => {
  it('返回包含 imageModel 方法的 Provider 实例', () => {
    const provider = createGatewayProvider();

    expect(provider).toBeDefined();
    expect(typeof provider.imageModel).toBe('function');
    expect(typeof provider.image).toBe('function');
    expect(typeof provider.languageModel).toBe('function');
  });

  it('image 和 imageModel 指向同一函数', () => {
    const provider = createGatewayProvider();

    // info @ai-sdk/gateway 在创建时将 image 别名指向 imageModel
    // info 覆盖后两者应指向同一函数
    expect(provider.image).toBe(provider.imageModel);
  });

  it('接受空配置参数使用默认值', () => {
    expect(() => createGatewayProvider()).not.toThrow();
  });

  it('接受自定义配置参数', () => {
    const settings: GatewayProviderSettings = {
      apiKey: 'test-key',
      baseURL: 'https://custom-gateway.example.com/v1',
      headers: { 'X-Custom': 'value' },
    };

    expect(() => createGatewayProvider(settings)).not.toThrow();
  });

  it('对 Gemini 图像模型返回 ImageModelV3 对象', () => {
    const provider = createGatewayProvider();

    // info Gemini 图像模型应通过 language API 包装为 ImageModelV3
    const imageModel = provider.imageModel('gemini-3-pro-image');

    expect(imageModel).toBeDefined();
    expect(imageModel.specificationVersion).toBe('v3');
    expect(imageModel.provider).toBe('gateway.google.image');
    expect(imageModel.modelId).toBe('gemini-3-pro-image');
    expect(imageModel.maxImagesPerCall).toBe(1);
    expect(typeof imageModel.doGenerate).toBe('function');
  });

  it('对非 Gemini 模型委托给原生 imageModel', () => {
    const provider = createGatewayProvider();

    // info 非 Gemini 图像模型应走原生 /image-model 路由
    // info 这里验证不抛出错误即可（实际图像生成需要网络请求）
    expect(() => provider.imageModel('dall-e-3')).not.toThrow();
  });
});
