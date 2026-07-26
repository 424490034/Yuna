/**
 * @jest-environment node
 */
// info gatewayImageModel 单元测试
// info 覆盖 Gemini 图像模型判定、mask 报错、providerOptions 合并等

import type {
  ImageModelV3CallOptions,
  LanguageModelV3,
} from '@ai-sdk/provider';

import {
  createGatewayGeminiImageModel,
  isGatewayGeminiImageModel,
} from '../gatewayImageModel';

// info 构造 mock LanguageModelV3
function makeLanguageModel(
  resultOverride?: Partial<Awaited<ReturnType<LanguageModelV3['doGenerate']>>>,
): LanguageModelV3 {
  return {
    specificationVersion: 'v3',
    provider: 'gateway',
    modelId: 'gemini-3-pro-image',
    defaultObjectGenerationMode: 'json',
    doGenerate: jest.fn().mockResolvedValue({
      content: [{ type: 'file', data: 'base64data', mediaType: 'image/png' }],
      usage: {},
      finishReason: 'stop',
      warnings: [],
      response: { timestamp: new Date(), modelId: 'gemini-3-pro-image', headers: {} },
      ...resultOverride,
    }),
  } as unknown as LanguageModelV3;
}

// info 构造默认 options
function makeOptions(
  overrides: Partial<ImageModelV3CallOptions> = {},
): ImageModelV3CallOptions {
  return {
    prompt: 'a cat',
    n: 1,
    size: undefined,
    aspectRatio: undefined,
    seed: undefined,
    files: undefined,
    mask: undefined,
    providerOptions: {},
    abortSignal: undefined,
    headers: undefined,
    ...overrides,
  } as ImageModelV3CallOptions;
}

// info 测试 isGatewayGeminiImageModel
describe('isGatewayGeminiImageModel', () => {
  // info 匹配 gemini- 前缀且包含 image 段
  it('匹配 gemini- 前缀且包含 image 段', () => {
    expect(isGatewayGeminiImageModel('gemini-3-pro-image')).toBe(true);
    expect(isGatewayGeminiImageModel('gemini-2.5-flash-image')).toBe(true);
  });

  // info 忽略大小写匹配
  it('忽略大小写匹配', () => {
    expect(isGatewayGeminiImageModel('Gemini-3-Pro-Image')).toBe(true);
  });

  // info 剥离 google/ 路由前缀后匹配
  it('剥离 google/ 路由前缀后匹配', () => {
    expect(isGatewayGeminiImageModel('google/gemini-3-pro-image')).toBe(true);
  });

  // info 非 gemini 模型返回 false
  it('非 gemini 模型返回 false', () => {
    expect(isGatewayGeminiImageModel('gpt-4o')).toBe(false);
    expect(isGatewayGeminiImageModel('dall-e-3')).toBe(false);
  });

  // info gemini 模型但不含 image 段返回 false
  it('gemini 模型但不含 image 段返回 false', () => {
    expect(isGatewayGeminiImageModel('gemini-2.0-flash')).toBe(false);
  });

  // info imagen 是原生图像模型返回 false
  it('imagen 是原生图像模型返回 false', () => {
    expect(isGatewayGeminiImageModel('imagen-3.0')).toBe(false);
  });
});

// info 测试 createGatewayGeminiImageModel
describe('createGatewayGeminiImageModel', () => {
  // info 标识符
  it('specificationVersion 为 v3，maxImagesPerCall 为 1', () => {
    const model = createGatewayGeminiImageModel(
      makeLanguageModel(),
      'gemini-3-pro-image',
    );

    expect(model.specificationVersion).toBe('v3');
    expect(model.maxImagesPerCall).toBe(1);
    expect(model.provider).toBe('gateway.google.image');
  });

  // info 基本调用，提取图像
  it('基本调用，提取图像', async () => {
    const lm = makeLanguageModel();
    const model = createGatewayGeminiImageModel(lm, 'gemini-3-pro-image');

    const result = await model.doGenerate(makeOptions());

    expect(result.images.length).toBe(1);
    // info convertToBase64 对 'base64data' 字符串可能直接返回原值或编码后值
    expect(typeof result.images[0]).toBe('string');
  });

  // info mask 不为空时抛错
  it('mask 不为空时抛错', async () => {
    const lm = makeLanguageModel();
    const model = createGatewayGeminiImageModel(lm, 'gemini-3-pro-image');

    await expect(
      model.doGenerate(
        makeOptions({
          mask: {
            type: 'file',
            data: 'data:image/png;base64,abc',
            mediaType: 'image/png',
          },
        }),
      ),
    ).rejects.toThrow('Gemini 图像模型不支持基于蒙版的图像编辑');
  });

  // info n>1 记录警告
  it('n>1 记录警告', async () => {
    const lm = makeLanguageModel();
    const model = createGatewayGeminiImageModel(lm, 'gemini-3-pro-image');

    const result = await model.doGenerate(makeOptions({ n: 2 }));

    expect(result.warnings).toContainEqual({
      type: 'unsupported',
      feature: 'n',
      details: 'Gemini 图像模型单次调用仅生成一张图像',
    });
  });

  // info size 记录警告
  it('size 记录警告', async () => {
    const lm = makeLanguageModel();
    const model = createGatewayGeminiImageModel(lm, 'gemini-3-pro-image');

    const result = await model.doGenerate(
      makeOptions({ size: '1024x1024' }),
    );

    expect(result.warnings).toContainEqual({
      type: 'unsupported',
      feature: 'size',
      details: '此模型不支持 size 参数，请使用 aspectRatio',
    });
  });

  // info aspectRatio 注入到 imageConfig
  it('aspectRatio 注入到 imageConfig', async () => {
    const lm = makeLanguageModel();
    const model = createGatewayGeminiImageModel(lm, 'gemini-3-pro-image');

    await model.doGenerate(makeOptions({ aspectRatio: '1:1' }));

    const call = (lm.doGenerate as jest.Mock).mock.calls[0];
    const providerOptions = call[0].providerOptions;
    expect(providerOptions.google.responseModalities).toEqual(['IMAGE']);
    expect(providerOptions.google.imageConfig.aspectRatio).toBe('1:1');
  });

  // info 保留已有 google 配置
  it('保留已有 google 配置', async () => {
    const lm = makeLanguageModel();
    const model = createGatewayGeminiImageModel(lm, 'gemini-3-pro-image');

    await model.doGenerate(
      makeOptions({
        providerOptions: {
          google: { existingField: 'kept' },
        } as never,
      }),
    );

    const call = (lm.doGenerate as jest.Mock).mock.calls[0];
    const providerOptions = call[0].providerOptions;
    expect(providerOptions.google.existingField).toBe('kept');
    expect(providerOptions.google.responseModalities).toEqual(['IMAGE']);
  });

  // info 保留已有 imageConfig（深合并）
  it('保留已有 imageConfig（深合并）', async () => {
    const lm = makeLanguageModel();
    const model = createGatewayGeminiImageModel(lm, 'gemini-3-pro-image');

    await model.doGenerate(
      makeOptions({
        aspectRatio: '16:9',
        providerOptions: {
          google: { imageConfig: { imageSize: '1024x1024' } },
        } as never,
      }),
    );

    const call = (lm.doGenerate as jest.Mock).mock.calls[0];
    const imageConfig = call[0].providerOptions.google.imageConfig;
    expect(imageConfig.imageSize).toBe('1024x1024');
    expect(imageConfig.aspectRatio).toBe('16:9');
  });

  // info 透传 seed / headers / abortSignal
  it('透传 seed / headers / abortSignal', async () => {
    const lm = makeLanguageModel();
    const model = createGatewayGeminiImageModel(lm, 'gemini-3-pro-image');
    const controller = new AbortController();
    const headers = { 'X-Test': '1' };

    await model.doGenerate(
      makeOptions({
        seed: 42,
        headers,
        abortSignal: controller.signal,
      }),
    );

    const call = (lm.doGenerate as jest.Mock).mock.calls[0];
    const arg = call[0];
    expect(arg.seed).toBe(42);
    expect(arg.headers).toBe(headers);
    expect(arg.abortSignal).toBe(controller.signal);
  });

  // info 非 image file part 不被提取
  it('非 image file part 不被提取', async () => {
    const lm = makeLanguageModel({
      content: [
        { type: 'file', data: 'abc', mediaType: 'text/plain' },
        { type: 'text', text: 'some text' },
      ],
    });
    const model = createGatewayGeminiImageModel(lm, 'gemini-3-pro-image');

    const result = await model.doGenerate(makeOptions());

    expect(result.images).toEqual([]);
  });

  // info 空 prompt 不写入 text part
  it('空 prompt 不写入 text part', async () => {
    const lm = makeLanguageModel();
    const model = createGatewayGeminiImageModel(lm, 'gemini-3-pro-image');

    await model.doGenerate(makeOptions({ prompt: undefined }));

    const call = (lm.doGenerate as jest.Mock).mock.calls[0];
    const prompt = call[0].prompt;
    // info prompt 为空数组
    expect(prompt[0].content).toHaveLength(0);
  });

  // info URL 类型文件转为 URL 对象
  it('URL 类型文件转为 URL 对象', async () => {
    const lm = makeLanguageModel();
    const model = createGatewayGeminiImageModel(lm, 'gemini-3-pro-image');

    await model.doGenerate(
      makeOptions({
        files: [{ type: 'url', url: 'https://example.com/cat.png' }],
      }),
    );

    const call = (lm.doGenerate as jest.Mock).mock.calls[0];
    const part = call[0].prompt[0].content[1];
    expect(part.type).toBe('file');
    expect(part.data).toBeInstanceOf(URL);
    expect((part.data as URL).href).toBe('https://example.com/cat.png');
  });

  // info response.headers 优先从 languageModel 返回
  it('response.headers 优先从 languageModel 返回', async () => {
    const headers = { 'x-trace': 'abc' };
    const lm = makeLanguageModel({
      response: {
        timestamp: new Date(),
        modelId: 'gemini-3-pro-image',
        headers,
      },
    });
    const model = createGatewayGeminiImageModel(lm, 'gemini-3-pro-image');

    const result = await model.doGenerate(makeOptions());

    expect(result.response.headers).toBe(headers);
  });
});
